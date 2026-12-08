import { Language } from '../../utils/i18n';
import { HelpLocale, HelpLocaleFactory, HelpShortcutId, HelpTab, HelpTopicId } from './types';
import { en } from './en';
import { id } from './id';
import { zh } from './zh';
import { ja } from './ja';

export * from './types';

const LOCALES: Record<Language, HelpLocaleFactory> = { en, id, zh, ja };

export function getHelpLocale(lang: Language, mod: string): HelpLocale {
  return (LOCALES[lang] || en)(mod);
}

export const HELP_TABS: Array<{ id: HelpTab; icon: string }> = [
  { id: 'quickstart', icon: 'rocket_launch' },
  { id: 'protocols', icon: 'http' },
  { id: 'environments', icon: 'tune' },
  { id: 'scripting', icon: 'code' },
  { id: 'mock', icon: 'dns' },
  { id: 'importexport', icon: 'import_export' },
  { id: 'shortcuts', icon: 'keyboard' },
  { id: 'faq', icon: 'help' },
];

/** Language-independent topic structure: tab, code sample, and English search keywords. */
export const HELP_TOPICS: Array<{ id: HelpTopicId; tab: HelpTab; code?: string; keywords: string[] }> = [
  { id: 'qs-overview', tab: 'quickstart', keywords: ['start', 'overview', 'project', 'workspace', 'intro', 'koda', 'koda-api'] },
  { id: 'qs-guest', tab: 'quickstart', keywords: ['guest', 'offline', 'account', 'sync', 'sqlite', 'local'] },
  { id: 'qs-organize', tab: 'quickstart', keywords: ['folder', 'drag', 'drop', 'multi-select', 'organize', 'save', 'tab'] },
  { id: 'proto-rest', tab: 'protocols', keywords: ['rest', 'http', 'get', 'post', 'put', 'delete', 'json', 'headers', 'auth', 'bearer'] },
  { id: 'proto-graphql', tab: 'protocols', keywords: ['graphql', 'query', 'mutation', 'variables'] },
  { id: 'proto-grpc', tab: 'protocols', keywords: ['grpc', 'proto', 'protobuf', 'rpc'] },
  { id: 'proto-ws', tab: 'protocols', keywords: ['websocket', 'ws', 'wss', 'realtime', 'stream'] },
  {
    id: 'env-vars',
    tab: 'environments',
    code: '{{base_url}}/api/v1/users\nAuthorization: Bearer {{access_token}}',
    keywords: ['environment', 'variable', 'env', 'local', 'staging', 'production', 'hover'],
  },
  { id: 'env-cookies', tab: 'environments', keywords: ['cookie', 'jar', 'session', 'set-cookie'] },
  {
    id: 'script-pretest',
    tab: 'scripting',
    code: 'var ts = Date.now().toString();\nka.environment.set("timestamp", ts);\nka.request.setHeader("X-Request-Id", ka.crypto.uuid());',
    keywords: ['pre-test', 'pre-request', 'script', 'before', 'header', 'url', 'body', 'ka'],
  },
  {
    id: 'script-tests',
    tab: 'scripting',
    code: 'ka.test("Status is 200", function () {\n  ka.response.to.have.status(200);\n});\nvar data = ka.response.json();\nka.environment.set("token", data.token);',
    keywords: ['test', 'tests', 'assert', 'after', 'response', 'script', 'ka'],
  },
  {
    id: 'script-expect',
    tab: 'scripting',
    code: 'ka.test("User is valid", function () {\n  var user = ka.response.json().user;\n  ka.expect(user).to.have.property("id");\n  ka.expect(user.roles).to.include("admin");\n  ka.expect(user.name).to.not.be.empty;\n});',
    keywords: ['expect', 'assert', 'equal', 'include', 'property', 'chai', 'ka'],
  },
  {
    id: 'script-sendrequest',
    tab: 'scripting',
    code: 'const res = await ka.sendRequest({\n  url: "{{base_url}}/auth/token",\n  method: "POST",\n  header: { "Content-Type": "application/json" },\n  body: { mode: "raw", raw: JSON.stringify({ user: "demo" }) },\n});\nka.environment.set("token", res.json().access_token);\n\n// Callback style\nka.sendRequest("{{base_url}}/health", function (err, res) {\n  console.log(err ? err.message : res.code);\n});',
    keywords: ['sendrequest', 'send', 'request', 'chain', 'token', 'auth', 'await', 'async', 'ka'],
  },
  {
    id: 'script-utils',
    tab: 'scripting',
    code: 'var ts = Date.now().toString();\nvar sig = ka.crypto.hmacSha256(ts, ka.environment.get("api_secret"));\nka.request.setHeader("X-Signature", sig);',
    keywords: ['crypto', 'hmac', 'sha256', 'md5', 'base64', 'uuid', 'postman', 'pm', 'import', 'ka'],
  },
  {
    id: 'mock-setup',
    tab: 'mock',
    keywords: ['mock', 'response', 'status', '200', '400', '404', '500', 'priority', 'delay', 'header', 'right-click'],
  },
  {
    id: 'mock-server',
    tab: 'mock',
    code: '# Highest priority enabled response\ncurl http://127.0.0.1:9999/login -X POST\n\n# Pick a specific response\ncurl http://127.0.0.1:9999/login -X POST -H "X-Koda-Mock-Status: 401"\ncurl http://127.0.0.1:9999/login -X POST -H "X-Koda-Mock-Name: Unauthorized"',
    keywords: ['mock', 'server', 'port', 'localhost', 'offline', 'x-koda-mock-status', 'x-koda-mock-name', 'path', 'variable'],
  },
  {
    id: 'ie-import',
    tab: 'importexport',
    code: "curl -X POST https://api.example.com/login \\\n  -H 'Content-Type: application/json' \\\n  -d '{\"email\":\"user@example.com\"}'",
    keywords: ['import', 'postman', 'curl', 'collection', 'migrate'],
  },
  { id: 'ie-export', tab: 'importexport', keywords: ['export', 'codegen', 'snippet', 'curl', 'go', 'python', 'javascript'] },
  { id: 'faq-shortcuts', tab: 'shortcuts', keywords: ['shortcut', 'hotkey', 'keyboard', 'ctrl', 'cmd'] },
  { id: 'faq-local-api', tab: 'faq', keywords: ['cors', 'localhost', 'private', 'connection', 'error', 'troubleshoot'] },
  { id: 'faq-layout', tab: 'faq', keywords: ['layout', 'split', 'sidebar', 'resize', 'theme', 'dark', 'light'] },
];

export function getHelpShortcuts(isMac: boolean): Array<{ id: HelpShortcutId; keys: string }> {
  const mod = isMac ? '⌘' : 'Ctrl';
  return [
    { id: 'send', keys: `${mod} + Enter` },
    { id: 'save', keys: `${mod} + S` },
    { id: 'palette', keys: `${mod} + P` },
    { id: 'duplicate', keys: `${mod} + D` },
    { id: 'rename', keys: `${mod} + E` },
    { id: 'delete', keys: isMac ? '⌘ + Backspace' : 'Delete' },
    { id: 'theme', keys: `${mod} + Shift + L` },
    { id: 'escape', keys: 'ESC' },
  ];
}
