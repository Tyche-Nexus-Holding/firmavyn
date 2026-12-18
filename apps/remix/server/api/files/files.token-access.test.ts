import { DocumentStatus } from '@prisma/client';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getOptionalSessionMock, isRecipientAuthorizedMock } = vi.hoisted(() => ({
  getOptionalSessionMock: vi.fn(),
  isRecipientAuthorizedMock: vi.fn(),
}));

vi.mock('@documenso/auth/server/lib/utils/get-session', () => ({
  getOptionalSession: getOptionalSessionMock,
}));

vi.mock('@documenso/lib/server-only/document/is-recipient-authorized', () => ({
  isRecipientAuthorized: isRecipientAuthorizedMock,
}));

import { validateTokenEnvelopeAccess } from './files.helpers';

const runCheck = async (params: Omit<Parameters<typeof validateTokenEnvelopeAccess>[0], 'c'>) => {
  const app = new Hono();
  app.get('/test', async (c) => {
    const denied = await validateTokenEnvelopeAccess({ c: c as never, ...params });
    return denied ?? c.json({ ok: true }, 200);
  });

  return await app.request('http://localhost/test');
};

const baseRecipient = {
  id: 1,
  email: 'signer@example.com',
  envelopeId: 'env_1',
  authOptions: null,
  expiresAt: null,
};

describe('validateTokenEnvelopeAccess (FV-04)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getOptionalSessionMock.mockResolvedValue({ session: null, user: null });
    isRecipientAuthorizedMock.mockResolvedValue(true);
  });

  it('denies deleted, DRAFT and CANCELLED envelopes with 404', async () => {
    const deletedRes = await runCheck({
      token: 'tok_1',
      envelope: { deletedAt: new Date(), status: DocumentStatus.PENDING, authOptions: null },
      recipient: baseRecipient,
    });
    expect(deletedRes.status).toBe(404);

    const draftRes = await runCheck({
      token: 'tok_1',
      envelope: { deletedAt: null, status: DocumentStatus.DRAFT, authOptions: null },
      recipient: baseRecipient,
    });
    expect(draftRes.status).toBe(404);

    const cancelledRes = await runCheck({
      token: 'tok_1',
      envelope: { deletedAt: null, status: DocumentStatus.CANCELLED, authOptions: null },
      recipient: baseRecipient,
    });
    expect(cancelledRes.status).toBe(404);
  });

  it('denies expired recipients with 403', async () => {
    const res = await runCheck({
      token: 'tok_1',
      envelope: { deletedAt: null, status: DocumentStatus.PENDING, authOptions: null },
      recipient: { ...baseRecipient, expiresAt: new Date(Date.now() - 60_000) },
    });

    expect(res.status).toBe(403);
  });

  it('denies when ACCESS auth fails with 401', async () => {
    isRecipientAuthorizedMock.mockResolvedValueOnce(false);

    const res = await runCheck({
      token: 'tok_1',
      envelope: { deletedAt: null, status: DocumentStatus.PENDING, authOptions: { globalAccessAuth: ['ACCOUNT'], globalActionAuth: [] } },
      recipient: baseRecipient,
    });

    expect(res.status).toBe(401);
    expect(isRecipientAuthorizedMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'ACCESS', recipient: baseRecipient }),
    );
  });

  it('allows valid non-expired recipient with passing ACCESS auth', async () => {
    const res = await runCheck({
      token: 'tok_1',
      envelope: { deletedAt: null, status: DocumentStatus.PENDING, authOptions: null },
      recipient: baseRecipient,
    });

    expect(res.status).toBe(200);
  });
});
