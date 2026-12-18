import { DocumentSigningOrder, DocumentStatus, EnvelopeType, RecipientRole, SigningStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, txMock } = vi.hoisted(() => {
  const tx = {
    recipient: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    documentAuditLog: {
      create: vi.fn(),
    },
  };

  return {
    txMock: tx,
    prismaMock: {
      envelope: {
        findFirst: vi.fn(),
        findFirstOrThrow: vi.fn(),
        findUniqueOrThrow: vi.fn(),
      },
      field: {
        findMany: vi.fn(),
      },
      recipient: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => await fn(tx)),
    },
  };
});

vi.mock('@documenso/prisma', () => ({
  prisma: prismaMock,
}));

vi.mock('../user/assert-user-not-disabled', () => ({
  assertSenderNotDisabled: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../jobs/client', () => ({
  jobs: {
    triggerJob: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../../types/webhook-payload', () => ({
  mapEnvelopeToWebhookDocumentPayload: vi.fn().mockReturnValue({}),
  ZWebhookDocumentSchema: { parse: (v: unknown) => v },
}));

vi.mock('../webhooks/trigger/trigger-webhook', () => ({
  triggerWebhook: vi.fn().mockResolvedValue(undefined),
}));

import { AppErrorCode } from '../../errors/app-error';
import { DocumentAuth, type TDocumentAuth } from '../../types/document-auth';
import { hashSmsPhoneNumber } from '../sms/otp-code';
import { completeDocumentWithToken } from './complete-document-with-token';

const makeEnvelope = (actionAuth: TDocumentAuth[]) => ({
  id: 'envelope_1234567890abcdef',
  secondaryId: 'document_101',
  type: EnvelopeType.DOCUMENT,
  userId: 1,
  teamId: 10,
  title: 'Contrato SMS',
  status: DocumentStatus.PENDING,
  deletedAt: null,
  authOptions: { globalAccessAuth: [], globalActionAuth: [] },
  documentMeta: { signingOrder: DocumentSigningOrder.PARALLEL },
  recipients: [
    {
      id: 77,
      token: 'tok_sms_1',
      email: 'firmante@example.com',
      name: 'Firmante',
      phone: '+34600123168',
      role: RecipientRole.APPROVER,
      signingStatus: SigningStatus.NOT_SIGNED,
      expiresAt: null,
      authOptions: { accessAuth: [], actionAuth },
      envelopeId: 'envelope_1234567890abcdef',
    },
  ],
});

describe('completeDocumentWithToken SMS verification guard (FV-01)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.field.findMany.mockResolvedValue([]);
    txMock.recipient.updateMany.mockResolvedValue({ count: 1 });
    txMock.documentAuditLog.create.mockResolvedValue({});
    prismaMock.envelope.findFirstOrThrow.mockResolvedValue({
      ...makeEnvelope([DocumentAuth.SMS]),
      recipients: [{ id: 77, signingStatus: SigningStatus.SIGNED, role: RecipientRole.APPROVER }],
    });
    prismaMock.envelope.findUniqueOrThrow.mockResolvedValue({
      ...makeEnvelope([DocumentAuth.SMS]),
      recipients: [{ id: 77, signingStatus: SigningStatus.SIGNED, role: RecipientRole.APPROVER }],
    });
  });

  it('blocks completion with UNAUTHORIZED when SMS OTP has not been verified', async () => {
    prismaMock.envelope.findFirst.mockResolvedValue(makeEnvelope([DocumentAuth.SMS]));
    txMock.recipient.findUnique.mockResolvedValue({
      phone: '+34600123168',
      smsVerificationOtp: {
        verifiedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        phoneHash: hashSmsPhoneNumber('+34600123168'),
      },
    });

    await expect(
      completeDocumentWithToken({ token: 'tok_sms_1', id: { type: 'envelopeId', id: 'envelope_1234567890abcdef' } }),
    ).rejects.toMatchObject({ code: AppErrorCode.UNAUTHORIZED });

    expect(txMock.recipient.updateMany).not.toHaveBeenCalled();
  });

  it('blocks completion when verified OTP belongs to a different phone number', async () => {
    prismaMock.envelope.findFirst.mockResolvedValue(makeEnvelope([DocumentAuth.SMS]));
    txMock.recipient.findUnique.mockResolvedValue({
      phone: '+34600999999',
      smsVerificationOtp: {
        verifiedAt: new Date(Date.now() - 5_000),
        expiresAt: new Date(Date.now() + 60_000),
        phoneHash: hashSmsPhoneNumber('+34600123168'),
      },
    });

    await expect(
      completeDocumentWithToken({ token: 'tok_sms_1', id: { type: 'envelopeId', id: 'envelope_1234567890abcdef' } }),
    ).rejects.toMatchObject({ code: AppErrorCode.UNAUTHORIZED });

    expect(txMock.recipient.updateMany).not.toHaveBeenCalled();
  });

  it('allows completion when SMS OTP is verified for the current phone before expiration', async () => {
    prismaMock.envelope.findFirst.mockResolvedValue(makeEnvelope([DocumentAuth.SMS]));
    txMock.recipient.findUnique.mockResolvedValue({
      phone: '+34600123168',
      smsVerificationOtp: {
        verifiedAt: new Date(Date.now() - 5_000),
        expiresAt: new Date(Date.now() + 60_000),
        phoneHash: hashSmsPhoneNumber('+34600123168'),
      },
    });

    await expect(
      completeDocumentWithToken({ token: 'tok_sms_1', id: { type: 'envelopeId', id: 'envelope_1234567890abcdef' } }),
    ).resolves.toBeUndefined();

    expect(txMock.recipient.updateMany).toHaveBeenCalledTimes(1);
  });
});
