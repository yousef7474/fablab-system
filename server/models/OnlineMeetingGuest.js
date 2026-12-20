const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// A beneficiary invited to an online meeting: their personal link
// (/meet/:token), what was sent to them and when (email / WhatsApp,
// invitation / rating request), whether they opened the page and joined,
// and their rating of the host (1–5) with a comment.
const OnlineMeetingGuest = sequelize.define('OnlineMeetingGuest', {
  guestId: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  meetingId: {
    type: DataTypes.UUID,
    allowNull: false
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false
  },
  email: {
    type: DataTypes.STRING,
    allowNull: true
  },
  phone: {
    type: DataTypes.STRING(40),
    allowNull: true
  },
  token: {
    type: DataTypes.STRING(48),
    allowNull: false,
    unique: true
  },
  // manual | registration | form
  source: {
    type: DataTypes.STRING(16),
    allowNull: false,
    defaultValue: 'manual'
  },
  sourceId: {
    type: DataTypes.STRING,
    allowNull: true
  },
  inviteEmailAt: { type: DataTypes.DATE, allowNull: true },
  inviteWaAt: { type: DataTypes.DATE, allowNull: true },
  rateEmailAt: { type: DataTypes.DATE, allowNull: true },
  rateWaAt: { type: DataTypes.DATE, allowNull: true },
  openedAt: { type: DataTypes.DATE, allowNull: true },
  joinedAt: { type: DataTypes.DATE, allowNull: true },
  joinCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  rating: {
    type: DataTypes.INTEGER,
    allowNull: true,
    validate: { min: 1, max: 5 }
  },
  comment: { type: DataTypes.TEXT, allowNull: true },
  ratedAt: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'online_meeting_guests',
  timestamps: true,
  indexes: [{ fields: ['meetingId'] }]
});

module.exports = OnlineMeetingGuest;
