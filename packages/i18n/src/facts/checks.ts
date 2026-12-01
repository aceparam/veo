import type { CompanyId, FactId } from './deployment-facts.ts';
import { companies, deploymentFacts, emailSenderCompanies } from './deployment-facts.ts';
import type { InventoryItem, InventoryItemId } from './inventory.ts';
import { inventory, placesWithoutACompany } from './inventory.ts';
import type { Company, Fact, ToConfirm } from './types.ts';
import { changeNames } from './types.ts';

/**
 * The questions the tests, and later the build that publishes the notice,
 * ask of the facts and the inventory. Each takes the real data unless it is
 * given other data, which is how the tests show that a broken entry is
 * caught.
 */

/** A fact that is still to be confirmed, and who must confirm it. */
export interface UnconfirmedFact {
  readonly fact: string;
  readonly toConfirm: ToConfirm;
}

/**
 * Which facts are still to be confirmed.
 *
 * The privacy notice cannot be approved or published while a fact it
 * depends on is one of these (design decision 3 of
 * `add-terms-and-privacy-notice`). With no argument this looks at every
 * fact: the file holds only what the notice states or relies on, so that is
 * the safe answer. Whoever renders the notice may pass the names of the
 * facts its text really uses, to ask about those alone.
 */
export function factsToConfirm(
  used: Iterable<FactId> = Object.keys(deploymentFacts) as FactId[],
  facts: Readonly<Record<string, Fact>> = deploymentFacts,
): UnconfirmedFact[] {
  const unconfirmed: UnconfirmedFact[] = [];
  for (const name of new Set<string>(used)) {
    const toConfirm = facts[name]?.toConfirm;
    if (toConfirm) unconfirmed.push({ fact: name, toConfirm });
  }
  return unconfirmed;
}

const REAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealDate(text: string): boolean {
  const parts = REAL_DATE.exec(text);
  if (!parts) return false;
  const date = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

/** Every piece of text a source is made of. */
function sourceTexts(source: Fact['source']): string[] {
  switch (source.read) {
    case 'repository':
      return [...source.files];
    case 'vendor':
      return [source.vendor, source.page];
    case 'decision':
      return [source.decision];
    case 'record':
      return [source.says];
  }
}

// An address, or what follows the question mark in one: a source is named in
// words, so that nothing which tracks a visit is ever copied into this file.
const LOOKS_LIKE_AN_ADDRESS = /:\/\/|\bwww\.|[?&][\w-]+=/i;

/**
 * What is wrong with the facts, one sentence for each problem; empty when
 * nothing is. It checks what the types cannot:
 *
 * - every fact says what was read, in words and never as an address, and
 *   the day it was read, which is a real date;
 * - a fact whose value is not known, whose page was not opened, or which the
 *   record states without a source is marked to confirm;
 * - a "to confirm" names the change, the task numbers and who does them, and
 *   says what must be found out;
 * - a length of time is a whole number above zero, or names its setting;
 *   one that says the company states no period is an answer, and so is not
 *   also marked to confirm.
 */
export function factProblems(facts: Readonly<Record<string, Fact>> = deploymentFacts): string[] {
  const problems: string[] = [];
  for (const [name, fact] of Object.entries(facts)) {
    const source = fact.source as Fact['source'] | undefined;
    const texts = source ? sourceTexts(source) : [];
    if (texts.length === 0 || texts.some((text) => typeof text !== 'string' || !text.trim())) {
      problems.push(`${name} has no source: say what was read`);
    }
    if (texts.some((text) => typeof text === 'string' && LOOKS_LIKE_AN_ADDRESS.test(text))) {
      problems.push(`${name} gives its source as an address: name the page in words`);
    }
    if (typeof fact.checked !== 'string' || !isRealDate(fact.checked)) {
      problems.push(`${name} has no date on which it was checked, as 2026-11-29`);
    }

    const toConfirm = fact.toConfirm;
    if (toConfirm) {
      const tasks = (toConfirm.tasks as readonly string[] | undefined) ?? [];
      if (
        !changeNames.includes(toConfirm.change) ||
        tasks.length === 0 ||
        tasks.some((task) => !/^[1-9][0-9]*\.[1-9][0-9]*$/.test(task))
      ) {
        problems.push(
          `${name} is to confirm, and does not name the change and task that settle it`,
        );
      }
      if (toConfirm.by !== 'founder' && toConfirm.by !== 'whoever does the task') {
        problems.push(`${name} is to confirm, and does not say who confirms it`);
      }
      if (typeof toConfirm.what !== 'string' || !toConfirm.what.trim()) {
        problems.push(`${name} is to confirm, and does not say what must be found out`);
      }
    } else {
      if (fact.value === null || fact.value === undefined) {
        problems.push(`${name} has no value and is not marked to confirm`);
      }
      if (source?.read === 'vendor' && !source.opened) {
        problems.push(`${name} rests on a page that was not opened and is not marked to confirm`);
      }
      if (source?.read === 'record') {
        problems.push(`${name} has no source but the record itself and is not marked to confirm`);
      }
    }

    if (fact.kind === 'period' && fact.value !== null) {
      const value = fact.value;
      if ('amount' in value && !(Number.isInteger(value.amount) && value.amount > 0)) {
        problems.push(`${name} is a length of time that is not a whole number above zero`);
      }
      // "The company does not say" is an answer somebody was given, or read.
      if ('stated' in value && toConfirm) {
        problems.push(
          `${name} says the company states no period and is still marked to confirm: it is one or the other`,
        );
      }
      if ('setting' in value && !/^[A-Z][A-Z0-9_]*$/.test(value.setting)) {
        problems.push(`${name} takes its number from a setting and does not name one`);
      }
    }
  }
  return problems;
}

/**
 * The facts that are about no company: how soon people are answered, how
 * long the founder's own list of requests keeps what it holds, and what is
 * known of the outside body a person can complain to.
 */
export const factsOfNoCompany: readonly FactId[] = [
  'contact.replyTime',
  'complaints.fullAnswerTime',
  'requestList.addressRetention',
  'requestList.lineRetention',
  'dataProtectionBoard.knownToTakeComplaints',
];

/**
 * What is wrong with the companies' entries; empty when nothing is. Each of
 * a company's facts must exist and be of the right kind, and no fact may be
 * left belonging to nothing: every fact is a company's, or one of `apart`.
 */
export function companyProblems(
  all: Readonly<Record<string, Company>> = companies,
  facts: Readonly<Record<string, Fact>> = deploymentFacts,
  apart: readonly string[] = factsOfNoCompany,
): string[] {
  const problems: string[] = [];
  const claimed = new Set<string>(apart);
  const expect = (company: string, role: string, fact: string | null, kind: Fact['kind']) => {
    if (fact === null) return;
    claimed.add(fact);
    const found = facts[fact];
    if (!found) problems.push(`${company}: its ${role} is the fact ${fact}, which does not exist`);
    else if (found.kind !== kind)
      problems.push(`${company}: its ${role} is the fact ${fact}, which is not a ${kind}`);
  };
  for (const [name, company] of Object.entries(all)) {
    expect(name, 'name', company.name, 'company');
    expect(name, 'country', company.country, 'country');
    expect(name, "answer to whether it receives members' data", company.receivesMemberData, 'flag');
    expect(name, 'place', company.dataLocation, 'place');
    for (const other of company.otherFacts) {
      claimed.add(other);
      if (!facts[other]) problems.push(`${name}: it lists the fact ${other}, which does not exist`);
    }
    const receives = facts[company.receivesMemberData]?.value;
    if (receives === true && company.dataLocation === null) {
      problems.push(`${name} receives members' data, and no fact says where it is kept`);
    }
  }
  for (const fact of Object.keys(facts)) {
    if (!claimed.has(fact))
      problems.push(`the fact ${fact} belongs to no company and is not listed apart`);
  }
  return problems;
}

/**
 * What is wrong with the inventory; empty when nothing is.
 *
 * - every item says how long it is kept: for the life of the account, or by
 *   at least one period;
 * - a period's name can be a placeholder in a catalogue entry, and its
 *   reference leads to a length of time;
 * - an item names something it holds once;
 * - an item in a company's systems names a company that receives members'
 *   data, and every such company is named by at least one item, so that
 *   "what it receives" is never empty; an item kept where no company's
 *   systems are (the person's own browser, the founder's own notes) names
 *   none.
 */
export function inventoryProblems(
  items: Readonly<Record<string, InventoryItem>> = inventory,
  all: Readonly<Record<string, Company>> = companies,
  facts: Readonly<Record<string, Fact>> = deploymentFacts,
): string[] {
  const problems: string[] = [];
  const named = new Set<string>();
  for (const [name, item] of Object.entries(items)) {
    const periods = Object.entries(item.periods);
    if (!item.keptWhileAccountExists && periods.length === 0) {
      problems.push(`${name} does not say how long it is kept`);
    }
    for (const [slot, ref] of periods) {
      if (!/^[a-z][A-Za-z0-9]*$/.test(slot)) {
        problems.push(`${name}: the period "${slot}" cannot be a placeholder's name`);
      }
      if (ref.from === 'fact' && facts[ref.fact]?.kind !== 'period') {
        problems.push(`${name}: the period "${slot}" refers to ${ref.fact}, which is not a period`);
      }
    }
    if (new Set(item.holds).size !== item.holds.length) {
      problems.push(`${name} names something it holds twice`);
    }
    const ownPlace = (placesWithoutACompany as readonly string[]).includes(item.where);
    if (!ownPlace && item.companies.length === 0) {
      problems.push(`${name} is kept in somebody's systems and names no company`);
    }
    if (ownPlace && item.companies.length > 0) {
      problems.push(`${name} is kept where no company's systems are, and names a company`);
    }
    for (const company of item.companies) {
      named.add(company);
      const entry = all[company];
      if (!entry) {
        problems.push(`${name} names the company ${company}, which has no entry`);
      } else if (facts[entry.receivesMemberData]?.value !== true) {
        problems.push(
          `${name} is kept by ${company}, whose entry does not say it receives members' data`,
        );
      }
    }
  }
  for (const [name, company] of Object.entries(all)) {
    if (facts[company.receivesMemberData]?.value === true && !named.has(name)) {
      problems.push(`${name} receives members' data, and no inventory item says what`);
    }
  }
  return problems;
}

/** The inventory items that are in one company's systems: what it receives. */
export function itemsHeldBy(company: CompanyId): InventoryItemId[] {
  return (Object.keys(inventory) as InventoryItemId[]).filter((item) =>
    (inventory[item].companies as readonly CompanyId[]).includes(company),
  );
}

/**
 * The email senders that have no company in the facts, out of the names the
 * API accepts for `EMAIL_SENDER`. The development sender delivers nothing
 * and needs none. Anything this returns is a company that would receive
 * every member's address and code without the notice naming it.
 */
export function emailSendersWithoutCompany(
  senders: readonly string[],
  developmentSender = 'development',
  known: Readonly<Record<string, string>> = emailSenderCompanies,
  all: Readonly<Record<string, Company>> = companies,
): string[] {
  return senders.filter((sender) => {
    if (sender === developmentSender) return false;
    const company = Object.hasOwn(known, sender) ? known[sender] : undefined;
    return company === undefined || !Object.hasOwn(all, company);
  });
}
