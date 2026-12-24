const { DataTypes, Model } = require('sequelize');

module.exports = (sequelize) => {
  class User extends Model {
    // Never expose the password hash or the lockout state in API responses.
    toJSON() {
      const values = { ...this.get() };
      delete values.passwordHash;
      delete values.failedLogins;
      delete values.lockedUntil;
      return values;
    }
  }

  User.init(
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      username: {
        type: DataTypes.STRING(255),
        allowNull: false,
        unique: true,
      },
      displayName: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      // firstName/lastName are optional and, when both set, are what
      // displayName is kept in sync with (see usersController's
      // computeDisplayName) — displayName itself remains the column every
      // existing read call site already uses, so this is a write-time-only
      // concern rather than something read paths need to re-resolve.
      firstName: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      lastName: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      phone: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      // The extension for `phone`: up to 4 digits.
      phoneExt: {
        type: DataTypes.STRING(4),
        allowNull: true,
      },
      jobTitle: {
        type: DataTypes.STRING(150),
        allowNull: true,
      },
      // Contractor tracking — hourlyRate is only meaningful when
      // userType='contractor'; internal staff never accrue laborCost on
      // time entries (see utils/laborCost.js). Admin-only to edit.
      userType: {
        type: DataTypes.ENUM('internal', 'contractor'),
        allowNull: false,
        defaultValue: 'internal',
      },
      hourlyRate: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: true,
      },
      email: {
        type: DataTypes.STRING(255),
        allowNull: true,
        validate: { isEmailOrNull(value) {
          if (value && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
            throw new Error('Invalid email address');
          }
        } },
      },
      // The "requester" tier was retired in favor of the Contacts module —
      // PRISM users are always staff now.
      role: {
        type: DataTypes.ENUM('admin', 'technician'),
        allowNull: false,
        defaultValue: 'technician',
      },
      // false = only the companies in UserCompanyAccess / RoleCompanyAccess.
      allCompanies: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      departmentId: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      // False for deactivated accounts (e.g. legacy requester-role users
      // migrated to Contacts) — kept for history, blocked from logging in.
      isActive: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      // Primary role under the granular permissions system (see Role/
      // permissionService). Additive to the `role` enum above — a user may
      // also hold further roles via UserRoles.
      roleId: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      // Local-account fields. AD/LDAP users have isLocalAccount=false and a null
      // passwordHash; they authenticate against the directory instead.
      passwordHash: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
      isLocalAccount: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      // Exempt from "SSO only" enforcement, so a misconfigured identity
      // provider cannot lock an organisation out of its own helpdesk. Only
      // meaningful on local accounts — a directory or SSO account depends on
      // the very infrastructure it would need to bypass.
      isBreakGlass: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      // Ownership (user decision 2026-10-11) is a mark on a System
      // Administrator's account, not a role: 'owner' (exactly one, a local
      // account) or 'secondary' (set by the owner). Both have the owner
      // powers; only the owner marks owners and hands ownership on.
      ownerLevel: {
        type: DataTypes.STRING(16),
        allowNull: true,
        defaultValue: null,
        validate: { isIn: [['owner', 'secondary']] },
      },
      mustChangePassword: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      // Wrong passwords in a row, and the lock they lead to (services/loginLockout).
      failedLogins: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      lockedUntil: { type: DataTypes.DATE, allowNull: true },
      lastLogin: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      // Minutes of work per ISO weekday ({"1":480,...,"7":0}); null = the
      // system default (workload.defaultWorkHours).
      workHours: { type: DataTypes.JSON, allowNull: true },
      // Manual: tech controls start/stop. Automatic: timer starts when a
      // ticket is opened and stops (prompting to log, per the two prefs
      // below) when the tech navigates away or closes the tab.
      timerMode: {
        type: DataTypes.ENUM('manual', 'automatic'),
        allowNull: false,
        defaultValue: 'manual',
      },
      // Seconds. Below this the timer asks before logging; closing the tab drops the time.
      timerMinThreshold: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      // When true, always show the log-time modal before saving; when false,
      // automatic mode saves silently (still subject to timerMinThreshold).
      timerPromptBeforeLog: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      // Reminders for timers left running (user decision 2026-10-12): the
      // first after this many minutes of running (0 = off), then every
      // timerReminderRepeatMinutes.
      timerReminderMinutes: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 120,
      },
      timerReminderRepeatMinutes: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 60,
      },
      // Sanitized HTML, added to replies emailed to contacts.
      emailSignature: { type: DataTypes.TEXT, allowNull: true },
      // { [notification type]: bool } — email on/off per event; a missing
      // key (or null) follows the admin default notifications.emailDefaults.
      notificationEmailPrefs: { type: DataTypes.JSON, allowNull: true },
    },
    {
      sequelize,
      modelName: 'User',
      tableName: 'Users',
      timestamps: true,
    }
  );

  return User;
};
