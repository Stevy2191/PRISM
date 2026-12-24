'use strict';

// The connection a Claude sign-in code made, so a code used a second time can
// end it.

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const columns = await queryInterface.describeTable('OAuthRequests');
    if (!columns.connectionId) {
      await queryInterface.addColumn('OAuthRequests', 'connectionId', { type: Sequelize.INTEGER, allowNull: true });
    }
  },
  down: async (queryInterface) => {
    const columns = await queryInterface.describeTable('OAuthRequests');
    if (columns.connectionId) await queryInterface.removeColumn('OAuthRequests', 'connectionId');
  },
};
