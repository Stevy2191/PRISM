// The default email templates (spec 5a): one entry per key with its
// audience, subject, HTML body and the placeholders it may use. Admins can
// override subject, body and enabled (EmailTemplates rows); everything else
// here is fixed. A placeholder is HTML-escaped unless it says `html: true`;
// only server-built or sanitized values may say so.

const TICKET = [
  { name: 'ticket.number', description: 'Ticket number, e.g. WC-T0042' },
  { name: 'ticket.title', description: 'Ticket title' },
  { name: 'ticket.url', description: 'Link to the ticket' },
  { name: 'ticket.status', description: 'Current status' },
  { name: 'ticket.priority', description: 'Priority' },
  { name: 'contact.firstName', description: "Contact's first name" },
  { name: 'contact.name', description: "Contact's full name" },
  { name: 'tech.name', description: 'Name of the technician' },
  { name: 'org.name', description: 'Your organization name' },
  { name: 'comment.body', description: 'Text of the reply or comment' },
];
const SIGNATURE = { name: 'signature', description: "The technician's email signature", html: true };
const NOTIFICATION = { name: 'notification.message', description: 'What happened' };
const SURVEY = [
  { name: 'survey.question', description: 'The survey question' },
  { name: 'survey.starLinks', description: 'The 1–5 star rating buttons', html: true },
  { name: 'survey.url', description: 'Link to the survey page' },
];

const PORTAL = [
  { name: 'contact.firstName', description: "Contact's first name" },
  { name: 'contact.name', description: "Contact's full name" },
  { name: 'org.name', description: 'Your organization name' },
  { name: 'portal.url', description: 'The one-time link (works once, for 72 hours)' },
  { name: 'portal.home', description: 'The portal address' },
];

const COMPUTER_CODE = [
  { name: 'contact.firstName', description: "Contact's first name" },
  { name: 'contact.name', description: "Contact's full name" },
  { name: 'org.name', description: 'Your organization name' },
  { name: 'computer.name', description: "The computer's name" },
  { name: 'computer.code', description: 'The 6-digit code' },
];

const INVOICE = [
  { name: 'contact.firstName', description: "Contact's first name" },
  { name: 'contact.name', description: "Contact's full name" },
  { name: 'org.name', description: 'Your organization name' },
  { name: 'invoice.number', description: 'Invoice number, e.g. INV-1001' },
  { name: 'invoice.total', description: 'Invoice total, e.g. $145.00' },
  { name: 'invoice.balance', description: 'What is still owed' },
  { name: 'invoice.dueOn', description: 'Due date' },
  { name: 'invoice.payUrl', description: 'Link to view and pay the invoice (no sign-in)' },
];

const staff = (name, subject, intro) => ({
  audience: 'staff',
  name,
  subject,
  bodyHtml: `<p>${intro}</p><p><strong>{{ticket.title}}</strong><br>Priority: {{ticket.priority}} · Status: {{ticket.status}}</p>`
    + '<p><a href="{{ticket.url}}">Open ticket {{ticket.number}}</a></p>',
  placeholders: [...TICKET, NOTIFICATION],
  defaultEnabled: true,
});

const PROJECT = [
  { name: 'project.name', description: 'Project name' },
  { name: 'project.url', description: 'Link to the project' },
  { name: 'org.name', description: 'Your organization name' },
];

// Project notifications (sub-project 6): the message says what happened.
const staffProject = (name, subject, intro) => ({
  audience: 'staff',
  name,
  subject,
  bodyHtml: `<p>${intro}</p><p><strong>{{project.name}}</strong></p><p><a href="{{project.url}}">Open project</a></p>`,
  placeholders: [...PROJECT, NOTIFICATION],
  defaultEnabled: true,
});

