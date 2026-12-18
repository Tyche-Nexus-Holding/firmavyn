import { prisma } from '@documenso/prisma';
import type { SmsVerificationOtp } from '@prisma/client';
import { DocumentStatus, SigningStatus } from '@prisma/client';

import { AppError, AppErrorCode } from '../../errors/app-error';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../types/document-audit-logs';
import { DocumentAuth } from '../../types/document-auth';
import type { RequestMetadata } from '../../universal/extract-request-metadata';
import { isAllowedSmsPhonePrefix, maskPhoneNumber } from '../../universal/sms';
import { createDocumentAuditLogData } from '../../utils/document-audit-logs';
import { extractDocumentAuthMethods } from '../../utils/document-auth';
import { assertRecipientNotExpired } from '../../utils/recipients';
import { assertRateLimit } from '../rate-limit/rate-limit-middleware';
import {
  requestSmsVerificationDailyGlobalRateLimit,
  requestSmsVerificationPhoneRateLimit,
} from '../rate-limit/rate-limits';
import { canUseFixedFakeSmsOtpCode, FAKE_SMS_OTP_CODE, isFakeSmsProvider } from './fake-sms-provider';
import { getSmsProvider } from './get-sms-provider';
import { createSmsOtpMessage, generateSmsOtpCode, hashSmsOtpCode, hashSmsPhoneNumber } from './otp-code';
import { reserveSmsOtpSend, SMS_OTP_EXPIRATION_MINUTES, SMS_OTP_RESEND_SECONDS } from './otp-policy';
import type { SmsProvider, SmsSendResult } from './sms-provider';
import { getSmsUsagePeriod, getSmsVerificationPlan, isExtraSmsContract, SMS_EXTRA_PRICE_CENTS } from './sms-usage';

export const DEFAULT_SMS_MAX_MONTHLY_PER_ORG = 500;
export const DEFAULT_SMS_MAX_MONTHLY_GLOBAL = 5_000;

