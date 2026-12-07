CREATE TABLE IF NOT EXISTS campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  status text NOT NULL DEFAULT 'draft',      -- draft | processing | paused | failed | completed
  stage text NOT NULL DEFAULT 'import',      -- import | preprocess | prompts | company_fit | title_fit | post_checks | finalize | completed
  icp_text text,
  icp_filename text,
  csv_filename text,
  company_prompt text,
  title_prompt text,
  pause_for_prompts boolean NOT NULL DEFAULT false,
  total_leads int NOT NULL DEFAULT 0,
  error text,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS leads (
  id bigserial PRIMARY KEY,
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  row_no int NOT NULL,
  raw jsonb,
  email text,
  first_name_raw text,
  last_name text,
  title text,
  company_raw text,
  domain text,
  industry text,
  employees text,
  location text,
  description text,
  company_extra text,         -- industry tags, products/services, company type
  title_extra text,           -- seniority / department
  company_sig text,           -- hash of company attributes: companies are classified once per signature
  title_key text,             -- lower-cased title: titles are classified once per distinct value
  status text NOT NULL DEFAULT 'ok',   -- ok | dropped
  drop_reason text,           -- blank_email | malformed_email | duplicate_email | personal_email | domain_mismatch
  company_fit text,           -- fit | no_fit
  title_fit text,             -- fit | no_fit
  post_done boolean NOT NULL DEFAULT false,
  first_name text,            -- cleaned
  company text,               -- cleaned
  qualified boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS leads_campaign_idx ON leads (campaign_id, id);
CREATE INDEX IF NOT EXISTS leads_email_idx ON leads (campaign_id, email);
CREATE INDEX IF NOT EXISTS leads_company_pending_idx ON leads (campaign_id, company_sig)
  WHERE status = 'ok' AND company_fit IS NULL;
CREATE INDEX IF NOT EXISTS leads_title_pending_idx ON leads (campaign_id, title_key)
  WHERE status = 'ok' AND company_fit = 'fit' AND title_fit IS NULL;
CREATE INDEX IF NOT EXISTS leads_post_pending_idx ON leads (campaign_id, id)
  WHERE company_fit = 'fit' AND title_fit = 'fit' AND post_done = false;
CREATE INDEX IF NOT EXISTS leads_qualified_idx ON leads (campaign_id, id) WHERE qualified;

CREATE TABLE IF NOT EXISTS import_errors (
  id bigserial PRIMARY KEY,
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  row_no int,
  message text
);
CREATE INDEX IF NOT EXISTS import_errors_campaign_idx ON import_errors (campaign_id);
