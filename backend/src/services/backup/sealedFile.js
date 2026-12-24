// The backup file: a few sections, encrypted with a password.
//
//   "PRISMBK1", 16-byte salt, then each section as frames:
//   1 byte (1 = the section's last frame), 4-byte length, data, 16-byte tag
//
// Each frame is AES-256-GCM. Its nonce is the section and frame number and
// its first byte is authenticated, so frames can't be changed, reordered or
// left off the end. The key is new for every file (scrypt with its salt).
const crypto = require('crypto');
const fs = require('fs/promises');
const { promisify } = require('util');

const MAGIC = Buffer.from('PRISMBK1');
const SALT = 16;
const TAG = 16;
const FRAME = 1024 * 1024;
const scrypt = promisify(crypto.scrypt);

const deriveKey = (password, salt) => scrypt(password, salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });

function nonce(section, frame) {
  const bytes = Buffer.alloc(12);
  bytes.writeUInt32BE(section, 0);
  bytes.writeBigUInt64BE(BigInt(frame), 4);
  return bytes;
}

// Starts a new file. `writeSection(source)` takes any stream or iterable.
async function createSealedFile(path, password) {
  const handle = await fs.open(path, 'wx', 0o600);
  const salt = crypto.randomBytes(SALT);
  const key = await deriveKey(password, salt);
  let section = 0;
  await handle.write(Buffer.concat([MAGIC, salt]));

  return {
    async writeSection(source) {
      let frame = 0;
      const write = async (data, last) => {
        const head = Buffer.alloc(5);
        head.writeUInt8(last ? 1 : 0, 0);
        head.writeUInt32BE(data.length, 1);
        const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce(section, frame));
        cipher.setAAD(head.subarray(0, 1));
        const sealed = Buffer.concat([head, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
        await handle.writeFile(sealed); // from the current position
        frame += 1;
      };
      let held = [];
      let size = 0;
      for await (const chunk of source) {
        held.push(Buffer.from(chunk));
        size += chunk.length;
        if (size > FRAME) {
          let all = Buffer.concat(held);
          while (all.length > FRAME) {
            await write(all.subarray(0, FRAME), false); // eslint-disable-line no-await-in-loop
            all = all.subarray(FRAME);
          }
          held = [all];
          size = all.length;
        }
      }
      await write(Buffer.concat(held), true);
      section += 1;
    },
    // Resolves once the file is really on the disk.
    async close() {
      await handle.sync();
      await handle.close();
    },
    abandon: () => handle.close().catch(() => {}),
  };
}

const damaged = () => new Error('Wrong backup password, or the file is damaged');

// Opens a file. `readSection()` yields the next section's bytes; read each to
// its end before the next.
async function openSealedFile(path, password) {
  const handle = await fs.open(path, 'r');
  const read = async (length) => {
    const buffer = Buffer.alloc(length);
    let done = 0;
    while (done < length) {
      const { bytesRead } = await handle.read(buffer, done, length - done); // eslint-disable-line no-await-in-loop
      if (!bytesRead) throw damaged();
      done += bytesRead;
    }
    return buffer;
  };
  try {
    const start = await read(MAGIC.length + SALT);
    if (!start.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Not a PRISM backup');
    const key = await deriveKey(password, start.subarray(MAGIC.length));
    let section = 0;
    return {
      async* readSection() {
        const current = section;
        section += 1;
        for (let frame = 0; ; frame += 1) {
          const head = await read(5); // eslint-disable-line no-await-in-loop
          const length = head.readUInt32BE(1);
          if (length > FRAME) throw damaged();
          const sealed = await read(length + TAG); // eslint-disable-line no-await-in-loop
          const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce(current, frame));
          decipher.setAAD(head.subarray(0, 1));
          decipher.setAuthTag(sealed.subarray(length));
          let data;
          try {
            data = Buffer.concat([decipher.update(sealed.subarray(0, length)), decipher.final()]);
          } catch {
            throw damaged();
          }
          yield data;
          if (head[0] === 1) return;
        }
      },
      close: () => handle.close(),
    };
  } catch (err) {
    await handle.close();
    throw err;
  }
}

module.exports = { createSealedFile, openSealedFile };
