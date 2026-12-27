const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// إسناد طلبات المتجر والطباعة ثلاثية الأبعاد. A beneficiary's store order or
// 3D printing request reaches the manager first; he assigns it to an
// employee (defaults: 3D printing → سعد السلمان, store → يوسف علي), who
// accepts it — or rejects it with a reason, which reaches the manager — then
// executes it and marks it done with proof of completion.
// Kept apart from the request tables so nothing of it reaches the customer.
//   status: awaiting (the employee's answer) | accepted | rejected | done
const ServiceAssignment = sequelize.define('ServiceAssignment', {
  assignmentId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  kind: { type: DataTypes.STRING(12), allowNull: false },   // print3d | store
  refId: { type: DataTypes.UUID, allowNull: false },        // Print3DRequest.requestId | StoreOrder.orderId
  employeeId: { type: DataTypes.UUID, allowNull: false },
  employeeName: { type: DataTypes.STRING(200), allowNull: true },
  assignedAt: { type: DataTypes.DATE, allowNull: true },
  assignedBy: { type: DataTypes.STRING(200), allowNull: true },
  managerNote: { type: DataTypes.TEXT, allowNull: true },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'awaiting' },
  reason: { type: DataTypes.TEXT, allowNull: true },        // why the employee rejected it
  respondedAt: { type: DataTypes.DATE, allowNull: true },
  doneAt: { type: DataTypes.DATE, allowNull: true },
  doneNote: { type: DataTypes.TEXT, allowNull: true },
  proofs: { type: DataTypes.JSON, allowNull: true },        // [{ fileId, name, mime, size }]
  // «تم التسليم»: handed over to the beneficiary, with proof (photo / receipt).
  deliveredAt: { type: DataTypes.DATE, allowNull: true },
  deliveryNote: { type: DataTypes.TEXT, allowNull: true },
  deliveryProofs: { type: DataTypes.JSON, allowNull: true }, // [{ fileId, name, mime, size }]
  seenByManagerAt: { type: DataTypes.DATE, allowNull: true }, // a rejection / completion seen
  history: { type: DataTypes.JSON, allowNull: true }        // [{ at, by, action, note }]
}, {
  tableName: 'service_assignments',
  timestamps: true,
  indexes: [{ unique: true, fields: ['kind', 'refId'] }, { fields: ['employeeId'] }, { fields: ['status'] }]
});

const ServiceAssignmentFile = sequelize.define('ServiceAssignmentFile', {
  fileId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  assignmentId: { type: DataTypes.UUID, allowNull: false },
  attached: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  name: { type: DataTypes.STRING, allowNull: false },
  mime: { type: DataTypes.STRING, allowNull: true },
  size: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  content: { type: DataTypes.BLOB, allowNull: false },
  uploadedBy: { type: DataTypes.UUID, allowNull: true }
}, {
  tableName: 'service_assignment_files',
  timestamps: true,
  indexes: [{ fields: ['assignmentId'] }]
});

module.exports = { ServiceAssignment, ServiceAssignmentFile };