const parsePositiveIntEnv = (rawValue: string | undefined, fallback: number): number => {
  if (!rawValue) {
    return fallback;
  }

  const parsed = Number.parseInt(rawValue, 10);

  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export type SendSmsVerificationOptions = {
  recipientToken: string;
  provider?: SmsProvider;
  requestMetadata?: RequestMetadata;
  now?: Date;
};

type SmsSendReservation = {
  recipientId: number;
  recipientEmail: string;
  recipientName: string;
  recipientPhone: string;
  recipientPhoneHash: string;
  envelopeId: string;
  teamId: number;
  previousOtp: SmsVerificationOtp | null;
};

export const sendSmsVerification = async ({
  recipientToken,
  provider = getSmsProvider(),
  requestMetadata,
  now = new Date(),
}: SendSmsVerificationOptions) => {
  const code = isFakeSmsProvider(provider) && canUseFixedFakeSmsOtpCode() ? FAKE_SMS_OTP_CODE : generateSmsOtpCode();
  const { hash, salt } = hashSmsOtpCode(code);
  const expiresAt = new Date(now.getTime() + SMS_OTP_EXPIRATION_MINUTES * 60 * 1000);
  const period = getSmsUsagePeriod(now);

  const reservation = await reserveSmsVerificationSend({
    recipientToken,
    codeHash: hash,
    codeSalt: salt,
    expiresAt,
    period,
    requestMetadata,
    now,
  });

  let sendResult: SmsSendResult;

  try {
    sendResult = await provider.send(reservation.recipientPhone, createSmsOtpMessage(code));
  } catch {
    await compensateSmsVerificationSend({ reservation, reservedCodeHash: hash, reservedAt: now });
    throw new AppError(AppErrorCode.UNKNOWN_ERROR, { message: 'SMS provider failed' });
  }

  if (!sendResult.ok) {
    await compensateSmsVerificationSend({ reservation, reservedCodeHash: hash, reservedAt: now });
    throw new AppError(AppErrorCode.UNKNOWN_ERROR, { message: sendResult.error || 'SMS provider failed' });
  }

  const result = await recordSmsVerificationSend({ reservation, period, requestMetadata, now });

  return {
    success: true,
    expiresAt,
    retryAt: new Date(now.getTime() + SMS_OTP_RESEND_SECONDS * 1000),
    isExtra: result.isExtra,
  };
};

const reserveSmsVerificationSend = async ({
  recipientToken,
  codeHash,
  codeSalt,
  expiresAt,
  period,
  requestMetadata,
  now,
}: {
  recipientToken: string;
  codeHash: string;
  codeSalt: string;
  expiresAt: Date;
  period: string;
  requestMetadata?: RequestMetadata;
  now: Date;
}): Promise<SmsSendReservation> => {
  const reservation = await prisma.$transaction(async (tx) => {
    const recipientReference = await tx.recipient.findFirst({
      where: { token: recipientToken },
      select: { id: true },
    });

    if (!recipientReference) {
      throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Recipient not found' });
    }

    await tx.$queryRaw`SELECT "id" FROM "Recipient" WHERE "id" = ${recipientReference.id} FOR UPDATE`;

    const recipient = await tx.recipient.findUnique({
      where: { id: recipientReference.id },
      include: {
        smsVerificationOtp: true,
        envelope: {
          include: {
            team: {
              include: {
                organisation: {
                  include: {
                    organisationClaim: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!recipient || recipient.envelope.deletedAt !== null) {
      throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Recipient not found' });
    }

    if (recipient.envelope.status !== DocumentStatus.PENDING) {
      throw new AppError(AppErrorCode.INVALID_REQUEST, {
        message: 'Envelope must be pending to request SMS verification',
      });
    }

    if (recipient.signingStatus !== SigningStatus.NOT_SIGNED) {
      throw new AppError(AppErrorCode.INVALID_REQUEST, {
        message: 'Recipient has already completed or rejected signing',
      });
    }

    assertRecipientNotExpired(recipient);

    const { derivedRecipientActionAuth } = extractDocumentAuthMethods({
      documentAuth: recipient.envelope.authOptions,
      recipientAuth: recipient.authOptions,
    });

    if (!derivedRecipientActionAuth.includes(DocumentAuth.SMS)) {
      throw new AppError(AppErrorCode.INVALID_REQUEST, { message: 'SMS authentication is not required' });
    }

    if (
      getSmsVerificationPlan(recipient.envelope.team.organisation.organisationClaim.flags.smsVerification) === 'free'
    ) {
      throw new AppError(AppErrorCode.FORBIDDEN, { message: 'SMS verification is not available on the Free plan' });
    }

    if (!recipient.phone) {
      throw new AppError(AppErrorCode.INVALID_REQUEST, { message: 'Recipient phone number is missing' });
    }

    if (!isAllowedSmsPhonePrefix(recipient.phone)) {
      throw new AppError(AppErrorCode.INVALID_REQUEST, {
        message: 'Destination phone country prefix is not allowed',
      });
    }

    const maxMonthlyPerOrg = parsePositiveIntEnv(
      process.env.SMS_MAX_MONTHLY_PER_ORG,
      DEFAULT_SMS_MAX_MONTHLY_PER_ORG,
    );
    const maxMonthlyGlobal = parsePositiveIntEnv(
      process.env.SMS_MAX_MONTHLY_GLOBAL,
      DEFAULT_SMS_MAX_MONTHLY_GLOBAL,
    );

    const [orgUsage, globalUsage] = await Promise.all([
      tx.smsVerificationMonthlyUsage.aggregate({
        where: {
          period,
          team: {
            organisationId: recipient.envelope.team.organisationId,
          },
        },
        _sum: { smsCount: true },
      }),
      tx.smsVerificationMonthlyUsage.aggregate({
        where: { period },
        _sum: { smsCount: true },
      }),
    ]);

    if ((orgUsage._sum.smsCount ?? 0) >= maxMonthlyPerOrg) {
      throw new AppError(AppErrorCode.LIMIT_EXCEEDED, {
        message: 'Organisation monthly SMS verification limit exceeded',
      });
    }

    if ((globalUsage._sum.smsCount ?? 0) >= maxMonthlyGlobal) {
      throw new AppError(AppErrorCode.LIMIT_EXCEEDED, {
        message: 'Global monthly SMS verification limit exceeded',
      });
    }

    const phoneHash = hashSmsPhoneNumber(recipient.phone);
    const ip = requestMetadata?.ipAddress ?? 'unknown';

    const phoneRateLimit = await requestSmsVerificationPhoneRateLimit.check({
      ip,
      identifier: phoneHash,
    });
    assertRateLimit(phoneRateLimit);

    const dailyGlobalRateLimit = await requestSmsVerificationDailyGlobalRateLimit.check({
      ip: 'global',
    });
    assertRateLimit(dailyGlobalRateLimit);

    const previousOtp = recipient.smsVerificationOtp;
    const sendReservation = reserveSmsOtpSend({
      state: {
        attemptCount: previousOtp?.attemptCount ?? 0,
        sendCount: previousOtp?.sendCount ?? 0,
        lastSentAt: previousOtp?.lastSentAt ?? null,
      },
      now,
    });

    if (!sendReservation.allowed && sendReservation.reason === 'too-many-sends') {
      throw new AppError(AppErrorCode.LIMIT_EXCEEDED, { message: 'SMS verification send limit exceeded' });
    }

    if (!sendReservation.allowed) {
      throw new AppError(AppErrorCode.TOO_MANY_REQUESTS, { message: 'SMS verification resend requested too soon' });
    }

    await tx.smsVerificationOtp.upsert({
      where: { recipientId: recipient.id },
      create: {
        recipientId: recipient.id,
        codeHash,
        codeSalt,
        phoneHash,
        expiresAt,
        attemptCount: sendReservation.state.attemptCount,
        sendCount: sendReservation.state.sendCount,
        lastSentAt: sendReservation.state.lastSentAt,
      },
      update: {
        codeHash,
        codeSalt,
        phoneHash,
        expiresAt,
        attemptCount: sendReservation.state.attemptCount,
        sendCount: sendReservation.state.sendCount,
        lastSentAt: sendReservation.state.lastSentAt,
        verifiedAt: null,
      },
    });

    return {
      recipientId: recipient.id,
      recipientEmail: recipient.email,
      recipientName: recipient.name,
      recipientPhone: recipient.phone,
      recipientPhoneHash: phoneHash,
      envelopeId: recipient.envelopeId,
      teamId: recipient.envelope.teamId,
      previousOtp,
    };
  });

  return reservation;
};

const compensateSmsVerificationSend = async ({
  reservation,
  reservedCodeHash,
  reservedAt,
}: {
  reservation: SmsSendReservation;
  reservedCodeHash: string;
  reservedAt: Date;
}) => {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Recipient" WHERE "id" = ${reservation.recipientId} FOR UPDATE`;

    const currentOtp = await tx.smsVerificationOtp.findUnique({
      where: { recipientId: reservation.recipientId },
    });

    if (!currentOtp) {
      return;
    }

    const isCurrentReservation =
      currentOtp.codeHash === reservedCodeHash && currentOtp.lastSentAt?.getTime() === reservedAt.getTime();

    if (isCurrentReservation && !reservation.previousOtp) {
      await tx.smsVerificationOtp.delete({ where: { recipientId: reservation.recipientId } });
      return;
    }

    if (isCurrentReservation && reservation.previousOtp) {
      await tx.smsVerificationOtp.update({
        where: { recipientId: reservation.recipientId },
        data: {
          codeHash: reservation.previousOtp.codeHash,
          codeSalt: reservation.previousOtp.codeSalt,
          phoneHash: reservation.previousOtp.phoneHash,
          expiresAt: reservation.previousOtp.expiresAt,
          attemptCount: reservation.previousOtp.attemptCount,
          sendCount: reservation.previousOtp.sendCount,
          lastSentAt: reservation.previousOtp.lastSentAt,
          verifiedAt: reservation.previousOtp.verifiedAt,
        },
      });
      return;
    }

    if (currentOtp.sendCount > 0) {
      await tx.smsVerificationOtp.update({
        where: { recipientId: reservation.recipientId },
        data: { sendCount: { decrement: 1 } },
      });
    }
  });
};

const recordSmsVerificationSend = async ({
  reservation,
  period,
  requestMetadata,
  now,
}: {
  reservation: SmsSendReservation;
  period: string;
  requestMetadata?: RequestMetadata;
  now: Date;
}) => {
  return await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Team" WHERE "id" = ${reservation.teamId} FOR UPDATE`;

    const existingContract = await tx.smsVerificationContractUsage.findUnique({
      where: {
        teamId_envelopeId_period: {
          teamId: reservation.teamId,
          envelopeId: reservation.envelopeId,
          period,
        },
      },
    });
    const monthlyUsage = await tx.smsVerificationMonthlyUsage.findUnique({
      where: { teamId_period: { teamId: reservation.teamId, period } },
    });
    const isExtra = existingContract?.isExtra ?? isExtraSmsContract(monthlyUsage?.contractCount ?? 0);

    if (!existingContract) {
      await tx.smsVerificationContractUsage.create({
        data: {
          teamId: reservation.teamId,
          envelopeId: reservation.envelopeId,
          period,
          isExtra,
        },
      });
    }

    await tx.smsVerificationMonthlyUsage.upsert({
      where: { teamId_period: { teamId: reservation.teamId, period } },
      create: {
        teamId: reservation.teamId,
        period,
        smsCount: 1,
        contractCount: existingContract ? 0 : 1,
        extraSmsCount: isExtra ? 1 : 0,
        extraAmountCents: isExtra ? SMS_EXTRA_PRICE_CENTS : 0,
      },
      update: {
        smsCount: { increment: 1 },
        contractCount: existingContract ? undefined : { increment: 1 },
        extraSmsCount: isExtra ? { increment: 1 } : undefined,
        extraAmountCents: isExtra ? { increment: SMS_EXTRA_PRICE_CENTS } : undefined,
      },
    });

    await tx.documentAuditLog.create({
      data: createDocumentAuditLogData({
        type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACTION_AUTH_SMS_SENT,
        envelopeId: reservation.envelopeId,
        requestMetadata,
        data: {
          recipientEmail: reservation.recipientEmail,
          recipientName: reservation.recipientName,
          recipientId: reservation.recipientId,
          phoneNumber: maskPhoneNumber(reservation.recipientPhone),
          sentAt: now,
        },
      }),
    });

    return { isExtra };
  });
};
