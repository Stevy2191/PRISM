// Locks an account after too many wrong passwords in a row, wherever they
// come from (the limit in middleware/rateLimit.js only counts per address).
// A locked account answers exactly like a wrong password, so guessing never
// tells which accounts exist or are locked. Staff accounts and portal contacts.
const { sequelize } = require('../models');
const { writeAudit } = require('../middleware/audit');

const MAX_FAILED_LOGINS = 10;
const LOCK_MINUTES = 15;

const isLocked = (account) => !!account.lockedUntil && new Date(account.lockedUntil) > new Date();

// One UPDATE, so guesses sent at the same time are all counted. MariaDB sets
// the columns left to right: lockedUntil sees the new failedLogins. A lock
// that has run out starts the count again. Dates are stored in UTC.
// LAST_INSERT_ID hands back this guess's own count, so only the guess that
// locks the account writes the audit row.
// onLock: writes that row; staff accounts by default.
async function recordFailedLogin(req, account, onLock) {
  const [result] = await sequelize.query(
    `UPDATE ${account.constructor.getTableName()}
        SET failedLogins = LAST_INSERT_ID(IF(lockedUntil IS NOT NULL, 1, failedLogins + 1)),
            lockedUntil = IF(failedLogins >= :max, UTC_TIMESTAMP() + INTERVAL :minutes MINUTE, NULL)
      WHERE id = :id AND (lockedUntil IS NULL OR lockedUntil <= UTC_TIMESTAMP())`,
    { replacements: { id: account.id, max: MAX_FAILED_LOGINS, minutes: LOCK_MINUTES } }
  );
  if (Number(result.insertId) < MAX_FAILED_LOGINS) return;
  if (onLock) await onLock({ minutes: LOCK_MINUTES });
  else await writeAudit(req, 'auth.lockout', 'User', account.id, { minutes: LOCK_MINUTES });
}

// Goes into the caller's own save, with lastLogin or the new password.
const clearFailedLogins = { failedLogins: 0, lockedUntil: null };

module.exports = { isLocked, recordFailedLogin, clearFailedLogins, MAX_FAILED_LOGINS, LOCK_MINUTES };
