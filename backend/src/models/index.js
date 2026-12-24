// Loads all models, registers them on the shared Sequelize instance,
// and wires up associations. Import { ...models } from here everywhere.
const sequelize = require('../config/database');

const User = require('./User')(sequelize);
const Department = require('./Department')(sequelize);
const Project = require('./Project')(sequelize);
const ProjectMember = require('./ProjectMember')(sequelize);
const ProjectContact = require('./ProjectContact')(sequelize);
const Task = require('./Task')(sequelize);
const ProjectPhase = require('./ProjectPhase')(sequelize);
const TaskDependency = require('./TaskDependency')(sequelize);
const ProjectTemplate = require('./ProjectTemplate')(sequelize);
const ProjectTemplatePhase = require('./ProjectTemplatePhase')(sequelize);
const ProjectTemplateTask = require('./ProjectTemplateTask')(sequelize);
const ProjectTemplateDependency = require('./ProjectTemplateDependency')(sequelize);
const TaskAssignee = require('./TaskAssignee')(sequelize);
const TaskStatus = require('./TaskStatus')(sequelize);
const WorkType = require('./WorkType')(sequelize);
const ProjectExpense = require('./ProjectExpense')(sequelize);
const ProjectMaterial = require('./ProjectMaterial')(sequelize);
const ProjectFile = require('./ProjectFile')(sequelize);
const ProjectActivity = require('./ProjectActivity')(sequelize);
const Ticket = require('./Ticket')(sequelize);
const Comment = require('./Comment')(sequelize);
const Attachment = require('./Attachment')(sequelize);
const TimeEntry = require('./TimeEntry')(sequelize);
const ApiKey = require('./ApiKey')(sequelize);
const OAuthClient = require('./OAuthClient')(sequelize);
const OAuthRequest = require('./OAuthRequest')(sequelize);
const OAuthConnection = require('./OAuthConnection')(sequelize);
const AuditLog = require('./AuditLog')(sequelize);
const Blueprint = require('./Blueprint')(sequelize);
const TicketRelation = require('./TicketRelation')(sequelize);
const SystemSettings = require('./SystemSettings')(sequelize);
const Holiday = require('./Holiday')(sequelize);
const CsatResponse = require('./CsatResponse')(sequelize);
const Team = require('./Team')(sequelize);
const TeamMember = require('./TeamMember')(sequelize);
const CustomField = require('./CustomField')(sequelize);
const TicketFieldValue = require('./TicketFieldValue')(sequelize);
const ActiveTimer = require('./ActiveTimer')(sequelize);
const Notification = require('./Notification')(sequelize);
const SavedFilter = require('./SavedFilter')(sequelize);
const TicketWatcher = require('./TicketWatcher')(sequelize);
const TicketActivity = require('./TicketActivity')(sequelize);
const TicketStatus = require('./TicketStatus')(sequelize);
const ProjectStatus = require('./ProjectStatus')(sequelize);
const Role = require('./Role')(sequelize);
const Permission = require('./Permission')(sequelize);
const RolePermission = require('./RolePermission')(sequelize);
const UserRole = require('./UserRole')(sequelize);
const UserPermissionOverride = require('./UserPermissionOverride')(sequelize);
const SystemAuditLog = require('./SystemAuditLog')(sequelize);
const ProjectIdSequence = require('./ProjectIdSequence')(sequelize);
const Contact = require('./Contact')(sequelize);
const ContactActivity = require('./ContactActivity')(sequelize);
const WorkflowRule = require('./WorkflowRule')(sequelize);
const WorkflowCondition = require('./WorkflowCondition')(sequelize);
const WorkflowAction = require('./WorkflowAction')(sequelize);
const WorkflowRuleLog = require('./WorkflowRuleLog')(sequelize);
const SavedReportView = require('./SavedReportView')(sequelize);
const SavedCustomReport = require('./SavedCustomReport')(sequelize);
const UserCalendarIntegration = require('./UserCalendarIntegration')(sequelize);
const CalendarEventCache = require('./CalendarEventCache')(sequelize);
const DashboardLayout = require('./DashboardLayout')(sequelize);
const UserPreference = require('./UserPreference')(sequelize);
const AgentNotice = require('./AgentNotice')(sequelize);
const AgentUserLink = require('./AgentUserLink')(sequelize);
const AgentConfirmCode = require('./AgentConfirmCode')(sequelize);
const AdSyncLog = require('./AdSyncLog')(sequelize);
const AdGroupMapping = require('./AdGroupMapping')(sequelize);
const SsoProvider = require('./SsoProvider')(sequelize);
const SsoIdentity = require('./SsoIdentity')(sequelize);
const UserSecondStep = require('./UserSecondStep')(sequelize);
const UserRecoveryCode = require('./UserRecoveryCode')(sequelize);
const UserPasskey = require('./UserPasskey')(sequelize);
const SsoGroupMapping = require('./SsoGroupMapping')(sequelize);
const SsoAuthRequest = require('./SsoAuthRequest')(sequelize);
const SlaPolicy = require('./SlaPolicy')(sequelize);
const SlaTarget = require('./SlaTarget')(sequelize);
const TicketSla = require('./TicketSla')(sequelize);
const TicketDueDateChange = require('./TicketDueDateChange')(sequelize);
const EmailTemplate = require('./EmailTemplate')(sequelize);
const TicketCc = require('./TicketCc')(sequelize);
const CannedResponse = require('./CannedResponse')(sequelize);
const TicketCategory = require('./TicketCategory')(sequelize);
const RecurringTicket = require('./RecurringTicket')(sequelize);
const EmailProcessingLog = require('./EmailProcessingLog')(sequelize);
const InboundEmailAttempt = require('./InboundEmailAttempt')(sequelize);
const CsatSurvey = require('./CsatSurvey')(sequelize);
const AssetCategory = require('./AssetCategory')(sequelize);
const Asset = require('./Asset')(sequelize);
const AssetTicket = require('./AssetTicket')(sequelize);
const AssetActivity = require('./AssetActivity')(sequelize);
const AssetCategoryField = require('./AssetCategoryField')(sequelize);
const AssetFieldValue = require('./AssetFieldValue')(sequelize);
const AssetCheckout = require('./AssetCheckout')(sequelize);
const AssetAttachment = require('./AssetAttachment')(sequelize);
const License = require('./License')(sequelize);
const LicenseAsset = require('./LicenseAsset')(sequelize);
const LicenseContact = require('./LicenseContact')(sequelize);
const LicenseAttachment = require('./LicenseAttachment')(sequelize);
const LicenseActivity = require('./LicenseActivity')(sequelize);
const LicenseTicket = require('./LicenseTicket')(sequelize);
const Contract = require('./Contract')(sequelize);
const ContractAsset = require('./ContractAsset')(sequelize);
const ContractAttachment = require('./ContractAttachment')(sequelize);
const ContractActivity = require('./ContractActivity')(sequelize);
const ContractTicket = require('./ContractTicket')(sequelize);
const KbCategory = require('./KbCategory')(sequelize);
const KbArticle = require('./KbArticle')(sequelize);
const KbAttachment = require('./KbAttachment')(sequelize);
const Company = require('./Company')(sequelize);
const CompanyDomain = require('./CompanyDomain')(sequelize);
const Site = require('./Site')(sequelize);
const UserCompanyAccess = require('./UserCompanyAccess')(sequelize);
const RoleCompanyAccess = require('./RoleCompanyAccess')(sequelize);
const DirectoryAllowed = require('./DirectoryAllowed')(sequelize);
const DirectoryRequest = require('./DirectoryRequest')(sequelize);
const PortalToken = require('./PortalToken')(sequelize);
const CompanyPortalAdmin = require('./CompanyPortalAdmin')(sequelize);
const DepartmentPortalAdmin = require('./DepartmentPortalAdmin')(sequelize);
const KbArticleAudience = require('./KbArticleAudience')(sequelize);
const DetectedDepartment = require('./DetectedDepartment')(sequelize);
const AgentEnrollmentKey = require('./AgentEnrollmentKey')(sequelize);
const Device = require('./Device')(sequelize);
const AssetSoftware = require('./AssetSoftware')(sequelize);
const CompanyCatalogItem = require('./CompanyCatalogItem')(sequelize);
const LedgerAccount = require('./LedgerAccount')(sequelize);
const LedgerEntry = require('./LedgerEntry')(sequelize);
const LedgerLine = require('./LedgerLine')(sequelize);
const TaxRate = require('./TaxRate')(sequelize);
const TaxCategory = require('./TaxCategory')(sequelize);
const CompanyBilling = require('./CompanyBilling')(sequelize);
const CatalogProduct = require('./CatalogProduct')(sequelize);
const Bill = require('./Bill')(sequelize);
const BillLine = require('./BillLine')(sequelize);
const StockMovement = require('./StockMovement')(sequelize);
const PurchaseOrder = require('./PurchaseOrder')(sequelize);
const PurchaseOrderLine = require('./PurchaseOrderLine')(sequelize);
const Expense = require('./Expense')(sequelize);
const Agreement = require('./Agreement')(sequelize);
const AgreementLine = require('./AgreementLine')(sequelize);
const Invoice = require('./Invoice')(sequelize);
const InvoiceLine = require('./InvoiceLine')(sequelize);
const Payment = require('./Payment')(sequelize);
const Refund = require('./Refund')(sequelize);
const Timesheet = require('./Timesheet')(sequelize);
const AgentNonce = require('./AgentNonce')(sequelize);
const Mdm = require('./Mdm')(sequelize);
const Form = require('./Form')(sequelize);
const FormVersion = require('./FormVersion')(sequelize);
const Playbook = require('./Playbook')(sequelize);
const TicketPlaybook = require('./TicketPlaybook')(sequelize);
const TicketForm = require('./TicketForm')(sequelize);
const TicketFormSecret = require('./TicketFormSecret')(sequelize);
const TicketPlaybookSuggestion = require('./TicketPlaybookSuggestion')(sequelize);

