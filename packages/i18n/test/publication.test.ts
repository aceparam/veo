import { describe, expect, it } from 'vitest';

import type { DocumentHistory } from '../src/documents/index.ts';
import {
  anyDraftVersion,
  deploymentProblems,
  detailProblems,
  documentDetailPlaceholders,
  documentHistory,
  longestDaysToReply,
  publicationProblems,
  renderPrivacyNotice,
  renderTerms,
  versionedDocuments,
} from '../src/documents/index.ts';
import { factsToConfirm } from '../src/facts/index.ts';

// What a build of the public site that publishes the two documents refuses
// to go on with (task 4.1 of `add-terms-and-privacy-notice`). The site's own
// tests show the build failing; these show what the rule says.

/** Made-up details, as a deployment's settings would give real ones. */
const details = {
  PRODUCT_NAME: 'Example Name',
  RESPONSIBLE_PERSON_NAME: "Rhea D'Souza",
  RESPONSIBLE_PERSON_CITY: 'Anaïs Town',
  CONTACT_EMAIL: 'help@example.com',
  CONTACT_REPLY_DAYS: '2',
};

describe('what stops the documents being published', () => {
  it('is, today, every fact still to confirm and both draft versions, and nothing about the details when all are given', () => {
    const problems = publicationProblems(details);
    const unconfirmed = factsToConfirm(renderPrivacyNotice().factIds).map(({ fact }) => fact);
    expect(unconfirmed.length).toBeGreaterThan(0);
    expect(factsToConfirm(renderTerms().factIds)).toEqual([]);

    expect(problems).toEqual([
      `The terms are at a draft version, ${renderTerms().version.label}. A version is given its dated label in packages/i18n/src/documents/versions.ts once the founder has approved the text.`,
      `The privacy notice rests on ${String(unconfirmed.length)} facts nobody has confirmed yet: ${unconfirmed.join(', ')}. Each is confirmed in packages/i18n/src/facts/deployment-facts.ts.`,
      `The privacy notice is at a draft version, ${renderPrivacyNotice().version.label}. A version is given its dated label in packages/i18n/src/documents/versions.ts once the founder has approved the text.`,
    ]);
  });

  it('names each detail of the person responsible that no setting gave, by its setting, and never a value', () => {
    const problems = publicationProblems({});
    for (const [setting, placeholder] of [
      ['RESPONSIBLE_PERSON_NAME', documentDetailPlaceholders.responsibleName],
      ['RESPONSIBLE_PERSON_CITY', documentDetailPlaceholders.responsibleCity],
      ['CONTACT_EMAIL', documentDetailPlaceholders.contactAddress],
      ['CONTACT_REPLY_DAYS', documentDetailPlaceholders.replyDays],
    ]) {
      expect(problems).toContain(
        `${setting} is not set, or is not a value a build accepts: the documents would show ${placeholder} in its place.`,
      );
    }

    // A value a build does not accept is named the same way, and not repeated.
    const refused = publicationProblems({ ...details, RESPONSIBLE_PERSON_NAME: 'Rhea <b>' });
    expect(refused).toContain(
      'RESPONSIBLE_PERSON_NAME is not set, or is not a value a build accepts: the documents would show [full name] in its place.',
    );
    for (const problem of [...problems, ...refused, ...publicationProblems(details)]) {
      for (const value of Object.values(details)) {
        // The reply time is a number, which a version label may hold too.
        if (!/^[0-9]+$/.test(value)) expect(problem).not.toContain(value);
      }
      expect(problem).not.toContain('Rhea');
    }
  });

  it('refuses a reply time that could be longer than the full answer to a complaint', () => {
    // 21 working days are at most 30 days; 22 can be 31.
    expect(longestDaysToReply(21)).toBe(30);
    expect(longestDaysToReply(22)).toBe(31);
    expect(longestDaysToReply(5)).toBe(7);
    expect(longestDaysToReply(1)).toBe(2);

    const about = (days: string) =>
      publicationProblems({ ...details, CONTACT_REPLY_DAYS: days }).filter((problem) =>
        problem.startsWith('CONTACT_REPLY_DAYS'),
      );
    expect(about('21')).toEqual([]);
    expect(about('2')).toEqual([]);
    expect(about('22')).toEqual([
      'CONTACT_REPLY_DAYS promises a reply later than the full answer to a complaint, which the privacy notice gives within 30 days: a reply within working days may take seven days for every five, so it is at most 21 working days.',
    ]);
    expect(about('99')).toHaveLength(1);
    expect(about('99')[0]).not.toContain('99');
  });
});

describe("how a deployment's build presents the documents", () => {
  it('shows drafts, held only to the details, while any version is a draft', () => {
    expect(anyDraftVersion()).toBe(true);
    const presentation = deploymentProblems(details);
    expect(presentation).toEqual({ asDrafts: true, problems: [] });
    // The details are still required, and named by their settings.
    expect(deploymentProblems({}).problems).toEqual(detailProblems({}));
    expect(deploymentProblems({}).problems).toHaveLength(4);
    expect(deploymentProblems({ ...details, CONTACT_REPLY_DAYS: '22' }).problems).toHaveLength(1);
  });

  it('is held to every check of publication when no version is a draft', () => {
    const history = Object.fromEntries(
      versionedDocuments.map((document) => [
        document,
        [
          {
            ...documentHistory[document][0],
            version: '2026-12-05',
            effectiveDate: '2026-12-05',
            fingerprint: 'a'.repeat(64),
          },
        ],
      ]),
    ) as unknown as DocumentHistory;
    expect(anyDraftVersion(history)).toBe(false);
    const presentation = deploymentProblems(details, { history });
    expect(presentation.asDrafts).toBe(false);
    expect(presentation.problems).toEqual(publicationProblems(details, { history }));
    expect(presentation.problems.join('\n')).toMatch(/facts nobody has confirmed yet/);
    expect(presentation.problems.join('\n')).not.toMatch(/at a draft version/);

    // One draft among them: both are shown as drafts.
    const mixed = { ...history, terms: documentHistory.terms };
    expect(anyDraftVersion(mixed)).toBe(true);
    expect(deploymentProblems(details, { history: mixed }).asDrafts).toBe(true);
  });
});
