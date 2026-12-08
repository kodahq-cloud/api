import { describe, it, expect } from 'vitest';
import { runTestScript } from './testRunner';
import { Environment } from '../types/request';

describe('runTestScript', () => {
  const mockEnv: Environment = {
    id: 'env-1',
    name: 'Production',
    color: '#10b981',
    variables: [
      { id: 'v-1', key: 'base_url', value: 'https://api.example.com', enabled: true },
      { id: 'v-2', key: 'token', value: 'old_secret_token', enabled: true },
    ],
  };

  it('runs status code and json body assertions', async () => {
    const script = `
      ka.test("Status code is 200", function () {
        ka.response.to.have.status(200);
      });
      ka.test("Checks JSON property", function () {
        var data = ka.response.json();
        ka.expect(data.user.name).to.equal("Alice");
        ka.expect(data.user.roles).to.include("admin");
      });
    `;

    const res = {
      status: 200,
      body: JSON.stringify({ user: { name: 'Alice', roles: ['admin', 'editor'] } }),
      headers: { 'content-type': 'application/json' },
    };

    const output = await runTestScript(script, res, mockEnv);
    expect(output.totalCount).toBe(2);
    expect(output.passedCount).toBe(2);
    expect(output.results[0].passed).toBe(true);
    expect(output.results[1].passed).toBe(true);
  });

  it('allows accessing and mutating environment variables with ka.environment.get and ka.environment.set', async () => {
    const script = `
      ka.test("Read and write env vars", function () {
        var prevToken = ka.environment.get("token");
        ka.expect(prevToken).to.equal("old_secret_token");

        var data = ka.response.json();
        ka.environment.set("token", data.new_token);
        ka.environment.set("user_id", data.id);
      });
    `;

    const res = {
      status: 200,
      body: JSON.stringify({ new_token: 'new_jwt_123', id: 42 }),
      headers: {},
    };

    const output = await runTestScript(script, res, mockEnv);
    expect(output.passedCount).toBe(1);
    expect(output.updatedVariables).toBeDefined();

    const tokenVar = output.updatedVariables?.find((v) => v.key === 'token');
    const userIdVar = output.updatedVariables?.find((v) => v.key === 'user_id');
    expect(tokenVar?.value).toBe('new_jwt_123');
    expect(userIdVar?.value).toBe('42');
  });

  it('runs ka scripts that set environment variables', async () => {
    const out = await runTestScript(
      `ka.test("ok", function () { ka.response.to.have.status(200); ka.environment.set("k", "v"); });`,
      { status: 200, body: '{}', headers: {} },
      mockEnv
    );
    expect(out.passedCount).toBe(1);
    expect(out.updatedVariables?.find((v) => v.key === 'k')?.value).toBe('v');
  });
  it('supports ka syntax for assertions, response helpers, and environment variables', async () => {
    const script = `
      ka.test("Status code is 200 via ph", function () {
        ka.response.to.have.status(200);
      });
      ka.test("Read and write env vars via ph", function () {
        var prevBase = ka.environment.get("base_url");
        ka.expect(prevBase).to.equal("https://api.example.com");

        var data = ka.response.json();
        ka.expect(data.user.name).to.equal("Alice");
        ka.environment.set("auth_token", "ph_jwt_999");
      });
    `;

    const res = {
      status: 200,
      body: JSON.stringify({ user: { name: 'Alice', roles: ['admin'] } }),
      headers: { 'content-type': 'application/json' },
    };

    const output = await runTestScript(script, res, mockEnv);
    expect(output.totalCount).toBe(2);
    expect(output.passedCount).toBe(2);
    expect(output.results[0].passed).toBe(true);
    expect(output.results[1].passed).toBe(true);

    const authVar = output.updatedVariables?.find((v) => v.key === 'auth_token');
    expect(authVar?.value).toBe('ph_jwt_999');
  });

  it('correctly catches and reports failed assertions', async () => {
    const script = `
      ka.test("Should fail status check", function () {
        ka.response.to.have.status(200);
      });
    `;

    const res = {
      status: 404,
      body: 'Not Found',
      headers: {},
    };

    const output = await runTestScript(script, res, mockEnv);
    expect(output.totalCount).toBe(1);
    expect(output.passedCount).toBe(0);
    expect(output.results[0].passed).toBe(false);
    expect(output.results[0].error).toContain('404');
  });

  it('supports globals, collectionVariables, cookies, nested/oneOf/keys/ok/matchSchema, and setNextRequest', async () => {
    const script = `
      ka.globals.set('g_key', 'g_val');
      ka.collectionVariables.set('c_key', 'c_val');
      ka.execution.setNextRequest('Follow Up Request');

      ka.test("Variables & Cookies", function () {
        ka.expect(ka.globals.get('g_key')).to.equal('g_val');
        ka.expect(ka.collectionVariables.get('c_key')).to.equal('c_val');
        ka.expect(ka.variables.get('c_key')).to.equal('c_val');
        ka.expect(ka.response.cookies.has('sid')).to.be.true;
        ka.expect(ka.response.cookies.get('sid')).to.equal('xyz123');
      });

      ka.test("Extended expect assertions", function () {
        const data = ka.response.json();
        ka.expect(data).to.have.nested.property('user.profile.role', 'admin');
        ka.expect(data.status).to.be.oneOf(['active', 'pending']);
        ka.expect(data).to.have.keys('user', 'status');
        ka.expect(data.user).to.be.ok;
        ka.expect(data).to.matchSchema({
          type: 'object',
          required: ['user', 'status'],
          properties: {
            status: { type: 'string', enum: ['active', 'pending'] },
            user: {
              type: 'object',
              required: ['profile'],
            },
          },
        });
      });
    `;

    const res = {
      status: 200,
      body: JSON.stringify({ status: 'active', user: { profile: { role: 'admin' } } }),
      headers: { 'Set-Cookie': 'sid=xyz123; Path=/; HttpOnly' },
    };

    const output = await runTestScript(script, res, mockEnv);
    expect(output.passedCount).toBe(2);
    expect(output.totalCount).toBe(2);
    expect(output.nextRequest).toBe('Follow Up Request');
  });
});