const db = {
  sequelize,
  User,
  Department,
  Contact,
  ContactActivity,
  WorkflowRule,
  WorkflowCondition,
  DashboardLayout,
  UserPreference,
  AgentNotice,
  AgentUserLink,
  AgentConfirmCode,
  AdSyncLog,
  AdGroupMapping,
  SsoProvider,
  SsoIdentity,
  UserSecondStep,
  UserRecoveryCode,
  UserPasskey,
  SsoGroupMapping,
  SsoAuthRequest,
  WorkflowAction,
  WorkflowRuleLog,
  SavedReportView,
  SavedCustomReport,
  UserCalendarIntegration,
  CalendarEventCache,
  Project,
  ProjectMember,
  ProjectContact,
  ProjectExpense,
  ProjectMaterial,
  ProjectFile,
  ProjectActivity,
  Ticket,
  Comment,
  Attachment,
  TimeEntry,
  Task,
  ProjectPhase,
  TaskDependency,
  ProjectTemplate,
  ProjectTemplatePhase,
  ProjectTemplateTask,
  ProjectTemplateDependency,
  TaskAssignee,
  TaskStatus,
  WorkType,
  ApiKey,
  OAuthClient,
  OAuthRequest,
  OAuthConnection,
  AuditLog,
  Blueprint,
  TicketRelation,
  SystemSettings,
  Holiday,
  CsatResponse,
  Team,
  TeamMember,
  CustomField,
  TicketFieldValue,
  ActiveTimer,
  Notification,
  SavedFilter,
  TicketWatcher,
  TicketActivity,
  TicketStatus,
  ProjectStatus,
  Role,
  Permission,
  RolePermission,
  UserRole,
  UserPermissionOverride,
  SystemAuditLog,
  ProjectIdSequence,
  SlaPolicy,
  SlaTarget,
  TicketSla,
  TicketDueDateChange,
  EmailTemplate,
  TicketCc,
  CannedResponse,
  TicketCategory,
  RecurringTicket,
  EmailProcessingLog,
  InboundEmailAttempt,
  CsatSurvey,
  AssetCategory,
  Asset,
  AssetTicket,
  AssetActivity,
  AssetCategoryField,
  AssetFieldValue,
  AssetCheckout,
  AssetAttachment,
  License,
  LicenseAsset,
  LicenseContact,
  LicenseAttachment,
  LicenseActivity,
  LicenseTicket,
  Contract,
  ContractAsset,
  ContractAttachment,
  ContractActivity,
  ContractTicket,
  KbCategory,
  KbArticle,
  KbAttachment,
  Company,
  CompanyDomain,
  Site,
  UserCompanyAccess,
  RoleCompanyAccess,
  DirectoryAllowed,
  DirectoryRequest,
  PortalToken,
  CompanyPortalAdmin,
  DepartmentPortalAdmin,
  KbArticleAudience,
  DetectedDepartment,
  AgentEnrollmentKey,
  Device,
  AssetSoftware,
  CompanyCatalogItem,
  LedgerAccount,
  LedgerEntry,
  LedgerLine,
  TaxRate,
  TaxCategory,
  CompanyBilling,
  CatalogProduct,
  Bill,
  BillLine,
  StockMovement,
  PurchaseOrder,
  PurchaseOrderLine,
  Expense,
  Agreement,
  AgreementLine,
  Invoice,
  InvoiceLine,
  Payment,
  Refund,
  Timesheet,
  AgentNonce,
  Mdm,
  Form,
  FormVersion,
  Playbook,
  TicketPlaybook,
  TicketForm,
  TicketFormSecret,
  TicketPlaybookSuggestion,
};

// ---- Associations ----

// Department <-> User
Department.hasMany(User, { foreignKey: 'departmentId', as: 'members' });
User.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });

// Department <-> Project (two distinct roles: who does the work vs. who
// it's for — see Project.js for the field-level explanation)
Department.hasMany(Project, { foreignKey: 'ownerDepartmentId', as: 'ownedProjects' });
Project.belongsTo(Department, { foreignKey: 'ownerDepartmentId', as: 'ownerDepartment' });
Department.hasMany(Project, { foreignKey: 'forDepartmentId', as: 'projectsFor' });
Project.belongsTo(Department, { foreignKey: 'forDepartmentId', as: 'forDepartment' });

// Project lead + team + creator
Project.belongsTo(User, { foreignKey: 'assignedToUserId', as: 'lead' });
User.hasMany(Project, { foreignKey: 'assignedToUserId', as: 'ledProjects' });
Project.belongsTo(Team, { foreignKey: 'teamId', as: 'team' });
Project.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });

// Project <-> ProjectMember
Project.hasMany(ProjectMember, { foreignKey: 'projectId', as: 'members', onDelete: 'CASCADE' });
ProjectMember.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
// CN: customer contacts named on a project (portal).
Project.belongsToMany(Contact, {
  through: ProjectContact, foreignKey: 'projectId', otherKey: 'contactId', as: 'customerContacts',
});
Contact.belongsToMany(Project, {
  through: ProjectContact, foreignKey: 'contactId', otherKey: 'projectId', as: 'followedProjects',
});
ProjectMember.belongsTo(User, { foreignKey: 'userId', as: 'user' });
User.hasMany(ProjectMember, { foreignKey: 'userId', as: 'projectMemberships' });

