import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNT, setupCommands } from './windowsSignInSetup.js';

test('the setup command makes an AES key file for exactly this PRISM', () => {
  const lines = setupCommands('prism.corp.com').split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[2], /\/princ "HTTP\/prism\.corp\.com@\$\(\$env:USERDNSDOMAIN\.ToUpper\(\)\)"/);
  assert.match(lines[2], /\/crypto AES256-SHA1 /);
  assert.match(lines[2], /\/mapuser svc-prism-signin \/mapop set /);
  assert.ok(ACCOUNT.length <= 20); // sAMAccountName's limit
});
