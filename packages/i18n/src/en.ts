/**
 * English wording, the first locale and the fallback for every other one.
 *
 * Keys are grouped by surface and screen. A `{name}` placeholder is replaced
 * when the message is looked up; `{productName}` is always available.
 *
 * The product's display name is written here once, in `product.name`, and
 * nowhere else in the code. The current name is a codename: renaming the
 * product is a change to that one line.
 */
export const en = {
  'product.name': 'Veo',

  // Member app: home screen, shown until member features exist.
  'member.home.title': '{productName}',
  'member.home.body': 'We are getting {productName} ready. Please check back soon.',

  // Member app: start-up, while the app reads its configuration.
  'member.loading.label': 'Loading. Please wait.',

  // Member app: the service cannot be reached (no network, timeout, or a failure on our side).
  'member.cannotConnect.title': 'Cannot connect',
  'member.cannotConnect.body':
    'We could not reach {productName}. Check your internet connection and try again.',
  'member.cannotConnect.retry': 'Try again',

  // Member app, Android and iOS only: the installed version is no longer supported.
  'member.updateRequired.title': 'Update required',
  'member.updateRequired.body':
    'This version of {productName} is no longer supported. Update the app to keep using it.',
  'member.updateRequired.action.android': 'Update on Google Play',
  'member.updateRequired.action.ios': 'Update on the App Store',

  // Public site: landing page.
  'site.landing.title': '{productName}',
  'site.landing.metaDescription':
    '{productName} is a verified community for people around a voluntary exit, starting in India.',
  'site.landing.heading': '{productName}',
  'site.landing.description':
    '{productName} is a verified community for people around a voluntary exit, starting in India.',
  'site.landing.audience':
    'It is for people who are considering a voluntary exit, going through one, or have completed one.',
  'site.landing.status': 'We are getting {productName} ready. Please check back soon.',

  // Public site: a path the site does not serve.
  'site.notFound.title': 'Page not found',
  'site.notFound.heading': 'Page not found',
  'site.notFound.body': 'We could not find the page you were looking for.',
  'site.notFound.homeLink': 'Go to the {productName} home page',
} as const;
