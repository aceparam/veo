// Loaded by Node before the service (`node --import <this file> src/main.ts`)
// in the tests that start the real service with the real email sender. It
// leads the one request that sender makes to a stub on this machine, whose
// address the test gives in TEST_RESEND_STUB_URL.
//
// This is how a test reaches the sender without a setting: the service reads
// no variable that changes where email goes, so the test replaces `fetch`
// itself, from outside, with an option of the node command. The file lives
// with the tests and is not part of what is deployed.
const stubUrl = process.env.TEST_RESEND_STUB_URL;
if (!stubUrl) throw new Error('TEST_RESEND_STUB_URL is not set.');

const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  if (input !== 'https://api.resend.com/emails') {
    return Promise.reject(new Error('A request left for an address the test did not expect.'));
  }
  return realFetch(`${stubUrl}/emails`, init);
};
