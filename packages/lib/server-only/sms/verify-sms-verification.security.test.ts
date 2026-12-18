import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, txMock, verifyHashMock } = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    recipient: {
      findUnique: vi.fn(),
    },
    smsVerificationOtp: {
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
    verifyHashMock: vi.fn(),
  };
});

vi.mock('@documenso/prisma', () => ({
  prisma: prismaMock,
}));

vi.mock('./otp-code', async (importOriginal) => {
  const original = await importOriginal<typeof import('./otp-code')>();

  return {
    ...original,
    verifySmsOtpCodeHash: verifyHashMock,
  };
});

import { hashSmsPhoneNumber } from './otp-code';
import { verifySmsVerification } from './verify-sms-verification';

describe('verifySmsVerification security guards (FV-05)', () => {
  const now = new Date('2026-12-18T10:00:00.000Z');
  const requestMetadata = { ipAddress: '198.51.100.77', userAgent: 'TestUA/2.0' };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects when attemptCount >= 5 BEFORE calling scryptSync and logs requestMetadata', async () => {
    txMock.recipient.findUnique.mockResolvedValue({
      id: 1,
      email: 'a@example.com',
      name: 'Alice',
      phone: '+34600123168',
      envelopeId: 'env_1',
      smsVerificationOtp: {
        codeHash: 'deadbeef',
        codeSalt: 'salt',
        phoneHash: hashSmsPhoneNumber('+34600123168'),
        attemptCount: 5,
        expiresAt: new Date(now.getTime() + 60_000),
      },
    });

    await expect(
      verifySmsVerification({ recipientId: 1, code: '123456', requestMetadata, now }),
    ).resolves.toBe(false);

    expect(verifyHashMock).not.toHaveBeenCalled();
    expect(txMock.documentAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          ipAddress: '198.51.100.77',
          userAgent: 'TestUA/2.0',
          data: expect.objectContaining({ reason: 'TOO_MANY_ATTEMPTS' }),
        }),
      }),
    );
  });

  it('rejects expired OTP BEFORE calling scryptSync', async () => {
    txMock.recipient.findUnique.mockResolvedValue({
      id: 1,
      email: 'a@example.com',
      name: 'Alice',
      phone: '+34600123168',
      envelopeId: 'env_1',
      smsVerificationOtp: {
        codeHash: 'deadbeef',
        codeSalt: 'salt',
        phoneHash: hashSmsPhoneNumber('+34600123168'),
        attemptCount: 0,
        expiresAt: new Date(now.getTime() - 1000),
      },
    });

    await expect(
      verifySmsVerification({ recipientId: 1, code: '123456', requestMetadata, now }),
    ).resolves.toBe(false);

    expect(verifyHashMock).not.toHaveBeenCalled();
  });

  it('rejects OTP when phoneHash does not match current recipient phone without running scryptSync', async () => {
    txMock.recipient.findUnique.mockResolvedValue({
      id: 1,
      email: 'a@example.com',
      name: 'Alice',
      phone: '+34600999999',
      envelopeId: 'env_1',
      smsVerificationOtp: {
        codeHash: 'deadbeef',
        codeSalt: 'salt',
        phoneHash: hashSmsPhoneNumber('+34600123168'),
        attemptCount: 0,
        expiresAt: new Date(now.getTime() + 60_000),
      },
    });

    await expect(
      verifySmsVerification({ recipientId: 1, code: '123456', requestMetadata, now }),
    ).resolves.toBe(false);

    expect(verifyHashMock).not.toHaveBeenCalled();
  });

  it('propagates requestMetadata on successful SMS verification', async () => {
    verifyHashMock.mockReturnValue(true);
    txMock.recipient.findUnique.mockResolvedValue({
      id: 1,
      email: 'a@example.com',
      name: 'Alice',
      phone: '+34600123168',
      envelopeId: 'env_1',
      smsVerificationOtp: {
        codeHash: 'deadbeef',
        codeSalt: 'salt',
        phoneHash: hashSmsPhoneNumber('+34600123168'),
        attemptCount: 0,
        expiresAt: new Date(now.getTime() + 60_000),
      },
    });

    await expect(
      verifySmsVerification({ recipientId: 1, code: '123456', requestMetadata, now }),
    ).resolves.toBe(true);

    expect(verifyHashMock).toHaveBeenCalledTimes(1);
    expect(txMock.documentAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          ipAddress: '198.51.100.77',
          userAgent: 'TestUA/2.0',
        }),
      }),
    );
  });
});
