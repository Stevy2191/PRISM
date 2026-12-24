'use strict';

// Tells administrators when the nightly backup fails (services/backup).

const TYPE = 'backup_failed';

async function enumValues(qi) {
  const [rows] = await qi.sequelize.query("SHOW COLUMNS FROM `Notifications` LIKE 'type'");
  return [...String(rows[0].Type).matchAll(/'([^']*)'/g)].map((m) => m[1]);
}
async function setEnum(qi, values) {
  await qi.sequelize.query(`ALTER TABLE \`Notifications\` MODIFY \`type\` ENUM(${values.map((v) => `'${v}'`).join(',')}) NOT NULL`);
}

module.exports = {
  up: async (queryInterface) => {
    const values = await enumValues(queryInterface);
    if (!values.includes(TYPE)) await setEnum(queryInterface, [...values, TYPE]);
  },
  down: async (queryInterface) => {
    await queryInterface.sequelize.query(`DELETE FROM Notifications WHERE type = '${TYPE}'`);
    await setEnum(queryInterface, (await enumValues(queryInterface)).filter((v) => v !== TYPE));
  },
};
