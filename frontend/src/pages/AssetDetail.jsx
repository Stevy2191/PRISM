import { useEffect, useRef, useState } from 'react';
import { contactLabel } from '../utils/contactLabel';
import { showPhone } from '../utils/formatPhone';
import { useCompanySummary } from '../context/CompanyContext';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { IconFile, IconUpload, IconTrash, IconDownload } from '@tabler/icons-react';
import api, { errMessage } from '../api/api';
import LoadMore from '../components/LoadMore';
import { usePermission } from '../context/AuthContext';
import Spinner from '../components/Spinner';
import Breadcrumbs from '../components/ui/Breadcrumbs';
import Button from '../components/ui/Button';
import Notice from '../components/ui/Notice';
import AssetFormModal from '../components/AssetFormModal';
import AssetDevice from '../components/assets/AssetDevice';
import AssetSoftware from '../components/assets/AssetSoftware';
import { AgentStatus, AgentBadge } from '../components/agent/agentFormat';
import ScanNow from '../components/agent/ScanNow';
import { scanPollMs } from '../components/agent/scanState';
import { StatusBadge, CategoryBadge, dateUrgencyColor } from './Assets';
import { formatTicketId, showTicketNumber } from '../utils/ticketId';
import { orgToday } from '../utils/orgDate';
import { fmtDate, fmtDateTime } from '../utils/formatDate';

const BORDER = 'var(--color-border)';
const CARD_BG = 'var(--color-card)';
const BG = 'var(--color-bg)';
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

function StatCard({ label, value, color }) {
  return (
    <div className="rounded-xl border border-navy-100 bg-surface p-4">
      <p className="text-[13px] font-medium" style={{ color: 'var(--color-text-secondary)' }}>{label}</p>
      <p className="num mt-1 text-2xl font-semibold tracking-tight" style={{ color: color || TEXT }}>{value}</p>
    </div>
  );
}

function daysLabel(days) {
  if (days === null || days === undefined) return '—';
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return 'Today';
  return `${days}d`;
}

// A label over its value: the value in a stronger weight than the label, so
// each pair reads as one item. mono for identifiers (serial, MAC address).
function Field({ label, mono = false, children }) {
  return (
    <div className="min-w-0">
      <p className="text-xs" style={{ color: MUTED }}>{label}</p>
      <div className={`mt-0.5 font-medium [overflow-wrap:anywhere] ${mono ? 'text-[13px]' : 'text-sm'}`} style={{ color: TEXT, fontFamily: mono ? 'var(--font-mono)' : undefined }}>
        {children ?? <span className="font-normal" style={{ color: MUTED }}>—</span>}
      </div>
    </div>
  );
}

// A titled group of fields in the Device info card, set off by a line.
function FieldGroup({ title, children }) {
  return (
    <section aria-label={title} className="border-t pt-4" style={{ borderColor: BORDER }}>
      <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: MUTED }}>{title}</h3>
      <div className="grid grid-cols-2 gap-x-6 gap-y-4">{children}</div>
    </section>
  );
}

// Subscription renewal uses its own thresholds — green >60 days, amber
// 30-60, red <30 or past due — distinct from dateUrgencyColor's 90-day
// warranty/replacement threshold (see Assets.jsx).
function subscriptionUrgencyColor(dateStr) {
  if (!dateStr) return MUTED;
  const days = Math.round((new Date(`${dateStr}T00:00:00`) - new Date(new Date().toDateString())) / 86400000);
  if (days < 30) return 'var(--color-danger)';
  if (days <= 60) return 'var(--color-warning)';
  return 'var(--color-success)';
}

const SUBSCRIPTION_FIELD_KEYS = new Set(['subscriptionProvider', 'subscriptionCost', 'billingCycle', 'nextRenewalDate', 'autoRenews']);

function formatFieldValue(field, value) {
  if (value === undefined || value === null || value === '') return null;
  if (field.fieldType === 'toggle') return value === 'true' || value === true ? 'Yes' : 'No';
  return value;
}

