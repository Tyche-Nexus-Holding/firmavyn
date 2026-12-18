import { DocumentStatus, SigningStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, txMock, phoneRateLimitCheck, dailyGlobalRateLimitCheck } = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    recipient: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
    smsVerificationMonthlyUsage: {
      aggregate: vi.fn(),
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    smsVerificationContractUsage: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    smsVerificationOtp: {
      upsert: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
      update: vi.fn(),
    },
    documentAuditLog: {
      create: vi.fn(),
    },
  };

  return {
    txMock: tx,
    prismaMock: {
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => await fn(tx)),
    },
    phoneRateLimitCheck: vi.fn(),
    dailyGlobalRateLimitCheck: vi.fn(),
  };
});

vi.mock('@documenso/prisma', () => ({
  prisma: prismaMock,
}));

vi.mock('../rate-limit/rate-limits', () => ({
  requestSmsVerificationPhoneRateLimit: {
    check: phoneRateLimitCheck,
  },
  requestSmsVerificationDailyGlobalRateLimit: {
    check: dailyGlobalRateLimitCheck,
  },
}));

import { AppErrorCode } from '../../errors/app-error';
import { DocumentAuth } from '../../types/document-auth';
import { hashSmsPhoneNumber } from './otp-code';
import { sendSmsVerification } from './send-sms-verification';

const makeRecipient = (overrides: Record<string, unknown> = {}) => ({
  id: 42,
  email: 'firmante@example.com',
  name: 'Firmante',
  phone: '+34600123168',
  signingStatus: SigningStatus.NOT_SIGNED,
  expiresAt: null,
  authOptions: { accessAuth: [], actionAuth: [DocumentAuth.SMS] },
  envelopeId: 'env_1',
  smsVerificationOtp: null,
  envelope: {
    id: 'env_1',
    teamId: 10,
    status: DocumentStatus.PENDING as DocumentStatus,
    deletedAt: null as Date | null,
    authOptions: { globalAccessAuth: [], globalActionAuth: [] },
    team: {
      organisationId: 'org_1',
      organisation: {
        organisationClaim: {
          flags: {
            smsVerification: true,
          },
        },
      },
    },
  },
  ...overrides,
});

describe('sendSmsVerification security guards (FV-03 & FV-05)', () => {
  const provider = {
    send: vi.fn().mockResolvedValue({ ok: true }),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    txMock.recipient.findFirst.mockResolvedValue({ id: 42 });
    txMock.smsVerificationMonthlyUsage.aggregate.mockResolvedValue({ _sum: { smsCount: 0 } });
    txMock.smsVerificationContractUsage.findUnique.mockResolvedValue(null);
    txMock.smsVerificationMonthlyUsage.findUnique.mockResolvedValue(null);
    phoneRateLimitCheck.mockResolvedValue({
      isLimited: false,
      remaining: 4,
      limit: 5,
      reset: new Date(Date.now() + 60_000),
    });
    dailyGlobalRateLimitCheck.mockResolvedValue({
      isLimited: false,
      remaining: 499,
      limit: 500,
      reset: new Date(Date.now() + 60_000),
    });
  });

  it('rejects SMS on deleted envelopes', async () => {
    const rec = makeRecipient();
    rec.envelope.deletedAt = new Date();
    txMock.recipient.findUnique.mockResolvedValue(rec);

    await expect(sendSmsVerification({ recipientToken: 'tok', provider })).rejects.toMatchObject({
      code: AppErrorCode.NOT_FOUND,
    });
    expect(provider.send).not.toHaveBeenCalled();
  });

  it('rejects SMS on non-PENDING envelopes (COMPLETED/DRAFT/CANCELLED)', async () => {
    for (const status of [DocumentStatus.COMPLETED, DocumentStatus.DRAFT, DocumentStatus.CANCELLED]) {
      const rec = makeRecipient();
      rec.envelope.status = status;
      txMock.recipient.findUnique.mockResolvedValue(rec);

      await expect(sendSmsVerification({ recipientToken: 'tok', provider })).rejects.toMatchObject({
        code: AppErrorCode.INVALID_REQUEST,
      });
    }
    expect(provider.send).not.toHaveBeenCalled();
  });

  it('rejects SMS when recipient already signed or expired', async () => {
    txMock.recipient.findUnique.mockResolvedValue(makeRecipient({ signingStatus: SigningStatus.SIGNED }));
    await expect(sendSmsVerification({ recipientToken: 'tok', provider })).rejects.toMatchObject({
      code: AppErrorCode.INVALID_REQUEST,
    });

    txMock.recipient.findUnique.mockResolvedValue(
      makeRecipient({ expiresAt: new Date(Date.now() - 10_000) }),
    );
    await expect(sendSmsVerification({ recipientToken: 'tok', provider })).rejects.toMatchObject({
      code: AppErrorCode.RECIPIENT_EXPIRED,
    });
  });

  it('rejects disallowed international phone prefixes', async () => {
    txMock.recipient.findUnique.mockResolvedValue(makeRecipient({ phone: '+14155552671' }));

    await expect(sendSmsVerification({ recipientToken: 'tok', provider })).rejects.toMatchObject({
      code: AppErrorCode.INVALID_REQUEST,
    });
    expect(provider.send).not.toHaveBeenCalled();
  });

  it('enforces hard monthly org cap and per-phone rate limit', async () => {
    txMock.recipient.findUnique.mockResolvedValue(makeRecipient());
    txMock.smsVerificationMonthlyUsage.aggregate.mockResolvedValueOnce({ _sum: { smsCount: 500 } });

    await expect(sendSmsVerification({ recipientToken: 'tok', provider })).rejects.toMatchObject({
      code: AppErrorCode.LIMIT_EXCEEDED,
    });

    txMock.smsVerificationMonthlyUsage.aggregate.mockResolvedValue({ _sum: { smsCount: 0 } });
    phoneRateLimitCheck.mockResolvedValueOnce({
      isLimited: true,
      remaining: 0,
      limit: 5,
      reset: new Date(Date.now() + 60_000),
    });

    await expect(sendSmsVerification({ recipientToken: 'tok', provider })).rejects.toMatchObject({
      code: AppErrorCode.TOO_MANY_REQUESTS,
    });
  });

  it('stores phoneHash and propagates requestMetadata to DOCUMENT_ACTION_AUTH_SMS_SENT audit log', async () => {
    txMock.recipient.findUnique.mockResolvedValue(makeRecipient());
    const requestMetadata = { ipAddress: '198.51.100.50', userAgent: 'FirmavynBrowser/1.0' };

    await sendSmsVerification({ recipientToken: 'tok', provider, requestMetadata });

    expect(txMock.smsVerificationOtp.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ phoneHash: hashSmsPhoneNumber('+34600123168') }),
        update: expect.objectContaining({ phoneHash: hashSmsPhoneNumber('+34600123168') }),
      }),
    );

    expect(txMock.documentAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          ipAddress: '198.51.100.50',
          userAgent: 'FirmavynBrowser/1.0',
        }),
      }),
    );
  });
});
