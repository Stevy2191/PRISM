const {
  createUserAndLogin, resetData, closeDb, sequelize, ROLE,
} = require('./helpers');
const { SESSION_LONGEST_MS } = require('../../src/middleware/sessionAge');

// Changes the stored session, as time passing would.
async function editSession(change) {
  const [rows] = await sequelize.query('SELECT sid, data FROM Sessions');
  for (const row of rows) {
    const data = JSON.parse(row.data);
    change(data);
    // eslint-disable-next-line no-await-in-loop
    await sequelize.query('UPDATE Sessions SET data = :data WHERE sid = :sid', { replacements: { sid: row.sid, data: JSON.stringify(data) } });
  }
}

let agent;
beforeEach(async () => {
  await resetData();
  await sequelize.query('DELETE FROM Sessions');
  ({ agent } = await createUserAndLogin({ username: 'alice', roleName: ROLE.TECHNICIAN }));
  expect((await agent.get('/api/v1/auth/me')).status).toBe(200);
});
afterAll(closeDb);

it('ends 14 days after signing in, however much it is used', async () => {
  await editSession((s) => { expect(s.signedInAt).toBeGreaterThan(Date.now() - 60000); s.signedInAt -= SESSION_LONGEST_MS - 60000; });
  expect((await agent.get('/api/v1/auth/me')).status).toBe(200);
  await editSession((s) => { s.signedInAt -= 2 * 60000; });
  expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
  expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
});

it('counts a session from before this rule from its next use', async () => {
  await editSession((s) => { delete s.signedInAt; });
  expect((await agent.get('/api/v1/auth/me')).status).toBe(200);
  await editSession((s) => expect(s.signedInAt).toBeGreaterThan(Date.now() - 60000));
});
