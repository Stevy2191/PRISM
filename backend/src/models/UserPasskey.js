const { DataTypes, Model } = require('sequelize');

// One passkey: the public half only. The private half never leaves the
// person's device or password manager.
module.exports = (sequelize) => {
  class UserPasskey extends Model {}
  UserPasskey.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      name: { type: DataTypes.STRING(100), allowNull: false },
      credentialHash: { type: DataTypes.CHAR(64), allowNull: false, unique: true },
      credentialId: { type: DataTypes.TEXT, allowNull: false },
      publicKey: { type: DataTypes.TEXT, allowNull: false }, // base64url
      counter: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
      transports: { type: DataTypes.JSON, allowNull: true },
      lastUsedAt: { type: DataTypes.DATE, allowNull: true },
    },
    { sequelize, modelName: 'UserPasskey', tableName: 'UserPasskeys', timestamps: true, updatedAt: false }
  );
  return UserPasskey;
};
