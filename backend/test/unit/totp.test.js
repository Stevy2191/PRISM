const totp = require('../../src/services/secondStep/totp');

// The RFC 6238 test secret ("12345678901234567890") in base32, and its SHA-1
// test values cut to 6 digits.
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('authenticator codes', () => {
  it.each([[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']])(
    'matches RFC 6238 at %i seconds', (seconds, code) => {
      expect(totp.codeAt(SECRET, Math.floor(seconds / 30))).toBe(code);
    }
  );

  it('accepts one step either way and no further', () => {
    const now = 1234567890000;
    const step = totp.currentStep(now);
    [-1, 0, 1].forEach((d) => expect(totp.matchingStep(SECRET, totp.codeAt(SECRET, step + d), now)).toBe(step + d));
    [-2, 2].forEach((d) => expect(totp.matchingStep(SECRET, totp.codeAt(SECRET, step + d), now)).toBeNull());
  });

  it('accepts a typed space and refuses anything that is not six digits', () => {
    expect(totp.matchingStep(SECRET, '005 924', 1234567890000)).not.toBeNull();
    [undefined, null, '', '5924', 'abcdef', '0059245', { a: 1 }].forEach((bad) => expect(totp.matchingStep(SECRET, bad, 1234567890000)).toBeNull());
  });

  it('makes a 160-bit secret and an address any authenticator app can read', () => {
    const secret = totp.newSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(totp.otpauthUrl(secret, 'sam lee', 'My Desk')).toBe(`otpauth://totp/My%20Desk:sam%20lee?secret=${secret}&issuer=My%20Desk`);
  });
});
