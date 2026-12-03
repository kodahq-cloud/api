import { Environment, KeyValuePair } from '../types/request';
import { generateUUID } from './uuid';

export interface TestResultItem {
  name: string;
  passed: boolean;
  error?: string;
}

export interface TestExecutionOutput {
  results: TestResultItem[];
  updatedVariables?: KeyValuePair[];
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

export function sha256(ascii: string): string {
  function rightRotate(value: number, amount: number) {
    return (value >>> amount) | (value << (32 - amount));
  }

  let i: number, j: number;
  let result = '';
  const words: number[] = [];

  const hash = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  const bytes: number[] = [];
  for (i = 0; i < ascii.length; i++) {
    const code = ascii.charCodeAt(i);
    if (code < 128) {
      bytes.push(code);
    } else if (code < 2048) {
      bytes.push((code >> 6) | 192, (code & 63) | 128);
    } else {
      bytes.push((code >> 12) | 224, ((code >> 6) & 63) | 128, (code & 63) | 128);
    }
  }

  const bitLength = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) {
    bytes.push(0);
  }

  for (i = 0; i < 8; i++) {
    bytes.push((bitLength >>> (56 - i * 8)) & 0xff);
  }

  for (i = 0; i < bytes.length; i += 4) {
    words.push((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]);
  }

