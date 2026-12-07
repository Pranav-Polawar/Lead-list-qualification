import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanCompanyName, cleanFirstName } from '../lib/clean';
import { checkEmail } from '../lib/domain';
import { mapRow } from '../lib/columns';

test('company names (examples from the assignment)', () => {
  const cases: [string, string][] = [
    ['Forceget Supply Chain Logistics - Powered by AI', 'Forceget Supply Chain Logistics'],
    ['TFWW, Inc (TForce Worldwide)', 'TForce Worldwide'],
    ['Acme Inc', 'Acme'],
    ['Northwind LLC', 'Northwind'],
    ['Example Ltd.', 'Example'],
    ['Globex Pte Ltd', 'Globex'],
    ['Initech Co., Ltd', 'Initech'],
    ['Hooli, L.L.C.', 'Hooli'],
    ['Acme Inc (USA)', 'Acme'],
    ['Rocket 🚀 Labs Inc', 'Rocket Labs'],
    ['Coca-Cola', 'Coca-Cola'],
  ];
  for (const [i, o] of cases) assert.equal(cleanCompanyName(i), o, i);
});

test('first names', () => {
  const cases: [string, string][] = [
    ['Dr. Jane', 'Jane'], ['Prof. John', 'John'], ['Dr. Mary Ann', 'Mary'], ['Jane Smith', 'Jane Smith'],
    ['Mr Bob', 'Bob'], ['professor Ada', 'Ada'], ['🚀 Jane Doe', 'Jane'], ['Drew', 'Drew'], ['Miss. Piggy Ms', 'Piggy'],
  ];
  for (const [i, o] of cases) assert.equal(cleanFirstName(i), o, i);
});

test('email vs company domain (table from the assignment)', () => {
  assert.equal(checkEmail('jane@gmail.com', 'acme.com'), 'personal_email');
  assert.equal(checkEmail('jane@gmail.com', 'gmail.com'), 'ok');
  assert.equal(checkEmail('lee@otherco.com', 'acme.com'), 'domain_mismatch');
  assert.equal(checkEmail('pat@acme.io', 'acme.com'), 'ok');
  assert.equal(checkEmail('john@acme.com', 'https://www.acme.com/about'), 'ok');
  assert.equal(checkEmail('a@mail.acme.co.uk', 'acme.com'), 'ok');
});

test('column mapping tolerates header variants', () => {
  const m = mapRow({ 'Email Address': ' A@B.com ', 'First Name': 'Jo', 'Job Title': 'CTO', 'Company Name': 'X', Website: 'https://www.x.com/', '# Employees': '', Employees: '50' });
  assert.equal(m.email, 'a@b.com');
  assert.equal(m.domain, 'x.com');
  assert.equal(m.employees, 'exact: 50');
});
