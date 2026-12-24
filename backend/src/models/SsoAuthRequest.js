const { DataTypes, Model } = require('sequelize');

// One in-flight SSO login. Rows are single-use (consumedAt) and expiring. The
// browser that started it has the state in its session (ssoController); the
// row holds the rest, because SAML's answer is a cross-site POST, which the
// browser sends without the session cookie.
module.exports = (sequelize) => {
  class SsoAuthRequest extends Model {
    isUsable(now = new Date()) {
      return !this.consumedAt && this.expiresAt > now;
    }
  }

  SsoAuthRequest.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      state: { type: DataTypes.STRING(128), allowNull: false, unique: true },
      providerId: { type: DataTypes.INTEGER, allowNull: false },
      nonce: { type: DataTypes.STRING(128), allowNull: true },
      codeVerifier: { type: DataTypes.STRING(255), allowNull: true },
      returnTo: { type: DataTypes.STRING(500), allowNull: true },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
      // SAML: who signed in, until their browser comes back for the session.
      userId: { type: DataTypes.INTEGER, allowNull: true },
      consumedAt: { type: DataTypes.DATE, allowNull: true },
    },
    { sequelize, modelName: 'SsoAuthRequest', tableName: 'SsoAuthRequests', timestamps: true }
  );

  return SsoAuthRequest;
};
