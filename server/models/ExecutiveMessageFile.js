const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// An attachment of an «مراسلة المسؤول التنفيذي» message.
const ExecutiveMessageFile = sequelize.define('ExecutiveMessageFile', {
  fileId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  messageId: { type: DataTypes.UUID, allowNull: false },
  name: { type: DataTypes.STRING(200), allowNull: false },
  mime: { type: DataTypes.STRING(120), allowNull: false, defaultValue: 'application/octet-stream' },
  size: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  data: { type: DataTypes.BLOB('long'), allowNull: false }
}, {
  tableName: 'executive_message_files',
  timestamps: true,
  updatedAt: false,
  indexes: [{ fields: ['messageId'] }]
});

module.exports = ExecutiveMessageFile;
