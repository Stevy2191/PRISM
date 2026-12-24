const { DataTypes, Model } = require('sequelize');

// An email in the inbox that PRISM has started on and not yet finished with
// (services/inboundEmailService.js). The row goes when the email leaves the
// inbox, so the table holds only what is in progress or stuck.
module.exports = (sequelize) => {
  class InboundEmailAttempt extends Model {}

  InboundEmailAttempt.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      // SHA-256 of the mailbox and the message's place in it.
      messageKey: { type: DataTypes.STRING(64), allowNull: false, unique: true },
      attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      // Set once its ticket or comment exists: it is never handled again.
      filedAt: { type: DataTypes.DATE, allowNull: true },
    },
    { sequelize, modelName: 'InboundEmailAttempt', tableName: 'InboundEmailAttempts', timestamps: true }
  );

  return InboundEmailAttempt;
};
