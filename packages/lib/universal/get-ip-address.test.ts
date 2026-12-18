import { afterEach, describe, expect, it } from 'vitest';

import { getIpAddress } from './get-ip-address';

describe('getIpAddress (FV-02)', () => {
  const originalTrustCf = process.env.TRUST_CLOUDFLARE_IP;
  const originalProxyCount = process.env.TRUSTED_PROXY_COUNT;

  afterEach(() => {
    if (originalTrustCf === undefined) {
      delete process.env.TRUST_CLOUDFLARE_IP;
    } else {
      process.env.TRUST_CLOUDFLARE_IP = originalTrustCf;
    }

    if (originalProxyCount === undefined) {
      delete process.env.TRUSTED_PROXY_COUNT;
    } else {
      process.env.TRUSTED_PROXY_COUNT = originalProxyCount;
    }
  });

  it('prioritizes cf-connecting-ip over spoofed x-forwarded-for when TRUST_CLOUDFLARE_IP=true', () => {
    process.env.TRUST_CLOUDFLARE_IP = 'true';

    const req = new Request('https://firmavyn.es/api/trpc', {
      headers: {
        'x-forwarded-for': '203.0.113.99, 198.51.100.20',
        'cf-connecting-ip': '198.51.100.20',
      },
    });

    expect(getIpAddress(req)).toBe('198.51.100.20');
  });

  it('never trusts spoofed x-forwarded-for[0] and uses the rightmost trusted hop', () => {
    delete process.env.TRUST_CLOUDFLARE_IP;

    const req = new Request('https://firmavyn.es/api/trpc', {
      headers: {
        'x-forwarded-for': '1.2.3.4, 198.51.100.42',
        'cf-connecting-ip': '5.6.7.8',
      },
    });

    expect(getIpAddress(req)).toBe('198.51.100.42');
  });

  it('supports TRUSTED_PROXY_COUNT for multi-hop proxies', () => {
    delete process.env.TRUST_CLOUDFLARE_IP;
    process.env.TRUSTED_PROXY_COUNT = '2';

    const req = new Request('https://firmavyn.es/api/trpc', {
      headers: {
        'x-forwarded-for': '9.9.9.9, 198.51.100.77, 10.0.0.2',
      },
    });

    expect(getIpAddress(req)).toBe('198.51.100.77');
  });
});
