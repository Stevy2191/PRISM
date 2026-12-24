'use strict';

// Directory sign-in is encrypted unless ldap.useSSL says 'false'
// (config/ldap.js). Until now a missing value meant unencrypted: write that
// down for an install that relies on it, so its sign-in keeps working.

module.exports = {
  up: async (queryInterface) => {
    await queryInterface.sequelize.query(
      `INSERT INTO SystemSettings (\`key\`, value, updatedAt)
       SELECT 'ldap.useSSL', 'false', UTC_TIMESTAMP() FROM SystemSettings
        WHERE \`key\` = 'ldap.host' AND value <> ''
          AND NOT EXISTS (SELECT 1 FROM SystemSettings s WHERE s.\`key\` = 'ldap.useSSL')`
    );
  },
  // The value it wrote is what the earlier version assumed.
  down: async () => {},
};
