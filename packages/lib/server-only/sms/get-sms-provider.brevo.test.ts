import { afterEach, describe, expect, it } from 'vitest';

import { getSmsProvider } from './get-sms-provider';

const keys = ['SMS_PROVIDER', 'BREVO_API_KEY', 'BREVO_SMS_SENDER'] as const;
const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of keys) {
    if (original[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = original[key];
    }
  }
});

describe('getSmsProvider with Brevo', () => {
  it('returns a Brevo provider when SMS_PROVIDER=brevo and the key is set', () => {
    process.env.SMS_PROVIDER = 'brevo';
    process.env.BREVO_API_KEY = 'test-key';

    expect(typeof getSmsProvider().send).toBe('function');
  });

  it('fails when SMS_PROVIDER=brevo has no API key', () => {
    process.env.SMS_PROVIDER = 'brevo';
    delete process.env.BREVO_API_KEY;

    expect(() => getSmsProvider()).toThrow('Brevo SMS provider is missing its API key');
  });
});
