export interface DiffLine {
  type: 'equal' | 'added' | 'removed';
  text: string;
}

export function formatForDiff(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return raw;
  }
}

export function computeLineDiff(baselineText: string, currentText: string): DiffLine[] {
  const a = formatForDiff(baselineText).split(/\r?\n/);
  const b = formatForDiff(currentText).split(/\r?\n/);

  // Guard against huge payloads (> 1500 lines) with fast line-by-line fallback
  if (a.length * b.length > 400000) {
    const out: DiffLine[] = [];
    const maxLen = Math.max(a.length, b.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < a.length && i < b.length && a[i] === b[i]) {
        out.push({ type: 'equal', text: a[i] });
      } else {
        if (i < a.length) out.push({ type: 'removed', text: a[i] });
        if (i < b.length) out.push({ type: 'added', text: b[i] });
      }
    }
    return out;
  }

  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const res: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      res.push({ type: 'equal', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      res.push({ type: 'removed', text: a[i] });
      i++;
    } else {
      res.push({ type: 'added', text: b[j] });
      j++;
    }
  }
  while (i < m) {
    res.push({ type: 'removed', text: a[i++] });
  }
  while (j < n) {
    res.push({ type: 'added', text: b[j++] });
  }
  return res;
}
