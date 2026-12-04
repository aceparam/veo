import { parseArgs } from 'node:util';

import { emailAddressSchema, REMOVED_PROFILE_RETENTION_DAYS } from '@app/contract';
import { createTranslator } from '@app/i18n';
import { documentCatalogues } from '@app/i18n/documents';
import type { NoticeMessageKey } from '@app/i18n/notices';
import { noticesEn } from '@app/i18n/notices';

import type { Executor } from '../database/index.ts';
import type {
  HoldReason,
  ProfileForOperator,
  ProfileTarget,
  RemovalReason,
} from '../profiles/index.ts';
import {
  deleteProfileOnRequest,
  hideProfile,
  isProfileId,
  liftHoldWithoutProfile,
  lockProfileForOperator,
  removalReasons,
  removeProfile,
  showProfile,
} from '../profiles/index.ts';
import type { Ask } from './input.ts';

// The operator's profile commands (decision 9 of add-member-profiles, as the
// review of task 4.2 settled it): `profile:hide`, `profile:show`,
// `profile:remove` and `profile:delete`.
//
// - The profile is named by its member's email address or by its own
//   address (the one "Report this profile" sends), read from standard input
//   and never from the command line, like every address a command takes.
// - Each asks for a word before it changes anything (HIDE, SHOW, REMOVE,
//   DELETE) or, where nobody can be asked, needs --confirmed, which the
//   server's wrapper passes once it has asked for the word itself.
// - A reason comes from a fixed list: the rules of the terms' "Profiles"
//   section and a court's or an authority's order. A member's own request
//   is `profile:delete`, which keeps no copy; a report still being looked
//   into is what hiding is for, with `--reason under-review`.
// - Each prints the email for the founder to send, from the contact
//   mailbox, to the member, worded from the notices' catalogue. Nothing a
//   profile says is ever printed, logged or put in an error. The member's
//   email address is printed once, as the address to send to, and only
//   when the command was given the profile's address and so could not
//   know it otherwise.
// - What the system journal keeps of a run is one line the server's wrapper
//   writes: the action and the reason, nothing else.

export const profileCommands = [
  'profile:hide',
  'profile:show',
  'profile:remove',
  'profile:delete',
] as const;
export type ProfileCommand = (typeof profileCommands)[number];

/** The reasons, as the command line names them: the stored name with hyphens. */
export const removalReasonOptions = removalReasons.map((reason) => reason.replaceAll('_', '-'));

/** Hiding takes the same reasons, or this one, which names no rule and no conclusion. */
export const UNDER_REVIEW = 'under-review';

/** The word the operator types for each command. */
export const PROFILE_CONFIRMATION_WORDS: Record<ProfileCommand, string> = {
  'profile:hide': 'HIDE',
  'profile:show': 'SHOW',
  'profile:remove': 'REMOVE',
  'profile:delete': 'DELETE',
};

/** What the emails are worded with: from the service's settings, as `members:notify --dry-run` reads them. */
export interface ProfileEmailWording {
  /** The deployment's `PRODUCT_NAME`, or `null` for the catalogue's own name. */
  readonly productName: string | null;
  readonly contact: { readonly email: string; readonly replyDays: number };
}

export interface ProfileCommandDependencies {
  readonly db: {
    transaction<T>(run: (tx: Executor) => Promise<T>): Promise<T>;
  };
  readonly clock: () => Date;
  readonly ask: Ask;
  readonly interactive: boolean;
  readonly print: (line: string) => void;
  readonly emailWording?: ProfileEmailWording | null;
}

/** What the command was asked wrongly. Nothing has changed when it is thrown. */
export class ProfileUsageError extends Error {}

const ruleKey: Record<Exclude<RemovalReason, 'court_or_authority_order'>, NoticeMessageKey> = {
  about_someone_else: 'notice.profile.rule.aboutSomeoneElse',
  presents_as_someone_else: 'notice.profile.rule.presentsAsSomeoneElse',
  false_or_misleading: 'notice.profile.rule.falseOrMisleading',
  accuses_or_insults: 'notice.profile.rule.accusesOrInsults',
  contact_details_link_or_another_person: 'notice.profile.rule.contactDetailsLinkOrAnotherPerson',
  former_employer_agreement: 'notice.profile.rule.formerEmployerAgreement',
  abusive_threatening_or_unlawful: 'notice.profile.rule.abusiveThreateningOrUnlawful',
  prohibited_content: 'notice.profile.rule.prohibitedContent',
};

