const {
  resetData, closeDb, models, roleIdByName, ROLE,
} = require('./helpers');
const {
  API, expectOk, makeWorld, makeStaff, makeManager, makeTech, makeTicket, makeProject, makeContact,
} = require('./fixtures');
const { invalidateAllPermissions } = require('../../src/services/permissionService');

// A department role applies in the department it was given for, which can be
// another one than the person's own: single records, lists, reports,
// dashboards, timesheets and who may hand such a role out.

let w;
let boss; // in the Service Desk (A), Department Manager for Facilities (B)
let here;
let there;
let managerRole;
const ids = (rows) => rows.map((r) => r.id);
const giveRole = (user, departmentId, agent = w.admin.agent) => agent.post(`${API}/users/${user.id}/roles`).send({ roleId: managerRole, departmentId });
const dropRole = (user, departmentId) => w.admin.agent.delete(`${API}/users/${user.id}/roles/${managerRole}`).query({ departmentId });

beforeEach(async () => {
  await resetData();
  invalidateAllPermissions();
  w = await makeWorld();
  managerRole = await roleIdByName(ROLE.DEPARTMENT_MANAGER);
  boss = await makeManager('boss', w.deptA.id);
  expectOk(await giveRole(boss.user, w.deptB.id), 201);
  await models.UserRole.destroy({ where: { userId: boss.user.id, departmentId: null } });
  await dropRole(boss.user, w.deptA.id);
  invalidateAllPermissions();
  here = await makeTicket(w.admin.agent, { title: 'Here', contactId: w.contact.id, departmentId: w.deptA.id });
  there = await makeTicket(w.admin.agent, { title: 'There', contactId: w.contact.id, departmentId: w.deptB.id });
});
afterAll(closeDb);

it('opens, lists and edits the tickets of that department, not of their own', async () => {
  expectOk(await boss.agent.get(`${API}/tickets/${there.id}`));
  expect((await boss.agent.get(`${API}/tickets/${here.id}`)).status).toBe(403);
  expect(ids(expectOk(await boss.agent.get(`${API}/tickets`)).tickets)).toEqual([there.id]);
  expect((await boss.agent.patch(`${API}/tickets/${there.id}`).send({ priority: 'low' })).status).toBe(200);
  expect((await boss.agent.patch(`${API}/tickets/${here.id}`).send({ priority: 'low' })).status).toBe(403);
});

it('works the same for projects, contacts and people', async () => {
  const mine = await makeProject(w.admin.agent, { name: 'P-A', ownerDepartmentId: w.deptA.id });
  const theirs = await makeProject(w.admin.agent, { name: 'P-B', ownerDepartmentId: w.deptB.id });
  expect(ids(expectOk(await boss.agent.get(`${API}/projects`)).projects)).toEqual([theirs.id]);
  expect((await boss.agent.get(`${API}/projects/${mine.id}`)).status).toBe(403);
  expect((await boss.agent.patch(`${API}/projects/${theirs.id}`).send({ name: 'P-B2' })).status).toBe(200);

  const contact = await makeContact(w.admin, { departmentId: w.deptB.id });
  expect(ids(expectOk(await boss.agent.get(`${API}/contacts`)).contacts)).toEqual([contact.id]);
  expectOk(await boss.agent.get(`${API}/contacts/${contact.id}`));
  expect((await boss.agent.get(`${API}/contacts/${w.contact.id}`)).status).toBe(403);
  const move = (departmentId) => boss.agent.patch(`${API}/contacts/${contact.id}/department`).send({ departmentId });
  expect((await move(w.deptA.id)).status).toBe(403);
  expect((await move(w.deptB.id)).status).toBe(200);
  expect(expectOk(await boss.agent.get(`${API}/auth/me/permissions`)).contactDepartmentIds).toEqual([w.deptB.id]);

  const colleague = await makeStaff('fred', w.deptB.id);
  expect(ids(expectOk(await boss.agent.get(`${API}/users?scope=department`)).users)).toEqual([colleague.user.id]);
});

