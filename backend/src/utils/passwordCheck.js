// Checks a password against an account's hash. With no account or no hash it
// still does the same work, so the time taken doesn't show which accounts exist.
const bcrypt = require('bcryptjs');

// Matches no password. Same cost (12) as the hashes PRISM makes.
const NO_ACCOUNT_HASH = '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinva';

async function checkPassword(password, hash) {
  const ok = await bcrypt.compare(String(password), hash || NO_ACCOUNT_HASH);
  return !!hash && ok;
}

module.exports = { checkPassword };
