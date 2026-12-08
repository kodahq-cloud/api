import { Environment, KeyValuePair } from '../types/request';
import { runInSandbox, SandboxHttpRequest, SandboxHttpResponse } from './scriptSandbox';
import { generateUUID } from './uuid';

export interface TestResultItem {
  name: string;
  passed: boolean;
  error?: string;
}

export interface TestExecutionOutput {
  results: TestResultItem[];
  updatedVariables?: KeyValuePair[];
  nextRequest?: string | null;
  logs: string[];
  passedCount: number;
  totalCount: number;
}

export interface PreRequestExecutionOutput {
  updatedVariables?: KeyValuePair[];
  mutatedHeaders: Record<string, string>;
  mutatedUrl?: string;
  mutatedBody?: string;
  logs: string[];
  error?: string;
}

// ==========================================
// Built-in Pure JS Crypto / Hashing Utilities
// ==========================================

/** Encodes a string as UTF-8 bytes (handles surrogate pairs). */
function utf8Bytes(str: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push((code >> 6) | 0xc0, (code & 0x3f) | 0x80);
    } else if (code < 0x10000) {
      bytes.push((code >> 12) | 0xe0, ((code >> 6) & 0x3f) | 0x80, (code & 0x3f) | 0x80);
    } else {
      bytes.push(
        (code >> 18) | 0xf0,
        ((code >> 12) & 0x3f) | 0x80,
        ((code >> 6) & 0x3f) | 0x80,
        (code & 0x3f) | 0x80
      );
    }
  }
  return bytes;
}

