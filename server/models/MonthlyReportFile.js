const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// A proof file attached to a monthly report (an extra achievement or a
// plan item). Stored in the database like the plan files.
const MonthlyReportFile = sequelize.define('MonthlyReportFile', {
  fileId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  reportId: { type: DataTypes.UUID, allowNull: false },
  name: { type: DataTypes.STRING, allowNull: false },
  mime: { type: DataTypes.STRING, allowNull: true },
  size: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  content: { type: DataTypes.BLOB, allowNull: false }
}, {
  tableName: 'monthly_report_files',
  timestamps: true,
  indexes: [{ fields: ['reportId'] }]
});

module.exports = MonthlyReportFile;