// Project expenses / materials / files / activity
Project.hasMany(ProjectExpense, { foreignKey: 'projectId', as: 'expenses', onDelete: 'CASCADE' });
ProjectExpense.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
ProjectExpense.belongsTo(User, { foreignKey: 'loggedBy', as: 'loggedByUser' });

Project.hasMany(ProjectMaterial, { foreignKey: 'projectId', as: 'materials', onDelete: 'CASCADE' });
ProjectMaterial.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
ProjectMaterial.belongsTo(User, { foreignKey: 'addedBy', as: 'addedByUser' });

Project.hasMany(ProjectFile, { foreignKey: 'projectId', as: 'files', onDelete: 'CASCADE' });
ProjectFile.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
ProjectFile.belongsTo(User, { foreignKey: 'uploadedBy', as: 'uploadedByUser' });

Project.hasMany(ProjectActivity, { foreignKey: 'projectId', as: 'activity', onDelete: 'CASCADE' });
ProjectActivity.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
ProjectActivity.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Project <-> Ticket
Project.hasMany(Ticket, { foreignKey: 'projectId', as: 'tickets' });
Ticket.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });

// Department <-> Ticket
Department.hasMany(Ticket, { foreignKey: 'departmentId', as: 'tickets' });
Ticket.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });

// Ticket assignee / contact (customer). requesterId/requester is kept as a
// legacy association for historical rows only — new code uses contactId.
Ticket.belongsTo(User, { foreignKey: 'assigneeId', as: 'assignee' });
Ticket.belongsTo(User, { foreignKey: 'requesterId', as: 'requester' });
Ticket.belongsTo(User, { foreignKey: 'resolutionUpdatedBy', as: 'resolutionUpdatedByUser' });
Ticket.belongsTo(Contact, { foreignKey: 'contactId', as: 'contact' });
User.hasMany(Ticket, { foreignKey: 'assigneeId', as: 'assignedTickets' });
User.hasMany(Ticket, { foreignKey: 'requesterId', as: 'requestedTickets' });
Contact.hasMany(Ticket, { foreignKey: 'contactId', as: 'tickets' });

// Contact <-> Department / User (assignedTo, createdBy)
Contact.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
Department.hasMany(Contact, { foreignKey: 'departmentId', as: 'contacts' });
Contact.belongsTo(User, { foreignKey: 'assignedTo', as: 'assignedToUser' });
Contact.belongsTo(User, { foreignKey: 'createdBy', as: 'createdByUser' });

// AD group -> department mapping (contacts sync)
AdGroupMapping.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
Department.hasMany(AdGroupMapping, { foreignKey: 'departmentId', as: 'adGroupMappings' });

// Contact <-> ContactActivity
Contact.hasMany(ContactActivity, { foreignKey: 'contactId', as: 'activity', onDelete: 'CASCADE' });
ContactActivity.belongsTo(Contact, { foreignKey: 'contactId', as: 'contact' });
ContactActivity.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Workflow rules
WorkflowRule.hasMany(WorkflowCondition, { foreignKey: 'ruleId', as: 'conditions', onDelete: 'CASCADE' });
WorkflowCondition.belongsTo(WorkflowRule, { foreignKey: 'ruleId', as: 'rule' });
WorkflowRule.hasMany(WorkflowAction, { foreignKey: 'ruleId', as: 'actions', onDelete: 'CASCADE' });
WorkflowAction.belongsTo(WorkflowRule, { foreignKey: 'ruleId', as: 'rule' });
WorkflowRule.hasMany(WorkflowRuleLog, { foreignKey: 'ruleId', as: 'logs', onDelete: 'CASCADE' });
WorkflowRuleLog.belongsTo(WorkflowRule, { foreignKey: 'ruleId', as: 'rule' });
WorkflowRuleLog.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
WorkflowRule.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
Ticket.belongsTo(User, { foreignKey: 'createdBy', as: 'createdByUser' });

// Ticket <-> Comment
Ticket.hasMany(Comment, { foreignKey: 'ticketId', as: 'comments', onDelete: 'CASCADE' });
Comment.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
Comment.belongsTo(User, { foreignKey: 'authorId', as: 'author' });
User.hasMany(Comment, { foreignKey: 'authorId', as: 'comments' });

// Ticket <-> Attachment
Ticket.hasMany(Attachment, { foreignKey: 'ticketId', as: 'attachments', onDelete: 'CASCADE' });
Attachment.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
Attachment.belongsTo(User, { foreignKey: 'uploadedById', as: 'uploadedBy' });

// One task model for tickets and projects; subtasks are tasks with parentTaskId.
Ticket.hasMany(Task, { foreignKey: 'ticketId', as: 'tasks' });
Project.hasMany(Task, { foreignKey: 'projectId', as: 'tasks' });
Task.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
Task.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
Task.belongsTo(Task, { foreignKey: 'parentTaskId', as: 'parentTask' });
Task.hasMany(Task, { foreignKey: 'parentTaskId', as: 'subtasks' });
Task.belongsTo(TaskStatus, { foreignKey: 'statusId', as: 'status' });
Task.belongsTo(User, { foreignKey: 'assigneeId', as: 'assignee' });
Task.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
Task.belongsTo(Ticket, { foreignKey: 'linkedTicketId', as: 'linkedTicket' });

// Project structure (sub-project 6): phases, dependencies, helpers
Project.hasMany(ProjectPhase, { foreignKey: 'projectId', as: 'phases', onDelete: 'CASCADE' });
ProjectPhase.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
ProjectPhase.hasMany(Task, { foreignKey: 'phaseId', as: 'tasks', onDelete: 'SET NULL' });
Task.belongsTo(ProjectPhase, { foreignKey: 'phaseId', as: 'phase' });
Task.hasMany(TaskDependency, { foreignKey: 'successorId', as: 'predecessorLinks', onDelete: 'CASCADE' });
Task.hasMany(TaskDependency, { foreignKey: 'predecessorId', as: 'successorLinks', onDelete: 'CASCADE' });
TaskDependency.belongsTo(Task, { foreignKey: 'predecessorId', as: 'predecessor' });
TaskDependency.belongsTo(Task, { foreignKey: 'successorId', as: 'successor' });
TaskDependency.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
// Helpers only; Tasks.assigneeId stays the main assignee.
Task.belongsToMany(User, { through: TaskAssignee, foreignKey: 'taskId', otherKey: 'userId', as: 'helpers' });
User.belongsToMany(Task, { through: TaskAssignee, foreignKey: 'userId', otherKey: 'taskId', as: 'helpingTasks' });
Task.hasMany(TaskAssignee, { foreignKey: 'taskId', as: 'helperLinks', onDelete: 'CASCADE' });
TaskAssignee.belongsTo(User, { foreignKey: 'userId', as: 'user' });
TaskAssignee.belongsTo(User, { foreignKey: 'addedBy', as: 'adder' });
Notification.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
ProjectExpense.belongsTo(Task, { foreignKey: 'taskId', as: 'task' });
ProjectMaterial.belongsTo(Task, { foreignKey: 'taskId', as: 'task' });
ProjectFile.belongsTo(Task, { foreignKey: 'taskId', as: 'task' });