  const w = new Array(64);
  for (i = 0; i < words.length; i += 16) {
    const oldHash = [...hash];

    for (j = 0; j < 64; j++) {
      if (j < 16) {
        w[j] = words[i + j];
      } else {
        const gamma0 = rightRotate(w[j - 15], 7) ^ rightRotate(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        const gamma1 = rightRotate(w[j - 2], 17) ^ rightRotate(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + gamma0 + w[j - 7] + gamma1) | 0;
      }

      const s1 = rightRotate(hash[4], 6) ^ rightRotate(hash[4], 11) ^ rightRotate(hash[4], 25);
      const ch = (hash[4] & hash[5]) ^ (~hash[4] & hash[6]);
      const temp1 = (hash[7] + s1 + ch + k[j] + w[j]) | 0;
      const s0 = rightRotate(hash[0], 2) ^ rightRotate(hash[0], 13) ^ rightRotate(hash[0], 22);
      const maj = (hash[0] & hash[1]) ^ (hash[0] & hash[2]) ^ (hash[1] & hash[2]);
      const temp2 = (s0 + maj) | 0;

      hash[7] = hash[6];
      hash[6] = hash[5];
      hash[5] = hash[4];
      hash[4] = (hash[3] + temp1) | 0;
      hash[3] = hash[2];
      hash[2] = hash[1];
      hash[1] = hash[0];
      hash[0] = (temp1 + temp2) | 0;
    }

    for (j = 0; j < 8; j++) {
      hash[j] = (hash[j] + oldHash[j]) | 0;
    }
  }

  for (i = 0; i < 8; i++) {
    for (j = 3; j >= 0; j--) {
      const byte = (hash[i] >> (j * 8)) & 255;
      result += (byte < 16 ? '0' : '') + byte.toString(16);
    }
  }
  return result;
}

export function hmacSha256(message: string, key: string): string {
  const blockSize = 64;
  let keyBytes: number[] = [];
  for (let i = 0; i < key.length; i++) {
    keyBytes.push(key.charCodeAt(i) & 0xff);
  }
  if (keyBytes.length > blockSize) {
    const keyHashHex = sha256(key);
    keyBytes = [];
    for (let i = 0; i < keyHashHex.length; i += 2) {
      keyBytes.push(parseInt(keyHashHex.substr(i, 2), 16));
    }
  }
  while (keyBytes.length < blockSize) {
    keyBytes.push(0);
  }

  const oKeyPad = keyBytes.map((b) => b ^ 0x5c);
  const iKeyPad = keyBytes.map((b) => b ^ 0x36);

  const innerStr = String.fromCharCode(...iKeyPad) + message;
  const innerHashHex = sha256(innerStr);

  const innerHashBytes: number[] = [];
  for (let i = 0; i < innerHashHex.length; i += 2) {
    innerHashBytes.push(parseInt(innerHashHex.substr(i, 2), 16));
  }

  const outerStr = String.fromCharCode(...oKeyPad) + String.fromCharCode(...innerHashBytes);
  return sha256(outerStr);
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
// Chai / Postman Assertion Expectation Helper
// ==========================================

export function createExpect(actual: any) {
  const flags: { not?: boolean } = {};

  const assert: any = {
    get not() {
      flags.not = true;
      return assert;
    },
    get to() {
      return assert;
    },
    get be() {
      return assert;
    },
    get have() {
      return assert;
    },
    get is() {
      return assert;
    },
    get that() {
      return assert;
    },
    get at() {
      return assert;
    },
    equal(expected: any) {
      const match = actual === expected;
      const passed = flags.not ? !match : match;
      if (!passed) {
        throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to equal ${JSON.stringify(expected)}`);
      }
      return true;
    },
    eql(expected: any) {
      const match = JSON.stringify(actual) === JSON.stringify(expected);
      const passed = flags.not ? !match : match;
      if (!passed) {
        throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to deeply equal ${JSON.stringify(expected)}`);
      }
      return true;
    },
    below(expected: number) {
      const match = Number(actual) < expected;
      const passed = flags.not ? !match : match;
      if (!passed) {
        throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to be below ${expected}`);
      }
      return true;
    },
    above(expected: number) {
      const match = Number(actual) > expected;
      const passed = flags.not ? !match : match;
      if (!passed) {
        throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to be above ${expected}`);
      }
      return true;
    },
    least(expected: number) {
      const match = Number(actual) >= expected;
      const passed = flags.not ? !match : match;
      if (!passed) {
        throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to be at least ${expected}`);
      }
      return true;
    },
    most(expected: number) {
      const match = Number(actual) <= expected;
      const passed = flags.not ? !match : match;
      if (!passed) {
        throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to be at most ${expected}`);
      }
      return true;
    },
    lengthOf(expected: number) {
      const len =
        actual?.length ??
        (typeof actual === 'object' && actual !== null ? Object.keys(actual).length : undefined);
      const match = len === expected;
      const passed = flags.not ? !match : match;
      if (!passed) {
        throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to have a length of ${expected} but got ${len}`);
      }
      return true;
    },
    match(regex: RegExp | string) {
      const re = typeof regex === 'string' ? new RegExp(regex) : regex;
      const match = re.test(String(actual));
      const passed = flags.not ? !match : match;
      if (!passed) {
        throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to match ${regex}`);
      }
      return true;
    },
    a(type: string) {
      const actualType = Array.isArray(actual) ? 'array' : actual === null ? 'null' : typeof actual;
      const match = actualType === type.toLowerCase();
      const passed = flags.not ? !match : match;
      if (!passed) {
        throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to be a ${type} (was ${actualType})`);
      }
      return true;
    },
    an(type: string) {
      return assert.a(type);
    },
    true() {
      const passed = flags.not ? actual !== true : actual === true;
      if (!passed) throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to be true`);
      return true;
    },
    false() {
      const passed = flags.not ? actual !== false : actual === false;
      if (!passed) throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to be false`);
      return true;
    },
    null() {
      const passed = flags.not ? actual !== null : actual === null;
      if (!passed) throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to be null`);
      return true;
    },
    undefined() {
      const passed = flags.not ? actual !== undefined : actual === undefined;
      if (!passed) throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to be undefined`);
      return true;
    },
    empty() {
      const isEmpty =
        actual === null ||
        actual === undefined ||
        (typeof actual === 'string' && actual.length === 0) ||
        (Array.isArray(actual) && actual.length === 0) ||
        (typeof actual === 'object' && Object.keys(actual).length === 0);
      const passed = flags.not ? !isEmpty : isEmpty;
      if (!passed) throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to be empty`);
      return true;
    },
    include(expected: any) {
      let match = false;
      if (typeof actual === 'string') {
        match = actual.includes(String(expected));
      } else if (Array.isArray(actual)) {
        match = actual.includes(expected);
      } else if (typeof actual === 'object' && actual !== null) {
        match = expected in actual;
      }
      const passed = flags.not ? !match : match;
      if (!passed) {
        throw new Error(`expected ${JSON.stringify(actual)} ${flags.not ? 'not ' : ''}to include ${JSON.stringify(expected)}`);
      }
      return true;
    },
    property(propName: string, expectedVal?: any) {
      const hasProp = actual && typeof actual === 'object' && propName in actual;
      if (!hasProp) {
        if (!flags.not) throw new Error(`expected target to have property '${propName}'`);
        return true;
      }
      if (expectedVal !== undefined) {
        const match = actual[propName] === expectedVal;
        const passed = flags.not ? !match : match;
        if (!passed) {
          throw new Error(
            `expected property '${propName}' with value ${JSON.stringify(actual[propName])} ${flags.not ? 'not ' : ''}to equal ${JSON.stringify(expectedVal)}`
          );
        }
      }
      return true;
    },
    status(expectedStatus: number) {
      const status = typeof actual === 'number' ? actual : actual?.status ?? actual?.code;
      const match = status === expectedStatus;
      const passed = flags.not ? !match : match;
      if (!passed) {
        throw new Error(`expected status code ${expectedStatus} but got ${status}`);
      }
      return true;
    },
    header(headerName: string, expectedVal?: string) {
      const headers = actual?.headers || actual || {};
      const lowerName = headerName.toLowerCase();
      const foundKey = Object.keys(headers).find((k) => k.toLowerCase() === lowerName);
      if (!foundKey) {
        if (!flags.not) throw new Error(`expected response to have header '${headerName}'`);
        return true;
      }
      if (expectedVal !== undefined) {
        const match = headers[foundKey] === expectedVal;
        const passed = flags.not ? !match : match;
        if (!passed) {
          throw new Error(`expected header '${headerName}' to equal '${expectedVal}' but got '${headers[foundKey]}'`);
        }
      }
      return true;
    },
  };

  return assert;
}

