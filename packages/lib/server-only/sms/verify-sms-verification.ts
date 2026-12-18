import { prisma } from '@documenso/prisma';

import { DOCUMENT_AUDIT_LOG_TYPE } from '../../types/document-audit-logs';
import type { RequestMetadata } from '../../universal/extract-request-metadata';
import { maskPhoneNumber } from '../../universal/sms';
import { createDocumentAuditLogData } from '../../utils/document-audit-logs';
import { hashSmsPhoneNumber, verifySmsOtpCodeHash } from './otp-code';
import { getSmsOtpAttemptBlockReason } from './otp-policy';

export type VerifySmsVerificationOptions = {
  recipientId: number;
  code: string;
  requestMetadata?: RequestMetadata;
  now?: Date;
};

export const verifySmsVerification = async ({
  recipientId,
  code,
  requestMetadata,
  now = new Date(),
}: VerifySmsVerificationOptions): Promise<boolean> => {
  return await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Recipient" WHERE "id" = ${recipientId} FOR UPDATE`;

    const recipient = await tx.recipient.findUnique({
      where: { id: recipientId },
      include: { smsVerificationOtp: true },
    });

    if (!recipient?.phone || !recipient.smsVerificationOtp) {
      return false;
    }

    const otp = recipient.smsVerificationOtp;
    const auditBase = {
      recipientEmail: recipient.email,
      recipientName: recipient.name,
      recipientId: recipient.id,
      phoneNumber: maskPhoneNumber(recipient.phone),
    };

    const currentPhoneHash = hashSmsPhoneNumber(recipient.phone);

    if (!otp.phoneHash || otp.phoneHash !== currentPhoneHash) {
      await tx.documentAuditLog.create({
        data: createDocumentAuditLogData({
          type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACTION_AUTH_SMS_FAILED,
          envelopeId: recipient.envelopeId,
          requestMetadata,
          data: {
            ...auditBase,
            failedAt: now,
            reason: 'INCORRECT',
          },
        }),
      });

      return false;
    }

    // Check lockouts and expiration BEFORE executing scryptSync.
    const blockReason = getSmsOtpAttemptBlockReason({ state: otp, now });

    if (blockReason) {
      await tx.documentAuditLog.create({
        data: createDocumentAuditLogData({
          type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACTION_AUTH_SMS_FAILED,
          envelopeId: recipient.envelopeId,
          requestMetadata,
          data: {
            ...auditBase,
            failedAt: now,
            reason: blockReason === 'expired' ? 'EXPIRED' : 'TOO_MANY_ATTEMPTS',
          },
        }),
      });

      return false;
    }

    const isCodeValid = verifySmsOtpCodeHash({ code, hash: otp.codeHash, salt: otp.codeSalt });

    if (isCodeValid) {
      await tx.smsVerificationOtp.update({
        where: { recipientId },
        data: { verifiedAt: now },
      });
      await tx.documentAuditLog.create({
        data: createDocumentAuditLogData({
          type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACTION_AUTH_SMS_VERIFIED,
          envelopeId: recipient.envelopeId,
          requestMetadata,
          data: { ...auditBase, verifiedAt: now },
        }),
      });

      return true;
    }

    await tx.smsVerificationOtp.update({
      where: { recipientId },
      data: { attemptCount: { increment: 1 } },
    });

    await tx.documentAuditLog.create({
      data: createDocumentAuditLogData({
        type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACTION_AUTH_SMS_FAILED,
        envelopeId: recipient.envelopeId,
        requestMetadata,
        data: {
          ...auditBase,
          failedAt: now,
          reason: 'INCORRECT',
        },
      }),
    });

    return false;
  });
};
