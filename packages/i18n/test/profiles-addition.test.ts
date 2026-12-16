import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import type { DocumentHistory, DocumentSources, DocumentVersion } from '../src/documents/index.ts';
import {
  currentVersion,
  dateInIndia,
  documentFingerprintInput,
  documentHistory,
  documentWordCount,
  noticeInventory,
  PROFILES_ON,
  profileAgreementNeedsRenewal,
  profilesSwitchProblems,
  realSources,
  renderPrivacyNotice,
  versionCovers,
  versionHistoryProblems,
} from '../src/documents/index.ts';
import { noticeContractPeriods } from '../src/documents/rendering.ts';
import type { InventoryItem, InventoryItemId } from '../src/facts/index.ts';
import {
  audiences,
  contractPeriods,
  inventory,
  laterContractPeriods,
  noticeAdditions,
} from '../src/facts/index.ts';

// Decisions 6 and 7 of add-member-profiles: what profiles store is in the
// inventory, named for the notice version that will describe it, and the
// notice in force does not change; profiles cannot be switched on until the
// documents in force describe them, are approved and have taken effect.

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

/**
 * The notice's fingerprint and word count without what profiles add to the
 * inventory: those of the notice in force, draft-9 (draft-7, 3,673 words,
 * when profiles were added; draft-8 rewords the limit records for
 * harden-sign-in; draft-9 is the text after the third review of
 * 2026-12-16).
 */
const BEFORE_PROFILES = {
  version: 'draft-9',
  fingerprint: 'b20bbd7a28fb5fc4ae5c2250877b007f82b5353a347bbd0def08063fca389567',
  words: 3677,
} as const;

const laterItems: InventoryItemId[] = ['profile', 'removedProfile', 'profileHold'];

/** The inventory and periods as they were before: nothing a later version adds. */
const withoutLater: Partial<DocumentSources> = {
  inventory: Object.fromEntries(
    Object.entries(inventory).filter(([id]) => !laterItems.includes(id as InventoryItemId)),
  ) as unknown as DocumentSources['inventory'],
  contractPeriods: Object.fromEntries(
    Object.entries(contractPeriods).filter(([name]) => !(name in laterContractPeriods)),
  ) as unknown as DocumentSources['contractPeriods'],
};

/** An approved version, for a history made up for a test. */
function approved(
  version: string,
  effectiveDate: string,
  extra: Partial<DocumentVersion> = {},
): DocumentVersion {
  return {
    version,
    effectiveDate: effectiveDate as DocumentVersion['effectiveDate'],
    fingerprint: 'f'.repeat(64),
    kind: 'change',
    whatChanged: 'site.privacy.changeLog.first',
    agreedWordingChanged: false,
    freshAgreementNeeded: false,
    ...extra,
  };
}

/** The real history with a version added at the end of the terms and of the notice. */
function historyWith(terms: DocumentVersion, notice: DocumentVersion): DocumentHistory {
  return {
    ...documentHistory,
    terms: [...documentHistory.terms, { ...terms, whatChanged: 'site.terms.changeLog.first' }],
    privacyNotice: [...documentHistory.privacyNotice, notice],
  };
}

describe('the notice in force, with profiles in the inventory', () => {
  it('has the same version, fingerprint and word count as before profiles were added', () => {
    expect(currentVersion('privacyNotice').version).toBe(BEFORE_PROFILES.version);
    expect(sha(documentFingerprintInput('privacyNotice'))).toBe(BEFORE_PROFILES.fingerprint);
    expect(currentVersion('privacyNotice').fingerprint).toBe(BEFORE_PROFILES.fingerprint);
    expect(documentWordCount(renderPrivacyNotice())).toBe(BEFORE_PROFILES.words);
  });

  it('renders exactly as it does from the inventory without them', () => {
    expect(renderPrivacyNotice()).toEqual(renderPrivacyNotice({ sources: withoutLater }));
    expect(documentFingerprintInput('privacyNotice')).toBe(
      documentFingerprintInput('privacyNotice', withoutLater),
    );
  });

  it('leaves out the items and the period that only a later version describes', () => {
    expect(noticeInventory().map(([id]) => id)).not.toContain('profile');
    expect(noticeInventory().map(([id]) => id)).not.toContain('removedProfile');
    expect(Object.keys(noticeContractPeriods())).not.toContain('REMOVED_PROFILE_RETENTION_DAYS');
  });
});

