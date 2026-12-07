const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// Feed shown in «الإشعارات» of the manager dashboard (audience 'manager',
// shared by every manager login) and of the project manager's board
// (audience 'pm', whoever is the PM). Written by utils/taskFlow.js.
const Notification = sequelize.define('Notification', {
  notificationId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  audience: { type: DataTypes.STRING(16), allowNull: false },
  // task_self | task_assigned | task_accepted | task_rejected | task_status
  // | task_day | task_overdue
  type: { type: DataTypes.STRING(32), allowNull: false },
  title: { type: DataTypes.STRING(300), allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: true },
  taskId: { type: DataTypes.UUID, allowNull: true },
  employeeId: { type: DataTypes.UUID, allowNull: true }, // the employee the update is about
  actorName: { type: DataTypes.STRING(200), allowNull: true },
  tone: { type: DataTypes.STRING(16), allowNull: true }, // good | bad | warn | info
  readAt: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'notifications',
  timestamps: true,
  indexes: [{ fields: ['audience', 'createdAt'] }, { fields: ['audience', 'readAt'] }]
});

module.exports = Notification;
