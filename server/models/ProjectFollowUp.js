const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// متابعة المشاريع المدعومة: once the manager accepts a project support
// request (ProjectSupportRequest), he assigns it to a staff member (the
// section's officer) who follows the project and documents it step by
// step. Each step is an entry (kind 'step'); the closing documentation —
// results, wins and awards — is an entry of kind 'result'. The manager
// sees every entry as it comes in, then approves the project as a success
// story (قصة نجاح) or closes it. The follow-up state lives on the request
// (follow* / success* columns); these are its entries and their files.
const ProjectFollowUpEntry = sequelize.define('ProjectFollowUpEntry', {
  entryId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  requestId: { type: DataTypes.UUID, allowNull: false },
  employeeId: { type: DataTypes.UUID, allowNull: true },
  authorName: { type: DataTypes.STRING(200), allowNull: true },
  // 'step' (a documented step) | 'result' (the outcome: wins, awards)
  kind: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'step' },
  title: { type: DataTypes.STRING(300), allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: true },
  // When the step happened (the employee may document it later).
  stepDate: { type: DataTypes.DATEONLY, allowNull: true },
  // [{ fileId, name, mime, size }]
  files: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  seenByManagerAt: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'project_followup_entries',
  timestamps: true,
  indexes: [{ fields: ['requestId', 'createdAt'] }, { fields: ['seenByManagerAt'] }]
});

// Files attached to the entries (photos, documents, award certificates).
// Uploaded first (entryId null) and attached when the entry is saved.
const ProjectFollowUpFile = sequelize.define('ProjectFollowUpFile', {
  fileId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  requestId: { type: DataTypes.UUID, allowNull: false },
  entryId: { type: DataTypes.UUID, allowNull: true },
  name: { type: DataTypes.STRING, allowNull: false },
  mime: { type: DataTypes.STRING, allowNull: true },
  size: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  content: { type: DataTypes.BLOB, allowNull: false },
  uploadedBy: { type: DataTypes.UUID, allowNull: true },
  // Attached elsewhere than an entry: 'invoice:<id>' / 'finance:<id>' (signed copy).
  attachedTo: { type: DataTypes.STRING(60), allowNull: true }
}, {
  tableName: 'project_followup_files',
  timestamps: true,
  indexes: [{ fields: ['requestId'] }, { fields: ['entryId'] }]
});

module.exports = { ProjectFollowUpEntry, ProjectFollowUpFile };
