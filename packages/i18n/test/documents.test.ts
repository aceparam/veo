import {
  CLOSED_ACCOUNT_RETENTION_DAYS,
  EMAIL_SERVICE_COUNTRY,
  EMAIL_SERVICE_RETENTION_DAYS,
} from '@app/contract';
import { describe, expect, it } from 'vitest';

import type { DocumentSources, RenderedDocument } from '../src/documents/index.ts';
import {
  documentDetailPlaceholders,
  documentDetailSettings,
  documentLines,
  DocumentTextError,
  documentWordCount,
  privacyNoticeFactIds,
  privacyNoticeSectionIds,
  readDocumentDetails,
  realSources,
  renderPrivacyNotice,
  renderTerms,
  statedNumbers,
  termsFactIds,
  termsSectionIds,
} from '../src/documents/index.ts';
import { Rendering } from '../src/documents/rendering.ts';
import type { Fact, FactId } from '../src/facts/index.ts';
import {
  companies,
  deletionOutcomes,
  deploymentFacts,
  factsToConfirm,
  inventory,
  purposes,
  storagePlaces,
} from '../src/facts/index.ts';
import type { Catalogues, MessageKey } from '../src/index.ts';
import { createTranslator, en } from '../src/index.ts';

// The terms and the privacy notice as a page will show them (tasks 3.2 and
// 3.3 of add-terms-and-privacy-notice). The versions and fingerprints are in
// document-versions.test.ts, and the claims neither may make in
// document-claims.test.ts.

/**
 * The settings of a build that was given everything. All of it is made up:
 * no real name, city or address is ever written in this repository.
 */
const settings = {
  PRODUCT_NAME: 'Example Name',
  [documentDetailSettings.responsibleName]: 'Asha Example Person',
  [documentDetailSettings.responsibleCity]: 'Example City',
  [documentDetailSettings.contactAddress]: 'help@example.com',
  [documentDetailSettings.replyDays]: '3',
};
const { t } = createTranslator('en', undefined, { productName: settings.PRODUCT_NAME });

const notice = renderPrivacyNotice({ settings });
const terms = renderTerms({ settings });
const textOf = (document: RenderedDocument) => documentLines(document).join('\n');
const noticeText = textOf(notice);
const termsText = textOf(terms);
const section = (document: RenderedDocument, id: string) => {
  const found = document.sections.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`no section ${id}`);
  return documentLines({ ...document, sections: [found] })
    .slice(1)
    .join('\n');
};

const keys = Object.keys(en) as MessageKey[];
const keysUnder = (prefix: string) => keys.filter((key) => key.startsWith(prefix));

/** The real sources with one fact replaced. */
const withFact = (id: FactId, change: Partial<Fact>): Partial<DocumentSources> => ({
  facts: { ...deploymentFacts, [id]: { ...deploymentFacts[id], ...change } as Fact },
});
/** The real sources with one entry of the English catalogue replaced. */
const withEntry = (key: MessageKey, text: string): Partial<DocumentSources> => ({
  catalogues: { en: { ...en, [key]: text } } satisfies Catalogues,
});

