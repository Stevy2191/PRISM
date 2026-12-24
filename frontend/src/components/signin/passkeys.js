import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import api from '../../api/api';

// A passkey only works at the address it was made for. `origin` is that
// address, as PRISM reports it, or null when it has none.
export const passkeysWorkHere = (origin) => browserSupportsWebAuthn() && origin === window.location.origin;

// The browser's own errors are written for developers.
async function ask(prompt) {
  try {
    return await prompt();
  } catch (err) {
    if (err.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') throw new Error('This device already has a passkey for PRISM.');
    throw new Error('The passkey was canceled or didn\'t work. Try again.');
  }
}

export async function askForPasskey(optionsUrl, body) {
  const { data: optionsJSON } = await api.post(optionsUrl, body);
  return ask(() => startAuthentication({ optionsJSON }));
}

export async function createPasskey(optionsUrl) {
  const { data: optionsJSON } = await api.post(optionsUrl);
  return ask(() => startRegistration({ optionsJSON }));
}
