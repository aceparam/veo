import type { FactId } from '../facts/deployment-facts.ts';
import type { NoticeAddition } from '../facts/types.ts';
import type { DocumentMessageKey } from './catalogues.ts';
import { readDocumentDetails } from './details.ts';
import type { Block, RenderedDocument, RenderedSection, RenderOptions } from './rendering.ts';
import { Rendering, sourcesFor } from './rendering.ts';
import type { StatedNumberName } from './stated-numbers.ts';
import type { DocumentHistory } from './versions.ts';
import { currentVersion, documentHistory, versionCovers } from './versions.ts';

/**
 * The terms: which sections they have, in which order, and what each is
 * made of. The words are entries of the message catalogue under
 * `site.terms.*`.
 *
 * The sections are the ones decision 10 of `add-terms-and-privacy-notice`
 * lists, in its order. The terms ask for no consent to any use of personal
 * data: only `yourData` speaks of it, and it points to the privacy notice.
 */
const allSectionIds = [
  'whoWeAre',
  'whatThisIs',
  'whoCanJoin',
  'yourAccount',
  'profiles',
  'whatYouMustNotDo',
  'suspending',
  'leaving',
  'promises',
  'pilotEnds',
  'companyTakesOver',
  'changes',
  'feedback',
  'yourData',
  'law',
] as const;
export type TermsSectionId = (typeof allSectionIds)[number];

/**
 * The sections a later version adds, by what it adds: none is in the terms
 * until a version says it adds that (decision 7 of `add-member-profiles`).
 */
const laterSections: Readonly<Partial<Record<TermsSectionId, NoticeAddition>>> = {
  profiles: 'profiles',
};

/** Whether the current version of the terms in a history describes profiles. */
function termsCoverProfiles(history: DocumentHistory): boolean {
  return versionCovers('terms', 'profiles', currentVersion('terms', history).version, history);
}

/** The sections of the current version of the terms in a history, in the order they are read. */
export function termsSectionIdsAt(history: DocumentHistory = documentHistory): TermsSectionId[] {
  return allSectionIds.filter((id) => {
    const addition = laterSections[id];
    return (
      addition === undefined ||
      versionCovers('terms', addition, currentVersion('terms', history).version, history)
    );
  });
}

/** The sections of the terms in force, in the order they are read. */
export const termsSectionIds: readonly TermsSectionId[] = termsSectionIdsAt();

/** Every deployment fact the terms' text depends on: how soon we reply, and nothing else. */
export const termsFactIds = ['contact.replyTime'] as const satisfies readonly FactId[];

/** The numbers of `stated-numbers.ts` the terms state. */
export const termsStatedNumbers = [
  'minimumAge',
  'changeNoticeDays',
  'handoverNoticeDays',
  'pilotEndNoticeDays',
  'membershipEndNoticeDays',
] as const satisfies readonly StatedNumberName[];

/**
 * The numbers the current version of the terms in a history states: those
 * above, and from the version that adds profiles the hours within which a
 * complaint about a profile is acknowledged and the days within which it is
 * decided. The fingerprint covers these.
 */
export function termsStatedNumbersAt(
  history: DocumentHistory = documentHistory,
): readonly StatedNumberName[] {
  return termsCoverProfiles(history)
    ? [...termsStatedNumbers, 'grievanceAcknowledgeHours', 'grievanceDecisionDays']
    : termsStatedNumbers;
}

/**
 * The terms, for a page to lay out. `settings` are the settings of the
 * build, as for `renderPrivacyNotice`.
 */
export function renderTerms(options: RenderOptions = {}): RenderedDocument<TermsSectionId> {
  return buildTerms(options, readDocumentDetails(options.settings));
}

