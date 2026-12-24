const { DataTypes, Model } = require('sequelize');

// One-use codes for when the second step is lost. Only a keyed hash is kept.
module.exports = (sequelize) => {
  class UserRecoveryCode extends Model {}
  UserRecoveryCode.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      codeHash: { type: DataTypes.CHAR(64), allowNull: false },
      usedAt: { type: DataTypes.DATE, allowNull: true },
    },
    { sequelize, modelName: 'UserRecoveryCode', tableName: 'UserRecoveryCodes', timestamps: false }
  );
  return UserRecoveryCode;
};