function bytesToHex(bytes: number[]): string {
  let out = '';
  for (const b of bytes) out += (b < 16 ? '0' : '') + b.toString(16);
  return out;
}

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** SHA-256 over raw bytes; returns the 32-byte digest. */
function sha256Bytes(input: number[]): number[] {
  const rotr = (v: number, n: number) => (v >>> n) | (v << (32 - n));
  const hash = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

  const bytes = input.slice();
  const bitLength = input.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  // 64-bit big-endian length. JS shifts only use the low 5 bits, so split into high/low words.
  const high = Math.floor(bitLength / 0x100000000);
  const low = bitLength >>> 0;
  bytes.push((high >>> 24) & 0xff, (high >>> 16) & 0xff, (high >>> 8) & 0xff, high & 0xff);
  bytes.push((low >>> 24) & 0xff, (low >>> 16) & 0xff, (low >>> 8) & 0xff, low & 0xff);

  const w = new Array<number>(64);
  for (let i = 0; i < bytes.length; i += 64) {
    for (let j = 0; j < 16; j++) {
      const o = i + j * 4;
      w[j] = (bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3];
    }
    for (let j = 16; j < 64; j++) {
      const g0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const g1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + g0 + w[j - 7] + g1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = hash;
    for (let j = 0; j < 64; j++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + s1 + ch + SHA256_K[j] + w[j]) | 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    hash[0] = (hash[0] + a) | 0;
    hash[1] = (hash[1] + b) | 0;
    hash[2] = (hash[2] + c) | 0;
    hash[3] = (hash[3] + d) | 0;
    hash[4] = (hash[4] + e) | 0;
    hash[5] = (hash[5] + f) | 0;
    hash[6] = (hash[6] + g) | 0;
    hash[7] = (hash[7] + h) | 0;
  }

  const out: number[] = [];
  for (const v of hash) out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  return out;
}

/** SHA-256 of a UTF-8 string, as lowercase hex. */
export function sha256(text: string): string {
  return bytesToHex(sha256Bytes(utf8Bytes(text)));
}

/** HMAC-SHA256 (RFC 2104) with UTF-8 message and key, as lowercase hex. */
export function hmacSha256(message: string, key: string): string {
  const blockSize = 64;
  let keyBytes = utf8Bytes(key);
  if (keyBytes.length > blockSize) keyBytes = sha256Bytes(keyBytes);
  while (keyBytes.length < blockSize) keyBytes.push(0);
  const inner = sha256Bytes(keyBytes.map((b) => b ^ 0x36).concat(utf8Bytes(message)));
  return bytesToHex(sha256Bytes(keyBytes.map((b) => b ^ 0x5c).concat(inner)));
}

export function md5(string: string): string {
  function rotateLeft(lValue: number, iShiftBits: number) {
    return (lValue << iShiftBits) | (lValue >>> (32 - iShiftBits));
  }
  function addUnsigned(lX: number, lY: number) {
    const lX8 = lX & 0x80000000;
    const lY8 = lY & 0x80000000;
    const lX4 = lX & 0x40000000;
    const lY4 = lY & 0x40000000;
    const lResult = (lX & 0x3fffffff) + (lY & 0x3fffffff);
    if (lX4 & lY4) return lResult ^ 0x80000000 ^ lX8 ^ lY8;
    if (lX4 | lY4) {
      if (lResult & 0x40000000) return lResult ^ 0xc0000000 ^ lX8 ^ lY8;
      else return lResult ^ 0x40000000 ^ lX8 ^ lY8;
    } else return lResult ^ lX8 ^ lY8;
  }
  function F(x: number, y: number, z: number) { return (x & y) | (~x & z); }
  function G(x: number, y: number, z: number) { return (x & z) | (y & ~z); }
  function H(x: number, y: number, z: number) { return x ^ y ^ z; }
  function I(x: number, y: number, z: number) { return y ^ (x | ~z); }
  function FF(a: number, b: number, c: number, d: number, x: number, s: number, ac: number) {
    a = addUnsigned(a, addUnsigned(addUnsigned(F(b, c, d), x), ac));
    return addUnsigned(rotateLeft(a, s), b);
  }
  function GG(a: number, b: number, c: number, d: number, x: number, s: number, ac: number) {
    a = addUnsigned(a, addUnsigned(addUnsigned(G(b, c, d), x), ac));
    return addUnsigned(rotateLeft(a, s), b);
  }
  function HH(a: number, b: number, c: number, d: number, x: number, s: number, ac: number) {
    a = addUnsigned(a, addUnsigned(addUnsigned(H(b, c, d), x), ac));
    return addUnsigned(rotateLeft(a, s), b);
  }
  function II(a: number, b: number, c: number, d: number, x: number, s: number, ac: number) {
    a = addUnsigned(a, addUnsigned(addUnsigned(I(b, c, d), x), ac));
    return addUnsigned(rotateLeft(a, s), b);
  }
  let x: number[] = [];
  let k: number, AA: number, BB: number, CC: number, DD: number, a: number, b: number, c: number, d: number;
  const S11 = 7, S12 = 12, S13 = 17, S14 = 22;
  const S21 = 5, S22 = 9, S23 = 14, S24 = 20;
  const S31 = 4, S32 = 11, S33 = 16, S34 = 23;
  const S41 = 6, S42 = 10, S43 = 15, S44 = 21;

  const nHeader = string.length;
  const nWords = (((nHeader + 8) >> 6) + 1) * 16;
  x = new Array(nWords).fill(0);
  for (let i = 0; i < nHeader; i++) {
    x[i >> 2] |= (string.charCodeAt(i) & 0xff) << ((i % 4) * 8);
  }
  x[nHeader >> 2] |= 0x80 << ((nHeader % 4) * 8);
  x[nWords - 2] = nHeader * 8;

  a = 0x67452301; b = 0xefcdab89; c = 0x98badcfe; d = 0x10325476;
  for (k = 0; k < x.length; k += 16) {
    AA = a; BB = b; CC = c; DD = d;
    a = FF(a, b, c, d, x[k + 0], S11, 0xd76aa478);
    d = FF(d, a, b, c, x[k + 1], S12, 0xe8c7b756);
    c = FF(c, d, a, b, x[k + 2], S13, 0x242070db);
    b = FF(b, c, d, a, x[k + 3], S14, 0xc1bdceee);
    a = FF(a, b, c, d, x[k + 4], S11, 0xf57c0faf);
    d = FF(d, a, b, c, x[k + 5], S12, 0x4787c62a);
    c = FF(c, d, a, b, x[k + 6], S13, 0xa8304613);
    b = FF(b, c, d, a, x[k + 7], S14, 0xfd469501);
    a = FF(a, b, c, d, x[k + 8], S11, 0x698098d8);
    d = FF(d, a, b, c, x[k + 9], S12, 0x8b44f7af);
    c = FF(c, d, a, b, x[k + 10], S13, 0xffff5bb1);
    b = FF(b, c, d, a, x[k + 11], S14, 0x895cd7be);
    a = FF(a, b, c, d, x[k + 12], S11, 0x6b901122);
    d = FF(d, a, b, c, x[k + 13], S12, 0xfd987193);
    c = FF(c, d, a, b, x[k + 14], S13, 0xa679438e);
    b = FF(b, c, d, a, x[k + 15], S14, 0x49b40821);

    a = GG(a, b, c, d, x[k + 1], S21, 0xf61e2562);
    d = GG(d, a, b, c, x[k + 6], S22, 0xc040b340);
    c = GG(c, d, a, b, x[k + 11], S23, 0x265e5a51);
    b = GG(b, c, d, a, x[k + 0], S24, 0xe9b6c7aa);
    a = GG(a, b, c, d, x[k + 5], S21, 0xd62f105d);
    d = GG(d, a, b, c, x[k + 10], S22, 0x02441453);
    c = GG(c, d, a, b, x[k + 15], S23, 0xd8a1e681);
    b = GG(b, c, d, a, x[k + 4], S24, 0xe7d3fbc8);
    a = GG(a, b, c, d, x[k + 9], S21, 0x21e1cde6);
    d = GG(d, a, b, c, x[k + 14], S22, 0xc33707d6);
    c = GG(c, d, a, b, x[k + 3], S23, 0xf4d50d87);
    b = GG(b, c, d, a, x[k + 8], S24, 0x455a14ed);
    a = GG(a, b, c, d, x[k + 13], S21, 0xa9e3e905);
    d = GG(d, a, b, c, x[k + 2], S22, 0xfcefa3f8);
    c = GG(c, d, a, b, x[k + 7], S23, 0x676f02d9);
    b = GG(b, c, d, a, x[k + 12], S24, 0x8d2a4c8a);

    a = HH(a, b, c, d, x[k + 5], S31, 0xfffa3942);
    d = HH(d, a, b, c, x[k + 8], S32, 0x8771f681);
    c = HH(c, d, a, b, x[k + 11], S33, 0x6d9d6122);
    b = HH(b, c, d, a, x[k + 14], S34, 0xfde5380c);
    a = HH(a, b, c, d, x[k + 1], S31, 0xa4beea44);
    d = HH(d, a, b, c, x[k + 4], S32, 0x4bdecfa9);
    c = HH(c, d, a, b, x[k + 7], S33, 0xf6bb4b60);
    b = HH(b, c, d, a, x[k + 10], S34, 0xbebfbc70);
    a = HH(a, b, c, d, x[k + 13], S31, 0x289b7ec6);
    d = HH(d, a, b, c, x[k + 0], S32, 0xeaa127fa);
    c = HH(c, d, a, b, x[k + 3], S33, 0xd4ef3085);
    b = HH(b, c, d, a, x[k + 6], S34, 0x04881d05);
    a = HH(a, b, c, d, x[k + 9], S31, 0xd9d4d039);
    d = HH(d, a, b, c, x[k + 12], S32, 0xe6db99e5);
    c = HH(c, d, a, b, x[k + 15], S33, 0x1fa27cf8);
    b = HH(b, c, d, a, x[k + 2], S34, 0xc4ac5665);

    a = II(a, b, c, d, x[k + 0], S41, 0xf4292244);
    d = II(d, a, b, c, x[k + 7], S42, 0x432aff97);
    c = II(c, d, a, b, x[k + 14], S43, 0xab9423a7);
    b = II(b, c, d, a, x[k + 5], S44, 0xfc93a039);
    a = II(a, b, c, d, x[k + 12], S41, 0x655b59c3);
    d = II(d, a, b, c, x[k + 3], S42, 0x8f0ccc92);
    c = II(c, d, a, b, x[k + 10], S43, 0xffeff47d);
    b = II(b, c, d, a, x[k + 1], S44, 0x85845dd1);
    a = II(a, b, c, d, x[k + 8], S41, 0x6fa87e4f);
    d = II(d, a, b, c, x[k + 15], S42, 0xfe2ce6e0);
    c = II(c, d, a, b, x[k + 6], S43, 0xa3014314);
    b = II(b, c, d, a, x[k + 13], S44, 0x4e0811a1);
    a = II(a, b, c, d, x[k + 4], S41, 0xf7537e82);
    d = II(d, a, b, c, x[k + 11], S42, 0xbd3af235);
    c = II(c, d, a, b, x[k + 2], S43, 0x2ad7d2bb);
    b = II(b, c, d, a, x[k + 9], S44, 0xeb86d391);

    a = addUnsigned(a, AA);
    b = addUnsigned(b, BB);
    c = addUnsigned(c, CC);
    d = addUnsigned(d, DD);
  }

  function wordToHex(lValue: number) {
    let wordToHexValue = '',
      wordToHexValueTemp = '',
      lByte: number;
    for (let lCount = 0; lCount <= 3; lCount++) {
      lByte = (lValue >>> (lCount * 8)) & 255;
      wordToHexValueTemp = '0' + lByte.toString(16);
      wordToHexValue += wordToHexValueTemp.substr(wordToHexValueTemp.length - 2, 2);
    }
    return wordToHexValue;
  }

  return (wordToHex(a) + wordToHex(b) + wordToHex(c) + wordToHex(d)).toLowerCase();
}

export const cryptoUtils = {
  sha256,
  hmacSha256,
  md5,
  base64Encode: (str: string) => {
    try {
      return btoa(str);
    } catch {
      try {
        const buf = (globalThis as any).Buffer;
        return buf ? buf.from(str).toString('base64') : str;
      } catch {
        return str;
      }
    }
  },
  base64Decode: (str: string) => {
    try {
      return atob(str);
    } catch {
      try {
        const buf = (globalThis as any).Buffer;
        return buf ? buf.from(str, 'base64').toString('utf-8') : str;
      } catch {
        return str;
      }
    }
  },
  uuid: generateUUID,
};
// ==========================================
// Script execution (QuickJS sandbox)
// ==========================================
export type ScriptHttpRequest = SandboxHttpRequest;
export type ScriptHttpResponse = SandboxHttpResponse;
export interface ScriptRuntimeOptions {
  /** Executes an HTTP request on behalf of ka.sendRequest. Not provided = sendRequest unavailable. */
  sendRequest?: (req: ScriptHttpRequest) => Promise<ScriptHttpResponse>;
  /** Max time for the script and its pending requests (ms). */
  timeoutMs?: number;
}
export const MAX_SEND_REQUESTS_PER_SCRIPT = 20;
export const DEFAULT_SCRIPT_TIMEOUT_MS = 30000;

function runCrypto(op: string, a: string, b: string): string {
  switch (op) {
    case 'sha256':
      return sha256(a);
    case 'hmacSha256':
      return hmacSha256(a, b);
    case 'md5':
      return md5(a);
    case 'base64Encode':
      return cryptoUtils.base64Encode(a);
    case 'base64Decode':
      return cryptoUtils.base64Decode(a);
    case 'uuid':
      return cryptoUtils.uuid();
    default:
      throw new Error(`Unknown crypto operation: ${op}`);
  }
}

function cloneEnvVars(activeEnvironment: Environment | null): KeyValuePair[] {
  return activeEnvironment?.variables ? JSON.parse(JSON.stringify(activeEnvironment.variables)) : [];
}

const memoryVarStore: Record<string, Record<string, string>> = {};

function readScopedVars(scopeKey: string): Record<string, string> {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(scopeKey);
      if (raw) return JSON.parse(raw);
    }
  } catch {}
  return { ...(memoryVarStore[scopeKey] || {}) };
}

