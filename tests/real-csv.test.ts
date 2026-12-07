import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import Papa from 'papaparse';
import { mapRow } from '../lib/columns';

const f = 'tests/fixtures/roister_market_research_mixed.csv';
test('maps the provided sample CSV correctly', { skip: !existsSync(f) }, () => {
  const { data } = Papa.parse<Record<string, string>>(readFileSync(f, 'utf8'), { header: true, skipEmptyLines: 'greedy' });
  const rows = data.map((r) => mapRow(r));
  const first = rows[0];
  assert.equal(first.email, 'yev@terasky.com');
  assert.equal(first.company_raw, 'TeraSky');
  assert.equal(first.domain, 'terasky.com');
  assert.equal(first.title, 'Director of Sales Engineering');
  assert.match(first.employees, /exact: 139; range: 201-500/);
  assert.match(first.location, /Israel|United States/);
  assert.ok(first.description.length > 50 && first.industry);
  assert.match(first.title_extra, /seniority: director/);
  // every row with a company website has a domain; whitespace/case in emails is normalised
  assert.ok(rows.filter((r) => r.company_raw).every((r) => r.domain));
  assert.ok(rows.some((r) => r.email === 'duplicate@acme.com'));
  assert.ok(!rows.some((r) => /\s/.test(r.email)));
});
