const { DataTypes, Model } = require('sequelize');

// A person or group that can sign in with Active Directory
// (services/directoryAccess). guid: the directory's own id (objectGUID, hex),
// which survives renames and moves. userId: a person's PRISM account.
module.exports = (sequelize) => {
  class DirectoryAllowed extends Model {}

  DirectoryAllowed.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      kind: { type: DataTypes.ENUM('person', 'group'), allowNull: false },
      guid: { type: DataTypes.CHAR(32), allowNull: false, unique: true },
      name: { type: DataTypes.STRING(255), allowNull: false },
      userId: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      sequelize, modelName: 'DirectoryAllowed', tableName: 'DirectoryAllowed', timestamps: true, updatedAt: false,
    }
  );

  return DirectoryAllowed;
};
