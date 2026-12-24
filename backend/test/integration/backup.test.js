const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const {
  resetData, closeDb, createUserAndLogin, models, sequelize,
} = require('./helpers');
const { makeAdmin } = require('./fixtures');
const { UPLOAD_ROOT } = require('../../src/middleware/upload');
const {
  createBackup, checkBackup, restoreBackup, listBackups,
} = require('../../src/services/backup');
const { lastDue, runIfDue } = require('../../src/services/backup/scheduler');

const PASSWORD = 'correct horse battery';
let dir;
beforeEach(async () => {
  await resetData();
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'prism-backup-'));
  process.env.BACKUP_DIR = dir;
  process.env.BACKUP_PASSWORD = PASSWORD;
});
afterEach(async () => {
  delete process.env.BACKUP_DIR;
  delete process.env.BACKUP_PASSWORD;
  await fs.rm(dir, { recursive: true, force: true });
});
afterAll(closeDb);

const backup = async (options) => path.join(dir, (await createBackup(options)).name);

it('a restore brings back the data, the files and the keys, and signs everyone out', async () => {
  const { agent } = await createUserAndLogin({ username: 'sam' });
  const contact = await models.Contact.create({ displayName: 'Zoë', firstName: 'Zoë', lastName: '日本 🖨️ "quoted" \\ line\nbreak' });
  const upload = path.join(UPLOAD_ROOT, 'backup-test', 'file.bin');
  const bytes = Buffer.alloc(3 * 1024 * 1024, 7); // more than one frame
  bytes.write('start');
  await fs.mkdir(path.dirname(upload), { recursive: true });
  await fs.writeFile(upload, bytes);

  const file = await backup();
  expect((await fs.readFile(file)).includes('Zoë')).toBe(false);

  await models.Contact.destroy({ where: {}, force: true });
  await models.User.update({ displayName: 'Changed' }, { where: {} });
  await fs.writeFile(upload, 'changed');
  await fs.writeFile(path.join(UPLOAD_ROOT, 'backup-test', 'later.txt'), 'made after the backup');
  await sequelize.query('CREATE TABLE MadeLater (id INT)');

  const { secrets } = await restoreBackup(file, PASSWORD);
  expect(secrets).toEqual({ SESSION_SECRET: process.env.SESSION_SECRET, ENCRYPTION_KEY: process.env.ENCRYPTION_KEY });
  expect((await models.Contact.findByPk(contact.id)).lastName).toBe(contact.lastName);
  expect((await models.User.findOne({ where: { username: 'sam' } })).displayName).toBe('Test sam');
  expect((await fs.readFile(upload)).equals(bytes)).toBe(true);
  await expect(fs.access(path.join(UPLOAD_ROOT, 'backup-test', 'later.txt'))).rejects.toThrow();
  const [tables] = await sequelize.query("SHOW TABLES LIKE 'MadeLater'");
  expect(tables).toHaveLength(0);
  expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
  await fs.rm(path.dirname(upload), { recursive: true });
});

it('a wrong password, a changed byte or a missing end changes nothing', async () => {
  await createUserAndLogin({ username: 'sam' });
  const file = await backup();
  const good = await fs.readFile(file);
  const refuse = async (password = PASSWORD) => {
    await expect(restoreBackup(file, password)).rejects.toThrow('Wrong backup password, or the file is damaged');
    expect(await models.User.count({ where: { username: 'sam' } })).toBe(1);
  };
  await refuse('not the password');
  const changed = Buffer.from(good);
  changed[Math.floor(good.length / 2)] ^= 1; // eslint-disable-line no-bitwise
  await fs.writeFile(file, changed);
  await refuse();
  await fs.writeFile(file, good.subarray(0, good.length - 40));
  await refuse();
});

it('refuses a backup from a newer PRISM', async () => {
  await sequelize.query("INSERT INTO SequelizeMeta (name) VALUES ('99990101000000-from-the-future.js')");
  try {
    const file = await backup();
    await expect(restoreBackup(file, PASSWORD)).rejects.toThrow('from a newer PRISM');
  } finally {
    await sequelize.query("DELETE FROM SequelizeMeta WHERE name LIKE '9999%'");
  }
});

it('keeps the newest ones and leaves other files alone', async () => {
  await fs.writeFile(path.join(dir, 'notes.txt'), 'mine');
  for (const day of [1, 2, 3]) await createBackup({ keep: 2, now: new Date(Date.UTC(2026, 11, day)) }); // eslint-disable-line no-await-in-loop
  expect((await listBackups(dir)).map((b) => b.at.getUTCDate())).toEqual([3, 2]);
  expect(await fs.readdir(dir)).toContain('notes.txt');
  expect((await fs.stat(path.join(dir, 'prism-2026-12-03-000000.prismbackup'))).mode & 0o777).toBe(0o600); // eslint-disable-line no-bitwise
});

it('a failed backup leaves no file, and needs a real password', async () => {
  await expect(createBackup({ password: 'short' })).rejects.toThrow('BACKUP_PASSWORD');
  const { PATH } = process.env;
  process.env.PATH = '/nowhere';
  try { await expect(createBackup()).rejects.toThrow(); } finally { process.env.PATH = PATH; }
  expect(await fs.readdir(dir)).toEqual([]);
});

describe('the schedule', () => {
  it('is nightly, in the organization\'s time zone', () => {
    const due = (now, tz, time) => lastDue(new Date(now), tz, time).toISOString();
    expect(due('2026-12-24T03:00:00Z', 'UTC', '02:00')).toBe('2026-12-24T02:00:00.000Z');
    expect(due('2026-12-24T01:00:00Z', 'UTC', '02:00')).toBe('2026-12-23T02:00:00.000Z');
    expect(due('2026-12-24T07:30:00Z', 'America/Chicago', '02:00')).toBe('2026-12-23T08:00:00.000Z');
    expect(due('2026-12-24T03:00:00Z', 'UTC', 'nonsense')).toBe('2026-12-24T02:00:00.000Z');
  });

  it('runs once per night, and tells administrators once when it fails', async () => {
    const admin = await makeAdmin();
    await runIfDue(new Date('2026-12-24T03:00:00Z'));
    await runIfDue(new Date('2026-12-24T04:00:00Z'));
    const [only, ...more] = await listBackups(dir);
    expect(more).toHaveLength(0);
    await expect(checkBackup(path.join(dir, only.name), PASSWORD)).resolves.toMatchObject({ version: expect.any(String) });
    expect(await models.AuditLog.count({ where: { action: 'backup.done' } })).toBe(1);

    process.env.BACKUP_PASSWORD = 'short';
    await runIfDue(new Date('2026-12-25T03:00:00Z'));
    await runIfDue(new Date('2026-12-25T03:30:00Z')); // too soon to try again
    await runIfDue(new Date('2026-12-25T04:05:00Z'));
    expect(await models.AuditLog.count({ where: { action: 'backup.failed' } })).toBe(2);
    expect(await models.Notification.count({ where: { type: 'backup_failed', userId: admin.user.id } })).toBe(1);
  });
});
