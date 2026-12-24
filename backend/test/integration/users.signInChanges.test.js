const { resetData, closeDb, models } = require('./helpers');
const {
  API, expectOk, makeWorld, makeTech, makeManager, makeStaff, makeCompany, setCompanyAccess,
} = require('./fixtures');

// Who may change how someone else signs in: only a person who already has
// all the access that account has.

const { User } = models;
const PASSWORD = 'Correct-Horse-Battery-9';

let w;
let mgr;
let staff;
const a = () => w.admin.agent;
const allow = async (user, permissionKey) => expectOk(await a().post(`${API}/users/${user.user.id}/overrides`).send({ permissionKey, granted: true }), 201);
const patch = (by, target, body) => by.agent.patch(`${API}/users/${target.user.id}`).send(body);
const refused = (res, what) => expect({ status: res.status, body: res.body }).toEqual({
  status: 403, body: { error: true, message: `${what} needs an administrator, because this person has access you don't`, code: 'MORE_ACCESS' },
});

beforeEach(async () => {
  await resetData();
  w = await makeWorld();
  mgr = await makeManager('mgr', w.deptA.id);
  staff = await makeStaff('staff', w.deptA.id);
});
afterAll(closeDb);

it('a manager changes the sign-in of their own department\'s staff', async () => {
  expectOk(await patch(mgr, staff, { password: PASSWORD, username: 'staff2', email: 'staff2@prism.example' }));
  expectOk(await mgr.agent.delete(`${API}/users/${staff.user.id}/second-step`));
});

it('each part of the sign-in is refused for someone with more access, and nothing is saved', async () => {
  const tech = await makeTech('tech', w.deptA.id);
  const before = await User.findByPk(tech.user.id);
  refused(await patch(mgr, tech, { password: PASSWORD }), 'Resetting this password');
  refused(await patch(mgr, tech, { username: 'other' }), 'Changing this username');
  refused(await patch(mgr, tech, { email: 'mine@example.net' }), 'Changing this email address');
  refused(await mgr.agent.delete(`${API}/users/${tech.user.id}/second-step`), 'Resetting this second step');
  const after = await User.findByPk(tech.user.id);
  expect([after.passwordHash, after.username, after.email]).toEqual([before.passwordHash, before.username, before.email]);
  // The rest of the profile, and the same values sent back, are fine.
  expectOk(await patch(mgr, tech, { jobTitle: 'Engineer', username: before.username, email: before.email }));
});

it('one extra permission is enough to refuse', async () => {
  await allow(staff, 'people.manage_roles');
  refused(await patch(mgr, staff, { password: PASSWORD }), 'Resetting this password');
});

it('another department\'s staff need someone who reaches that department', async () => {
  const other = await makeStaff('other', w.deptB.id);
  refused(await patch(mgr, other, { password: PASSWORD }), 'Resetting this password');
  const wide = await makeTech('wide', w.deptA.id);
  await allow(wide, 'people.edit_users');
  await allow(wide, 'reports.view_all');
  expectOk(await patch(wide, other, { password: PASSWORD }));
});

it('someone limited to some companies can\'t reset a person who reaches others', async () => {
  const company = await makeCompany(w.admin, { name: 'Acme' });
  await setCompanyAccess(w.admin, mgr.user.id, { all: false, allCompanies: false, companyIds: [company.id] });
  refused(await patch(mgr, staff, { password: PASSWORD }), 'Resetting this password');
  await setCompanyAccess(w.admin, staff.user.id, { all: false, allCompanies: false, companyIds: [company.id] });
  expectOk(await patch(mgr, staff, { password: PASSWORD }));
});

it('an administrator resets anyone who isn\'t one', async () => {
  const tech = await makeTech('tech', w.deptB.id);
  expectOk(await patch(w.admin, tech, { password: PASSWORD }));
});

it('nobody but an administrator moves themselves to another department', async () => {
  const res = await patch(mgr, mgr, { departmentId: w.deptB.id });
  expect([res.status, res.body.message]).toEqual([403, 'Changing your own department needs an administrator']);
  expectOk(await patch(mgr, mgr, { departmentId: w.deptA.id, jobTitle: 'Manager' }));
  expectOk(await patch(w.admin, w.admin, { departmentId: w.deptB.id }));
});
