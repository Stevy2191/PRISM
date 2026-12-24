// Ticket detail page: header, tabs and sidebar. The panels live in ./detail/.
import { useCallback, useEffect, useRef, useState } from 'react';
import CompanyTag from '../../components/companies/CompanyTag';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { IconArrowMerge, IconLink, IconFileText, IconChecklist } from '@tabler/icons-react';
import api, { errMessage } from '../../api/api';
import { useAuth, usePermission } from '../../context/AuthContext';
import { assignableContactDepartments } from '../../utils/contactDepartments';
import { useTimer } from '../../context/TimerContext';
import TimeLog from '../../components/work/TimeLog';
import MaterialsPanel from '../../components/work/MaterialsPanel';
import BillsPanel from '../../components/work/BillsPanel';
import TaskList from '../../components/work/TaskList';
import Spinner from '../../components/Spinner';
import { formatTicketId } from '../../utils/ticketId';
import {
  CARD_BG,
  BORDER,
  TEXT,
  MUTED,
  BLUE,
  PURPLE,
  PRIORITY_META,
  formatDate,
  formatDueDateTime,
  formatMinutes,
} from './theme';
import TimerButton from '../../components/work/TimerButton';
import TimeEntryForm from '../../components/work/TimeEntryForm';
import useAutoTimer from '../../components/work/useAutoTimer';
import { SourceBadge, CsatBadge } from './detail/Badges';
import { LinkTicketModal, RelationshipsTab } from './detail/RelationshipsTab';
import { GenerateReportModal } from './detail/GenerateReportModal';
import { Sidebar } from './detail/Sidebar';
import { CategoryCell } from './list/Cells';
import SlaBadge from '../../components/SlaBadge';
import { ConversationTab } from './detail/ConversationTab';
import { MergeDialog } from './detail/MergeDialog';
import { ResolutionTab } from './detail/ResolutionTab';
import { AttachmentsTab } from './detail/AttachmentsTab';
import { ActivityTab } from './detail/ActivityTab';
import { ReplyBox } from './detail/ReplyBox';
import { DescriptionCard, EditableTitle } from './detail/TicketText';
import { Modal } from './detail/Modal';
import { ActionsMenu } from './detail/ActionsMenu';
import { useNarrow } from '../../hooks/useNarrow';
import { useFullPageHeight } from '../../hooks/useFullPageHeight';
import Breadcrumbs from '../../components/ui/Breadcrumbs';
import Button from '../../components/ui/Button';
import { orgToday, addDays } from '../../utils/orgDate';
import PlaybookPanel, { SuggestionBanner } from './playbooks/PlaybookPanel';
import AddChecklistDialog from './playbooks/AddChecklistDialog';
import AddDeviceDialog from './playbooks/AddDeviceDialog';
import CloseBlockedDialog from './playbooks/CloseBlockedDialog';

// How many rows the growing detail lists (comments, activity) load at a time.
// Matches the API's own default page size for these endpoints.
const SUBLIST_STEP = 25;

const SIDEBAR_STORAGE_KEY = 'prism.ticketDetail.sidebar';

// Status name -> {color, behaviorType} lookup built from the fetched
// ticket-statuses list (Settings -> Statuses), replacing what used to be a
// fixed label/class map — colors are now arbitrary admin-chosen hex values.
function findStatus(ticketStatuses, name) {
  return ticketStatuses.find((s) => s.name === name) || null;
}

// The description has its own tab, out of the conversation's and the reply
// box's way (user decision 2026-10-27); a ticket still opens on Conversation.
// Five tabs (owner, 2026-11-13). The description opens the conversation;
// resolution, relationships and activity share Details.
const TABS = [
  { key: 'conversation', label: 'Conversation' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'time', label: 'Time' },
  { key: 'materials', label: 'Materials' },
  { key: 'attachments', label: 'Files' },
  { key: 'details', label: 'Details' },
];

const PRIORITY_OPTIONS = ['critical', 'high', 'medium', 'low'];