/** The terms with the details given: `renderTerms`, and the fingerprint with its stand-ins. */
export function buildTerms(
  options: RenderOptions,
  details: ReturnType<typeof readDocumentDetails>,
): RenderedDocument<TermsSectionId> {
  const sources = sourcesFor(options);
  const r = new Rendering(
    'terms',
    { facts: termsFactIds, statedNumbers: termsStatedNumbersAt(sources.history) },
    sources,
    details,
    options.locale,
  );
  const say = (key: DocumentMessageKey, params?: Parameters<Rendering['say']>[1]) =>
    r.say(key, params);
  // An entry that only a later version has, written with that version
  // (`pending/` until it is published): not a key the compiler knows.
  // `Rendering.say` refuses it while the catalogue does not have it.
  const later = (key: string, params?: Parameters<Rendering['say']>[1]) =>
    r.say(key as DocumentMessageKey, params);
  const profiles = termsCoverProfiles(sources.history);
  const { responsibleName, responsibleCity, contactAddress } = details;
  const accountPage = say('member.account.title');
  const minimumAge = r.stated('minimumAge');

  const section = (
    id: TermsSectionId,
    blocks: readonly Block[],
  ): RenderedSection<TermsSectionId> => ({
    id,
    // The terms are one part: nothing in them is a summary or a list of detail.
    part: 'main',
    heading: later(`site.terms.${id}.heading`),
    blocks,
  });

  const sections = [
    section('whoWeAre', [
      r.paragraph(say('site.terms.whoWeAre.who', { responsibleName, responsibleCity })),
      r.paragraph(say('site.terms.whoWeAre.accepting', { accountPage })),
      r.paragraph(
        say('site.terms.whoWeAre.contact', { contactAddress }),
        r.replyTime(),
        say('site.terms.whoWeAre.postal'),
      ),
    ]),
    section('whatThisIs', [
      r.paragraph(
        say('site.terms.whatThisIs.pilot'),
        say('site.terms.whatThisIs.name', { responsibleName }),
        say('site.terms.whatThisIs.notChecked'),
      ),
      r.paragraph(say('site.terms.whatThisIs.boundary')),
    ]),
    section('whoCanJoin', [r.paragraph(say('site.terms.whoCanJoin.who', { minimumAge }))]),
    section('yourAccount', [r.paragraph(say('site.terms.yourAccount.one'))]),
    // From the version that adds profiles (decision 12 of add-member-profiles).
    ...(profiles
      ? [
          section('profiles', [
            r.paragraph(later('site.terms.profiles.what'), later('site.terms.profiles.agreeing')),
            r.paragraph(later('site.terms.profiles.lead')),
            {
              kind: 'list',
              items: [
                { text: later('site.terms.profiles.notSomeoneElse') },
                { text: later('site.terms.profiles.notFalse') },
                { text: later('site.terms.profiles.notAccusing') },
                { text: later('site.terms.profiles.notContactDetails') },
                { text: later('site.terms.profiles.notPrivate') },
                { text: later('site.terms.profiles.notAbusive') },
                { text: later('site.terms.profiles.notProhibited') },
              ],
            },
            r.paragraph(later('site.terms.profiles.licence'), later('site.terms.profiles.noCopy')),
            r.paragraph(later('site.terms.profiles.notChecked')),
            r.paragraph(
              later('site.terms.profiles.removal'),
              later('site.terms.profiles.reminder'),
            ),
            r.paragraph(
              later('site.terms.profiles.complaints', {
                contactAddress,
                responsibleName,
                grievanceAcknowledgeHours: r.stated('grievanceAcknowledgeHours'),
                grievanceDecisionDays: r.stated('grievanceDecisionDays'),
              }),
            ),
          ]),
        ]
      : []),
    section('whatYouMustNotDo', [
      r.paragraph(say('site.terms.whatYouMustNotDo.lead')),
      {
        kind: 'list',
        items: [
          { text: say('site.terms.whatYouMustNotDo.otherAccount') },
          { text: say('site.terms.whatYouMustNotDo.breakIn') },
          { text: say('site.terms.whatYouMustNotDo.findMembers') },
        ],
      },
    ]),
    section('suspending', [
      r.paragraph(
        say('site.terms.suspending.when', {
          contactAddress,
          membershipEndNoticeDays: r.stated('membershipEndNoticeDays'),
        }),
      ),
    ]),
    section('leaving', [
      r.paragraph(say('site.terms.leaving.how', { accountPage })),
      r.paragraph(say('site.terms.leaving.ends')),
    ]),
    section('promises', [r.paragraph(say('site.terms.promises.plain'))]),
    section('pilotEnds', [
      r.paragraph(
        say('site.terms.pilotEnds.notice', { pilotEndNoticeDays: r.stated('pilotEndNoticeDays') }),
      ),
    ]),
    section('companyTakesOver', [
      r.paragraph(
        say('site.terms.companyTakesOver.handover', {
          responsibleName,
          handoverNoticeDays: r.stated('handoverNoticeDays'),
        }),
      ),
    ]),
    section('changes', [
      r.paragraph(
        say('site.terms.changes.notice', { changeNoticeDays: r.stated('changeNoticeDays') }),
      ),
      r.paragraph(say('site.terms.changes.limits')),
    ]),
    section('feedback', [r.paragraph(say('site.terms.feedback.use'))]),
    section('yourData', [r.paragraph(say('site.terms.yourData.noConsent'))]),
    section('law', [r.paragraph(say('site.terms.law.indian'))]),
  ];

  return r.finish(say('site.terms.title'), sections);
}