// ticket-volume shows what is counted; the others prove each report's query runs.
it('reports and the dashboard cover that department only', async () => {
  const fred = await makeTech('fred', w.deptB.id);
  const volume = expectOk(await boss.agent.get(`${API}/reports/ticket-volume`));
  expect(volume.tableData.rows.map((r) => r.title)).toEqual(['There']);
  for (const path of ['ticket-trends', 'team-performance', 'sla-compliance', 'customer-waiting', 'time-billing', 'projects', 'contacts',
    'csat', 'customer-happiness', 'assets/replacement', 'assets/inventory']) {
    expectOk(await boss.agent.get(`${API}/reports/${path}`)); // eslint-disable-line no-await-in-loop
  }
  expectOk(await boss.agent.get(`${API}/dashboard`));
  expectOk(await boss.agent.get(`${API}/dashboard/activity`));
  expectOk(await boss.agent.get(`${API}/dashboard`).query({ userId: fred.user.id }));
  const deskTech = await makeTech('dana', w.deptA.id);
  expect((await boss.agent.get(`${API}/dashboard`).query({ userId: deskTech.user.id })).status).toBe(403);
});

it('given for two departments, it applies in both; taken away, in neither', async () => {
  expectOk(await giveRole(boss.user, w.deptA.id), 201);
  expect(ids(expectOk(await boss.agent.get(`${API}/tickets`)).tickets).sort()).toEqual([here.id, there.id].sort());
  expectOk(await dropRole(boss.user, w.deptB.id));
  expect(ids(expectOk(await boss.agent.get(`${API}/tickets`)).tickets)).toEqual([here.id]);
});

it('a role that names no department, and a personal grant, count in their own', async () => {
  await models.UserRole.update({ departmentId: null }, { where: { userId: boss.user.id } });
  invalidateAllPermissions();
  expect(ids(expectOk(await boss.agent.get(`${API}/tickets`)).tickets)).toEqual([here.id]);
  await models.UserRole.update({ departmentId: w.deptB.id }, { where: { userId: boss.user.id } });
  await models.UserPermissionOverride.create({ userId: boss.user.id, permissionKey: 'tickets.view_department', granted: true });
  invalidateAllPermissions();
  expect(ids(expectOk(await boss.agent.get(`${API}/tickets`)).tickets).sort()).toEqual([here.id, there.id].sort());
});

it('someone who moves takes the roles for their old department along, and keeps the others', async () => {
  const mover = await makeStaff('mover', w.deptA.id);
  expectOk(await giveRole(mover.user, w.deptA.id), 201);
  const third = await models.Department.create({ name: 'Third', shortCode: 'TRD', companyId: w.deptA.companyId });
  expectOk(await w.admin.agent.patch(`${API}/users/${mover.user.id}`).send({ departmentId: third.id }));
  const held = () => models.UserRole.findAll({ where: { userId: mover.user.id, roleId: managerRole }, attributes: ['departmentId'], raw: true });
  expect(await held()).toEqual([{ departmentId: third.id }]);
  expectOk(await giveRole(mover.user, w.deptB.id), 201);
  expectOk(await w.admin.agent.patch(`${API}/users/${mover.user.id}`).send({ departmentId: w.deptB.id }));
  expect(await held()).toEqual([{ departmentId: w.deptB.id }]); // it was there already
  expect(ids(expectOk(await mover.agent.get(`${API}/tickets`)).tickets)).toEqual([there.id]);
});

it('a department role is handed out only for a department the giver has the same access in', async () => {
  await models.UserPermissionOverride.create({ userId: boss.user.id, permissionKey: 'people.manage_roles', granted: true });
  invalidateAllPermissions();
  const fred = await makeStaff('fred', w.deptB.id);
  expect((await giveRole(fred.user, w.deptA.id, boss.agent)).status).toBe(403);
  expectOk(await giveRole(fred.user, w.deptB.id, boss.agent), 201);
});

it('resetting a password needs the same department access', async () => {
  const reset = (user) => boss.agent.patch(`${API}/users/${user.id}`).send({ password: 'Another-Good-Pass-2026' });
  const facilities = await makeManager('fay', w.deptB.id);
  const desk = await makeManager('dee', w.deptA.id);
  expect((await reset(facilities.user)).status).toBe(200);
  expect((await reset(desk.user)).body.code).toBe('MORE_ACCESS');
});

it('decides the timesheets of that department', async () => {
  const fred = await makeTech('fred', w.deptB.id);
  const dana = await makeTech('dana', w.deptA.id);
  for (const who of [fred, dana]) {
    expectOk(await who.agent.post(`${API}/timesheets/mine/submit`).send({ week: '2026-11-09' })); // eslint-disable-line no-await-in-loop
  }
  const { timesheets } = expectOk(await boss.agent.get(`${API}/timesheets/pending`));
  expect(timesheets.map((t) => t.user?.id ?? t.userId)).toEqual([fred.user.id]);
  expect(await models.Notification.count({ where: { userId: boss.user.id, type: 'timesheet_submitted' } })).toBe(1);
});