// The one time ledger. No database cascades: deleting a ticket removes its
// time and tasks in code (tickets/core remove); a deleted user's time stays.
Ticket.hasMany(TimeEntry, { foreignKey: 'ticketId', as: 'timeEntries' });
Project.hasMany(TimeEntry, { foreignKey: 'projectId', as: 'timeEntries' });
User.hasMany(TimeEntry, { foreignKey: 'userId', as: 'timeEntries' });
TimeEntry.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
TimeEntry.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
TimeEntry.belongsTo(Task, { foreignKey: 'taskId', as: 'task' });
TimeEntry.belongsTo(User, { foreignKey: 'userId', as: 'user' });
TimeEntry.belongsTo(User, { foreignKey: 'loggedById', as: 'loggedBy' });
TimeEntry.belongsTo(WorkType, { foreignKey: 'workTypeId', as: 'workType' });
ActiveTimer.belongsTo(Task, { foreignKey: 'taskId', as: 'task' });

// Blueprint
Blueprint.belongsTo(User, { foreignKey: 'createdById', as: 'createdBy' });
Blueprint.belongsTo(Department, { foreignKey: 'defaultDepartmentId', as: 'defaultDepartment' });
Ticket.belongsTo(Blueprint, { foreignKey: 'blueprintId', as: 'blueprint' });

// Ticket relations (self-referential many-to-many via TicketRelation)
Ticket.hasMany(TicketRelation, { foreignKey: 'ticketId', as: 'relations', onDelete: 'CASCADE' });
Ticket.hasMany(TicketRelation, { foreignKey: 'relatedTicketId', as: 'inverseRelations', onDelete: 'CASCADE' });
TicketRelation.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
TicketRelation.belongsTo(Ticket, { foreignKey: 'relatedTicketId', as: 'relatedTicket' });

// User <-> ApiKey
User.hasMany(ApiKey, { foreignKey: 'userId', as: 'apiKeys', onDelete: 'CASCADE' });
ApiKey.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// MCP-O: apps people connect to PRISM, their consents and connections
OAuthRequest.belongsTo(OAuthClient, { foreignKey: 'clientId', as: 'client' });
OAuthConnection.belongsTo(OAuthClient, { foreignKey: 'clientId', as: 'client' });
OAuthConnection.belongsTo(User, { foreignKey: 'userId', as: 'user' });
User.hasMany(OAuthConnection, { foreignKey: 'userId', as: 'oauthConnections', onDelete: 'CASCADE' });

// User <-> AuditLog
User.hasMany(AuditLog, { foreignKey: 'userId', as: 'auditLogs' });
AuditLog.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Teams
Department.hasMany(Team, { foreignKey: 'departmentId', as: 'teams' });
Team.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
Team.belongsToMany(User, { through: TeamMember, foreignKey: 'teamId', otherKey: 'userId', as: 'members' });
User.belongsToMany(Team, { through: TeamMember, foreignKey: 'userId', otherKey: 'teamId', as: 'teams' });
Team.hasMany(TeamMember, { foreignKey: 'teamId', as: 'memberships', onDelete: 'CASCADE' });
TeamMember.belongsTo(Team, { foreignKey: 'teamId', as: 'team' });
TeamMember.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Ticket.belongsTo(Team, { foreignKey: 'teamId', as: 'team' });
Team.hasMany(Ticket, { foreignKey: 'teamId', as: 'tickets' });

// Business hours / holidays
SlaPolicy.hasMany(SlaTarget, { foreignKey: 'slaPolicyId', as: 'targets', onDelete: 'CASCADE' });
SlaTarget.belongsTo(SlaPolicy, { foreignKey: 'slaPolicyId', as: 'policy' });
// CS: each company has its own SLA row; the one with no company is the starting values.
Company.hasOne(SlaPolicy, { foreignKey: 'companyId', as: 'sla', onDelete: 'CASCADE' });
SlaPolicy.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
SlaPolicy.hasMany(Holiday, { foreignKey: 'slaPolicyId', as: 'holidays', onDelete: 'CASCADE' });
Holiday.belongsTo(SlaPolicy, { foreignKey: 'slaPolicyId', as: 'policy' });
Ticket.hasOne(TicketSla, { foreignKey: 'ticketId', as: 'sla', onDelete: 'CASCADE' });
TicketSla.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
TicketSla.belongsTo(SlaPolicy, { foreignKey: 'slaPolicyId', as: 'policy' });
Ticket.hasMany(TicketDueDateChange, { foreignKey: 'ticketId', as: 'dueDateChanges', onDelete: 'CASCADE' });
TicketDueDateChange.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Ticket.hasMany(TicketCc, { foreignKey: 'ticketId', as: 'ccs', onDelete: 'CASCADE' });
TicketCc.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
TicketCc.belongsTo(Contact, { foreignKey: 'contactId', as: 'contact' });

// Desk tools (5b).
Ticket.belongsTo(Ticket, { foreignKey: 'mergedIntoId', as: 'mergedInto' });
CannedResponse.belongsTo(User, { foreignKey: 'ownerId', as: 'owner' });
TicketCategory.hasMany(TicketCategory, { foreignKey: 'parentId', as: 'children' });
TicketCategory.belongsTo(TicketCategory, { foreignKey: 'parentId', as: 'parent' });
CannedResponse.belongsTo(Team, { foreignKey: 'teamId', as: 'team' });
RecurringTicket.belongsTo(Contact, { foreignKey: 'contactId', as: 'contact' });
RecurringTicket.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
RecurringTicket.belongsTo(Team, { foreignKey: 'teamId', as: 'team' });
RecurringTicket.belongsTo(User, { foreignKey: 'assigneeId', as: 'assignee' });
RecurringTicket.belongsTo(User, { foreignKey: 'createdById', as: 'createdBy' });
RecurringTicket.belongsTo(Ticket, { foreignKey: 'lastTicketId', as: 'lastTicket' });
EmailTemplate.belongsTo(User, { foreignKey: 'updatedById', as: 'updatedBy' });

// CSAT
Ticket.hasOne(CsatResponse, { foreignKey: 'ticketId', as: 'csat', onDelete: 'CASCADE' });
CsatResponse.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
CsatResponse.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// CSAT surveys (automated, contact-facing, token-based — distinct from the
// staff-entered CsatResponse above)
Ticket.hasMany(CsatSurvey, { foreignKey: 'ticketId', as: 'csatSurveys', onDelete: 'CASCADE' });
Ticket.hasOne(CsatSurvey, { foreignKey: 'ticketId', as: 'csatSurvey', onDelete: 'CASCADE' });
CsatSurvey.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
CsatSurvey.belongsTo(Contact, { foreignKey: 'contactId', as: 'contact' });
CsatSurvey.belongsTo(User, { foreignKey: 'assignedToUserId', as: 'assignedToUser' });
User.hasMany(CsatSurvey, { foreignKey: 'assignedToUserId', as: 'csatSurveys' });

// Asset tracking
AssetCategory.hasMany(Asset, { foreignKey: 'categoryId', as: 'assets' });
Asset.belongsTo(AssetCategory, { foreignKey: 'categoryId', as: 'category' });
Asset.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
Asset.belongsTo(Contact, { foreignKey: 'assignedToContactId', as: 'assignedToContact' });
Asset.belongsTo(User, { foreignKey: 'assignedToUserId', as: 'assignedToUser' });
Asset.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });

