'use strict';

// Who can sign in with Active Directory (services/directoryAccess): the
// people and groups on the list, the group members waiting for an
// administrator's approval, and the notification about them.

const TYPE = 'account_waiting';
const tableNames = async (qi) => (await qi.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));

async function enumValues(qi) {
  const [rows] = await qi.sequelize.query("SHOW COLUMNS FROM `Notifications` LIKE 'type'");
  const type = rows && rows[0] ? String(rows[0].Type) : '';
  return [...type.matchAll(/'([^']*)'/g)].map((m) => m[1]);
}
async function setEnum(qi, values) {
  await qi.sequelize.query(`ALTER TABLE \`Notifications\` MODIFY \`type\` ENUM(${values.map((v) => `'${v}'`).join(',')}) NOT NULL`);
}

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const tables = await tableNames(queryInterface);
    const id = { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true };
    const guid = { type: Sequelize.CHAR(32), allowNull: false, unique: true };
    if (!tables.includes('DirectoryAllowed')) {
      await queryInterface.createTable('DirectoryAllowed', {
        id,
        kind: { type: Sequelize.ENUM('person', 'group'), allowNull: false },
        guid,
        name: { type: Sequelize.STRING(255), allowNull: false },
        userId: {
          type: Sequelize.INTEGER, allowNull: true, references: { model: 'Users', key: 'id' }, onDelete: 'CASCADE', onUpdate: 'CASCADE',
        },
        createdAt: { type: Sequelize.DATE, allowNull: false },
      });
    }
    if (!tables.includes('DirectoryRequests')) {
      await queryInterface.createTable('DirectoryRequests', {
        id,
        guid,
        username: { type: Sequelize.STRING(255), allowNull: false },
        displayName: { type: Sequelize.STRING(255), allowNull: false },
        email: { type: Sequelize.STRING(255), allowNull: true },
        declinedAt: { type: Sequelize.DATE, allowNull: true },
        createdAt: { type: Sequelize.DATE, allowNull: false },
      });
    }
    const values = await enumValues(queryInterface);
    if (!values.includes(TYPE)) await setEnum(queryInterface, [...values, TYPE]);
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query('DELETE FROM Notifications WHERE type = ?', { replacements: [TYPE] });
    const values = await enumValues(queryInterface);
    if (values.includes(TYPE)) await setEnum(queryInterface, values.filter((v) => v !== TYPE));
    const tables = await tableNames(queryInterface);
    for (const table of ['DirectoryRequests', 'DirectoryAllowed']) {
      if (tables.includes(table)) await queryInterface.dropTable(table); // eslint-disable-line no-await-in-loop
    }
    await queryInterface.sequelize.query("DELETE FROM SystemSettings WHERE `key` = 'ldap.listInUse'");
  },
};