describe('a version that adds profiles', () => {
  const later = historyWith(
    approved('2027-01-04', '2027-01-18', { adds: ['profiles'] }),
    approved('2027-01-04', '2027-01-18', { adds: ['profiles'] }),
  );

  it('covers them, and so does every version after it', () => {
    expect(versionCovers('privacyNotice', 'profiles', '2027-01-04', later)).toBe(true);
    expect(versionCovers('privacyNotice', 'profiles', 'draft-7', later)).toBe(false);
    expect(versionCovers('privacyNotice', 'profiles', 'no-such-version', later)).toBe(false);
    const after: DocumentHistory = {
      ...later,
      privacyNotice: [...later.privacyNotice, approved('2027-02-01', '2027-02-15')],
    };
    expect(versionCovers('privacyNotice', 'profiles', '2027-02-01', after)).toBe(true);
    expect(versionCovers('privacyNotice', 'profiles')).toBe(false);
  });

  it('renders the items it adds, and asks for their wording until it is written', () => {
    expect(noticeInventory({ inventory, history: later }).map(([id]) => id)).toEqual(
      expect.arrayContaining(laterItems),
    );
    expect(Object.keys(noticeContractPeriods({ contractPeriods, history: later }))).toContain(
      'REMOVED_PROFILE_RETENTION_DAYS',
    );
    // The entries are written with that version (task 4.1, in `src/documents/pending/` until it
    // is published); without them it cannot be rendered.
    expect(() => renderPrivacyNotice({ sources: { history: later } })).toThrow(
      /site\.privacy\.yourProfile\.what is not one of the document's entries/,
    );
  });
});

describe('what profiles add to the inventory', () => {
  it('names only additions that exist, and audiences that exist', () => {
    for (const [id, item] of Object.entries(inventory) as [string, InventoryItem][]) {
      if (item.fromNotice !== undefined) expect(noticeAdditions, id).toContain(item.fromNotice);
      for (const audience of item.shownTo ?? []) expect(audiences, id).toContain(audience);
      for (const addition of Object.keys(item.laterHolds ?? {})) {
        expect(noticeAdditions, id).toContain(addition);
      }
    }
  });

  it('holds the profile, shown to signed-in members, and the removed copy, shown to nobody', () => {
    expect(inventory.profile).toMatchObject({
      holds: [
        'profileIdentifier',
        'displayName',
        'formerEmployer',
        'role',
        'yearLeft',
        'whetherHidden',
        'timeCreatedAndChanged',
      ],
      purposes: ['recogniseEachOther'],
      keptWhileAccountExists: true,
      where: 'database',
      whenAccountDeleted: 'removedAtOnce',
      fromNotice: 'profiles',
      shownTo: ['signedInMembers'],
    });
    expect(inventory.removedProfile).toMatchObject({
      periods: { removedDays: { from: 'contract', constant: 'REMOVED_PROFILE_RETENTION_DAYS' } },
      where: 'database',
      fromNotice: 'profiles',
    });
    expect(inventory.removedProfile).not.toHaveProperty('shownTo');
    // No other item is shown to anyone but the person responsible and the person.
    const shown = Object.entries(inventory)
      .filter(([, item]) => (item as InventoryItem).shownTo !== undefined)
      .map(([id]) => id);
    expect(shown).toEqual(['profile']);
  });

  it('adds the profile agreement and the counts per member to the items that hold them', () => {
    expect(inventory.agreements.laterHolds).toEqual({ profiles: ['agreementToShowYourProfile'] });
    expect(inventory.limitCounts.laterHolds).toEqual({
      profiles: ['keyedHashOfAccountIdentifier'],
    });
  });
});

