// Backups: the whole of PRISM in one encrypted file.
//
// Sections, in order: about (JSON: version, migrations, and the secrets the
// database's encrypted values need), the database (gzipped SQL), the uploads
// (gzipped tar). The database goes first, so every attachment it names is
// already in the folder when that is read.
const fs = require('fs/promises');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');
const { once } = require('events');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const sequelize = require('../../config/database');
const { UPLOAD_ROOT } = require('../../middleware/upload');
const { createSealedFile, openSealedFile } = require('./sealedFile');

const MIGRATIONS = path.join(__dirname, '../../../migrations');
const MIN_PASSWORD = 12;
const NAME = /^prism-(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)(\d\d)\.prismbackup$/; // UTC
const DUMP_END = '-- Dump completed';

const backupDir = () => process.env.BACKUP_DIR || '/backups';

function requirePassword(password = process.env.BACKUP_PASSWORD) {
  if (!password || password.length < MIN_PASSWORD) {
    throw new Error(`BACKUP_PASSWORD must be set to at least ${MIN_PASSWORD} characters`);
  }
  return password;
}

// The saved backups, newest first: [{ name, at }].
async function listBackups(dir = backupDir()) {
  return (await fs.readdir(dir))
    .map((name) => ({ name, parts: NAME.exec(name)?.slice(1).map(Number) }))
    .filter(({ parts }) => parts)
    .map(({ name, parts: [y, mo, d, h, mi, s] }) => ({ name, at: new Date(Date.UTC(y, mo - 1, d, h, mi, s)) }))
    .sort((a, b) => b.at - a.at);
}

