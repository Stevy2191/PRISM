// Keeps what an email carries inside the columns it is stored in. The sender
// chooses every one of these values, so none of them may be able to make a
// save fail.
const path = require('path');

// A TEXT column holds 65,535 bytes; this leaves room for the line added below.
const MAX_BODY_BYTES = 60000;
const MAX_ERROR = 1000;
const CUT_NOTE = '\n\n[This email was too long to show in full.]';
const FULL_TEXT_NAME = 'full-message.txt';

const clip = (value, max) => (value === null || value === undefined ? null : String(value).slice(0, max));

// At most `max` bytes of UTF-8, never half a character.
function clipBytes(value, max) {
  const buf = Buffer.from(String(value || ''), 'utf8');
  if (buf.length <= max) return String(value || '');
  let end = max;
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end -= 1; // eslint-disable-line no-bitwise
  return buf.toString('utf8', 0, end);
}

const clipBody = (value) => {
  const cut = clipBytes(value, MAX_BODY_BYTES);
  return cut === String(value || '') ? cut : `${cut}${CUT_NOTE}`;
};

// A file name cut to fit, keeping its extension.
function clipFileName(name, max = 255) {
  const s = String(name || 'attachment');
  if (s.length <= max) return s;
  const ext = path.extname(s).slice(0, 20);
  return `${s.slice(0, max - ext.length)}${ext}`;
}

// The text to show and the files to keep. Text too long to show whole is
// also kept as a file, so nothing the sender wrote is lost.
function fitMessage(textBody, attachments) {
  const files = Array.isArray(attachments) ? attachments : [];
  const text = clipBody(textBody);
  if (text === textBody) return { textBody, attachments: files };
  return {
    textBody: text,
    attachments: [{ filename: FULL_TEXT_NAME, contentType: 'text/plain', content: Buffer.from(textBody, 'utf8') }, ...files],
  };
}

module.exports = {
  clip, clipBody, clipFileName, fitMessage, MAX_BODY_BYTES, MAX_ERROR, FULL_TEXT_NAME,
};