Asset.hasMany(AssetTicket, { foreignKey: 'assetId', as: 'assetTickets', onDelete: 'CASCADE' });
AssetTicket.belongsTo(Asset, { foreignKey: 'assetId', as: 'asset' });
AssetTicket.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
AssetTicket.belongsTo(User, { foreignKey: 'linkedBy', as: 'linkedByUser' });
Ticket.hasMany(AssetTicket, { foreignKey: 'ticketId', as: 'assetTickets', onDelete: 'CASCADE' });

// Convenience many-to-many, backed by the same AssetTickets join rows above.
Asset.belongsToMany(Ticket, { through: AssetTicket, foreignKey: 'assetId', otherKey: 'ticketId', as: 'linkedTickets' });
Ticket.belongsToMany(Asset, { through: AssetTicket, foreignKey: 'ticketId', otherKey: 'assetId', as: 'linkedAssets' });

Asset.hasMany(AssetActivity, { foreignKey: 'assetId', as: 'activity', onDelete: 'CASCADE' });
AssetActivity.belongsTo(Asset, { foreignKey: 'assetId', as: 'asset' });
AssetActivity.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Per-category custom fields (mirrors CustomField/TicketFieldValue for tickets)
AssetCategory.hasMany(AssetCategoryField, { foreignKey: 'categoryId', as: 'fields', onDelete: 'CASCADE' });
AssetCategoryField.belongsTo(AssetCategory, { foreignKey: 'categoryId', as: 'category' });
Asset.hasMany(AssetFieldValue, { foreignKey: 'assetId', as: 'fieldValues', onDelete: 'CASCADE' });
AssetFieldValue.belongsTo(Asset, { foreignKey: 'assetId', as: 'asset' });
AssetFieldValue.belongsTo(AssetCategoryField, { foreignKey: 'fieldId', as: 'field' });
AssetCategoryField.hasMany(AssetFieldValue, { foreignKey: 'fieldId', as: 'values', onDelete: 'CASCADE' });

// Checkout / check-in history
Asset.hasMany(AssetCheckout, { foreignKey: 'assetId', as: 'checkouts', onDelete: 'CASCADE' });
AssetCheckout.belongsTo(Asset, { foreignKey: 'assetId', as: 'asset' });
AssetCheckout.belongsTo(Contact, { foreignKey: 'contactId', as: 'contact' });
AssetCheckout.belongsTo(User, { foreignKey: 'checkedOutBy', as: 'checkedOutByUser' });
AssetCheckout.belongsTo(User, { foreignKey: 'checkedInBy', as: 'checkedInByUser' });
AssetCheckout.belongsTo(AssetAttachment, { foreignKey: 'formAttachmentId', as: 'formAttachment', constraints: false });
AssetCheckout.belongsTo(AssetAttachment, { foreignKey: 'signedAttachmentId', as: 'signedAttachment', constraints: false });

// Attachments (separate model per parent type, same convention as ProjectFile)
Asset.hasMany(AssetAttachment, { foreignKey: 'assetId', as: 'attachments', onDelete: 'CASCADE' });
AssetAttachment.belongsTo(Asset, { foreignKey: 'assetId', as: 'asset' });
AssetAttachment.belongsTo(User, { foreignKey: 'uploadedById', as: 'uploadedBy' });

// Licenses & Contracts (sub-sections of Assets)
Department.hasMany(License, { foreignKey: 'departmentId', as: 'licenses' });
License.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
License.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });

License.hasMany(LicenseAsset, { foreignKey: 'licenseId', as: 'licenseAssets', onDelete: 'CASCADE' });
LicenseAsset.belongsTo(License, { foreignKey: 'licenseId', as: 'license' });
LicenseAsset.belongsTo(Asset, { foreignKey: 'assetId', as: 'asset' });
LicenseAsset.belongsTo(User, { foreignKey: 'assignedBy', as: 'assignedByUser' });
Asset.hasMany(LicenseAsset, { foreignKey: 'assetId', as: 'licenseAssets', onDelete: 'CASCADE' });
License.belongsToMany(Asset, { through: LicenseAsset, foreignKey: 'licenseId', otherKey: 'assetId', as: 'linkedAssets' });
Asset.belongsToMany(License, { through: LicenseAsset, foreignKey: 'assetId', otherKey: 'licenseId', as: 'licenses' });

License.hasMany(LicenseContact, { foreignKey: 'licenseId', as: 'licenseContacts', onDelete: 'CASCADE' });
LicenseContact.belongsTo(License, { foreignKey: 'licenseId', as: 'license' });
LicenseContact.belongsTo(Contact, { foreignKey: 'contactId', as: 'contact' });
LicenseContact.belongsTo(User, { foreignKey: 'assignedBy', as: 'assignedByUser' });

License.hasMany(LicenseAttachment, { foreignKey: 'licenseId', as: 'attachments', onDelete: 'CASCADE' });
LicenseAttachment.belongsTo(License, { foreignKey: 'licenseId', as: 'license' });
LicenseAttachment.belongsTo(User, { foreignKey: 'uploadedById', as: 'uploadedBy' });

License.hasMany(LicenseActivity, { foreignKey: 'licenseId', as: 'activity', onDelete: 'CASCADE' });
LicenseActivity.belongsTo(License, { foreignKey: 'licenseId', as: 'license' });
LicenseActivity.belongsTo(User, { foreignKey: 'userId', as: 'user' });

License.hasMany(LicenseTicket, { foreignKey: 'licenseId', as: 'licenseTickets', onDelete: 'CASCADE' });
LicenseTicket.belongsTo(License, { foreignKey: 'licenseId', as: 'license' });
LicenseTicket.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });

Department.hasMany(Contract, { foreignKey: 'departmentId', as: 'contracts' });
Contract.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
Contract.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });

Contract.hasMany(ContractAsset, { foreignKey: 'contractId', as: 'contractAssets', onDelete: 'CASCADE' });
ContractAsset.belongsTo(Contract, { foreignKey: 'contractId', as: 'contract' });
ContractAsset.belongsTo(Asset, { foreignKey: 'assetId', as: 'asset' });
ContractAsset.belongsTo(User, { foreignKey: 'linkedBy', as: 'linkedByUser' });
Asset.hasMany(ContractAsset, { foreignKey: 'assetId', as: 'contractAssets', onDelete: 'CASCADE' });
Contract.belongsToMany(Asset, { through: ContractAsset, foreignKey: 'contractId', otherKey: 'assetId', as: 'linkedAssets' });
Asset.belongsToMany(Contract, { through: ContractAsset, foreignKey: 'assetId', otherKey: 'contractId', as: 'contracts' });

Contract.hasMany(ContractAttachment, { foreignKey: 'contractId', as: 'attachments', onDelete: 'CASCADE' });
ContractAttachment.belongsTo(Contract, { foreignKey: 'contractId', as: 'contract' });
ContractAttachment.belongsTo(User, { foreignKey: 'uploadedById', as: 'uploadedBy' });

Contract.hasMany(ContractActivity, { foreignKey: 'contractId', as: 'activity', onDelete: 'CASCADE' });
ContractActivity.belongsTo(Contract, { foreignKey: 'contractId', as: 'contract' });
ContractActivity.belongsTo(User, { foreignKey: 'userId', as: 'user' });

Contract.hasMany(ContractTicket, { foreignKey: 'contractId', as: 'contractTickets', onDelete: 'CASCADE' });
ContractTicket.belongsTo(Contract, { foreignKey: 'contractId', as: 'contract' });
ContractTicket.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });

