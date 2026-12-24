'use strict';

// What an API key may do and where from (services/apiKeyScopes). Null scopes:
// a key made before keys had limits. It still does all its owner can, and the
// API keys page asks to replace it.

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('ApiKeys', 'scopes', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('ApiKeys', 'allowedIps', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('ApiKeys', 'allowedIps');
    await queryInterface.removeColumn('ApiKeys', 'scopes');
  },
};
