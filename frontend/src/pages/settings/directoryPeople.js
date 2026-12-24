// The line under a person or group, in the list and in the search results.
const people = (n) => (n >= 1000 ? '1,000+ people' : `${n} ${n === 1 ? 'person' : 'people'}`);

export function entryLine(entry, size) {
  if (entry.kind === 'person') return [entry.username, entry.role || 'No role'].filter(Boolean).join(' · ');
  return [size == null ? null : people(size), 'each new person needs approval'].filter(Boolean).join(' · ');
}

export function resultLine(result) {
  if (result.kind === 'group') return [result.path, result.members == null ? null : people(result.members)].filter(Boolean).join(' · ');
  const state = { local: 'has a local account', directory: 'has an account' }[result.account];
  return [result.username, result.listed ? 'on the list' : state].filter(Boolean).join(' · ');
}

// Someone already listed, or whose username is a local account's, can't be added.
export const canAdd = (result) => !result.listed && result.account !== 'local';
export const needsRole = (result) => result.kind === 'person' && !result.account;