describe('switching profiles on', () => {
  it('is refused today: the documents are drafts and do not describe profiles', () => {
    expect(profilesSwitchProblems('2026-12-02')).toEqual([
      'terms draft-3 is a draft: approve and publish a version that describes profiles',
      'terms draft-3 does not describe profiles: no version adds them',
      'privacyNotice draft-9 is a draft: approve and publish a version that describes profiles',
      'privacyNotice draft-9 does not describe profiles: no version adds them',
    ]);
  });

  it('is refused before the versions that describe profiles take effect, and allowed from that day in India', () => {
    const later = historyWith(
      approved('2027-01-04', '2027-01-18', { adds: ['profiles'] }),
      approved('2027-01-04', '2027-01-18', { adds: ['profiles'] }),
    );
    expect(profilesSwitchProblems('2027-01-17', later)).toEqual([
      'terms 2027-01-04 takes effect on 2027-01-18, after 2027-01-17',
      'privacyNotice 2027-01-04 takes effect on 2027-01-18, after 2027-01-17',
    ]);
    expect(profilesSwitchProblems('2027-01-18', later)).toEqual([]);
    // 18:30 UTC on the 17th is already the 18th in India.
    expect(dateInIndia(new Date('2027-01-17T18:29:59.999Z'))).toBe('2027-01-17');
    expect(dateInIndia(new Date('2027-01-17T18:30:00.000Z'))).toBe('2027-01-18');
  });

  it('is refused while either document in force does not describe profiles', () => {
    const noticeOnly = historyWith(
      approved('2027-01-04', '2027-01-18'),
      approved('2027-01-04', '2027-01-18', { adds: ['profiles'] }),
    );
    expect(profilesSwitchProblems('2027-02-01', noticeOnly)).toEqual([
      'terms 2027-01-04 does not describe profiles: no version adds them',
    ]);
  });

  it('is off in this build, or the documents in force allow it', () => {
    // The guard on the commit that switches profiles on: CI fails here
    // until the documents in force describe profiles and are in effect.
    expect(PROFILES_ON ? profilesSwitchProblems(dateInIndia(new Date())) : []).toEqual([]);
    expect(PROFILES_ON).toBe(false);
  });
});

describe('the profile agreement', () => {
  const later = historyWith(
    approved('2027-01-04', '2027-01-18', { adds: ['profiles'] }),
    approved('2027-01-04', '2027-01-18', { adds: ['profiles'] }),
  );

  it('stands while no later version asks for it again', () => {
    expect(
      profileAgreementNeedsRenewal({ terms: '2027-01-04', privacyNotice: '2027-01-04' }, later),
    ).toBe(false);
  });

  it('is asked for again after a version that needs fresh agreement from members with a profile, or from everyone', () => {
    for (const fresh of ['profiles', true] as const) {
      const renewed: DocumentHistory = {
        ...later,
        privacyNotice: [
          ...later.privacyNotice,
          approved('2027-03-01', '2027-03-15', { freshAgreementNeeded: fresh }),
        ],
      };
      expect(
        profileAgreementNeedsRenewal({ terms: '2027-01-04', privacyNotice: '2027-01-04' }, renewed),
      ).toBe(true);
      expect(
        profileAgreementNeedsRenewal({ terms: '2027-01-04', privacyNotice: '2027-03-01' }, renewed),
      ).toBe(false);
    }
  });

  it('is asked for again when the version agreed to is no longer listed', () => {
    expect(
      profileAgreementNeedsRenewal({ terms: 'draft-9', privacyNotice: '2027-01-04' }, later),
    ).toBe(true);
  });

  it('can be asked for again only by a version that describes profiles', () => {
    const early: DocumentHistory = {
      ...documentHistory,
      privacyNotice: [
        ...documentHistory.privacyNotice,
        approved('2027-01-04', '2027-01-18', { freshAgreementNeeded: 'profiles' }),
      ],
    };
    expect(versionHistoryProblems(early)).toContain(
      'privacyNotice 2027-01-04: it asks for fresh agreement to profiles, which it does not describe',
    );
    expect(versionHistoryProblems(later)).toEqual([]);
  });
});

describe('the real sources', () => {
  it('are what the notice is rendered from when nothing is replaced', () => {
    expect(realSources.inventory).toBe(inventory);
  });
});
