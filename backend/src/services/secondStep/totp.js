// Authenticator app codes (RFC 6238: SHA-1, 6 digits, 30 seconds), which is
// what every authenticator app supports.
const crypto = require('crypto');

const STEP_SECONDS = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32(buffer) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >>> bits) & 31];
    }
    value &= (1 << bits) - 1;
  }
  if (bits) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function fromBase32(text) {
  const out = [];
  let bits = 0;
  let value = 0;
  for (const char of text) {
    value = (value << 5) | ALPHABET.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 255);
    }
    value &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}

const newSecret = () => base32(crypto.randomBytes(20));
const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS);

function codeAt(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const offset = mac[19] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1e6).padStart(6, '0');
}

// The step a code belongs to, or null. One step either way allows for a phone
// whose clock is a little off.
function matchingStep(secret, code, now = Date.now()) {
  const typed = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(typed)) return null;
  const step = currentStep(now);
  return [step, step - 1, step + 1]
    .find((s) => crypto.timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(typed))) ?? null;
}

// What the QR code holds.
function otpauthUrl(secret, account, issuer) {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;
}

module.exports = { newSecret, currentStep, codeAt, matchingStep, otpauthUrl };