function writeScopedVars(scopeKey: string, vars?: Record<string, string>): void {
  if (!vars) return;
  memoryVarStore[scopeKey] = { ...vars };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(scopeKey, JSON.stringify(vars));
    }
  } catch {}
}

// ==========================================
// Pre-Request (Pre-test) Script Execution Engine
// ==========================================
export async function runPreRequestScript(
  script: string,
  requestContext: {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: string;
  },
  activeEnvironment: Environment | null,
  options?: ScriptRuntimeOptions
): Promise<PreRequestExecutionOutput> {
  const mutatedHeaders = { ...requestContext.headers };
  if (!script || !script.trim()) {
    return { mutatedHeaders, logs: [] };
  }
  const out = await runInSandbox({
    script,
    input: {
      mode: 'pre',
      envVars: cloneEnvVars(activeEnvironment),
      globals: readScopedVars('koda:globals'),
      collectionVars: readScopedVars(`koda:collectionVars:${activeEnvironment?.project_id || 'default'}`),
      request: {
        url: requestContext.url,
        method: requestContext.method,
        headers: mutatedHeaders,
        body: requestContext.body,
      },
    },
    timeoutMs: options?.timeoutMs ?? DEFAULT_SCRIPT_TIMEOUT_MS,
    maxSendRequests: MAX_SEND_REQUESTS_PER_SCRIPT,
    crypto: runCrypto,
    sendRequest: options?.sendRequest,
  });
  writeScopedVars('koda:globals', out.state?.globals);
  writeScopedVars(`koda:collectionVars:${activeEnvironment?.project_id || 'default'}`, out.state?.collectionVars);
  const logs = out.logs;
  let executionError: string | undefined;
  if (out.error) {
    executionError = `Pre-test Script Error: ${out.error}`;
    logs.push('[ERROR] ' + executionError);
  }
  const req = out.state?.request;
  return {
    updatedVariables: out.state?.hasUpdatedEnv ? (out.state.envVars as KeyValuePair[]) : undefined,
    mutatedHeaders: req?.headers ?? mutatedHeaders,
    mutatedUrl: req?.url ?? requestContext.url,
    mutatedBody: req?.body ?? requestContext.body,
    logs,
    error: executionError,
  };
}

