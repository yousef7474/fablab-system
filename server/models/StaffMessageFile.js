const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// A file attached to a «مراسلة الموظفين» note. Uploaded while the manager
// writes (messageId null = draft), tied to the message when it is sent.
// `token` makes the download link in the e-mail work without a login.
const StaffMessageFile = sequelize.define('StaffMessageFile', {
  fileId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  messageId: { type: DataTypes.UUID, allowNull: true },
  uploadedBy: { type: DataTypes.UUID, allowNull: true },
  name: { type: DataTypes.STRING(255), allowNull: false },
  mime: { type: DataTypes.STRING(150), allowNull: true },
  size: { type: DataTypes.INTEGER, allowNull: false },
  content: { type: DataTypes.BLOB('long'), allowNull: false },
  token: { type: DataTypes.STRING(64), allowNull: false, unique: true }
}, {
  tableName: 'staff_message_files',
  timestamps: true,
  indexes: [{ fields: ['messageId'] }]
});

module.exports = StaffMessageFile;
