// A passkey in software, for tests: answers PRISM's options the way a
// browser and a security key would (ES256, no attestation).
const crypto = require('crypto');

const b64 = (data) => Buffer.from(data).toString('base64url');
const sha256 = (data) => crypto.createHash('sha256').update(data).digest();
const bytes = (data) => Buffer.concat([Buffer.from([0x58, data.length]), data]); // CBOR byte string, 24-255 long

class FakePasskey {
  constructor({ origin = 'https://desk.example.com', verified = true } = {}) {
    this.origin = origin;
    this.verified = verified;
    this.id = crypto.randomBytes(32);
    this.counter = 0;
    const pair = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.privateKey = pair.privateKey;
    this.jwk = pair.publicKey.export({ format: 'jwk' });
  }

  client(type, challenge) {
    return Buffer.from(JSON.stringify({ type, challenge, origin: this.origin, crossOrigin: false }));
  }

  authData(rpID, extra = Buffer.alloc(0)) {
    this.counter += 1;
    const flags = 0x01 | (this.verified ? 0x04 : 0) | (extra.length ? 0x40 : 0);
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    return Buffer.concat([sha256(rpID), Buffer.from([flags]), counter, extra]);
  }

  create(options) {
    const key = Buffer.concat([
      Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21]), bytes(Buffer.from(this.jwk.x, 'base64url')),
      Buffer.from([0x22]), bytes(Buffer.from(this.jwk.y, 'base64url')),
    ]);
    const authData = this.authData(options.rp.id, Buffer.concat([Buffer.alloc(16), Buffer.from([0, 32]), this.id, key]));
    const attestation = Buffer.concat([
      Buffer.from([0xa3]), Buffer.from([0x63]), Buffer.from('fmt'), Buffer.from([0x64]), Buffer.from('none'),
      Buffer.from([0x67]), Buffer.from('attStmt'), Buffer.from([0xa0]), Buffer.from([0x68]), Buffer.from('authData'), bytes(authData),
    ]);
    return this.answer({
      clientDataJSON: b64(this.client('webauthn.create', options.challenge)), attestationObject: b64(attestation), transports: ['internal'],
    });
  }

  get(options) {
    const clientData = this.client('webauthn.get', options.challenge);
    const authData = this.authData(options.rpId);
    const signature = crypto.sign('sha256', Buffer.concat([authData, sha256(clientData)]), this.privateKey);
    return this.answer({ clientDataJSON: b64(clientData), authenticatorData: b64(authData), signature: b64(signature) });
  }

  answer(response) {
    return { id: b64(this.id), rawId: b64(this.id), type: 'public-key', clientExtensionResults: {}, response };
  }
}

module.exports = { FakePasskey };
