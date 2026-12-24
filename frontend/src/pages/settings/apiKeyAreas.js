// The areas an API key can be limited to (services/apiKeyScopes on the server).
export const AREAS = [
  ['tickets', 'Tickets'], ['contacts', 'Contacts'], ['companies', 'Companies'], ['assets', 'Assets'],
  ['projects', 'Projects'], ['knowledge', 'Knowledge base'], ['time', 'Time'], ['reports', 'Reports'],
];

// "Assets: read and change. Tickets: read"
export function describeScopes(scopes, owner) {
  if (!scopes) return `Everything ${owner || 'its owner'} can do`;
  return AREAS.filter(([id]) => scopes[id])
    .map(([id, name]) => `${name}: ${scopes[id] === 'change' ? 'read and change' : 'read'}`)
    .join('. ');
}

export const lifetimeLabel = (days) => (days === 365 ? '1 year' : `${days} days`);

const SOON_DAYS = 14;
export const endsSoon = (expiresAt, now = Date.now()) => !expiresAt || new Date(expiresAt) - now < SOON_DAYS * 24 * 60 * 60 * 1000;
