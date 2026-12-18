import { describe, expect, it, vi } from 'vitest';

import { BREVO_DEFAULT_SMS_SENDER, createBrevoSmsProvider } from './brevo-sms-provider';

const testMessage = 'Firmavyn: tu código para firmar es 123456. Caduca en 10 min. No lo compartas.';

describe('BrevoSmsProvider', () => {
  it('sends a transactional SMS with the expected request', async () => {
    const fetchImplementation = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          reference: 'ref-1',
          messageId: 1511882900176220,
          smsCount: 1,
          usedCredits: 1,
          remainingCredits: 99,
        }),
        { status: 201 },
      ),
    );
    const provider = createBrevoSmsProvider({ apiKey: 'test-key', fetchImplementation });

    await expect(provider.send('+34600123168', testMessage)).resolves.toEqual({
      ok: true,
      cost: 1,
      currency: 'BREVO_CREDITS',
    });

    const [url, request] = fetchImplementation.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/transactionalSMS/send');
    expect(request.method).toBe('POST');
    expect(request.headers['api-key']).toBe('test-key');
    expect(request.headers['content-type']).toBe('application/json');
    expect(request.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(request.body)).toEqual({
      sender: BREVO_DEFAULT_SMS_SENDER,
      recipient: '34600123168',
      content: testMessage,
      type: 'transactional',
    });
  });

  it('uses a custom sender when configured', async () => {
    const fetchImplementation = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ messageId: 1 }), { status: 201 }));
    const provider = createBrevoSmsProvider({ apiKey: 'test-key', sender: 'Nexovyn', fetchImplementation });

    await expect(provider.send('+34600123168', testMessage)).resolves.toMatchObject({ ok: true });
    expect(JSON.parse(fetchImplementation.mock.calls[0][1].body).sender).toBe('Nexovyn');
  });

  it('returns a safe error when the API rejects the request', async () => {
    const provider = createBrevoSmsProvider({
      apiKey: 'test-key',
      fetchImplementation: vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ code: 'not_enough_credits', message: 'Not enough credits' }), { status: 402 }),
        ),
    });

    const result = await provider.send('+34600123168', testMessage);

    expect(result).toEqual({ ok: false, error: 'SMS provider request failed' });
    expect(JSON.stringify(result)).not.toContain('34600123168');
    expect(JSON.stringify(result)).not.toContain('test-key');
  });

  it('returns a safe error when the network fails', async () => {
    const provider = createBrevoSmsProvider({
      apiKey: 'test-key',
      fetchImplementation: vi.fn().mockRejectedValue(new Error('getaddrinfo ENOTFOUND api.brevo.com')),
    });

    await expect(provider.send('+34600123168', testMessage)).resolves.toEqual({
      ok: false,
      error: 'SMS provider unavailable',
    });
  });

  it('treats an unexpected response body as a failure', async () => {
    const provider = createBrevoSmsProvider({
      apiKey: 'test-key',
      fetchImplementation: vi.fn().mockResolvedValue(new Response('not json', { status: 201 })),
    });

    await expect(provider.send('+34600123168', testMessage)).resolves.toEqual({
      ok: false,
      error: 'SMS provider rejected the request',
    });
  });
});
