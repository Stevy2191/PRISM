import { useState } from 'react';
import PasskeyButton from './PasskeyButton';

// Creates a passkey. `onCreate` gets the name to tell it apart by.
export default function NewPasskey({ onCreate }) {
  const [name, setName] = useState('');
  return (
    <div className="space-y-4">
      <p className="text-sm text-navy-500">Sign in with your face, fingerprint or device PIN instead of a password.</p>
      <div>
        <label className="label" htmlFor="passkey-name">Name</label>
        <input id="passkey-name" className="input h-11" maxLength={100} placeholder="Work laptop" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <PasskeyButton primary onClick={() => onCreate(name)}>Create passkey</PasskeyButton>
    </div>
  );
}
