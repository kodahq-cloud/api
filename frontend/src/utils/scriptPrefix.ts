// Koda scripts use the `ka.` prefix. Postman (`pm.`) and older Koda prefixes
// (`pi.`, `ph.`) are rewritten to `ka.` when scripts are imported or loaded.

// Matches `pm.` / `pi.` / `ph.` used as a standalone identifier followed by a property,
// but not as part of a longer name or path (e.g. `npm.x`, `obj.pm.x`, `a/pm.b`, `ph.example.com` in a URL host is a rare edge case).
const LEGACY_PREFIX_RE = /(?<![\w$.\/-])(?:pm|pi|ph)\.(?=[A-Za-z_$])/g;
const KA_PREFIX_RE = /(?<![\w$.\/-])ka\.(?=[A-Za-z_$])/g;

/** Rewrites Postman / legacy script prefixes to `ka.`. */
export function toKaScript(script: string | undefined | null): string {
  if (!script) return '';
  return script.replace(LEGACY_PREFIX_RE, 'ka.');
}

/** Rewrites `ka.` to Postman's `pm.` for exporting to Postman collections. */
export function toPostmanScript(script: string | undefined | null): string {
  if (!script) return '';
  return script.replace(KA_PREFIX_RE, 'pm.');
}