// ==========================================
// Pre-Request Script Execution Engine
// ==========================================

export function runPreRequestScript(
  script: string,
  requestContext: {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: string;
  },
  activeEnvironment: Environment | null
): PreRequestExecutionOutput {
  const logs: string[] = [];
  const mutatedHeaders = { ...requestContext.headers };
  let mutatedUrl = requestContext.url;
  let mutatedBody = requestContext.body;

  if (!script || !script.trim()) {
    return { mutatedHeaders, logs };
  }

  const envVars: KeyValuePair[] = activeEnvironment?.variables
    ? JSON.parse(JSON.stringify(activeEnvironment.variables))
    : [];

  let hasUpdatedEnv = false;

  const envManager = {
    get: (key: string): string => {
      const found = envVars.find((v) => v.key === key && v.enabled !== false);
      return found ? found.value : '';
    },
    set: (key: string, value: any) => {
      const strVal = typeof value === 'object' ? JSON.stringify(value) : String(value ?? '');
      const existingIdx = envVars.findIndex((v) => v.key === key);
      if (existingIdx !== -1) {
        envVars[existingIdx].value = strVal;
        envVars[existingIdx].enabled = true;
      } else {
        envVars.push({
          id: 'var-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
          key,
          value: strVal,
          enabled: true,
        });
      }
      hasUpdatedEnv = true;
      logs.push(`[environment.set] ${key} = "${strVal}"`);
    },
    has: (key: string): boolean => {
      return envVars.some((v) => v.key === key && v.enabled !== false);
    },
    unset: (key: string) => {
      const idx = envVars.findIndex((v) => v.key === key);
      if (idx !== -1) {
        envVars.splice(idx, 1);
        hasUpdatedEnv = true;
        logs.push(`[environment.unset] ${key}`);
      }
    },
    clear: () => {
      envVars.length = 0;
      hasUpdatedEnv = true;
      logs.push(`[environment.clear] cleared all variables`);
    },
    toObject: () => {
      const obj: Record<string, string> = {};
      for (const v of envVars) {
        if (v.enabled !== false && v.key) {
          obj[v.key] = v.value;
        }
      }
      return obj;
    },
  };

  const piRequest = {
    url: mutatedUrl,
    method: requestContext.method,
    headers: {
      get: (headerKey: string) => {
        const lower = headerKey.toLowerCase();
        const found = Object.keys(mutatedHeaders).find((k) => k.toLowerCase() === lower);
        return found ? mutatedHeaders[found] : undefined;
      },
      add: (headerKey: string, headerValue: string) => {
        mutatedHeaders[headerKey] = String(headerValue);
        logs.push(`[request.headers.add] ${headerKey}: ${headerValue}`);
      },
      upsert: (headerKey: string, headerValue: string) => {
        const lower = headerKey.toLowerCase();
        const existing = Object.keys(mutatedHeaders).find((k) => k.toLowerCase() === lower);
        if (existing && existing !== headerKey) {
          delete mutatedHeaders[existing];
        }
        mutatedHeaders[headerKey] = String(headerValue);
        logs.push(`[request.headers.upsert] ${headerKey}: ${headerValue}`);
      },
      remove: (headerKey: string) => {
        const lower = headerKey.toLowerCase();
        const existing = Object.keys(mutatedHeaders).find((k) => k.toLowerCase() === lower);
        if (existing) {
          delete mutatedHeaders[existing];
          logs.push(`[request.headers.remove] ${headerKey}`);
        }
      },
    },
    setHeader: (k: string, v: string) => {
      mutatedHeaders[k] = String(v);
      logs.push(`[request.setHeader] ${k}: ${v}`);
    },
    setUrl: (u: string) => {
      mutatedUrl = u;
      logs.push(`[request.setUrl] ${u}`);
    },
    body: mutatedBody,
    setBody: (b: string) => {
      mutatedBody = typeof b === 'object' ? JSON.stringify(b) : String(b);
      logs.push(`[request.setBody] length=${mutatedBody.length}`);
    },
  };

  const contextObj = {
    request: piRequest,
    environment: envManager,
    variables: envManager,
    crypto: cryptoUtils,
    CryptoJS: {
      SHA256: (str: string) => ({ toString: () => sha256(str) }),
      HmacSHA256: (msg: string, sec: string) => ({ toString: () => hmacSha256(msg, sec) }),
      MD5: (str: string) => ({ toString: () => md5(str) }),
      enc: {
        Base64: {
          stringify: (str: any) => cryptoUtils.base64Encode(String(str)),
          parse: (str: string) => cryptoUtils.base64Decode(str),
        },
      },
    },
  };

  const pi = contextObj;
  const pm = contextObj;
  const ph = contextObj;
  const pihub = contextObj;

  let executionError: string | undefined;

  try {
    const executor = new Function(
      'pi',
      'ph',
      'pm',
      'pihub',
      'CryptoJS',
      'console',
      script
    );
    const mockConsole = {
      log: (...args: any[]) => logs.push(args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ')),
      warn: (...args: any[]) => logs.push('[WARN] ' + args.map((a) => String(a)).join(' ')),
      error: (...args: any[]) => logs.push('[ERROR] ' + args.map((a) => String(a)).join(' ')),
    };
    executor(pi, ph, pm, pihub, contextObj.CryptoJS, mockConsole);
    if (piRequest.url !== mutatedUrl) {
      mutatedUrl = piRequest.url;
    }
    if (piRequest.body !== mutatedBody) {
      mutatedBody = piRequest.body;
    }
  } catch (err: any) {
    executionError = `Pre-request Script Error: ${err?.message || String(err)}`;
    logs.push('[ERROR] ' + executionError);
  }

  return {
    updatedVariables: hasUpdatedEnv ? envVars : undefined,
    mutatedHeaders,
    mutatedUrl,
    mutatedBody,
    logs,
    error: executionError,
  };
}

// ==========================================
// Post-Response Test Script Execution Engine
// ==========================================

export function runTestScript(
  script: string,
  response: {
    status: number;
    statusText?: string;
    body: string;
    headers: Record<string, string>;
    timeMs?: number;
    sizeBytes?: number;
  },
  activeEnvironment: Environment | null
): TestExecutionOutput {
  const results: TestResultItem[] = [];
  const logs: string[] = [];

  if (!script || !script.trim()) {
    return { results, logs, passedCount: 0, totalCount: 0 };
  }

  const envVars: KeyValuePair[] = activeEnvironment?.variables
    ? JSON.parse(JSON.stringify(activeEnvironment.variables))
    : [];

  let hasUpdatedEnv = false;

  const envManager = {
    get: (key: string): string => {
      const found = envVars.find((v) => v.key === key && v.enabled !== false);
      return found ? found.value : '';
    },
    set: (key: string, value: any) => {
      const strVal = typeof value === 'object' ? JSON.stringify(value) : String(value ?? '');
      const existingIdx = envVars.findIndex((v) => v.key === key);
      if (existingIdx !== -1) {
        envVars[existingIdx].value = strVal;
        envVars[existingIdx].enabled = true;
      } else {
        envVars.push({
          id: 'var-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
          key,
          value: strVal,
          enabled: true,
        });
      }
      hasUpdatedEnv = true;
      logs.push(`[environment.set] ${key} = "${strVal}"`);
    },
    has: (key: string): boolean => {
      return envVars.some((v) => v.key === key && v.enabled !== false);
    },
    unset: (key: string) => {
      const idx = envVars.findIndex((v) => v.key === key);
      if (idx !== -1) {
        envVars.splice(idx, 1);
        hasUpdatedEnv = true;
        logs.push(`[environment.unset] ${key}`);
      }
    },
    clear: () => {
      envVars.length = 0;
      hasUpdatedEnv = true;
      logs.push(`[environment.clear] cleared all variables`);
    },
    toObject: () => {
      const obj: Record<string, string> = {};
      for (const v of envVars) {
        if (v.enabled !== false && v.key) {
          obj[v.key] = v.value;
        }
      }
      return obj;
    },
  };

  const pm = {
    test: (name: string, fn: () => void) => {
      try {
        fn();
        results.push({ name, passed: true });
      } catch (err: any) {
        results.push({ name, passed: false, error: err?.message || String(err) });
      }
    },
    expect: (val: any) => createExpect(val),
    response: {
      status: response.status,
      code: response.status,
      statusText: response.statusText || 'OK',
      responseTime: response.timeMs || 0,
      responseSize: response.sizeBytes || 0,
      headers: response.headers || {},
      text: () => response.body || '',
      json: () => {
        try {
          return JSON.parse(response.body || '{}');
        } catch (e: any) {
          throw new Error('Failed to parse response body as JSON: ' + e.message);
        }
      },
      to: {
        have: {
          status: (expected: number) => {
            if (response.status !== expected) {
              throw new Error(`expected response code ${expected} but received ${response.status}`);
            }
          },
          header: (headerName: string, expectedVal?: string) => {
            const lower = headerName.toLowerCase();
            const foundKey = Object.keys(response.headers || {}).find((k) => k.toLowerCase() === lower);
            if (!foundKey) {
              throw new Error(`expected response to have header '${headerName}'`);
            }
            if (expectedVal !== undefined && response.headers[foundKey] !== expectedVal) {
              throw new Error(
                `expected header '${headerName}' to equal '${expectedVal}' but got '${response.headers[foundKey]}'`
              );
            }
          },
          body: (expectedBody?: string) => {
            if (expectedBody !== undefined && response.body !== expectedBody) {
              throw new Error(`expected response body to equal ${expectedBody}`);
            }
          },
          jsonBody: (expectedKey?: string) => {
            const parsed = JSON.parse(response.body || '{}');
            if (expectedKey && !(expectedKey in parsed)) {
              throw new Error(`expected JSON response to have key '${expectedKey}'`);
            }
          },
        },
      },
    },
    environment: envManager,
    variables: envManager,
    crypto: cryptoUtils,
    CryptoJS: {
      SHA256: (str: string) => ({ toString: () => sha256(str) }),
      HmacSHA256: (msg: string, sec: string) => ({ toString: () => hmacSha256(msg, sec) }),
      MD5: (str: string) => ({ toString: () => md5(str) }),
      enc: {
        Base64: {
          stringify: (str: any) => cryptoUtils.base64Encode(String(str)),
          parse: (str: string) => cryptoUtils.base64Decode(str),
        },
      },
    },
  };

  const pi = pm;
  const ph = pm;
  const pihub = pm;

  try {
    const executor = new Function('pi', 'ph', 'pm', 'pihub', 'CryptoJS', 'console', script);
    const mockConsole = {
      log: (...args: any[]) => logs.push(args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ')),
      warn: (...args: any[]) => logs.push('[WARN] ' + args.map((a) => String(a)).join(' ')),
      error: (...args: any[]) => logs.push('[ERROR] ' + args.map((a) => String(a)).join(' ')),
    };
    executor(pi, ph, pm, pihub, pm.CryptoJS, mockConsole);
  } catch (err: any) {
    results.push({
      name: 'Script Execution',
      passed: false,
      error: `Syntax/Runtime Error: ${err?.message || String(err)}`,
    });
  }

  const passedCount = results.filter((r) => r.passed).length;
  const totalCount = results.length;

  return {
    results,
    updatedVariables: hasUpdatedEnv ? envVars : undefined,
    logs,
    passedCount,
    totalCount,
  };
}