// Knowledge Base
KbCategory.hasMany(KbArticle, { foreignKey: 'categoryId', as: 'articles' });
KbArticle.belongsTo(KbCategory, { foreignKey: 'categoryId', as: 'category' });
KbArticle.belongsTo(User, { foreignKey: 'authorId', as: 'author' });
KbArticle.belongsTo(User, { foreignKey: 'updatedById', as: 'editor' });
KbArticle.hasMany(KbAttachment, { foreignKey: 'articleId', as: 'attachments', onDelete: 'CASCADE' });
KbAttachment.belongsTo(KbArticle, { foreignKey: 'articleId', as: 'article' });
KbAttachment.belongsTo(User, { foreignKey: 'uploadedById', as: 'uploadedBy' });

// System settings
SystemSettings.belongsTo(User, { foreignKey: 'updatedById', as: 'updatedBy' });

// Custom fields (Layouts & Fields)
CustomField.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
CustomField.hasMany(TicketFieldValue, { foreignKey: 'fieldId', as: 'values', onDelete: 'CASCADE' });
TicketFieldValue.belongsTo(CustomField, { foreignKey: 'fieldId', as: 'field' });
Ticket.hasMany(TicketFieldValue, { foreignKey: 'ticketId', as: 'fieldValues', onDelete: 'CASCADE' });
TicketFieldValue.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });

// Active timer (one per user)
User.hasOne(ActiveTimer, { foreignKey: 'userId', as: 'activeTimer', onDelete: 'CASCADE' });
ActiveTimer.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Ticket activity (per-ticket timeline)
Ticket.hasMany(TicketActivity, { foreignKey: 'ticketId', as: 'activity', onDelete: 'CASCADE' });
TicketActivity.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
TicketActivity.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Notifications
User.hasMany(Notification, { foreignKey: 'userId', as: 'notifications', onDelete: 'CASCADE' });
Notification.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Ticket.hasMany(Notification, { foreignKey: 'ticketId', as: 'notifications', onDelete: 'CASCADE' });
Notification.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });

// Saved ticket filters
User.hasMany(SavedFilter, { foreignKey: 'userId', as: 'savedFilters', onDelete: 'CASCADE' });
SavedFilter.belongsTo(User, { foreignKey: 'userId', as: 'user' });
User.hasMany(SavedReportView, { foreignKey: 'userId', as: 'savedReportViews', onDelete: 'CASCADE' });
SavedReportView.belongsTo(User, { foreignKey: 'userId', as: 'user' });
User.hasMany(SavedCustomReport, { foreignKey: 'userId', as: 'savedCustomReports', onDelete: 'CASCADE' });
SavedCustomReport.belongsTo(User, { foreignKey: 'userId', as: 'user' });
User.hasOne(DashboardLayout, { foreignKey: 'userId', as: 'dashboardLayout', onDelete: 'CASCADE' });
DashboardLayout.belongsTo(User, { foreignKey: 'userId', as: 'user' });
User.hasMany(UserPreference, { foreignKey: 'userId', as: 'preferences', onDelete: 'CASCADE' });
UserPreference.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Company.hasMany(AgentNotice, { foreignKey: 'companyId', as: 'agentNotices', onDelete: 'CASCADE' });
AgentNotice.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
AgentNotice.belongsTo(User, { foreignKey: 'createdBy', as: 'author' });

User.hasMany(UserCalendarIntegration, { foreignKey: 'userId', as: 'calendarIntegrations', onDelete: 'CASCADE' });
UserCalendarIntegration.belongsTo(User, { foreignKey: 'userId', as: 'user' });
UserCalendarIntegration.hasMany(CalendarEventCache, { foreignKey: 'integrationId', as: 'cachedEvents', onDelete: 'CASCADE' });
CalendarEventCache.belongsTo(UserCalendarIntegration, { foreignKey: 'integrationId', as: 'integration' });

// Ticket watchers
Ticket.hasMany(TicketWatcher, { foreignKey: 'ticketId', as: 'watchers', onDelete: 'CASCADE' });
TicketWatcher.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
TicketWatcher.belongsTo(User, { foreignKey: 'userId', as: 'user' });
User.hasMany(TicketWatcher, { foreignKey: 'userId', as: 'watching', onDelete: 'CASCADE' });

// Roles & permissions
Department.hasMany(Role, { foreignKey: 'departmentId', as: 'roles' });
Role.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });

// Department's default role for newly added users.
Department.belongsTo(Role, { foreignKey: 'defaultRoleId', as: 'defaultRole' });

Role.belongsToMany(Permission, { through: RolePermission, foreignKey: 'roleId', otherKey: 'permissionId', as: 'permissions' });
Permission.belongsToMany(Role, { through: RolePermission, foreignKey: 'permissionId', otherKey: 'roleId', as: 'roles' });
Role.hasMany(RolePermission, { foreignKey: 'roleId', as: 'rolePermissions', onDelete: 'CASCADE' });
RolePermission.belongsTo(Role, { foreignKey: 'roleId', as: 'role' });
RolePermission.belongsTo(Permission, { foreignKey: 'permissionId', as: 'permission' });

User.belongsToMany(Role, { through: UserRole, foreignKey: 'userId', otherKey: 'roleId', as: 'roles' });
Role.belongsToMany(User, { through: UserRole, foreignKey: 'roleId', otherKey: 'userId', as: 'users' });
User.hasMany(UserRole, { foreignKey: 'userId', as: 'userRoles', onDelete: 'CASCADE' });
UserRole.belongsTo(User, { foreignKey: 'userId', as: 'user' });
UserRole.belongsTo(Role, { foreignKey: 'roleId', as: 'role' });
UserRole.belongsTo(User, { foreignKey: 'assignedBy', as: 'assignedByUser' });
UserRole.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });

User.belongsTo(Role, { foreignKey: 'roleId', as: 'primaryRole' });

User.hasMany(UserPermissionOverride, { foreignKey: 'userId', as: 'permissionOverrides', onDelete: 'CASCADE' });
UserPermissionOverride.belongsTo(User, { foreignKey: 'userId', as: 'user' });
UserPermissionOverride.belongsTo(User, { foreignKey: 'grantedBy', as: 'grantedByUser' });

// System audit log (permission-change trail)
SystemAuditLog.belongsTo(User, { foreignKey: 'actorUserId', as: 'actor' });
SystemAuditLog.belongsTo(User, { foreignKey: 'targetUserId', as: 'target' });

// Assignment rules

// Inbound email processing log
EmailProcessingLog.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });

// Per-department project-ID sequence
Department.hasOne(ProjectIdSequence, { foreignKey: 'departmentId', as: 'projectIdSequence' });
ProjectIdSequence.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });

// Single sign-on
SsoProvider.hasMany(SsoIdentity, { foreignKey: 'providerId', as: 'identities', onDelete: 'CASCADE' });
SsoIdentity.belongsTo(SsoProvider, { foreignKey: 'providerId', as: 'provider' });
SsoIdentity.belongsTo(User, { foreignKey: 'userId', as: 'user' });
User.hasMany(SsoIdentity, { foreignKey: 'userId', as: 'ssoIdentities' });

SsoProvider.hasMany(SsoGroupMapping, { foreignKey: 'providerId', as: 'groupMappings', onDelete: 'CASCADE' });
SsoGroupMapping.belongsTo(SsoProvider, { foreignKey: 'providerId', as: 'provider' });
SsoGroupMapping.belongsTo(Role, { foreignKey: 'roleId', as: 'role' });

