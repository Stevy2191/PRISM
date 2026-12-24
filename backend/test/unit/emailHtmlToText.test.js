const { simpleParser } = require('mailparser');

// Tickets from HTML-only email use the text mailparser makes from the HTML.
// That goes through html-to-text, htmlparser2 and domutils, and package.json
// overrides domutils to a newer major than htmlparser2 10 asks for.

const email = (html) => [
  'From: Dana <dana@example.com>', 'To: help@example.com', 'Subject: Printer',
  'MIME-Version: 1.0', 'Content-Type: text/html; charset=utf-8', '', html,
].join('\r\n');

it('turns an HTML-only email into readable text', async () => {
  const { text } = await simpleParser(email(
    '<html><head><style>p{color:red}</style></head><body><h1>Printer down</h1><p>It says <b>PC&nbsp;LOAD</b> &amp; stops.</p>'
    + '<ul><li>Floor 2</li><li>Room 4</li></ul><table><tr><td>Asset</td><td>PR-9</td></tr></table>'
    + '<a href="https://example.com/x">Photo</a></body></html>'
  ));
  expect(text).toMatch(/printer down/i);
  expect(text).toMatch(/It says PC\sLOAD & stops\./);
  expect(text).toMatch(/\* Floor 2\n\s*\* Room 4/);
  expect(text).toContain('PR-9');
  expect(text).toContain('Photo [https://example.com/x]');
  expect(text).not.toContain('color:red');
});

it('survives deeply nested HTML', async () => {
  const depth = 2000;
  const { text } = await simpleParser(email(`${'<div>'.repeat(depth)}deep${'</div>'.repeat(depth)}`));
  expect(typeof text).toBe('string');
});
