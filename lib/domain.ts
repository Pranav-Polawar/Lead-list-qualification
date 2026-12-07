import { parse } from 'tldts';
import { normDomain } from './columns';

export const PERSONAL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'hotmail.com', 'outlook.com', 'live.com',
  'msn.com', 'icloud.com', 'me.com', 'aol.com', 'protonmail.com', 'proton.me',
]);

export type EmailCheck = 'ok' | 'personal_email' | 'domain_mismatch';

const emailDomain = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase();
const registrable = (d: string) => parse(d).domain ?? d;
const brand = (d: string) => parse(d).domainWithoutSuffix ?? d.split('.')[0];

/**
 * Personal mailbox providers are dropped unless the company domain IS the provider.
 * Otherwise the email domain must belong to the company; TLD variations (acme.io vs acme.com) are allowed.
 * If the lead has no company domain at all there is nothing to compare against, so the lead is kept.
 */
export function checkEmail(email: string, companyDomain: string): EmailCheck {
  const ed = emailDomain(email);
  const cd = normDomain(companyDomain);
  if (PERSONAL_DOMAINS.has(ed)) return cd && registrable(cd) === ed ? 'ok' : 'personal_email';
  if (!cd) return 'ok';
  return brand(ed) === brand(cd) ? 'ok' : 'domain_mismatch';
}
