// An email PRISM can't fully save must not be handled again and again: it is
// filed once, or set aside with a notice to administrators.
jest.mock('../../src/services/emailSender');
jest.mock('../../src/services/calendarPush');
jest.mock('imapflow');

const { ImapFlow } = require('imapflow');
const { resetData, closeDb, models } = require('./helpers');
const { makeWorld, makeContact, makeTicket } = require('./fixtures');
const { sendMail } = require('../../src/services/emailSender');
const { encryptToken } = require('../../src/utils/tokenCrypto');
const { pollInbox } = require('../../src/services/inboundEmailService');
const { MAX_BODY_BYTES } = require('../../src/services/email/inboundLimits');

const {
  Ticket, Comment, Attachment, Contact, EmailProcessingLog, InboundEmailAttempt, Notification, SystemSettings,
} = models;

// A mailbox that behaves like an IMAP one: unread mail stays in the inbox
// until it is flagged, and `refuseFlags` makes flagging fail.
let box;
const deliver = (raw) => { box.uid += 1; box.inbox.push({ uid: box.uid, raw, seen: false }); };
const unread = () => box.inbox.filter((m) => !m.seen).length;
function fakeClient() {
  return {
    on: () => {},
    connect: async () => {},
    logout: async () => {},
    mailbox: { uidValidity: 7n },
    getMailboxLock: async () => ({ release: () => {} }),
    list: async () => box.folders.map((path) => ({ path })),
    mailboxCreate: async (path) => { box.folders.push(path); },
    search: async () => box.inbox.filter((m) => !m.seen).map((m) => m.uid),
    fetchOne: async (uid) => ({ source: Buffer.from(box.inbox.find((m) => m.uid === Number(uid)).raw) }),
    messageFlagsAdd: async (uid) => {
      if (box.refuseFlags) throw new Error('mailbox is read-only');
      box.inbox.find((m) => m.uid === uid).seen = true;
    },
    messageMove: async (uid, path) => { box.moved.push([uid, path]); },
  };
}
const email = ({ headers = [], from = 'Eve <eve@example.net>', subject = 'Help', body = 'Hello' }) => [
  `From: ${from}`, 'To: help@prism.example', `Subject: ${subject}`, ...headers, '', body,
].join('\r\n');

let w;
beforeEach(async () => {
  await resetData();
  sendMail.mockReset();
  box = { uid: 0, inbox: [], folders: ['INBOX'], moved: [], refuseFlags: false };
  ImapFlow.mockImplementation(fakeClient);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  w = await makeWorld();
  await SystemSettings.bulkCreate(Object.entries({
    enabled: 'true', host: 'imap.prism.example', address: 'help@prism.example', password: encryptToken('mailbox-pass'),
  }).map(([k, value]) => ({ key: `inboundEmail.${k}`, value })), { updateOnDuplicate: ['value'] });
});
afterEach(async () => {
  jest.restoreAllMocks();
  await SystemSettings.destroy({ where: { key: ['enabled', 'host', 'address', 'password'].map((k) => `inboundEmail.${k}`) } });
});
afterAll(closeDb);

const pollTimes = async (n) => { for (let i = 0; i < n; i += 1) await pollInbox(); }; // eslint-disable-line no-await-in-loop

it.each([
  ['a very long message id', { headers: [`Message-ID: <${'x'.repeat(600)}@example.net>`] }],
  ['a very long subject', { subject: 'word '.repeat(300) }],
  ['a very long sender name', { from: `${'Eve '.repeat(100)}<eve@example.net>` }],
])('%s makes one ticket and leaves the inbox', async (_, parts) => {
  deliver(email(parts));
  await pollTimes(3);
  expect(await Ticket.count()).toBe(1);
  expect(unread()).toBe(0);
  expect(box.moved).toEqual([[1, 'PRISM Processed']]);
  expect((await EmailProcessingLog.findAll()).map((l) => l.action)).toEqual(['ticket_created']);
  expect(await InboundEmailAttempt.count()).toBe(0);
});

it('text too long to show is cut, and kept whole as a file', async () => {
  const body = 'é'.repeat(50000); // two bytes each
  deliver(email({ headers: ['Content-Type: text/plain; charset=utf-8'], body }));
  await pollInbox();
  const ticket = await Ticket.findOne();
  expect(Buffer.byteLength(ticket.description)).toBeLessThan(MAX_BODY_BYTES + 100);
  expect(ticket.description).toContain('too long to show in full');
  expect(ticket.description).not.toContain('\uFFFD');
  const file = await Attachment.findOne({ where: { ticketId: ticket.id } });
  expect([file.originalName, file.mimeType]).toEqual(['full-message.txt', 'text/plain']);
  expect(file.size).toBeGreaterThanOrEqual(100000);
});

