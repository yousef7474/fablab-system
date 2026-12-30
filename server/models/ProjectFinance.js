const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// المالية في تنفيذ المشاريع المدعومة (ProjectSupportRequest + follow-up):
//
// ProjectFinanceRequest — «نموذج طلب مالي» (PFR-####): what the project
//   needs to buy (electronic parts, filament, external materials, tools,
//   services…) with quantities and prices. The officer sends it to the
//   manager, who approves it (prints / signs it), returns it for changes or
//   rejects it; the parts are ordered only after approval.
// ProjectInvoice — «الفواتير»: every invoice paid for the project, with its
//   file (photo / PDF), linked to the approved request it was spent from.
// Together with the plan and the documented steps they make the project's
// full file: duration, planned / approved / actual cost, invoices, photos.
const ProjectFinanceRequest = sequelize.define('ProjectFinanceRequest', {
  financeId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  financeNumber: { type: DataTypes.INTEGER, allowNull: false, unique: true },
  requestId: { type: DataTypes.UUID, allowNull: false },          // the project (ProjectSupportRequest)
  employeeId: { type: DataTypes.UUID, allowNull: true },
  employeeName: { type: DataTypes.STRING(200), allowNull: true },
  title: { type: DataTypes.STRING(300), allowNull: true },
  // [{ id, category, name, spec, qty, unit, unitPrice, supplier, link }]
  items: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  purpose: { type: DataTypes.TEXT, allowNull: true },              // why the project needs it
  neededBy: { type: DataTypes.DATEONLY, allowNull: true },
  purchaseMethod: { type: DataTypes.STRING(30), allowNull: true }, // direct | online | supplier | petty_cash | other
  vatMode: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'included' }, // included | excluded | none
  subtotal: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
  vat: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
  total: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
  // draft → submitted → approved | returned (→ submitted again) | rejected
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'draft' },
  submittedAt: { type: DataTypes.DATE, allowNull: true },
  decidedAt: { type: DataTypes.DATE, allowNull: true },
  decidedBy: { type: DataTypes.STRING(200), allowNull: true },
  decisionNote: { type: DataTypes.TEXT, allowNull: true },
  // The copy the manager signed (scan / photo) — a ProjectFollowUpFile.
  signedFileId: { type: DataTypes.UUID, allowNull: true },
  signedAt: { type: DataTypes.DATE, allowNull: true },
  // The officer ordered the parts (after approval).
  orderedAt: { type: DataTypes.DATE, allowNull: true },
  // [{ at, by, action, note }]
  history: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  seenByManagerAt: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'project_finance_requests',
  timestamps: true,
  indexes: [{ fields: ['requestId'] }, { fields: ['status'] }]
});

const ProjectInvoice = sequelize.define('ProjectInvoice', {
  invoiceId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  requestId: { type: DataTypes.UUID, allowNull: false },
  financeId: { type: DataTypes.UUID, allowNull: true },            // the approved request it was spent from
  employeeId: { type: DataTypes.UUID, allowNull: true },
  employeeName: { type: DataTypes.STRING(200), allowNull: true },
  vendor: { type: DataTypes.STRING(200), allowNull: false },
  invoiceNumber: { type: DataTypes.STRING(100), allowNull: true },
  invoiceDate: { type: DataTypes.DATEONLY, allowNull: false },
  category: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'other' },
  amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },    // the total paid (with VAT)
  vatAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
  description: { type: DataTypes.TEXT, allowNull: true },
  vendorTaxNumber: { type: DataTypes.STRING(20), allowNull: true },  // الرقم الضريبي للمورد
  // [{ name, qty, unitPrice, total }] — the lines read from the invoice (utils/invoiceReader.js).
  items: { type: DataTypes.JSON, allowNull: true },
  // When the fields were read automatically: { model, fileId, fields, edited,
  // warnings, confirmedBy, confirmedAt } — the officer confirmed each field.
  aiExtract: { type: DataTypes.JSON, allowNull: true },
  // [{ fileId, name, mime, size }] — the invoice itself (required) + any receipt.
  files: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  seenByManagerAt: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'project_invoices',
  timestamps: true,
  indexes: [{ fields: ['requestId'] }, { fields: ['financeId'] }]
});

module.exports = { ProjectFinanceRequest, ProjectInvoice };
