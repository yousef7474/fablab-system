const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// تعثر / ترحيل: work assigned during the month that lies on top of the
// approved execution plan. The plan itself stays as approved; this record
// says what came on top (who assigned it, why, the employee's note) and
// which phases it pushed aside (postponed / stalled). Shown over the plan
// on the month board and listed in the monthly report.
const PlanDisruption = sequelize.define('PlanDisruption', {
  disruptionId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false },
  title: { type: DataTypes.STRING(300), allowNull: false },
  startDate: { type: DataTypes.DATEONLY, allowNull: false },
  endDate: { type: DataTypes.DATEONLY, allowNull: true },
  timeFrom: { type: DataTypes.STRING(5), allowNull: true },
  timeTo: { type: DataTypes.STRING(5), allowNull: true },
  // Who assigned it (a name, or the task's assigner) and why.
  assignedBy: { type: DataTypes.STRING(200), allowNull: false },
  reason: { type: DataTypes.TEXT, allowNull: false },
  // The employee's note on it.
  note: { type: DataTypes.TEXT, allowNull: false },
  // postponed (ترحيل) | stalled (تعثر) | none (no phase affected)
  effect: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'postponed' },
  postponedTo: { type: DataTypes.DATEONLY, allowNull: true },
  // [{ planId, targetId, phaseId }]
  affected: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  // When it came from the tasks system (an assigned task).
  taskId: { type: DataTypes.UUID, allowNull: true }
}, {
  tableName: 'plan_disruptions',
  timestamps: true,
  indexes: [{ fields: ['employeeId', 'startDate'] }]
});

module.exports = PlanDisruption;
