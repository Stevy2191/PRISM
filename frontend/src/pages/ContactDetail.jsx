import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import api, { errMessage } from '../api/api';
import LoadMore from '../components/LoadMore';
import { initials } from '../utils/userDisplay';
import { formatPhone, formatExtension } from '../utils/formatPhone';
import { useAnyPermission, useAuth, usePermission } from '../context/AuthContext';
import ContactPortalBlock from '../components/portal/ContactPortalBlock';
import { assignableContactDepartments } from '../utils/contactDepartments';
import ContactCompanyFields from '../components/companies/ContactCompanyFields';
import ContactAssets from '../components/contacts/ContactAssets';
import { useToast } from '../context/ToastContext';
import Spinner from '../components/Spinner';
import Notice from '../components/ui/Notice';
import { useFullPageHeight } from '../hooks/useFullPageHeight';
import { formatTicketId } from '../utils/ticketId';
import DepartmentOptions from '../components/companies/DepartmentOptions';
import { fmtDate, fmtDateTime } from '../utils/formatDate';

const BG = 'var(--color-bg)';
const CARD_BG = 'var(--color-card)';
const BORDER = 'var(--color-border)';
const TEXT = 'var(--color-text-primary)';
const MUTED = 'var(--color-text-muted)';
const BLUE = 'var(--color-accent)';

// Rows loaded at a time by the growing detail lists.
const SUBLIST_STEP = 25;
const fieldStyle = { backgroundColor: 'var(--color-input-bg)', borderColor: 'var(--color-input-border)', color: TEXT };

const PRIORITY_META = {
  critical: { label: 'Urgent', color: 'var(--color-danger)' },
  high: { label: 'High', color: 'var(--color-warning)' },
  medium: { label: 'Medium', color: 'var(--color-accent)' },
  low: { label: 'Low', color: 'var(--color-text-muted)' },
};


// Deterministic accent color per department id, so a contact's avatar hints
// at their department at a glance (per the "colored by department" spec).
const DEPT_COLORS = ['var(--color-accent)', 'var(--color-relation-accent)', 'var(--color-success)', 'var(--color-warning)', 'var(--color-danger)'];
function deptColor(departmentId) {
  if (!departmentId) return MUTED;
  return DEPT_COLORS[departmentId % DEPT_COLORS.length];
}

function Avatar({ name, size = 32, color }) {
  if (!name) {
    return (
      <span className="flex flex-shrink-0 items-center justify-center rounded-full text-xs font-medium" style={{ width: size, height: size, backgroundColor: BORDER, color: MUTED }}>?</span>
    );
  }
  return (
    <span
      title={name}
      className="flex flex-shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, backgroundColor: color || BLUE, fontSize: size > 48 ? '1.25rem' : '0.75rem' }}
    >
      {initials(name)}
    </span>
  );
}

function StatusBadge({ status, statuses }) {
  const meta = statuses.find((s) => s.name === status);
  const color = meta?.color || MUTED;
  return (
    <span className="whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ backgroundColor: `color-mix(in srgb, ${color} 13%, transparent)`, color }}>
      {status}
    </span>
  );
}

