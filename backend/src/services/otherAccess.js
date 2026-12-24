// Ways into PRISM as someone that don't need their password: their API keys
// and the Claude connections they allowed. They end when an administrator sets
// a new password, and when the person asks for it while changing their own.
const {
  ApiKey, OAuthConnection, OAuthRequest,
} = require('../models');
const { writeAudit } = require('../middleware/audit');
const { revokeConnection } = require('./oauth/grants');

async function countOtherAccess(userId) {
  const [apiKeys, claudeConnections] = await Promise.all([
    ApiKey.count({ where: { userId } }),
    OAuthConnection.count({ where: { userId, revokedAt: null } }),
  ]);
  return { apiKeys, claudeConnections };
}

async function endOtherAccess(req, userId) {
  // First the sign-ins Claude is still finishing, or one could connect after.
  await OAuthRequest.update({ usedAt: new Date() }, { where: { userId, usedAt: null } });
  const [apiKeys, connections] = await Promise.all([
    ApiKey.findAll({ where: { userId } }),
    OAuthConnection.findAll({ where: { userId, revokedAt: null } }),
  ]);
  for (const apiKey of apiKeys) {
    // eslint-disable-next-line no-await-in-loop
    await apiKey.destroy();
    // eslint-disable-next-line no-await-in-loop
    await writeAudit(req, 'apikey.delete', 'ApiKey', apiKey.id, { name: apiKey.name, reason: 'password' });
  }
  for (const connection of connections) {
    // eslint-disable-next-line no-await-in-loop
    await revokeConnection(connection, 'password', req);
  }
}

module.exports = { countOtherAccess, endOtherAccess };