// The ticket's state under its title: status, priority and assignee, each
// changeable right there, then its category and the SLA countdown.
function StateStrip({ ticket, canEdit, ticketStatuses, assignableUsers, onStatusChange, patchTicket }) {
  const statusColor = findStatus(ticketStatuses, ticket.status)?.color || MUTED;
  const pill = 'h-8 max-w-[11rem] rounded-full border py-0 pl-3 pr-7 text-sm font-semibold disabled:cursor-default disabled:opacity-100';
  // The assignee may be someone who can no longer be picked: still show them.
  const users = ticket.assignee && !assignableUsers.some((u) => u.id === ticket.assignee.id) ? [ticket.assignee, ...assignableUsers] : assignableUsers;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm" data-testid="ticket-state">
      <select
        aria-label="Status"
        disabled={!canEdit}
        value={ticket.status}
        onChange={(e) => onStatusChange(e.target.value)}
        className={pill}
        style={{ backgroundColor: `color-mix(in srgb, ${statusColor} 14%, var(--color-card))`, borderColor: `color-mix(in srgb, ${statusColor} 40%, transparent)`, color: statusColor }}
      >
        {/* User responded is set by the system only, when a customer replies. */}
        {(ticketStatuses.length ? ticketStatuses : [{ id: 0, name: ticket.status }])
          .filter((st) => st.systemKey !== 'user_responded' || st.name === ticket.status)
          .map((st) => <option key={st.id} value={st.name}>{st.name}</option>)}
      </select>
      <select
        id="ticket-priority"
        aria-label="Priority"
        disabled={!canEdit}
        value={ticket.priority}
        onChange={(e) => patchTicket({ priority: e.target.value })}
        className={pill}
        style={{ backgroundColor: 'var(--color-card)', borderColor: BORDER, color: PRIORITY_META[ticket.priority]?.color || TEXT }}
      >
        {PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{PRIORITY_META[p].label}</option>)}
      </select>
      <select
        aria-label="Assignee"
        disabled={!canEdit}
        value={ticket.assigneeId || ''}
        onChange={(e) => patchTicket({ assigneeId: e.target.value || null })}
        className={pill}
        style={{ backgroundColor: 'var(--color-card)', borderColor: BORDER, color: ticket.assigneeId ? TEXT : MUTED }}
      >
        <option value="">Unassigned</option>
        {users.map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
      </select>
      {(ticket.category?.path?.length || ticket.categoryUnsure) && (
        <span className="rounded-full border px-3 py-1" style={{ borderColor: BORDER }} title="Category (change it in the sidebar)"><CategoryCell category={ticket.category} unsure={ticket.categoryUnsure} /></span>
      )}
      {ticket.sla?.worst && <SlaBadge sla={ticket.sla} />}
    </div>
  );
}


function dueDateColor(dueDate) {
  if (!dueDate) return MUTED;
  const today = orgToday();
  const soonStr = addDays(today, 3);
  if (dueDate < today) return 'var(--color-danger)';
  if (dueDate <= soonStr) return 'var(--color-warning)';
  return MUTED;
}

// ---- Main page ----

