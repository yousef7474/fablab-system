const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// Attendance taken at a FabLab form's event (admin «التحضير»): one row
// per person per event day they attended. No row = not marked present.
const FabFormCheckin = sequelize.define('FabFormCheckin', {
  checkinId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  formId: { type: DataTypes.UUID, allowNull: false },
  responseId: { type: DataTypes.UUID, allowNull: false },
  day: { type: DataTypes.DATEONLY, allowNull: false }, // YYYY-MM-DD, Riyadh
  checkedBy: { type: DataTypes.STRING(150), allowNull: true }
}, {
  tableName: 'fab_form_checkins',
  timestamps: true,
  indexes: [
    { fields: ['formId', 'day'] },
    { unique: true, fields: ['responseId', 'day'] }
  ]
});

module.exports = FabFormCheckin;
