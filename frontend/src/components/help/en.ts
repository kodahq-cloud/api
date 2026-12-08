import { HelpLocaleFactory } from './types';

export const en: HelpLocaleFactory = (mod) => ({
  ui: {
    title: 'Koda API Documentation & Help',
    subtitle: 'Guides, shortcuts, and tips for API testing in Koda API',
    searchPlaceholder: 'Search help topics...',
    escToClose: 'ESC to close',
    fullscreen: 'Fullscreen',
    exitFullscreen: 'Exit Fullscreen',
    close: 'Close Help (Esc)',
    clearSearch: 'Clear help search',
    results: (n) => `Showing ${n} result${n === 1 ? '' : 's'} for`,
    noResults: 'No matching help topics',
    noResultsHint: 'Try another keyword like REST, GraphQL, environment, cURL, or shortcut.',
  },
  tabs: {
    quickstart: 'Quick Start',
    protocols: 'Protocols & Requests',
    environments: 'Environments & Variables',
    scripting: 'Pre-test & Tests',
    mock: 'Mock Server',
    importexport: 'Import & Export',
    shortcuts: 'Keyboard Shortcuts',
    faq: 'FAQ & Tips',
  },
  topics: {
    'qs-overview': {
      title: 'Getting Started with Koda API',
      summary:
        'Koda API is a Unified API Development, Mocking & Testing Suite for organizing, testing, and automating REST, GraphQL, gRPC, and WebSocket APIs.',
      bullets: [
        'Create or select a Project from Projects Overview to open the API Request Workspace.',
        'Use the icons in the top bar to open Project Activity, Import & Export, and Cookies. Request History, Save, and Code Snippet sit next to the request name.',
        `Press ${mod}+P anytime to open the Command Palette and jump quickly to any request or project.`,
      ],
    },
    'qs-guest': {
      title: 'Guest Mode vs Signed-In Account',
      summary:
        'You can use Koda API immediately in Guest Mode without an account. All collections, requests, environments, and history are stored locally in SQLite.',
      bullets: [
        'Guest Mode works fully offline with support for REST, GraphQL, gRPC, WebSocket, Environments, Cookies, and Import/Export.',
        'Sign in with an account to enable Cloud Sync, Team Workspaces, Project Chat, and Member Invitations.',
      ],
    },
    'qs-organize': {
      title: 'Organizing Folders & Requests',
      summary: 'Keep your API collections clean using nested folders, drag-and-drop ordering, and multi-select actions.',
      bullets: [
        'Click the + button in the sidebar or right-click any folder to create REST, GraphQL, gRPC, or WebSocket requests.',
        'Drag and drop requests or folders to reorder them or move items into another folder.',
        `Hold ${mod} (or Shift) to multi-select items, then right-click to batch move or batch delete.`,
        `Unsaved edits show a yellow indicator dot on the tab. Press ${mod}+S to save.`,
      ],
    },
    'proto-rest': {
      title: 'REST / HTTP Requests',
      summary:
        'Send GET, POST, PUT, PATCH, DELETE, HEAD, and OPTIONS requests with full control over query params, headers, auth, and body.',
      bullets: [
        'Params: Add URL query parameters interactively; they stay synced with the URL bar.',
        'Authorization: Supports Bearer Token, Basic Auth, API Key, and OAuth/custom headers.',
        'Body: Supports JSON (with syntax highlighting & formatting), Form Data, URL-Encoded, XML, and Raw text.',
        'Pre-test & Tests: Write JavaScript that runs before the request and assertions that run after the response.',
      ],
    },
    'proto-graphql': {
      title: 'GraphQL Requests',
      summary: 'Write GraphQL queries and mutations alongside structured JSON variables.',
      bullets: [
        'Create a GraphQL request from the + menu or new tab protocol selector.',
        'Enter your GraphQL endpoint URL, write the query in the Query editor, and pass variables in the Variables JSON pane.',
      ],
    },
    'proto-grpc': {
      title: 'gRPC Requests',
      summary: 'Invoke unary gRPC services with JSON payloads and metadata headers.',
      bullets: [
        'Configure your gRPC server host/port (e.g. localhost:50051) and select or load your .proto service & method.',
        'Send JSON request messages and inspect structured gRPC responses and status codes.',
      ],
    },
    'proto-ws': {
      title: 'WebSocket Connections',
      summary: 'Connect to ws:// or wss:// endpoints and exchange real-time messages.',
      bullets: [
        'Click Connect to open a live WebSocket session.',
        'Send text or JSON messages and monitor incoming/outgoing message logs in real time.',
      ],
    },
    'env-vars': {
      title: 'Using Environments & {{variables}}',
      summary:
        'Define reusable variables (like base_url, token, api_key) per environment such as local, staging, or production.',
      bullets: [
        'Select the active environment from the dropdown at the top of the Request Sidebar.',
        'Click the tune icon next to the dropdown to create, edit, or delete environments and key-value variables.',
        'Reference any variable using double curly braces: {{base_url}}/users.',
        'Hover over any {{variable}} in the URL bar to preview its resolved value from the active environment.',
      ],
    },
    'env-cookies': {
      title: 'Cookie Jar Management',
      summary: 'Inspect, add, edit, or clear cookies stored across domains for your API requests.',
      bullets: [
        'Click the Cookie icon in the top bar to open Cookies Management.',
        'Cookies received from Set-Cookie response headers are automatically stored and sent on matching subsequent requests.',
      ],
    },
    'script-pretest': {
      title: 'Pre-test Scripts (before the request)',
      summary:
        'Pre-test runs JavaScript right BEFORE the request is sent. Use it to prepare headers, URL, body, and variables.',
      bullets: [
        'ka.request.url, ka.request.method, ka.request.body (read current values)',
        'ka.request.setHeader(key, value) and ka.request.headers.add / upsert / remove / get',
        'ka.request.setUrl(url) and ka.request.setBody(stringOrObject)',
        'ka.environment.get / set / has / unset / clear / toObject (ka.variables works the same way)',
        'ka.sendRequest(...) to call another endpoint first, for example to fetch a token (see "Calling other endpoints").',
        'console.log / warn / error output appears in the script logs.',
        'setTimeout / setInterval / clearTimeout / clearInterval work. The script waits for pending timers; an interval that is never cleared stops at the 30 second limit.',
      ],
    },
    'script-tests': {
      title: 'Test Scripts (after the response)',
      summary:
        'Tests run JavaScript AFTER the response arrives. Use them to check the response and store values for later requests.',
      bullets: [
        'ka.test("name", function () { ... }) registers one check. Results appear in the response Tests panel.',
        'ka.response.code / status / statusText / responseTime / responseSize / headers',
        'ka.response.json() and ka.response.text()',
        'ka.response.to.have.status(200) / header(name, value?) / body(text?) / jsonBody(key?)',
        'ka.environment.set("token", value) saves a value to the active environment for the next requests.',
        'ka.sendRequest(...) is also available here.',
      ],
    },
    'script-expect': {
      title: 'Assertions with ka.expect',
      summary: 'ka.expect(value) checks a value inside ka.test. Add .not to invert any check.',
      bullets: [
        'Equality: .to.equal(x), .to.eql(x) (deep equal)',
        'Numbers: .to.be.above(n) / below(n) / at.least(n) / at.most(n)',
        'Types: .to.be.a("string") / an("array"), .to.be.true / false / null / undefined / empty',
        'Content: .to.include(x), .to.match(/regex/), .to.have.property(name, value?), .to.have.nested.property("a.b", value?), .to.have.keys(...), .to.have.lengthOf(n)',
        'Extra: .to.be.ok, .to.be.oneOf([...]), .to.matchSchema(jsonSchema)',
        'Response shortcuts: ka.expect(ka.response).to.have.status(200) / header(name, value?)',
      ],
    },
    'script-sendrequest': {
      title: 'Calling other endpoints (ka.sendRequest)',
      summary:
        'ka.sendRequest sends another HTTP request from a Pre-test or Test script, through the same native HTTP client as normal requests.',
      bullets: [
        'Pass a URL string for a GET, or an object: { url, method, header, body }.',
        'header can be an object { "Key": "value" } or a list [{ key, value }].',
        'body can be a string, { mode: "raw", raw: "..." }, or { mode: "urlencoded", urlencoded: [{ key, value }] }.',
        '{{variables}} in the URL, headers, and body are resolved from the active environment.',
        'Use await to get the response, or pass a callback function (err, res) like Postman.',
        'The response has code, status, statusText, headers, responseTime, responseSize, json(), and text().',
        'Limits: 20 sendRequest calls per script, and 30 seconds per script including its requests.',
        'Scripts run in an isolated sandbox (QuickJS). They cannot access the app, files, localStorage, fetch, or the DOM. Limits: 30 seconds and 32 MB of memory per script.',
      ],
    },
    'script-utils': {
      title: 'Crypto helpers & Postman compatibility',
      summary: 'Built-in helpers for signatures and IDs, plus how Postman scripts are handled.',
      bullets: [
        'ka.crypto.uuid(), ka.crypto.sha256(text), ka.crypto.hmacSha256(message, key), ka.crypto.md5(text)',
        'ka.crypto.base64Encode(text) / base64Decode(text)',
        'CryptoJS.SHA256 / HmacSHA256 / MD5 (call .toString()), CryptoJS.enc.Base64.stringify / parse',
        'Scripts use the ka. prefix only. Postman scripts (pm.) are converted to ka. on import, and back to pm. when exporting to Postman.',
        'ka.globals & ka.collectionVariables (get/set/has/unset/clear/toObject), ka.response.cookies (get/has/toObject), and ka.execution.setNextRequest(name) are supported.',
        'Not available: require() / external libraries.',
      ],
    },
    'mock-setup': {
      title: 'Setting up mock responses per request',
      summary: 'Each request can have several mock responses, for example 200, 400, and 500. The mock server only serves requests that have at least one.',
      bullets: [
        'Right-click a REST or GraphQL request in the sidebar and choose "Setup Mock Response".',
        'Add responses from presets (200, 201, 400, 401, 404, 500, ...) and set the status code, headers, body, and an optional delay.',
        'The list order is the priority. Use the arrows to move a response up or down; the first enabled response is served.',
        'Disable a response to keep it without serving it. Mocks are saved with the request and synced like other request data.',
      ],
    },
    'mock-server': {
      title: 'Running the local mock server',
      summary: 'Open the Mock Server from the dns icon in the top bar, choose a port, and press Start Server.',
      bullets: [
        'The list shows every request with mock responses. Click a row to edit its mocks directly.',
        'Paths are matched without {{variables}} such as {{base_url}}, query strings, and hosts. :id segments match any value.',
        'Send X-Koda-Mock-Status: 400 or X-Koda-Mock-Name: <name> to get a specific response instead of the highest priority one.',
        'Changes apply immediately while the server is running. Requests without mocks return 404.',
      ],
    },
    'ie-import': {
      title: 'Importing Postman Collections & cURL',
      summary: 'Migrate existing collections or quick commands into Koda API in seconds.',
      bullets: [
        'Click the Import & Export icon in the top bar.',
        'Import Postman Collection (v2.1 JSON) to bring in folders, requests, headers, bodies, and scripts.',
        'Paste any cURL command into Import cURL to automatically convert it into a Koda API request.',
      ],
    },
    'ie-export': {
      title: 'Exporting & Code Generation',
      summary: 'Share collections or generate ready-to-run client code snippets from any request.',
      bullets: [
        'Use Export Collection in the Import & Export panel to export your project collection.',
        'Inside any request, click the code icon next to the request name to copy snippets in cURL, Go, JavaScript (Fetch/Axios), Python, and more.',
      ],
    },
    'faq-shortcuts': {
      title: 'Essential Keyboard Shortcuts',
      summary: 'Speed up your daily API testing workflow with built-in shortcuts.',
    },
    'faq-local-api': {
      title: 'Testing Localhost & Private APIs',
      summary:
        'Koda API executes requests directly from the native desktop runtime, so there are no browser CORS restrictions.',
      bullets: [
        'You can call http://localhost:8080, internal LAN IPs, or self-hosted services without CORS errors.',
        'If a request fails to connect, verify the target server is running and check your active Environment {{base_url}}.',
      ],
    },
    'faq-layout': {
      title: 'Customizing Workspace Layout & Theme',
      summary: 'Adjust panes, sidebar width, and color theme to fit your screen.',
      bullets: [
        'Click the Splitscreen icon on the left rail to switch between Side-by-Side and Top/Bottom request/response panes.',
        'Drag the splitter divider between Request and Response panes (double-click to reset).',
        'Click the Collapse Sidebar icon on the left rail to maximize editor space.',
        `Press ${mod}+Shift+L anytime to toggle Dark / Light theme.`,
      ],
    },
  },
  shortcuts: {
    send: 'Send / Execute active request',
    save: 'Save active request changes',
    palette: 'Open Command Palette (Search projects & requests)',
    duplicate: 'Duplicate selected request or folder',
    rename: 'Rename selected request or folder',
    delete: 'Delete selected request(s) or folder(s)',
    theme: 'Toggle Dark / Light theme',
    escape: 'Close active modal, dropdown, or inline rename',
  },
});
