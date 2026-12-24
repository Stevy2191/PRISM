jest.mock('../../src/services/emailSender', () => ({
  ...jest.requireActual('../../src/services/emailSender'),
  sendMail: jest.fn(async () => ({})),
}));

const Sequelize = require('sequelize');
const {
  resetData, closeDb, models, getApp, sequelize,
} = require('./helpers');
const {
  API, expectOk, makeWorld, makeCompany, makeTech, makeTicket,
} = require('./fixtures');
const { resetRateLimits } = require('../../src/middleware/rateLimit');
const { sendMail } = require('../../src/services/emailSender');
const { enrollDevice } = require('./agentClient');
const migration = require('../../migrations/20260101000123-agent-people-confirmed');

// The Help desk app shows tickets only to someone confirmed on the computer.

const TRAY = '/api/v1/agent/v1/tray';
const who = { account: 'CORP\\jlee', upn: 'jordan@corp.test' };
const WHO = 'account=CORP%5Cjlee&upn=jordan%40corp.test';
let w;
let company;
let device;
let assetId;
let jordan;
const a = () => w.admin.agent;
const contactIn = (c, email, name) => models.Contact.create({ firstName: name, displayName: name, email, companyId: c.id });
const newKey = async (c, extra = {}) => (await a().post(`${API}/companies/${c.id}/agent-keys`).send({ name: 'Rollout', ...extra })).body;
const enroll = async (c, extra) => enrollDevice(getApp(), (await newKey(c)).secret, extra);
const home = async (dev = device, q = WHO) => (await dev.get(`${TRAY}/home?${q}`)).body;
const send = (email, dev = device, account = who.account) => dev.post(`${TRAY}/confirm`, { account, email });
const check = (code, dev = device, account = who.account) => dev.post(`${TRAY}/confirm/check`, { account, code });
// The answer comes before the email, so give the rest time to happen.
const settle = () => new Promise((r) => { setTimeout(r, 300); });
const codeIn = (mail) => /\b(\d{6})\b/.exec(mail.text)[1];
async function sentCode(email = 'jordan@corp.test', dev = device) {
  const before = sendMail.mock.calls.length;
  expect((await send(email, dev)).status).toBe(202);
  for (let i = 0; i < 50 && sendMail.mock.calls.length === before; i += 1) await new Promise((r) => { setTimeout(r, 50); }); // eslint-disable-line no-await-in-loop
  return codeIn(sendMail.mock.calls.at(-1)[0]);
}

beforeEach(async () => {
  await resetData();
  resetRateLimits();
  sendMail.mockClear();
  w = await makeWorld();
  company = await makeCompany(w.admin, { name: 'Corp' });
  device = await enroll(company);
  ({ assetId } = await models.Device.findByPk(device.deviceId));
  jordan = await contactIn(company, 'jordan@corp.test', 'Jordan Lee');
  await models.SystemSettings.bulkCreate([{ key: 'smtp.host', value: 'smtp.corp.test' }, { key: 'smtp.fromEmail', value: 'help@corp.test' }]);
});
afterAll(closeDb);

it('a computer that only names a contact sees and changes nothing of theirs', async () => {
  const t = await makeTicket(a(), { title: 'Private matter', contactId: jordan.id });
  expect(await home()).toMatchObject({ matched: false, tickets: [], confirm: 'code' });
  expect((await device.get(`${TRAY}/tickets/${t.id}?${WHO}`)).status).toBe(404);
  expect((await device.post(`${TRAY}/tickets/${t.id}/reply`, { ...who, body: 'Not me' })).status).toBe(404);
  // Reporting them as the usual user, and so being assigned to them, is no proof either.
  await device.post('/api/v1/agent/v1/inventory', { hostname: 'X', signedInUser: who }).expect(200);
  expect((await models.Asset.findByPk(assetId)).assignedToContactId).toBe(jordan.id);
  expect((await home()).tickets).toEqual([]);

  // Nothing says whether the name is on file: the answers match a stranger's.
  const stranger = 'account=CORP%5Cnobody&upn=nobody%40corp.test';
  expect(await home()).toEqual(await home(device, stranger));
  const me = (await device.get(`${TRAY}/whoami?${WHO}`)).body;
  expect(me).toMatchObject({ name: 'CORP\\jlee', department: null });
  // A ticket still gets in, under the likely name, and says it isn't confirmed.
  const raised = await device.post(`${TRAY}/tickets`, { ...who, subject: 'Printer' });
  expect(raised.status).toBe(201);
  expect(raised.body.replyTo).toBeNull();
  expect((await models.Ticket.findByPk(raised.body.ticketId)).contactId).toBe(jordan.id);
  expect((await models.Comment.findOne({ where: { ticketId: raised.body.ticketId } })).body).toContain('Sender: Not confirmed on this computer');
});

it('an emailed code confirms one account on one computer', async () => {
  const t = await makeTicket(a(), { title: 'Laptop', contactId: jordan.id });
  const code = await sentCode();
  expect(sendMail.mock.calls[0][0].to).toEqual(['jordan@corp.test']);
  const row = await models.AgentConfirmCode.findOne();
  expect(JSON.stringify(row)).not.toContain(code);
  expect((await check(code, device, 'CORP\\other')).status).toBe(400);
  const res = await check(` ${code.slice(0, 3)} ${code.slice(3)}`);
  expect([res.status, res.body]).toEqual([200, { confirmed: true }]);
  expect(await home()).toMatchObject({ matched: true, confirm: null, tickets: [{ id: t.id }] });
  // The code works once, and not for another account or computer.
  expect((await check(code)).status).toBe(400);
  expect((await home(device, 'account=CORP%5Cother&upn=jordan%40corp.test')).matched).toBe(false);
  expect((await home(await enroll(company))).matched).toBe(false);
  // Someone who leaves stops seeing them.
  await jordan.update({ status: 'inactive' });
  expect(await home()).toMatchObject({ matched: false, tickets: [] });
});

