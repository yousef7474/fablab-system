const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// «سجل العملية» of a 3D printing request / store order: every step from the
// beneficiary's submission to the delivery — the quote and its details, the
// customer's decision, each status change, payment, and every e-mail sent
// to the beneficiary. The manager reads it under each request; the employee
// writes it just by working (utils/serviceLog.js). The assignment steps
// (assigned / accepted / done / delivered) live in ServiceAssignment.history.
//   actorType: customer | employee | manager | admin | system
const ServiceEvent = sequelize.define('ServiceEvent', {
  eventId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  kind: { type: DataTypes.STRING(12), allowNull: false },   // print3d | store
  refId: { type: DataTypes.UUID, allowNull: false },
  action: { type: DataTypes.STRING(24), allowNull: false }, // submitted | quoted | quote_accepted | quote_rejected | status | paid | payment | coupon | email | note
  actorType: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'system' },
  actorName: { type: DataTypes.STRING(200), allowNull: true },
  title: { type: DataTypes.STRING(300), allowNull: false },
  note: { type: DataTypes.TEXT, allowNull: true },
  data: { type: DataTypes.JSON, allowNull: true },
  emailTo: { type: DataTypes.STRING(200), allowNull: true },
  emailSubject: { type: DataTypes.STRING(300), allowNull: true },
  emailOk: { type: DataTypes.BOOLEAN, allowNull: true }
}, {
  tableName: 'service_events',
  timestamps: true,
  updatedAt: false,
  indexes: [{ fields: ['kind', 'refId'] }, { fields: ['createdAt'] }]
});

module.exports = ServiceEvent;
