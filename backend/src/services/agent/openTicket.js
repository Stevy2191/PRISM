// A small program of its own (windowsSignIn.js runs it): reads one Kerberos
// ticket (base64) from standard input and prints who it proves, as
// { "principal": "jlee@CORP.COM" } or { "error": "…" }. Kept apart from the
// server because the ticket is untrusted and native code reads it, and so
// that the key file's location is only in this program's environment.
const kerberos = require('kerberos');

let ticket = '';
process.stdin.setEncoding('utf8').on('data', (d) => { ticket += d; }).on('end', async () => {
  let out;
  try {
    // No service name: the key file holds PRISM's alone (saveKeyFile).
    const server = await kerberos.initializeServer('');
    await server.step(ticket);
    out = server.contextComplete ? { principal: server.username } : { error: 'the ticket was not complete' };
  } catch (err) {
    out = { error: err.message };
  }
  process.stdout.write(JSON.stringify(out));
});