export default function TicketDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, contactDepartmentIds, isStaff, canLogTimeForOthers, hasPermission, hasAnyPermission } = useAuth();
  const canViewPrivateComments = usePermission('tickets.view_private_comments');
  const fileRef = useRef(null);

  const [ticket, setTicketRaw] = useState(null);
  // A save answers with the ticket but not its agent snapshot (only the full
  // load carries it): keep the one we have, or the snapshot note would drop
  // back into the conversation and the Computer card would vanish.
  const setTicket = useCallback((next) => setTicketRaw((prev) => {
    const value = typeof next === 'function' ? next(prev) : next;
    if (value && prev && value.id === prev.id && value.agentSnapshot === undefined) return { ...value, agentSnapshot: prev.agentSnapshot };
    return value;
  }), []);
  // A stopped header timer, waiting in the Log time form.
  const [stoppedTimer, setStoppedTimer] = useState(null);
  const [comments, setComments] = useState([]);
  // "Load more" grows the page size rather than accumulating pages: almost
  // every action on this page triggers a refetch, and a grown limit survives
  // those where an accumulated page count would not.
  const [commentLimit, setCommentLimit] = useState(SUBLIST_STEP);
  const [commentTotal, setCommentTotal] = useState(0);
  const [attachments, setAttachments] = useState([]);
  // The whole ticket's logged time (for the no-time-logged warning); the
  // Time Entries tab loads its own list.
  const [timeTotal, setTimeTotal] = useState(0);
  const [timeVersion, setTimeVersion] = useState(0);
  const { logVersion } = useTimer();
  const [relations, setRelations] = useState([]);
  const [watchers, setWatchers] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [taskStatuses, setTaskStatuses] = useState([]);
  const [activity, setActivity] = useState([]);
  const [activityLimit, setActivityLimit] = useState(SUBLIST_STEP);
  const [activityTotal, setActivityTotal] = useState(0);
  const [directory, setDirectory] = useState([]);
  const [assignableUsers, setAssignableUsers] = useState([]);
  const [teams, setTeams] = useState([]);
  const [ticketStatuses, setTicketStatuses] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [contactDeptAssign, setContactDeptAssign] = useState({ deptId: '', saving: false });
  const [customFieldDefs, setCustomFieldDefs] = useState([]);
  // Playbooks (PB): the ticket's applied playbooks, forms, devices and
  // suggestions; the Apply and Add device dialogs; the close check.
  const [pbView, setPbView] = useState(null);
  const [applyOpen, setApplyOpen] = useState(null);
  const [addDeviceOpen, setAddDeviceOpen] = useState(false);
  const [closeCheck, setCloseCheck] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [activeTab, setActiveTab] = useState('conversation');
  const [headerLinkModalOpen, setHeaderLinkModalOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'collapsed'; } catch { return false; }
  });
  const [noTimeWarning, setNoTimeWarning] = useState(null);
  const [noResolutionWarning, setNoResolutionWarning] = useState(null);
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false);
  const isPhone = useNarrow();
  const pageHeight = useFullPageHeight();

  useEffect(() => {
    try { localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? 'collapsed' : 'expanded'); } catch { /* ignore */ }
  }, [collapsed]);

  // Split (5b): one message becomes a new ticket, which opens next.
  const splitComment = async (comment) => {
    if (!confirm('Make this message a new ticket? It moves there, with its attachments.')) return;
    try {
      const { data } = await api.post(`/tickets/${id}/split`, { commentId: comment.id });
      navigate(`/tickets/${data.ticket.id}`);
    } catch (err) {
      alert(errMessage(err));
    }
  };

  // Take it (5b): claim this unassigned ticket.
  const [taking, setTaking] = useState(false);
  const takeTicket = async () => {
    setTaking(true);
    try {
      await api.post(`/tickets/${id}/take`);
    } catch (err) {
      alert(errMessage(err));
    } finally {
      setTaking(false);
      load();
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [t, c, a, tm, rel, w, tk, act, ts] = await Promise.all([
        api.get(`/tickets/${id}`),
        api.get(`/tickets/${id}/comments`, { params: { limit: commentLimit } }),
        api.get(`/tickets/${id}/attachments`, { params: { limit: 'all' } }),
        api.get(`/tickets/${id}/time`, { params: { limit: 1 } }),
        api.get(`/tickets/${id}/relations`),
        api.get(`/tickets/${id}/watchers`),
        api.get(`/tickets/${id}/tasks`),
        api.get(`/tickets/${id}/activity`, { params: { limit: activityLimit } }),
        api.get('/task-statuses', { params: { scope: 'ticket' } }),
      ]);
      setTicket(t.data.ticket);
      setComments(c.data.comments);
      setCommentTotal(c.data.total);
      setAttachments(a.data.attachments);
      setTimeTotal(tm.data.totalSeconds);
      setRelations(rel.data.relations);
      setWatchers(w.data.watchers);
      setTasks(tk.data.tasks);
      setTaskStatuses(ts.data.statuses);
      // Playbooks (PB): loaded alongside; the page works without them.
      api.get(`/tickets/${id}/playbooks`).then(({ data }) => setPbView(data)).catch(() => setPbView(null));
      setActivity(act.data.activity);
      setActivityTotal(act.data.total);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id, commentLimit, activityLimit]);

  useEffect(() => { load(); }, [load]);

  // Actions all over this page refresh the activity feed. Routing them through
  // one helper keeps the "load more" expansion intact.
  const reloadActivity = useCallback(() => (
    api.get(`/tickets/${id}/activity`, { params: { limit: activityLimit } })
      .then(({ data }) => { setActivity(data.activity); setActivityTotal(data.total); })
      .catch(() => {})
  ), [id, activityLimit]);

  useEffect(() => {
    api.get('/ticket-statuses').then(({ data }) => setTicketStatuses(data.statuses)).catch(() => {});
    api.get('/departments').then(({ data }) => setDepartments(data.departments)).catch(() => {});
    if (isStaff) {
      api.get('/teams').then(({ data }) => setTeams(data.teams)).catch(() => {});
    }
  }, [isStaff]);

  // Assignees and watchers must reach the ticket's company (plan 2b).
  useEffect(() => {
    if (!ticket?.companyId) return;
    const params = { companyId: ticket.companyId };
    api.get('/users/directory', { params }).then(({ data }) => setDirectory(data.users)).catch(() => {});
    if (isStaff) api.get('/users/assignable', { params }).then(({ data }) => setAssignableUsers(data.users)).catch(() => {});
  }, [isStaff, ticket?.companyId]);

  const assignContactDepartment = async () => {
    if (!contactDeptAssign.deptId || !ticket?.contact) return;
    setContactDeptAssign((p) => ({ ...p, saving: true }));
    try {
      await api.patch(`/contacts/${ticket.contact.id}/department`, { departmentId: contactDeptAssign.deptId });
      await load();
      setContactDeptAssign({ deptId: '', saving: false });
    } catch (err) {
      setContactDeptAssign((p) => ({ ...p, saving: false }));
      alert(errMessage(err));
    }
  };

  // Automatic timer mode, on the one server timer (plan 3c).
  useAutoTimer({
    kind: 'ticket',
    parentId: ticket?.id,
    label: ticket ? `${formatTicketId(ticket)} ${ticket.title}` : null,
    enabled: !!ticket && user?.timerMode === 'automatic' && hasPermission('time.log'),
    user,
  });

  const reloadActivityAndRelations = () => {
    api.get(`/tickets/${id}/relations`).then(({ data }) => setRelations(data.relations)).catch(() => {});
    reloadActivity();
  };

  // Title and description edits: a refusal is thrown back to the field.
  const saveTicketText = async (changes) => {
    const { data } = await api.patch(`/tickets/${id}`, changes);
    setTicket(data.ticket);
    reloadActivity();
  };

  const reloadPlaybooks = () => api.get(`/tickets/${id}/playbooks`).then(({ data }) => setPbView(data)).catch(() => {});

  // Closing first asks the server what's left (PB): unfinished forms block
  // (with an override for those allowed), devices no form covers warn.
  const patchTicket = async (changes) => {
    const { closeChecked, ...body } = changes;
    const closing = body.status && body.status !== ticket.status && closedStatusNames.includes(body.status);
    if (closing && !closeChecked && !body.closeOverride) {
      try {
        const { data } = await api.get(`/tickets/${id}/close-check`);
        if (data.blocking.length || data.warnings.length) { setCloseCheck({ ...data, changes: body }); return; }
      } catch { /* the PATCH below still enforces it */ }
    }
    try {
      const { data } = await api.patch(`/tickets/${id}`, body);
      setTicket(data.ticket);
      reloadActivity();
    } catch (err) {
      const res = err.response?.data;
      if (res?.code === 'FORMS_UNFINISHED') { setCloseCheck({ blocking: res.blocking || [], warnings: res.warnings || [], changes: body }); return; }
      alert(errMessage(err));
    }
  };

  // Active custom fields for this ticket's type and category (Settings ->
  // Layouts & Fields). Values in fields outside the category stay stored but
  // aren't shown.
  useEffect(() => {
    if (!ticket?.type) return;
    api.get('/custom-fields', { params: { ticketType: ticket.type, categoryId: ticket.categoryId || '' } })
      .then(({ data }) => setCustomFieldDefs(data.customFields))
      .catch(() => setCustomFieldDefs([]));
  }, [ticket?.type, ticket?.categoryId]);

  const saveCustomFieldValue = async (fieldKey, value) => {
    try {
      const { data } = await api.patch(`/tickets/${id}/custom-field-values`, { values: { [fieldKey]: value } });
      setTicket((prev) => (prev ? { ...prev, customFields: data.customFields } : prev));
      reloadActivity();
    } catch (err) {
      alert(errMessage(err));
    }
  };

  const saveResolution = async (text) => {
    await patchTicket({ resolution: text });
  };

  // Which status NAMES currently behave as "closed", per the admin-editable
  // Settings -> Statuses table (behaviorType), rather than a fixed list.
  const closedStatusNames = ticketStatuses.filter((s) => s.behaviorType === 'closed').map((s) => s.name);

  // Status changes now come from the sidebar's Status dropdown (the header's
  // dedicated Resolve/Close buttons were removed). Two independent warnings
  // can fire when moving into a closed state — missing resolution is checked
  // first (arguably the more important gap, since it's customer-visible
  // knowledge-base material), then the pre-existing no-time-logged check;
  // "Close without resolution" falls through into that second check rather
  // than skipping it.
  const applyStatusChange = (status) => {
    if (closedStatusNames.includes(status) && timeTotal === 0) {
      setNoTimeWarning(status);
    } else {
      patchTicket({ status });
    }
  };

  const handleStatusChange = (status) => {
    if (closedStatusNames.includes(status) && !ticket.resolution?.trim()) {
      setNoResolutionWarning(status);
    } else {
      applyStatusChange(status);
    }
  };

  const reloadTasks = () => Promise.all([
    api.get(`/tickets/${id}/tasks`).then(({ data }) => setTasks(data.tasks)).catch(() => {}),
    reloadPlaybooks(),
  ]);
  // After time changes: the total, the Time Entries list, each task's time, activity.
  const afterTimeChange = () => Promise.all([
    api.get(`/tickets/${id}/time`, { params: { limit: 1 } }).then(({ data }) => setTimeTotal(data.totalSeconds)).catch(() => {}),
    reloadTasks(),
    reloadActivity(),
  ]);
  // Time logged outside the Time Entries tab (the timer) also reloads its list.
  const reloadTime = () => { setTimeVersion((v) => v + 1); afterTimeChange(); };
  // Time the server logged by itself (a timer switched or stopped anywhere):
  // refresh the totals and each task's time (plan 3c review).
  useEffect(() => {
    if (ticket) afterTimeChange();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logVersion]);

  const sendReply = async (body, type, recipients = {}) => {
    const { data } = await api.post(`/tickets/${id}/comments`, { body, type, ...recipients });
    setComments((prev) => [...prev, data.comment]);
    reloadActivity();
  };

  const uploadFile = async (file) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      const { data } = await api.post(`/tickets/${id}/attachments`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setAttachments((prev) => [data.attachment, ...prev]);
      reloadActivity();
    } catch (err) {
      alert(errMessage(err));
    }
  };
  const handleReplyAttach = (e) => {
    const file = e.target.files?.[0];
    if (file) uploadFile(file);
    if (fileRef.current) fileRef.current.value = '';
  };
  const removeAttachment = async (attId) => {
    if (!confirm('Delete this attachment?')) return;
    try {
      await api.delete(`/tickets/${id}/attachments/${attId}`);
      setAttachments((prev) => prev.filter((a) => a.id !== attId));
    } catch (err) {
      alert(errMessage(err));
    }
  };

  const addTag = async (tag) => {
    const nextTags = [...(ticket.tags || []), tag];
    await patchTicket({ tags: nextTags });
  };
  const removeTag = async (tag) => {
    const nextTags = (ticket.tags || []).filter((t) => t !== tag);
    await patchTicket({ tags: nextTags });
  };

  // target: { userId } for staff, { contactId } for a contact (client portal).
  const addWatcher = async (target) => {
    try {
      const { data } = await api.post(`/tickets/${id}/watchers`, target);
      setWatchers((prev) => [...prev.filter((w) => w.id !== data.watcher.id), data.watcher]);
    } catch (err) {
      alert(errMessage(err));
    }
  };
  const removeWatcher = async (watcher) => {
    try {
      if (watcher.kind === 'contact') await api.delete(`/tickets/${id}/watchers/contacts/${watcher.contact.id}`);
      else await api.delete(`/tickets/${id}/watchers/${watcher.userId}`);
      setWatchers((prev) => prev.filter((w) => w.id !== watcher.id));
    } catch (err) {
      alert(errMessage(err));
    }
  };

  // Asset linking is asset-centric on the backend (POST/DELETE
  // /assets/:assetId/tickets, not a ticket-side endpoint) — see
  // assetsController.js. A lightweight re-fetch (not the full load()) keeps
  // the rest of the page from flashing a loading spinner for this.
  // Devices go through the ticket (PB), so an applied playbook adds or
  // removes the forms they need.
  const afterDevices = async (data) => {
    if (data) setPbView(data);
    const [{ data: t }] = await Promise.all([api.get(`/tickets/${id}`), reloadTasks()]);
    setTicket(t.ticket);
  };
  const linkAsset = async (assetId) => {
    try {
      const { data } = await api.post(`/tickets/${id}/devices`, { assetId });
      await afterDevices(data);
    } catch (err) {
      alert(errMessage(err));
    }
  };
  const unlinkAsset = async (assetId) => {
    try {
      const { data } = await api.delete(`/tickets/${id}/devices/${assetId}`);
      await afterDevices(data);
      if (data.keptForms) alert(`Work had started on ${data.keptForms === 1 ? 'its form' : `${data.keptForms} of its forms`}, so ${data.keptForms === 1 ? 'it stays' : 'they stay'} on the ticket to finish or skip.`);
    } catch (err) {
      alert(errMessage(err));
    }
  };
  const dismissSuggestion = async (suggestionId) => {
    try {
      const { data } = await api.post(`/tickets/${id}/playbook-suggestions/${suggestionId}/dismiss`);
      setPbView(data);
    } catch (err) {
      alert(errMessage(err));
    }
  };
  const removePlaybook = async (tp) => {
    if (!window.confirm(`Remove the ${tp.name} bundle and its checklists from this ticket?`)) return;
    try {
      const { data } = await api.delete(`/tickets/${id}/playbooks/${tp.id}`);
      setPbView(data);
      reloadTasks();
      reloadActivity();
    } catch (err) {
      alert(errMessage(err));
    }
  };

  const removeChecklist = async (f) => {
    if (!window.confirm(`Remove the ${f.formName} checklist${f.asset ? ` for ${f.asset.name}` : ''} from this ticket?`)) return;
    try {
      const { data } = await api.delete(`/tickets/${id}/checklists/${f.id}`);
      setPbView(data);
      reloadTasks();
      reloadActivity();
    } catch (err) {
      alert(errMessage(err));
    }
  };

  if (loading) return <Spinner />;
  if (error) return <div className="rounded-md bg-red-50 p-4 text-red-700">{error}</div>;
  if (!ticket) return null;

  const parentRelation = relations.find((r) => r.relationType === 'parent' && r.direction === 'outgoing') || null;

  // Form tasks show under their playbook, not again in the task list.
  const formTaskIds = new Set((pbView ? [...pbView.applied.flatMap((a) => a.forms), ...(pbView.otherForms || [])] : []).map((f) => f.task?.id).filter(Boolean));
  const canEditTicket = isStaff && !!ticket.access?.edit;
  // Header actions: buttons from md up, the "More actions" menu below.
  const headerActions = [
    canEditTicket && { label: 'Link ticket', icon: IconLink, onSelect: () => setHeaderLinkModalOpen(true) },
    canEditTicket && !ticket.mergedInto && { label: 'Merge…', icon: IconArrowMerge, onSelect: () => setMergeOpen(true) },
    canEditTicket && { label: 'Add checklist', icon: IconChecklist, onSelect: () => setApplyOpen({ playbookId: null }) },
    isStaff && { label: 'Generate report', icon: IconFileText, onSelect: () => setReportModalOpen(true) },
  ].filter(Boolean);

  return (
    <div
      style={{ padding: 0, height: pageHeight }}
      className="-mx-4 -my-4 flex flex-col overflow-hidden bg-navy-50 sm:-mx-6 sm:-my-8"
    >
      {/* Header — auto height, does not grow */}
      <header className="flex-shrink-0 px-4 pb-4 pt-3 sm:px-6 md:pt-5 lg:px-12">
        <div className="flex items-center justify-between gap-3">
          <Breadcrumbs items={[{ label: 'Tickets', to: '/tickets' }, { label: formatTicketId(ticket), id: true }]} />
          <div className="flex min-w-0 items-center gap-1">
            {parentRelation && (
              <Link
                to={`/tickets/${parentRelation.ticket.id}`}
                className="truncate text-sm font-medium hover:underline"
                style={{ color: PURPLE }}
              >
                ↑ Parent: {formatTicketId(parentRelation.ticket)} {parentRelation.ticket.title}
              </Link>
            )}
            <button
              type="button"
              onClick={() => setMobileDetailsOpen(true)}
              className="h-11 flex-shrink-0 rounded-md border border-navy-100 bg-surface px-3 text-sm font-semibold text-navy-900 md:hidden"
            >
              Ticket info
            </button>
            <ActionsMenu items={headerActions} className="flex-shrink-0 md:hidden" />
            {/* Desk: what you do with the ticket, beside the breadcrumb, so
                the conversation below gets the room. */}
            <div className="flex flex-wrap items-center justify-end gap-2 max-md:hidden">
              {ticket.access?.canTake && (
                <Button variant="primary" onClick={takeTicket} disabled={taking}>
                  {taking ? 'Taking…' : 'Take it'}
                </Button>
              )}
              {hasPermission('time.log') && (
                <TimerButton kind="ticket" parentId={ticket.id} label={`${formatTicketId(ticket)} ${ticket.title}`} onStopRequest={setStoppedTimer} anyTask />
              )}
              {headerActions.map(({ label, icon: Icon, onSelect }) => (
                <Button key={label} onClick={onSelect}>
                  <Icon size={15} aria-hidden="true" />
                  {label}
                </Button>
              ))}
            </div>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm">
          <span className="num font-semibold" style={{ color: MUTED }}>{formatTicketId(ticket)}</span>
          <span className="font-medium capitalize" style={{ color: TEXT }}>{ticket.type}</span>
          <SourceBadge source={ticket.source} />
          <CsatBadge survey={ticket.csatSurvey} />
        </div>
        <div className="mt-1 min-w-0">
          <EditableTitle title={ticket.title} canEdit={canEditTicket} onSave={saveTicketText} />
        </div>
        <StateStrip
          ticket={ticket}
          canEdit={canEditTicket}
          ticketStatuses={ticketStatuses}
          assignableUsers={assignableUsers}
          onStatusChange={handleStatusChange}
          patchTicket={patchTicket}
        />
        <div className="mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 flex-wrap gap-x-5 gap-y-1 text-sm" style={{ color: MUTED }}>
            <span className="min-w-0 break-words">
              Contact:{' '}
              {ticket.contact ? (
                <><Link to={`/contacts/${ticket.contact.id}`} className="hover:underline" style={{ color: BLUE }}>{ticket.contact.displayName}</Link><CompanyTag company={ticket.company} /></>
              ) : (
                <span style={{ color: TEXT }}>—</span>
              )}
            </span>
            <span>Due: <span className="num font-medium" style={{ color: dueDateColor(ticket.dueDate) }}>{ticket.dueDate ? formatDueDateTime(ticket.dueDate, ticket.dueTime) : '—'}</span></span>
            <span>Created: <span className="num font-medium" style={{ color: TEXT }}>{formatDate(ticket.createdAt)}</span></span>
            {ticket.waiting && (
              <span data-testid="ticket-waiting" title="Time in statuses that count as waiting on the customer (Settings → Statuses). Lifecycle times and the SLA still include it.">
                Waiting on customer:{' '}
                <span className="font-medium" style={{ color: TEXT }}>
                  {formatMinutes(ticket.waiting.minutes)}
                  {ticket.waiting.pct !== null && ` (${ticket.waiting.pct}%)`}
                  {ticket.waiting.now && ' · waiting now'}
                </span>
              </span>
            )}
          </div>
          {/* On a phone: Take it and the timer under the details (the rest are
              in the ⋯ menu). On a desk they're up by the breadcrumb. */}
          <div className="flex w-full flex-wrap items-center gap-2 md:hidden">
            {ticket.access?.canTake && (
              <Button variant="primary" onClick={takeTicket} disabled={taking}>
                {taking ? 'Taking…' : 'Take it'}
              </Button>
            )}
            {hasPermission('time.log') && (
              <TimerButton kind="ticket" parentId={ticket.id} label={`${formatTicketId(ticket)} ${ticket.title}`} onStopRequest={setStoppedTimer} anyTask />
            )}
          </div>
        </div>
      </header>

      {stoppedTimer && (
        <TimeEntryForm
          kind="ticket"
          parentId={ticket.id}
          tasks={tasks}
          timer={stoppedTimer}
          canManageOthers={canLogTimeForOthers}
          currentUser={user}
          onSaved={reloadTime}
          onClose={() => setStoppedTimer(null)}
        />
      )}

      {ticket.mergedInto && (
        <div role="status" data-testid="merged-banner" className="flex-shrink-0 px-6 py-2 text-sm" style={{ backgroundColor: 'color-mix(in srgb, var(--color-accent) 12%, transparent)', color: TEXT, borderBottom: `1px solid ${BORDER}` }}>
          This ticket was merged into{' '}
          <Link to={`/tickets/${ticket.mergedInto.id}`} className="font-medium hover:underline" style={{ color: BLUE }}>
            {formatTicketId(ticket.mergedInto)}{ticket.mergedInto.title ? ` ${ticket.mergedInto.title}` : ''}
          </Link>
          . New replies go there.
        </div>
      )}
      {pbView?.suggestions?.length > 0 && (
        <div className="flex-shrink-0 px-4 sm:px-6 lg:px-12">
          <SuggestionBanner suggestions={pbView.suggestions} canEdit={canEditTicket} onApply={(playbookId) => setApplyOpen({ playbookId })} onDismiss={dismissSuggestion} />
        </div>
      )}
      {applyOpen && (
        <AddChecklistDialog
          ticket={ticket}
          initialPlaybookId={applyOpen.playbookId}
          onClose={() => setApplyOpen(null)}
          onAdded={(data) => { setApplyOpen(null); setPbView(data); setActiveTab('tasks'); afterDevices(data); reloadActivity(); }}
        />
      )}
      {addDeviceOpen && (
        <AddDeviceDialog
          ticket={ticket}
          onClose={() => setAddDeviceOpen(false)}
          onAdded={(data, opts) => { afterDevices(data); if (!opts?.keepOpen) setAddDeviceOpen(false); }}
        />
      )}
      {closeCheck && (
        <CloseBlockedDialog
          ticketId={ticket.id}
          check={closeCheck}
          onClose={() => setCloseCheck(null)}
          onCloseAnyway={(override) => {
            const { changes } = closeCheck;
            setCloseCheck(null);
            patchTicket(override ? { ...changes, closeOverride: override } : { ...changes, closeChecked: true });
          }}
        />
      )}
      {mergeOpen && (
        <MergeDialog ticket={ticket} onClose={() => setMergeOpen(false)} onMerged={load} />
      )}
      {headerLinkModalOpen && (
        <LinkTicketModal ticketId={id} onClose={() => setHeaderLinkModalOpen(false)} onLinked={reloadActivityAndRelations} />
      )}
      {reportModalOpen && (
        <GenerateReportModal ticketId={id} ticketNumber={formatTicketId(ticket)} onClose={() => setReportModalOpen(false)} />
      )}

      {/* Body: sidebar + main. flex:1 + min-height:0 + overflow:hidden so this
          row takes exactly the remaining viewport height and its children
          (which scroll internally) never push the page taller than 100vh. */}
      <div className="flex items-stretch gap-5 sm:px-6 md:pb-6 lg:px-12" style={{ flex: '1 1 auto', minHeight: 0, overflow: 'hidden' }}>
        <div
          className="min-w-0 border-t border-navy-100 bg-surface sm:rounded-xl sm:border"
          style={{ flex: '1 1 auto', minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
        >
          <div className="ticket-tab-bar flex flex-shrink-0 flex-wrap gap-1 px-2 sm:px-3">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                aria-pressed={activeTab === t.key}
                className={`ticket-tab -mb-px flex-shrink-0 whitespace-nowrap border-b-2 px-3.5 py-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-prism-accent ${activeTab === t.key ? 'ticket-tab--active font-semibold' : 'font-medium'}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-4 sm:p-5" style={{ flex: '1 1 auto', overflowY: 'auto', minHeight: 0 }}>
            {/* Newest first: the thread from the latest message down. The
                description is on Details, not in the conversation. */}
            {activeTab === 'conversation' && (
              <ConversationTab
                ticket={ticket}
                comments={comments}
                total={commentTotal}
                onLoadMore={() => setCommentLimit((n) => n + SUBLIST_STEP)}
                onSplit={isStaff && ticket.access?.edit ? splitComment : undefined}
              />
            )}
            {activeTab === 'time' && (
              <TimeLog
                kind="ticket"
                parentId={ticket.id}
                tasks={tasks}
                canLog={hasPermission('time.log')}
                canManageOthers={canLogTimeForOthers}
                currentUser={user}
                reloadKey={logVersion + timeVersion}
                onChanged={afterTimeChange}
              />
            )}
            {activeTab === 'materials' && (
              <div className="space-y-8">
                <MaterialsPanel ticketId={ticket.id} canEdit={isStaff && !!ticket.access?.edit} />
                <BillsPanel kind="ticket" id={ticket.id} />
              </div>
            )}
            {activeTab === 'tasks' && (
              <PlaybookPanel
                ticketId={ticket.id}
                view={pbView}
                canEdit={canEditTicket}
                onApply={() => setApplyOpen({ playbookId: null })}
                onAddDevice={() => setAddDeviceOpen(true)}
                onUnlinkDevice={(d) => unlinkAsset(d.id)}
                onRemovePlaybook={removePlaybook}
                onRemoveChecklist={removeChecklist}
              />
            )}
            {activeTab === 'tasks' && (
              <TaskList
                kind="ticket"
                parentId={ticket.id}
                tasks={tasks.filter((t) => !formTaskIds.has(t.id))}
                statuses={taskStatuses}
                assignableUsers={assignableUsers}
                canEdit={!!ticket.access?.edit}
                canLog={hasPermission('time.log')}
                canManageOthers={canLogTimeForOthers}
                currentUser={user}
                timerLabel={`${formatTicketId(ticket)} ${ticket.title}`}
                onChanged={afterTimeChange}
              />
            )}
            {activeTab === 'attachments' && (
              <AttachmentsTab
                ticketId={id}
                attachments={attachments}
                onUpload={uploadFile}
                onRemove={removeAttachment}
                canUpload={hasAnyPermission(['tickets.edit_own', 'tickets.edit_department', 'tickets.edit_all'])}
                canRemove={(a) => a.uploadedById === user.id || !!ticket.access?.moderate}
              />
            )}
            {activeTab === 'details' && (
              <div className="space-y-8">
                <DescriptionCard description={ticket.description} canEdit={isStaff && !!ticket.access?.edit} onSave={saveTicketText} />
                <ResolutionTab ticket={ticket} onSave={saveResolution} isStaff={isStaff && !!ticket.access?.edit} />
                <section aria-labelledby="ticket-relationships">
                  <h3 id="ticket-relationships" className="mb-3 text-sm font-semibold" style={{ color: TEXT }}>Relationships{relations.length > 0 ? ` (${relations.length})` : ''}</h3>
                  <RelationshipsTab ticketId={id} relations={relations} isStaff={isStaff && !!ticket.access?.edit} reload={reloadActivityAndRelations} closedStatusNames={closedStatusNames} />
                </section>
                <section aria-labelledby="ticket-activity">
                  <h3 id="ticket-activity" className="mb-3 text-sm font-semibold" style={{ color: TEXT }}>Activity</h3>
                  <ActivityTab
                    activity={activity}
                    total={activityTotal}
                    onLoadMore={() => setActivityLimit((n) => n + SUBLIST_STEP)}
                  />
                </section>
              </div>
            )}
          </div>

          {/* Pinned under the conversation: a one-line bar until clicked. */}
          {activeTab === 'conversation' && (
            <ReplyBox ticket={ticket} onSend={sendReply} fileRef={fileRef} onAttach={handleReplyAttach} isStaff={isStaff} canViewPrivateComments={canViewPrivateComments} collapsible />
          )}
        </div>

        <div className="hidden md:contents">
          <Sidebar
            ticket={ticket}
            collapsed={collapsed}
            onToggle={() => setCollapsed((c) => !c)}
            isStaff={isStaff}
            canEdit={isStaff && !!ticket.access?.edit}
            onStatusChange={handleStatusChange}
            patchTicket={patchTicket}
            onTicketReplaced={setTicket}
            assignableUsers={assignableUsers}
            teams={teams}
            directory={directory}
            ticketStatuses={ticketStatuses}
            tags={ticket.tags || []}
            onAddTag={addTag}
            onRemoveTag={removeTag}
            watchers={watchers}
            onAddWatcher={addWatcher}
            onRemoveWatcher={removeWatcher}
            contactDepartments={assignableContactDepartments(departments.filter((d) => d.companyId === ticket.companyId), contactDepartmentIds, hasPermission)}
            contactDeptAssign={contactDeptAssign}
            onContactDeptChange={(deptId) => setContactDeptAssign((p) => ({ ...p, deptId }))}
            onAssignContactDepartment={assignContactDepartment}
            customFieldDefs={customFieldDefs}
            onSaveCustomField={saveCustomFieldValue}
            onLinkAsset={linkAsset}
            onUnlinkAsset={unlinkAsset}
          />
        </div>
      </div>

      {noResolutionWarning && (
        <Modal title="No resolution has been documented." onClose={() => setNoResolutionWarning(null)}>
          <p className="mb-4 text-sm" style={{ color: MUTED }}>
            Would you like to add one before closing?
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => { setNoResolutionWarning(null); setActiveTab('details'); }}
              className="rounded-md border px-4 py-2 text-sm font-medium"
              style={{ borderColor: BORDER, color: TEXT }}
            >
              Add resolution
            </button>
            <button
              type="button"
              onClick={() => { const status = noResolutionWarning; setNoResolutionWarning(null); applyStatusChange(status); }}
              className="rounded-md px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--color-danger)' }}
            >
              Close without resolution
            </button>
          </div>
        </Modal>
      )}

      {noTimeWarning && (
        <Modal title="No time has been logged on this ticket." onClose={() => setNoTimeWarning(null)}>
          <p className="mb-4 text-sm" style={{ color: MUTED }}>
            You&apos;re about to mark this ticket as {noTimeWarning} without logging any time. This is just a heads-up — you can still proceed.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setNoTimeWarning(null)}
              className="rounded-md border px-4 py-2 text-sm font-medium"
              style={{ borderColor: BORDER, color: TEXT }}
            >
              Go back and log time
            </button>
            <button
              type="button"
              onClick={() => { patchTicket({ status: noTimeWarning }); setNoTimeWarning(null); }}
              className="rounded-md px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--color-danger)' }}
            >
              Close anyway
            </button>
          </div>
        </Modal>
      )}

      {mobileDetailsOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileDetailsOpen(false)} />
          <div
            className="absolute inset-x-0 bottom-0 flex max-h-[85vh] flex-col overflow-hidden rounded-t-2xl border-t"
            style={{ backgroundColor: CARD_BG, borderColor: BORDER }}
          >
            <div className="flex flex-shrink-0 items-center justify-between border-b px-4 py-3" style={{ borderColor: BORDER }}>
              <h3 className="text-base font-semibold" style={{ color: TEXT }}>Details</h3>
              <button type="button" onClick={() => setMobileDetailsOpen(false)} className="text-sm font-medium" style={{ color: BLUE }}>
                Done
              </button>
            </div>
            <div style={{ flex: '1 1 auto', minHeight: 0, overflow: 'hidden' }}>
              <Sidebar
                ticket={ticket}
                collapsed={false}
                mobileSheet
                onToggle={() => {}}
                isStaff={isStaff}
                canEdit={isStaff && !!ticket.access?.edit}
                onStatusChange={handleStatusChange}
                patchTicket={patchTicket}
                onTicketReplaced={setTicket}
                assignableUsers={assignableUsers}
                teams={teams}
                directory={directory}
                ticketStatuses={ticketStatuses}
                tags={ticket.tags || []}
                onAddTag={addTag}
                onRemoveTag={removeTag}
                watchers={watchers}
                onAddWatcher={addWatcher}
                onRemoveWatcher={removeWatcher}
                contactDepartments={assignableContactDepartments(departments.filter((d) => d.companyId === ticket.companyId), contactDepartmentIds, hasPermission)}
                contactDeptAssign={contactDeptAssign}
                onContactDeptChange={(deptId) => setContactDeptAssign((p) => ({ ...p, deptId }))}
                onAssignContactDepartment={assignContactDepartment}
                customFieldDefs={customFieldDefs}
                onSaveCustomField={saveCustomFieldValue}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
