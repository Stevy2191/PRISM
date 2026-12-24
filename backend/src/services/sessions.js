// Stored sign-in sessions, by the account they belong to.
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../models');

// A brand-new session id. Express-session reuses the existing id by default,
// so an attacker who could plant a session cookie in someone's browser (a
// shared kiosk, a network position on a plain HTTP deployment, XSS on an
// adjacent origin) would still hold a valid handle on that session after the
// victim signed in: classic session fixation. The old session is destroyed,
// so any previously known id is worthless.
function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    if (!req.session || typeof req.session.regenerate !== 'function') return resolve();
    return req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });
}

// Signs `user` in on a new session. secondStep: how the second step was done
// ('authenticator', 'recovery_code' or 'provider' for single sign-on);
// middleware/auth accepts no session without it.
async function signIn(req, user, secondStep, confirmedAt = Date.now()) {
  await regenerateSession(req);
  req.session.userId = user.id;
  req.session.secondStep = secondStep;
  req.session.confirmedAt = confirmedAt;
  req.user = user;
}

// The password was right; the second step is still to come. Not signed in.
async function startPending(req, user, method) {
  await regenerateSession(req);
  req.session.pending = { userId: user.id, method, at: Date.now() };
}

// Revoke every stored session belonging to a user, except `keepSid` when
// given. connect-session-sequelize keeps the serialized session in the `data`
// column, so the owning user is matched on the JSON payload rather than a
// dedicated column. Best-effort: a failure here must not block the password
// change that triggered it.
async function destroyOtherSessionsForUser(userId, keepSid) {
  try {
    const rows = await sequelize.query(
      'SELECT sid, data FROM Sessions',
      { type: QueryTypes.SELECT }
    );
    const stale = rows.filter((row) => {
      if (!row || row.sid === keepSid) return false;
      try {
        const session = JSON.parse(row.data);
        return (session?.userId ?? session?.pending?.userId) === userId;
      } catch {
        return false;
      }
    });
    if (!stale.length) return;
    await sequelize.query('DELETE FROM Sessions WHERE sid IN (:sids)', {
      replacements: { sids: stale.map((row) => row.sid) },
      type: QueryTypes.DELETE,
    });
  } catch (err) {
    console.error('[auth] could not revoke other sessions for user', userId, err);
  }
}

module.exports = { regenerateSession, signIn, startPending, destroyOtherSessionsForUser };
