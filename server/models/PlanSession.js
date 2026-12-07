const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// The approved execution plans on the schedule. Written when the manager
// approves a plan (utils/planSchedule.js → syncPlan), replaced on every
// later approval, removed with the plan.
//   kind 'phase'   one row per phase: its date range (no time) — the year
//                  calendar, the month board and the monthly report.
//   kind 'session' a dated work session of a phase (date + from / to): it
//                  blocks bookings in the employee's section and shows on
//                  the daily schedules.
//   kind 'extra'   the time of a recorded disruption (an added assignment
//                  without its own task) — busy time like a session.
// `displacedBy` = the disruption that pushed a session aside: still shown
// (crossed out), no longer blocking.
const PlanSession = sequelize.define('PlanSession', {
  sessionId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  kind: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'session' },
  planId: { type: DataTypes.UUID, allowNull: true },
  planNumber: { type: DataTypes.INTEGER, allowNull: true },
  disruptionId: { type: DataTypes.UUID, allowNull: true },
  employeeId: { type: DataTypes.UUID, allowNull: false },
  section: { type: DataTypes.STRING(80), allowNull: true },
  targetId: { type: DataTypes.STRING(60), allowNull: true },
  phaseId: { type: DataTypes.STRING(60), allowNull: true },
  targetName: { type: DataTypes.STRING(400), allowNull: true },
  phaseTask: { type: DataTypes.STRING(600), allowNull: true },
  criterion: { type: DataTypes.TEXT, allowNull: true },
  place: { type: DataTypes.STRING(300), allowNull: true },
  date: { type: DataTypes.DATEONLY, allowNull: false },
  dateEnd: { type: DataTypes.DATEONLY, allowNull: true },
  timeFrom: { type: DataTypes.STRING(5), allowNull: true },
  timeTo: { type: DataTypes.STRING(5), allowNull: true },
  // phase rows: whether the phase has sessions of its own
  hasSessions: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  displacedBy: { type: DataTypes.UUID, allowNull: true }
}, {
  tableName: 'plan_sessions',
  timestamps: true,
  indexes: [{ fields: ['date'] }, { fields: ['employeeId', 'date'] }, { fields: ['planId'] }, { fields: ['section', 'date'] }]
});

module.exports = PlanSession;
