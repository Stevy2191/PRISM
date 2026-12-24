'use strict';

// Wrong passwords in a row per account, and how long it is locked after too
// many (services/loginLockout.js).

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const columns = await queryInterface.describeTable('Users');
    if (!columns.failedLogins) {
      await queryInterface.addColumn('Users', 'failedLogins', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
    }
    if (!columns.lockedUntil) {
      await queryInterface.addColumn('Users', 'lockedUntil', { type: Sequelize.DATE, allowNull: true });
    }
  },
  down: async (queryInterface) => {
    const columns = await queryInterface.describeTable('Users');
    if (columns.lockedUntil) await queryInterface.removeColumn('Users', 'lockedUntil');
    if (columns.failedLogins) await queryInterface.removeColumn('Users', 'failedLogins');
  },
};
