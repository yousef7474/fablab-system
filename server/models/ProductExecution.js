// تنفيذ المنتج المعتمد — the execution of an approved product request
// (طلب إنشاء منتج), one row per product. After the manager's final
// approval, the section head who wrote the request documents it step by
// step (ProjectFollowUpEntry / ProjectFollowUpFile, keyed by the product's
// requestId), records the finance requests and invoices (ProjectFinance-
// Request / ProjectInvoice), marks it done with the final photo, and hands
// it over (ProjectHandover — signed by the beneficiary, the section head
// and the manager). Same tables and screens as «دعم تنفيذ المشاريع».
const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ProductExecution = sequelize.define('ProductExecution', {
  // = ProductRequest.requestId
  requestId: { type: DataTypes.UUID, primaryKey: true },
  // The section head executing it (the request's author).
  employeeId: { type: DataTypes.UUID, allowNull: false },
  employeeName: { type: DataTypes.STRING(200), allowNull: true },
  // active → completed (done, final photo) → success (the manager accepted
  // the delivery) · completed → active (returned) · closed (stopped).
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'active' },
  // The approved plan, from the approved version: { steps:[{id,title,desc,days}],
  // startDate, endDate, durationDays, total, costs:[{id,item,qty,unitCost}] }
  plan: { type: DataTypes.JSON, allowNull: true },
  approvedVersion: { type: DataTypes.INTEGER, allowNull: true },
  startedAt: { type: DataTypes.DATE, allowNull: true },
  outcome: { type: DataTypes.TEXT, allowNull: true },
  completedAt: { type: DataTypes.DATE, allowNull: true },
  returnNote: { type: DataTypes.TEXT, allowNull: true },
  acceptedAt: { type: DataTypes.DATE, allowNull: true },
  acceptedBy: { type: DataTypes.STRING(200), allowNull: true },
  acceptNote: { type: DataTypes.TEXT, allowNull: true },
  closedNote: { type: DataTypes.TEXT, allowNull: true },
  // Who receives the product (printed on the handover form).
  benName: { type: DataTypes.STRING(200), allowNull: true },
  benNationalId: { type: DataTypes.STRING(30), allowNull: true },
  benPhone: { type: DataTypes.STRING(30), allowNull: true },
  benEmail: { type: DataTypes.STRING(200), allowNull: true },
  benEntity: { type: DataTypes.STRING(200), allowNull: true },
  benCity: { type: DataTypes.STRING(120), allowNull: true },
  // The manager opened the delivery (for the «completed» badge).
  seenByManagerAt: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'product_executions',
  timestamps: true,
  indexes: [{ fields: ['employeeId'] }, { fields: ['status'] }]
});

module.exports = ProductExecution;
