const { ApiError, asyncHandler } = require('../middleware/error');
const { writeAudit } = require('../middleware/audit');
const { baseUrl } = require('../services/agent/installLinks');
const windows = require('../services/agent/windowsSignIn');

const hostOf = (req) => new URL(baseUrl(req)).hostname.toLowerCase();

// GET /settings/windows-sign-in
const get = asyncHandler(async (req, res) => { res.json(await windows.status(hostOf(req))); });

// PUT /settings/windows-sign-in { keyFile: base64 }
const put = asyncHandler(async (req, res) => {
  if (!req.body || !req.body.keyFile) throw new ApiError(400, 'Choose the key file', 'VALIDATION_ERROR');
  const info = await windows.saveKeyFile(req.body.keyFile, hostOf(req), req.user.id);
  await writeAudit(req, 'settings.windows_sign_in_key', 'SystemSettings', null, { serviceName: info.serviceName, realm: info.realm });
  res.json(await windows.status(hostOf(req)));
});

// DELETE /settings/windows-sign-in: turns it off.
const remove = asyncHandler(async (req, res) => {
  await windows.removeKeyFile();
  await writeAudit(req, 'settings.windows_sign_in_remove', 'SystemSettings', null, {});
  res.json(await windows.status(hostOf(req)));
});

// POST /settings/windows-sign-in/test → { success, message, account? }
const test = asyncHandler(async (req, res) => { res.json(await windows.test()); });

module.exports = { get, put, remove, test };
