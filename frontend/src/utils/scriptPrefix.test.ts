import { describe, it, expect } from 'vitest';
import { toKaScript, toPostmanScript } from './scriptPrefix';
import { parsePostmanCollection, exportToPostmanCollection } from './postman';

describe('script prefix conversion', () => {
  it('rewrites pm., pi. and ph. to ka.', () => {
    const src = 'pm.test("a", function () {\n  pm.response.to.have.status(200);\n});\npi.environment.set("x", 1);\nph.expect(1).to.equal(1);';
    expect(toKaScript(src)).toBe(
      'ka.test("a", function () {\n  ka.response.to.have.status(200);\n});\nka.environment.set("x", 1);\nka.expect(1).to.equal(1);'
    );
  });

  it('leaves longer identifiers, nested properties and paths untouched', () => {
    const src = 'npm.run(); obj.pm.value; "/v1/pm.json"; var pmx = 1; pm2.foo';
    expect(toKaScript(src)).toBe(src);
  });

  it('converts ka. back to pm. for Postman', () => {
    expect(toPostmanScript('ka.test("t", () => ka.expect(1).to.equal(1));')).toBe(
      'pm.test("t", () => pm.expect(1).to.equal(1));'
    );
  });

  it('converts Postman scripts to ka. on import and back to pm. on export', () => {
    const parsed = parsePostmanCollection(
      {
        info: { name: 'Scripts', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
        item: [
          {
            name: 'Login',
            event: [
              { listen: 'prerequest', script: { exec: ['pm.environment.set("ts", Date.now());'] } },
              { listen: 'test', script: { exec: ['pm.test("ok", function () {', '  pm.response.to.have.status(200);', '});'] } },
            ],
            request: { method: 'POST', url: 'https://api.example.com/login' },
          },
        ],
      },
      'proj-1'
    );
    const req = parsed.requests[0];
    expect(req.preRequestScript).toBe('ka.environment.set("ts", Date.now());');
    expect(req.testScript).toBe('ka.test("ok", function () {\n  ka.response.to.have.status(200);\n});');

    const exported = exportToPostmanCollection('Scripts', [], [req]);
    const events = (exported.item[0] as any).event;
    expect(events.find((e: any) => e.listen === 'prerequest').script.exec).toEqual(['pm.environment.set("ts", Date.now());']);
    expect(events.find((e: any) => e.listen === 'test').script.exec[0]).toBe('pm.test("ok", function () {');
  });
});
