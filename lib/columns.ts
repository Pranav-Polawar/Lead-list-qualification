import { createHash } from 'node:crypto';

// Header aliases (normalised: lower-case, alphanumerics only). Add more here if your CSV differs.
const ALIASES: Record<string, string[]> = {
  email: ['email', 'emailaddress', 'workemail', 'businessemail', 'email1', 'contactemail'],
  first_name: ['firstname', 'first', 'givenname', 'fname'],
  last_name: ['lastname', 'last', 'surname', 'lname', 'familyname'],
  title: ['jobtitle', 'title', 'position', 'role', 'designation', 'persontitle'],
  company: ['company', 'companyname', 'organization', 'organisation', 'account', 'accountname', 'employer'],
  domain: ['companydomain', 'domain', 'website', 'companywebsite', 'companyurl', 'url', 'companydomainname', 'websiteurl'],
  industry: ['industry', 'companyindustry', 'sector', 'primaryindustry'],
  employees: ['companyemployeecount', 'employees', 'employeecount', 'numberofemployees', 'companysize', 'size', 'companyemployees', 'headcount', 'employeerange', 'employeesize', 'companytotalheadcount'],
  location: ['companylocation', 'hqlocation', 'headquarters', 'companyhq', 'location'],
  description: ['companydescription', 'description', 'about', 'companybio', 'shortdescription', 'companyabout', 'companyseodescription', 'seodescription'],
  tags: ['companyindustrytags', 'industrytags', 'tags', 'keywords'],
  products: ['companyproductandservices', 'companyproductsandservices', 'productsandservices', 'products', 'services'],
  ctype: ['companytype', 'organizationtype'],
  seniority: ['seniority', 'level', 'senioritylevel'],
  department: ['department', 'function', 'jobfunction'],
};

export type Mapped = {
  email: string; first_name_raw: string; last_name: string; title: string; company_raw: string;
  domain: string; industry: string; employees: string; location: string; description: string;
  company_extra: string; title_extra: string; company_sig: string; title_key: string;
};

export function normDomain(v: string): string {
  let s = (v ?? '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('@')) s = s.slice(s.lastIndexOf('@') + 1);
  s = s.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[\/?#\s]/)[0];
  return s;
}

export function mapRow(raw: Record<string, unknown>): Mapped {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Row is not a key/value record');
  const norm: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k.startsWith('__') || v == null || typeof v === 'object') continue;
    const nk = k.toLowerCase().replace(/[^a-z0-9]/g, '');
    const sv = String(v).trim();
    if (sv && !(nk in norm)) norm[nk] = sv;
  }
  const pick = (field: string) => {
    for (const a of ALIASES[field]) if (norm[a]) return norm[a];
    return '';
  };
  const cut = (v: string, n: number) => (v.length > n ? v.slice(0, n) + '…' : v);

  // Headcount: keep every size signal (exact count and/or bucket) – the model is told to prefer the exact figure.
  const sizes = [...new Set(ALIASES.employees.map((a) => norm[a]).filter(Boolean))];
  const exact = sizes.find((v) => /^[\d,]+$/.test(v));
  const range = sizes.find((v) => /^[\d,]+\s*[-–+]\s*[\d,]*$/.test(v) && v !== exact);
  const employees = sizes.length === 0 ? '' : exact && range ? `exact: ${exact}; range: ${range}` : exact ? `exact: ${exact}` : range ? `range: ${range}` : sizes.join(' / ');

  // Company location: City, State, Country (the street address adds noise); fall back to any location column.
  const parts = ['companycity', 'companystate', 'companycountry'].map((k) => norm[k]).filter(Boolean);
  const location = parts.length ? parts.join(', ') : pick('location') || norm['country'] || '';

  const extraBits = [
    pick('tags') && `Industry tags: ${cut(pick('tags'), 300)}`,
    pick('products') && `Products/services: ${cut(pick('products'), 300)}`,
    pick('ctype') && `Company type: ${pick('ctype')}`,
  ].filter(Boolean);
  const titleBits = [pick('seniority') && `seniority: ${pick('seniority')}`, pick('department') && `department: ${pick('department')}`].filter(Boolean);

  const m = {
    email: pick('email').toLowerCase().replace(/\s+/g, ''),
    first_name_raw: pick('first_name'),
    last_name: pick('last_name'),
    title: pick('title'),
    company_raw: pick('company'),
    domain: normDomain(pick('domain')),
    industry: pick('industry'),
    employees,
    location,
    description: cut(pick('description'), 600),
    company_extra: extraBits.join('. '),
    title_extra: titleBits.join('; '),
  };
  const company_sig = createHash('md5')
    .update([m.company_raw, m.domain, m.industry, m.employees, m.location, m.description, m.company_extra].join('\u0001').toLowerCase())
    .digest('hex');
  return { ...m, company_sig, title_key: (m.title + '|' + m.title_extra).toLowerCase().replace(/\s+/g, ' ').trim() };
}
