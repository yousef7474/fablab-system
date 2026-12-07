const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// «العهد» — items that cross FabLab's door with a beneficiary, documented
// with photos and approved by the admin page or the project manager:
//   ownership 'personal' — the beneficiary's own tools / devices / parts
//     brought into FabLab (from the admin page, or declared when booking a
//     workspace); closed when they take them out.
//   ownership 'fablab' — FabLab's tools / parts handed to a beneficiary;
//     closed when they are returned.
// Status: entry_pending → active (approved) | rejected;
//         active → exit_pending → closed (approved) | active (exit rejected).
const CustodyRecord = sequelize.define('CustodyRecord', {
  recordId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  recordNumber: { type: DataTypes.STRING(20), allowNull: false, unique: true },     // CU-0001
  ownership: { type: DataTypes.STRING(10), allowNull: false },                       // personal | fablab
  source: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'admin' },   // admin | pm | workspace
  status: { type: DataTypes.STRING(14), allowNull: false, defaultValue: 'entry_pending' },
  // Registered beneficiary (users.userId) when linked; the details below
  // are always kept on the record so it stays whole on its own.
  userId: { type: DataTypes.STRING, allowNull: true },
  beneficiaryName: { type: DataTypes.STRING(200), allowNull: false },
  // { name, nationalId, phone, email, nationality, sex, type, organization, job }
  beneficiary: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
  workspaceRequestId: { type: DataTypes.UUID, allowNull: true },
  workspaceNumber: { type: DataTypes.STRING(20), allowNull: true },
  purpose: { type: DataTypes.TEXT, allowNull: true },
  location: { type: DataTypes.STRING(200), allowNull: true },                        // where it is kept / used
  // [{ key, name, category, quantity, brand, serial, condition, notes,
  //    exitCondition, exitNotes }]
  items: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  entryDate: { type: DataTypes.DATEONLY, allowNull: false },
  expectedExitDate: { type: DataTypes.DATEONLY, allowNull: true },
  entryNote: { type: DataTypes.TEXT, allowNull: true },
  exitDate: { type: DataTypes.DATEONLY, allowNull: true },
  exitNote: { type: DataTypes.TEXT, allowNull: true },
  exitRecipient: { type: DataTypes.STRING(200), allowNull: true },                   // who took / returned it
  createdByName: { type: DataTypes.STRING(200), allowNull: true },
  entryDecidedBy: { type: DataTypes.STRING(200), allowNull: true },
  entryDecidedAt: { type: DataTypes.DATE, allowNull: true },
  exitDecidedBy: { type: DataTypes.STRING(200), allowNull: true },
  exitDecidedAt: { type: DataTypes.DATE, allowNull: true },
  // [{ type, at, by, role, note }] — created | edited | entry_approved |
  // entry_rejected | resubmitted | exit_requested | exit_approved |
  // exit_rejected
  events: { type: DataTypes.JSON, allowNull: false, defaultValue: [] }
}, {
  tableName: 'custody_records',
  timestamps: true,
  paranoid: true,
  indexes: [{ fields: ['status'] }, { fields: ['ownership'] }, { fields: ['userId'] }, { fields: ['workspaceRequestId'] }]
});

module.exports = CustodyRecord;
