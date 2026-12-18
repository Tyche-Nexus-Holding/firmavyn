import type { SmsProvider, SmsSendResult } from './sms-provider';

const BREVO_SMS_ENDPOINT = 'https://api.brevo.com/v3/transactionalSMS/send';
const BREVO_SMS_TIMEOUT_MS = 10_000;

export const BREVO_DEFAULT_SMS_SENDER = 'Firmavyn';

type BrevoSmsProviderOptions = {
  apiKey: string;
  sender?: string;
  fetchImplementation?: typeof fetch;
};

type BrevoSmsResponse = {
  reference?: string;
  messageId?: number;
  smsCount?: number;
  usedCredits?: number;
  remainingCredits?: number;
};

/**
 * Brevo (Sendinblue SAS) transactional SMS.
 *
 * The sender is an alphanumeric name of up to 11 characters (default `Firmavyn`).
 * The recipient is sent with its country code and without the leading `+`.
 * Errors never include the API key, the phone number or the message text.
 */
export const createBrevoSmsProvider = ({
  apiKey,
  sender = BREVO_DEFAULT_SMS_SENDER,
  fetchImplementation = fetch,
}: BrevoSmsProviderOptions): SmsProvider => ({
  send: async (to, text): Promise<SmsSendResult> => {
    let response: Response;

    try {
      response = await fetchImplementation(BREVO_SMS_ENDPOINT, {
        method: 'POST',
        headers: {
          'api-key': apiKey,
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          sender,
          recipient: to.replace(/^\+/, ''),
          content: text,
          type: 'transactional',
        }),
        signal: AbortSignal.timeout(BREVO_SMS_TIMEOUT_MS),
      });
    } catch {
      return { ok: false, error: 'SMS provider unavailable' };
    }

    if (!response.ok) {
      return { ok: false, error: 'SMS provider request failed' };
    }

    const data = (await response.json().catch(() => null)) as BrevoSmsResponse | null;

    if (!data || (data.messageId === undefined && data.reference === undefined)) {
      return { ok: false, error: 'SMS provider rejected the request' };
    }

    return {
      ok: true,
      cost: data.usedCredits,
      currency: data.usedCredits === undefined ? undefined : 'BREVO_CREDITS',
    };
  },
});
