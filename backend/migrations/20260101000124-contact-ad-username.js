'use strict';

// A contact's Active Directory user name (sAMAccountName), filled in by the
// directory sync. A proven Windows sign-in is matched on it, so it works when
// the sign-in name and the email address differ.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('Contacts');
    if (!cols.adUsername) await queryInterface.addColumn('Contacts', 'adUsername', { type: Sequelize.STRING(255), allowNull: true });
    const indexes = await queryInterface.showIndex('Contacts');
    if (!indexes.some((i) => i.name === 'contacts_ad_username')) await queryInterface.addIndex('Contacts', ['adUsername'], { name: 'contacts_ad_username' });
  },
  down: async (queryInterface) => {
    const cols = await queryInterface.describeTable('Contacts');
    if (!cols.adUsername) return;
    await queryInterface.removeIndex('Contacts', 'contacts_ad_username').catch(() => {});
    await queryInterface.removeColumn('Contacts', 'adUsername');
  },
};
