import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

import { locale, t } from '../i18n';

/**
 * The HTML document around every page of the web export. It is rendered once,
 * while the export is built, and does not exist on Android or iOS.
 *
 * `headNodes` and `bodyNodes` are the router's own additions: the style sheet
 * and the scripts. Leaving them out produces a page that never starts.
 */
export default function Root({ children }: PropsWithChildren) {
  const { htmlAttributes, headNodes, bodyAttributes, bodyNodes } = useServerDocumentContext();

  return (
    <html {...htmlAttributes} lang={locale}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        {/* No zoom limit: people must be able to enlarge the page. */}
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        {/*
          Member areas must never appear in search results. The instruction is
          in the page itself so it holds wherever the export is hosted; the
          host should send the same as an `X-Robots-Tag` header.
        */}
        <meta name="robots" content="noindex, nofollow" />
        <title>{t('product.name')}</title>
        <ScrollViewStyleReset />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
