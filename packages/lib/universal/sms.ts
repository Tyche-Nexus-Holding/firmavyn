export const maskPhoneNumber = (phoneNumber: string): string => {
  const visiblePrefixLength = Math.min(3, Math.max(1, phoneNumber.length - 3));
  const hiddenLength = Math.max(1, phoneNumber.length - visiblePrefixLength - 3);

  return `${phoneNumber.slice(0, visiblePrefixLength)}${'*'.repeat(hiddenLength)}${phoneNumber.slice(-3)}`;
};

/**
 * Default allowed country calling codes for SMS verification: Spain and EU member states.
 * Override with `SMS_ALLOWED_COUNTRY_PREFIXES` (comma-separated, e.g. "+34,+33" or "*").
 */
export const DEFAULT_ALLOWED_SMS_COUNTRY_PREFIXES = [
  '+34', // Spain
  '+30', // Greece
  '+31', // Netherlands
  '+32', // Belgium
  '+33', // France
  '+351', // Portugal
  '+352', // Luxembourg
  '+353', // Ireland
  '+356', // Malta
  '+357', // Cyprus
  '+358', // Finland
  '+359', // Bulgaria
  '+36', // Hungary
  '+370', // Lithuania
  '+371', // Latvia
  '+372', // Estonia
  '+385', // Croatia
  '+386', // Slovenia
  '+39', // Italy
  '+40', // Romania
  '+420', // Czechia
  '+421', // Slovakia
  '+43', // Austria
  '+45', // Denmark
  '+46', // Sweden
  '+48', // Poland
  '+49', // Germany
] as const;

export const getAllowedSmsCountryPrefixes = (envValue?: string): string[] | '*' => {
  const raw = envValue ?? (typeof process !== 'undefined' ? process.env?.SMS_ALLOWED_COUNTRY_PREFIXES : undefined);

  if (!raw || !raw.trim()) {
    return [...DEFAULT_ALLOWED_SMS_COUNTRY_PREFIXES];
  }

  if (raw.trim() === '*') {
    return '*';
  }

  const prefixes = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => /^\+[1-9]\d{0,3}$/.test(entry));

  return prefixes.length > 0 ? prefixes : [...DEFAULT_ALLOWED_SMS_COUNTRY_PREFIXES];
};

export const isAllowedSmsPhonePrefix = (phone: string, allowedPrefixes?: string[] | '*'): boolean => {
  const prefixes = allowedPrefixes ?? getAllowedSmsCountryPrefixes();

  if (prefixes === '*') {
    return true;
  }

  const normalized = phone.trim();

  return prefixes.some((prefix) => normalized.startsWith(prefix));
};
