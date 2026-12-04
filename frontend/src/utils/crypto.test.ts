import { describe, it, expect } from 'vitest';
import { sha256, hmacSha256, md5 } from './testRunner';

// Reference values from sha256sum / openssl / RFC 4231.
describe('script crypto helpers', () => {
  it('computes SHA-256', () => {
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'
    );
    expect(sha256('é')).toBe('4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c');
  });

  it('computes HMAC-SHA256', () => {
    expect(hmacSha256('The quick brown fox jumps over the lazy dog', 'key')).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8'
    );
    // RFC 4231 test case 2
    expect(hmacSha256('what do ya want for nothing?', 'Jefe')).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843'
    );
    // Key longer than the block size
    expect(hmacSha256('msg', 'k'.repeat(100))).toBe('bd56a1782c2830e8abc6ed866a57a1230661e650b84c62f7ee3accc5fa5af491');
  });

  it('computes MD5', () => {
    expect(md5('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
  });
});
