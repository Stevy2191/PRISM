'use strict';

// People on a computer are confirmed before the Help desk app shows their
// tickets. AgentUserLinks gains when, how ('staff', 'code' or 'windows') and,
// for staff, by whom. AgentConfirmCodes holds the one-time codes emailed to
// them (only a keyed hash of each). No foreign keys, like AgentUserLinks.
const COLUMNS = (Sequelize) => ({
  confirmedAt: { type: Sequelize.DATE, allowNull: true },
  confirmedVia: { type: Sequelize.STRING(20), allowNull: true },
  confirmedById: { type: Sequelize.INTEGER, allowNull: true },
});

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const links = await queryInterface.describeTable('AgentUserLinks');
    for (const [name, def] of Object.entries(COLUMNS(Sequelize))) {
      if (!links[name]) await queryInterface.addColumn('AgentUserLinks', name, def); // eslint-disable-line no-await-in-loop
    }
    const exists = await queryInterface.describeTable('AgentConfirmCodes').then(() => true).catch(() => false);
    if (exists) return;
    await queryInterface.createTable('AgentConfirmCodes', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      deviceId: { type: Sequelize.INTEGER, allowNull: false },
      account: { type: Sequelize.STRING(255), allowNull: false },
      contactId: { type: Sequelize.INTEGER, allowNull: false },
      codeHash: { type: Sequelize.STRING(64), allowNull: false },
      attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      expiresAt: { type: Sequelize.DATE, allowNull: false },
      usedAt: { type: Sequelize.DATE, allowNull: true },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('AgentConfirmCodes', ['deviceId', 'account'], { name: 'agent_confirm_codes_device_account' });
    await queryInterface.addIndex('AgentConfirmCodes', ['contactId', 'createdAt'], { name: 'agent_confirm_codes_contact' });
  },
  down: async (queryInterface, Sequelize) => {
    await queryInterface.dropTable('AgentConfirmCodes').catch(() => {});
    const links = await queryInterface.describeTable('AgentUserLinks').catch(() => ({}));
    for (const name of Object.keys(COLUMNS(Sequelize))) {
      if (links[name]) await queryInterface.removeColumn('AgentUserLinks', name); // eslint-disable-line no-await-in-loop
    }
  },
};
