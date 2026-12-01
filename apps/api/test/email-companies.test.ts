import {
  companies,
  deploymentFacts,
  emailSenderCompanies,
  emailSendersWithoutCompany,
  itemsHeldBy,
} from '@app/i18n/facts';
import { describe, expect, it } from 'vitest';

import {
  ConfigurationError,
  emailSenderNames,
  loadConfiguration,
} from '../src/modules/configuration/index.ts';
import { UNREACHABLE_DATABASE_URL } from './support/app.ts';
import { serviceEnvironment } from './support/environment.ts';

// Every way the service can send email, other than the development one,
// hands each member's address and code to a company. The privacy notice
// names that company from the facts in `@app/i18n/facts`, so a sender
// without an entry there is a company the notice does not mention: task 2.3
// of add-terms-and-privacy-notice.

/** The one sender that delivers nothing: it prints each message to the service's own output. */
const DEVELOPMENT = 'development';

describe('every email sender but the development one', () => {
  it('has a company in the facts the privacy notice is written from', () => {
    expect(emailSenderNames).toContain(DEVELOPMENT);
    expect(emailSenderNames.length).toBeGreaterThan(1);
    expect(emailSendersWithoutCompany(emailSenderNames, DEVELOPMENT)).toEqual([]);
  });

  it('is named with its country, with what it receives and with how long it keeps it', () => {
    for (const sender of emailSenderNames.filter((name) => name !== DEVELOPMENT)) {
      const company = companies[emailSenderCompanies[sender]];
      expect(deploymentFacts[company.name].value, sender).toBeTruthy();
      expect(deploymentFacts[company.country].value, sender).toBeTruthy();
      expect(deploymentFacts[company.receivesMemberData].value, sender).toBe(true);
      expect(itemsHeldBy(emailSenderCompanies[sender]), sender).toContain('sentEmails');
    }
    // The one real sender is the module the company's name was read in.
    expect(deploymentFacts['emailCompany.name']).toMatchObject({
      value: 'Resend',
      source: { files: ['apps/api/src/modules/sign-in/resend.ts'] },
    });
  });

  it('fails the check when the service learns a sender that has no company', () => {
    // A stand-in for the list in the configuration, with one sender more.
    const withAnother = [...emailSenderNames, 'another-service'];
    expect(emailSendersWithoutCompany(withAnother, DEVELOPMENT)).toEqual(['another-service']);
    // Nor does a real sender pass by being called the development one somewhere else.
    expect(emailSendersWithoutCompany(emailSenderNames, 'resend')).toEqual([DEVELOPMENT]);
  });

  it('is every sender the service can be told to use: no other name is accepted', () => {
    const settings = { ...serviceEnvironment, DATABASE_URL: UNREACHABLE_DATABASE_URL };
    expect(loadConfiguration(settings).emailSender).toBe(DEVELOPMENT);
    let refusal: unknown;
    try {
      loadConfiguration({ ...settings, EMAIL_SENDER: 'another-service' });
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(ConfigurationError);
    expect((refusal as ConfigurationError).problems).toEqual([
      { variable: 'EMAIL_SENDER', problem: `must be one of: ${emailSenderNames.join(', ')}` },
    ]);
  });
});
