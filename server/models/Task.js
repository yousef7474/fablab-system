const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Task = sequelize.define('Task', {
  taskId: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  title: {
    type: DataTypes.STRING,
    allowNull: false
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  employeeId: {
    type: DataTypes.UUID,
    allowNull: false
  },
  createdById: {
    type: DataTypes.UUID,
    allowNull: true
  },
  createdByEmployeeId: {
    type: DataTypes.UUID,
    allowNull: true,
    comment: 'Set when employee creates task for themselves'
  },
  dueDate: {
    type: DataTypes.DATEONLY,
    allowNull: false
  },
  dueDateEnd: {
    type: DataTypes.DATEONLY,
    allowNull: true,
    comment: 'End date for multi-day assignments'
  },
  dueTime: {
    type: DataTypes.TIME,
    allowNull: true
  },
  dueTimeEnd: {
    type: DataTypes.TIME,
    allowNull: true,
    comment: 'End time for task (blocks calendar slot)'
  },
  blocksCalendar: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
    comment: 'Whether this task blocks the calendar slot for customers'
  },
  priority: {
    type: DataTypes.ENUM('low', 'medium', 'high'),
    defaultValue: 'medium'
  },
  status: {
    type: DataTypes.ENUM('pending', 'in_progress', 'completed', 'cancelled', 'uncompleted', 'pending_review', 'overdue'),
    defaultValue: 'pending'
  },
  section: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'Section can be predefined or custom'
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  // ── Assignment workflow (utils/taskFlow.js) ──
  // Co-assignees of one task share a groupId (one row per employee).
  groupId: { type: DataTypes.UUID, allowNull: true },
  // Who assigned it: admin (manager) | pm (project manager) | employee
  // (a colleague added them to their own task) | self.
  assignerType: { type: DataTypes.STRING(16), allowNull: true },
  // awaiting → the assignee has not answered yet; accepted | rejected.
  acceptance: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'accepted' },
  responseReason: { type: DataTypes.TEXT, allowNull: true },
  responseNote: { type: DataTypes.TEXT, allowNull: true },
  respondedAt: { type: DataTypes.DATE, allowNull: true },
  // false → only the assigner (manager / PM) changes the status.
  employeeCanChangeStatus: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  // On such a task the employee reports their own progress instead:
  // in_progress | pending_review | overdue | completed. «completed» waits
  // for the assigner to confirm (status → completed) or send it back.
  employeeProgress: { type: DataTypes.STRING(16), allowNull: true },
  employeeProgressAt: { type: DataTypes.DATE, allowNull: true },
  employeeProgressNote: { type: DataTypes.TEXT, allowNull: true },
  // The assigner's «لم تكتمل بعد» — why the reported completion came back.
  completionReturnNote: { type: DataTypes.TEXT, allowNull: true },
  completionReturnedAt: { type: DataTypes.DATE, allowNull: true },
  // Multi-day tasks: { 'YYYY-MM-DD': { done: true, at } } per day.
  dayChecks: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  statusNote: { type: DataTypes.TEXT, allowNull: true },
  overdueNotifiedAt: { type: DataTypes.DATE, allowNull: true },
  // A late task the employee finished, still waiting for the manager / PM
  // to confirm: when they were last reminded (once a day).
  leadRemindedAt: { type: DataTypes.DATE, allowNull: true },
  reminderSent: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
    comment: 'Whether the deadline reminder email has been sent'
  }
}, {
  tableName: 'tasks',
  timestamps: true,
  hooks: {
    beforeValidate: (task) => {
      // Convert empty strings to null
      if (task.description === '') task.description = null;
      if (task.dueTime === '') task.dueTime = null;
      if (task.section === '') task.section = null;
      if (task.notes === '') task.notes = null;
    },
    beforeSave: (task) => {
      // The assigner reopened a completion they had confirmed: the
      // employee's «مكتملة» no longer stands, so it is not offered for
      // confirmation again until they report it done.
      if (task.changed('status') && task.previous('status') === 'completed'
        && !['completed', 'cancelled', 'uncompleted'].includes(task.status) && task.employeeProgress === 'completed') {
        task.employeeProgress = 'in_progress';
        task.employeeProgressAt = new Date();
      }
    }
  }
});

module.exports = Task;
