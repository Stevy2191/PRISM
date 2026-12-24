#!/usr/bin/env node
// Makes a backup now. Run on the server:
//
//   docker compose exec backend npm run backup
const { createBackup, backupDir } = require('../src/services/backup');
const sequelize = require('../src/config/database');

createBackup()
  .then(({ name, bytes }) => console.log(`Saved ${name} (${Math.ceil(bytes / 1024 / 1024)} MB) in ${backupDir()}, and read it back to check it.`))
  .catch((err) => { console.error(`No backup made: ${err.message}`); process.exitCode = 1; })
  .finally(() => sequelize.close());
