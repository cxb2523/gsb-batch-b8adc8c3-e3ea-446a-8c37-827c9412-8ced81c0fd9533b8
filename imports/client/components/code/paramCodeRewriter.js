// Pure, dependency-free rewriter for the option tuples embedded in user code:
//
//   ['paramName', target, min, max, step, initValue]
//
// It locates the exact tuple whose first element is the quoted parameter name
// and rewrites only its sixth element (the init value). A balanced-bracket
// scanner is used instead of greedy regular expressions so that multiple
// tuples, nested calls and strings are handled correctly and the scan is
// linear (no catastrophic backtracking during long editing sessions).

const isWs = ch => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';

export const skipWhitespace = (code, index) => {
  let i = index;
  while (i < code.length && isWs(code[i])) i += 1;
  return i;
};

// Skip a string/comment starting at code[i]. Returns the index after token.
export const skipToken = (code, i) => {
  const ch = code[i];

  if (ch === "'" || ch === '"' || ch === '`') {
    let j = i + 1;
    while (j < code.length) {
      if (code[j] === '\\') { j += 2; continue; }
      if (code[j] === ch) return j + 1;
      j += 1;
    }
    return code.length;
  }

  if (ch === '/' && code[i + 1] === '/') {
    let j = i + 2;
    while (j < code.length && code[j] !== '\n') j += 1;
    return j;
  }

  if (ch === '/' && code[i + 1] === '*') {
    let j = i + 2;
    while (j < code.length && !(code[j] === '*' && code[j + 1] === '/')) j += 1;
    return Math.min(code.length, j + 2);
  }

  return i + 1;
};

// Match the closing bracket corresponding to the opening bracket at openIndex.
export const matchBracket = (code, openIndex) => {
  const open = code[openIndex];
  const close = open === '[' ? ']' : open === '(' ? ')' : '}';
  let depth = 0;
  let i = openIndex;

  while (i < code.length) {
    const ch = code[i];
    if (ch === "'" || ch === '"' || ch === '`' || (ch === '/' && (code[i + 1] === '/' || code[i + 1] === '*'))) {
      i = skipToken(code, i);
      continue;
    }
    if (ch === '[' || ch === '(' || ch === '{') depth += 1;
    else if (ch === ']' || ch === ')' || ch === '}') {
      depth -= 1;
      if (depth === 0) return ch === close ? i : -1;
    }
    i += 1;
  }
  return -1;
};

// Locate the tuple array whose first element is exactly the quoted `name`.
// Returns { start, end } where end is just after the closing ']', or null.
export const findNamedTuple = (code, name) => {
  let i = 0;
  while (i < code.length) {
    const ch = code[i];

    if (ch === "'" || ch === '"' || ch === '`' || (ch === '/' && (code[i + 1] === '/' || code[i + 1] === '*'))) {
      i = skipToken(code, i);
      continue;
    }

    if (ch !== '[') {
      i += 1;
      continue;
    }

    const header = skipWhitespace(code, i + 1);
    const quote = code[header];
    if (quote !== "'" && quote !== '"') {
      i += 1;
      continue;
    }

    let nameEnd = header + 1;
    while (nameEnd < code.length && code[nameEnd] !== quote) {
      if (code[nameEnd] === '\\') nameEnd += 2;
      else nameEnd += 1;
    }
    const foundName = code.slice(header + 1, nameEnd);
    const afterQuote = nameEnd + 1;
    const afterWs = skipWhitespace(code, afterQuote);

    if (code[afterWs] !== ',') {
      i += 1;
      continue;
    }

    if (foundName !== name) {
      i += 1;
      continue;
    }

    const closeIndex = matchBracket(code, i);
    if (closeIndex === -1) return null;
    return { start: i, end: closeIndex + 1 };
  }
  return null;
};

// Spans [start, end) of the top-level elements of a tuple range.
export const tupleElementSpans = (code, range) => {
  const spans = [];
  let depth = 1; // inside the opening '['
  let elementStart = range.start + 1;
  let i = range.start + 1;
  const insideEnd = range.end - 1; // index of the closing ']'

  while (i < insideEnd) {
    const ch = code[i];
    if (ch === "'" || ch === '"' || ch === '`' || (ch === '/' && (code[i + 1] === '/' || code[i + 1] === '*'))) {
      i = skipToken(code, i);
      continue;
    }
    if (ch === '[' || ch === '(' || ch === '{') depth += 1;
    else if (ch === ']' || ch === ')' || ch === '}') depth -= 1;
    else if (ch === ',' && depth === 1) {
      spans.push([elementStart, i]);
      elementStart = i + 1;
    }
    i += 1;
  }
  spans.push([elementStart, insideEnd]);
  return spans;
};

export const formatNumberLiteral = value => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  // Avoid floating point noise (0.30000000000000004) while keeping small
  // steps such as 0.001 intact.
  const rounded = Math.round(numeric * 1e6) / 1e6;
  return String(rounded);
};

// Rewrite the init slot (index 5) of the named tuple. Returns the new code,
// the unchanged code when the literal already matches, or null on failure.
export const rewriteParamInit = (code, name, value) => {
  if (typeof code !== 'string' || !name) return null;
  const literal = formatNumberLiteral(value);
  if (literal === null) return null;

  const range = findNamedTuple(code, name);
  if (!range) return null;

  const spans = tupleElementSpans(code, range);
  if (spans.length < 6) return null;

  const [rawStart, rawEnd] = spans[5];
  const contentStart = skipWhitespace(code, rawStart);
  let contentEnd = rawEnd;
  while (contentEnd > contentStart && isWs(code[contentEnd - 1])) contentEnd -= 1;

  if (code.slice(contentStart, contentEnd).trim() === literal) return code;

  return code.slice(0, contentStart) + literal + code.slice(contentEnd);
};

// Rewrite every { name: value } entry in one pass over the code. Each tuple
// is located independently so a failure for one parameter never blocks the
// others. Returns the new code (or the original string when nothing changed).
export const rewriteParamInits = (code, valuesByName) => {
  let next = code;
  const names = Object.keys(valuesByName || {});
  eachName(names, name => {
    const rewritten = rewriteParamInit(next, name, valuesByName[name]);
    if (rewritten !== null) next = rewritten;
  });
  return next;
};

function eachName(names, fn) {
  for (let i = 0; i < names.length; i += 1) fn(names[i]);
}

export default rewriteParamInit;