it('a local account can use a code too', async () => {
  const code = await sentCode();
  const local = await enroll(company);
  expect((await check(code, local)).status).toBe(400);
  const theirs = await sentCode('JORDAN@corp.test', local);
  expect((await check(theirs, local)).status).toBe(200);
});

it('sending a code answers the same for an address that is not on file, and sends nothing', async () => {
  const other = await makeCompany(w.admin, { name: 'Lakeside' });
  await contactIn(other, 'out@lake.test', 'Outsider');
  await contactIn(company, 'gone@corp.test', 'Gone').then((c) => c.update({ status: 'inactive' }));
  for (const email of ['nobody@corp.test', 'out@lake.test', 'gone@corp.test']) {
    const res = await send(email); // eslint-disable-line no-await-in-loop
    expect([res.status, res.body]).toEqual([202, { sent: true }]);
  }
  await settle();
  expect(sendMail).not.toHaveBeenCalled();
  expect((await send('not an address')).status).toBe(400);
  expect((await device.post(`${TRAY}/confirm`, { email: 'jordan@corp.test' })).status).toBe(400);
});

it('codes expire, are replaced by a newer one, and allow five tries', async () => {
  const first = await sentCode();
  const second = await sentCode();
  if (first !== second) expect((await check(first)).status).toBe(400);
  await models.AgentConfirmCode.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { usedAt: null } });
  expect((await check(second)).status).toBe(400);

  const third = await sentCode();
  const wrong = third === '000000' ? '000001' : '000000';
  // Together, so none of them can get past the limit.
  await Promise.all(Array.from({ length: 6 }, () => check(wrong)));
  expect((await check(third)).body).toMatchObject({ code: 'CODE_INVALID' });
  expect((await home()).matched).toBe(false);
});

it('codes are limited per computer and per person', async () => {
  for (let i = 0; i < 5; i += 1) await sentCode(); // eslint-disable-line no-await-in-loop
  expect((await send('jordan@corp.test')).status).toBe(429);
  // From another computer: the same person gets no more this hour.
  const second = await enroll(company);
  expect((await send('jordan@corp.test', second)).status).toBe(202);
  await settle();
  expect(sendMail).toHaveBeenCalledTimes(5);
});

it('staff see who is on a computer, confirm them and remove them', async () => {
  await home();
  const people = async () => expectOk(await a().get(`${API}/assets/${assetId}/device`)).device.people;
  expect(await people()).toEqual([{
    account: 'corp\\jlee', contact: { id: jordan.id, displayName: 'Jordan Lee' }, confirmedAt: null, confirmedVia: null,
  }]);
  const url = `${API}/devices/${device.deviceId}/people`;
  const body = { account: 'corp\\jlee', contactId: jordan.id };
  const tech = await makeTech('tech-people', w.deptA.id);
  expect((await tech.agent.post(`${url}/confirm`).send(body)).status).toBe(403);
  expect((await tech.agent.post(`${url}/remove`).send(body)).status).toBe(403);
  // Not the contact staff were looking at.
  expect((await a().post(`${url}/confirm`).send({ ...body, contactId: jordan.id + 1 })).status).toBe(409);
  expect((await a().post(`${url}/confirm`).send({ account: 'corp\\nobody', contactId: jordan.id })).status).toBe(404);
  expect(expectOk(await a().post(`${url}/confirm`).send(body)).people[0]).toMatchObject({ confirmedVia: 'staff' });
  expect((await home()).matched).toBe(true);
  expect((await models.AgentUserLink.findOne()).confirmedById).toBe(w.admin.user.id);
  expect(expectOk(await a().post(`${url}/remove`).send(body)).people).toEqual([]);
  expect((await home()).matched).toBe(false);
  expect(await models.AuditLog.count({ where: { action: ['agent.person_confirmed', 'agent.person_removed'] } })).toBe(2);
});

it('a computer that enrolls again starts with nobody confirmed', async () => {
  const serial = { serialNumber: 'SN-12345' };
  const first = await enroll(company, serial);
  expect((await check(await sentCode('jordan@corp.test', first), first)).status).toBe(200);
  await models.Device.update({ revokedAt: new Date() }, { where: { id: first.deviceId } });
  const again = await enroll(company, serial);
  expect(again.deviceId).toBe(first.deviceId);
  expect((await home(again)).matched).toBe(false);
});

it('without outgoing email, the help desk does the confirming', async () => {
  await models.SystemSettings.destroy({ where: { key: 'smtp.host' } });
  expect((await home()).confirm).toBe('helpdesk');
});

it('an install key expires in 14 days unless asked not to', async () => {
  const days = (k) => Math.round((new Date(k.expiresAt) - Date.now()) / 86400000);
  expect(days((await newKey(company)).key)).toBe(14);
  expect((await newKey(company, { expiresAt: null })).key.expiresAt).toBeNull();
});

it('migration 123 down and up', async () => {
  const qi = sequelize.getQueryInterface();
  await migration.down(qi, Sequelize);
  try {
    expect((await qi.describeTable('AgentUserLinks')).confirmedAt).toBeUndefined();
    await expect(qi.describeTable('AgentConfirmCodes')).rejects.toThrow();
  } finally {
    await migration.up(qi, Sequelize);
  }
  await migration.up(qi, Sequelize);
  expect((await qi.describeTable('AgentUserLinks')).confirmedAt).toBeDefined();
});
