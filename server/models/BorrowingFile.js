const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// A photo or scan on a borrowing request:
//   request  — the beneficiary's photos of the parts (on the public form)
//   handover — the parts as handed over (admin)
//   return   — the parts as returned (admin)
//   signed   — the signed borrowing form, scanned (admin)
const BorrowingFile = sequelize.define('BorrowingFile', {
  fileId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  borrowingId: { type: DataTypes.STRING, allowNull: false },
  kind: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'request' },
  name: { type: DataTypes.STRING, allowNull: false },
  mime: { type: DataTypes.STRING, allowNull: true },
  size: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  content: { type: DataTypes.BLOB, allowNull: false },
  uploadedBy: { type: DataTypes.STRING(200), allowNull: true }
}, {
  tableName: 'borrowing_files',
  timestamps: true,
  indexes: [{ fields: ['borrowingId'] }]
});

module.exports = BorrowingFile;