const CATALOG = Object.freeze({
  contact_auto_reply: {
    audience: 'contact',
    name: 'Request received (auto-reply)',
    subject: 'Your request has been received [{{ticket.number}}]',
    bodyHtml: '<p>Hi {{contact.firstName}},</p><p>We have received your request and created ticket {{ticket.number}}. '
      + 'Our team will be in touch shortly.</p><p>— {{org.name}}</p>',
    placeholders: TICKET,
    defaultEnabled: true,
  },
  contact_tech_reply: {
    audience: 'contact',
    name: 'Reply from a technician',
    subject: 'Re: [{{ticket.number}}] {{ticket.title}}',
    bodyHtml: '<p>{{comment.body}}</p><p>{{signature}}</p>'
      + '<p style="color:#64748b">Reply to this email to respond to your ticket.</p>',
    placeholders: [...TICKET, SIGNATURE],
    defaultEnabled: true,
  },
  // A new email to customers, so it starts switched off.
  contact_resolved: {
    audience: 'contact',
    name: 'Ticket resolved',
    subject: 'Your request is resolved [{{ticket.number}}] {{ticket.title}}',
    bodyHtml: '<p>Hi {{contact.firstName}},</p><p>Your request "{{ticket.title}}" has been marked {{ticket.status}}.</p>'
      + '<p>If anything is still wrong, just reply to this email.</p><p>— {{org.name}}</p>',
    placeholders: TICKET,
    defaultEnabled: false,
  },
  contact_csat_survey: {
    audience: 'contact',
    name: 'Satisfaction survey',
    subject: 'How did we do? [{{ticket.number}}] {{ticket.title}}',
    bodyHtml: '<p>Hi {{contact.firstName}},</p><p>Your recent support request has been resolved. We\'d love to hear how we did.</p>'
      + '<p><strong>{{survey.question}}</strong></p><p style="text-align:center">{{survey.starLinks}}</p>'
      + '<p style="text-align:center"><a href="{{survey.url}}">Or click here to leave detailed feedback</a></p>',
    placeholders: [...TICKET, ...SURVEY],
    defaultEnabled: true,
  },
  // Client portal (7a). Sent only when staff press "Send portal invite" or
  // the contact asks for a reset, so both start on.
  contact_portal_invite: {
    audience: 'contact',
    name: 'Portal invite',
    subject: 'Your {{org.name}} support portal account',
    bodyHtml: '<p>Hi {{contact.firstName}},</p><p>You can now use the {{org.name}} support portal to raise requests and follow them.</p>'
      + '<p><a href="{{portal.url}}">Set your password</a></p>'
      + '<p style="color:#64748b">This link works once and expires in 72 hours. After that, sign in at {{portal.home}}.</p>',
    placeholders: PORTAL,
    defaultEnabled: true,
  },
  contact_portal_reset: {
    audience: 'contact',
    name: 'Portal password reset',
    subject: 'Reset your {{org.name}} support portal password',
    bodyHtml: '<p>Hi {{contact.firstName}},</p><p>Someone asked to reset your support portal password. If that was you, choose a new one here:</p>'
      + '<p><a href="{{portal.url}}">Reset your password</a></p>'
      + '<p style="color:#64748b">This link works once and expires in 72 hours. If you didn\'t ask, ignore this email; your password stays the same.</p>',
    placeholders: PORTAL,
    defaultEnabled: true,
  },
  // Each company has its own portal (CS): someone at the plain /portal
  // address asks for theirs.
  contact_portal_link: {
    audience: 'contact',
    name: 'Portal link',
    subject: 'Your {{org.name}} support portal link',
    bodyHtml: '<p>Hi {{contact.firstName}},</p><p>Here is the link to your support portal. Bookmark it: it is the one address you sign in at.</p>'
      + '<p><a href="{{portal.home}}">{{portal.home}}</a></p>'
      + '<p style="color:#64748b">If you didn\'t ask for this, you can ignore this email.</p>',
    placeholders: PORTAL,
    defaultEnabled: true,
  },
  // The Help desk app on a computer (services/agent/trayConfirm).
  contact_computer_code: {
    audience: 'contact',
    name: 'Help desk app code',
    subject: 'Your {{org.name}} help desk code',
    bodyHtml: '<p>Hi {{contact.firstName}},</p><p>Your code for the Help desk app on {{computer.name}} is:</p>'
      + '<p style="font-size:24px"><strong>{{computer.code}}</strong></p>'
      + '<p style="color:#64748b">It works for 10 minutes. If you didn\'t ask for it, ignore this email and don\'t share the code with anyone.</p>',
    placeholders: COMPUTER_CODE,
    defaultEnabled: true,
  },
  // Invoices (Phase 3): the invoice with its pay link; reminders.
  invoice_sent: {
    audience: 'contact',
    name: 'Invoice',
    subject: 'Invoice {{invoice.number}} from {{org.name}}',
    bodyHtml: '<p>Hi {{contact.firstName}},</p><p>Here is invoice {{invoice.number}} for {{invoice.total}}, due {{invoice.dueOn}}. The PDF is attached.</p>'
      + '<p><a href="{{invoice.payUrl}}">View and pay online</a></p>'
      + '<p style="color:#64748b">Thank you for your business.</p>',
    placeholders: INVOICE,
    defaultEnabled: true,
  },
  invoice_reminder_due: {
    audience: 'contact',
    name: 'Invoice reminder (before due)',
    subject: 'Reminder: invoice {{invoice.number}} is due {{invoice.dueOn}}',
    bodyHtml: '<p>Hi {{contact.firstName}},</p><p>A friendly reminder that invoice {{invoice.number}} ({{invoice.balance}} still to pay) is due {{invoice.dueOn}}.</p>'
      + '<p><a href="{{invoice.payUrl}}">View and pay online</a></p>'
      + '<p style="color:#64748b">If you have already paid, thank you, and please ignore this email.</p>',
    placeholders: INVOICE,
    defaultEnabled: true,
  },
  invoice_reminder_late: {
    audience: 'contact',
    name: 'Invoice reminder (overdue)',
    subject: 'Invoice {{invoice.number}} is overdue',
    bodyHtml: '<p>Hi {{contact.firstName}},</p><p>Invoice {{invoice.number}} was due {{invoice.dueOn}} and {{invoice.balance}} is still to pay.</p>'
      + '<p><a href="{{invoice.payUrl}}">View and pay online</a></p>'
      + '<p style="color:#64748b">If you have already paid, thank you, and please ignore this email. Questions? Just reply.</p>',
    placeholders: INVOICE,
    defaultEnabled: true,
  },
  // Someone from an allowed Active Directory group was approved.
  staff_account_ready: {
    audience: 'staff',
    name: 'Account approved',
    subject: 'You can now sign in to PRISM',
    bodyHtml: '<p>Hi {{user.name}},</p><p>Your account is ready. Sign in with your usual Windows username and password.</p>'
      + '<p><a href="{{prism.url}}">Sign in</a></p>',
    placeholders: [
      { name: 'user.name', description: "The person's name" },
      { name: 'org.name', description: 'Your organization name' },
      { name: 'prism.url', description: 'The sign-in page' },
    ],
    defaultEnabled: true,
  },
  staff_assigned: staff('Ticket assigned to you', '[{{ticket.number}}] Assigned to you: {{ticket.title}}', '{{notification.message}}'),
  staff_reply: staff('New reply or comment', '[{{ticket.number}}] New comment: {{ticket.title}}', '{{notification.message}}'),
  staff_watcher_update: staff('Update on a watched ticket', '[{{ticket.number}}] Update: {{ticket.title}}', '{{notification.message}}'),
  staff_new_in_queue: staff('New ticket in your queue', '[{{ticket.number}}] New in your queue: {{ticket.title}}', '{{notification.message}}'),
  staff_sla_warning: staff('SLA warning', '[{{ticket.number}}] SLA warning: {{ticket.title}}', '{{notification.message}}'),
  staff_sla_breached: staff('SLA breached', '[{{ticket.number}}] SLA breached: {{ticket.title}}', '{{notification.message}}'),
  staff_task_added: staffProject('Added to a project task', '[{{project.name}}] You were added to a task', '{{notification.message}}'),
  staff_task_unblocked: staffProject('Project task ready to start', '[{{project.name}}] A task you are on is ready to start', '{{notification.message}}'),
  staff_budget_warning: staffProject('Project budget warning', '[{{project.name}}] Budget warning', '{{notification.message}}'),
  staff_budget_reached: staffProject('Project budget reached', '[{{project.name}}] Budget reached', '{{notification.message}}'),
});

Object.values(CATALOG).forEach((t) => Object.freeze(t));

module.exports = { CATALOG };
