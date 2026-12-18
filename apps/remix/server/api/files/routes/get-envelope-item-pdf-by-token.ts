import { prisma } from '@documenso/prisma';
import { sValidator } from '@hono/standard-validator';
import type { Prisma } from '@prisma/client';
import { Hono } from 'hono';
import { z } from 'zod';

import type { HonoEnv } from '../../../router';
import { BLOCKED_TOKEN_FILE_STATUSES, validateTokenEnvelopeAccess } from '../files.helpers';
import { handleEnvelopeItemPdfRequest } from './get-envelope-item-pdf';

const route = new Hono<HonoEnv>();

const ZGetEnvelopeItemByTokenParamsSchema = z.object({
  token: z.string().min(1),
  envelopeId: z.string().min(1),
  envelopeItemId: z.string().min(1),
  documentDataId: z.string().min(1),
  version: z.enum(['initial', 'current']),
});

/**
 * Returns a PDF file for an envelope item using a token.
 */
route.get(
  '/token/:token/envelope/:envelopeId/envelopeItem/:envelopeItemId/dataId/:documentDataId/:version/item.pdf',
  sValidator('param', ZGetEnvelopeItemByTokenParamsSchema),
  async (c) => {
    const { token, envelopeId, envelopeItemId, documentDataId, version } = c.req.valid('param');

    if (!token) {
      return c.json({ error: 'Not found' }, 404);
    }

    const isQrToken = token.startsWith('qr_');

    // Recipient token based query.
    let envelopeItemWhereQuery: Prisma.EnvelopeItemWhereInput = {
      id: envelopeItemId,
      documentDataId,
      envelope: {
        id: envelopeId,
        deletedAt: null,
        status: {
          notIn: BLOCKED_TOKEN_FILE_STATUSES,
        },
        recipients: {
          some: {
            token,
          },
        },
      },
    };

    // QR token based query.
    if (isQrToken) {
      envelopeItemWhereQuery = {
        id: envelopeItemId,
        documentDataId,
        envelope: {
          id: envelopeId,
          deletedAt: null,
          status: {
            notIn: BLOCKED_TOKEN_FILE_STATUSES,
          },
          qrToken: token,
        },
      };
    }

    // Validate envelope access.
    const envelopeItem = await prisma.envelopeItem.findFirst({
      where: envelopeItemWhereQuery,
      include: {
        documentData: true,
        envelope: {
          include: {
            recipients: isQrToken
              ? false
              : {
                  where: {
                    token,
                  },
                },
          },
        },
      },
    });

    if (!envelopeItem) {
      return c.json({ error: 'Not found' }, 404);
    }

    const recipient =
      !isQrToken && Array.isArray(envelopeItem.envelope.recipients)
        ? envelopeItem.envelope.recipients[0]
        : null;

    const deniedResponse = await validateTokenEnvelopeAccess({
      c,
      token,
      envelope: envelopeItem.envelope,
      recipient,
    });

    if (deniedResponse) {
      return deniedResponse;
    }

    return await handleEnvelopeItemPdfRequest({
      c,
      envelopeItem,
      version,
      cacheStrategy: 'private',
    });
  },
);

export default route;
