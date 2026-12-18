import { FieldType } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { isRecipientAuthorizedMock } = vi.hoisted(() => ({
  isRecipientAuthorizedMock: vi.fn(),
}));

vi.mock('./is-recipient-authorized', () => ({
  isRecipientAuthorized: isRecipientAuthorizedMock,
}));

import { AppErrorCode } from '../../errors/app-error';
import { DocumentAuth } from '../../types/document-auth';
import { validateFieldAuth } from './validate-field-auth';

const baseRecipient = {
  id: 1,
  authOptions: {
    accessAuth: [],
    actionAuth: [DocumentAuth.SMS],
  },
  email: 'signer@example.com',
  envelopeId: 'env_1',
};

const baseDocumentAuth = {
  globalAccessAuth: [],
  globalActionAuth: [],
};

describe('validateFieldAuth (FV-01)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('enforces actionAuth on FREE_SIGNATURE fields and forwards requestMetadata', async () => {
    isRecipientAuthorizedMock.mockResolvedValueOnce(true);

    const requestMetadata = { ipAddress: '198.51.100.10', userAgent: 'Vitest/1.0' };
    const result = await validateFieldAuth({
      documentAuthOptions: baseDocumentAuth,
      recipient: baseRecipient,
      field: { type: FieldType.FREE_SIGNATURE } as never,
      authOptions: { type: DocumentAuth.SMS, code: '123456' },
      requestMetadata,
    });

    expect(result).toBe(DocumentAuth.SMS);
    expect(isRecipientAuthorizedMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'ACTION',
        requestMetadata,
      }),
    );
  });

  it('rejects unauthorized FREE_SIGNATURE fields with UNAUTHORIZED', async () => {
    isRecipientAuthorizedMock.mockResolvedValueOnce(false);

    await expect(
      validateFieldAuth({
        documentAuthOptions: baseDocumentAuth,
        recipient: baseRecipient,
        field: { type: FieldType.FREE_SIGNATURE } as never,
      }),
    ).rejects.toMatchObject({ code: AppErrorCode.UNAUTHORIZED });
  });

  it('does not require actionAuth on non-signature fields', async () => {
    const result = await validateFieldAuth({
      documentAuthOptions: baseDocumentAuth,
      recipient: baseRecipient,
      field: { type: FieldType.TEXT } as never,
    });

    expect(result).toBeUndefined();
    expect(isRecipientAuthorizedMock).not.toHaveBeenCalled();
  });
});