it('an attachment with a very long name is kept under a shorter one', async () => {
  deliver([
    'From: eve@example.net', 'To: help@prism.example', 'Subject: File', 'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary=b', '', '--b', 'Content-Type: text/plain', '', 'See file', '--b',
    `Content-Type: application/pdf; name="${'n'.repeat(400)}.pdf"`, 'Content-Transfer-Encoding: base64', '', 'JVBERi0=', '--b--',
  ].join('\r\n'));
  await pollTimes(2);
  expect(await Ticket.count()).toBe(1);
  const file = await Attachment.findOne();
  expect(file.originalName).toHaveLength(255);
  expect(file.originalName).toMatch(/\.pdf$/);
});

it('a failure after the ticket exists is noted on it, not retried', async () => {
  jest.spyOn(Attachment, 'create').mockRejectedValue(new Error('disk full'));
  deliver([
    'From: eve@example.net', 'To: help@prism.example', 'Subject: File', 'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary=b', '', '--b', 'Content-Type: text/plain', '', 'See file', '--b',
    'Content-Type: application/pdf; name="a.pdf"', 'Content-Transfer-Encoding: base64', '', 'JVBERi0=', '--b--',
  ].join('\r\n'));
  await pollTimes(3);
  expect(await Ticket.count()).toBe(1);
  const notes = await Comment.findAll();
  expect(notes.map((n) => n.type)).toEqual(['comment_private']);
  expect(notes[0].body).toContain('PRISM Processed');
  const [log] = await EmailProcessingLog.findAll();
  expect([log.action, log.error]).toEqual(['ticket_created', 'Partly saved: disk full']);
});

it('an email that can never be filed is tried three times, then set aside and reported once', async () => {
  jest.spyOn(Ticket, 'create').mockRejectedValue(new Error('no room'));
  deliver(email({}));
  await pollTimes(2);
  expect([unread(), await Notification.count({ where: { type: 'email_failed' } })]).toEqual([1, 0]);
  deliver(email({ subject: 'Second' }));
  await pollTimes(5);
  expect(unread()).toBe(0);
  expect(box.moved).toEqual([[1, 'PRISM Failed'], [2, 'PRISM Failed']]);
  const logs = await EmailProcessingLog.findAll();
  expect(logs).toHaveLength(6);
  expect(logs.every((l) => l.action === 'failed' && l.fromEmail === 'eve@example.net')).toBe(true);
  // One notice an hour, however many emails fail.
  expect((await Notification.findAll({ where: { type: 'email_failed' } })).map((n) => n.userId)).toEqual([w.admin.user.id]);
  expect(await InboundEmailAttempt.count()).toBe(0);
});

it('an email that works on a later try makes one ticket', async () => {
  jest.spyOn(Ticket, 'create').mockRejectedValueOnce(new Error('try again'));
  deliver(email({}));
  await pollTimes(3);
  expect(await Ticket.count()).toBe(1);
  expect(box.moved).toEqual([[1, 'PRISM Processed']]);
});

it('a reply is added once when the mailbox can\'t be changed', async () => {
  const ann = await makeContact(w.admin, { firstName: 'Ann', email: 'ann@acme.com', departmentId: w.deptA.id });
  const ticket = await makeTicket(w.admin.agent, { title: 'Printer', contactId: ann.id, departmentId: w.deptA.id });
  box.refuseFlags = true;
  deliver(email({ from: 'ann@acme.com', subject: `Re: [Ticket #${ticket.id}]` }));
  await pollTimes(4);
  expect(await Comment.count({ where: { ticketId: ticket.id } })).toBe(1);
  box.refuseFlags = false;
  await pollInbox();
  expect(await Comment.count({ where: { ticketId: ticket.id } })).toBe(1);
  expect([unread(), await InboundEmailAttempt.count()]).toEqual([0, 0]);
});

it('an email that stops the process every time is set aside', async () => {
  deliver(email({}));
  jest.spyOn(Ticket, 'create').mockRejectedValue(new Error('x'));
  await pollInbox();
  await InboundEmailAttempt.update({ attempts: 3 }, { where: {} });
  Ticket.create.mockClear();
  await pollInbox();
  expect(Ticket.create).not.toHaveBeenCalled();
  expect(box.moved).toEqual([[1, 'PRISM Failed']]);
  expect(await Contact.count({ where: { email: 'eve@example.net' } })).toBe(1);
});
