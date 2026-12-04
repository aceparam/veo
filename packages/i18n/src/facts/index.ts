// `@app/i18n/facts`: what the privacy notice states as fact, held as data.
// It is an entry point of its own, so that an app which only shows wording
// (the member app) does not carry it.
export type { UnconfirmedFact } from './checks.ts';
export {
  companyProblems,
  emailSendersWithoutCompany,
  factProblems,
  factsOfNoCompany,
  factsToConfirm,
  inventoryProblems,
  itemsHeldBy,
} from './checks.ts';
export type { CompanyId, FactId, FactIdOfKind } from './deployment-facts.ts';
export { companies, deploymentFacts, emailSenderCompanies } from './deployment-facts.ts';
export type {
  DeletionOutcome,
  Held,
  HeldBy,
  InventoryItem,
  InventoryItemId,
  Purpose,
  StoragePlace,
  Subject,
  SummaryGroup,
} from './inventory.ts';
export {
  deletionOutcomes,
  inventory,
  placesWithoutACompany,
  purposes,
  storagePlaces,
  subjects,
  summaryGroups,
} from './inventory.ts';
export type { ContractPeriodName, PeriodRef } from './periods.ts';
export { contractPeriods, laterContractPeriods, resolvePeriod, settingPeriod } from './periods.ts';
export type {
  Audience,
  ChangeName,
  Company,
  CountryCode,
  Fact,
  FactSource,
  IsoDate,
  NoticeAddition,
  NotStated,
  OpenEnded,
  Period,
  PeriodUnit,
  Place,
  SettingPeriod,
  ToConfirm,
  UseOfData,
} from './types.ts';
export { audiences, changeNames, countryCodes, noticeAdditions, periodUnits } from './types.ts';