// Runs a program. `failed()` rejects unless it ended well.
function run(command, args, { stdio, env } = {}) {
  const child = spawn(command, args, { stdio, env: { ...process.env, ...env } });
  let errors = '';
  child.stderr.on('data', (chunk) => { errors = (errors + chunk).slice(-2000); });
  const ended = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${command} failed: ${errors.trim() || `exit code ${code}`}`))));
  });
  ended.catch(() => {}); // awaited later
  return { child, ended };
}

// The database programs get the password in their environment, where other
// people on the machine can't see it.
function database(command, args, stdio) {
  const {
    host, port, username, password, database: name,
  } = sequelize.config;
  return run(command, [
    // Encrypted when the server offers it, like PRISM's own connection.
    `--host=${host}`, `--port=${port}`, `--user=${username}`, '--skip-ssl-verify-server-cert', '--default-character-set=utf8mb4', ...args(name), name,
  ], { stdio, env: { MYSQL_PWD: password } });
}

async function writeProgram(file, { child, ended }) {
  await file.writeSection(child.stdout.pipe(zlib.createGzip()));
  await ended;
}

async function appliedMigrations() {
  const [rows] = await sequelize.query('SELECT name FROM SequelizeMeta ORDER BY name');
  return rows.map((row) => row.name);
}

// Reads a backup to its end without changing anything. Returns its `about`.
async function checkBackup(file, password) {
  const backup = await openSealedFile(file, password);
  try {
    let about = '';
    for await (const chunk of backup.readSection()) about += chunk;
    let tail = '';
    await pipeline(Readable.from(backup.readSection()), zlib.createGunzip(), async (sql) => {
      for await (const chunk of sql) tail = (tail + chunk.toString('latin1')).slice(-200);
    });
    if (!tail.includes(DUMP_END)) throw new Error('The database in this backup is incomplete');
    await pipeline(Readable.from(backup.readSection()), zlib.createGunzip(), async (tar) => {
      for await (const chunk of tar) if (!chunk) break;
    });
    return JSON.parse(about);
  } finally {
    await backup.close();
  }
}

// Makes a backup, reads it back, then removes all but the newest `keep`.
// Returns { name, bytes }.
async function createBackup({ dir = backupDir(), password, keep = Number(process.env.BACKUP_KEEP) || 14, now = new Date() } = {}) {
  const secret = requirePassword(password);
  const name = `prism-${now.toISOString().slice(0, 19).replace('T', '-').replaceAll(':', '')}.prismbackup`;
  const target = path.join(dir, name);
  const partial = `${target}.partial`;
  const file = await createSealedFile(partial, secret);
  try {
    await file.writeSection([JSON.stringify({
      madeAt: now.toISOString(),
      version: process.env.APP_VERSION || 'dev',
      migrations: await appliedMigrations(),
      secrets: { SESSION_SECRET: process.env.SESSION_SECRET, ENCRYPTION_KEY: process.env.ENCRYPTION_KEY || '' },
    })]);
    await writeProgram(file, database('mariadb-dump', (db) => [
      '--single-transaction', '--quick', '--skip-lock-tables', '--no-tablespaces', '--hex-blob', '--triggers', '--routines',
      `--ignore-table-data=${db}.Sessions`, // nobody is signed in after a restore
    ], ['ignore', 'pipe', 'pipe']));
    await writeProgram(file, run('tar', ['-cf', '-', '-C', UPLOAD_ROOT, '.'], { stdio: ['ignore', 'pipe', 'pipe'] }));
    await file.close();
    await checkBackup(partial, secret);
    await fs.rename(partial, target);
  } catch (err) {
    await file.abandon();
    await fs.rm(partial, { force: true });
    throw err;
  }
  const old = (await listBackups(dir)).slice(Math.max(1, keep));
  for (const backup of old) await fs.rm(path.join(dir, backup.name)); // eslint-disable-line no-await-in-loop
  return { name, bytes: (await fs.stat(target)).size };
}

async function dropEveryTable() {
  await sequelize.transaction(async (transaction) => { // one connection, for the setting below
    await sequelize.query('SET FOREIGN_KEY_CHECKS = 0', { transaction });
    const [tables] = await sequelize.query('SHOW FULL TABLES', { transaction });
    for (const row of tables) {
      const [name, kind] = Object.values(row);
      await sequelize.query(`DROP ${kind === 'VIEW' ? 'VIEW' : 'TABLE'} \`${name}\``, { transaction }); // eslint-disable-line no-await-in-loop
    }
    await sequelize.query('SET FOREIGN_KEY_CHECKS = 1', { transaction });
  });
}

async function feed(source, { child, ended }) {
  child.stdin.on('error', () => {}); // the program's own message says more
  await Promise.race([pipeline(Readable.from(source), zlib.createGunzip(), child.stdin).catch(() => {}), once(child, 'close')]);
  await ended;
}

// REPLACES the database and uploads with the backup's, after checking all of
// it. Returns the secrets PRISM needs in .env to read the restored database.
async function restoreBackup(file, password) {
  const about = await checkBackup(file, password);
  const known = new Set(await fs.readdir(MIGRATIONS));
  if (about.migrations.some((name) => !known.has(name))) {
    throw new Error(`This backup is from a newer PRISM (${about.version}). Update PRISM first, then restore.`);
  }
  const backup = await openSealedFile(file, password);
  try {
    for await (const chunk of backup.readSection()) if (!chunk) break; // `about` again
    await dropEveryTable();
    await feed(backup.readSection(), database('mariadb', () => [], ['pipe', 'ignore', 'pipe']));
    for (const entry of await fs.readdir(UPLOAD_ROOT)) await fs.rm(path.join(UPLOAD_ROOT, entry), { recursive: true }); // eslint-disable-line no-await-in-loop
    await feed(backup.readSection(), run('tar', ['-xf', '-', '-C', UPLOAD_ROOT], { stdio: ['pipe', 'ignore', 'pipe'] }));
  } finally {
    await backup.close();
  }
  return about;
}

module.exports = {
  createBackup, checkBackup, restoreBackup, listBackups, requirePassword, backupDir,
};