function formatHours(hours) {
  if (hours === null || hours === undefined) return '—';
  if (hours < 1) return `${Math.round(hours * 60)}m`;
  if (hours < 48) return `${hours.toFixed(1)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

// ==================== Left rail: contact list ====================
// The rail lists contacts for quick navigation. Its search is resolved by the
// API rather than by filtering `contacts` here: the list endpoint returns one
// page, so a client-side filter would only ever search the first 50 names.
function ContactRail({ contacts, currentId, collapsed, onToggle, search, onSearchChange, total }) {
  const filtered = contacts;

  if (collapsed) {
    return (
      <div className="flex w-11 flex-shrink-0 flex-col items-center border-r py-3" style={{ borderColor: BORDER, backgroundColor: CARD_BG }}>
        <button type="button" onClick={onToggle} className="mb-3 text-sm" style={{ color: MUTED }} title="Expand contact list">›</button>
        {filtered.slice(0, 20).map((c) => (
          <Link key={c.id} to={`/contacts/${c.id}`} className="mb-2">
            <Avatar name={c.displayName} size={28} color={deptColor(c.departmentId)} />
          </Link>
        ))}
      </div>
    );
  }

  return (
    <div className="flex w-64 flex-shrink-0 flex-col border-r" style={{ borderColor: BORDER, backgroundColor: CARD_BG }}>
      <div className="flex items-center gap-2 border-b p-3" style={{ borderColor: BORDER }}>
        <input
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search contacts…"
          className="input h-8 flex-1 text-sm"
          style={fieldStyle}
        />
        <button type="button" onClick={onToggle} className="flex-shrink-0 text-sm" style={{ color: MUTED }} title="Collapse">‹</button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {filtered.map((c) => (
          <Link
            key={c.id}
            to={`/contacts/${c.id}`}
            className="flex items-center gap-2.5 px-3 py-2.5 text-sm"
            style={{
              backgroundColor: c.id === Number(currentId) ? 'color-mix(in srgb, var(--color-accent) 12%, transparent)' : 'transparent',
              borderLeft: c.id === Number(currentId) ? `3px solid ${BLUE}` : '3px solid transparent',
            }}
          >
            <Avatar name={c.displayName} size={26} color={deptColor(c.departmentId)} />
            <div className="min-w-0">
              <p className="truncate font-medium" style={{ color: c.id === Number(currentId) ? BLUE : TEXT }}>{c.displayName}</p>
              <p className="truncate text-xs" style={{ color: MUTED }}>{c.department?.name || 'No department'}</p>
            </div>
          </Link>
        ))}
        {filtered.length === 0 && <p className="px-3 py-4 text-sm" style={{ color: MUTED }}>No matches.</p>}
        {total > filtered.length && (
          <p className="px-3 py-3 text-xs" style={{ color: MUTED }}>
            Showing {filtered.length} of {total.toLocaleString()} — search to narrow.
          </p>
        )}
      </div>
    </div>
  );
}

// ==================== Center: properties panel ====================
// Phase 3 support tiers.
const TIER_LABEL = { full: 'Full user', light: 'Light user', none: 'Not covered' };

function PropertiesPanel({ contact, departments, assignableUsers, canEdit, onSave, onAssignDepartment, onCreateTicket, onPortalChanged }) {
  const seesBilling = usePermission('money.billing.view');
  const setsTier = usePermission('money.billing.manage');
  const [name, setName] = useState(contact.displayName);
  const [editingName, setEditingName] = useState(false);
  const [fields, setFields] = useState({
    email: contact.email || '', phone: formatPhone(contact.phone || ''), phoneExt: contact.phoneExt || '', mobile: formatPhone(contact.mobile || ''), jobTitle: contact.jobTitle || '',
  });
  const [notes, setNotes] = useState(contact.notes || '');
  const [notesSaved, setNotesSaved] = useState(true);
  const notesTimer = useRef(null);
  // Every field here saves as it changes; say so beside the one that did.
  const [savedKey, setSavedKey] = useState(null);
  const savedTimer = useRef(null);
  const save = async (key, changes) => {
    const ok = await onSave(changes);
    if (!ok) return;
    setSavedKey(key);
    clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSavedKey(null), 2500);
  };
  useEffect(() => () => clearTimeout(savedTimer.current), []);
  const saved = (key) => (savedKey === key ? <span role="status" className="ml-2 text-xs font-medium" style={{ color: 'var(--color-success)' }}>✓ Saved</span> : null);

  useEffect(() => {
    setName(contact.displayName);
    setFields({ email: contact.email || '', phone: formatPhone(contact.phone || ''), phoneExt: contact.phoneExt || '', mobile: formatPhone(contact.mobile || ''), jobTitle: contact.jobTitle || '' });
    setNotes(contact.notes || '');
  }, [contact.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveName = () => {
    setEditingName(false);
    if (name.trim() && name.trim() !== contact.displayName) save('name', { displayName: name.trim() });
  };

  const saveField = (key) => {
    if (fields[key] !== (contact[key] || '')) save(key, { [key]: fields[key] || null });
  };

  const handleNotesChange = (value) => {
    setNotes(value);
    setNotesSaved(false);
    clearTimeout(notesTimer.current);
    notesTimer.current = setTimeout(() => {
      onSave({ notes: value || null });
      setNotesSaved(true);
    }, 800);
  };

  return (
    <div
      className="w-full flex-shrink-0 space-y-5 overflow-visible border-b p-4 sm:p-5 md:w-80 md:overflow-y-auto md:border-b-0 md:border-r"
      style={{ borderColor: BORDER, backgroundColor: CARD_BG }}
    >
      {contact.isPlaceholder && (
        <Notice tone="info">
          This is the stand-in for tickets sent from the PRISM agent by people who aren&apos;t contacts yet. It can&apos;t be edited.
          To fix one: add the person as a new contact (with the email they sign in to their computer with), then change the ticket&apos;s contact to them.
        </Notice>
      )}
      <div className="flex flex-col items-center text-center">
        <Avatar name={contact.displayName} size={72} color={deptColor(contact.departmentId)} />
        {editingName ? (
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') { setName(contact.displayName); setEditingName(false); } }}
            className="input mt-3 text-center text-lg font-bold"
            style={fieldStyle}
          />
        ) : (
          <h2
            className={canEdit ? 'mt-3 cursor-pointer text-lg font-bold hover:opacity-80' : 'mt-3 text-lg font-bold'}
            style={{ color: TEXT }}
            onClick={() => canEdit && setEditingName(true)}
            title={canEdit ? 'Click to rename' : undefined}
          >
            {contact.displayName}{saved('name')}
          </h2>
        )}
        <div className="mt-2">
          <select
            value={contact.departmentId || ''}
            onChange={(e) => onAssignDepartment(e.target.value)}
            disabled={!canEdit}
            className="rounded-full border-0 px-3 py-1 text-xs font-medium disabled:cursor-default"
            style={{ backgroundColor: contact.department ? 'color-mix(in srgb, var(--color-accent) 15%, transparent)' : BORDER, color: contact.department ? BLUE : MUTED }}
          >
            <option value="">No department</option>
            <DepartmentOptions departments={departments} companyId={contact.companyId} />
          </select>
        </div>
        <ContactCompanyFields contact={contact} canEdit={canEdit} onSave={onSave} />
        {contact.status === 'inactive' && (
          <span
            className="mt-2 rounded-full px-2.5 py-0.5 text-xs font-semibold"
            style={{ backgroundColor: BORDER, color: MUTED }}
          >
            Inactive
          </span>
        )}
      </div>

      <div>
        <label htmlFor="contact-account-manager" className="mb-1 block text-xs font-semibold" style={{ color: MUTED }}>Account manager{saved('assignedTo')}</label>
        <select
          id="contact-account-manager"
          value={contact.assignedTo || ''}
          onChange={(e) => save('assignedTo', { assignedTo: e.target.value || null })}
          disabled={!canEdit}
          className="input h-9 w-full text-sm"
          style={fieldStyle}
        >
          <option value="">Nobody</option>
          {assignableUsers.map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
        </select>
      </div>

      <div className="space-y-3 border-t pt-4" style={{ borderColor: BORDER }}>
        <p className="text-xs font-semibold" style={{ color: MUTED }}>Contact details</p>
        {canEdit && <p className="text-xs" style={{ color: MUTED }}>Changes save as you make them.</p>}
        <div>
          <label className="mb-1 block text-xs" style={{ color: MUTED }}>Email{saved('email')}</label>
          <input disabled={!canEdit} className="input h-9 text-sm" style={fieldStyle} value={fields.email} onChange={(e) => setFields((f) => ({ ...f, email: e.target.value }))} onBlur={() => saveField('email')} />
        </div>
        <div>
          <label className="mb-1 block text-xs" style={{ color: MUTED }} htmlFor="contact-phone">Phone{saved('phone')}{saved('phoneExt')}</label>
          <div className="flex gap-2">
            <input id="contact-phone" disabled={!canEdit} className="input h-9 min-w-0 flex-1 text-sm" style={fieldStyle} value={fields.phone} onChange={(e) => setFields((f) => ({ ...f, phone: formatPhone(e.target.value) }))} onBlur={() => saveField('phone')} placeholder="(555) 123-4567" inputMode="tel" />
            <input aria-label="Extension" disabled={!canEdit} className="input h-9 w-20 text-sm" style={fieldStyle} value={fields.phoneExt} onChange={(e) => setFields((f) => ({ ...f, phoneExt: formatExtension(e.target.value) }))} onBlur={() => saveField('phoneExt')} placeholder="Ext." inputMode="numeric" />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs" style={{ color: MUTED }}>Mobile{saved('mobile')}</label>
          <input disabled={!canEdit} className="input h-9 text-sm" style={fieldStyle} value={fields.mobile} onChange={(e) => setFields((f) => ({ ...f, mobile: formatPhone(e.target.value) }))} onBlur={() => saveField('mobile')} placeholder="(555) 123-4567" inputMode="tel" />
        </div>
        <div>
          <label className="mb-1 block text-xs" style={{ color: MUTED }}>Job title{saved('jobTitle')}</label>
          <input disabled={!canEdit} className="input h-9 text-sm" style={fieldStyle} value={fields.jobTitle} onChange={(e) => setFields((f) => ({ ...f, jobTitle: e.target.value }))} onBlur={() => saveField('jobTitle')} />
        </div>
        {seesBilling && !contact.isPlaceholder && (
          <div>
            <label htmlFor="contact-tier" className="mb-1 block text-xs" style={{ color: MUTED }}>Support tier{saved('supportTier')}</label>
            <select
              id="contact-tier"
              disabled={!setsTier}
              className="input h-9 text-sm"
              style={fieldStyle}
              value={contact.supportTier || ''}
              onChange={(e) => save('supportTier', { supportTier: e.target.value || null })}
            >
              <option value="">{`Automatic (${TIER_LABEL[contact.effectiveSupportTier] || 'Full user'})`}</option>
              <option value="full">Full user</option>
              <option value="light">Light user</option>
              <option value="none">Not covered</option>
            </select>
          </div>
        )}
      </div>

      {!contact.isPlaceholder && <ContactPortalBlock contact={contact} onChanged={onPortalChanged} />}

      <div className="border-t pt-4" style={{ borderColor: BORDER }}>
        <div className="mb-1 flex items-center justify-between">
          <label className="text-xs font-semibold" style={{ color: MUTED }}>Notes</label>
          <span className="text-xs" style={{ color: MUTED }}>{notesSaved ? 'Saved' : 'Saving…'}</span>
        </div>
        <textarea
          disabled={!canEdit}
          value={notes}
          onChange={(e) => handleNotesChange(e.target.value)}
          className="input resize-y text-sm"
          style={{ ...fieldStyle, minHeight: '90px' }}
        />
      </div>

      <div className="space-y-1 border-t pt-4 text-xs" style={{ borderColor: BORDER, color: MUTED }}>
        <p>Created {fmtDate(contact.createdAt)}</p>
        <p>Last updated {contact.updatedAt ? contact.updatedAt.slice(0, 10) : '—'}</p>
        {contact.adSynced && (
          <p style={{ color: BLUE }}>
            Synced from Active Directory{contact.adLastSynced ? ` — last sync ${fmtDateTime(contact.adLastSynced)}` : ''}
          </p>
        )}
      </div>

      <button type="button" onClick={onCreateTicket} className="btn-primary w-full">
        Create ticket for this contact
      </button>
    </div>
  );
}

// ==================== Right: tabs ====================
function PriorityLabel({ priority }) {
  const meta = PRIORITY_META[priority] || PRIORITY_META.medium;
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap text-xs" style={{ color: MUTED }}>
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta.color }} /> {meta.label}
    </span>
  );
}

function Assignee({ user }) {
  if (!user) return <span className="whitespace-nowrap text-xs" style={{ color: MUTED }}>Unassigned</span>;
  return <Avatar name={user.displayName} size={22} />;
}

function OverviewTab({ stats, recentTickets, statuses }) {
  const cards = [
    { label: 'Total tickets', value: stats.totalTickets },
    { label: 'Open tickets', value: stats.openTickets },
    { label: 'Overdue tickets', value: stats.overdueTickets },
    { label: 'Avg resolution time', value: formatHours(stats.avgResolutionHours) },
  ];
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-navy-100 bg-surface p-4">
            <p className="text-xs" style={{ color: MUTED }}>{c.label}</p>
            <p className="mt-1 text-2xl font-bold tracking-tight" style={{ color: TEXT }}>{c.value}</p>
          </div>
        ))}
      </div>
      <div>
        <h3 className="mb-2 text-sm font-semibold" style={{ color: TEXT }}>Recent tickets</h3>
        <div className="rounded-xl border border-navy-100 bg-surface">
          <ul className="divide-y divide-navy-100">
            {recentTickets.map((t) => (
              <li key={t.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <Link to={`/tickets/${t.id}`} className="flex min-w-0 items-center gap-3 hover:underline">
                  <span className="num text-xs" style={{ color: MUTED }}>{formatTicketId(t)}</span>
                  <span className="truncate" style={{ color: TEXT }}>{t.title}</span>
                </Link>
                <div className="flex flex-shrink-0 items-center gap-3">
                  <PriorityLabel priority={t.priority} />
                  <StatusBadge status={t.status} statuses={statuses} />
                  <span style={{ color: MUTED }}>{fmtDate(t.createdAt)}</span>
                  <Assignee user={t.assignee} />
                </div>
              </li>
            ))}
            {recentTickets.length === 0 && <li className="px-4 py-6 text-center text-sm" style={{ color: MUTED }}>No tickets yet.</li>}
          </ul>
        </div>
      </div>
    </div>
  );
}

const TICKET_FILTERS = ['All', 'Open', 'Closed', 'On Hold'];

function TicketsTab({ tickets, statuses, total, onLoadMore }) {
  const [filter, setFilter] = useState('All');
  const behaviorByName = new Map(statuses.map((s) => [s.name, s.behaviorType]));
  const filtered = tickets.filter((t) => {
    if (filter === 'All') return true;
    if (filter === 'Open') return ['open', 'on_hold'].includes(behaviorByName.get(t.status));
    if (filter === 'Closed') return behaviorByName.get(t.status) === 'closed';
    if (filter === 'On Hold') return behaviorByName.get(t.status) === 'on_hold';
    return true;
  });

  return (
    <div className="space-y-3">
      <div className="flex gap-1 border-b" style={{ borderColor: BORDER }}>
        {TICKET_FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className="border-b-2 px-3 py-2 text-sm font-medium"
            style={{ borderColor: filter === f ? BLUE : 'transparent', color: filter === f ? BLUE : MUTED }}
          >
            {f}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto rounded-xl border border-navy-100 bg-surface">
        <table className="min-w-full">
          <thead>
            <tr>
              {['#', 'Title', 'Status', 'Priority', 'Assignee', 'Created', 'Updated'].map((h) => (
                <th key={h} className="px-4 py-2 text-left text-xs font-semibold" style={{ color: MUTED, borderBottom: `1px solid ${BORDER}` }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((t) => (
                <tr key={t.id} className="cursor-pointer border-t hover:bg-[var(--color-hover)]" style={{ borderColor: BORDER }}>
                  <td className="px-4 py-2.5 text-xs num" style={{ color: MUTED }}>
                    <Link to={`/tickets/${t.id}`} className="hover:underline">{formatTicketId(t)}</Link>
                  </td>
                  <td className="px-4 py-2.5 text-sm">
                    <Link to={`/tickets/${t.id}`} className="hover:underline" style={{ color: TEXT }}>{t.title}</Link>
                  </td>
                  <td className="px-4 py-2.5"><StatusBadge status={t.status} statuses={statuses} /></td>
                  <td className="px-4 py-2.5"><PriorityLabel priority={t.priority} /></td>
                  <td className="px-4 py-2.5"><Assignee user={t.assignee} /></td>
                  <td className="px-4 py-2.5 text-sm" style={{ color: MUTED }}>{fmtDate(t.createdAt)}</td>
                  <td className="px-4 py-2.5 text-sm" style={{ color: MUTED }}>{fmtDate(t.updatedAt)}</td>
                </tr>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-sm" style={{ color: MUTED }}>No tickets.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <LoadMore loaded={tickets.length} total={total} onLoadMore={onLoadMore} noun="tickets" />
    </div>
  );
}

const ACTIVITY_LABELS = {
  created: 'created this contact',
  updated: 'updated contact details',
  department_assigned: 'assigned a department',
};

function ActivityTab({ activity, total, onLoadMore }) {
  return (
    <div className="rounded-xl border border-navy-100 bg-surface">
      <ul className="divide-y divide-navy-100">
        {activity.map((a) => (
          <li key={a.id} className="flex items-center justify-between px-4 py-3 text-sm">
            <span style={{ color: TEXT }}>
              <strong>{a.user?.displayName || 'System'}</strong> {ACTIVITY_LABELS[a.action] || a.action}
              {a.detail?.departmentName && <> — {a.detail.departmentName}</>}
            </span>
            <span style={{ color: MUTED }}>{fmtDateTime(a.createdAt)}</span>
          </li>
        ))}
        {activity.length === 0 && <li className="px-4 py-6 text-center text-sm" style={{ color: MUTED }}>No activity yet.</li>}
      </ul>
      <LoadMore loaded={activity.length} total={total} onLoadMore={onLoadMore} noun="entries" />
    </div>
  );
}

// ==================== Page ====================
export default function ContactDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const canEdit = useAnyPermission(['tickets.create', 'people.edit_users']);
  const canDelete = usePermission('people.edit_users');
  const { contactDepartmentIds, hasPermission } = useAuth();
  const { showToast } = useToast();

  const [contact, setContact] = useState(null);
  const [stats, setStats] = useState(null);
  const [recentTickets, setRecentTickets] = useState([]);
  const [computers, setComputers] = useState([]);
  const [contactsList, setContactsList] = useState([]);
  const [contactsTotal, setContactsTotal] = useState(0);
  const [railSearch, setRailSearch] = useState('');
  const [departments, setDepartments] = useState([]);
  const [assignableUsers, setAssignableUsers] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [activity, setActivity] = useState([]);
  const [tab, setTab] = useState('Overview');
  const [collapsed, setCollapsed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const pageHeight = useFullPageHeight();

  // Growing page size rather than accumulated pages — same reason as the
  // ticket detail page: both lists are refetched after edits.
  const [ticketsLimit, setTicketsLimit] = useState(SUBLIST_STEP);
  const [ticketsTotal, setTicketsTotal] = useState(0);
  const [activityLimit, setActivityLimit] = useState(SUBLIST_STEP);
  const [activityTotal, setActivityTotal] = useState(0);

  // Returns the request, so callers (the Support portal block) can wait for
  // the fresh contact before saying what changed.
  const loadDetail = () => (
    api.get(`/contacts/${id}`)
      .then(({ data }) => { setContact(data.contact); setStats(data.stats); setRecentTickets(data.recentTickets); setComputers(data.assets || data.computers || []); })
      .catch((err) => setError(errMessage(err)))
      .finally(() => setLoading(false))
  );

  useEffect(() => {
    setLoading(true);
    loadDetail();
    api.get(`/contacts/${id}/tickets`, { params: { limit: ticketsLimit } })
      .then(({ data }) => { setTickets(data.tickets); setTicketsTotal(data.total); }).catch(() => {});
    api.get(`/contacts/${id}/activity`, { params: { limit: activityLimit } })
      .then(({ data }) => { setActivity(data.activity); setActivityTotal(data.total); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ticketsLimit, activityLimit]);

  useEffect(() => {
    api.get('/departments').then(({ data }) => setDepartments(data.departments)).catch(() => {});
    api.get('/users/assignable').then(({ data }) => setAssignableUsers(data.users)).catch(() => {});
    api.get('/ticket-statuses').then(({ data }) => setStatuses(data.statuses)).catch(() => {});
  }, []);

  // Rail contents, refetched as the rail's search box changes.
  useEffect(() => {
    const t = setTimeout(() => {
      const params = railSearch.trim() ? { search: railSearch.trim() } : {};
      api.get('/contacts', { params })
        .then(({ data }) => { setContactsList(data.contacts); setContactsTotal(data.total); })
        .catch(() => {});
    }, railSearch ? 250 : 0);
    return () => clearTimeout(t);
  }, [railSearch]);

  const saveContact = async (changes) => {
    try {
      const { data } = await api.patch(`/contacts/${id}`, changes);
      setContact(data.contact);
      setContactsList((prev) => prev.map((c) => (c.id === data.contact.id ? { ...c, ...data.contact } : c)));
      return true;
    } catch (err) {
      alert(errMessage(err));
      return false;
    }
  };

  const assignDepartment = async (departmentId) => {
    if (!departmentId) {
      await saveContact({ departmentId: null });
      return;
    }
    try {
      const { data } = await api.patch(`/contacts/${id}/department`, { departmentId });
      setContact(data.contact);
      showToast(`Department assigned — ${data.ticketsUpdated} ticket${data.ticketsUpdated === 1 ? '' : 's'} updated`);
      api.get(`/contacts/${id}/tickets`).then(({ data: td }) => setTickets(td.tickets)).catch(() => {});
      api.get(`/contacts/${id}/activity`, { params: { limit: activityLimit } })
        .then(({ data: ad }) => { setActivity(ad.activity); setActivityTotal(ad.total); }).catch(() => {});
    } catch (err) {
      alert(errMessage(err));
    }
  };

  const deleteContact = async (force) => {
    try {
      await api.delete(`/contacts/${id}${force ? '?force=true' : ''}`);
      navigate('/contacts');
    } catch (err) {
      if (err?.response?.data?.code === 'HAS_OPEN_TICKETS') {
        if (confirm(err.response.data.message)) deleteContact(true);
        return;
      }
      alert(errMessage(err));
    }
  };

  if (loading) return <div className="flex h-full items-center justify-center"><Spinner /></div>;
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!contact) return null;

  return (
    <div
      style={{ backgroundColor: BG, '--page-h': pageHeight }}
      className="-mx-4 -my-4 flex flex-col overflow-visible sm:-mx-6 sm:-my-8 md:h-[var(--page-h)] md:flex-row md:overflow-hidden"
    >
      <div className="hidden md:contents">
        <ContactRail
          contacts={contactsList}
          currentId={id}
          collapsed={collapsed}
          onToggle={() => setCollapsed((c) => !c)}
          search={railSearch}
          onSearchChange={setRailSearch}
          total={contactsTotal}
        />
      </div>

      <PropertiesPanel
        key={`${contact.id}-${contact.isPlaceholder ? 'p' : 'c'}`}
        contact={contact}
        departments={assignableContactDepartments(departments.filter((d) => d.companyId === contact.companyId), contactDepartmentIds, hasPermission, contact.departmentId)}
        assignableUsers={assignableUsers}
        canEdit={canEdit && !contact.isPlaceholder}
        onSave={saveContact}
        onAssignDepartment={assignDepartment}
        onCreateTicket={() => navigate(`/tickets/new?contactId=${contact.id}`)}
        onPortalChanged={loadDetail}
      />

      <div className="flex flex-1 flex-col overflow-visible md:overflow-hidden">
        <div className="flex-shrink-0 px-4 pt-4 sm:px-6 sm:pt-5">
          <div className="flex flex-wrap items-end justify-between gap-2 border-b border-navy-100">
            <div className="flex flex-wrap gap-1" role="group" aria-label="Contact sections">
              {['Overview', 'Tickets', ...(hasPermission('assets.view') ? ['Assets'] : []), 'Activity'].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  aria-pressed={tab === t}
                  className={`-mb-px flex-shrink-0 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-prism-accent ${tab === t ? 'font-semibold text-navy-900' : 'border-transparent font-medium text-navy-500 hover:text-navy-900'}`}
                  style={tab === t ? { borderBottomColor: BLUE } : undefined}
                >
                  {t}{t === 'Assets' && computers.length > 0 ? ` (${computers.length})` : ''}
                </button>
              ))}
            </div>
            {canDelete && (
              <button type="button" onClick={() => deleteContact(false)} className="btn-danger mb-2">Delete</button>
            )}
          </div>
        </div>
        <div className="flex-1 overflow-visible p-4 sm:p-6 md:overflow-y-auto">
          {tab === 'Overview' && stats && <OverviewTab stats={stats} recentTickets={recentTickets} statuses={statuses} />}
          {tab === 'Tickets' && (
            <TicketsTab
              tickets={tickets}
              statuses={statuses}
              total={ticketsTotal}
              onLoadMore={() => setTicketsLimit((n) => n + SUBLIST_STEP)}
            />
          )}
          {tab === 'Assets' && (
            <ContactAssets contact={contact} assets={computers} departments={departments} onChanged={loadDetail} />
          )}
          {tab === 'Activity' && (
            <ActivityTab
              activity={activity}
              total={activityTotal}
              onLoadMore={() => setActivityLimit((n) => n + SUBLIST_STEP)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
