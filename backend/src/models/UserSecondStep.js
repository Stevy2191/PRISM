const { DataTypes, Model } = require('sequelize');

// A person's authenticator app, and the lock after too many wrong codes
// (services/secondStep). Never sent to a browser.
module.exports = (sequelize) => {
  class UserSecondStep extends Model {}
  UserSecondStep.init(
    {
      userId: { type: DataTypes.INTEGER, primaryKey: true },
      totpSecret: { type: DataTypes.TEXT, allowNull: true }, // encrypted (utils/tokenCrypto)
      totpAddedAt: { type: DataTypes.DATE, allowNull: true },
      // The 30-second step of the last code used: a code works once.
      totpLastStep: { type: DataTypes.BIGINT, allowNull: true },
      failedCodes: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      lockedUntil: { type: DataTypes.DATE, allowNull: true },
    },
    { sequelize, modelName: 'UserSecondStep', tableName: 'UserSecondSteps', timestamps: false }
  );
  return UserSecondStep;
};
