// The second step of signing in: a code from an authenticator app, or a
// recovery code. Always on for accounts that sign in to PRISM with a password.
const crypto = require('crypto');
const {
  UserSecondStep, UserRecoveryCode, sequelize,
} = require('../../models');
const { ApiError } = require('../../middleware/error');
const { writeAudit } = require('../../middleware/audit');
const { encryptToken, decryptToken } = require('../../utils/tokenCrypto');
const { destroyOtherSessionsForUser } = require('../sessions');
const totp = require('./totp');

const MAX_WRONG_CODES = 5;
const LOCK_MINUTES = 15;
const RECOVERY_CODES = 10;
// No 0/O, 1/I/L, or U.
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

const normalize = (code) => String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// Keyed, so a copy of the database alone can't be used to guess the codes.
function hashRecoveryCode(code) {
  const key = process.env.ENCRYPTION_KEY || process.env.SESSION_SECRET;
  return crypto.createHmac('sha256', key).update(`prism.recovery-code:${normalize(code)}`).digest('hex');
}

function newRecoveryCode() {
  const chars = Array.from({ length: 8 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

const hasSecondStep = async (userId) => !!(await UserSecondStep.findByPk(userId))?.totpSecret;

async function status(userId) {
  const row = await UserSecondStep.findByPk(userId);
  return {
    authenticator: row?.totpSecret ? { addedAt: row.totpAddedAt } : null,
    recoveryCodesLeft: await UserRecoveryCode.count({ where: { userId, usedAt: null } }),
  };
}

// Replaces every recovery code. Returns the new ones: the only time they are shown.
async function issueRecoveryCodes(userId, transaction) {
  const codes = new Set();
  while (codes.size < RECOVERY_CODES) codes.add(newRecoveryCode());
  await UserRecoveryCode.destroy({ where: { userId }, transaction });
  await UserRecoveryCode.bulkCreate([...codes].map((code) => ({ userId, codeHash: hashRecoveryCode(code) })), { transaction });
  return [...codes];
}

// Counts the try before the code is checked, in one UPDATE, so codes sent at
// the same time can't slip past the limit. A right code clears the count.
// MariaDB sets the columns left to right: lockedUntil sees the new count.
async function countTry(req, userId) {
  const [result] = await sequelize.query(
    `UPDATE UserSecondSteps
        SET failedCodes = IF(lockedUntil IS NOT NULL, 1, failedCodes + 1),
            lockedUntil = IF(failedCodes >= :max, UTC_TIMESTAMP() + INTERVAL :minutes MINUTE, NULL)
      WHERE userId = :userId AND (lockedUntil IS NULL OR lockedUntil <= UTC_TIMESTAMP())`,
    { replacements: { userId, max: MAX_WRONG_CODES, minutes: LOCK_MINUTES } }
  );
  if (!result.affectedRows) {
    throw new ApiError(429, `Too many wrong codes. Try again in ${LOCK_MINUTES} minutes.`, 'SECOND_STEP_LOCKED');
  }
}

// True once per code: the UPDATE only goes through for a newer step.
async function useAuthenticatorCode(userId, code) {
  const row = await UserSecondStep.findByPk(userId);
  const secret = decryptToken(row?.totpSecret);
  const step = secret && totp.matchingStep(secret, code);
  if (!step) return false;
  const [result] = await sequelize.query(
    'UPDATE UserSecondSteps SET totpLastStep = :step WHERE userId = :userId AND (totpLastStep IS NULL OR totpLastStep < :step)',
    { replacements: { userId, step } }
  );
  return result.affectedRows === 1;
}

async function useRecoveryCode(userId, code) {
  const [used] = await UserRecoveryCode.update(
    { usedAt: new Date() },
    { where: { userId, usedAt: null, codeHash: hashRecoveryCode(code) } }
  );
  return used === 1;
}

// Checks `{ code }` or `{ recoveryCode }`; throws unless it is right.
// Returns which one it was.
async function verify(req, userId, { code, recoveryCode } = {}) {
  await countTry(req, userId);
  const method = recoveryCode ? 'recovery_code' : 'authenticator';
  const ok = recoveryCode ? await useRecoveryCode(userId, recoveryCode) : await useAuthenticatorCode(userId, code);
  if (!ok) {
    const row = await UserSecondStep.findByPk(userId);
    if (row?.lockedUntil) await writeAudit(req, 'auth.second_step_lockout', 'User', userId, { minutes: LOCK_MINUTES });
    throw new ApiError(400, 'That code didn\'t work. Check it and try again.', 'WRONG_CODE');
  }
  await UserSecondStep.update({ failedCodes: 0, lockedUntil: null }, { where: { userId } });
  if (recoveryCode) await writeAudit(req, 'auth.recovery_code_used', 'User', userId, null);
  return method;
}

// Setting up an authenticator app. The new secret stays in the session,
// encrypted, until a code from the app proves it works.
function startAuthenticator(req, user, appName) {
  const secret = totp.newSecret();
  req.session.newAuthenticator = encryptToken(secret);
  return { secret, otpauthUrl: totp.otpauthUrl(secret, user.username, appName || 'PRISM') };
}

// Saves the authenticator app. Returns recovery codes the first time, else null.
async function confirmAuthenticator(req, user, code) {
  const secret = decryptToken(req.session.newAuthenticator);
  if (!secret) throw new ApiError(400, 'Start again: this setup has ended.', 'SETUP_ENDED');
  const step = totp.matchingStep(secret, code);
  if (!step) throw new ApiError(400, 'That code didn\'t work. Check it and try again.', 'WRONG_CODE');

  const codes = await sequelize.transaction(async (transaction) => {
    await UserSecondStep.upsert({
      userId: user.id, totpSecret: encryptToken(secret), totpAddedAt: new Date(), totpLastStep: step, failedCodes: 0, lockedUntil: null,
    }, { transaction });
    const left = await UserRecoveryCode.count({ where: { userId: user.id, usedAt: null }, transaction });
    return left ? null : issueRecoveryCodes(user.id, transaction);
  });
  delete req.session.newAuthenticator;
  await writeAudit(req, 'auth.authenticator_added', 'User', user.id, null);
  return codes;
}

async function renewRecoveryCodes(req, user) {
  const codes = await sequelize.transaction((transaction) => issueRecoveryCodes(user.id, transaction));
  await writeAudit(req, 'auth.recovery_codes_renewed', 'User', user.id, null);
  return codes;
}

// For someone who lost their second step: they set up a new one at their next
// sign-in. Signs them out everywhere.
async function reset(userId) {
  await sequelize.transaction(async (transaction) => {
    await UserRecoveryCode.destroy({ where: { userId }, transaction });
    await UserSecondStep.destroy({ where: { userId }, transaction });
  });
  await destroyOtherSessionsForUser(userId);
}

module.exports = {
  hasSecondStep, status, verify, startAuthenticator, confirmAuthenticator, renewRecoveryCodes, reset,
  MAX_WRONG_CODES, LOCK_MINUTES,
};