// ==========================================
// Post-Response Test Script Execution Engine
// ==========================================
export async function runTestScript(
  script: string,
  response: {
    status: number;
    statusText?: string;
    body: string;
    headers: Record<string, string>;
    timeMs?: number;
    sizeBytes?: number;
  },
  activeEnvironment: Environment | null,
  options?: ScriptRuntimeOptions
): Promise<TestExecutionOutput> {
  if (!script || !script.trim()) {
    return { results: [], logs: [], passedCount: 0, totalCount: 0 };
  }
  const out = await runInSandbox({
    script,
    input: {
      mode: 'test',
      envVars: cloneEnvVars(activeEnvironment),
      globals: readScopedVars('koda:globals'),
      collectionVars: readScopedVars(`koda:collectionVars:${activeEnvironment?.project_id || 'default'}`),
      response: {
        status: response.status,
        statusText: response.statusText || 'OK',
        body: response.body || '',
        headers: response.headers || {},
        timeMs: response.timeMs || 0,
        sizeBytes: response.sizeBytes || 0,
      },
    },
    timeoutMs: options?.timeoutMs ?? DEFAULT_SCRIPT_TIMEOUT_MS,
    maxSendRequests: MAX_SEND_REQUESTS_PER_SCRIPT,
    crypto: runCrypto,
    sendRequest: options?.sendRequest,
  });
  writeScopedVars('koda:globals', out.state?.globals);
  writeScopedVars(`koda:collectionVars:${activeEnvironment?.project_id || 'default'}`, out.state?.collectionVars);
  const results: TestResultItem[] = out.results;
  if (out.error) {
    results.push({
      name: 'Script Execution',
      passed: false,
      error: `Syntax/Runtime Error: ${out.error}`,
    });
  }
  const passedCount = results.filter((r) => r.passed).length;
  return {
    results,
    updatedVariables: out.state?.hasUpdatedEnv ? (out.state.envVars as KeyValuePair[]) : undefined,
    nextRequest: out.state?.nextRequest,
    logs: out.logs,
    passedCount,
    totalCount: results.length,
  };
}
