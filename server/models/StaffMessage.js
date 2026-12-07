const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// A note the manager e-mailed to employees from «مراسلة الموظفين» — kept
// with who it went to and whether each e-mail was delivered to SendGrid.
const StaffMessage = sequelize.define('StaffMessage', {
  messageId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  subject: { type: DataTypes.STRING(200), allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: false },
  priority: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'normal' }, // normal | important | urgent
  toAll: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  // [{ employeeId, name, email, status: 'sent' | 'failed' | 'no_email', error }]
  recipients: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  sentCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  failedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  sentBy: { type: DataTypes.STRING(200), allowNull: true }
}, {
  tableName: 'staff_messages',
  timestamps: true,
  indexes: [{ fields: ['createdAt'] }]
});

module.exports = StaffMessage;
