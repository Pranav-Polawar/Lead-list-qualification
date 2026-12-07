const SYMBOLS = /[^\p{L}\p{M}\p{N}\s.'’-]/gu;
const EMOJI = /[\p{Extended_Pictographic}\uFE0F\u200d]/gu;
const PREFIX = /^(?:professor|prof|dr|mr|mrs|ms|miss|sir)(?:\.\s*|\s+)/i;
const SUFFIX =
  /[\s,]+(?:pte\.?\s*,?\s*ltd|pvt\.?\s*,?\s*ltd|co\.?\s*,?\s*ltd|private\s+limited|l\.?l\.?c|l\.?l\.?p|l\.?p|ltd|limited|inc|incorporated|corp|corporation|plc|gmbh|co)\.?$/i;

/** "Dr. Mary Ann" -> "Mary", "Jane Smith" -> "Jane Smith", "🚀 Jane Doe" -> "Jane" */
export function cleanFirstName(input: string | null | undefined): string {
  let v = (input ?? '').normalize('NFC').trim();
  let changed = false;
  const stripped = v.replace(SYMBOLS, '');
  if (stripped !== v) { changed = true; v = stripped; }
  v = v.replace(/\s+/g, ' ').trim();
  for (;;) {
    const m = PREFIX.exec(v);
    if (!m) break;
    v = v.slice(m[0].length).trim();
    changed = true;
  }
  if (changed) v = v.split(' ')[0] ?? '';
  return v;
}

export function cleanLastName(input: string | null | undefined): string {
  return (input ?? '').normalize('NFC').replace(SYMBOLS, '').replace(/\s+/g, ' ').trim();
}

function stripSuffixes(v: string): string {
  let prev: string;
  do {
    prev = v;
    v = v.replace(SUFFIX, '').replace(/[\s,.;:]+$/, '');
  } while (v !== prev);
  return v.trim();
}

/**
 * "Forceget Supply Chain Logistics - Powered by AI" -> "Forceget Supply Chain Logistics"
 * "TFWW, Inc (TForce Worldwide)" -> "TForce Worldwide"  (brand in brackets wins when the outer part is an acronym)
 * "Example Ltd." -> "Example"
 */
export function cleanCompanyName(input: string | null | undefined): string {
  let v = (input ?? '').normalize('NFC').replace(EMOJI, '').replace(/\s+/g, ' ').trim();
  const paren = v.match(/\(([^)]+)\)/);
  if (paren) {
    const inner = paren[1].trim();
    const outer = stripSuffixes(v.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim());
    v = /^[A-Z0-9&.\-]{2,8}$/.test(outer) && inner.length >= 2 ? inner : outer;
  }
  v = v.split(/\s+[-–—|:•]\s+|\s*\|\s*/)[0];
  return stripSuffixes(v);
}
