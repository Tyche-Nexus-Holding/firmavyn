import { assertRateLimit } from '@documenso/lib/server-only/rate-limit/rate-limit-middleware';
import { requestSmsVerificationIpRateLimit } from '@documenso/lib/server-only/rate-limit/rate-limits';
import { sendSmsVerification } from '@documenso/lib/server-only/sms/send-sms-verification';

import { procedure } from '../trpc';
import {
  ZActionAuthRequestSmsRequestSchema,
  ZActionAuthRequestSmsResponseSchema,
} from './action-auth-request-sms.types';

export const actionAuthRequestSmsRoute = procedure
  .input(ZActionAuthRequestSmsRequestSchema)
  .output(ZActionAuthRequestSmsResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const ip = ctx.metadata.requestMetadata.ipAddress ?? 'unknown';

    assertRateLimit(await requestSmsVerificationIpRateLimit.check({ ip }));

    return await sendSmsVerification({
      recipientToken: input.token,
      requestMetadata: ctx.metadata.requestMetadata,
    });
  });
