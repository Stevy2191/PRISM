// A small Active Directory for tests: an LDAP server that answers the
// searches config/ldap.js sends, nested groups included. A real domain
// controller's own quirks still need a try on one.
const ldapjs = require('ldapjs');
const filters = require('@ldapjs/filter');

// ldapjs's server turns each filter into text and back, which garbles ids and
// parentheses. Hand it the filter as it arrived instead.
const parseBer = filters.parseBer;
filters.parseBer = (ber) => {
  const filter = parseBer(ber);
  filter.toString = () => filter;
  return filter;
};

const BASE = 'DC=corp,DC=example';
const NESTED = '1.2.840.113556.1.4.1941';
const BIT_AND = '1.2.840.113556.1.4.803';
const norm = (dn) => String(dn).toLowerCase().replace(/\s*,\s*/g, ',');
const bytes = (filter) => Buffer.from(filter.toBer().buffer).toString('hex');
const guidFilter = (hex) => new ldapjs.EqualityFilter({ attribute: 'objectGUID', value: Buffer.from(hex, 'hex') });

class FakeDirectory {
  constructor() { this.entries = []; this.searches = 0; }

  add(entry) { this.entries.push(entry); return entry; }

  person(username, { name = username, password = 'Directory!2026', memberOf = [], guid = null, disabled = false } = {}) {
    return this.add({
      dn: `CN=${name},OU=Staff,${BASE}`, password, guid: guid || this.nextGuid(), memberOf: memberOf.map((g) => g.dn),
      attributes: {
        objectClass: ['top', 'person', 'user'], objectCategory: 'person', cn: name, displayName: name,
        sAMAccountName: username, mail: `${username}@corp.example`, userAccountControl: disabled ? '514' : '512',
      },
    });
  }

  group(name, { memberOf = [] } = {}) {
    return this.add({
      dn: `CN=${name},OU=IT,OU=Groups,${BASE}`, guid: this.nextGuid(), memberOf: memberOf.map((g) => g.dn),
      attributes: { objectClass: ['top', 'group'], cn: name },
    });
  }

  // Bytes above 0x7f, as real ids have: they must survive the round trip.
  nextGuid() { return `ff80c3${(this.entries.length + 1).toString(16).padStart(26, '0')}`; }

  inGroup(entry, dn, seen = new Set()) {
    return (entry.memberOf || []).some((g) => {
      if (norm(g) === norm(dn)) return true;
      if (seen.has(norm(g))) return false;
      seen.add(norm(g));
      const group = this.entries.find((e) => norm(e.dn) === norm(g));
      return !!group && this.inGroup(group, dn, seen);
    });
  }

  matches(f, entry) {
    const values = [].concat(entry.attributes[f.attribute] ?? []).map((v) => v.toLowerCase());
    switch (f.type) {
      case 'AndFilter': return f.filters.every((x) => this.matches(x, entry));
      case 'OrFilter': return f.filters.some((x) => this.matches(x, entry));
      case 'NotFilter': return !this.matches(f.filter, entry);
      case 'EqualityFilter':
        return f.attribute === 'objectGUID' ? bytes(f) === bytes(guidFilter(entry.guid)) : values.includes(f.value.toLowerCase());
      case 'SubstringFilter': return values.some((v) => f.any.every((part) => v.includes(part.toLowerCase())));
      case 'ExtensibleFilter': {
        const { matchRule, matchType, matchValue } = f.json;
        if (matchRule === NESTED && matchType === 'memberOf') return this.inGroup(entry, matchValue);
        // eslint-disable-next-line no-bitwise
        if (matchRule === BIT_AND) return (Number(entry.attributes[matchType]) & Number(matchValue)) === Number(matchValue);
        throw new Error(`unknown rule ${matchRule}`);
      }
      default: throw new Error(`unexpected filter ${f.type}`);
    }
  }

  async start() {
    this.server = ldapjs.createServer();
    this.server.bind('', (req, res, next) => {
      const dn = norm(req.dn.toString());
      const right = dn === 'cn=svc' ? 'right' : this.entries.find((e) => norm(e.dn) === dn)?.password;
      if (!right || req.credentials !== right) return next(new ldapjs.InvalidCredentialsError());
      res.end();
      return next();
    });
    this.server.search('', (req, res, next) => {
      this.searches += 1;
      const base = norm(req.dn.toString());
      res.attributes = res.attributes.map((name) => name.toLowerCase()); // what res.send compares with
      try {
        let sent = 0;
        for (const e of this.entries) {
          const inScope = req.scope === 0 || req.scope === 'base' ? norm(e.dn) === base : norm(e.dn).endsWith(base);
          if (!inScope || !this.matches(req.filter, e)) continue; // eslint-disable-line no-continue
          if (req.sizeLimit && sent >= req.sizeLimit) return next(new ldapjs.SizeLimitExceededError());
          res.send({ dn: e.dn, attributes: { ...e.attributes, objectGUID: Buffer.from(e.guid, 'hex') } });
          sent += 1;
        }
        res.end();
        return next();
      } catch (err) {
        console.error('[fake directory]', err);
        return next(new ldapjs.OperationsError(err.message));
      }
    });
    await new Promise((resolve) => { this.server.listen(0, '127.0.0.1', resolve); });
    return this.server.address().port;
  }

  stop() { return new Promise((resolve) => { this.server.close(resolve); }); }
}

module.exports = { FakeDirectory, BASE };
