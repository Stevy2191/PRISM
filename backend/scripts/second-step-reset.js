#!/usr/bin/env node
// Clears someone's second step when nobody can sign in to do it in PRISM. Run
// on the server:
//
//   docker compose exec backend npm run second-step:reset -- <username>
//
// They set up a new one at their next sign-in. Recorded in the audit log.
const { User, AuditLog } = require('../src/models');
const { reset } = require('../src/services/secondStep');
const sequelize = require('../src/config/database');

async function main() {
  const username = process.argv[2];
  if (!username) {
    console.error('Usage: npm run second-step:reset -- <username>');
    return 2;
  }
  try {
    const user = await User.findOne({ where: { username } });
    if (!user) throw new Error(`No account with the username "${username}"`);
    await reset(user.id);
    await AuditLog.create({
      userId: null, action: 'user.second_step_reset', entityType: 'User', entityId: user.id, meta: { via: 'server command' },
    });
    console.log(`"${username}" sets up a new second step at their next sign-in.`);
    return 0;
  } catch (err) {
    console.error(`Second step not cleared: ${err.message}`);
    return 1;
  } finally {
    await sequelize.close();
  }
}

main().then((code) => { process.exitCode = code; });
