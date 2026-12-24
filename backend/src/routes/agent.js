// The PRISM agent's API (8a), mounted at /api/v1/agent. Not behind the staff
// guard: agents have no session. Enrollment is authenticated by the
// enrollment key; every other route by the device's request signature
// (middleware/agentAuth, task 3).
const path = require('path');
const express = require('express');
const { asyncHandler } = require('../middleware/error');
const {
  agentEnrollLimiter, agentHeartbeatLimiter, agentInventoryLimiter, agentTrayTicketLimiter, agentReadLimiter, agentDownloadLimiter, agentTrayFileLimiter, agentTrayFileIpLimiter, agentTrayReplyLimiter,
  agentConfirmSendLimiter, agentConfirmCheckLimiter, agentWindowsSignInLimiter,
} = require('../middleware/rateLimit');
const { verifyFileSignature, enforceMaxAttachmentSize, scanUpload } = require('../middleware/upload');
const { receiveTrayFile, saveTrayAttachment, MAX_BYTES } = require('../services/agent/trayAttachments');
const { agentAuth, agentAuthenticate } = require('../middleware/agentAuth');
const { applyInventory } = require('../services/agent/inventory');
const { ApiError } = require('../middleware/error');
const { enroll, INTERVALS } = require('../services/agent/enrollment');
const { whoami, raiseTrayTicket } = require('../services/agent/trayTickets');
const trayHome = require('../services/agent/trayHome');
const { startCode, checkCode } = require('../services/agent/trayConfirm');
const { confirmByWindows } = require('../services/agent/windowsSignIn');
const {
  updateKey, updateFor, latestPackage, formatOf, validFormat,
} = require('../services/agent/updates');

const router = express.Router();

// POST /agent/v1/enroll
router.post('/v1/enroll', agentEnrollLimiter, asyncHandler(async (req, res) => {
  const { device } = await enroll(req.body, req);
  res.status(201).json({
    deviceId: device.id,
    // The install's update-signing public key: the agent installs only
    // builds signed with it (task 6).
    updatePublicKey: (await updateKey()).publicKeyB64,
    intervals: INTERVALS,
  });
}));

// POST /agent/v1/heartbeat { agentVersion, signedInUser?, packageFormat? } → { update, scan }
// "I'm here": sets last seen and the running version. `update` says whether
// a newer signed build is waiting (task 6); `scan`, that staff asked for a
// fresh inventory (Scan now), which the agent then sends at once.
router.post('/v1/heartbeat', agentAuthenticate, agentHeartbeatLimiter, asyncHandler(async (req, res) => {
  const { agentVersion, signedInUser, packageFormat } = req.body || {};
  if (typeof agentVersion !== 'string' || !/^[0-9A-Za-z.+-]{1,50}$/.test(agentVersion)) {
    throw new ApiError(400, 'agentVersion is not valid', 'VALIDATION_ERROR');
  }
  const changes = { lastSeenAt: new Date(), agentVersion };
  // The package format it installs (8c): kept current, so a computer moved
  // to another distribution, or an agent updated from before 8c, says so.
  // One that isn't this platform's is ignored, not trusted.
  if (validFormat(req.device.platform, packageFormat)) changes.packageFormat = packageFormat;
  const account = signedInUser && typeof signedInUser.account === 'string' ? signedInUser.account.trim().slice(0, 255) : null;
  if (account !== null) changes.inventory = { ...(req.device.inventory || {}), signedInUser: { account } };
  await req.device.update(changes);
  // A package problem (missing, altered) never fails the heartbeat: the
  // agent just isn't offered an update, and GET /v1/update says why.
  let update = null;
  try {
    update = await updateFor(req.device);
  } catch (err) {
    if (err.status !== 404) throw err;
  }
  res.json({ update, scan: !!req.device.scanRequestedAt });
}));

// POST /agent/v1/inventory → { changedFields, software: { added, removed } }
// The computer's hardware, OS, network, software and signed-in user, into
// its Asset (services/agent/inventory). Up to 1 MB: a long software list.
router.post('/v1/inventory', agentAuth({ maxBody: 1024 * 1024 }), agentInventoryLimiter, asyncHandler(async (req, res) => {
  res.json(await applyInventory(req.device, req.body));
}));

// GET /agent/v1/tray/whoami?account=&upn= → { name, company, department,
// computer, helpdesk: { name, email, portalUrl } }. Fills the tray's form.
// The agent's service passes the account the tray's pipe token belongs to.
router.get('/v1/tray/whoami', agentAuthenticate, agentReadLimiter, asyncHandler(async (req, res) => {
  res.json(await whoami(req.device, req.query));
}));

// GET /agent/v1/tray/home?account=&upn= → { matched, notices, tickets }
// The window's home and the tray's menu: help-desk notices for this
// computer's company and the signed-in person's tickets from this computer.
router.get('/v1/tray/home', agentAuthenticate, agentReadLimiter, asyncHandler(async (req, res) => {
  res.json(await trayHome.home(req.device, req.query));
}));

