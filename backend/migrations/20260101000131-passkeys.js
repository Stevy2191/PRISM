'use strict';

// Passkeys people sign in with (services/secondStep/passkeys).

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('UserPasskeys', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      userId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'Users', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      name: { type: Sequelize.STRING(100), allowNull: false },
      // Ids can be longer than an index allows, so the hash is what's unique.
      credentialHash: { type: Sequelize.CHAR(64), allowNull: false, unique: true },
      credentialId: { type: Sequelize.TEXT, allowNull: false },
      publicKey: { type: Sequelize.TEXT, allowNull: false },
      counter: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      transports: { type: Sequelize.JSON, allowNull: true },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      lastUsedAt: { type: Sequelize.DATE, allowNull: true },
    });
  },
  down: (queryInterface) => queryInterface.dropTable('UserPasskeys'),
};