/** The catalogue's wording of the rule a reason names; `null` for an order. */
export function ruleOf(reason: RemovalReason): NoticeMessageKey | null {
  return reason === 'court_or_authority_order' ? null : ruleKey[reason];
}

export const PROFILE_USAGE = [
  `  profile:hide --reason R|${UNDER_REVIEW} [--confirmed]`,
  '                                        Hide a profile from every other member at once, while a report',
  `                                        is looked into. ${UNDER_REVIEW} names no rule. Prints the email to send.`,
  '  profile:show [--confirmed]            Show a hidden profile again, unchanged. Prints the email to send.',
  '  profile:remove --reason R [--confirmed]',
  '                                        Remove a profile that broke a rule of the terms, or on an order:',
  `                                        a copy is kept ${String(REMOVED_PROFILE_RETENTION_DAYS)} days for the operator alone. Prints the email.`,
  '  profile:delete [--confirmed]          Delete a profile because its member asked: no copy is kept.',
  '                                        Prints the email that confirms it.',
  `      R is ${removalReasonOptions.join(', ')}.`,
  '      Each asks for the email address of the account or the address of the profile, then for a',
  `      word (${Object.values(PROFILE_CONFIRMATION_WORDS).join(', ')}); where nobody can be asked, it needs --confirmed.`,
].join('\n');

/**
 * The profile a line names: an email address, or a profile's address as
 * "Report this profile" sends it (`https://app.example.com/members/<id>`),
 * its path alone, or its id alone. `null` when it is none of these. What
 * was typed is never repeated.
 */
