import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { i18n, type MessageDescriptor } from '@lingui/core';

export const appMetaTags = (title?: MessageDescriptor) => {
  const description =
    'Firmavyn, la firma electrónica de Nexovyn: envía contratos y documentos para firmar desde el móvil o el ordenador, con certificado de firma e informe de auditoría. Plan gratis y plan Básico desde 4,99 €/mes.';

  return [
    {
      title: title ? `${i18n._(title)} - Firmavyn` : 'Firmavyn',
    },
    {
      name: 'description',
      content: description,
    },
    {
      name: 'keywords',
      content: 'Firmavyn, Nexovyn, firma electrónica, firmar contratos, firma digital, firma online, eIDAS, España',
    },
    {
      name: 'author',
      content: 'Nexovyn (Tyche Nexus Holding S.L.)',
    },
    {
      name: 'robots',
      content: 'index, follow',
    },
    {
      property: 'og:title',
      content: 'Firmavyn - Firma electrónica de Nexovyn',
    },
    {
      property: 'og:description',
      content: description,
    },
    {
      property: 'og:image',
      content: `${NEXT_PUBLIC_WEBAPP_URL()}/opengraph-image.jpg`,
    },
    {
      property: 'og:type',
      content: 'website',
    },
    {
      name: 'twitter:card',
      content: 'summary_large_image',
    },
    {
      name: 'twitter:site',
      content: '@nexovyn',
    },
    {
      name: 'twitter:description',
      content: description,
    },
    {
      name: 'twitter:image',
      content: `${NEXT_PUBLIC_WEBAPP_URL()}/opengraph-image.jpg`,
    },
  ];
};
