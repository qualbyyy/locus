const NBSP = '\u00A0';

const SHORT_WORDS_RE =
  /(?<=^|[\s(«„"—–-])(в|во|к|ко|с|со|у|о|об|а|и|но|на|по|из|от|до|за|не|ни|да|ли|же|бы|то)[ ]+(?=\S)/giu;

const ELLIPSIS_RE = /\.{3}/g;
const PLUS_MINUS_RE = /\+-/g;
const MULTIPLY_BETWEEN_NUMS_RE = /(\d)\s*[xх]\s*(\d)/giu;
const SPACED_DASH_RE = /(\S)\s+(?:--|-|–)\s+(?=\S)/g;

/**
 * Replaces straight ASCII double quotes with Russian typographic quotes («…»).
 * Supports simple one-level nesting using inner „…“ quotes.
 */
function formatRussianQuotes(input: string): string {
  let depth = 0;
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch !== '"') {
      out += ch;
      continue;
    }
    const prev = i > 0 ? input[i - 1] : '';
    const next = i + 1 < input.length ? input[i + 1] : '';
    const prevIsSpaceOrOpen = prev === '' || /[\s(«„—–-]/.test(prev);
    const nextIsSpaceOrClose = next === '' || /[\s).,!?;:»“”—–-]/.test(next);

    const isOpening =
      depth === 0 || (prevIsSpaceOrOpen && !nextIsSpaceOrClose);

    if (isOpening) {
      out += depth === 0 ? '«' : '„';
      depth += 1;
    } else {
      depth = Math.max(0, depth - 1);
      out += depth === 0 ? '»' : '“';
    }
  }
  return out;
}

/**
 * Applies lightweight Russian typographic polish:
 * - straight quotes -> «…» (nested „…“)
 * - spaced hyphen / double hyphen -> non-breaking space + em-dash ( — )
 * - ellipsis `...` -> `…`, `+-` -> `±`, `100x200` -> `100×200`
 * - non-breaking space after short Russian prepositions/conjunctions
 */
export function applyRussianTypograf(input: string): string {
  if (!input) return input;
  let text = input;
  text = text.replace(ELLIPSIS_RE, '…');
  text = text.replace(PLUS_MINUS_RE, '±');
  text = text.replace(MULTIPLY_BETWEEN_NUMS_RE, '$1×$2');
  text = formatRussianQuotes(text);
  text = text.replace(SPACED_DASH_RE, `$1${NBSP}— `);
  text = text.replace(SHORT_WORDS_RE, `$1${NBSP}`);
  return text;
}
