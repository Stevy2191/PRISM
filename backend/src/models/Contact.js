const { DataTypes, Model } = require('sequelize');

// A person a tech services who does not have a PRISM login (no auth, no
// role). Contacts are the customer/end-user side of ticketing; the future
// customer portal will use this table as its user base.
module.exports = (sequelize) => {
  class Contact extends Model {}

  Contact.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      firstName: { type: DataTypes.STRING(100), allowNull: false },
      lastName: { type: DataTypes.STRING(100), allowNull: false, defaultValue: '' },
      // Auto-generated as "firstName lastName" on create; editable afterward.
      displayName: { type: DataTypes.STRING(200), allowNull: false },
      email: {
        type: DataTypes.STRING(255),
        allowNull: true,
        unique: true,
        validate: { isEmailOrNull(value) {
          if (value && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
            throw new Error('Invalid email address');
          }
        } },
      },
      phone: { type: DataTypes.STRING(50), allowNull: true },
      // The extension for `phone`: up to 4 digits.
      phoneExt: { type: DataTypes.STRING(4), allowNull: true },
      mobile: { type: DataTypes.STRING(50), allowNull: true },
      departmentId: { type: DataTypes.INTEGER, allowNull: true },
      // The company this record belongs to (client companies, sub-project 2).
      companyId: { type: DataTypes.INTEGER, allowNull: false },
      siteId: { type: DataTypes.INTEGER, allowNull: true },
      jobTitle: { type: DataTypes.STRING(150), allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
      createdBy: { type: DataTypes.INTEGER, allowNull: true },
      // The tech who "owns" this contact.
      assignedTo: { type: DataTypes.INTEGER, allowNull: true },
      status: { type: DataTypes.ENUM('active', 'inactive'), allowNull: false, defaultValue: 'active' },
      // Set once this contact has ever been created/updated by AD sync —
      // controls whether future syncs manage it and whether it can be
      // deactivated (not deleted) when the AD account disappears/disables.
      adSynced: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      adObjectGUID: { type: DataTypes.STRING(64), allowNull: true },
      // Their Windows user name (sAMAccountName), from the directory sync.
      adUsername: { type: DataTypes.STRING(255), allowNull: true },
      adLastSynced: { type: DataTypes.DATE, allowNull: true },
      // Client portal (7a): may this contact sign in to the portal at all.
      portalAccess: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      // bcrypt hash for a password sign-in. Hidden by the default scope and
      // toJSON: read it only through Contact.scope('withPassword').
      passwordHash: { type: DataTypes.STRING(255), allowNull: true },
      // Wrong portal passwords in a row, and the lock they lead to
      // (services/loginLockout.js). Hidden like the hash.
      failedLogins: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      lockedUntil: { type: DataTypes.DATE, allowNull: true },
      portalLastSignInAt: { type: DataTypes.DATE, allowNull: true },
      // Microsoft 365 (7b): the person's Entra object id, unique within the
      // company. Set means they sign in with Microsoft, never a password.
      msObjectId: { type: DataTypes.STRING(36), allowNull: true },
      // The department name Microsoft 365 reports, before it resolves to a
      // PRISM department (see DetectedDepartment).
      msDepartmentName: { type: DataTypes.STRING(150), allowNull: true },
      // The company's "Unknown tray user" (8a): requester of tray tickets from
      // people who match no contact. No email, no portal access; inventory
      // matching skips it.
      isPlaceholder: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      // Phase 3 support tier: null = automatic (frontline license, department).
      supportTier: { type: DataTypes.ENUM('full', 'light', 'none'), allowNull: true },
      m365Frontline: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    },
    {
      sequelize,
      modelName: 'Contact',
      tableName: 'Contacts',
      timestamps: true,
      defaultScope: { attributes: { exclude: ['passwordHash', 'failedLogins', 'lockedUntil'] } },
      scopes: { withPassword: {} },
      indexes: [{ unique: true, fields: ['companyId', 'msObjectId'], name: 'contacts_company_ms_object' }],
    }
  );

  // Belt and braces for an instance loaded through the withPassword scope.
  Contact.prototype.toJSON = function toJSON() {
    const values = { ...this.get({ plain: true }) };
    delete values.passwordHash;
    delete values.failedLogins;
    delete values.lockedUntil;
    return values;
  };

  return Contact;
};
