import { describe, it, expect } from 'vitest';
import { runPreRequestScript, runTestScript } from '../testRunner';

const reqCtx = { url: 'https://api.example.com', method: 'GET', headers: {}, body: '' };
const okRes = { status: 200, body: '{"a":1}', headers: { 'content-type': 'application/json' } };

describe('QuickJS script sandbox', () => {
  it('does not expose browser or app globals', async () => {
    const out = await runTestScript(
      `ka.test("isolated", function () {
         ka.expect(typeof window).to.equal("undefined");
         ka.expect(typeof document).to.equal("undefined");
         ka.expect(typeof fetch).to.equal("undefined");
         ka.expect(typeof XMLHttpRequest).to.equal("undefined");
         ka.expect(typeof WebSocket).to.equal("undefined");
         ka.expect(typeof localStorage).to.equal("undefined");
         ka.expect(typeof require).to.equal("undefined");
         ka.expect(typeof globalThis.__host).to.equal("undefined");
         ka.expect(typeof globalThis.wails).to.equal("undefined");
       });`,
      okRes,
      null
    );
    expect(out.results).toEqual([{ name: 'isolated', passed: true }]);
  });

  it('stops infinite loops at the timeout', async () => {
    const started = Date.now();
    const out = await runPreRequestScript('while (true) {}', reqCtx, null, { timeoutMs: 200 });
    expect(out.error).toContain('timed out');
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('cannot catch the timeout interrupt', async () => {
    const out = await runPreRequestScript(
      'for (;;) { try { while (true) {} } catch (e) { ka.environment.set("caught", "yes"); } }',
      reqCtx,
      null,
      { timeoutMs: 200 }
    );
    expect(out.error).toContain('timed out');
    expect(out.updatedVariables).toBeUndefined();
  });

  it('enforces the memory limit', async () => {
    const out = await runPreRequestScript(
      'var a = []; while (true) { a.push([a.length, a.length + 1, a.length + 2, a.length + 3]); }',
      reqCtx,
      null,
      { timeoutMs: 10000 }
    );
    expect(out.error).toMatch(/memory limit/i);
    // The sandbox still works after an out-of-memory abort.
    const next = await runPreRequestScript('ka.environment.set("ok", "1");', reqCtx, null);
    expect(next.error).toBeUndefined();
    expect(next.updatedVariables?.[0].value).toBe('1');
  });

  it('keeps working after a timeout', async () => {
    await runPreRequestScript('while (true) {}', reqCtx, null, { timeoutMs: 100 });
    const next = await runPreRequestScript('ka.environment.set("ok", "1");', reqCtx, null);
    expect(next.error).toBeUndefined();
  });

  it('keeps environment changes made before an error', async () => {
    const out = await runPreRequestScript('ka.environment.set("x", "1"); throw new Error("boom");', reqCtx, null);
    expect(out.error).toContain('boom');
    expect(out.updatedVariables?.find((v) => v.key === 'x')?.value).toBe('1');
  });

  it('reports syntax errors', async () => {
    const out = await runTestScript('ka.test("x", function ( {', okRes, null);
    expect(out.results[0].passed).toBe(false);
    expect(out.results[0].error).toMatch(/SyntaxError/);
  });

  it('applies request mutations and direct property assignment', async () => {
    const out = await runPreRequestScript(
      'ka.request.setHeader("X-A", "1"); ka.request.url = ka.request.url + "/v2"; ka.request.setBody({ b: 2 });',
      reqCtx,
      null
    );
    expect(out.mutatedHeaders).toEqual({ 'X-A': '1' });
    expect(out.mutatedUrl).toBe('https://api.example.com/v2');
    expect(out.mutatedBody).toBe('{"b":2}');
  });

  it('supports crypto helpers, CryptoJS, btoa/atob and console', async () => {
    const out = await runPreRequestScript(
      `ka.environment.set("sha", ka.crypto.sha256("abc"));
       ka.environment.set("md5", CryptoJS.MD5("abc").toString());
       ka.environment.set("b64", btoa("hi"));
       ka.environment.set("plain", atob("aGk="));
       ka.environment.set("uuid", ka.crypto.uuid());
       console.log("hello", { a: 1 });`,
      reqCtx,
      null
    );
    const get = (k: string) => out.updatedVariables?.find((v) => v.key === k)?.value;
    expect(get('sha')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(get('md5')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(get('b64')).toBe('aGk=');
    expect(get('plain')).toBe('hi');
    expect(get('uuid')).toMatch(/^[0-9a-f-]{36}$/);
    expect(out.logs).toContain('hello {"a":1}');
  });

  it('supports property-style boolean assertions', async () => {
    const out = await runTestScript(
      `ka.test("pass", function () { ka.expect(true).to.be.true; ka.expect(null).to.be.null; ka.expect("").to.be.empty; ka.expect(1).to.not.be.null; });
       ka.test("fail", function () { ka.expect(false).to.be.true; });`,
      okRes,
      null
    );
    expect(out.results.map((r) => r.passed)).toEqual([true, false]);
  });

  it('awaits async tests', async () => {
    const out = await runTestScript(
      `ka.test("async ok", async function () { await Promise.resolve(); ka.expect(ka.response.json().a).to.equal(1); });
       ka.test("async fail", async function () { await Promise.resolve(); ka.expect(1).to.equal(2); });`,
      okRes,
      null
    );
    expect(out.results).toEqual([
      { name: 'async ok', passed: true },
      { name: 'async fail', passed: false, error: 'expected 1 to equal 2' },
    ]);
  });
});

describe('sandbox timers', () => {
  it('runs setTimeout callbacks in order and waits for them', async () => {
    const out = await runPreRequestScript(
      `var order = [];
       setTimeout(function (x) { order.push(x); ka.environment.set("order", order.join(",")); }, 30, "b");
       setTimeout(function () { order.push("a"); }, 5);
       clearTimeout(setTimeout(function () { order.push("cancelled"); }, 10));`,
      reqCtx,
      null
    );
    expect(out.error).toBeUndefined();
    expect(out.updatedVariables?.find((v) => v.key === 'order')?.value).toBe('a,b');
  });

  it('supports setInterval and clearInterval', async () => {
    const out = await runPreRequestScript(
      `var n = 0;
       var id = setInterval(function () { n++; if (n === 3) { clearInterval(id); ka.environment.set("n", n); } }, 5);`,
      reqCtx,
      null
    );
    expect(out.error).toBeUndefined();
    expect(out.updatedVariables?.find((v) => v.key === 'n')?.value).toBe('3');
  });

  it('supports awaiting a timer promise and Postman-style delays in tests', async () => {
    const out = await runTestScript(
      `await new Promise(function (r) { setTimeout(r, 10); });
       ka.test("after delay", function () { ka.expect(ka.response.code).to.equal(200); });`,
      okRes,
      null
    );
    expect(out.results).toEqual([{ name: 'after delay', passed: true }]);
  });

  it('reports errors thrown inside timer callbacks', async () => {
    const out = await runPreRequestScript('setTimeout(function () { throw new Error("late boom"); }, 5);', reqCtx, null);
    expect(out.error).toContain('late boom');
    expect(out.logs.some((l) => l.includes('Uncaught error in timer: late boom'))).toBe(true);
  });

  it('stops a never-cleared setInterval at the script timeout', async () => {
    const started = Date.now();
    const out = await runPreRequestScript('setInterval(function () {}, 10);', reqCtx, null, { timeoutMs: 150 });
    expect(out.error).toContain('timed out');
    expect(Date.now() - started).toBeLessThan(3000);
    const next = await runPreRequestScript('ka.environment.set("ok", "1");', reqCtx, null);
    expect(next.error).toBeUndefined();
  });

  it('limits the number of active timers', async () => {
    const out = await runPreRequestScript('for (var i = 0; i < 1001; i++) setTimeout(function () {}, 1);', reqCtx, null);
    expect(out.error).toContain('Too many active timers');
  });
});
