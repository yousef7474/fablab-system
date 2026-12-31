const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// «نموذج استلام المشروع» (PHR-####) — when a supported project is handed
// over, the beneficiary (or a delegate) signs that they received it: what
// was delivered and in what condition, the acknowledgements, and the
// signatures — on the screen (signature pad) or on the printed form, whose
// signed scan is uploaded back. One per project. Printed: page 1 is the
// personal data and the signatures, page 2 the delivered items, notes and
// photos (when there are any).
//
// A standalone form (standalone: true) has no project or product request
// behind it — a project from outside the platform: what is handed over and
// to whom is typed in the form itself (subject), and requestId is the
// form's own key (its photos and signed copy are filed under it).
const ProjectHandover = sequelize.define('ProjectHandover', {
  handoverId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  handoverNumber: { type: DataTypes.INTEGER, allowNull: false, unique: true },
  requestId: { type: DataTypes.UUID, allowNull: false, unique: true },
  employeeId: { type: DataTypes.UUID, allowNull: true },
  employeeName: { type: DataTypes.STRING(200), allowNull: true },
  // draft → signed (the manager may reopen a signed form: back to draft)
  status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'draft' },
  handoverDate: { type: DataTypes.DATEONLY, allowNull: true },
  place: { type: DataTypes.STRING(200), allowNull: true },
  // 'self' (the beneficiary) | 'delegate' (someone on their behalf)
  receiverType: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'self' },
  receiverName: { type: DataTypes.STRING(200), allowNull: true },
  receiverNationalId: { type: DataTypes.STRING(30), allowNull: true },
  receiverPhone: { type: DataTypes.STRING(30), allowNull: true },
  receiverRelation: { type: DataTypes.STRING(120), allowNull: true },
  // [{ id, name, qty, condition, notes }]
  items: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  notes: { type: DataTypes.TEXT, allowNull: true },
  // { received, tested, trained, responsibility } — ticked by the receiver
  acks: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
  // May FabLab use the project's photos in its media? (null = not asked)
  mediaConsent: { type: DataTypes.BOOLEAN, allowNull: true },
  // Photos of the handover (project follow-up files, attachedTo handover:<id>)
  photoIds: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  // Signatures drawn on the screen (PNG data URLs)
  beneficiarySignature: { type: DataTypes.TEXT, allowNull: true },
  delivererSignature: { type: DataTypes.TEXT, allowNull: true },
  // The manager's signature (after the receiver signed) — required on a
  // product's handover, optional on a supported project's.
  managerSignature: { type: DataTypes.TEXT, allowNull: true },
  managerSignedAt: { type: DataTypes.DATE, allowNull: true },
  managerSignedBy: { type: DataTypes.STRING(200), allowNull: true },
  // 'digital' (signature pad) | 'paper' (printed, signed, scan uploaded)
  signedVia: { type: DataTypes.STRING(10), allowNull: true },
  signedAt: { type: DataTypes.DATE, allowNull: true },
  signedFileId: { type: DataTypes.UUID, allowNull: true },
  history: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  seenByManagerAt: { type: DataTypes.DATE, allowNull: true },
  standalone: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  // A standalone form's subject: { title, itemType: 'project'|'product',
  // description, refNo, name, nationalId, nationality, phone, email, city, entity }
  subject: { type: DataTypes.JSON, allowNull: true }
}, { tableName: 'project_handovers', timestamps: true });

module.exports = ProjectHandover;
