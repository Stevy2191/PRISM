// A session ends after 24 hours without use (app.js), and 14 days after
// sign-in however much it is used, so a copied session cookie can't be kept
// alive for ever. Staff and portal sessions alike.
const { regenerateSession } = require('../services/sessions');

const SESSION_LONGEST_MS = 14 * 24 * 60 * 60 * 1000;

async function sessionAge(req, res, next) {
  try {
    const { session } = req;
    if (session && (session.userId || session.contactId)) {
      // Every sign-in starts a new session, so the first request that finds no
      // time in it comes right after one (or after the update that added this).
      if (!session.signedInAt) session.signedInAt = Date.now();
      else if (Date.now() - session.signedInAt > SESSION_LONGEST_MS) await regenerateSession(req);
    }
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { sessionAge, SESSION_LONGEST_MS };
