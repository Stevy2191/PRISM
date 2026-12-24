#!/usr/bin/env node
// Replaces PRISM's database and uploads with a backup's. restore.sh runs
// this with PRISM stopped; BACKUP_PASSWORD is the backup's. The secrets for
// .env go to standard output for restore.sh, everything else to standard error.
const { restoreBackup, requirePassword } = require('../src/services/backup');
const sequelize = require('../src/config/database');

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('name the backup file');
  console.error('Checking the backup, then restoring it. This can take a while.');
  const { madeAt, secrets } = await restoreBackup(file, requirePassword());
  Object.entries(secrets).forEach(([key, value]) => console.log(`${key}=${value}`));
  console.error(`Restored the backup from ${madeAt}.`);
}

main()
  .catch((err) => { console.error(`Not restored: ${err.message}`); process.exitCode = 1; })
  .finally(() => sequelize.close());