SsoProvider.belongsTo(Role, { foreignKey: 'defaultRoleId', as: 'defaultRole' });
SsoAuthRequest.belongsTo(SsoProvider, { foreignKey: 'providerId', as: 'provider' });

// Client companies (sub-project 2)
Company.hasMany(Site, { foreignKey: 'companyId', as: 'sites' });
Site.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
Company.hasMany(CompanyDomain, { foreignKey: 'companyId', as: 'domains' });
CompanyDomain.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
Company.belongsTo(User, { foreignKey: 'accountManagerId', as: 'accountManager' });
[Department, Contact, Ticket, Project, Asset, License, Contract].forEach((M) => {
  M.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
});
Contact.belongsTo(Site, { foreignKey: 'siteId', as: 'site' });
Asset.belongsTo(Site, { foreignKey: 'siteId', as: 'site' });
[Asset, License, Contract, ProjectMaterial].forEach((M) => {
  M.belongsTo(Company, { foreignKey: 'vendorCompanyId', as: 'vendorCompany' });
});
UserCompanyAccess.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
RoleCompanyAccess.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });

// ---- Client portal (7a) ----
Contact.hasMany(PortalToken, { foreignKey: 'contactId', as: 'portalTokens', onDelete: 'CASCADE' });
PortalToken.belongsTo(Contact, { foreignKey: 'contactId', as: 'contact' });
Contact.hasMany(CompanyPortalAdmin, { foreignKey: 'contactId', as: 'companyAdminOf', onDelete: 'CASCADE' });
CompanyPortalAdmin.belongsTo(Contact, { foreignKey: 'contactId', as: 'contact' });
CompanyPortalAdmin.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
Contact.hasMany(DepartmentPortalAdmin, { foreignKey: 'contactId', as: 'departmentAdminOf', onDelete: 'CASCADE' });
DepartmentPortalAdmin.belongsTo(Contact, { foreignKey: 'contactId', as: 'contact' });
DepartmentPortalAdmin.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
TicketWatcher.belongsTo(Contact, { foreignKey: 'contactId', as: 'contact' });
Contact.hasMany(TicketWatcher, { foreignKey: 'contactId', as: 'watching', onDelete: 'CASCADE' });
Comment.belongsTo(Contact, { foreignKey: 'authorContactId', as: 'authorContact' });
Attachment.belongsTo(Contact, { foreignKey: 'uploadedByContactId', as: 'uploadedByContact' });
Ticket.belongsTo(Contact, { foreignKey: 'portalCreatedByContactId', as: 'portalCreatedBy' });
KbArticle.hasMany(KbArticleAudience, { foreignKey: 'articleId', as: 'audiences', onDelete: 'CASCADE' });
KbArticleAudience.belongsTo(KbArticle, { foreignKey: 'articleId', as: 'article' });
KbArticleAudience.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
KbArticleAudience.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
// Microsoft 365 (7b): department names to create or map, per company.
Company.hasMany(DetectedDepartment, { foreignKey: 'companyId', as: 'detectedDepartments', onDelete: 'CASCADE' });
DetectedDepartment.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
DetectedDepartment.belongsTo(Department, { foreignKey: 'mappedDepartmentId', as: 'mappedDepartment' });
// The PRISM agent (8a): enrollment keys and devices per company; an
// agent-managed Asset has one Device and its installed software.
Company.hasMany(AgentEnrollmentKey, { foreignKey: 'companyId', as: 'agentKeys', onDelete: 'CASCADE' });
AgentEnrollmentKey.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
AgentEnrollmentKey.belongsTo(User, { foreignKey: 'createdById', as: 'createdBy' });
Company.hasMany(Device, { foreignKey: 'companyId', as: 'devices', onDelete: 'CASCADE' });
Device.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
Asset.hasOne(Device, { foreignKey: 'assetId', as: 'device', onDelete: 'CASCADE' });
Device.belongsTo(Asset, { foreignKey: 'assetId', as: 'asset' });
Device.belongsTo(AgentEnrollmentKey, { foreignKey: 'enrollmentKeyId', as: 'enrollmentKey' });
Asset.hasMany(AssetSoftware, { foreignKey: 'assetId', as: 'software', onDelete: 'CASCADE' });
AssetSoftware.belongsTo(Asset, { foreignKey: 'assetId', as: 'asset' });
Company.hasMany(CompanyCatalogItem, { foreignKey: 'companyId', as: 'catalogItems' });
CompanyCatalogItem.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
Ticket.belongsTo(CompanyCatalogItem, { foreignKey: 'catalogItemId', as: 'catalogItem' });
LedgerEntry.hasMany(LedgerLine, { foreignKey: 'entryId', as: 'lines' });
LedgerLine.belongsTo(LedgerEntry, { foreignKey: 'entryId', as: 'entry' });
LedgerLine.belongsTo(LedgerAccount, { foreignKey: 'accountId', as: 'account' });
CompanyBilling.belongsTo(TaxRate, { foreignKey: 'taxRateId', as: 'taxRate' });
CatalogProduct.belongsTo(TaxCategory, { foreignKey: 'taxCategoryId', as: 'taxCategory' });
StockMovement.belongsTo(CatalogProduct, { foreignKey: 'productId', as: 'product' });
PurchaseOrder.hasMany(PurchaseOrderLine, { foreignKey: 'purchaseOrderId', as: 'lines', onDelete: 'CASCADE' });
PurchaseOrderLine.belongsTo(PurchaseOrder, { foreignKey: 'purchaseOrderId', as: 'purchaseOrder' });
PurchaseOrderLine.belongsTo(CatalogProduct, { foreignKey: 'catalogProductId', as: 'product' });
PurchaseOrder.belongsTo(Company, { foreignKey: 'vendorCompanyId', as: 'vendor' });
Expense.belongsTo(Company, { foreignKey: 'vendorCompanyId', as: 'vendor' });
Agreement.hasMany(AgreementLine, { foreignKey: 'agreementId', as: 'lines', onDelete: 'CASCADE' });
AgreementLine.belongsTo(Agreement, { foreignKey: 'agreementId', as: 'agreement' });
Agreement.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
Invoice.hasMany(InvoiceLine, { foreignKey: 'invoiceId', as: 'lines', onDelete: 'CASCADE' });
InvoiceLine.belongsTo(Invoice, { foreignKey: 'invoiceId', as: 'invoice' });
Invoice.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
Invoice.belongsTo(Contact, { foreignKey: 'billToContactId', as: 'billTo' });
Invoice.hasMany(Invoice, { foreignKey: 'creditForInvoiceId', as: 'creditNotes' });
Invoice.hasMany(Payment, { foreignKey: 'invoiceId', as: 'payments' });
Payment.belongsTo(Invoice, { foreignKey: 'invoiceId', as: 'invoice' });
Payment.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
Payment.hasMany(Refund, { foreignKey: 'paymentId', as: 'refunds' });
Refund.belongsTo(Payment, { foreignKey: 'paymentId', as: 'payment' });
Timesheet.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Timesheet.belongsTo(User, { foreignKey: 'decidedById', as: 'decidedBy' });
Bill.hasMany(BillLine, { foreignKey: 'billId', as: 'lines', onDelete: 'CASCADE' });
BillLine.belongsTo(Bill, { foreignKey: 'billId', as: 'bill' });
Bill.belongsTo(Company, { foreignKey: 'vendorCompanyId', as: 'vendor' });
BillLine.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
BillLine.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
Device.hasMany(AgentNonce, { foreignKey: 'deviceId', as: 'nonces', onDelete: 'CASCADE' });

