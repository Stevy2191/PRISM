const { ApiKey, User, SystemSettings } = require('../models');
const { ApiError, asyncHandler } = require('../middleware/error');
const { writeAudit } = require('../middleware/audit');
const { assertCanManageAccount } = require('../services/ownership');
const { newApiKey } = require('../services/apiKeys');
const { cleanScopes, cleanAddresses } = require('../services/apiKeyScopes');

// How long an API key can last, in days. Every new one ends.
const LIFETIMES = [30, 90, 365];
const MAX_DAYS_KEY = 'apikeys.maxDays';

async function maxDays() {
  const row = await SystemSettings.findOne({ where: { key: MAX_DAYS_KEY } });
  const days = Number(row?.value);
  return LIFETIMES.includes(days) ? days : Math.max(...LIFETIMES);
}

// GET /apikeys — everyone's
const list = asyncHandler(async (req, res) => {
  const keys = await ApiKey.findAll({
    include: [{ model: User, as: 'user', attributes: ['id', 'displayName', 'username'] }],
    order: [['createdAt', 'DESC']],
  });
  res.json({ apiKeys: keys, maxDays: await maxDays(), lifetimes: LIFETIMES });
});

// POST /apikeys — makes a key, returns it once, stores its hash
// Body: { name, days, scopes: { tickets: 'read', … }, allowedIps: '10.0.4.12, …' }
const create = asyncHandler(async (req, res) => {
  const {
    name, days, scopes, allowedIps,
  } = req.body || {};
  if (typeof name !== 'string' || !name.trim()) {
    throw new ApiError(400, 'API key name is required', 'VALIDATION_ERROR');
  }
  const longest = await maxDays();
  if (!LIFETIMES.includes(days) || days > longest) {
    throw new ApiError(400, `Choose how long this API key lasts, up to ${longest} days`, 'VALIDATION_ERROR');
  }

  // prism_<32 random bytes in hex>, stored only as its SHA-256 (services/apiKeys).
  const { plaintext, prefix, lookupHash } = newApiKey();

  const apiKey = await ApiKey.create({
    name: name.trim(),
    lookupHash,
    prefix,
    userId: req.user.id,
    expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
    scopes: cleanScopes(scopes),
    allowedIps: cleanAddresses(allowedIps),
  });
  await writeAudit(req, 'apikey.create', 'ApiKey', apiKey.id, {
    name: apiKey.name, scopes: apiKey.scopes, allowedIps: apiKey.allowedIps, days,
  });

  // Plaintext returned exactly once.
  res.status(201).json({ apiKey, key: plaintext });
});

// PUT /apikeys/policy — Body: { maxDays }. For new keys; the others keep their end date.
const setPolicy = asyncHandler(async (req, res) => {
  const days = req.body?.maxDays;
  if (!LIFETIMES.includes(days)) throw new ApiError(400, 'Choose 30 days, 90 days or 1 year', 'VALIDATION_ERROR');
  await SystemSettings.upsert({ key: MAX_DAYS_KEY, value: String(days), updatedById: req.user.id });
  await writeAudit(req, 'apikey.policy', 'SystemSettings', null, { maxDays: days });
  res.json({ maxDays: days });
});

// DELETE /apikeys/:id
const remove = asyncHandler(async (req, res) => {
  const apiKey = await ApiKey.findByPk(req.params.id);
  if (!apiKey) throw new ApiError(404, 'API key not found', 'NOT_FOUND');
  // Someone else's key belongs to their account: an administrator's only an
  // Owner may revoke (Owner review L2).
  if (apiKey.userId !== req.user.id) {
    const keyOwner = await User.findByPk(apiKey.userId);
    if (keyOwner) await assertCanManageAccount(req.user, keyOwner);
  }
  await apiKey.destroy();
  await writeAudit(req, 'apikey.delete', 'ApiKey', apiKey.id, { name: apiKey.name });
  res.json({ ok: true });
});

module.exports = {
  list, create, setPolicy, remove,
};
