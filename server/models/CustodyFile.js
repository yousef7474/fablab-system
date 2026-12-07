const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// A photo documenting a custody record: at entry / hand-over (stage
// 'entry') or at exit / return (stage 'exit'), of one item (itemKey) or of
// the whole lot (itemKey null).
const CustodyFile = sequelize.define('CustodyFile', {
  fileId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  recordId: { type: DataTypes.UUID, allowNull: false },
  stage: { type: DataTypes.STRING(8), allowNull: false, defaultValue: 'entry' },     // entry | exit
  itemKey: { type: DataTypes.STRING(40), allowNull: true },
  name: { type: DataTypes.STRING, allowNull: false },
  mime: { type: DataTypes.STRING, allowNull: true },
  size: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  content: { type: DataTypes.BLOB, allowNull: false },
  uploadedBy: { type: DataTypes.STRING(200), allowNull: true }
}, {
  tableName: 'custody_files',
  timestamps: true,
  indexes: [{ fields: ['recordId'] }]
});

module.exports = CustodyFile;
