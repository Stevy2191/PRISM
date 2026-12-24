const request = require('supertest');
const { resetData, closeDb, getApp, models } = require('../integration/helpers');
const { makeAdmin } = require('../integration/fixtures');
const { startSmoke } = require('./harness');

// Making and revoking a limited API key on the real page.

const SHOTS = process.env.PRISM_SHOTS;
let smoke;
beforeAll(async () => { smoke = await startSmoke(); });
afterAll(async () => { await smoke.stop(); await closeDb(); });
beforeEach(resetData);

const shot = (page, name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);

it('creates a limited API key that works, then revokes it', async () => {
  const admin = await makeAdmin();
  await models.ApiKey.create({ name: 'Old export job', userId: admin.user.id, prefix: 'ab12cd34', lookupHash: 'a'.repeat(64) });
  const page = await smoke.pageAs('admin');
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('/admin/apikeys');
  await page.getByText('was made before API keys had limits').waitFor();
  await shot(page, 'apikeys');

  await page.getByRole('button', { name: 'New API key' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Wallboard');
  await page.getByRole('group', { name: 'Tickets' }).getByText('Read').click();
  await shot(page, 'apikeys-new');
  await page.getByRole('button', { name: 'Create API key' }).click();
  const key = await page.locator('code').innerText();
  const call = (path) => request(getApp()).get(`/api/v1${path}`).set('X-API-Key', key);
  expect((await call('/tickets')).status).toBe(200);
  expect((await call('/contacts')).status).toBe(403);

  await page.getByRole('button', { name: 'I saved it' }).click();
  await page.getByText('Tickets: read').waitFor();
  await page.getByRole('button', { name: 'Revoke Wallboard' }).click();
  await page.getByText('Tickets: read').waitFor({ state: 'detached' });
  expect((await call('/tickets')).status).toBe(401);
  await page.context().close();
});
