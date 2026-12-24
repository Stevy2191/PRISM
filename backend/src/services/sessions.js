// Stored sign-in sessions, by the account they belong to.
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../models');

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
        return JSON.parse(row.data)?.userId === userId;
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

module.exports = { destroyOtherSessionsForUser };
