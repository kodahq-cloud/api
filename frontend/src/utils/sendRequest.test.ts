import { describe, it, expect, vi } from 'vitest';
import { runPreRequestScript, runTestScript } from './testRunner';

const okResponse = { status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' }, body: '{"token":"abc"}' };
const reqCtx = { url: 'https://api.example.com', method: 'GET', headers: {}, body: '' };

describe('ka.sendRequest', () => {
  it('supports await in pre-test scripts and stores values in the environment', async () => {
    const sendRequest = vi.fn().mockResolvedValue(okResponse);
    const out = await runPreRequestScript(
      `const res = await ka.sendRequest({ url: "https://auth.example.com/token", method: "post", header: [{ key: "X-A", value: "1" }], body: { mode: "raw", raw: "{}" } });
       ka.environment.set("token", res.json().token);
       ka.request.setHeader("Authorization", "Bearer " + res.json().token);`,
      reqCtx,
      null,
      { sendRequest }
    );
    expect(out.error).toBeUndefined();
    expect(sendRequest).toHaveBeenCalledWith({
      url: 'https://auth.example.com/token',
      method: 'POST',
      headers: { 'X-A': '1' },
      body: '{}',
    });
    expect(out.updatedVariables?.find((v) => v.key === 'token')?.value).toBe('abc');
    expect(out.mutatedHeaders.Authorization).toBe('Bearer abc');
  });

  it('supports Postman-style callbacks and waits for them before finishing', async () => {
    const sendRequest = vi.fn().mockResolvedValue(okResponse);
    const out = await runTestScript(
      `ka.sendRequest("https://api.example.com/me", function (err, res) {
         ka.test("callback ran", function () {
           ka.expect(err).to.be.null;
           ka.expect(res.code).to.equal(200);
         });
       });`,
      { status: 200, body: '{}', headers: {} },
      null,
      { sendRequest }
    );
    expect(out.totalCount).toBe(1);
    expect(out.passedCount).toBe(1);
    expect(sendRequest).toHaveBeenCalledWith({ url: 'https://api.example.com/me', method: 'GET', headers: {}, body: '' });
  });

  it('passes request errors to the callback', async () => {
    const sendRequest = vi.fn().mockRejectedValue(new Error('connection refused'));
    const out = await runTestScript(
      `ka.sendRequest("https://down.example.com", function (err, res) {
         ka.test("got error", function () { ka.expect(err.message).to.equal("connection refused"); ka.expect(res).to.be.null; });
       });`,
      { status: 200, body: '{}', headers: {} },
      null,
      { sendRequest }
    );
    expect(out.passedCount).toBe(1);
  });

  it('limits the number of requests per script', async () => {
    const sendRequest = vi.fn().mockResolvedValue(okResponse);
    const out = await runPreRequestScript(
      `for (let i = 0; i < 25; i++) { await ka.sendRequest("https://api.example.com/" + i); }`,
      reqCtx,
      null,
      { sendRequest }
    );
    expect(sendRequest).toHaveBeenCalledTimes(20);
    expect(out.error).toContain('limit reached');
  });

  it('reports an error when sendRequest is not available', async () => {
    const out = await runPreRequestScript(`await ka.sendRequest("https://api.example.com");`, reqCtx, null);
    expect(out.error).toContain('not available');
  });

  it('times out scripts that never finish', async () => {
    const sendRequest = vi.fn().mockReturnValue(new Promise(() => {}));
    const out = await runPreRequestScript(`await ka.sendRequest("https://slow.example.com");`, reqCtx, null, {
      sendRequest,
      timeoutMs: 50,
    });
    expect(out.error).toContain('timed out');
  });
});