// Playbooks (PB): MDMs and carriers on devices; forms and their versions;
// playbooks applied to tickets, their forms (each one ticket task), secure
// values and rule suggestions.
Mdm.hasMany(Asset, { foreignKey: 'mdmId', as: 'assets' });
Asset.belongsTo(Mdm, { foreignKey: 'mdmId', as: 'mdm' });
Asset.belongsTo(Company, { foreignKey: 'carrierCompanyId', as: 'carrier' });
Form.hasMany(FormVersion, { foreignKey: 'formId', as: 'versions', onDelete: 'CASCADE' });
FormVersion.belongsTo(Form, { foreignKey: 'formId', as: 'form' });
Form.belongsTo(FormVersion, { foreignKey: 'currentVersionId', as: 'currentVersion', constraints: false });
Form.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
Playbook.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
Ticket.hasMany(TicketPlaybook, { foreignKey: 'ticketId', as: 'playbooks', onDelete: 'CASCADE' });
TicketPlaybook.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
TicketPlaybook.belongsTo(Playbook, { foreignKey: 'playbookId', as: 'playbook' });
TicketPlaybook.belongsTo(Contact, { foreignKey: 'contactId', as: 'contact' });
TicketPlaybook.belongsTo(User, { foreignKey: 'appliedBy', as: 'appliedByUser' });
TicketPlaybook.hasMany(TicketForm, { foreignKey: 'ticketPlaybookId', as: 'forms', onDelete: 'CASCADE' });
Ticket.hasMany(TicketForm, { foreignKey: 'ticketId', as: 'forms', onDelete: 'CASCADE' });
TicketForm.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });
TicketForm.belongsTo(TicketPlaybook, { foreignKey: 'ticketPlaybookId', as: 'ticketPlaybook' });
TicketForm.belongsTo(FormVersion, { foreignKey: 'formVersionId', as: 'formVersion' });
TicketForm.belongsTo(Asset, { foreignKey: 'assetId', as: 'asset' });
TicketForm.belongsTo(Contact, { foreignKey: 'contactId', as: 'contact' });
TicketForm.belongsTo(Task, { foreignKey: 'taskId', as: 'task' });
Task.hasOne(TicketForm, { foreignKey: 'taskId', as: 'ticketForm' });
TicketForm.belongsTo(User, { foreignKey: 'finishedBy', as: 'finishedByUser' });
TicketForm.hasMany(TicketFormSecret, { foreignKey: 'ticketFormId', as: 'secrets', onDelete: 'CASCADE' });
TicketFormSecret.belongsTo(TicketForm, { foreignKey: 'ticketFormId', as: 'ticketForm' });
Ticket.hasMany(TicketPlaybookSuggestion, { foreignKey: 'ticketId', as: 'playbookSuggestions', onDelete: 'CASCADE' });
TicketPlaybookSuggestion.belongsTo(Playbook, { foreignKey: 'playbookId', as: 'playbook' });
// PB2: bundles suggest themselves on tickets created in, or moved into, one
// of their categories, whatever created the ticket. Lazy require: the
// service needs this module.
Ticket.addHook('afterCreate', 'suggestBundlesByCategory', (ticket, options) => require('../services/playbooks/suggest').afterWrite(ticket, options)); // eslint-disable-line global-require
Ticket.addHook('afterUpdate', 'suggestBundlesByCategory', (ticket, options) => {
  if (!ticket.changed('categoryId')) return undefined;
  return require('../services/playbooks/suggest').afterWrite(ticket, options); // eslint-disable-line global-require
});
// Portal admin roles follow the person: a department or company change drops
// the roles that no longer match (services/portal/adminRoles). Lazy require:
// the service needs this module.
Contact.addHook('afterUpdate', 'prunePortalAdminRoles', async (contact, options) => {
  if (!contact.changed('departmentId') && !contact.changed('companyId')) return;
  // eslint-disable-next-line global-require
  await require('../services/portal/adminRoles').pruneAdminRoles(contact, { transaction: options.transaction });
});

// CS: a new company gets its own SLA, copied from the starting values, in
// the same transaction, so a company never exists without one. Lazy: the
// service needs this module.
Company.addHook('afterCreate', 'ownSla', (company, options) => require('../services/sla/companySla').ensureCompanySla(company, options && options.transaction)); // eslint-disable-line global-require
// CS: its portal switched off, or the company made inactive, ends every
// session signed in to its portal.
Company.addHook('afterUpdate', 'portalClosed', async (company) => {
  const closed = (company.changed('portalEnabled') && !company.portalEnabled) || (company.changed('status') && company.status !== 'active');
  if (closed) await require('../services/portal/sessions').destroyCompanyPortalSessions(company.id); // eslint-disable-line global-require
});
// CN: a code from its name when it has none (WC, WC2, ...), and an old code
// kept when it changes, so its old ticket and project numbers still find it.
Company.addHook('beforeCreate', 'code', async (company, options) => {
  if (company.code) { company.code = String(company.code).toUpperCase(); return; }
  const { suggestCode, uniqueCode } = require('../services/codes'); // eslint-disable-line global-require
  const rows = await Company.findAll({ attributes: ['code', 'previousCodes'], transaction: options && options.transaction });
  company.code = uniqueCode(suggestCode(company.name), rows.flatMap((r) => [r.code, ...r.previousCodes]), 6);
});
Company.addHook('beforeUpdate', 'previousCode', (company) => {
  if (!company.changed('code')) return;
  const old = company.previous('code');
  if (!old || old === company.code) return;
  company.previousCodes = [...new Set([old, ...company.previousCodes])].filter((c) => c !== company.code);
});
// CN: a new code renumbers the company's tickets (WC-T0042 → WCO-T0042).
Company.addHook('afterUpdate', 'ticketNumbers', async (company, options) => {
  if (!company.changed('code')) return;
  const old = company.previous('code');
  await require('../services/tickets/numbers').followCompanyCode(company.id, old, company.code, options && options.transaction); // eslint-disable-line global-require
  await require('../services/projects/numbers').followCompanyCode(company.id, old, company.code, options && options.transaction); // eslint-disable-line global-require
});
// CN: each project is numbered within its company (WC-HR-P0007).
Project.addHook('beforeCreate', 'number', (project, options) => require('../services/projects/numbers').beforeCreate(project, options)); // eslint-disable-line global-require
Project.addHook('beforeUpdate', 'number', (project, options) => require('../services/projects/numbers').beforeUpdate(project, options)); // eslint-disable-line global-require
// CN: each ticket is numbered within its company; a move takes the next
// number in the new one.
Ticket.addHook('beforeCreate', 'number', (ticket, options) => require('../services/tickets/numbers').beforeCreate(ticket, options)); // eslint-disable-line global-require
Ticket.addHook('beforeUpdate', 'number', (ticket, options) => require('../services/tickets/numbers').beforeUpdate(ticket, options)); // eslint-disable-line global-require
// CS: and its own portal link, from its name (acme, acme-2, ...).
Company.addHook('beforeCreate', 'portalSlug', async (company, options) => {
  if (company.portalSlug) return;
  const { uniqueSlug } = require('../services/portal/company'); // eslint-disable-line global-require
  company.portalSlug = await uniqueSlug(Company, company.name, { transaction: options && options.transaction });
});

require('./companyHooks')({
  Contact, Ticket, Department, Project, Asset, License, Contract, Site,
});

module.exports = db;
