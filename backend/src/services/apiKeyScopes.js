// What an API key may reach: per area, reading or changing. Anything not
// listed here is refused, so a new route is closed to API keys until someone
// adds it.
const net = require('net');
const { ApiError } = require('../middleware/error');

// The first part of the path after /api/v1, by area.
const AREAS = {
  tickets: ['tickets', 'recurring-tickets'],
  contacts: ['contacts'],
  companies: ['companies', 'contracts'],
  assets: ['assets', 'devices', 'licenses'],
  projects: ['projects', 'project-templates'],
  knowledge: ['knowledge'],
  time: ['timer', 'timesheets'],
  reports: ['reports'],
};
const AREA_OF = new Map(Object.entries(AREAS).flatMap(([area, roots]) => roots.map((root) => [root, area])));

// Lists of names that every area needs. Any API key may read them.
const LOOKUPS = new Set([
  '/auth/me', '/version', '/ticket-statuses', '/project-statuses', '/task-statuses', '/work-types', '/ticket-categories',
]);
// Reads that span areas: the key needs to read every one of them.
const SPANNING = {
  '/search': ['tickets', 'contacts', 'companies', 'assets', 'projects', 'knowledge'],
  '/dashboard': ['tickets', 'projects'],
  '/users/assignable': ['tickets'],
};

// Inside an area, but about signing in, enrolling computers, money, or a
// stored secret: never with an API key.
const NEVER = /\/(agent-keys|confirm|m365|portal|portal-admins|portal-invite|secrets|reveal|reveal-key|billing|credit|invoices)(\/|$)/;

const LEVELS = ['read', 'change'];

function scopeAllows(scopes, method, path) {
  const reading = method === 'GET' || method === 'HEAD';
  const has = (area) => scopes[area] === 'change' || (reading && scopes[area] === 'read');
  const clean = path.toLowerCase().replace(/\/+$/, '');
  if (NEVER.test(clean)) return false;
  if (reading && LOOKUPS.has(clean)) return true;
  if (reading && Object.hasOwn(SPANNING, clean)) return SPANNING[clean].every(has);
  const area = AREA_OF.get(clean.split('/')[1]);
  return !!area && has(area);
}

// Middleware half, for a request made with `apiKey`.
function assertScope(apiKey, req) {
  if (!apiKey.scopes) return; // made before keys had limits
  const path = `${req.baseUrl}${req.path}`.replace(/^\/api\/v1/i, '');
  if (!scopeAllows(apiKey.scopes, req.method, path)) {
    throw new ApiError(403, 'This API key isn\'t allowed to do that', 'API_KEY_SCOPE');
  }
}

// { area: 'read' | 'change' }, at least one; 'none' is left out.
function cleanScopes(raw) {
  const entries = Object.entries(raw && typeof raw === 'object' ? raw : {}).filter(([, level]) => level && level !== 'none');
  if (entries.some(([area, level]) => !Object.hasOwn(AREAS, area) || !LEVELS.includes(level))) {
    throw new ApiError(400, 'Unknown area or access level', 'VALIDATION_ERROR');
  }
  if (!entries.length) throw new ApiError(400, 'Choose something this API key can do', 'VALIDATION_ERROR');
  return Object.fromEntries(entries);
}

function parseAddress(text) {
  const [address, bits, extra] = text.split('/');
  const family = net.isIP(address);
  const max = family === 4 ? 32 : 128;
  const prefix = bits === undefined ? max : Number(bits);
  if (!family || extra !== undefined || bits === '' || !Number.isInteger(prefix) || prefix < 0 || prefix > max) return null;
  return { address, prefix, type: family === 4 ? 'ipv4' : 'ipv6' };
}

// "10.0.4.12, 10.0.5.0/24" as a list, or null for anywhere.
function cleanAddresses(raw) {
  const list = String(raw || '').split(/[\s,]+/).filter(Boolean);
  const bad = list.find((text) => !parseAddress(text));
  if (bad) throw new ApiError(400, `"${bad}" is not an IP address or range (such as 10.0.5.0/24)`, 'VALIDATION_ERROR');
  if (list.length > 50) throw new ApiError(400, 'List at most 50 addresses', 'VALIDATION_ERROR');
  return list.length ? list : null;
}

function addressAllowed(allowed, ip) {
  if (!allowed) return true;
  // An IPv4 address on an IPv6 socket arrives as ::ffff:10.0.4.12.
  const plain = String(ip || '').replace(/^::ffff:(?=\d+\.)/i, '');
  const family = net.isIP(plain);
  if (!family) return false;
  const list = new net.BlockList();
  allowed.map(parseAddress).filter(Boolean).forEach(({ address, prefix, type }) => list.addSubnet(address, prefix, type));
  return list.check(plain, family === 4 ? 'ipv4' : 'ipv6');
}

module.exports = {
  AREAS, scopeAllows, assertScope, cleanScopes, cleanAddresses, addressAllowed,
};
