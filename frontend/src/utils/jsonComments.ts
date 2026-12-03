/**
 * Strips single-line (//) and multi-line (/* ... *\/) comments as well as
 * trailing commas from JSONC-style input while preserving string literals
 * (e.g., URLs like "https://example.com" or "//" inside quotes).
 */
export function stripJsonComments(input: string): string {
  if (!input) return input;

  let result = '';
  let inString = false;
  let inSingleLineComment = false;
  let inMultiLineComment = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inSingleLineComment) {
      if (ch === '\n' || ch === '\r') {
        inSingleLineComment = false;
        result += ch;
      }
      continue;
    }

    if (inMultiLineComment) {
      if (ch === '*' && next === '/') {
        inMultiLineComment = false;
        i++;
      }
      continue;
    }

    if (inString) {
      result += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      result += ch;
      continue;
    }

    if (ch === '/' && next === '/') {
      inSingleLineComment = true;
      i++;
      continue;
    }

    if (ch === '/' && next === '*') {
      inMultiLineComment = true;
      i++;
      continue;
    }

    result += ch;
  }

  // Also strip trailing commas before } or ] outside strings
  let cleaned = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < result.length; i++) {
    const ch = result[i];
    if (inString) {
      cleaned += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }

    if (ch === ',') {
      let j = i + 1;
      while (j < result.length && /\s/.test(result[j])) {
        j++;
      }
      if (j < result.length && (result[j] === '}' || result[j] === ']')) {
        continue;
      }
    }

    cleaned += ch;
  }

  return cleaned;
}
