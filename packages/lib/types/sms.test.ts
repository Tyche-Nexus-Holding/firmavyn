import { afterEach, describe, expect, it } from 'vitest';

import { isAllowedSmsPhonePrefix, ZSmsPhoneNumberSchema } from './sms';

describe('ZSmsPhoneNumberSchema (FV-03)', () => {
  const originalAllowed = process.env.SMS_ALLOWED_COUNTRY_PREFIXES;

  afterEach(() => {
    if (originalAllowed === undefined) {
      delete process.env.SMS_ALLOWED_COUNTRY_PREFIXES;
    } else {
      process.env.SMS_ALLOWED_COUNTRY_PREFIXES = originalAllowed;
    }
  });

  it('accepts Spanish and EU E.164 numbers by default', () => {
    delete process.env.SMS_ALLOWED_COUNTRY_PREFIXES;

    expect(ZSmsPhoneNumberSchema.safeParse('+34600123168').success).toBe(true);
    expect(ZSmsPhoneNumberSchema.safeParse('+33612345678').success).toBe(true);
    expect(ZSmsPhoneNumberSchema.safeParse('+351912345678').success).toBe(true);
  });

  it('rejects non-EU international numbers by default to prevent SMS pumping', () => {
    delete process.env.SMS_ALLOWED_COUNTRY_PREFIXES;

    expect(ZSmsPhoneNumberSchema.safeParse('+14155552671').success).toBe(false);
    expect(ZSmsPhoneNumberSchema.safeParse('+8821600000000').success).toBe(false);
    expect(isAllowedSmsPhonePrefix('+14155552671')).toBe(false);
  });

  it('allows custom prefixes via SMS_ALLOWED_COUNTRY_PREFIXES', () => {
    process.env.SMS_ALLOWED_COUNTRY_PREFIXES = '+34,+1';

    expect(ZSmsPhoneNumberSchema.safeParse('+14155552671').success).toBe(true);
    expect(ZSmsPhoneNumberSchema.safeParse('+34600123168').success).toBe(true);
    expect(ZSmsPhoneNumberSchema.safeParse('+33612345678').success).toBe(false);

    process.env.SMS_ALLOWED_COUNTRY_PREFIXES = '*';
    expect(ZSmsPhoneNumberSchema.safeParse('+447911123456').success).toBe(true);
  });

  it('rejects malformed and non-E.164 numbers', () => {
    expect(ZSmsPhoneNumberSchema.safeParse('600123168').success).toBe(false);
    expect(ZSmsPhoneNumberSchema.safeParse('+34 600 123 168').success).toBe(false);
    expect(ZSmsPhoneNumberSchema.safeParse('+3460012316').success).toBe(false);
  });
});