describe('the entries of the two documents', () => {
  // Every number comes from the contract, the facts, the stated numbers or a
  // setting of the build (design decision 3). Written-out numbers such as
  // "one cookie" are words, and are not what this looks for.
  it.each([...keysUnder('site.privacy.'), ...keysUnder('site.terms.'), ...keysUnder('country.')])(
    'write no digit: %s',
    (key) => {
      expect(en[key]).not.toMatch(/\d/);
    },
  );

  it('are many enough that the search above means something', () => {
    expect(keysUnder('site.privacy.').length).toBeGreaterThan(100);
    expect(keysUnder('site.terms.').length).toBeGreaterThan(30);
  });

  it('state the numbers the documents promise, which are written once', () => {
    // Written out a second time on purpose: each is a promise in the spec.
    expect(statedNumbers).toEqual({
      minimumAge: 18,
      changeNoticeDays: 14,
      handoverNoticeDays: 30,
      pilotEndNoticeDays: 30,
    });
    // The age is the one the sign-up screen's box declares.
    expect(en['member.signUp.age.label']).toContain(
      ` ${statedNumbers.minimumAge} years old or older`,
    );
  });

  it('cannot be used by a document they do not belong to, or left with a placeholder', () => {
    const rendering = new Rendering(
      'terms',
      { facts: termsFactIds, statedNumbers: ['minimumAge'] },
      realSources,
      readDocumentDetails(),
      'en',
    );
    expect(() => rendering.say('member.home.title')).toThrow(DocumentTextError);
    expect(() => rendering.say('site.privacy.title')).toThrow(/not one of the document's entries/);
    expect(() => rendering.say('site.terms.whoCanJoin.who')).toThrow(/left with a placeholder/);
    expect(() => rendering.fact('host.name', 'company')).toThrow(
      /not in the list of facts it uses/,
    );
    expect(() => rendering.stated('changeNoticeDays')).toThrow(
      /not in the list of numbers it states/,
    );
    // And what a document lists, it must use.
    expect(() => rendering.finish('Terms', [])).toThrow(
      /no longer reads these facts it lists as used: contact\.replyTime/,
    );
  });
});

describe('the privacy notice', () => {
  it('has the sections of the outline, in its order, and opens with "In short"', () => {
    expect(notice.sections.map(({ id }) => id)).toEqual([
      'inShort',
      'whoIsResponsible',
      'whatWeKeep',
      'notAMember',
      'whereItIsKept',
      'whoCanSee',
      'noTracking',
      'deleting',
      'yourChoices',
      'complaints',
      'age',
      'ifSomethingGoesWrong',
      'changes',
      'shownWhenYouJoin',
    ]);
    expect(notice.sections.map(({ id }) => id)).toEqual([...privacyNoticeSectionIds]);
    expect(notice.title).toBe('Privacy notice');
    const [first] = notice.sections;
    expect(first?.heading).toBe('In short');
    // Five lines: who runs it, what is asked for, who delivers the emails,
    // how to delete, where to write.
    expect(first?.blocks).toHaveLength(1);
    const [lines] = first?.blocks ?? [];
    expect(lines?.kind === 'list' ? lines.items.map((item) => item.text) : []).toEqual([
      'Example Name is a small pilot run by one person, Asha Example Person.',
      'The only thing we ask you for is your email address.',
      'A company in the United States delivers our emails.',
      'You can delete your account in the app at any time.',
      'To ask a question or to complain, write to help@example.com.',
    ]);
  });

  it('gives every section a heading and something to read, with no placeholder left unfilled', () => {
    for (const { id, heading, blocks } of notice.sections) {
      expect(heading.trim(), id).not.toBe('');
      expect(blocks.length, id).toBeGreaterThan(0);
    }
    expect(noticeText).not.toMatch(/[{}<>]/);
  });

  describe('what we keep', () => {
    const kept = section(notice, 'whatWeKeep');
    const itemIds = Object.keys(inventory) as (keyof typeof inventory)[];

    it('is rendered from the inventory: every item is in the notice, with what it holds', () => {
      for (const id of itemIds) {
        // What the entry says before its first number: enough to know it.
        const start = en[`site.privacy.item.${id}.holds`].split('{')[0] ?? '';
        expect(start.length, id).toBeGreaterThan(20);
        // The cookie is described where the notice speaks of cookies.
        expect(id === 'sessionCookie' ? section(notice, 'noTracking') : kept, id).toContain(start);
      }
    });

    it('says where each thing is kept, why, and for how long', () => {
      for (const place of storagePlaces) {
        const heading = t(`site.privacy.place.${place}`);
        expect(place === 'memberBrowser' ? heading : kept, place).toContain(heading);
      }
      // Each purpose of each item, in the item's own order.
      expect(kept).toContain(
        'Why: to send you sign-in codes; to send you essential messages about your account; to keep your account safe.',
      );
      // The record kept after deletion: what it is evidence of first, the rule that may apply second.
      expect(kept).toContain(
        'Why: to show what you agreed to; because a rule may apply that asks for it.',
      );
      // The numbers are the contract's and the facts', not the catalogue's.
      expect(kept).toContain(
        'A sign-in ends after 90 days without use, or 180 days after it began',
      );
      expect(kept).toContain('we delete its record 30 days later');
      expect(kept).toContain('A code works for 10 minutes');
      expect(kept).toContain('It can be used for 14 days, and we delete it 30 days after');
      expect(kept).toContain('Each line is kept for 90 days');
      expect(kept).toContain('kept for 180 days');
      expect(kept).toContain('Kept for up to 30 days');
      expect(kept).toContain('Kept until we remove it');
      expect(kept).toContain('Deleted 90 days after the matter is closed');
      expect(kept).toContain('Kept for as long as you have an account.');
    });

    it('says what the privacy review asked for by name: last use, the kind of client, each account event, the suspended status', () => {
      expect(kept).toContain('was last used');
      expect(kept).toContain('whether it is the website or the app');
      expect(kept).toContain(
        'created, signed in, suspended, restored, signed out everywhere, deleted',
      );
      expect(kept).toContain('whether the account is suspended');
    });

    it('says "about a day" of what a purge every six hours can leave a little past its 24 hours, and states no hours', () => {
      expect(kept).toContain('or else within about a day');
      expect(kept).toContain('Deleted within about a day.');
      expect(noticeText).not.toMatch(/\b24\b|\bhours\b/);
      // The sign-up screen's own sentence says "for up to a day" of the same counts.
      expect(en['member.signUp.notice.use']).toContain('for up to a day');
      // With another number behind them the words would be wrong: nothing is rendered.
      for (const name of ['PENDING_CODE_RETENTION_HOURS', 'LIMIT_COUNT_RETENTION_HOURS'] as const) {
        const changed = {
          contractPeriods: {
            ...realSources.contractPeriods,
            [name]: { amount: 48, unit: 'hours' },
          },
        } satisfies Partial<DocumentSources>;
        expect(() => renderPrivacyNotice({ settings, sources: changed })).toThrow(/about a day/);
      }
    });

    it('says "about a week" of backup copies only while they are made daily and kept seven days', () => {
      expect(kept).toContain('copied every day. Each copy is overwritten within about a week.');
      for (const id of ['backups.retention', 'backups.frequency'] as const) {
        const changed = withFact(id, { value: { amount: 14, unit: 'days' } });
        expect(() => renderPrivacyNotice({ settings, sources: changed })).toThrow(/about a week/);
      }
    });

    it('says what is not kept, without saying that an internet address is kept nowhere', () => {
      expect(kept).toContain(
        'We do not ask for your name, phone number, date of birth or location, and there are no passwords.',
      );
      expect(kept).toContain('We keep nothing that identifies your phone or computer.');
      // True to the record: the service's own records hold no visitor's
      // address, the server's log holds the address of whoever tries to log
      // in to the server, and the host has its own network records.
      expect(kept).toContain(
        "Our own records do not hold your internet address itself; our hosting company's network records do.",
      );
      expect(kept).toContain(
        'The same log holds the internet address of anyone who tries to log in to the server itself.',
      );
      expect(kept).toContain('The internet address of each connection to our server.');
    });

    it('has wording for every place, purpose, outcome and item of the inventory, and for nothing else', () => {
      const expected = [
        ...storagePlaces.map((place) => `site.privacy.place.${place}`),
        ...purposes.map((purpose) => `site.privacy.purpose.${purpose}`),
        ...deletionOutcomes.map((outcome) => `site.privacy.outcome.${outcome}`),
        ...itemIds.flatMap((id) => [
          `site.privacy.item.${id}.name`,
          `site.privacy.item.${id}.holds`,
        ]),
      ];
      const written = [
        ...keysUnder('site.privacy.place.'),
        ...keysUnder('site.privacy.purpose.'),
        ...keysUnder('site.privacy.outcome.'),
        ...keysUnder('site.privacy.item.'),
      ];
      expect([...written].sort()).toEqual([...expected].sort());
      // Every purpose is the purpose of something, or its wording is never read.
      const used = new Set(Object.values(inventory).flatMap((item) => [...item.purposes]));
      expect([...used].sort()).toEqual([...purposes].sort());
    });

    it('fills an item’s entry from the item’s own periods, and refuses a number where the entry is written for several', () => {
      const oneDay = {
        contractPeriods: {
          ...realSources.contractPeriods,
          ENDED_SESSION_RETENTION_DAYS: { amount: 1, unit: 'days' },
        },
      } satisfies Partial<DocumentSources>;
      expect(() => renderPrivacyNotice({ settings, sources: oneDay })).toThrow(
        /sessions\.endedDays is now one/,
      );
      const other = renderPrivacyNotice({
        settings,
        sources: withFact('logs.retention', {
          value: { amount: 45, unit: 'days' },
        }),
      });
      expect(section(other, 'whatWeKeep')).toContain('Kept for up to 45 days.');
    });
  });

  describe('what a fact that is not known yet looks like', () => {
    it('is a placeholder in square brackets, never a guess', () => {
      // How long the host keeps the database's log and its network records,
      // and who provides the contact mailbox: none is known yet.
      expect(noticeText.match(/\[for a time to be confirmed\]/g)).toHaveLength(2);
      expect(noticeText).toContain(
        'are kept by [company to be confirmed], a company in [country to be confirmed], in [place to be confirmed].',
      );
    });

    it('is a real phrase once the fact is known', () => {
      const known = renderPrivacyNotice({
        settings,
        sources: {
          facts: {
            ...deploymentFacts,
            'databaseLog.retention': {
              ...deploymentFacts['databaseLog.retention'],
              value: { amount: 7, unit: 'days' },
            },
            'host.networkLogRetention': {
              ...deploymentFacts['host.networkLogRetention'],
              value: { amount: 1, unit: 'days' },
            },
            'contactMailbox.provider': {
              ...deploymentFacts['contactMailbox.provider'],
              value: 'Example Mailbox',
            },
            'contactMailbox.providerCountry': {
              ...deploymentFacts['contactMailbox.providerCountry'],
              value: 'IN',
            },
            'contactMailbox.region': {
              ...deploymentFacts['contactMailbox.region'],
              value: { city: null, country: 'IN' },
            },
          },
        },
      });
      const text = textOf(known);
      expect(text).toContain('and statements with the time they took. Kept for 7 days.');
      expect(text).toContain(
        'The internet address of each connection to our server. Kept for one day.',
      );
      expect(text).toContain('are kept by Example Mailbox, a company in India, in India.');
      expect(text).not.toMatch(/\[/);
    });
  });

  describe('the facts it depends on', () => {
    it('are exactly the ones it lists, each read by the text', () => {
      expect(notice.factIds).toEqual(privacyNoticeFactIds);
      expect(new Set(privacyNoticeFactIds).size).toBe(privacyNoticeFactIds.length);
      // A listed fact that the text stopped reading is refused when rendering,
      // and so is a fact read without being listed (the first group above).
      for (const id of privacyNoticeFactIds) expect(deploymentFacts, id).toHaveProperty([id]);
    });

    // Written out, so that nobody is surprised by what stands between the
    // notice and publication. Take a line out only when the fact is confirmed.
    it('are still to confirm for these, and the notice cannot be published until none is', () => {
      expect(notice.unconfirmedFacts.map(({ fact }) => fact)).toEqual([
        'host.dataStaysInRegion',
        'host.networkLogRetention',
        'databaseLog.retention',
        'emailCompany.doNotSendList',
        'emailCompany.deletesSentEmailsOnRequest',
        'emailCompany.usesDataOnlyToDeliver',
        'emailCompany.trackingOff',
        'emailCompany.oneUserWithTwoStepSignIn',
        'contactMailbox.provider',
        'contactMailbox.providerCountry',
        'contactMailbox.region',
      ]);
      expect(notice.unconfirmedFacts).toEqual(factsToConfirm(privacyNoticeFactIds));
    });

    it('leave out what the notice does not need to say, so that it does not hold publication up', () => {
      // Nothing about members reaches the domain company, the code host or
      // the certificate authority, so the notice does not say where they are.
      const used: readonly string[] = privacyNoticeFactIds;
      for (const id of [
        'dnsCompany.country',
        'codeHost.country',
        'certificateAuthority.name',
        'certificateAuthority.country',
        'certificateAuthority.publicLogs',
        'backups.region',
        'emailCompany.sendOnlyCredential',
      ]) {
        expect(used, id).not.toContain(id);
      }
      expect(noticeText).not.toContain(deploymentFacts['certificateAuthority.name'].value);
    });

    it('include, for every company that receives something about members, its name, its country and where what it holds is kept', () => {
      const used: readonly string[] = privacyNoticeFactIds;
      for (const [name, company] of Object.entries(companies)) {
        if (deploymentFacts[company.receivesMemberData].value !== true) continue;
        for (const fact of [company.name, company.country, company.dataLocation]) {
          expect(used, name).toContain(fact);
        }
      }
      const where = section(notice, 'whereItIsKept');
      expect(where).toContain(
        'Our database and our server are run by DigitalOcean, a company in the United States, at its site in Bangalore, India.',
      );
      expect(where).toContain(
        'Our emails are delivered by Resend, a company in the United States.',
      );
      expect(where).toContain('It keeps both for up to 30 days in the United States');
    });

    it.each([
      ['emailCompany.usesDataOnlyToDeliver', 'it may use your details only to deliver our emails'],
      ['emailCompany.trackingOff', 'We have switched tracking off'],
      ['emailCompany.deletesSentEmailsOnRequest', 'we can ask it to'],
      ['emailCompany.oneUserWithTwoStepSignIn', 'protected by a second sign-in step'],
    ] as const)(
      'state %s only through the fact: written as expected while it is to confirm, refused once the fact says otherwise',
      (id, sentence) => {
        expect(noticeText).toContain(sentence);
        expect(notice.unconfirmedFacts.map(({ fact }) => fact)).toContain(id);
        expect(() =>
          renderPrivacyNotice({
            settings,
            sources: withFact(id, { value: false }),
          }),
        ).toThrow(new RegExp(`${id.replace('.', '\\.')} is true and the fact says it is not`));
      },
    );

    it.each(['dnsCompany.receivesMemberData', 'codeHost.receivesMemberData'] as const)(
      'say that nothing about members reaches a company only while %s says so',
      (id) => {
        expect(section(notice, 'whereItIsKept')).toContain('it holds nothing about members');
        expect(section(notice, 'whereItIsKept')).toContain('Nothing about members goes there.');
        expect(() =>
          renderPrivacyNotice({
            settings,
            sources: withFact(id, { value: true }),
          }),
        ).toThrow(DocumentTextError);
      },
    );

    it('does not say that everything stays in India until the host has confirmed it in writing', () => {
      const where = section(notice, 'whereItIsKept');
      expect(deploymentFacts['host.dataStaysInRegion'].value).toBeNull();
      expect(where).toContain(
        'It has not confirmed that its backup copies stay there, so they may be kept in another country.',
      );
      expect(where).not.toContain('kept there too');
      const confirmed = renderPrivacyNotice({
        settings,
        sources: withFact('host.dataStaysInRegion', { value: true }),
      });
      expect(section(confirmed, 'whereItIsKept')).toContain(
        'Its backup copies are kept there too.',
      );
      expect(noticeText.toLowerCase()).not.toContain('only in india');
    });

    it('says the email company uses other companies "there" only while all of them are in that country', () => {
      const elsewhere = withFact('emailCompany.subProcessors', {
        value: { count: 23, countries: ['US', 'IN'] },
      });
      expect(() => renderPrivacyNotice({ settings, sources: elsewhere })).toThrow(
        /uses other companies in the country/,
      );
    });
  });

  describe('the words that are shown elsewhere too', () => {
    // The same entries, with the values the screens give them
    // (SignUpScreen.tsx and DeleteAccountScreen.tsx in the member app).
    const shown = section(notice, 'shownWhenYouJoin');
    const deleting = section(notice, 'deleting');

    it('are the short notice of the sign-up screen, word for word and in its order', () => {
      const paragraphs = [
        t('member.signUp.notice.title'),
        t('member.signUp.notice.collected'),
        t('member.signUp.notice.use'),
        t('member.signUp.notice.delivery', {
          emailCountry: t(`country.${EMAIL_SERVICE_COUNTRY}`),
          emailDays: EMAIL_SERVICE_RETENTION_DAYS,
        }),
        t('member.signUp.notice.withdraw', { days: CLOSED_ACCOUNT_RETENTION_DAYS }),
        t('member.signUp.notice.contact', { contactAddress: 'help@example.com' }),
        t('member.signUp.notice.complain'),
      ];
      expect(shown).toContain(paragraphs.join('\n'));
      // Every entry of the short notice, so that a new sentence cannot be left out.
      expect(keysUnder('member.signUp.notice.')).toHaveLength(paragraphs.length);
    });

    it('are the sentence a person agrees to and the declaration of age', () => {
      expect(shown).toContain(`\n${t('member.signUp.emailUse.label')}\n`);
      expect(shown.endsWith(`\n${t('member.signUp.age.label')}`)).toBe(true);
    });

    it('are the delete screen’s paragraphs on what is kept, why, and what outlasts deletion', () => {
      const kept = t('member.deleteAccount.kept', { days: CLOSED_ACCOUNT_RETENTION_DAYS });
      const why = t('member.deleteAccount.why');
      const copies = t('member.deleteAccount.copies', { emailDays: EMAIL_SERVICE_RETENTION_DAYS });
      expect(deleting).toContain(`${kept}\n${why}\n`);
      expect(deleting).toContain(copies);
      // The reasons come straight after the record they are about, as on the screen.
      expect(deleting.indexOf(why)).toBeLessThan(deleting.indexOf(copies));
    });

    it('are quoted from the same entries, so the three cannot drift apart', () => {
      const [last] = notice.sections.slice(-1);
      const quoted = (last?.blocks ?? []).filter((block) => block.kind === 'quotation');
      expect(quoted).toHaveLength(3);
      const changed = renderPrivacyNotice({
        settings,
        sources: withEntry('member.signUp.notice.collected', 'We keep something else.'),
      });
      expect(section(changed, 'shownWhenYouJoin')).toContain('We keep something else.');
    });
  });

  describe('when an account is deleted', () => {
    const deleting = section(notice, 'deleting');

    it('says who can read the record that is kept, and that the period will be looked at again', () => {
      expect(deleting).toContain(
        'Only Asha Example Person can read this record, and only by looking in the database directly.',
      );
      expect(deleting).toContain(
        'We do not use it to contact you or to recognise you if you join again.',
      );
      expect(deleting).toContain('When a lawyer has told us whether the rule applies');
    });

    it('says what becomes of every other item, from the inventory', () => {
      expect(deleting).toContain(
        'Removed at once: your account; what you agreed to; your sign-ins; codes not yet used.',
      );
      expect(deleting).toContain(
        'Removed, except one line saying that an account was deleted: the record of what happened to your account.',
      );
      expect(deleting).toContain(
        'Kept for its usual time, with no link to you: the invitation you used; counts of sign-in attempts.',
      );
      expect(deleting).toContain(
        "Kept for its usual time, because deleting an account does not reach it: the emails we sent you; the do-not-send list; backup copies; the database's own log; the hosting company's network records; what you wrote to us.",
      );
      expect(deleting).toContain('Stops working at once: the sign-in cookie.');
      expect(deleting).toContain("Holds nothing about you: our server's log.");
      // Every item is in one of those lines, but the record written at
      // deletion, which the section's own paragraphs are about.
      const lines = notice.sections
        .find(({ id }) => id === 'deleting')
        ?.blocks.find((block) => block.kind === 'list');
      const named = (lines?.kind === 'list' ? lines.items : []).flatMap(({ text }) =>
        text.slice(text.indexOf(': ') + 2, -1).split('; '),
      );
      for (const id of Object.keys(inventory) as (keyof typeof inventory)[]) {
        const name = t(`site.privacy.item.${id}.name`);
        expect(named.filter((entry) => entry === name).length, id).toBe(
          id === 'closedAccountRecord' ? 0 : 1,
        );
      }
    });

    it('says how long backup copies and the email company outlast it, and what a restore means', () => {
      expect(deleting).toContain('stays in the backup copies for about a week longer');
      expect(deleting).toContain('not to look someone up');
      expect(deleting).toContain('we delete again whatever had been deleted since');
      expect(deleting).toContain('we will tell every member');
      expect(deleting).toContain('for up to 30 days');
      expect(deleting).toContain('take your address off the do-not-send list');
    });
  });

  it('tells a person who is not a member what is held about them', () => {
    const text = section(notice, 'notAMember');
    expect(text).toContain('even if you are not a member');
    expect(text).toContain('We do not store the address for this.');
    expect(text).toContain('so we treat it as personal data and delete it within about a day');
    expect(text).toContain('We send nothing to an address that has no account and no invitation.');
    expect(text).toContain(
      'we hold your email address and the boxes you ticked for about a day, and our email service keeps the email we sent you for up to 30 days',
    );
    expect(text).toContain(
      'If you write to help@example.com, we keep your message for up to 90 days after the matter is closed.',
    );
  });

  it('says who is responsible: the founder by name and city, as one person, with the contact address and the reply time', () => {
    const who = section(notice, 'whoIsResponsible');
    expect(who).toContain(
      'Example Name is a small pilot run by one person, Asha Example Person, in Example City, India. There is no company behind it yet.',
    );
    expect(who).toContain('Where this notice says "we", it means Asha Example Person');
    expect(who).toContain('write to help@example.com. We reply within 3 working days.');
    // No home address is published; one is given to a person who asks.
    expect(who).toContain(
      'If you need a postal address to send a formal notice, write and ask for one.',
    );
    expect(who).toContain('we will tell you by email at least 30 days before it takes over');
    const oneDay = renderPrivacyNotice({ settings: { ...settings, CONTACT_REPLY_DAYS: '1' } });
    expect(section(oneDay, 'whoIsResponsible')).toContain('We reply within 1 working day.');
  });

  it('says who can see a person’s details, and when they are given to anyone else', () => {
    const who = section(notice, 'whoCanSee');
    expect(who).toContain('One person can see your details: Asha Example Person.');
    expect(who).toContain('a list of the emails we sent in the last 30 days');
    expect(who).toContain('We do not sell or share your details.');
    expect(who).toContain('only when a lawful order makes us');
  });

  it('says there is no tracking and one cookie, and when the cookie stops working', () => {
    const text = section(notice, 'noTracking');
    expect(text).toContain('We do no tracking, analytics or advertising.');
    expect(text).toContain('The website sets one cookie, and only after you sign in.');
    expect(text).toContain('after 90 days without use, or 180 days after you signed in');
  });

  it('gives a procedure for every choice: a copy, a wrong address, deleting, withdrawing, naming someone', () => {
    const choices = section(notice, 'yourChoices');
    expect(choices).toContain('To get a copy of what we hold about you, write to us.');
    expect(choices).toContain('we delete the account and send you a new invitation');
    // The account page by the title it really has.
    expect(choices).toContain(`use the ${t('member.account.title')} page, or write to us`);
    expect(choices).toContain(
      'To withdraw your agreement to our using your email address, delete your account.',
    );
    expect(choices).toContain(
      'write to us with their name and email address, which we then keep with your message',
    );
    expect(choices).toContain('We do not ask for identity documents.');
    // What is stored to do it is in the list of what we keep.
    expect(section(notice, 'whatWeKeep')).toContain(
      'the name and email address of anyone you name to act for you',
    );
  });

  it('says how to complain: to the named person, with a full answer in 30 days, and what is known of the outside body', () => {
    const complaints = section(notice, 'complaints');
    expect(complaints).toContain('write to help@example.com and say it is a complaint');
    expect(complaints).toContain(
      'Asha Example Person handles complaints and gives you a full answer within 30 days.',
    );
    expect(deploymentFacts['complaints.fullAnswerTime'].value.amount).toBeLessThanOrEqual(30);
    expect(complaints).toContain('the Data Protection Board of India');
    expect(complaints).toContain('we could not confirm that it had started taking complaints');
    expect(complaints).toContain('limits your right to go to a court or another authority');
  });

  it('says the service is for adults, what happens if details are exposed, and how the notice changes', () => {
    expect(section(notice, 'age')).toContain('Example Name is for people aged 18 or over.');
    expect(section(notice, 'age')).toContain('we check no documents');
    expect(section(notice, 'ifSomethingGoesWrong')).toContain(
      'we will tell you by email without delay, and say what happened and what we are doing about it',
    );
    const changes = section(notice, 'changes');
    expect(changes).toContain('we will tell you by email at least 14 days ahead');
    expect(changes).toContain('you can delete your account before the change');
    expect(changes).toContain('we will ask you to agree in the app');
    expect(changes).toContain('Indian rules on how long records must be kept are changing.');
    expect(changes).toContain('To see an earlier version of this notice, write to us.');
  });

  // The spec's limit is 1,300 words, and this draft is about twice that.
  // Everything decision 13 and the spec ask the notice to say is in it, and
  // nothing was left out to make it shorter: what to cut, or whether to
  // raise the limit, is the founder's decision and was put to them with the
  // draft. Until it is made, the notice may not grow, and the limit stays
  // on the list of what is not done.
  const WORD_LIMIT_IN_THE_SPEC = 1300;
  const WORDS_IN_THE_DRAFT_THAT_WAS_PUT_TO_THE_FOUNDER = 2700;

  it('is no longer than the draft whose length was put to the founder', () => {
    expect(documentWordCount(notice)).toBeLessThanOrEqual(
      WORDS_IN_THE_DRAFT_THAT_WAS_PUT_TO_THE_FOUNDER,
    );
    // When this fails the notice fits: delete the two numbers above, assert
    // the spec's limit here and remove the entry below from what is to do.
    expect(documentWordCount(notice)).toBeGreaterThan(WORD_LIMIT_IN_THE_SPEC);
  });

  it.todo(
    'is at most 1,300 words as rendered (the spec’s limit: not met, and waiting for a decision on what to cut)',
  );
});

describe('the terms', () => {
  it('have exactly the sections that were decided, in that order', () => {
    // Decision 10 of add-terms-and-privacy-notice, written out.
    const decided = [
      ['whoWeAre', 'Who we are'],
      ['whatThisIs', 'What this is'],
      ['whoCanJoin', 'Who can join'],
      ['yourAccount', 'Your account'],
      ['whatYouMustNotDo', 'What you must not do'],
      ['suspending', 'Suspending an account'],
      ['leaving', 'Leaving'],
      ['promises', 'What we promise and what we do not'],
      ['pilotEnds', 'If the pilot ends'],
      ['companyTakesOver', 'If a company takes over'],
      ['changes', 'Changes to these terms'],
      ['feedback', 'Your feedback'],
      ['yourData', 'Your data'],
      ['law', 'Law'],
    ];
    expect(terms.sections.map(({ id, heading }) => [id, heading])).toEqual(decided);
    expect([...termsSectionIds]).toEqual(decided.map(([id]) => id));
    // The catalogue has those sections and no other: its keys say so.
    const sectionsWritten = new Set(
      keysUnder('site.terms.')
        .map((key) => key.split('.')[2] ?? '')
        .filter((name) => !['title', 'changeLog'].includes(name)),
    );
    expect([...sectionsWritten].sort()).toEqual(decided.map(([id]) => id).sort());
    expect(keysUnder('site.terms.').filter((key) => key.endsWith('.heading'))).toHaveLength(
      decided.length,
    );
    expect(terms.title).toBe('Terms');
    expect(termsText).not.toMatch(/[{}<>[\]]/);
  });

  it('say what is and is not promised in the words that were decided', () => {
    expect(section(terms, 'promises')).toBe(
      [
        'What we promise and what we do not',
        'This pilot is free and run by one person. We provide it as it is and do not promise it will always work or continue. We are not responsible for loss caused by the service being unavailable, changing or ending. Nothing here takes away rights the law gives you that cannot be given up by agreement.',
      ].join('\n'),
    );
  });

  // "Only the section on your data mentions data", made exact:
  //
  // 1. The words for personal data ("data", "personal", "details",
  //    "information") and the word "consent" are in the section "Your data"
  //    and in no other, with one exception that the decision itself words:
  //    the section on a company taking over says that members' data passes
  //    to it.
  // 2. No sentence outside "Your data" asks a person to agree to anything
  //    about data: the sentence of that exception holds no word of agreeing.
  // 3. "Your data" itself asks for nothing: it says the terms are not
  //    consent, and points to the privacy notice.
  //
  // Pointing to the privacy notice by name, and speaking of the email
  // address a code is sent to, is not "mentioning data" in this sense.
  describe('and personal data', () => {
    const DATA_WORDS = /\b(data|personal|details|information|consent\w*)\b/i;
    // Words by which a person would be made to agree: "you agree", "you
    // accept", "by using". "This agreement", the name of the terms, is not one.
    const AGREEING =
      /\byou\s+(?:agree|accept|consent|allow|permit|authori[sz]e)|\bby\s+(?:using|joining|accepting|creating|continuing)\b/i;
    const sentencesOf = (text: string) => text.split(/(?<=[.:;])\s+|\n/);

    it('is spoken of in the section "Your data" and nowhere else, but for the handover the decision words', () => {
      const speaking = terms.sections
        .filter(({ id }) => DATA_WORDS.test(section(terms, id)))
        .map(({ id }) => id);
      expect(speaking).toEqual(['companyTakesOver', 'yourData']);

      const handover = sentencesOf(section(terms, 'companyTakesOver')).filter((sentence) =>
        DATA_WORDS.test(sentence),
      );
      expect(handover).toEqual([
        "Asha Example Person may set up a company to run Example Name, and hand the service, this agreement and members' data to it.",
      ]);
      for (const sentence of handover) expect(sentence).not.toMatch(AGREEING);
    });

    it('is not something the terms ask anyone to agree to', () => {
      expect(section(terms, 'yourData')).toBe(
        [
          'Your data',
          'Accepting these terms is not consent to any use of your personal data. The privacy notice says what we keep about you, why and for how long, and asks for your agreement separately.',
        ].join('\n'),
      );
      // The box for the terms says nothing of data either.
      expect(en['member.signUp.terms.label']).not.toMatch(DATA_WORDS);
    });

    it('would be caught in any other section', () => {
      const planted = renderTerms({
        settings,
        sources: withEntry(
          'site.terms.feedback.use',
          'By giving feedback you agree that we may use your personal data.',
        ),
      });
      expect(DATA_WORDS.test(section(planted, 'feedback'))).toBe(true);
      expect(DATA_WORDS.test(section(terms, 'feedback'))).toBe(false);
    });
  });

  it('are at most 900 words as rendered', () => {
    expect(documentWordCount(terms)).toBeLessThanOrEqual(900);
    // And not nothing: the count is of a whole document.
    expect(documentWordCount(terms)).toBeGreaterThan(400);
  });

  it('say who the agreement is with: the founder by name and city, as one person', () => {
    const who = section(terms, 'whoWeAre');
    expect(who).toContain(
      'Example Name is run by one person, Asha Example Person, in Example City, India. There is no company behind it yet.',
    );
    expect(who).toContain('these terms are an agreement between you and Asha Example Person');
    expect(who).toContain('write to help@example.com. We reply within 3 working days.');
    expect(who).toContain(
      'If you need a postal address to send a formal notice, write and ask for one.',
    );
  });

  it('say what the pilot is, who may join, and that an account is for one person', () => {
    expect(section(terms, 'whatThisIs')).toContain('free, and open only to people we invite');
    expect(section(terms, 'whatThisIs')).toContain('is a temporary name and may change');
    expect(section(terms, 'whatThisIs')).toContain('we do not check who members are');
    const join = section(terms, 'whoCanJoin');
    expect(join).toContain('if we invited you, you live in India and you are 18 or older');
    expect(join).toContain('we can withdraw it before it is used');
    expect(join).toContain(
      'If we learn that an account belongs to someone under 18, we close it and treat it as deleted.',
    );
    expect(section(terms, 'yourAccount')).toContain('Your account is for you alone.');
    expect(section(terms, 'yourAccount')).toContain('keep access to that mailbox');
    const mustNot = section(terms, 'whatYouMustNotDo');
    expect(mustNot).toContain("use another person's account");
    expect(mustNot).toContain('try to break in to Example Name or to disrupt it');
    expect(mustNot).toContain('try to find out whether someone is a member');
  });

  it('say why an account may be suspended, what that means, and where to write', () => {
    const suspending = section(terms, 'suspending');
    expect(suspending).toContain(
      'if you break these terms, or to protect you, another member or the service',
    );
    expect(suspending).toContain('While it is suspended you cannot sign in.');
    expect(suspending).toContain(
      'To ask about it, or to have the account deleted, write to help@example.com.',
    );
  });

  it('say how to leave, and point to the privacy notice for what is kept', () => {
    const leaving = section(terms, 'leaving');
    expect(leaving).toContain(
      `by deleting your account from the ${t('member.account.title')} page`,
    );
    expect(leaving).toContain('The privacy notice says what is kept afterwards.');
  });

  it('say what happens if the pilot ends or a company takes over, and how the terms change', () => {
    expect(section(terms, 'pilotEnds')).toContain(
      'we will tell you by email, 30 days before where we can. When it ends, every account is treated as deleted, as the privacy notice describes.',
    );
    const handover = section(terms, 'companyTakesOver');
    expect(handover).toContain('We will tell you by email at least 30 days before that happens.');
    expect(handover).toContain('you can delete your account first');
    const changes = section(terms, 'changes');
    expect(changes).toContain('we will tell you by email at least 14 days ahead');
    expect(changes).toContain('you can delete your account before the change');
    expect(changes).toContain('may come sooner, and the email will say why');
    expect(changes).toContain(
      'We will not add a charge, or take rights over anything members post',
    );
    expect(section(terms, 'feedback')).toContain('we may use what you say to improve it');
  });

  it('say that Indian law applies, and name no court and no arbitration', () => {
    expect(section(terms, 'law')).toBe(
      [
        'Law',
        'Indian law applies to these terms. If you have a complaint or a disagreement with us, please write to us first.',
      ].join('\n'),
    );
    expect(termsText).not.toMatch(/\bcourts?\b|arbitrat|jurisdiction|indemnif|at any time change/i);
  });

  it('depend on one fact: the setting that says how soon we reply', () => {
    expect(terms.factIds).toEqual(['contact.replyTime']);
    expect(terms.unconfirmedFacts).toEqual([]);
  });
});

describe('where the two documents meet', () => {
  it('give the same times: for a change, for a company taking over, and the age', () => {
    const other = {
      statedNumbers: {
        minimumAge: 21,
        changeNoticeDays: 28,
        handoverNoticeDays: 45,
        pilotEndNoticeDays: 60,
      },
    } satisfies Partial<DocumentSources>;
    const changedNotice = textOf(renderPrivacyNotice({ settings, sources: other }));
    const changedTerms = textOf(renderTerms({ settings, sources: other }));
    for (const text of [changedNotice, changedTerms]) {
      expect(text).toContain('at least 28 days ahead');
      expect(text).toMatch(/at least 45 days before/);
      expect(text).not.toMatch(/\b14 days ahead\b/);
    }
    expect(changedNotice).toContain('for people aged 21 or over');
    expect(changedTerms).toContain('you are 21 or older');
    expect(changedTerms).toContain('60 days before where we can');
  });

  it('say the same of a change: told by email, a choice to leave first, and sooner only for the three reasons', () => {
    const same =
      'If you do not agree, you can delete your account before the change. A change needed at once for safety, because a law demands it, or because a company we depend on has failed, may come sooner, and the email will say why.';
    expect(section(notice, 'changes')).toContain(same);
    expect(section(terms, 'changes')).toContain(same);
  });

  it('say the same of someone under 18, of leaving and of the person responsible', () => {
    // The terms close the account and treat it as deleted; the notice deletes it.
    expect(section(notice, 'age')).toContain('belongs to someone younger, we delete it');
    expect(section(terms, 'whoCanJoin')).toContain('we close it and treat it as deleted');
    for (const text of [noticeText, termsText]) {
      expect(text).toContain('run by one person, Asha Example Person, in Example City, India');
      expect(text).toContain('There is no company behind it yet.');
      expect(text).toContain('help@example.com');
      expect(text).toContain(
        'If you need a postal address to send a formal notice, write and ask for one.',
      );
      expect(text).toContain(`the ${t('member.account.title')} page`);
    }
  });

  it('are written plainly: no "shall", no capitalised terms of art, and neither calls the founder a team', () => {
    for (const text of [noticeText, termsText]) {
      expect(text).not.toMatch(/\bshall\b|\bhereby\b|\bherein\b|\bthereof\b|\bour team\b/i);
      expect(text).not.toMatch(/\b(the|our) (Service|Platform|User|Users|Member|Company)\b/);
    }
  });
});

describe('the details of the person responsible', () => {
  it('are settings of the build, and none is written here', () => {
    expect(documentDetailSettings).toEqual({
      responsibleName: 'RESPONSIBLE_PERSON_NAME',
      responsibleCity: 'RESPONSIBLE_PERSON_CITY',
      contactAddress: 'CONTACT_EMAIL',
      replyDays: 'CONTACT_REPLY_DAYS',
    });
    // The reply time is the setting the fact names.
    expect(deploymentFacts['contact.replyTime'].value.setting).toBe(
      documentDetailSettings.replyDays,
    );
    expect(notice.placeholders).toEqual([]);
    expect(terms.placeholders).toEqual([]);
  });

  it('are shown as placeholders nobody could take for real ones, and named, when a build has none', () => {
    for (const render of [renderPrivacyNotice, renderTerms]) {
      const bare = render();
      expect(bare.placeholders).toEqual([
        'responsibleName',
        'responsibleCity',
        'contactAddress',
        'replyDays',
      ]);
      const text = textOf(bare);
      expect(text).toContain('run by one person, [full name], in [city], India');
      expect(text).toContain('write to [contact address]. We reply within [number] working days.');
      // With no name of its own, the build shows the catalogue's.
      expect(text).toContain(`${en['product.name']} is`);
      expect(text).not.toMatch(/[{}<>]/);
    }
    expect(Object.values(documentDetailPlaceholders).every((text) => /^\[.+\]$/.test(text))).toBe(
      true,
    );
  });

  it('name each one that is missing, by itself', () => {
    const { CONTACT_EMAIL: _address, ...withoutAddress } = settings;
    expect(renderTerms({ settings: withoutAddress }).placeholders).toEqual(['contactAddress']);
    expect(
      readDocumentDetails({ ...settings, RESPONSIBLE_PERSON_CITY: '   ' }).placeholders,
    ).toEqual(['responsibleCity']);
  });

  it.each(['0', '100', '3.5', 'soon', '-2', ''])(
    'do not take "%s" for a number of working days',
    (days) => {
      const details = readDocumentDetails({ ...settings, CONTACT_REPLY_DAYS: days });
      expect(details.placeholders).toEqual(['replyDays']);
      expect(details.replyDays).toBe('[number]');
    },
  );

  it.each(['[full name]', 'A {name}', '<b>Name</b>', 'Two\nlines'])(
    'do not take "%s" for a name: nothing that could pass for a placeholder or more than a line',
    (name) => {
      expect(
        readDocumentDetails({ ...settings, RESPONSIBLE_PERSON_NAME: name }).placeholders,
      ).toEqual(['responsibleName']);
    },
  );

  it('are used as they are given, without the spaces around them', () => {
    const details = readDocumentDetails({
      ...settings,
      RESPONSIBLE_PERSON_NAME: '  Asha Example  ',
    });
    expect(details).toMatchObject({
      productName: 'Example Name',
      responsibleName: 'Asha Example',
      responsibleCity: 'Example City',
      contactAddress: 'help@example.com',
      replyDays: 3,
      placeholders: [],
    });
  });
});
