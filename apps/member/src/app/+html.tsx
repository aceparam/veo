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
        {/*
          No zoom limit: people must be able to enlarge the page.
          `interactive-widget=resizes-content` asks a phone browser to make the
          page shorter when its keyboard opens, instead of laying the keyboard
          over the page, so the field being typed in and the button under it
          can be kept in view. Chrome on Android follows it; Safari ignores it.
        */}
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no, interactive-widget=resizes-content"
        />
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
