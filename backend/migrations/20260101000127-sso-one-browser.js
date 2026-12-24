'use strict';

// Who a SAML sign-in turned out to be, kept for the one moment between the
// provider's message and the browser that started it coming back for its session.

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const columns = await queryInterface.describeTable('SsoAuthRequests');
    if (!columns.userId) {
      await queryInterface.addColumn('SsoAuthRequests', 'userId', { type: Sequelize.INTEGER, allowNull: true });
    }
  },
  down: async (queryInterface) => {
    const columns = await queryInterface.describeTable('SsoAuthRequests');
    if (columns.userId) await queryInterface.removeColumn('SsoAuthRequests', 'userId');
  },
};
