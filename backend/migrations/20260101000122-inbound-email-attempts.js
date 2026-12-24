'use strict';

// Inbound email: remembers which emails PRISM has started on, so one that
// can't be finished is set aside instead of being handled again, and the
// administrators' notification about it.

const TYPE = 'email_failed';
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
    if (!(await tableNames(queryInterface)).includes('InboundEmailAttempts')) {
      await queryInterface.createTable('InboundEmailAttempts', {
        id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
        messageKey: { type: Sequelize.STRING(64), allowNull: false, unique: true },
        attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        filedAt: { type: Sequelize.DATE, allowNull: true },
        createdAt: { type: Sequelize.DATE, allowNull: false },
        updatedAt: { type: Sequelize.DATE, allowNull: false },
      });
    }
    const values = await enumValues(queryInterface);
    if (!values.includes(TYPE)) await setEnum(queryInterface, [...values, TYPE]);
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query('DELETE FROM Notifications WHERE type = ?', { replacements: [TYPE] });
    const values = await enumValues(queryInterface);
    if (values.includes(TYPE)) await setEnum(queryInterface, values.filter((v) => v !== TYPE));
    if ((await tableNames(queryInterface)).includes('InboundEmailAttempts')) await queryInterface.dropTable('InboundEmailAttempts');
  },
};
