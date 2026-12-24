// The nightly backup. Due when the newest saved backup is older than the last
// BACKUP_TIME (your organization's time zone), so one missed while the server
// was off runs when it's back.
const { AuditLog } = require('../../models');
const { orgTimeZone, dateInZone, zoneDayStart, addDays } = require('../../utils/orgTime');
const { createBackup, listBackups, requirePassword } = require('.');

const CHECK_EVERY_MS = 5 * 60 * 1000;
const RETRY_AFTER_MS = 60 * 60 * 1000;
const DEFAULT_TIME = '02:00';

function lastDue(now, tz, time) {
  const [, h, m] = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time || '') || /^(\d\d):(\d\d)$/.exec(DEFAULT_TIME);
  const at = (day) => new Date(zoneDayStart(day, tz).getTime() + (Number(h) * 60 + Number(m)) * 60 * 1000);
  const today = dateInZone(now, tz);
  return at(today) <= now ? at(today) : at(addDays(today, -1));
}

const record = (action, meta) => AuditLog.create({ userId: null, action, entityType: 'Backup', entityId: null, meta });

let running = false;
let failedAt = 0;
async function runIfDue(now = new Date()) {
  if (running || now - failedAt < RETRY_AFTER_MS) return;
  running = true;
  try {
    const [newest] = await listBackups();
    if (newest && newest.at >= lastDue(now, await orgTimeZone(), process.env.BACKUP_TIME)) return;
    const made = await createBackup({ now });
    failedAt = 0;
    await record('backup.done', made);
    console.log(`[backup] saved ${made.name} (${Math.ceil(made.bytes / 1024 / 1024)} MB)`);
  } catch (err) {
    const again = failedAt > 0;
    failedAt = now.getTime();
    console.error('[backup] failed:', err.message);
    await record('backup.failed', { error: err.message.slice(0, 500) });
    if (!again) {
      const { notifySecurityAdmins } = require('../notifications'); // eslint-disable-line global-require
      await notifySecurityAdmins({ type: 'backup_failed', message: `PRISM's backup failed: ${err.message.slice(0, 300)}. It tries again every hour.` });
    }
  } finally {
    running = false;
  }
}

let started = false;
function startBackupScheduler() {
  if (started) return;
  started = true;
  try {
    requirePassword();
  } catch (err) {
    console.warn(`[backup] OFF: ${err.message}. See Backups in the README.`);
    return;
  }
  const check = () => runIfDue().catch((err) => console.error('[backup] check failed:', err.message));
  setTimeout(check, 60 * 1000);
  setInterval(check, CHECK_EVERY_MS);
  console.log('[backup] scheduler started');
}

module.exports = { startBackupScheduler, runIfDue, lastDue };