// GET /agent/v1/tray/tickets/:id?account=&upn= → { ticket, messages }
router.get('/v1/tray/tickets/:id', agentAuthenticate, agentReadLimiter, asyncHandler(async (req, res) => {
  res.json(await trayHome.ticketView(req.device, req.query, req.params.id));
}));

// POST /agent/v1/tray/tickets/:id/reply { account, upn?, body } → { id }
router.post('/v1/tray/tickets/:id/reply', agentAuthenticate, agentTrayReplyLimiter, asyncHandler(async (req, res) => {
  res.status(201).json(await trayHome.reply(req.device, req.body, req.params.id));
}));

// POST /agent/v1/tray/confirm { account, email } → { sent: true }, whether or
// not the address is on file. Then /confirm/check { account, code }.
router.post('/v1/tray/confirm', agentAuthenticate, agentConfirmSendLimiter, asyncHandler(async (req, res) => {
  res.status(202).json(startCode(req.device, req.body));
}));
router.post('/v1/tray/confirm/check', agentAuthenticate, agentConfirmCheckLimiter, asyncHandler(async (req, res) => {
  res.json(await checkCode(req.device, req.body));
}));

// POST /agent/v1/tray/windows { account, ticket } → { confirmed: true }. The
// ticket is a Kerberos one for PRISM (services/agent/windowsSignIn).
router.post('/v1/tray/windows', agentAuthenticate, agentWindowsSignInLimiter, asyncHandler(async (req, res) => {
  res.json(await confirmByWindows(req.device, req.body));
}));

// POST /agent/v1/tray/tickets { account, upn?, subject, description, snapshot }
// → { ticketId, number, replyTo }
router.post('/v1/tray/tickets', agentAuthenticate, agentTrayTicketLimiter, asyncHandler(async (req, res) => {
  res.status(201).json(await raiseTrayTicket(req.device, req.body, req));
}));

// POST /agent/v1/tray/tickets/:id/attachments?name=&type= (raw bytes,
// application/octet-stream) → { id, name, size }. A file or screenshot for a
// ticket this device just raised (services/agent/trayAttachments), through
// the same checks as every ticket attachment. The body is the signed bytes.
const rawFile = express.raw({ type: 'application/octet-stream', limit: MAX_BYTES });
const keepRaw = (req, res, next) => { if (Buffer.isBuffer(req.body)) req.rawBody = req.body; next(); };
// Nothing is read from a request that can't be an agent's: the signature
// headers must be there, and the timestamp fresh (agentAuth checks them all
// again, and the signature, once the body is in).
const looksSigned = (req, res, next) => {
  const ts = Number(req.get('X-Prism-Timestamp'));
  const ok = /^\d{1,12}$/.test(req.get('X-Prism-Device') || '') && req.get('X-Prism-Signature') && req.get('X-Prism-Nonce')
    && Number.isFinite(ts) && Math.abs(Date.now() / 1000 - ts) <= 300;
  if (!ok) return next(new ApiError(401, 'This request is not signed', 'AGENT_UNAUTHORIZED'));
  return next();
};
router.post(
  '/v1/tray/tickets/:id/attachments',
  agentTrayFileIpLimiter, looksSigned, rawFile, keepRaw, agentAuth({ maxBody: MAX_BYTES }), agentTrayFileLimiter,
  receiveTrayFile, verifyFileSignature, enforceMaxAttachmentSize, scanUpload('Ticket'),
  asyncHandler(async (req, res) => { res.status(201).json(await saveTrayAttachment(req)); }),
);

// GET /agent/v1/update → { version, sha256, size, signature }, or 204 when
// this device's agent is up to date. The signature is Ed25519, with the
// install's update key, over "platform|arch|version|sha256". The platform
// and arch are the device's own, as enrolled.
router.get('/v1/update', agentAuthenticate, agentReadLimiter, asyncHandler(async (req, res) => {
  const update = await updateFor(req.device);
  if (!update) return res.status(204).end();
  return res.json(update);
}));

// GET /agent/v1/update/download → the package's bytes (signed request: no
// package is public). The agent checks the sha256 and the signature from
// GET /v1/update before installing.
router.get('/v1/update/download', agentAuthenticate, agentDownloadLimiter, asyncHandler(async (req, res) => {
  const pkg = latestPackage(req.device.platform, req.device.arch, formatOf(req.device));
  if (!pkg) throw new ApiError(404, 'The agent package is not available', 'NOT_FOUND');
  res.set('X-Prism-Version', pkg.version);
  res.set('X-Prism-Sha256', pkg.sha256);
  await new Promise((resolve, reject) => {
    res.sendFile(pkg.file, {
      dotfiles: 'deny', headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${path.basename(pkg.file)}"` },
    }, (err) => (err && !res.headersSent ? reject(err) : resolve()));
  });
}));

module.exports = router;
