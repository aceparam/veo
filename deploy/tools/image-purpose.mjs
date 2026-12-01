// What a web image is built for, and so how its public site presents the
// terms and the privacy notice (task 4.1 of add-terms-and-privacy-notice).
//
// The build argument WEB_IMAGE_PURPOSE says it. It is NOT a setting of the
// deployment: settings.mjs does not read it, the settings file cannot hold
// it, and the deploy workflow never passes it. deploy/web.Dockerfile gives
// it the default `deployment`, so the image a deploy builds is always one.
//
//   deployment   The image that is deployed. The site shows the two
//                documents with the real details of the person responsible,
//                and the build stops, naming why and never a value, while a
//                detail is missing or not accepted, or the reply time could
//                be longer than the full answer to a complaint. Then, as the
//                founder decided on 2026-12-01:
//                - while ANY version is a draft, both documents are shown as
//                  drafts: the draft statement, no version in force. A fact
//                  still to confirm does not stop the build; invitations are
//                  held back instead (`invite:create` in apps/api);
//                - when NO version is a draft, both are PUBLISHED, shown as in
//                  force with their versions, and the build also stops while
//                  a fact the text uses is still to confirm.
//
//   checks       The image CI and a developer build to test, with made-up
//                settings. The site shows the documents as DRAFTS, with a
//                statement saying so and no version presented as in force,
//                whatever the versions are. Accepted only for a domain no
//                browser can reach from elsewhere: `localhost` or a name
//                under `.localhost`. So an image built for a real domain can
//                only ever be a deployment's.
//
// Today every version is a draft, so a deployment's image shows drafts with
// the real details, and the founder can deploy and try the service before
// the facts are confirmed and the text approved (tasks 1.4 and 6.2).

/** The build argument, which only CI and a developer's machine ever set. */
export const PURPOSE_ARGUMENT = 'WEB_IMAGE_PURPOSE';

/** The purposes an image is built for. The first is the default. */
export const PURPOSES = ['deployment', 'checks'];

/** How the site presents the documents for each (apps/site/src/documents.ts reads it as SITE_DOCUMENTS). */
export const DOCUMENTS_FOR_PURPOSE = { deployment: 'deployment', checks: 'draft' };

/** A name that only this machine answers to. */
const LOCAL_DOMAIN = /^(?:localhost|(?:[a-z0-9-]+\.)+localhost)$/;

/** The purpose cannot be used. The message names the rule and never a value. */
export class PurposeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PurposeError';
  }
}

/**
 * The purpose an image is built for, from the environment of its build and
 * the domain it is built for. Nothing given means a deployment's.
 */
export function imagePurpose(environment, domain) {
  const given = environment[PURPOSE_ARGUMENT]?.trim() || 'deployment';
  if (!PURPOSES.includes(given)) {
    throw new PurposeError(
      `${PURPOSE_ARGUMENT} must be "deployment" or "checks". A deployment's image never sets it.`,
    );
  }
  if (given === 'checks' && !LOCAL_DOMAIN.test(domain ?? '')) {
    throw new PurposeError(
      `${PURPOSE_ARGUMENT}=checks shows the terms and the privacy notice as drafts with made-up details, so it is refused for a domain other than localhost or a name under .localhost. An image for a real domain is a deployment's.`,
    );
  }
  return given;
}
