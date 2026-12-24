'use strict';

// The second step of signing in: an authenticator app and recovery codes, and
// the lock after too many wrong codes (services/secondStep).

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const user = {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'Users', key: 'id' },
      onDelete: 'CASCADE',
      onUpdate: 'CASCADE',
    };
    await queryInterface.createTable('UserSecondSteps', {
      userId: { ...user, primaryKey: true },
      totpSecret: { type: Sequelize.TEXT, allowNull: true },
      totpAddedAt: { type: Sequelize.DATE, allowNull: true },
      totpLastStep: { type: Sequelize.BIGINT, allowNull: true },
      failedCodes: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      lockedUntil: { type: Sequelize.DATE, allowNull: true },
    });
    await queryInterface.createTable('UserRecoveryCodes', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      userId: user,
      codeHash: { type: Sequelize.CHAR(64), allowNull: false },
      usedAt: { type: Sequelize.DATE, allowNull: true },
    });
    await queryInterface.addIndex('UserRecoveryCodes', ['userId', 'codeHash'], { unique: true });
  },
  down: async (queryInterface) => {
    await queryInterface.dropTable('UserRecoveryCodes');
    await queryInterface.dropTable('UserSecondSteps');
  },
};
