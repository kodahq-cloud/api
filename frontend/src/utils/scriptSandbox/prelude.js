// Runs INSIDE the QuickJS sandbox before the user script.
// The only bridge to the app is the `__host` object (log, crypto, result, state, sendRequest),
// so scripts cannot reach the DOM, Wails bindings, localStorage, or network APIs directly.
(function () {
  'use strict';
  var host = globalThis.__host;
  var input = JSON.parse(globalThis.__input);
  delete globalThis.__host;
  delete globalThis.__input;

  var pending = [];
  var envVars = input.envVars || [];
  var hasUpdatedEnv = false;
  var globalVars = Object.assign({}, input.globals || {});
  var collectionVars = Object.assign({}, input.collectionVars || {});
  var nextRequest = undefined;

  function stringify(v) {
    if (typeof v === 'string') return v;
    if (v === undefined) return 'undefined';
    try {
      var s = JSON.stringify(v);
      return s === undefined ? String(v) : s;
    } catch (e) {
      return String(v);
    }
  }
  function log(text) {
    host.log(String(text));
  }

  // ---------- console ----------
  function joinArgs(args, objectsAsJson) {
    var parts = [];
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      parts.push(objectsAsJson && typeof a === 'object' ? stringify(a) : String(a));
    }
    return parts.join(' ');
  }
  var consoleObj = {
    log: function () { log(joinArgs(arguments, true)); },
    info: function () { log(joinArgs(arguments, true)); },
    debug: function () { log(joinArgs(arguments, true)); },
    warn: function () { log('[WARN] ' + joinArgs(arguments, false)); },
    error: function () { log('[ERROR] ' + joinArgs(arguments, false)); },
  };

  // ---------- crypto ----------
  function cryptoOp(op, a, b) {
    return host.crypto(op, a === undefined ? '' : String(a), b === undefined ? '' : String(b));
  }
  var cryptoUtils = {
    sha256: function (s) { return cryptoOp('sha256', s); },
    hmacSha256: function (m, k) { return cryptoOp('hmacSha256', m, k); },
    md5: function (s) { return cryptoOp('md5', s); },
    base64Encode: function (s) { return cryptoOp('base64Encode', s); },
    base64Decode: function (s) { return cryptoOp('base64Decode', s); },
    uuid: function () { return cryptoOp('uuid'); },
  };
  function wordValue(v) {
    return { toString: function () { return v; } };
  }
  var CryptoJS = {
    SHA256: function (s) { return wordValue(cryptoUtils.sha256(s)); },
    HmacSHA256: function (m, k) { return wordValue(cryptoUtils.hmacSha256(m, k)); },
    MD5: function (s) { return wordValue(cryptoUtils.md5(s)); },
    enc: {
      Base64: {
        stringify: function (s) { return cryptoUtils.base64Encode(String(s)); },
        parse: function (s) { return cryptoUtils.base64Decode(s); },
      },
    },
  };

  // ---------- state sync ----------
  var request = null;
  function syncState() {
    var state = {
      envVars: envVars,
      hasUpdatedEnv: hasUpdatedEnv,
      globals: globalVars,
      collectionVars: collectionVars,
    };
    if (nextRequest !== undefined) state.nextRequest = nextRequest;
    if (request) {
      state.request = { url: String(request.url), body: String(request.body), headers: request.__headers };
    }
    host.state(JSON.stringify(state));
  }

  function makeMapVarManager(store, label) {
    return {
      get: function (key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : ''; },
      set: function (key, value) {
        var strVal = typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value == null ? '' : value);
        store[key] = strVal;
        log('[' + label + '.set] ' + key + ' = "' + strVal + '"');
        syncState();
      },
      has: function (key) { return Object.prototype.hasOwnProperty.call(store, key); },
      unset: function (key) {
        if (Object.prototype.hasOwnProperty.call(store, key)) {
          delete store[key];
          log('[' + label + '.unset] ' + key);
          syncState();
        }
      },
      clear: function () {
        for (var k in store) if (Object.prototype.hasOwnProperty.call(store, k)) delete store[k];
        log('[' + label + '.clear] cleared all variables');
        syncState();
      },
      toObject: function () { return Object.assign({}, store); },
    };
  }
  var globalsManager = makeMapVarManager(globalVars, 'globals');
  var collectionManager = makeMapVarManager(collectionVars, 'collectionVariables');

  // ---------- environment ----------
  function findVar(key) {
    for (var i = 0; i < envVars.length; i++) if (envVars[i].key === key) return i;
    return -1;
  }
  var envManager = {
    get: function (key) {
      for (var i = 0; i < envVars.length; i++) {
        if (envVars[i].key === key && envVars[i].enabled !== false) return envVars[i].value;
      }
      return '';
    },
    set: function (key, value) {
      var strVal = typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value == null ? '' : value);
      var idx = findVar(key);
      if (idx !== -1) {
        envVars[idx].value = strVal;
        envVars[idx].enabled = true;
      } else {
        envVars.push({
          id: 'var-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
          key: key,
          value: strVal,
          enabled: true,
        });
      }
      hasUpdatedEnv = true;
      log('[environment.set] ' + key + ' = "' + strVal + '"');
      syncState();
    },
    has: function (key) {
      for (var i = 0; i < envVars.length; i++) {
        if (envVars[i].key === key && envVars[i].enabled !== false) return true;
      }
      return false;
    },
    unset: function (key) {
      var idx = findVar(key);
      if (idx !== -1) {
        envVars.splice(idx, 1);
        hasUpdatedEnv = true;
        log('[environment.unset] ' + key);
        syncState();
      }
    },
    clear: function () {
      envVars.length = 0;
      hasUpdatedEnv = true;
      log('[environment.clear] cleared all variables');
      syncState();
    },
    toObject: function () {
      var obj = {};
      for (var i = 0; i < envVars.length; i++) {
        var v = envVars[i];
        if (v.enabled !== false && v.key) obj[v.key] = v.value;
      }
      return obj;
    },
  };

  // ---------- request (pre-test) ----------
  if (input.mode === 'pre') {
    var headers = {};
    var src = input.request.headers || {};
    for (var hk in src) headers[hk] = src[hk];
    var findHeader = function (name) {
      var lower = String(name).toLowerCase();
      for (var k in headers) if (k.toLowerCase() === lower) return k;
      return undefined;
    };
    request = {
      __headers: headers,
      url: input.request.url,
      method: input.request.method,
      body: input.request.body,
      headers: {
        get: function (k) {
          var f = findHeader(k);
          return f === undefined ? undefined : headers[f];
        },
        add: function (k, v) {
          headers[k] = String(v);
          log('[request.headers.add] ' + k + ': ' + v);
          syncState();
        },
        upsert: function (k, v) {
          var existing = findHeader(k);
          if (existing !== undefined && existing !== k) delete headers[existing];
          headers[k] = String(v);
          log('[request.headers.upsert] ' + k + ': ' + v);
          syncState();
        },
        remove: function (k) {
          var existing = findHeader(k);
          if (existing !== undefined) {
            delete headers[existing];
            log('[request.headers.remove] ' + k);
            syncState();
          }
        },
      },
      setHeader: function (k, v) {
        headers[k] = String(v);
        log('[request.setHeader] ' + k + ': ' + v);
        syncState();
      },
      setUrl: function (u) {
        request.url = String(u);
        log('[request.setUrl] ' + u);
        syncState();
      },
      setBody: function (b) {
        request.body = typeof b === 'object' && b !== null ? JSON.stringify(b) : String(b);
        log('[request.setBody] length=' + request.body.length);
        syncState();
      },
    };
    Object.defineProperty(request, '__headers', { enumerable: false });
  }

  // ---------- expect ----------
  function createExpect(actual) {
    var flags = { not: false, nested: false };
    function check(match, message) {
      var passed = flags.not ? !match : match;
      if (!passed) throw new Error(message);
      return true;
    }
    function notText() {
      return flags.not ? 'not ' : '';
    }
    function desc() {
      return stringify(actual);
    }
    // Property-style assertions (to.be.true) that also work when called (to.be.true()).
    function propAssertion(match, message) {
      check(match, message);
      return function () { return true; };
    }
    var assert = {
      get not() { flags.not = !flags.not; return assert; },
      get nested() { flags.nested = true; return assert; },
      get to() { return assert; },
      get be() { return assert; },
      get been() { return assert; },
      get have() { return assert; },
      get is() { return assert; },
      get that() { return assert; },
      get and() { return assert; },
      get at() { return assert; },
      equal: function (e) { return check(actual === e, 'expected ' + desc() + ' ' + notText() + 'to equal ' + stringify(e)); },
      eql: function (e) { return check(JSON.stringify(actual) === JSON.stringify(e), 'expected ' + desc() + ' ' + notText() + 'to deeply equal ' + stringify(e)); },
      below: function (n) { return check(Number(actual) < n, 'expected ' + desc() + ' ' + notText() + 'to be below ' + n); },
      above: function (n) { return check(Number(actual) > n, 'expected ' + desc() + ' ' + notText() + 'to be above ' + n); },
      least: function (n) { return check(Number(actual) >= n, 'expected ' + desc() + ' ' + notText() + 'to be at least ' + n); },
      most: function (n) { return check(Number(actual) <= n, 'expected ' + desc() + ' ' + notText() + 'to be at most ' + n); },
      lengthOf: function (n) {
        var len = actual != null && actual.length !== undefined
          ? actual.length
          : (typeof actual === 'object' && actual !== null ? Object.keys(actual).length : undefined);
        return check(len === n, 'expected ' + desc() + ' ' + notText() + 'to have a length of ' + n + ' but got ' + len);
      },
      match: function (re) {
        var r = typeof re === 'string' ? new RegExp(re) : re;
        return check(r.test(String(actual)), 'expected ' + desc() + ' ' + notText() + 'to match ' + re);
      },
      a: function (type) {
        var t = Array.isArray(actual) ? 'array' : actual === null ? 'null' : typeof actual;
        return check(t === String(type).toLowerCase(), 'expected ' + desc() + ' ' + notText() + 'to be a ' + type + ' (was ' + t + ')');
      },
      an: function (type) { return assert.a(type); },
      get ok() { return propAssertion(Boolean(actual), 'expected ' + desc() + ' ' + notText() + 'to be truthy'); },
      get true() { return propAssertion(actual === true, 'expected ' + desc() + ' ' + notText() + 'to be true'); },
      get false() { return propAssertion(actual === false, 'expected ' + desc() + ' ' + notText() + 'to be false'); },
      get null() { return propAssertion(actual === null, 'expected ' + desc() + ' ' + notText() + 'to be null'); },
      get undefined() { return propAssertion(actual === undefined, 'expected ' + desc() + ' ' + notText() + 'to be undefined'); },
      oneOf: function (list) {
        var found = Array.isArray(list) && list.indexOf(actual) !== -1;
        return check(found, 'expected ' + desc() + ' ' + notText() + 'to be one of ' + stringify(list));
      },
      keys: function () {
        var expectedKeys = arguments.length === 1 && Array.isArray(arguments[0])
          ? arguments[0]
          : Array.prototype.slice.call(arguments);
        var actualKeys = actual && typeof actual === 'object' ? Object.keys(actual) : [];
        var allPresent = expectedKeys.every(function (k) { return actualKeys.indexOf(String(k)) !== -1; });
        return check(allPresent, 'expected ' + desc() + ' ' + notText() + 'to have keys ' + stringify(expectedKeys));
      },
      matchSchema: function (schema) {
        function validate(val, sch, path) {
          if (!sch || typeof sch !== 'object') return null;
          if (sch.type) {
            var actualType = Array.isArray(val) ? 'array' : val === null ? 'null' : typeof val;
            var expectedTypes = Array.isArray(sch.type) ? sch.type : [sch.type];
            var typeOk = expectedTypes.some(function (et) {
              if (et === 'integer') return typeof val === 'number' && Math.floor(val) === val;
              return actualType === et;
            });
            if (!typeOk) return path + ' expected type ' + stringify(sch.type) + ' but got ' + actualType;
          }
          if (Array.isArray(sch.enum) && sch.enum.indexOf(val) === -1) {
            return path + ' expected to be one of ' + stringify(sch.enum);
          }
          if (typeof val === 'number') {
            if (sch.minimum !== undefined && val < sch.minimum) return path + ' must be >= ' + sch.minimum;
            if (sch.maximum !== undefined && val > sch.maximum) return path + ' must be <= ' + sch.maximum;
          }
          if (typeof val === 'string') {
            if (sch.minLength !== undefined && val.length < sch.minLength) return path + ' length must be >= ' + sch.minLength;
            if (sch.maxLength !== undefined && val.length > sch.maxLength) return path + ' length must be <= ' + sch.maxLength;
          }
          if (Array.isArray(val) && sch.items) {
            for (var i = 0; i < val.length; i++) {
              var itemErr = validate(val[i], sch.items, path + '[' + i + ']');
              if (itemErr) return itemErr;
            }
          }
          if (val && typeof val === 'object' && !Array.isArray(val)) {
            if (Array.isArray(sch.required)) {
              for (var r = 0; r < sch.required.length; r++) {
                if (!(sch.required[r] in val)) return path + ' missing required property "' + sch.required[r] + '"';
              }
            }
            if (sch.properties && typeof sch.properties === 'object') {
              for (var pk in sch.properties) {
                if (pk in val) {
                  var propErr = validate(val[pk], sch.properties[pk], path + '.' + pk);
                  if (propErr) return propErr;
                }
              }
            }
          }
          return null;
        }
        var err = validate(actual, schema, 'value');
        return check(err === null, err || ('expected ' + desc() + ' ' + notText() + 'to match JSON schema'));
      },
      get empty() {
        var isEmpty =
          actual === null ||
          actual === undefined ||
          (typeof actual === 'string' && actual.length === 0) ||
          (Array.isArray(actual) && actual.length === 0) ||
          (typeof actual === 'object' && Object.keys(actual).length === 0);
        return propAssertion(isEmpty, 'expected ' + desc() + ' ' + notText() + 'to be empty');
      },
      include: function (e) {
        var m = false;
        if (typeof actual === 'string') m = actual.indexOf(String(e)) !== -1;
        else if (Array.isArray(actual)) m = actual.indexOf(e) !== -1;
        else if (typeof actual === 'object' && actual !== null) m = e in actual;
        return check(m, 'expected ' + desc() + ' ' + notText() + 'to include ' + stringify(e));
      },
      property: function (name, expected) {
        var target = actual;
        var has = false;
        var propVal;
        if (flags.nested || (typeof name === 'string' && name.indexOf('.') !== -1 && (target === null || typeof target !== 'object' || !(name in target)))) {
          var parts = String(name).split('.');
          var cur = target;
          has = true;
          for (var pi = 0; pi < parts.length; pi++) {
            if (cur === null || typeof cur !== 'object' || !(parts[pi] in cur)) {
              has = false;
              break;
            }
            cur = cur[parts[pi]];
          }
          propVal = cur;
        } else {
          has = target !== null && typeof target === 'object' && name in target;
          propVal = has ? target[name] : undefined;
        }
        if (!has) {
          if (!flags.not) throw new Error("expected target to have property '" + name + "'");
          return true;
        }
        if (expected !== undefined) {
          return check(
            propVal === expected,
            "expected property '" + name + "' with value " + stringify(propVal) + ' ' + notText() + 'to equal ' + stringify(expected)
          );
        }
        if (flags.not) throw new Error("expected target not to have property '" + name + "'");
        return true;
      },
      status: function (code) {
        var s = typeof actual === 'number' ? actual : actual && (actual.status !== undefined ? actual.status : actual.code);
        return check(s === code, 'expected status code ' + code + ' but got ' + s);
      },
      header: function (name, expected) {
        var hs = (actual && actual.headers) || actual || {};
        var lower = String(name).toLowerCase();
        var found;
        for (var k in hs) if (k.toLowerCase() === lower) found = k;
        if (found === undefined) {
          if (!flags.not) throw new Error("expected response to have header '" + name + "'");
          return true;
        }
        if (expected !== undefined) {
          return check(hs[found] === expected, "expected header '" + name + "' to equal '" + expected + "' but got '" + hs[found] + "'");
        }
        return true;
      },
    };
    return assert;
  }

  function parseCookies(headers) {
    var map = {};
    if (!headers || typeof headers !== 'object') return map;
    for (var k in headers) {
      if (k.toLowerCase() === 'set-cookie') {
        var raw = String(headers[k] || '');
        var entries = raw.split(/\r?\n|,(?=\s*[^;=,\s]+=)/);
        for (var i = 0; i < entries.length; i++) {
          var first = entries[i].split(';')[0].trim();
          var eq = first.indexOf('=');
          if (eq > 0) {
            var cname = first.slice(0, eq).trim();
            var cval = first.slice(eq + 1).trim();
            map[cname] = cval;
          }
        }
      }
    }
    return map;
  }

  // ---------- responses ----------
  function wrapResponse(res, withAssertions) {
    var body = res.body || '';
    var cookieMap = parseCookies(res.headers || {});
    var r = {
      code: res.status,
      status: res.status,
      statusText: res.statusText || '',
      responseTime: res.timeMs || 0,
      responseSize: res.sizeBytes || 0,
      headers: res.headers || {},
      cookies: {
        has: function (name) { return Object.prototype.hasOwnProperty.call(cookieMap, name); },
        get: function (name) { return Object.prototype.hasOwnProperty.call(cookieMap, name) ? cookieMap[name] : undefined; },
        toObject: function () { return Object.assign({}, cookieMap); },
      },
      text: function () { return body; },
      json: function () {
        try {
          return JSON.parse(body || '{}');
        } catch (e) {
          throw new Error('Failed to parse response body as JSON: ' + e.message);
        }
      },
    };
    if (withAssertions) {
      r.to = {
        have: {
          status: function (expected) {
            if (res.status !== expected) throw new Error('expected response code ' + expected + ' but received ' + res.status);
          },
          header: function (name, expected) {
            var lower = String(name).toLowerCase();
            var found;
            for (var k in r.headers) if (k.toLowerCase() === lower) found = k;
            if (found === undefined) throw new Error("expected response to have header '" + name + "'");
            if (expected !== undefined && r.headers[found] !== expected) {
              throw new Error("expected header '" + name + "' to equal '" + expected + "' but got '" + r.headers[found] + "'");
            }
          },
          body: function (expected) {
            if (expected !== undefined && body !== expected) throw new Error('expected response body to equal ' + expected);
          },
          jsonBody: function (key) {
            var parsed = JSON.parse(body || '{}');
            if (key && !(key in parsed)) throw new Error("expected JSON response to have key '" + key + "'");
          },
        },
      };
    }
    return r;
  }

  // ---------- sendRequest ----------
  function normalizeRequest(inp) {
    if (typeof inp === 'string') return { url: inp, method: 'GET', headers: {}, body: '' };
    if (!inp || typeof inp !== 'object' || !inp.url) {
      throw new Error('ka.sendRequest expects a URL string or an object with a url');
    }
    var hs = {};
    var raw = inp.header !== undefined ? inp.header : inp.headers;
    if (Array.isArray(raw)) {
      for (var i = 0; i < raw.length; i++) {
        var h = raw[i];
        if (h && h.key && h.disabled !== true) hs[String(h.key)] = String(h.value == null ? '' : h.value);
      }
    } else if (raw && typeof raw === 'object') {
      for (var k in raw) hs[k] = String(raw[k] == null ? '' : raw[k]);
    }
    var body = '';
    var b = inp.body;
    if (typeof b === 'string') {
      body = b;
    } else if (b && typeof b === 'object') {
      if (b.mode === 'raw' || typeof b.raw === 'string') {
        body = String(b.raw == null ? '' : b.raw);
      } else if (b.mode === 'urlencoded' && Array.isArray(b.urlencoded)) {
        var parts = [];
        for (var j = 0; j < b.urlencoded.length; j++) {
          var p = b.urlencoded[j];
          if (p && p.key && p.disabled !== true) {
            parts.push(encodeURIComponent(p.key) + '=' + encodeURIComponent(p.value == null ? '' : p.value));
          }
        }
        body = parts.join('&');
        var hasCt = false;
        for (var hk2 in hs) if (hk2.toLowerCase() === 'content-type') hasCt = true;
        if (!hasCt) hs['Content-Type'] = 'application/x-www-form-urlencoded';
      } else {
        body = JSON.stringify(b);
      }
    }
    return { url: String(inp.url), method: String(inp.method || 'GET').toUpperCase(), headers: hs, body: body };
  }
  function sendRequest(inp, callback) {
    var task = Promise.resolve().then(function () {
      var req = normalizeRequest(inp);
      return host.sendRequest(JSON.stringify(req)).then(function (json) {
        return wrapResponse(JSON.parse(json), false);
      });
    });
    var tracked;
    if (typeof callback === 'function') {
      tracked = task.then(
        function (res) { callback(null, res); },
        function (err) {
          log('[sendRequest] error: ' + (err && err.message ? err.message : String(err)));
          callback(err, null);
        }
      );
    } else {
      tracked = task;
    }
    pending.push(tracked.then(function () {}, function () {}));
    return task;
  }

  // ---------- tests ----------
  function errorText(err) {
    return err && err.message ? err.message : String(err);
  }

  // ---------- timers ----------
  // Backed by host.sleep so they run on the app's event loop. The script finishes only after
  // all timers have fired or been cleared (an uncleared setInterval runs until the timeout).
  var nextTimerId = 1;
  var activeTimers = {};
  var asyncErrors = [];
  function runTimerCallback(fn, args) {
    try {
      fn.apply(undefined, args);
    } catch (err) {
      log('[ERROR] Uncaught error in timer: ' + errorText(err));
      asyncErrors.push(err);
    }
  }
  function schedule(id, fn, ms, args, repeat) {
    var delay = Math.max(0, Number(ms) || 0);
    var p = host.sleep(id, delay).then(function () {
      if (!activeTimers[id]) return;
      if (!repeat) delete activeTimers[id];
      runTimerCallback(fn, args);
      if (repeat && activeTimers[id]) schedule(id, fn, delay, args, true);
    }, function (err) {
      delete activeTimers[id];
      asyncErrors.push(err);
    });
    pending.push(p);
  }
  function addTimer(fn, ms, args, repeat) {
    if (typeof fn !== 'function') {
      throw new TypeError((repeat ? 'setInterval' : 'setTimeout') + ' expects a function');
    }
    var id = nextTimerId++;
    activeTimers[id] = true;
    schedule(id, fn, ms, args, repeat);
    return id;
  }
  function clearTimer(id) {
    if (activeTimers[id]) {
      delete activeTimers[id];
      host.cancelSleep(id);
    }
  }
  function setTimeout(fn, ms) { return addTimer(fn, ms, Array.prototype.slice.call(arguments, 2), false); }
  function setInterval(fn, ms) { return addTimer(fn, ms, Array.prototype.slice.call(arguments, 2), true); }
  globalThis.setTimeout = setTimeout;
  globalThis.setInterval = setInterval;
  globalThis.clearTimeout = clearTimer;
  globalThis.clearInterval = clearTimer;

  function test(name, fn) {
    var out;
    try {
      out = fn();
    } catch (err) {
      host.result(String(name), false, errorText(err));
      return;
    }
    if (out && typeof out.then === 'function') {
      pending.push(
        out.then(
          function () { host.result(String(name), true, ''); },
          function (err) { host.result(String(name), false, errorText(err)); }
        )
      );
    } else {
      host.result(String(name), true, '');
    }
  }

  var variablesManager = {
    get: function (key) {
      if (envManager.has(key)) return envManager.get(key);
      if (collectionManager.has(key)) return collectionManager.get(key);
      if (globalsManager.has(key)) return globalsManager.get(key);
      return '';
    },
    set: envManager.set,
    has: function (key) { return envManager.has(key) || collectionManager.has(key) || globalsManager.has(key); },
    unset: envManager.unset,
    clear: envManager.clear,
    toObject: function () {
      return Object.assign({}, globalsManager.toObject(), collectionManager.toObject(), envManager.toObject());
    },
  };

  function setNextRequest(nameOrId) {
    nextRequest = nameOrId === null || nameOrId === undefined ? null : String(nameOrId);
    log('[execution.setNextRequest] ' + String(nextRequest));
    syncState();
  }

  var ka = {
    environment: envManager,
    globals: globalsManager,
    collectionVariables: collectionManager,
    variables: variablesManager,
    execution: { setNextRequest: setNextRequest },
    setNextRequest: setNextRequest,
    crypto: cryptoUtils,
    CryptoJS: CryptoJS,
    sendRequest: sendRequest,
    expect: createExpect,
    test: test,
  };
  if (request) ka.request = request;
  if (input.mode === 'test') ka.response = wrapResponse(input.response, true);

  function atob(s) { return cryptoUtils.base64Decode(s); }
  function btoa(s) { return cryptoUtils.base64Encode(s); }

  // Called by the host with the user script wrapped in an async function.
  globalThis.__run = function (userFn) {
    return Promise.resolve()
      .then(function () { return userFn(ka, CryptoJS, consoleObj, atob, btoa); })
      .then(function drain() {
        if (pending.length === 0) return undefined;
        return Promise.all(pending.splice(0, pending.length)).then(drain);
      })
      .then(function () {
        if (asyncErrors.length > 0) throw asyncErrors[0];
      })
      .then(
        function () { syncState(); },
        function (err) { syncState(); throw err; }
      );
  };
  syncState();
})();
