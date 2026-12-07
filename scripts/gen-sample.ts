// Usage: npm run gen:sample -- 50000 data/big.csv
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const n = Number(process.argv[2] ?? 20000);
const out = process.argv[3] ?? 'data/big.csv';
mkdirSync(dirname(out), { recursive: true });
const w = createWriteStream(out);
const industries = ['Software', 'Construction', 'Logistics', 'Healthcare', 'Fintech', 'Manufacturing'];
const titles = ['Chief Technology Officer', 'Marketing Manager', 'VP Engineering', 'DevOps Lead', 'Recruiter', 'CEO', 'Engineering Manager'];
const suffix = ['', ' Inc', ' Ltd.', ', LLC', ' Pte Ltd', ' - Powered by AI'];
const prefix = ['', '', '', 'Dr. ', 'Prof. ', 'Mr ', '🚀 '];
const personal = ['gmail.com', 'yahoo.com', 'outlook.com'];
const csv = (v: string) => `"${v.replace(/"/g, '""')}"`;
w.write('Email,First Name,Last Name,Job Title,Company Name,Company Website,Industry,Employees,Location,Company Description\n');
for (let i = 0; i < n; i++) {
  const c = i % 4000;
  const co = `Company${c}`;
  const dom = `company${c}.com`;
  let email = `person${i}@${dom}`;
  const r = i % 50;
  if (r === 0) email = '';
  else if (r === 1) email = `bad-email-${i}`;
  else if (r === 2 && i > 100) email = `person${i - 100}@company${(i - 100) % 4000}.com`;
  else if (r === 3) email = `person${i}@${personal[i % 3]}`;
  else if (r === 4) email = `person${i}@otherco${i}.com`;
  else if (r === 5) email = `person${i}@company${c}.io`;
  w.write([
    csv(email), csv(prefix[i % prefix.length] + 'Jane Ann'), csv('Doe'), csv(titles[i % titles.length]),
    csv(co + suffix[c % suffix.length]), csv(`https://www.${dom}`), csv(industries[c % industries.length]),
    csv(String(10 + ((c * 37) % 3000))), csv('United States'), csv(`${co} builds ${industries[c % industries.length].toLowerCase()} products.`),
  ].join(',') + '\n');
}
w.end(() => console.log(`Wrote ${n} rows to ${out}`));
