const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// التقرير الشهري والمنجزات: one per employee and month. Built from the
// approved plan phases of the month, the disruptions and assigned tasks
// on top of it (each ticked done or not, with a note), plus extra work
// the employee adds with who assigned it and a proof file.
//   items:  { phases: { [planId:phaseId]: { done, note } },
//             disruptions: { [id]: { done, note } }, tasks: { [id]: { done, note } } }
//   extras: [{ id, title, desc, date, assignedBy, reason, files: [{ fileId, name, size, mime }] }]
const MonthlyReport = sequelize.define('MonthlyReport', {
  reportId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false },
  year: { type: DataTypes.INTEGER, allowNull: false },
  month: { type: DataTypes.INTEGER, allowNull: false },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'draft' }, // draft | submitted
  items: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
  extras: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  summary: { type: DataTypes.TEXT, allowNull: true },
  submittedAt: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'monthly_reports',
  timestamps: true,
  indexes: [{ fields: ['employeeId', 'year', 'month'], unique: true }]
});

module.exports = MonthlyReport;
