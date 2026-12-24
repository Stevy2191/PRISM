'use strict';

// Encrypts the saved Google and Microsoft calendar app secrets
// (utils/tokenCrypto.js). One that is encrypted already is left alone, so
// running this twice is safe.
const { encryptToken, decryptToken } = require('../src/utils/tokenCrypto');

const KEYS = ['integrations.googleClientSecret', 'integrations.microsoftClientSecret'];
const ENCRYPTED = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/;

async function convert(queryInterface, change) {
  const { sequelize } = queryInterface;
  const rows = await sequelize.query(
    "SELECT `key`, value FROM SystemSettings WHERE `key` IN (:keys) AND value <> ''",
    { replacements: { keys: KEYS }, type: sequelize.QueryTypes.SELECT }
  );
  for (const row of rows) {
    const value = change(row.value);
    if (value !== row.value) {
      // eslint-disable-next-line no-await-in-loop
      await sequelize.query('UPDATE SystemSettings SET value = :value WHERE `key` = :key', { replacements: { value, key: row.key } });
    }
  }
}

module.exports = {
  up: (queryInterface) => convert(queryInterface, (v) => (ENCRYPTED.test(v) ? v : encryptToken(v.trim()))),
  // The earlier version reads them as plain text.
  down: (queryInterface) => convert(queryInterface, (v) => (ENCRYPTED.test(v) ? decryptToken(v) ?? v : v)),
};
