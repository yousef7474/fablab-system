const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// Online meeting (اجتماع أونلاين) on Jitsi: an employee (the engineer or
// the person in charge) — or the admin for them — schedules it; each
// beneficiary (OnlineMeetingGuest) gets a personal link by email or
// WhatsApp to a page with the time, the join button and, afterwards, a
// rating of the host. The host records the meeting with Jitsi's local
// recording and uploads it here (or links it).
const OnlineMeeting = sequelize.define('OnlineMeeting', {
  meetingId: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  meetingNumber: {
    type: DataTypes.INTEGER,
    allowNull: true,
    unique: true
  },
  title: {
    type: DataTypes.STRING,
    allowNull: false
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  // The host: المهندس أو المسؤول whom the beneficiaries rate.
  hostEmployeeId: {
    type: DataTypes.UUID,
    allowNull: true
  },
  hostName: {
    type: DataTypes.STRING,
    allowNull: false
  },
  createdByType: {
    type: DataTypes.STRING(10), // 'employee' | 'admin'
    allowNull: false,
    defaultValue: 'employee'
  },
  createdById: {
    type: DataTypes.UUID,
    allowNull: true
  },
  startsAt: {
    type: DataTypes.DATE,
    allowNull: false
  },
  durationMin: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 60
  },
  // The Jitsi room (hard to guess) — the meeting URL is <JITSI_BASE>/<room>.
  room: {
    type: DataTypes.STRING(80),
    allowNull: false,
    unique: true
  },
  // scheduled | cancelled («انتهى» comes from the time or endedAt).
  status: {
    type: DataTypes.STRING(12),
    allowNull: false,
    defaultValue: 'scheduled'
  },
  endedAt: {
    type: DataTypes.DATE,
    allowNull: true
  },
  // The recording: a file kept on disk (storage/meetings) and/or a link.
  // When the 15-minute reminder went to the guests and the host (utils/meetingReminders.js).
  reminderSentAt: { type: DataTypes.DATE, allowNull: true },
  recordingFile: { type: DataTypes.STRING, allowNull: true },
  recordingName: { type: DataTypes.STRING, allowNull: true },
  recordingMime: { type: DataTypes.STRING, allowNull: true },
  recordingSize: { type: DataTypes.BIGINT, allowNull: true },
  recordingAt: { type: DataTypes.DATE, allowNull: true },
  recordingUrl: { type: DataTypes.TEXT, allowNull: true },
  // Beneficiaries may watch / download the recording from their page.
  shareRecording: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  // Where the guests came from, e.g. { type: 'registration', id, label }.
  source: {
    type: DataTypes.JSON,
    allowNull: true
  }
}, {
  tableName: 'online_meetings',
  timestamps: true,
  indexes: [{ fields: ['hostEmployeeId'] }, { fields: ['startsAt'] }]
});

module.exports = OnlineMeeting;
