const {
  resetData, closeDb, createUser, createUserAndLogin, useTestAuthenticator, models,
} = require('../integration/helpers');
const { makeAdmin } = require('../integration/fixtures');
const totp = require('../../src/services/secondStep/totp');
const { startSmoke } = require('./harness');

// Signing in on the real page: setting up an authenticator app the first
// time, then a code or a recovery code after the password.

const PASSWORD = 'IntegrationPass!2026';
const SHOTS = process.env.PRISM_SHOTS;
let smoke;
beforeAll(async () => { smoke = await startSmoke(); });
afterAll(async () => { await smoke.stop(); await closeDb(); });
beforeEach(resetData);

const shot = (page, name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);

async function givePassword(page, username) {
  await page.goto('/login');
  await page.getByLabel('Username or email').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

it('sets up an authenticator app the first time, then signs in with a recovery code', async () => {
  await createUser({ username: 'sam' });
  const context = await smoke.browser.newContext({ baseURL: smoke.base });
  const page = await context.newPage();
  await givePassword(page, 'sam');
  await page.getByRole('heading', { name: 'Set up your second step' }).waitFor();
  await page.getByRole('img', { name: 'QR code for your authenticator app' }).waitFor();
  await shot(page, 'setup');
  await page.getByRole('button', { name: "Can't scan it?" }).click();
  const secret = (await page.locator('p.font-mono').innerText()).replace(/\s/g, '');
  await page.getByLabel('Code from your authenticator app').fill('000000');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('alert').waitFor();
  await page.getByLabel('Code from your authenticator app').fill(totp.codeAt(secret, totp.currentStep()));
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByRole('heading', { name: 'Save your recovery codes' }).waitFor();
  const codes = await page.locator('ul.font-mono li').allInnerTexts();
  expect(codes).toHaveLength(10);
  await shot(page, 'recovery');
  await page.getByRole('button', { name: 'I saved them' }).click();
  await page.waitForURL('**/dashboard');
  await context.close();

  const next = await smoke.browser.newContext({ baseURL: smoke.base });
  const again = await next.newPage();
  await givePassword(again, 'sam');
  await again.getByRole('heading', { name: 'Second step' }).waitFor();
  await shot(again, 'code');
  await again.getByRole('button', { name: 'Use a recovery code' }).click();
  await again.getByLabel('Recovery code').fill(codes[3]);
  await again.getByRole('button', { name: 'Continue' }).click();
  await again.waitForURL('**/dashboard');
  await next.close();
});

it('gets new recovery codes from Sign-in security, after a code', async () => {
  const { user } = await createUser({ username: 'sam' });
  const page = await smoke.pageAs('sam');
  await page.goto('/settings/sign-in-security');
  await page.getByText('0 of 10 left').waitFor();
  await page.getByRole('button', { name: 'Get new codes' }).click();
  const code = await useTestAuthenticator('sam');
  await page.getByLabel('Code from your authenticator app').fill(code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'I saved them' }).click();
  await page.getByText('10 of 10 left').waitFor();
  await shot(page, 'security');
  expect(await models.UserRecoveryCode.count({ where: { userId: user.id } })).toBe(10);
  await page.context().close();
});

it('an administrator clears a lost second step', async () => {
  const sam = await createUserAndLogin({ username: 'sam' });
  await makeAdmin();
  const page = await smoke.pageAs('admin');
  const messages = [];
  page.on('dialog', async (dialog) => { await dialog.accept(); messages.push(dialog.message()); });
  await page.goto(`/admin/users/${sam.user.id}`);
  await page.getByRole('button', { name: 'Lost second step' }).click();
  while (messages.length < 2) await page.waitForTimeout(50); // eslint-disable-line no-await-in-loop
  expect(messages[1]).toBe('Second step cleared.');
  await page.context().close();
});
