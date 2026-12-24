const { DataTypes, Model } = require('sequelize');

// A member of an allowed group who has signed in and waits for an
// administrator's approval, or was declined. Approving removes the row.
module.exports = (sequelize) => {
  class DirectoryRequest extends Model {}

  DirectoryRequest.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      guid: { type: DataTypes.CHAR(32), allowNull: false, unique: true },
      username: { type: DataTypes.STRING(255), allowNull: false },
      displayName: { type: DataTypes.STRING(255), allowNull: false },
      email: { type: DataTypes.STRING(255), allowNull: true },
      declinedAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      sequelize, modelName: 'DirectoryRequest', tableName: 'DirectoryRequests', timestamps: true, updatedAt: false,
    }
  );

  return DirectoryRequest;
};
