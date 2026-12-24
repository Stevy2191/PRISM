const { DataTypes, Model } = require('sequelize');

// A one-time code emailed to someone so the Help desk app on a computer can
// show their tickets (migration 123, services/agent/trayConfirm).
module.exports = (sequelize) => {
  class AgentConfirmCode extends Model {}

  AgentConfirmCode.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      deviceId: { type: DataTypes.INTEGER, allowNull: false },
      account: { type: DataTypes.STRING(255), allowNull: false },
      contactId: { type: DataTypes.INTEGER, allowNull: false },
      codeHash: { type: DataTypes.STRING(64), allowNull: false },
      attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
      usedAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      sequelize, modelName: 'AgentConfirmCode', tableName: 'AgentConfirmCodes', timestamps: true,
    }
  );

  return AgentConfirmCode;
};
