// Who can sign in with Active Directory (services/directoryAccess): the list
// in Settings › Directory (Owner), and approving group members in
// Settings › Users.
const { ApiError, asyncHandler } = require('../middleware/error');
const { isConfigured } = require('../config/ldap');
const { parseRecordId } = require('../services/permissionService');
const directory = require('../services/directoryAccess');

const idOf = (req) => {
  const id = parseRecordId(req.params.id);
  if (!id) throw new ApiError(404, 'Not found', 'NOT_FOUND');
  return id;
};
const fromDirectory = (work) => work.catch((err) => {
  if (err instanceof ApiError) throw err;
  console.error('[directory]', err.message);
  throw new ApiError(502, 'Unable to reach the directory server', 'LDAP_ERROR');
});
const answer = async (res) => res.json({ configured: await isConfigured(), ...(await directory.view()) });

const get = asyncHandler((req, res) => answer(res));
const groupSizes = asyncHandler(async (req, res) => {
  res.json({ sizes: await fromDirectory(directory.groupSizes()) });
});
// GET /settings/directory-access/search?q=
const search = asyncHandler(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 2 || q.length > 100) throw new ApiError(400, 'Type at least 2 letters', 'VALIDATION_ERROR');
  if (!(await isConfigured())) throw new ApiError(400, 'Connect Active Directory first', 'LDAP_NOT_CONFIGURED');
  res.json({ results: await fromDirectory(directory.search(q)) });
});
// Body: { items: [{ guid, roleId?, departmentId? }] }
const add = asyncHandler(async (req, res) => {
  await directory.add(req, req.body?.items);
  await answer(res);
});
const remove = asyncHandler(async (req, res) => {
  await directory.remove(req, idOf(req));
  await answer(res);
});

const listWaiting = asyncHandler(async (req, res) => res.json({ waiting: await directory.listWaiting() }));
// Body: { roleId, departmentId? }
const approve = asyncHandler(async (req, res) => {
  const { user, emailed } = await directory.approve(req, idOf(req), req.body || {});
  res.status(201).json({ user: { id: user.id, displayName: user.displayName }, emailed });
});
const decline = asyncHandler(async (req, res) => {
  await directory.decline(req, idOf(req));
  res.json({ ok: true });
});

module.exports = {
  get, groupSizes, search, add, remove, listWaiting, approve, decline,
};
