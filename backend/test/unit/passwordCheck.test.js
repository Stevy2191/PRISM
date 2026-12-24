const bcrypt = require('bcryptjs');
const { checkPassword } = require('../../src/utils/passwordCheck');

it('accepts only the right password of an account that has one', async () => {
  const hash = await bcrypt.hash('Harbour-Lights-2026', 4);
  expect(await checkPassword('Harbour-Lights-2026', hash)).toBe(true);
  expect(await checkPassword('nope', hash)).toBe(false);
  expect(await checkPassword('nope', null)).toBe(false);
});

it('does full-cost work without an account', async () => {
  const compare = jest.spyOn(bcrypt, 'compare');
  await checkPassword('nope', undefined);
  expect(bcrypt.getRounds(compare.mock.calls[0][1])).toBe(12);
  compare.mockRestore();
});