export default function AssetDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const canEdit = usePermission('assets.edit');
  const canDelete = usePermission('assets.delete');
  const canLinkTickets = usePermission('assets.link_tickets');
  const canManageDevices = usePermission('devices.manage');

  const [asset, setAsset] = useState(null);
  const [stats, setStats] = useState(null);
  // The PRISM agent (8a): its status, and which fields it owns.
  const [device, setDevice] = useState(null);
  const [agentFields, setAgentFields] = useState([]);
  const [categories, setCategories] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('overview');
  const [showEditForm, setShowEditForm] = useState(false);
  const [deleteWarning, setDeleteWarning] = useState(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = () => {
    api.get(`/assets/${id}`)
      .then(({ data }) => { setAsset(data.asset); setStats(data.stats); setDevice(data.device || null); setAgentFields(data.agentFields || []); })
      .catch((err) => setError(errMessage(err)))
      .finally(() => setLoading(false));
  };
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  // While a Scan now is pending, look again every so often so the fresh
  // details appear without a refresh.
  const pollMs = scanPollMs(device);
  useEffect(() => {
    if (!pollMs) return undefined;
    const t = setInterval(load, pollMs);
    return () => clearInterval(t);
  }, [pollMs, id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api.get('/assets/categories').then(({ data }) => setCategories(data.categories)).catch(() => {});
    api.get('/departments').then(({ data }) => setDepartments(data.departments)).catch(() => {});
  }, []);

  const patchAsset = async (changes) => {
    try {
      const { data } = await api.patch(`/assets/${id}`, changes);
      setAsset(data.asset);
    } catch (err) {
      alert(errMessage(err));
    }
  };

  const deleteAsset = async (force) => {
    setDeleting(true);
    try {
      await api.delete(`/assets/${id}`, { params: force ? { force: 'true' } : {} });
      navigate('/assets');
    } catch (err) {
      if (err?.response?.data?.code === 'HAS_LINKED_TICKETS') {
        setDeleteWarning(err.response.data);
      } else {
        alert(errMessage(err));
        setShowDeleteConfirm(false);
      }
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <div className="flex h-64 items-center justify-center"><Spinner /></div>;
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!asset) return null;

  return (
    <div className="mx-auto max-w-[1280px] space-y-5 lg:px-6">
      <div>
        <Breadcrumbs items={[{ label: 'Assets', to: '/assets' }, { label: asset.assetTag, id: true }]} />
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="num text-sm font-semibold" style={{ color: MUTED }}>{asset.assetTag}</span>
              <CategoryBadge category={asset.category} />
              <StatusBadge status={asset.status} />
              {device && <AgentStatus device={device} />}
              {device && device.status !== 'revoked' && <AgentBadge />}
            </div>
            <h1 className="page-title mt-1 break-words">{asset.name}</h1>
          </div>
          <div className="flex flex-shrink-0 gap-2">
            {(canEdit || canManageDevices) && <ScanNow device={device} size="md" onRequested={(d) => setDevice((prev) => ({ ...prev, ...d }))} />}
            {canEdit && <Button onClick={() => setShowEditForm(true)}>Edit</Button>}
            {canDelete && <button type="button" onClick={() => { setShowDeleteConfirm(true); setDeleteWarning(null); }} className="btn-danger">Delete</button>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Total tickets linked" value={stats.totalTicketsLinked} />
        <StatCard label="Open tickets linked" value={stats.openTicketsLinked} />
        <StatCard
          label="Warranty expiry"
          value={daysLabel(stats.daysUntilWarrantyExpiry)}
          color={stats.daysUntilWarrantyExpiry !== null && stats.daysUntilWarrantyExpiry < 0 ? 'var(--color-danger)' : undefined}
        />
        <StatCard
          label="Replacement due"
          value={daysLabel(stats.daysUntilReplacement)}
          color={stats.daysUntilReplacement !== null && stats.daysUntilReplacement < 0 ? 'var(--color-danger)' : undefined}
        />
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-navy-100">
        {[
          ['overview', 'Overview'],
          // Agent-managed computers: the Device tab, and Software on its own.
          ...(device ? [['device', 'Device'], ['software', `Software${device.softwareCount ? ` ${device.softwareCount}` : ''}`]] : []),
          ['tickets', 'Tickets'], ['activity', 'Activity'],
          ['attachments', 'Attachments'], ['checkouts', 'Checkout History'],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            aria-pressed={tab === key}
            className={`-mb-px flex-shrink-0 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-prism-accent ${tab === key ? 'font-semibold text-navy-900' : 'border-transparent font-medium text-navy-500 hover:text-navy-900'}`}
            style={tab === key ? { borderBottomColor: BLUE } : undefined}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && <OverviewTab asset={asset} departments={departments} onPatch={patchAsset} onCheckedOut={load} />}
      {tab === 'device' && device && <AssetDevice assetId={id} asset={asset} />}
      {tab === 'software' && device && <AssetSoftware assetId={id} lastInventoryAt={device.lastInventoryAt} />}
      {tab === 'tickets' && <TicketsTab assetId={id} asset={asset} canLinkTickets={canLinkTickets} navigate={navigate} />}
      {tab === 'activity' && <ActivityTab assetId={id} />}
      {tab === 'attachments' && <AttachmentsTab assetId={id} />}
      {tab === 'checkouts' && <CheckoutsTab assetId={id} asset={asset} onChanged={load} />}

      {showEditForm && (
        <AssetFormModal
          asset={asset}
          categories={categories}
          departments={departments}
          agentFields={agentFields}
          onClose={() => setShowEditForm(false)}
          onSaved={(updated) => { setAsset(updated); setShowEditForm(false); }}
        />
      )}

      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 sm:p-4" onClick={() => setShowDeleteConfirm(false)}>
          <div className="max-h-[100dvh] w-full overflow-y-auto rounded-none bg-surface p-5 shadow-lg sm:max-h-[90vh] sm:max-w-md sm:rounded-lg" onClick={(e) => e.stopPropagation()}>
            <h2 className="mb-2 text-base font-semibold text-navy-900">Delete &quot;{asset.name}&quot;?</h2>
            {deleteWarning ? (
              <p className="mb-4 text-sm text-red-700">{deleteWarning.message}</p>
            ) : (
              <p className="mb-4 text-sm text-navy-600">This cannot be undone.</p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowDeleteConfirm(false)} className="btn-secondary">Cancel</button>
              <button type="button" onClick={() => deleteAsset(!!deleteWarning)} disabled={deleting} className="btn-danger">
                {deleting ? 'Deleting…' : deleteWarning ? 'Delete anyway' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function OverviewTab({ asset, departments, onPatch, onCheckedOut }) {
  const [notes, setNotes] = useState(asset.notes || '');
  const notesTimer = useRef(null);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);

  useEffect(() => setNotes(asset.notes || ''), [asset.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleNotesChange = (value) => {
    setNotes(value);
    clearTimeout(notesTimer.current);
    notesTimer.current = setTimeout(() => onPatch({ notes: value || null }), 800);
  };

  const allFieldValues = asset.fieldValues || [];
  const subscriptionValues = allFieldValues.filter((fv) => SUBSCRIPTION_FIELD_KEYS.has(fv.field?.fieldKey));
  const deviceValues = allFieldValues.filter((fv) => !SUBSCRIPTION_FIELD_KEYS.has(fv.field?.fieldKey));
  const renewalValue = subscriptionValues.find((fv) => fv.field?.fieldKey === 'nextRenewalDate');

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div className="space-y-4 rounded-xl border p-5 border-navy-100 bg-surface">
        <h2 className="font-semibold" style={{ color: TEXT }}>Device info</h2>
        <FieldGroup title="Hardware">
          <Field label="Make">{asset.make}</Field>
          <Field label="Model">{asset.model}</Field>
          <Field label="Serial number" mono>{asset.serialNumber}</Field>
          <Field label="Firmware version">{asset.firmwareVersion}</Field>
          <Field label="Processor">{asset.processor}</Field>
          <Field label="RAM">{asset.ram}</Field>
          <Field label="Storage">{asset.storage}</Field>
          {asset.deployedDate && <Field label="Deployed date">{asset.deployedDate}</Field>}
        </FieldGroup>
        <FieldGroup title="Operating system">
          <Field label="Operating system">{asset.operatingSystem}</Field>
          <Field label="Version">{asset.osVersion}</Field>
        </FieldGroup>
        <FieldGroup title="Network">
          <Field label="IP address" mono>{asset.ipAddress}</Field>
          <Field label="MAC address" mono>{asset.macAddress}</Field>
        </FieldGroup>
        <FieldGroup title="Management">
          <Field label="Managed">{asset.isManaged ? `Yes · ${asset.mdm?.name || ''}` : 'No'}</Field>
          {asset.isManaged && <Field label="MDM device ID" mono>{asset.mdmLink ? <a href={asset.mdmLink} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-accent)' }}>{asset.mdmDeviceId} ↗</a> : asset.mdmDeviceId}</Field>}
        </FieldGroup>
        {asset.hasCellular && (
          <FieldGroup title="Cellular">
            <Field label="IMEI" mono>{asset.imei}</Field>
            <Field label="Phone number" mono>{showPhone(asset.phoneNumber)}</Field>
            <Field label="Carrier">{asset.carrier?.name}</Field>
          </FieldGroup>
        )}
        {deviceValues.length > 0 && (
          <FieldGroup title="More details">
            {deviceValues.map((fv) => (
              <Field key={fv.id} label={fv.field?.label}>{formatFieldValue(fv.field, fv.value)}</Field>
            ))}
          </FieldGroup>
        )}
        <div className="border-t pt-4" style={{ borderColor: BORDER }}>
          <p className="text-xs font-medium" style={{ color: MUTED }}>Notes</p>
          <textarea
            className="input mt-1 resize-y text-sm"
            style={{ ...fieldStyle, minHeight: '90px' }}
            value={notes}
            onChange={(e) => handleNotesChange(e.target.value)}
          />
        </div>
      </div>

      <div className="space-y-4 rounded-xl border p-5 border-navy-100 bg-surface">
        <h2 className="font-semibold" style={{ color: TEXT }}>Assignment &amp; lifecycle</h2>
        <div>
          <p className="text-xs font-medium" style={{ color: MUTED }}>Assigned to</p>
          <div className="mt-0.5 flex items-center justify-between gap-2">
            <p className="text-sm" style={{ color: TEXT }}>
              {asset.assignedToContact ? `${asset.assignedToContact.displayName} (Contact)`
                : asset.assignedToUser ? `${asset.assignedToUser.displayName} (User)`
                : <span style={{ color: MUTED }}>Unassigned</span>}
            </p>
            {asset.assignedToContact && (
              <button type="button" onClick={() => setShowCheckoutModal(true)} className="btn-secondary flex-shrink-0 text-xs">Check out</button>
            )}
          </div>
          <p className="mt-1 text-xs" style={{ color: MUTED }}>Use Edit to change assignment.</p>
        </div>
        <Field label="Department">{asset.department?.name}</Field>
        <Field label="Location">
          {[asset.locationBuilding, asset.locationFloor && `Floor ${asset.locationFloor}`, asset.locationRoom && `Room ${asset.locationRoom}`].filter(Boolean).join(' · ') || undefined}
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Purchase date">{asset.purchaseDate}</Field>
          <Field label="Purchase price">{asset.purchasePrice ? `$${Number(asset.purchasePrice).toLocaleString()}` : undefined}</Field>
        </div>
        <Field label="Vendor">{asset.vendorName}</Field>
        <div>
          <p className="text-xs font-medium" style={{ color: MUTED }}>Warranty expiry date</p>
          <p className="mt-0.5 text-sm" style={{ color: dateUrgencyColor(asset.warrantyExpiryDate) }}>{asset.warrantyExpiryDate || '—'}</p>
        </div>
        <div>
          <p className="text-xs font-medium" style={{ color: MUTED }}>Replacement plan date</p>
          <p className="mt-0.5 text-sm" style={{ color: dateUrgencyColor(asset.replacementPlanDate) }}>{asset.replacementPlanDate || '—'}</p>
        </div>
        <div>
          <p className="mb-1 text-xs font-medium" style={{ color: MUTED }}>Status</p>
          <select
            className="input h-9 w-full text-sm"
            style={fieldStyle}
            value={asset.status}
            onChange={(e) => {
              const status = e.target.value;
              if (status !== 'on_hold') { onPatch({ status }); return; }
              const holdReason = window.prompt('Why is the device on hold?');
              if (holdReason && holdReason.trim()) onPatch({ status, holdReason: holdReason.trim() });
            }}
          >
            <option value="active">Active</option>
            <option value="in_repair">In repair</option>
            <option value="retired">Retired</option>
            <option value="in_storage">In storage</option>
            <option value="ready_to_issue">Ready to issue</option>
            <option value="on_hold">On hold</option>
            <option value="lost">Lost</option>
          </select>
          {asset.status === 'on_hold' && asset.holdReason && <p className="mt-1 text-xs" style={{ color: 'var(--color-warning)' }}>On hold: {asset.holdReason}</p>}
        </div>
      </div>

      {subscriptionValues.length > 0 && (
        <div className="space-y-4 rounded-xl border p-5 lg:col-span-2 border-navy-100 bg-surface">
          <h2 className="font-semibold" style={{ color: TEXT }}>Subscription</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {subscriptionValues.map((fv) => (
              <div key={fv.id}>
                <p className="text-xs font-medium" style={{ color: MUTED }}>{fv.field?.label}</p>
                <p
                  className="mt-0.5 text-sm"
                  style={{ color: fv.field?.fieldKey === 'nextRenewalDate' ? subscriptionUrgencyColor(fv.value) : TEXT }}
                >
                  {formatFieldValue(fv.field, fv.value) ?? <span style={{ color: MUTED }}>—</span>}
                </p>
              </div>
            ))}
          </div>
          {renewalValue?.value && (() => {
            const renewalColor = subscriptionUrgencyColor(renewalValue.value);
            return (
              <p className="text-xs" style={{ color: renewalColor }}>
                {renewalColor === 'var(--color-danger)' ? 'Renews soon or overdue'
                  : renewalColor === 'var(--color-warning)' ? 'Renewing within 60 days'
                  : 'Renewal not due soon'}
              </p>
            );
          })()}
        </div>
      )}

      {showCheckoutModal && (
        <CheckoutModal
          assetId={asset.id}
          contact={asset.assignedToContact}
          onClose={() => setShowCheckoutModal(false)}
          onCheckedOut={() => { setShowCheckoutModal(false); onCheckedOut?.(); }}
        />
      )}
    </div>
  );
}

const CHECKOUT_EMAIL_BODY = 'Please find attached your equipment checkout form. Please print it, sign it and return it to the IT department.';

// The checkout form in the browser's PDF viewer, to print and sign there and
// then. Opened in the click itself (so it isn't blocked as a pop-up), then
// recorded as printed.
function printCheckoutForm(assetId, checkout) {
  window.open(`/api/v1/assets/${assetId}/attachments/${checkout.formAttachmentId}/download?inline=1`, '_blank', 'noopener');
  return api.post(`/assets/${assetId}/checkouts/${checkout.id}/printed`).catch(() => {});
}

// Checkout, then (when a form was generated) a choice: print it to sign now,
// with the person here, or email it for them to print, sign and return.
function CheckoutModal({ assetId, contact, onClose, onCheckedOut }) {
  const [step, setStep] = useState('form'); // 'form' | 'ready' | 'email' | 'printed'
  const [checkedOutAt, setCheckedOutAt] = useState(orgToday());
  const [notes, setNotes] = useState('');
  const [generateForm, setGenerateForm] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [checkout, setCheckout] = useState(null);
  const [attachment, setAttachment] = useState(null);
  const [emailTo, setEmailTo] = useState(contact?.email || '');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState(CHECKOUT_EMAIL_BODY);
  const [sending, setSending] = useState(false);

  const submitCheckout = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const { data } = await api.post(`/assets/${assetId}/checkouts`, {
        contactId: contact.id, checkedOutAt, notes: notes || undefined, generateForm,
      });
      if (data.attachment) {
        setCheckout(data.checkout);
        setAttachment(data.attachment);
        setEmailSubject(`Equipment Checkout Form — ${data.checkout.asset?.assetTag || ''} ${data.checkout.asset?.name || ''}`.trim());
        setStep('ready');
      } else {
        onCheckedOut();
      }
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const sendForm = async () => {
    setSending(true);
    setError('');
    try {
      await api.post(`/assets/${assetId}/checkouts/${checkout.id}/send-form`, {
        to: emailTo, subject: emailSubject, body: emailBody,
      });
      onCheckedOut();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 sm:p-4" onClick={onClose}>
      <div className="max-h-[100dvh] w-full overflow-y-auto rounded-none p-5 sm:max-h-[90vh] sm:max-w-md sm:rounded-lg" style={{ backgroundColor: CARD_BG }} onClick={(e) => e.stopPropagation()}>
        {error && <Notice tone="bad" className="mb-3">{error}</Notice>}

        {step === 'form' ? (
          <form onSubmit={submitCheckout} className="space-y-3">
            <h2 className="text-base font-semibold" style={{ color: TEXT }}>Check out equipment</h2>
            <div>
              <p className="mb-1 text-xs font-medium" style={{ color: MUTED }}>Contact</p>
              <p className="text-sm" style={{ color: TEXT }}>{contact?.displayName}</p>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium" style={{ color: TEXT }}>Checkout date</label>
              <input type="date" className="input" style={fieldStyle} value={checkedOutAt} max={orgToday()} onChange={(e) => setCheckedOutAt(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium" style={{ color: TEXT }}>Notes</label>
              <textarea className="input resize-y" style={{ ...fieldStyle, minHeight: '70px' }} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm" style={{ color: TEXT }}>
              <input type="checkbox" checked={generateForm} onChange={(e) => setGenerateForm(e.target.checked)} className="h-4 w-4" />
              Generate checkout form
            </label>
            <div className="flex justify-end gap-2 border-t pt-3" style={{ borderColor: BORDER }}>
              <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Checking out…' : 'Check out'}</button>
            </div>
          </form>
        ) : step === 'email' ? (
          <div className="space-y-3">
            <h2 className="text-base font-semibold" style={{ color: TEXT }}>Email checkout form</h2>
            <p className="text-sm" style={{ color: MUTED }}>{contact?.displayName} gets the form as a PDF to print, sign and return.</p>
            <div>
              <label htmlFor="checkout-email-to" className="mb-1 block text-sm font-medium" style={{ color: TEXT }}>To</label>
              <input id="checkout-email-to" className="input" style={fieldStyle} value={emailTo} onChange={(e) => setEmailTo(e.target.value)} />
            </div>
            <div>
              <label htmlFor="checkout-email-subject" className="mb-1 block text-sm font-medium" style={{ color: TEXT }}>Subject</label>
              <input id="checkout-email-subject" className="input" style={fieldStyle} value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} />
            </div>
            <div>
              <label htmlFor="checkout-email-message" className="mb-1 block text-sm font-medium" style={{ color: TEXT }}>Message</label>
              <textarea id="checkout-email-message" className="input resize-y" style={{ ...fieldStyle, minHeight: '80px' }} value={emailBody} onChange={(e) => setEmailBody(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2 border-t pt-3" style={{ borderColor: BORDER }}>
              <button type="button" onClick={() => setStep('ready')} className="btn-secondary">Back</button>
              <button type="button" onClick={sendForm} disabled={sending || !emailTo} className="btn-primary">{sending ? 'Sending…' : 'Send'}</button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <h2 className="text-base font-semibold" style={{ color: TEXT }}>Checkout form ready</h2>
            {step === 'printed' ? (
              <Notice tone="info">
                The form opened in a new tab: print it there for {contact?.displayName} to sign. When it&apos;s signed,
                use <b>Upload signed copy</b> in Checkout History (a scan or a photo).
              </Notice>
            ) : (
              <p className="text-sm" style={{ color: MUTED }}>
                Saved to this asset&apos;s attachments. Print it if {contact?.displayName} is here to sign now, or email it for them to print, sign and return.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn-primary" onClick={() => { printCheckoutForm(assetId, checkout); setStep('printed'); }}>
                {step === 'printed' ? 'Print again' : 'Print'}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setStep('email')} disabled={!attachment}>Email…</button>
            </div>
            <div className="flex justify-end border-t pt-3" style={{ borderColor: BORDER }}>
              <button type="button" onClick={onCheckedOut} className="btn-secondary">Done</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function TicketsTab({ assetId, asset, canLinkTickets, navigate }) {
  const [tickets, setTickets] = useState([]);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(SUBLIST_STEP);
  const [loading, setLoading] = useState(true);
  const [showLink, setShowLink] = useState(false);

  const load = () => {
    setLoading(true);
    api.get(`/assets/${assetId}/tickets`, { params: { limit } })
      .then(({ data }) => { setTickets(data.tickets); setTotal(data.total); })
      .finally(() => setLoading(false));
  };
  useEffect(load, [assetId, limit]); // eslint-disable-line react-hooks/exhaustive-deps

  const unlink = async (ticketId) => {
    if (!confirm('Unlink this ticket from the asset?')) return;
    await api.delete(`/assets/${assetId}/tickets/${ticketId}`);
    load();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold" style={{ color: TEXT }}>Linked tickets</h2>
        <div className="flex gap-2">
          {canLinkTickets && <button type="button" onClick={() => setShowLink(true)} className="btn-secondary text-sm">+ Link ticket</button>}
          <button
            type="button"
            onClick={() => navigate(`/tickets/new?assetId=${assetId}`)}
            className="btn-primary text-sm"
          >
            Create ticket for this asset
          </button>
        </div>
      </div>

      {loading ? (
        <Spinner />
      ) : tickets.length === 0 ? (
        <div className="rounded-xl border border-navy-100 bg-surface p-8 text-center text-sm" style={{ color: MUTED }}>
          No tickets linked yet.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-navy-100 bg-surface">
          <table className="min-w-full">
            <thead>
              <tr>
                {['#', 'Title', 'Status', 'Priority', 'Assignee', 'Created', ''].map((h) => (
                  <th key={h} className="whitespace-nowrap px-4 py-3 text-left text-xs font-semibold" style={{ borderBottom: `1px solid ${BORDER}`, color: MUTED }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tickets.map((t) => (
                <tr key={t.id} style={{ borderBottom: `1px solid ${BORDER}` }} className="hover:bg-[var(--color-hover)]">
                  <td className="whitespace-nowrap px-4 py-3 num text-xs" style={{ color: MUTED }}>
                    <Link to={`/tickets/${t.id}`} className="hover:underline">{formatTicketId(t)}</Link>
                  </td>
                  <td className="px-4 py-3 text-sm">
                    <Link to={`/tickets/${t.id}`} className="hover:underline" style={{ color: TEXT }}>{t.restricted ? 'Restricted ticket' : t.title}</Link>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-sm" style={{ color: TEXT }}>{t.restricted ? '—' : t.status}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-sm" style={{ color: t.restricted ? MUTED : (PRIORITY_META[t.priority] || PRIORITY_META.medium).color }}>
                    {t.restricted ? '—' : (PRIORITY_META[t.priority] || PRIORITY_META.medium).label}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-sm" style={{ color: MUTED }}>{t.restricted ? '—' : (t.assignee?.displayName || 'Unassigned')}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-sm" style={{ color: MUTED }}>{t.restricted ? '—' : fmtDate(t.createdAt)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right text-sm">
                    {canLinkTickets && <button type="button" onClick={() => unlink(t.id)} style={{ color: 'var(--color-danger)' }}>Unlink</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <LoadMore loaded={tickets.length} total={total} onLoadMore={() => setLimit((n) => n + SUBLIST_STEP)} noun="tickets" />
        </div>
      )}

      {showLink && (
        <LinkTicketModal assetId={assetId} onClose={() => setShowLink(false)} onLinked={() => { setShowLink(false); load(); }} />
      )}
    </div>
  );
}

function LinkTicketModal({ assetId, onClose, onLinked }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!query.trim()) { setResults([]); return; }
    const t = setTimeout(() => {
      api.get('/tickets', { params: { search: query.trim() } })
        .then(({ data }) => setResults(data.tickets.slice(0, 10)))
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const link = async (ticketId) => {
    setLinking(true);
    setError('');
    try {
      await api.post(`/assets/${assetId}/tickets`, { ticketId });
      onLinked();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLinking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 sm:p-4" onClick={onClose}>
      <div className="max-h-[100dvh] w-full overflow-y-auto rounded-none p-5 sm:max-h-[90vh] sm:max-w-md sm:rounded-lg" style={{ backgroundColor: CARD_BG }} onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-3 text-base font-semibold" style={{ color: TEXT }}>Link a ticket</h2>
        {error && <Notice tone="bad" className="mb-3">{error}</Notice>}
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by ticket number or title…"
          className="input h-9 text-sm"
          style={fieldStyle}
          autoFocus
        />
        <div className="mt-2 max-h-72 space-y-1 overflow-y-auto">
          {results.map((t) => (
            <button
              key={t.id}
              type="button"
              disabled={linking}
              onClick={() => link(t.id)}
              className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left hover:bg-[var(--color-hover)]"
            >
              <span className="min-w-0">
                <span className="mr-2 num text-xs" style={{ color: MUTED }}>{formatTicketId(t)}</span>
                <span className="text-sm" style={{ color: TEXT }}>{t.title}</span>
              </span>
            </button>
          ))}
          {query.trim() && results.length === 0 && (
            <p className="px-3 py-2 text-sm" style={{ color: MUTED }}>No tickets found.</p>
          )}
        </div>
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onClose} className="btn-secondary">Close</button>
        </div>
      </div>
    </div>
  );
}

const ACTIVITY_LABEL = {
  created: 'Asset created',
  updated: 'Fields updated',
  status_changed: 'Status changed',
  assignment_changed: 'Assignment changed',
  ticket_linked: 'Ticket linked',
  ticket_unlinked: 'Ticket unlinked',
  checked_out: 'Checked out',
  checked_in: 'Checked in',
  checkout_form_generated: 'Checkout form generated',
  checkout_form_sent: 'Checkout form sent',
  checkout_form_received: 'Checkout form received',
  attachment_added: 'Attachment added',
  attachment_removed: 'Attachment removed',
  subscription_alert_ticket_created: 'Subscription renewal alert created',
  agent_inventory: 'Updated by the PRISM agent',
  agent_revoked: 'Agent revoked',
  agent_person_confirmed: 'Person confirmed',
  agent_person_removed: 'Person removed',
};

function activityDescription(a) {
  const d = a.detail || {};
  if (a.action === 'created') return `Asset ${d.assetTag || ''} "${d.name || ''}" created`;
  if (a.action === 'status_changed') return `Status changed from "${d.from}" to "${d.to}"`;
  if (a.action === 'assignment_changed') return 'Assignment changed';
  if (a.action === 'ticket_linked' || a.action === 'ticket_unlinked') return `Ticket ${showTicketNumber(d.ticketNumber)}${d.ticketTitle ? ` — ${d.ticketTitle}` : ''}`;
  if (a.action === 'updated') return `Updated: ${(d.fields || []).join(', ')}`;
  if (a.action === 'checked_out') return `Checked out to ${d.contactName || 'a contact'}`;
  if (a.action === 'checkout_form_sent') return `Sent to ${d.to || ''}`;
  if (a.action === 'attachment_added' || a.action === 'attachment_removed') return d.originalName || '';
  if (a.action === 'agent_inventory') return `Changed: ${(d.changed || []).join(', ')}`;
  if (a.action === 'agent_revoked') return `${d.hostname || 'This computer'} can no longer report to PRISM`;
  if (a.action === 'agent_person_confirmed') return `${d.account} now sees their tickets on this computer`;
  if (a.action === 'agent_person_removed') return `${d.account} no longer sees tickets on this computer`;
  if (a.action === 'subscription_alert_ticket_created') return `Ticket ${showTicketNumber(d.ticketNumber)} created — renews ${d.renewalDate}`;
  return a.action;
}

function formatFileSize(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ---- Attachments tab ----

function AttachmentsTab({ assetId }) {
  const [attachments, setAttachments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const inputRef = useRef(null);

  const load = () => {
    // Attachment lists are short and are rendered as a complete set (with a
    // drop zone), so they ask for everything rather than paging.
    api.get(`/assets/${assetId}/attachments`, { params: { limit: 'all' } })
      .then(({ data }) => setAttachments(data.attachments)).finally(() => setLoading(false));
  };
  useEffect(load, [assetId]); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (file) => {
    setUploadError('');
    const fd = new FormData();
    fd.append('file', file);
    try {
      await api.post(`/assets/${assetId}/attachments`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      load();
    } catch (err) {
      setUploadError(errMessage(err));
    }
  };
  const handleFiles = (files) => Array.from(files).forEach((f) => upload(f));

  const remove = async (attachmentId) => {
    if (!confirm('Delete this attachment?')) return;
    await api.delete(`/assets/${assetId}/attachments/${attachmentId}`);
    load();
  };

  if (loading) return <Spinner />;

  return (
    <div className="space-y-3">
      {uploadError && <Notice tone="bad">{uploadError}</Notice>}
      {attachments.length === 0 ? (
        <div className="rounded-xl border border-navy-100 bg-surface p-8 text-center text-sm" style={{ color: MUTED }}>
          No attachments yet — invoices, receipts, warranty documents, signed checkout forms, or photos of the equipment.
        </div>
      ) : (
        <div className="space-y-2">
          {attachments.map((a) => (
            <div key={a.id} className="flex items-center gap-3 rounded-xl border p-3 border-navy-100 bg-surface">
              <IconFile size={24} style={{ color: MUTED, flexShrink: 0 }} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" style={{ color: TEXT }}>{a.originalName}</p>
                <p className="text-xs" style={{ color: MUTED }}>
                  {formatFileSize(a.size)} · Uploaded by {a.uploadedBy?.displayName || 'System'} · {fmtDate(a.createdAt)}
                </p>
              </div>
              <a
                href={`/api/v1/assets/${assetId}/attachments/${a.id}/download`}
                className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md hover:bg-[var(--color-hover)]"
                style={{ color: BLUE }}
                title="Download"
              >
                <IconDownload size={16} />
              </a>
              <button
                type="button"
                onClick={() => remove(a.id)}
                className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md hover:bg-[var(--color-hover)]"
                style={{ color: 'var(--color-danger)' }}
                title="Delete"
              >
                <IconTrash size={16} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFiles(e.dataTransfer.files); }}
        onClick={() => inputRef.current?.click()}
        className="cursor-pointer rounded-md border-2 border-dashed p-6 text-center"
        style={{ borderColor: dragOver ? BLUE : BORDER, backgroundColor: dragOver ? 'color-mix(in srgb, var(--color-accent) 8%, var(--color-bg))' : BG }}
      >
        <IconUpload size={22} style={{ color: MUTED, margin: '0 auto' }} />
        <p className="mt-2 text-sm" style={{ color: TEXT }}>Drag &amp; drop files here or browse</p>
        <p className="mt-1 text-xs" style={{ color: MUTED }}>PDF, JPG, PNG, DOCX, XLSX — max 25MB</p>
        <input ref={inputRef} type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" className="hidden" onChange={(e) => { handleFiles(e.target.files); e.target.value = ''; }} />
      </div>
    </div>
  );
}

// ---- Checkout History tab ----

function CheckoutsTab({ assetId, asset, onChanged }) {
  const [checkouts, setCheckouts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [sendPrompt, setSendPrompt] = useState(null); // the checkout whose form to email
  const uploadFor = useRef(null); // the checkout a signed copy is being chosen for
  const fileInput = useRef(null);
  const [checkInTarget, setCheckInTarget] = useState(null); // checkout being checked in
  const [editTarget, setEditTarget] = useState(null); // checkout being edited

  const [checkoutLimit, setCheckoutLimit] = useState(SUBLIST_STEP);
  const [checkoutTotal, setCheckoutTotal] = useState(0);

  const load = () => {
    setLoading(true);
    api.get(`/assets/${assetId}/checkouts`, { params: { limit: checkoutLimit } }).then(({ data }) => {
      setCheckouts(data.checkouts);
      setCheckoutTotal(data.total);
    }).finally(() => setLoading(false));
  };
  useEffect(load, [assetId, checkoutLimit]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (checkoutId, fn) => {
    setBusyId(checkoutId);
    setError('');
    try {
      await fn();
      load();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  };
  const markReceived = (checkoutId) => act(checkoutId, () => api.patch(`/assets/${assetId}/checkouts/${checkoutId}`, { formReceived: true }));
  const createForm = (checkoutId) => act(checkoutId, () => api.post(`/assets/${assetId}/checkouts/${checkoutId}/form`));
  const print = (c) => act(c.id, () => printCheckoutForm(assetId, c));
  const chooseSigned = (c) => { uploadFor.current = c; fileInput.current?.click(); };
  const uploadSigned = (e) => {
    const file = e.target.files?.[0];
    const c = uploadFor.current;
    e.target.value = '';
    if (!file || !c) return;
    const fd = new FormData();
    fd.append('file', file);
    act(c.id, () => api.post(`/assets/${assetId}/checkouts/${c.id}/signed`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }));
  };
  const fileUrl = (a) => `/api/v1/assets/${assetId}/attachments/${a.id}/download`;

  if (loading) return <Spinner />;

  return (
    <div className="space-y-3">
      {error && <Notice tone="bad">{error}</Notice>}
      <input ref={fileInput} type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden" aria-label="Signed checkout form file" onChange={uploadSigned} />
      {checkouts.length === 0 ? (
        <div className="rounded-xl border border-navy-100 bg-surface p-8 text-center text-sm" style={{ color: MUTED }}>
          No checkout history yet.
        </div>
      ) : (
        <div className="space-y-2">
          {checkouts.map((c) => {
            const active = !c.checkedInAt;
            const durationDays = c.checkedInAt
              ? Math.round((new Date(c.checkedInAt) - new Date(c.checkedOutAt)) / 86400000)
              : Math.round((Date.now() - new Date(c.checkedOutAt)) / 86400000);
            return (
              <div key={c.id} className="rounded-xl border p-4" style={{ backgroundColor: CARD_BG, borderColor: active ? BLUE : BORDER }}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium" style={{ color: TEXT }}>
                      {c.contact?.displayName}
                      {active && <span className="ml-2 rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'color-mix(in srgb, var(--color-accent) 15%, transparent)', color: BLUE }}>Current</span>}
                    </p>
                    <p className="mt-0.5 text-xs" style={{ color: MUTED }}>
                      Checked out {fmtDate(c.checkedOutAt)}
                      {c.checkedInAt ? ` · Checked in ${fmtDate(c.checkedInAt)}` : ' · Still out'}
                      {' · '}{durationDays}d
                    </p>
                    {c.notes && <p className="mt-1 text-xs" style={{ color: MUTED }}>{c.notes}</p>}
                    <CheckoutFormStatus checkout={c} fileUrl={fileUrl} />
                  </div>
                  <div className="flex flex-shrink-0 flex-wrap gap-2">
                    {active && (
                      <button type="button" onClick={() => setCheckInTarget(c)} disabled={busyId === c.id} className="btn-secondary text-xs">
                        Check in
                      </button>
                    )}
                    {c.formAttachmentId ? (
                      <>
                        <button type="button" onClick={() => print(c)} disabled={busyId === c.id} className="btn-secondary text-xs">Print form</button>
                        <button type="button" onClick={() => setSendPrompt(c)} disabled={busyId === c.id} className="btn-secondary text-xs">Email form</button>
                      </>
                    ) : !c.signedAttachmentId && (
                      <button type="button" onClick={() => createForm(c.id)} disabled={busyId === c.id} className="btn-secondary text-xs">Create form</button>
                    )}
                    {!c.signedAttachmentId && (
                      <button type="button" onClick={() => chooseSigned(c)} disabled={busyId === c.id} className="btn-secondary text-xs">Upload signed copy</button>
                    )}
                    {(c.formAttachmentId || c.checkoutFormSentAt || c.checkoutFormPrintedAt) && !c.checkoutFormReturnedAt && (
                      <button type="button" onClick={() => markReceived(c.id)} disabled={busyId === c.id} className="btn-secondary text-xs">
                        Mark form received
                      </button>
                    )}
                    <button type="button" onClick={() => setEditTarget(c)} className="btn-secondary text-xs">
                      Edit
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          <LoadMore loaded={checkouts.length} total={checkoutTotal} onLoadMore={() => setCheckoutLimit((n) => n + SUBLIST_STEP)} noun="records" />
        </div>
      )}

      {sendPrompt && (
        <SendCheckoutFormModal
          assetId={assetId}
          asset={asset}
          checkout={sendPrompt}
          onClose={() => setSendPrompt(null)}
          onSent={() => { setSendPrompt(null); load(); }}
        />
      )}

      {checkInTarget && (
        <CheckInModal
          assetId={assetId}
          checkout={checkInTarget}
          onClose={() => setCheckInTarget(null)}
          onCheckedIn={() => { setCheckInTarget(null); onChanged?.(); load(); }}
        />
      )}

      {editTarget && (
        <EditCheckoutModal
          assetId={assetId}
          checkout={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={() => { setEditTarget(null); onChanged?.(); load(); }}
        />
      )}
    </div>
  );
}

// Where a checkout's form is: signed and back (with the signed copy),
// printed or emailed and waiting, or made and not yet given out.
function CheckoutFormStatus({ checkout: c, fileUrl }) {
  const day = (d) => fmtDate(d);
  let text = null;
  if (c.checkoutFormReturnedAt) text = `Checkout form: signed copy received ${day(c.checkoutFormReturnedAt)}`;
  else if (c.checkoutFormSentAt && c.checkoutFormPrintedAt) text = `Checkout form printed ${day(c.checkoutFormPrintedAt)} and emailed ${day(c.checkoutFormSentAt)}, waiting for the signed copy`;
  else if (c.checkoutFormSentAt) text = `Checkout form emailed ${day(c.checkoutFormSentAt)}, waiting for the signed copy`;
  else if (c.checkoutFormPrintedAt) text = `Checkout form printed ${day(c.checkoutFormPrintedAt)}, waiting for the signed copy`;
  else if (c.formAttachmentId) text = 'Checkout form not printed or emailed yet';
  if (!text && !c.signedAttachment) return null;
  return (
    <p className="mt-1 text-xs" style={{ color: MUTED }}>
      {text}
      {c.signedAttachment && (
        <>{text ? ' · ' : ''}<a className="text-prism hover:underline" href={fileUrl(c.signedAttachment)}>Signed copy</a></>
      )}
    </p>
  );
}

// Prompts for a check-in date (defaults to today, freely backdatable, never
// future) rather than firing the check-in immediately — mirrors
// CheckoutModal's own editable date field so entering historical returns
// works the same way entering historical checkouts does.
function CheckInModal({ assetId, checkout, onClose, onCheckedIn }) {
  const [checkedInAt, setCheckedInAt] = useState(orgToday());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await api.post(`/assets/${assetId}/checkouts/${checkout.id}/check-in`, { checkedInAt });
      onCheckedIn();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 sm:p-4" onClick={onClose}>
      <div className="max-h-[100dvh] w-full overflow-y-auto rounded-none p-5 sm:max-h-[90vh] sm:max-w-sm sm:rounded-lg" style={{ backgroundColor: CARD_BG }} onClick={(e) => e.stopPropagation()}>
        <form onSubmit={submit} className="space-y-3">
          <h2 className="text-base font-semibold" style={{ color: TEXT }}>Check in equipment</h2>
          {error && <Notice tone="bad">{error}</Notice>}
          <div>
            <p className="mb-1 text-xs font-medium" style={{ color: MUTED }}>Contact</p>
            <p className="text-sm" style={{ color: TEXT }}>{checkout.contact?.displayName}</p>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" style={{ color: TEXT }}>Check-in date</label>
            <input
              type="date"
              className="input"
              style={fieldStyle}
              value={checkedInAt}
              max={orgToday()}
              min={checkout.checkedOutAt?.slice(0, 10)}
              onChange={(e) => setCheckedInAt(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 border-t pt-3" style={{ borderColor: BORDER }}>
            <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Checking in…' : 'Check in'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Edits an existing checkout record directly — for correcting data-entry
// mistakes and backfilling historical checkouts, not part of the normal
// checkout/check-in flow. Unchecking "still checked out" reveals a check-in
// date field; leaving it checked sends checkedInAt: null, which reopens the
// record as the asset's active checkout (the backend rejects this if another
// checkout is already active).
function EditCheckoutModal({ assetId, checkout, onClose, onSaved }) {
  const { multiCompany } = useCompanySummary();
  const [contact, setContact] = useState(checkout.contact || null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [checkedOutAt, setCheckedOutAt] = useState(checkout.checkedOutAt.slice(0, 10));
  const [stillOut, setStillOut] = useState(!checkout.checkedInAt);
  const [checkedInAt, setCheckedInAt] = useState(checkout.checkedInAt ? checkout.checkedInAt.slice(0, 10) : orgToday());
  const [notes, setNotes] = useState(checkout.notes || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!query.trim()) { setResults([]); return; }
    const t = setTimeout(() => {
      api.get('/contacts', { params: { search: query.trim() } })
        .then(({ data }) => setResults(data.contacts.slice(0, 8)))
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!contact) { setError('Contact is required'); return; }
    setSaving(true);
    try {
      await api.patch(`/assets/${assetId}/checkouts/${checkout.id}`, {
        contactId: contact.id,
        checkedOutAt,
        checkedInAt: stillOut ? null : checkedInAt,
        notes: notes || null,
      });
      onSaved();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 sm:p-4" onClick={onClose}>
      <div className="max-h-[100dvh] w-full overflow-y-auto rounded-none p-5 sm:max-h-[90vh] sm:max-w-md sm:rounded-lg" style={{ backgroundColor: CARD_BG }} onClick={(e) => e.stopPropagation()}>
        <form onSubmit={submit} className="space-y-3">
          <h2 className="text-base font-semibold" style={{ color: TEXT }}>Edit checkout record</h2>
          {error && <Notice tone="bad">{error}</Notice>}
          <div>
            <label className="mb-1 block text-sm font-medium" style={{ color: TEXT }}>Contact</label>
            {contact ? (
              <div className="flex items-center justify-between rounded-md border p-2.5" style={{ borderColor: BORDER, backgroundColor: BG }}>
                <div>
                  <p className="text-sm font-medium" style={{ color: TEXT }}>{contactLabel(contact, { multiCompany })}</p>
                  {contact.email && <p className="text-xs" style={{ color: MUTED }}>{contact.email}</p>}
                </div>
                <button type="button" onClick={() => setContact(null)} style={{ color: MUTED }}>✕</button>
              </div>
            ) : (
              <div className="relative">
                <input
                  className="input"
                  style={fieldStyle}
                  placeholder="Search contacts…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {results.length > 0 && (
                  <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-md border shadow-lg border-navy-100 bg-surface">
                    {results.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => { setContact(c); setQuery(''); setResults([]); }}
                        className="block w-full px-3 py-2 text-left text-sm hover:opacity-80"
                        style={{ color: TEXT }}
                      >
                        {c.displayName}{c.email ? ` · ${c.email}` : ''}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" style={{ color: TEXT }}>Checkout date</label>
            <input type="date" className="input" style={fieldStyle} value={checkedOutAt} max={orgToday()} onChange={(e) => setCheckedOutAt(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm" style={{ color: TEXT }}>
            <input type="checkbox" checked={stillOut} onChange={(e) => setStillOut(e.target.checked)} className="h-4 w-4" />
            Still checked out (not returned)
          </label>
          {!stillOut && (
            <div>
              <label className="mb-1 block text-sm font-medium" style={{ color: TEXT }}>Check-in date</label>
              <input type="date" className="input" style={fieldStyle} value={checkedInAt} max={orgToday()} min={checkedOutAt} onChange={(e) => setCheckedInAt(e.target.value)} />
            </div>
          )}
          <div>
            <label className="mb-1 block text-sm font-medium" style={{ color: TEXT }}>Notes</label>
            <textarea className="input resize-y" style={{ ...fieldStyle, minHeight: '70px' }} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 border-t pt-3" style={{ borderColor: BORDER }}>
            <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function SendCheckoutFormModal({ assetId, asset, checkout, onClose, onSent }) {
  const [to, setTo] = useState(checkout.contact?.email || '');
  const [subject, setSubject] = useState(`Equipment Checkout Form — ${asset.assetTag} ${asset.name}`);
  const [body, setBody] = useState(CHECKOUT_EMAIL_BODY);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const send = async () => {
    setSending(true);
    setError('');
    try {
      await api.post(`/assets/${assetId}/checkouts/${checkout.id}/send-form`, { to, subject, body });
      onSent();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 sm:p-4" onClick={onClose}>
      <div className="max-h-[100dvh] w-full overflow-y-auto rounded-none p-5 sm:max-h-[90vh] sm:max-w-md sm:rounded-lg" style={{ backgroundColor: CARD_BG }} onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-3 text-base font-semibold" style={{ color: TEXT }}>Email checkout form</h2>
        {error && <Notice tone="bad" className="mb-3">{error}</Notice>}
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-sm font-medium" style={{ color: TEXT }}>To</label>
            <input className="input" style={fieldStyle} value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" style={{ color: TEXT }}>Subject</label>
            <input className="input" style={fieldStyle} value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" style={{ color: TEXT }}>Message</label>
            <textarea className="input resize-y" style={{ ...fieldStyle, minHeight: '80px' }} value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2 border-t pt-3" style={{ borderColor: BORDER }}>
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="button" onClick={send} disabled={sending || !to} className="btn-primary">{sending ? 'Sending…' : 'Send'}</button>
        </div>
      </div>
    </div>
  );
}

function ActivityTab({ assetId }) {
  const [activity, setActivity] = useState([]);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(SUBLIST_STEP);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get(`/assets/${assetId}/activity`, { params: { limit } })
      .then(({ data }) => { setActivity(data.activity); setTotal(data.total); })
      .finally(() => setLoading(false));
  }, [assetId, limit]);

  if (loading) return <Spinner />;
  if (activity.length === 0) {
    return (
      <div className="rounded-xl border border-navy-100 bg-surface p-8 text-center text-sm" style={{ color: MUTED }}>
        No activity yet.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-navy-100 bg-surface">
      <ul className="divide-y divide-navy-100">
        {activity.map((a) => (
          <li key={a.id} className="flex items-start gap-3 px-5 py-3 text-sm">
            <span className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: BLUE }} />
            <div className="min-w-0 flex-1">
              <p style={{ color: TEXT }}>
                <strong>{a.user?.displayName || 'System'}</strong> — {ACTIVITY_LABEL[a.action] || a.action}
              </p>
              <p className="text-xs" style={{ color: MUTED }}>{activityDescription(a)}</p>
              <p className="mt-0.5 text-xs" style={{ color: MUTED }}>{fmtDateTime(a.createdAt)}</p>
            </div>
          </li>
        ))}
      </ul>
      <LoadMore loaded={activity.length} total={total} onLoadMore={() => setLimit((n) => n + SUBLIST_STEP)} noun="entries" />
    </div>
  );
}
