# roister – Lead List Qualification

Upload a leads CSV and an ICP PDF → the app cleans the list, generates editable company‑fit / title‑fit prompts from the ICP, runs both fit checks with an LLM, applies post‑fit data checks, and gives you a qualified list to view and export.

**Stack:** TypeScript · Next.js 14 (App Router, React) · Node route handlers · PostgreSQL (Neon) · any OpenAI‑compatible chat model.

## Run locally

```bash
git clone <this repo> && cd <repo>
npm install
cp .env.example .env.local      # fill DATABASE_URL and LLM_API_KEY
npm run db:migrate              # applies schema.sql (reads DATABASE_URL from .env.local; Node 20.12+)
npm run dev                     # http://localhost:3000
npm test                        # unit tests for name/company cleaning and email-domain rules
```

Handy extras: `npm run gen:sample -- 50000 data/big.csv` generates a large messy CSV for load testing, and `LLM_MOCK=1` swaps the LLM for a deterministic fake so you can test the pipeline without spending tokens.

### Environment variables (`.env.example`)
| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres / Neon connection string (use Neon's **pooled** string on Vercel) |
| `LLM_API_KEY` | API key for an OpenAI‑compatible chat API |
| `LLM_MODEL` | model name, default `gpt-4o-mini` |
| `LLM_BASE_URL` | optional, for other OpenAI‑compatible providers |
| `LLM_MOCK` | optional, `1` = fake classifier |

## Deploy (Vercel + Neon)
1. Create a Neon project, copy the pooled connection string, run `npm run db:migrate` against it once.
2. Push to a public GitHub repo, import it in Vercel, and add the env vars above.
3. Deploy. Route handlers use `maxDuration = 60` (allowed on Vercel's free plan).

## Architecture

```
Browser ──(CSV streamed in ~500KB chunks)──▶ /import ──bulk INSERT──▶ leads (Postgres)
Browser ──(ICP PDF)────────────────────────▶ /icp    ──pdf-parse────▶ campaigns.icp_text
Browser ──(loop while processing)──────────▶ /tick ──▶ pipeline.ts (≈40 s of work per call)
```

Pipeline stages (per campaign, state kept in the DB): `preprocess → prompts → company_fit → title_fit → post_checks → finalize`.

1. **Preprocess** – three set‑based SQL `UPDATE`s: blank email, malformed email (regex), duplicates (`row_number()` over lower‑cased email; first occurrence is kept). Each lead gets a `drop_reason`, so the report is just `COUNT(*) FILTER (...)`.
2. **Prompt generation** – one LLM call turns the ICP text into a company‑fit prompt and a title‑fit prompt, stored on the campaign and editable in the **Prompts** tab. "Save & re‑run" re‑classifies with the edited prompts. An optional checkbox pauses the run after generation so prompts can be reviewed first.
3. **Company fit** – companies are classified on their description, industry, employees, location, website. Only leads that survived preprocessing are sent.
4. **Title fit** – only leads whose company is a `fit`.
5. **Post‑fit checks** (only for leads that are fit/fit) – personal mailbox providers dropped (unless the company domain *is* the provider); email domain must match the company domain, ignoring TLD differences (`acme.io` ≙ `acme.com`, uses `tldts` so `co.uk` etc. work); first name, last name and company name cleaning.
6. **Finalize** – `qualified = true` where company fit, title fit and all checks passed. Qualified leads are viewable in the Leads tab and exportable as CSV.

### How it handles large datasets
- **Streaming import** – the browser parses the file incrementally (PapaParse) and posts ~500 KB chunks, so file size is not limited by serverless request‑body caps or browser memory. Each chunk is inserted with a single `INSERT … SELECT FROM unnest(arrays)` (thousands of rows per statement). Rows that fail to parse are written to `import_errors` and the import continues.
- **Set‑based SQL for cleaning** – no row‑by‑row loops; partial indexes cover every "pending work" query.
- **LLM calls are de‑duplicated and batched** – leads are grouped by company signature (hash of company attributes) and by distinct job title, so each unique company/title is classified once and the result is fanned out with one `UPDATE … FROM unnest(...)`. 25 companies / 60 titles go into each call and 6 calls run in parallel, with retries and exponential backoff. A 50k‑lead file typically contains a few thousand companies and a few thousand distinct titles, so LLM cost and time scale with *unique* values, not rows.
- **Resumable, time‑boxed workers** – serverless functions cannot run for minutes, so the client calls `/tick`, which works for ~40 s then returns progress. All progress lives in the table (`company_fit IS NULL` = still pending, etc.), so **Stop/Resume** and **recovery from interruption** (closed tab, crash, redeploy) continue from the last completed batch; re‑opening a `processing` campaign automatically resumes. A DB lease (`locked_until`) prevents two workers processing the same campaign.
- **Server‑side pagination & streaming export** – the Leads table uses `LIMIT/OFFSET` with indexed filters; CSV export streams keyset‑paginated pages (2,000 rows at a time) so memory stays flat.

## Data model
`campaigns` (status, stage, ICP text, prompts, lease) · `leads` (raw JSONB + typed columns, `drop_reason`, `company_fit`, `title_fit`, `qualified`, cleaned names) · `import_errors`. See `schema.sql`.

## Verified against the provided sample
Run on `roister_market_research_mixed.csv` (337 rows) + ICP v5, preprocessing gives 114 blank, 6 malformed (`not-an-email`, `a@b`, …) and 7 duplicate emails (whitespace/case‑insensitive, e.g. `"  DUPLICATE@ACME.COM  "`), matching an independent count of the file. Column mapping handles this export's layout: company name/website/industry/description, person vs. **company** location, and both the exact `Company Size` and the bucketed `Company Employee Count` (passed to the model as `exact: 139; range: 201-500`, with the prompt telling it to trust the exact count). Seniority/department are passed to title fit as context.
To run the CSV mapping test locally, put the sample file in `tests/fixtures/` (it is git‑ignored because it contains real contact data).

## Assumptions / notes
- CSV headers are matched flexibly (`Email`, `Work Email`, `Job Title`, `Company Name`, `Website`, `Employees`, …). The alias list is in `lib/columns.ts` – extend it if your file uses other names.
- If a lead has no company domain/website at all, the domain‑match check can't run and the lead is kept (personal‑email rule still applies).
- Email domain matching is strict on the company name part: `acme.io` ≙ `acme.com` is allowed, but `certifiedpower.com` vs `certifiedpowersolutions.com` is a mismatch.
- Company‑name cleaning: removes legal suffixes (Ltd, Pte Ltd, Co Ltd, Inc, LLC, LLP, …), emoji, and tagline after ` - ` / ` | `; a bracketed brand name replaces an acronym (`TFWW, Inc (TForce Worldwide)` → `TForce Worldwide`).
- The model's judgement on missing information is conservative: unclear → `no_fit`.
- Export contains qualified leads only, with cleaned names; fields starting with `= + - @` are escaped against spreadsheet formula injection.
