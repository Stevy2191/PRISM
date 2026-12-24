'use strict';

// Portal accounts lock after too many wrong passwords, like staff accounts
// (services/loginLockout.js). Unused portal links of people who already have
// a password stop working: setting one now ends every earlier link.

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const columns = await queryInterface.describeTable('Contacts');
    if (!columns.failedLogins) {
      await queryInterface.addColumn('Contacts', 'failedLogins', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
    }
    if (!columns.lockedUntil) {
      await queryInterface.addColumn('Contacts', 'lockedUntil', { type: Sequelize.DATE, allowNull: true });
    }
    await queryInterface.sequelize.query(
      `UPDATE PortalTokens t JOIN Contacts c ON c.id = t.contactId
          SET t.usedAt = UTC_TIMESTAMP()
        WHERE t.kind = 'invite' AND t.usedAt IS NULL AND c.passwordHash IS NOT NULL`
    );
  },
  down: async (queryInterface) => {
    const columns = await queryInterface.describeTable('Contacts');
    if (columns.lockedUntil) await queryInterface.removeColumn('Contacts', 'lockedUntil');
    if (columns.failedLogins) await queryInterface.removeColumn('Contacts', 'failedLogins');
  },
};
