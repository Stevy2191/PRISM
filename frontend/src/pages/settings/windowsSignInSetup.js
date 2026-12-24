// The one-time Active Directory setup: an account of its own (making the key
// file gives it a new random password, which would break an account that
// something else uses) and its key file, AES only.
export const ACCOUNT = 'svc-prism-signin';

export function setupCommands(host) {
  return [
    "$p = ConvertTo-SecureString ([guid]::NewGuid().ToString() + 'Aa1!') -AsPlainText -Force",
    `New-ADUser ${ACCOUNT} -AccountPassword $p -Enabled $true -PasswordNeverExpires $true -KerberosEncryptionType AES256`,
    `ktpass /princ "HTTP/${host}@$($env:USERDNSDOMAIN.ToUpper())" /mapuser ${ACCOUNT} /mapop set /crypto AES256-SHA1 /ptype KRB5_NT_PRINCIPAL /pass +rndpass /out prism.keytab`,
  ].join('\n');
}