export function profileTargetOf(line: string): ProfileTarget | null {
  const text = line.trim();
  if (text.includes('@')) {
    const parsed = emailAddressSchema.safeParse(text);
    return parsed.success ? { by: 'email', email: parsed.data } : null;
  }
  const match = /^(?:https?:\/\/[^/\s?#]+)?(?:\/members\/)?([0-9A-Fa-f-]{36})\/?(?:[?#]\S*)?$/.exec(
    text,
  );
  const id = match?.[1]?.toLowerCase();
  return id !== undefined && isProfileId(id) ? { by: 'id', id } : null;
}

interface ParsedOptions {
  readonly reason: RemovalReason | typeof UNDER_REVIEW | null;
  readonly confirmed: boolean;
}

function optionsOf(command: ProfileCommand, rest: readonly string[]): ParsedOptions {
  const takesReason = command === 'profile:hide' || command === 'profile:remove';
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...rest],
      options: {
        ...(takesReason ? { reason: { type: 'string' as const } } : {}),
        confirmed: { type: 'boolean' },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch {
    throw new ProfileUsageError(`Use:\n${PROFILE_USAGE}`);
  }
  if (parsed.positionals.length > 0) {
    // Most likely the address, put where it would be kept.
    throw new ProfileUsageError(
      `Nothing goes after ${command} but its options. Do not put an email address or a profile's address on the command line, where it stays in the shell history and shows in the list of running programs: type it when asked, or send it as one line on standard input. Nothing was changed.`,
    );
  }
  const given = parsed.values.reason;
  let reason: ParsedOptions['reason'] = null;
  if (takesReason) {
    const allowed =
      command === 'profile:hide'
        ? [...removalReasonOptions, UNDER_REVIEW]
        : [...removalReasonOptions];
    if (typeof given !== 'string' || !allowed.includes(given)) {
      throw new ProfileUsageError(
        `${command} needs --reason, one of: ${allowed.join(', ')}. Nothing was changed.`,
      );
    }
    reason = given === UNDER_REVIEW ? UNDER_REVIEW : (given.replaceAll('-', '_') as RemovalReason);
  }
  return { reason, confirmed: parsed.values.confirmed === true };
}

/**
 * The email each command prints for the founder to send, as a subject and
 * the plain text. Exported for the tests, which hold each to the rules: no
 * profile text, the rule named exactly as the catalogue words it.
 */
export function profileEmail(
  command: ProfileCommand,
  reason: RemovalReason | typeof UNDER_REVIEW | null,
  wording: ProfileEmailWording,
): { subject: string; text: string } {
  const { t } = createTranslator(
    'en',
    { en: { ...documentCatalogues.en, ...noticesEn } },
    { productName: wording.productName },
  );
  const rule = reason === null || reason === UNDER_REVIEW ? null : ruleOf(reason);
  const ruleText = rule === null ? '' : t(rule);
  const paragraphs: string[] = [];
  let subject: NoticeMessageKey;
  switch (command) {
    case 'profile:hide':
      subject = 'notice.profile.hidden.subject';
      paragraphs.push(
        reason === UNDER_REVIEW
          ? t('notice.profile.hidden.underReview')
          : rule === null
            ? t('notice.profile.hidden.order')
            : t('notice.profile.hidden.rule', { rule: ruleText }),
        t('notice.profile.hidden.next'),
      );
      break;
    case 'profile:show':
      subject = 'notice.profile.shown.subject';
      paragraphs.push(t('notice.profile.shown.what'));
      break;
    case 'profile:remove':
      subject = 'notice.profile.removed.subject';
      paragraphs.push(
        rule === null
          ? t('notice.profile.removed.order')
          : t('notice.profile.removed.rule', { rule: ruleText }),
        t('notice.profile.removed.kept', { removedProfileDays: REMOVED_PROFILE_RETENTION_DAYS }),
        t('notice.profile.removed.disagree'),
      );
      break;
    case 'profile:delete':
      subject = 'notice.profile.deleted.subject';
      paragraphs.push(t('notice.profile.deleted.what'), t('notice.profile.deleted.backups'));
      break;
  }
  const { contact } = wording;
  return {
    subject: t(subject),
    text: [
      t('notice.profile.opening'),
      ...paragraphs,
      t('email.contact.address', { contactAddress: contact.email }),
      contact.replyDays === 1
        ? t('email.contact.replyTime.one')
        : t('email.contact.replyTime.many', { days: contact.replyDays }),
    ].join('\n\n'),
  };
}

/** The stored reason of a hold: `under-review` or one of the removal reasons. */
function holdReasonOf(reason: ParsedOptions['reason']): HoldReason {
  // Checked by optionsOf: hiding always has a reason.
  if (reason === null) throw new Error('profile:hide was run without a reason.');
  return reason === UNDER_REVIEW ? 'under_review' : reason;
}

/** What each command says it did, before the email. Never anything the profile says. */
const doneLines: Record<ProfileCommand, readonly string[]> = {
  'profile:hide': [
    'The profile is hidden. No other member can see it from their next request; its member still can, and can change or delete it. A profile its member makes after deleting this one is hidden too, until profile:show.',
  ],
  'profile:show': [
    'The profile is shown to the other members again, unchanged, and the hold on its member is lifted.',
  ],
  'profile:remove': [
    `The profile is removed, with its member's agreement to show it. The account stays. A copy is kept for the operator alone for ${String(REMOVED_PROFILE_RETENTION_DAYS)} days and then deleted.`,
    'Add a line to the private request list, so that a restore can remove it again.',
  ],
  'profile:delete': [
    "The profile is deleted, with its member's agreement to show it. No copy is kept. The account stays.",
    'Add a line to the private request list, so that a restore can delete it again.',
  ],
};

/**
 * Runs one profile command. Throws `ProfileUsageError`, having changed
 * nothing, when it was asked wrongly, nothing was confirmed or there is no
 * such profile.
 */
export async function runProfileCommand(
  command: ProfileCommand,
  rest: readonly string[],
  dependencies: ProfileCommandDependencies,
): Promise<void> {
  const { db, clock, ask, print } = dependencies;
  const options = optionsOf(command, rest);
  const wording = dependencies.emailWording ?? null;
  if (wording === null) {
    throw new ProfileUsageError(
      `${command} was not given the settings its email is worded with (CONTACT_EMAIL, CONTACT_REPLY_DAYS, PRODUCT_NAME). Nothing was changed.`,
    );
  }

  const line = await ask("Email address of the account, or the profile's address: ");
  if (line === null || line.trim() === '') {
    throw new ProfileUsageError(
      "Nothing was given. Type the email address of the account or the profile's address when asked, or send it as one line on standard input. Nothing was changed.",
    );
  }
  const target = profileTargetOf(line);
  if (target === null) {
    throw new ProfileUsageError(
      "That is neither an email address nor a profile's address. Nothing was changed.",
    );
  }

  const word = PROFILE_CONFIRMATION_WORDS[command];
  if (!options.confirmed) {
    if (!dependencies.interactive) {
      throw new ProfileUsageError(
        `Nothing was changed. Nobody is at a terminal to be asked: run it again with --confirmed once you are sure.`,
      );
    }
    const answer = await ask(
      `Type ${word} in capital letters to go on, or anything else to stop: `,
    );
    if (answer?.trim() !== word) throw new ProfileUsageError('Stopped. Nothing was changed.');
  }

  const now = clock();
  const outcome = await db.transaction(async (tx) => {
    const found: ProfileForOperator | null = await lockProfileForOperator(tx, target);
    if (found === null) {
      // The member deleted the hidden profile: showing lifts the hold on the
      // account, so that a profile they make later is shown.
      if (
        command === 'profile:show' &&
        target.by === 'email' &&
        (await liftHoldWithoutProfile(tx, target.email))
      ) {
        return { problem: 'holdOnly' as const };
      }
      return { problem: 'none' as const };
    }
    switch (command) {
      case 'profile:hide':
        if (found.hidden) return { problem: 'hidden' as const };
        await hideProfile(tx, found, holdReasonOf(options.reason), now);
        break;
      case 'profile:show':
        if (!found.hidden) return { problem: 'shown' as const };
        await showProfile(tx, found);
        break;
      case 'profile:remove':
        // Checked by optionsOf: removal always has a reason from the list.
        await removeProfile(tx, found, options.reason as RemovalReason, now);
        break;
      case 'profile:delete':
        await deleteProfileOnRequest(tx, found);
        break;
    }
    return { problem: null, email: found.member.email };
  });
  if (outcome.problem === 'none') {
    throw new ProfileUsageError(
      command === 'profile:show'
        ? "No profile was found for that address. Nothing was changed. If its member deleted a hidden profile, give the account's email address to lift the hold on it."
        : 'No profile was found for that address. Nothing was changed.',
    );
  }
  if (outcome.problem === 'holdOnly') {
    print(
      'That account has no profile now: its member deleted the hidden one. The hold on it is lifted, so a profile its member makes will be shown. There is no email to send.',
    );
    return;
  }
  if (outcome.problem === 'hidden') {
    throw new ProfileUsageError(
      'That profile is already hidden. Nothing was changed. To send the email again, it is the same as when it was hidden.',
    );
  }
  if (outcome.problem === 'shown') {
    throw new ProfileUsageError('That profile is not hidden. Nothing was changed.');
  }

  for (const done of doneLines[command]) print(done);
  const email = profileEmail(command, options.reason, wording);
  print('');
  print(
    command === 'profile:hide' || command === 'profile:remove'
      ? "Send this email from the contact mailbox to the account's address, unless a law or an order forbids telling the member:"
      : "Send this email from the contact mailbox to the account's address:",
  );
  print('');
  // The address only when the command could not know that it was known,
  // with a warning above it, so the output is not pasted into a chat, an
  // issue or a note with the address in it.
  if (target.by === 'id') {
    print(noticesEn['notice.profile.operator.doNotPaste']);
    print(`To: ${outcome.email}`);
  } else {
    print('To: the address you typed');
  }
  print(`Subject: ${email.subject}`);
  print('');
  for (const text of email.text.split('\n')) print(text);
}
