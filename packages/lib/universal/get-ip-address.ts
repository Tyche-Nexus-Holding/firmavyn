export type GetIpAddressOptions = {
  trustCloudflareIp?: boolean;
  trustedProxyCount?: number;
};

const parseTrustedProxyCount = (rawValue: string | undefined): number => {
  if (!rawValue) {
    return 1;
  }

  const parsed = Number.parseInt(rawValue, 10);

  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
};

const extractTrustedForwardedIp = (forwardedHeader: string, trustedProxyCount: number): string | null => {
  const parts = forwardedHeader
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (parts.length === 0) {
    return null;
  }

  // Proxies append the connecting peer IP at the end of X-Forwarded-For.
  // Never blindly take index 0, which is attacker-controlled.
  const index = Math.max(0, parts.length - trustedProxyCount);

  return parts[index] ?? null;
};

export const getIpAddress = (req: Request, options?: GetIpAddressOptions) => {
  const env = typeof process !== 'undefined' ? process.env : undefined;
  const trustCloudflareIp = options?.trustCloudflareIp ?? env?.TRUST_CLOUDFLARE_IP === 'true';
  const trustedProxyCount = options?.trustedProxyCount ?? parseTrustedProxyCount(env?.TRUSTED_PROXY_COUNT);

  if (trustCloudflareIp) {
    const cfConnectingIp = req.headers.get('cf-connecting-ip')?.trim();

    if (cfConnectingIp) {
      return cfConnectingIp;
    }

    const trueClientIp = req.headers.get('true-client-ip')?.trim();

    if (trueClientIp) {
      return trueClientIp;
    }
  }

  const realIp = req.headers.get('x-real-ip')?.trim();

  if (realIp) {
    return realIp;
  }

  const forwarded = req.headers.get('x-forwarded-for');

  if (forwarded) {
    const trustedForwardedIp = extractTrustedForwardedIp(forwarded, trustedProxyCount);

    if (trustedForwardedIp) {
      return trustedForwardedIp;
    }
  }

  const clientIp = req.headers.get('x-client-ip')?.trim();

  if (clientIp) {
    return clientIp;
  }

  throw new Error('No IP address found');
};
