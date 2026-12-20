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
 *
 * `demo.state.<id>.label` and `.about` name and describe each link of the
 * start page's screen index, one for each state in
 * `apps/member/demo/states.ts`. `{email}` is the sample account's address
 * and `{contactAddress}` the placeholder contact address.
 */
export const demoEn = {
  // On every screen of the demo, above the app.
  'demo.banner': 'Demo with sample data — nothing is sent or kept, and no email is sent',
  'demo.preview': 'Preview: profiles are switched off in the pilot',
  'demo.code': 'Demo code: {code}',
  'demo.noCode':
    'In the demo, no account uses this address, so no code would arrive. Sign up from the invitation link first, or use the address you signed up with.',

  // The start page at /demo/: plain HTML, no script.
  'demo.start.pageTitle': 'Demo of the member app',
  'demo.start.title': 'Try the member app',
  'demo.start.intro':
    'This is a demo of the member app, with sample data. It runs only in your browser: nothing you type is sent anywhere or kept once you close the tab, and no email is sent. Where the real app emails a code, the demo shows it at the top of the screen.',
  'demo.start.begin': 'Start the demo',
  'demo.start.beginHint':
    'Opens an invitation link, as a new member would receive it, and goes on from there: sign up, sign in, your account, deleting it.',
  'demo.start.addresses':
    'Any email address of the usual form works, such as name@example.com. The screens below that start signed in use a sample account, {email}.',

  // The screen index on the start page: each link opens the app in one state.
  'demo.start.index.title': 'Jump to any screen',
  'demo.start.index.intro':
    'Each link opens the app at one screen, already in the state described, with sample data. Opening a link starts the demo afresh.',
  'demo.start.group.joining': 'Joining and signing in',
  'demo.start.group.signedIn': 'Signed in with the sample account',
  'demo.start.group.shell': 'When the app cannot carry on',
  'demo.start.group.profiles': 'Preview — switched off in the pilot',
  'demo.start.group.profiles.about':
    'Member profiles are built but switched off in the pilot, until terms and a privacy notice that describe them are in force. Here they are switched on with invented sample members: no name or employer is a real person or company.',
  'demo.start.site.title': 'The public site preview',
  'demo.start.preview': 'The landing page of the site preview',
  'demo.start.terms': 'The terms, as drafted so far',
  'demo.start.privacy': 'The privacy notice, as drafted so far',

  'demo.state.start.label': 'Sign-up from a valid invitation link',
  'demo.state.start.about':
    'What a new member sees on opening their invitation link: an email address to give and three agreements.',
  'demo.state.invitation-typed.label': 'Typing an invitation code by hand',
  'demo.state.invitation-typed.about':
    'An invitation opened without its code, as on Android and iOS, where the code is pasted in. The code demo-invitation works.',
  'demo.state.invitation-not-valid.label': 'An invitation that is no longer valid',
  'demo.state.invitation-not-valid.about': 'Used, expired or withdrawn: one message for all three.',
  'demo.state.sign-up-unavailable.label': 'Sign-up when it cannot be offered',
  'demo.state.sign-up-unavailable.about':
    'When the service has not said which terms and privacy notice are in force.',
  'demo.state.code-after-sign-up.label': 'Entering the code after sign-up',
  'demo.state.code-after-sign-up.about':
    'Signing up as the sample address. The code is in the band at the top, where the real service emails it.',
  'demo.state.signed-out.label': 'The sign-in screen, signed out',
  'demo.state.signed-out.about':
    'Sign in with the sample account to get a code; any other address gets none, as with the real service.',
  'demo.state.code-after-sign-in.label': 'Entering the code after sign-in',
  'demo.state.code-after-sign-in.about':
    'Signing in as the sample account. The code is in the band at the top.',
  'demo.state.home.label': 'The home screen, signed in',
  'demo.state.home.about': 'What a member sees once signed in during the pilot.',
  'demo.state.account.label': 'The account screen and its agreements',
  'demo.state.account.about':
    'The address, when it joined, the three agreements given at sign-up, sign-out and the way to delete the account.',
  'demo.state.delete-account.label': 'Deleting the account: what it removes',
  'demo.state.delete-account.about':
    'What deleting removes and what is kept, before a confirmation code is sent.',
  'demo.state.delete-account-code.label': 'Deleting the account: the confirmation code',
  'demo.state.delete-account-code.about':
    'The code is in the band at the top. Entering it deletes the sample account.',
  'demo.state.account-deleted.label': 'After the account is deleted',
  'demo.state.account-deleted.about': 'The confirmation a member sees once the account is gone.',
  'demo.state.cannot-connect.label': 'When the service cannot be reached',
  'demo.state.cannot-connect.about':
    'Shown when there is no network or the service fails. Trying again works here.',
  'demo.state.update-required.label': 'Update required, in the Android and iPhone apps',
  'demo.state.update-required.about':
    'Shown by an installed app that is too old. The web app never shows it, and here its button opens nothing.',
  'demo.state.profiles-home.label': 'The home screen with profiles on',
  'demo.state.profiles-home.about': 'Adds the way to your own profile and to the members list.',
  'demo.state.members.label': 'The list of members with a profile',
  'demo.state.members.about': 'Invented sample members, by name, and your own sample profile.',
  'demo.state.members-none.label': 'The list of members, before anyone has a profile',
  'demo.state.members-none.about': 'What the list says while it is empty.',
  'demo.state.member-profile.label': 'One member profile in full',
  'demo.state.member-profile.about':
    'An invented member: what they wrote, marked as written by them and not checked.',
  'demo.state.report-profile.label': 'Reporting a member profile',
  'demo.state.report-profile.about':
    'The report link at the foot of a profile opens your own email app with a message to {contactAddress}, a placeholder. The demo itself sends nothing.',
  'demo.state.member-profile-gone.label': 'A profile that is no longer there',
  'demo.state.member-profile-gone.about':
    'Deleted by its member, or hidden or removed after a report: one message for all three.',
  'demo.state.profile-new.label': 'Creating your profile, with the agreement',
  'demo.state.profile-new.about':
    'The form, and the agreement to show your profile to every member, asked before the first save.',
  'demo.state.profile-edit.label': 'Editing or deleting your profile',
  'demo.state.profile-edit.about': 'A saved sample profile to change, save or delete.',
  'demo.state.profile-agreement-again.label': 'The profile agreement, asked again',
  'demo.state.profile-agreement-again.about':
    'As after the documents change: press Save, and the agreement is asked for again.',
  'demo.state.profiles-account.label': 'The account screen with the profile agreement',
  'demo.state.profiles-account.about':
    'The account also lists the agreement to show your profile, while you have one.',
} as const;

export type DemoMessageKey = keyof typeof demoEn;
