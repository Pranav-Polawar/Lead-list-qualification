import OpenAI from 'openai';

export type Fit = 'fit' | 'no_fit';
const MODEL = process.env.LLM_MODEL || 'gpt-4o-mini';
let client: OpenAI | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function getClient() {
  if (!process.env.LLM_API_KEY) throw new Error('LLM_API_KEY is not set (or set LLM_MOCK=1 for a fake classifier)');
  return (client ??= new OpenAI({ apiKey: process.env.LLM_API_KEY, baseURL: process.env.LLM_BASE_URL || undefined }));
}

async function chatJson(system: string, user: string, retries = 4): Promise<any> {
  let lastErr: unknown;
  for (let i = 0; i < retries; i++) {
    try {
      const r = await getClient().chat.completions.create({
        model: MODEL,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      });
      return JSON.parse(r.choices[0]?.message?.content || '{}');
    } catch (e) {
      lastErr = e;
      await sleep(800 * 2 ** i + Math.random() * 300);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('LLM request failed');
}

export async function generatePrompts(icpText: string): Promise<{ companyPrompt: string; titlePrompt: string }> {
  if (process.env.LLM_MOCK === '1') {
    return {
      companyPrompt: `Mock company-fit prompt.\n\nICP:\n${icpText.slice(0, 1500)}`,
      titlePrompt: `Mock title-fit prompt.\n\nICP:\n${icpText.slice(0, 1500)}`,
    };
  }
  const system =
    'You are a B2B sales operations expert. Given an Ideal Customer Profile (ICP) document, write two prompts that another LLM will use as ' +
    'classification instructions. Respond ONLY with JSON: {"company_fit_prompt": string, "title_fit_prompt": string}.\n\n' +
    'company_fit_prompt must:\n' +
    '- State the target segment/industry/niche/sub-niche and describe what a company in that segment looks like (not just keyword matching: judge from the description, industry, industry tags and products/services).\n' +
    '- State the exact headcount ranges and the target geographies from the ICP. Tell the classifier that the input "employees" field may contain an exact count and/or a range; when both are present and they disagree, trust the exact count. Tell it that "location" is the company\'s city/state/country and that countries must be mapped to regions (e.g. United States and Canada are in North America).\n' +
    '- List the ICP\'s positive, negative and disqualifying signals, and say they only count when the provided data actually shows them (absence of a signal is neutral).\n' +
    '- Say that a company is a fit only if segment, headcount AND location all match, and that missing or insufficient data means no_fit.\n\n' +
    'title_fit_prompt must:\n' +
    '- List the primary and secondary buyer titles from the ICP verbatim, and accept reasonable variants (abbreviations such as CMO, "VP"/"Vice President", "Head of", seniority prefixes like Senior or Global, and regional/territory suffixes) as long as the role AND seniority are equivalent.\n' +
    '- Explain how to use the optional "context" field (seniority, department) as a tie-breaker.\n' +
    '- Say that unrelated functions, junior/individual-contributor roles, and advisory-only roles are no_fit.\n\n' +
    'Both prompts must be self-contained, concrete, and say that the answer for each item is exactly "fit" or "no_fit".';
  const out = await chatJson(system, `ICP DOCUMENT:\n\n${icpText.slice(0, 24000)}`);
  const companyPrompt = String(out.company_fit_prompt ?? '').trim();
  const titlePrompt = String(out.title_fit_prompt ?? '').trim();
  if (!companyPrompt || !titlePrompt) throw new Error('Prompt generation returned an empty prompt');
  return { companyPrompt, titlePrompt };
}

function mockFit(item: unknown): Fit {
  const s = JSON.stringify(item);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 3 === 0 ? 'no_fit' : 'fit';
}

/** Classify items (each carries a numeric `id` unique within the call). Returns id -> fit. */
export async function classify(prompt: string, items: ({ id: number } & Record<string, unknown>)[]): Promise<Map<number, Fit>> {
  const result = new Map<number, Fit>();
  if (process.env.LLM_MOCK === '1') {
    for (const it of items) result.set(it.id, mockFit({ ...it, id: 0 }));
    return result;
  }
  const system =
    `${prompt}\n\n---\nYou will receive a JSON array of items. Classify EVERY item as "fit" or "no_fit" according to the criteria above. ` +
    'Judge from the information given; if it is clearly insufficient to show a fit, answer "no_fit". Item fields may be empty. ' +
    'Respond ONLY with JSON: {"results":[{"id":<id>,"fit":"fit"|"no_fit"}]} containing one entry per input item.';
  let pending = items;
  for (let attempt = 0; attempt < 3 && pending.length; attempt++) {
    const out = await chatJson(system, JSON.stringify(pending));
    const list: any[] = Array.isArray(out?.results) ? out.results : [];
    for (const r of list) {
      const id = Number(r?.id);
      const fit = String(r?.fit ?? '').toLowerCase().replace(/[\s-]/g, '_');
      if (Number.isInteger(id) && (fit === 'fit' || fit === 'no_fit')) result.set(id, fit);
    }
    pending = items.filter((i) => !result.has(i.id));
  }
  for (const i of pending) result.set(i.id, 'no_fit'); // model never answered: be conservative
  return result;
}
