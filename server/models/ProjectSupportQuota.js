const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// How many project support requests a person may send in a calendar year
// (Asia/Riyadh). Without a row the allowance is one; only the manager sets
// a row (utils/projectSupportQuota.js), and it applies to that year only —
// the next year starts again at one, automatically.
const ProjectSupportQuota = sequelize.define('ProjectSupportQuota', {
  quotaId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  // The person, by national ID (digits only).
  nationalId: { type: DataTypes.STRING(20), allowNull: false },
  year: { type: DataTypes.INTEGER, allowNull: false },
  allowed: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  // For the manager's list.
  personName: { type: DataTypes.STRING(200), allowNull: true },
  phoneNumber: { type: DataTypes.STRING(30), allowNull: true },
  note: { type: DataTypes.TEXT, allowNull: true },
  setByName: { type: DataTypes.STRING(200), allowNull: true }
}, {
  tableName: 'project_support_quotas',
  timestamps: true,
  indexes: [{ unique: true, fields: ['nationalId', 'year'] }]
});

module.exports = ProjectSupportQuota;
