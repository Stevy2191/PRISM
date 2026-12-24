const { resetData, closeDb, createUser } = require('../integration/helpers');
const { startSmoke } = require('./harness');

// Passkeys on the real page, with Chromium's virtual authenticator.

const PASSWORD = 'IntegrationPass!2026';
const SHOTS = process.env.PRISM_SHOTS;
let smoke;
let base;
let savedUrl;
beforeAll(async () => {
  smoke = await startSmoke();
  // Passkeys need a host name; browsers allow plain HTTP for localhost.
  base = smoke.base.replace('127.0.0.1', 'localhost');
  savedUrl = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = base;
});
afterAll(async () => {
  if (savedUrl === undefined) delete process.env.PUBLIC_APP_URL; else process.env.PUBLIC_APP_URL = savedUrl;
  await smoke.stop();
  await closeDb();
});
beforeEach(resetData);

const shot = (page, name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);

async function pageWithDevice(baseURL = base) {
  const context = await smoke.browser.newContext({ baseURL });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
    },
  });
  return page;
}

// Off the app first: a page still loading would race the cleared cookies.
async function signOut(page) {
  await page.goto('about:blank');
  await page.context().clearCookies();
}

async function givePassword(page) {
  await page.goto('/login');
  await page.getByLabel('Username or email').fill('sam');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

it('creates a passkey at the first sign-in, then signs in with it alone and as the second step', async () => {
  await createUser({ username: 'sam' });
  const page = await pageWithDevice();
  await givePassword(page);
  await page.getByRole('button', { name: 'Create a passkey instead' }).click();
  await page.getByLabel('Name').fill('Work laptop');
  await shot(page, 'passkey-new');
  await page.getByRole('button', { name: 'Create passkey' }).click();
  await page.getByRole('heading', { name: 'Save your recovery codes' }).waitFor();
  await page.getByRole('button', { name: 'I saved them' }).click();
  await page.waitForURL('**/dashboard');

  await signOut(page);
  await page.goto('/login');
  await page.getByRole('button', { name: 'Sign in with a passkey' }).waitFor();
  await shot(page, 'passkey-login');
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await page.waitForURL('**/dashboard');

  await signOut(page);
  await givePassword(page);
  await page.getByRole('button', { name: 'Use a passkey' }).waitFor();
  await shot(page, 'passkey-second-step');
  await page.getByRole('button', { name: 'Use a passkey' }).click();
  await page.waitForURL('**/dashboard');

  // The only second step can't be removed; the app can be added.
  await page.goto('/settings/sign-in-security');
  await page.getByText('Work laptop').waitFor();
  await shot(page, 'passkey-settings');
  expect(await page.getByRole('button', { name: 'Remove' }).count()).toBe(0);
  await page.getByRole('button', { name: 'Set up' }).click();
  await page.getByRole('button', { name: 'Use a passkey' }).click();
  await page.getByRole('img', { name: 'QR code for your authenticator app' }).waitFor();
  await page.context().close();
});

it('isn\'t offered at another address', async () => {
  const page = await pageWithDevice(smoke.base);
  const options = page.waitForResponse('**/auth/login/options');
  await page.goto('/login');
  expect((await (await options).json()).passkeyOrigin).toBe(base);
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
  expect(await page.getByRole('button', { name: 'Sign in with a passkey' }).count()).toBe(0);
  await page.context().close();
});
