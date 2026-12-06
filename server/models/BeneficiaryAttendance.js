const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// Check-in / check-out of a beneficiary (registered user) at the unified
// attendance station. The card QR carries the user's member ID (U#00001).
// One row per user per day. The appointment found for that day is
// snapshotted (registrationId, section, time) so the board and the export
// still show it even if the registration is edited later.
const BeneficiaryAttendance = sequelize.define('BeneficiaryAttendance', {
  attendanceId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  userId: { type: DataTypes.STRING, allowNull: false },
  registrationId: { type: DataTypes.STRING, allowNull: true },   // null = no appointment that day
  section: { type: DataTypes.STRING, allowNull: true },          // Registration.fablabSection
  appointmentTime: { type: DataTypes.TIME, allowNull: true },
  appointmentDuration: { type: DataTypes.INTEGER, allowNull: true }, // minutes
  date: { type: DataTypes.DATEONLY, allowNull: false },
  checkInAt: { type: DataTypes.DATE, allowNull: false },
  checkOutAt: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'beneficiary_attendance',
  timestamps: true,
  indexes: [{ unique: true, fields: ['userId', 'date'] }, { fields: ['date'] }]
});

module.exports = BeneficiaryAttendance;
