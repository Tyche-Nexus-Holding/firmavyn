/**
 * Datos de marca y titular de Firmavyn.
 *
 * Firmavyn es una aplicación de Nexovyn, marca comercial de Tyche Nexus Holding S.L.
 * Este fichero es público (repositorio AGPL): aquí solo van datos que también se
 * publican en el aviso legal. Nunca claves ni datos privados.
 */
export const FIRMAVYN_APP_NAME = 'Firmavyn';

export const FIRMAVYN_BRAND = 'Nexovyn';

export const FIRMAVYN_LEGAL_ENTITY = 'Tyche Nexus Holding S.L.';

export const FIRMAVYN_LEGAL_ENTITY_NIF = 'B44920353';

export const FIRMAVYN_LEGAL_LINE = `${FIRMAVYN_APP_NAME} · ${FIRMAVYN_BRAND}, marca comercial de ${FIRMAVYN_LEGAL_ENTITY} (NIF ${FIRMAVYN_LEGAL_ENTITY_NIF})`;

/** Línea corta para el pie de cada página del certificado y del informe de auditoría. */
export const FIRMAVYN_PDF_FOOTER_LINE = `${FIRMAVYN_APP_NAME} · ${FIRMAVYN_BRAND}, marca comercial de ${FIRMAVYN_LEGAL_ENTITY} · NIF ${FIRMAVYN_LEGAL_ENTITY_NIF}`;

export const FIRMAVYN_WEBSITE_URL = 'https://firmavyn.nexovyn.es';

export const FIRMAVYN_SOURCE_CODE_URL = 'https://github.com/Tyche-Nexus-Holding/firmavyn';

export const FIRMAVYN_UPSTREAM_URL = 'https://github.com/documenso/documenso';

/** Rutas de los textos legales estáticos (apps/remix/public/legal). */
export const FIRMAVYN_LEGAL_PATHS = {
  terms: '/legal/terminos.html',
  privacy: '/legal/privacidad.html',
  imprint: '/legal/aviso-legal.html',
} as const;
