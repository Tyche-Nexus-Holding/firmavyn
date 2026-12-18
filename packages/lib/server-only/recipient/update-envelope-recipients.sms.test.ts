import { DocumentStatus, EnvelopeType, RecipientRole, SendStatus, SigningStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, txMock } = vi.hoisted(() => {
  const tx = {
    recipient: {
      update: vi.fn(),
    },
    smsVerificationOtp: {
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    field: {
      deleteMany: vi.fn(),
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
      },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => await fn(tx)),
    },
  };
});

vi.mock('@documenso/prisma', () => ({
  prisma: prismaMock,
}));

vi.mock('../envelope/assert-envelope-mutable', () => ({
  assertEnvelopeMutable: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../team/get-team', () => ({
  getTeamById: vi.fn().mockResolvedValue({ id: 10 }),
}));

import { updateEnvelopeRecipients } from './update-envelope-recipients';

const baseRecipient = {
  id: 5,
  name: 'Alice',
  email: 'alice@example.com',
  phone: '+34600123168',
  role: RecipientRole.SIGNER,
  signingOrder: 1,
  signingStatus: SigningStatus.NOT_SIGNED,
  sendStatus: SendStatus.NOT_SENT,
  authOptions: { accessAuth: [], actionAuth: [] },
  envelopeId: 'envelope_1234567890abcdef',
};

describe('updateEnvelopeRecipients SMS OTP invalidation (FV-05)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.envelope.findFirst.mockResolvedValue({
      id: 'envelope_1234567890abcdef',
      secondaryId: 'document_101',
      type: EnvelopeType.DOCUMENT,
      status: DocumentStatus.PENDING,
      signatureLevel: 'SIMPLE',
      team: { organisation: { organisationClaim: { flags: { smsVerification: true } } } },
      fields: [],
      recipients: [baseRecipient],
    });
  });

  it('invalidates smsVerificationOtp when recipient.phone changes', async () => {
    txMock.recipient.update.mockResolvedValue({
      ...baseRecipient,
      phone: '+34600999888',
      fields: [],
    });

    await updateEnvelopeRecipients({
      userId: 1,
      teamId: 10,
      id: { type: 'envelopeId', id: 'envelope_1234567890abcdef' },
      recipients: [{ id: 5, phone: '+34600999888' }],
      requestMetadata: {
        requestMetadata: {},
        source: 'app',
        auth: 'session',
      },
    });

    expect(txMock.smsVerificationOtp.deleteMany).toHaveBeenCalledWith({
      where: { recipientId: 5 },
    });
  });

  it('does not delete smsVerificationOtp when recipient.phone is unchanged', async () => {
    txMock.recipient.update.mockResolvedValue({
      ...baseRecipient,
      name: 'Alice Updated',
      fields: [],
    });

    await updateEnvelopeRecipients({
      userId: 1,
      teamId: 10,
      id: { type: 'envelopeId', id: 'envelope_1234567890abcdef' },
      recipients: [{ id: 5, name: 'Alice Updated' }],
      requestMetadata: {
        requestMetadata: {},
        source: 'app',
        auth: 'session',
      },
    });

    expect(txMock.smsVerificationOtp.deleteMany).not.toHaveBeenCalled();
  });
});
