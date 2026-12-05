/**
 * English wording of the clickable demo of the member app, which the Pages
 * preview serves at `/demo/` (`apps/member/demo`). Nothing else shows it.
 *
 * It is a catalogue of its own, beside `../en.ts`, because the member app's
 * normal export, and so the container image, must carry nothing of the demo:
 * only the demo's routes and its build script import `@app/i18n/demo`, and a
 * browser test of the normal export (`apps/member/e2e/bundle.spec.ts`) fails
 * if one of these sentences is found in it.
 *
 * The demo answers the app's calls in the browser and keeps nothing once the
 * tab is closed. Where the real service emails a code, the demo shows it on
 * the screen instead (`demo.code`). `{code}` is the code the demo accepts.
 */
export const demoEn = {
  // On every screen of the demo, above the app.
  'demo.banner': 'Demo — nothing is saved, no email is sent',
  'demo.code': 'Demo code: {code}',
  'demo.noCode':
    'In the demo, no account uses this address, so no code would arrive. Sign up from the invitation link first, or use the address you signed up with.',

  // The start page at /demo/: plain HTML, no script.
  'demo.start.pageTitle': 'Demo of the member app',
  'demo.start.title': 'Try the member app',
  'demo.start.intro':
    'This is a demo of how a new member joins, signs in and deletes their account. It runs only in your browser: nothing you type is sent anywhere or kept once you close the tab, and no email is sent. Where the real app emails a code, the demo shows it at the top of the screen.',
  'demo.start.begin': 'Start the demo',
  'demo.start.beginHint': 'Opens an invitation link, as a new member would receive it.',
  'demo.start.notValid': 'See an invitation that is no longer valid',
  'demo.start.signIn': 'Go to the sign-in screen',
  'demo.start.addresses':
    'Any email address of the usual form works, such as name@example.com. Profiles are switched off, as they are in the pilot.',
  'demo.start.preview': 'Back to the site preview',
} as const;

export type DemoMessageKey = keyof typeof demoEn;
