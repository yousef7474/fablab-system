const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// «مراسلة المسؤول التنفيذي»: a note / request / alert the top manager sends
// from the shared overview page (/public/overview/<token>) to the FabLab
// manager — received in the manager page, e-mailed to the manager, and
// answered from there (the reply shows on the overview page).
const ExecutiveMessage = sequelize.define('ExecutiveMessage', {
  messageId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  kind: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'note' }, // note | request | alert
  priority: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'normal' }, // normal | important | urgent
  subject: { type: DataTypes.STRING(200), allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: false },
  senderName: { type: DataTypes.STRING(200), allowNull: true },
  senderEmail: { type: DataTypes.STRING(200), allowNull: true },
  // [{ fileId, name, mime, size }]
  files: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'new' }, // new | read | done
  readAt: { type: DataTypes.DATE, allowNull: true },
  readBy: { type: DataTypes.STRING(200), allowNull: true },
  reply: { type: DataTypes.TEXT, allowNull: true },
  repliedAt: { type: DataTypes.DATE, allowNull: true },
  repliedBy: { type: DataTypes.STRING(200), allowNull: true },
  doneAt: { type: DataTypes.DATE, allowNull: true },
  // E-mail outcomes: to the manager(s), and the reply to the sender.
  managerEmailOk: { type: DataTypes.BOOLEAN, allowNull: true },
  replyEmailOk: { type: DataTypes.BOOLEAN, allowNull: true }
}, {
  tableName: 'executive_messages',
  timestamps: true,
  indexes: [{ fields: ['createdAt'] }, { fields: ['status'] }]
});

module.exports = ExecutiveMessage;
