// Reads a Kerberos key file (keytab, format 0x502) far enough to say whose
// keys it holds. The keys themselves are never returned.
// https://web.mit.edu/kerberos/krb5-latest/doc/formats/keytab_file_format.html

// AES only: aes128/aes256 with SHA-1 (17, 18) and with SHA-2 (19, 20).
const AES = new Set([17, 18, 19, 20]);

// → [{ principal: 'HTTP/prism.corp.com', realm, kvno, aes }], or throws.
function readKeytab(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf.readUInt16BE(0) !== 0x0502) throw new Error('not a key file');
  const entries = [];
  let at = 2;
  while (at + 4 <= buf.length) {
    const size = buf.readInt32BE(at);
    at += 4;
    if (size === 0) break;
    if (size < 0) { at += -size; continue; } // eslint-disable-line no-continue
    if (at + size > buf.length) throw new Error('the key file is cut short');
    const e = buf.subarray(at, at + size);
    at += size;
    let p = 0;
    const count = e.readUInt16BE(p); p += 2;
    const str = () => {
      const len = e.readUInt16BE(p); p += 2;
      if (p + len > e.length) throw new Error('the key file is damaged');
      const s = e.toString('utf8', p, p + len); p += len;
      return s;
    };
    const realm = str();
    const parts = [];
    for (let i = 0; i < count; i += 1) parts.push(str());
    p += 8; // name type, timestamp
    let kvno = e.readUInt8(p); p += 1;
    const enctype = e.readUInt16BE(p); p += 2;
    const keyLength = e.readUInt16BE(p); p += 2 + keyLength;
    if (p > e.length) throw new Error('the key file is damaged');
    if (e.length - p >= 4) kvno = e.readUInt32BE(p) || kvno;
    entries.push({ principal: parts.join('/'), realm, kvno, aes: AES.has(enctype) });
  }
  if (!entries.length) throw new Error('the key file is empty');
  return entries;
}

module.exports = { readKeytab };
