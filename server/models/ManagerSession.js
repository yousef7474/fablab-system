const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// «جلسات مع المدير» — the manager's schedule.
//
//   kind 'booking': a beneficiary books an in-person session (30 minutes,
//   30 minutes apart) from the private link. pending → the admin page
//   checks it against the manager's schedule (admin_approved, the manager
//   is told verbally) → the manager approves it finally (approved — email
//   with the details and a QR code shown at the entrance, "#" + 12 digits)
//   or rejects it; rejected / cancelled with a reason (emailed).
//   kind 'busy': another appointment in the manager's day, added by the
//   manager or the admin page — no booking may fall on it (or within the
//   30 minutes around it).
const ManagerSession = sequelize.define('ManagerSession', {
  sessionId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  sessionNumber: { type: DataTypes.INTEGER, allowNull: true, unique: true },
  kind: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'booking' }, // booking | busy
  token: { type: DataTypes.STRING(40), allowNull: true, unique: true }, // the beneficiary's page
  cardCode: { type: DataTypes.STRING(14), allowNull: true, unique: true }, // digits of the QR

  name: { type: DataTypes.STRING(200), allowNull: false }, // the beneficiary, or the appointment's title
  nationalId: { type: DataTypes.STRING(20), allowNull: true },
  phone: { type: DataTypes.STRING(20), allowNull: true },
  email: { type: DataTypes.STRING(200), allowNull: true },
  entity: { type: DataTypes.STRING(200), allowNull: true }, // الجهة أو المنشأة
  jobTitle: { type: DataTypes.STRING(120), allowNull: true }, // الصفة أو المسمى

  topic: { type: DataTypes.STRING(20), allowNull: true },
  subject: { type: DataTypes.STRING(200), allowNull: true },
  details: { type: DataTypes.TEXT, allowNull: true },
  attendees: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },

  date: { type: DataTypes.DATEONLY, allowNull: false },
  startTime: { type: DataTypes.STRING(5), allowNull: false },
  endTime: { type: DataTypes.STRING(5), allowNull: false },
  startsAt: { type: DataTypes.DATE, allowNull: false },
  durationMin: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 30 },

  // pending | admin_approved | approved | rejected | cancelled (busy: approved)
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'pending' },
  adminNote: { type: DataTypes.TEXT, allowNull: true }, // the admin page's note for the manager
  adminBy: { type: DataTypes.STRING(200), allowNull: true },
  adminAt: { type: DataTypes.DATE, allowNull: true },
  note: { type: DataTypes.TEXT, allowNull: true }, // the manager's note, in the approval email
  reason: { type: DataTypes.TEXT, allowNull: true }, // rejection / cancellation reason (emailed)
  decidedAt: { type: DataTypes.DATE, allowNull: true },
  decidedByName: { type: DataTypes.STRING(200), allowNull: true },
  decidedByRole: { type: DataTypes.STRING(12), allowNull: true }, // admin | manager
  createdByName: { type: DataTypes.STRING(200), allowNull: true }, // busy: who added it

  receivedEmailAt: { type: DataTypes.DATE, allowNull: true },
  decisionEmailAt: { type: DataTypes.DATE, allowNull: true },
  remindDayAt: { type: DataTypes.DATE, allowNull: true }, // the manager's reminder, a day before
  remindHourAt: { type: DataTypes.DATE, allowNull: true }, // and an hour before
  guestRemindDayAt: { type: DataTypes.DATE, allowNull: true }, // the beneficiary's reminder, a day before
  guestRemindHourAt: { type: DataTypes.DATE, allowNull: true }, // and an hour before
  // What was sent about the session, newest last: automatic reminders and
  // the messages sent by hand from the desk —
  // { at, to: 'guest'|'manager', channel: 'email'|'whatsapp'|'platform',
  //   kind: 'remind_day'|'remind_hour'|'reminder'|'custom', auto, by, result, text }
  messages: { type: DataTypes.JSON, allowNull: true, defaultValue: [] },
  checkInAt: { type: DataTypes.DATE, allowNull: true },
  checkOutAt: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'manager_sessions',
  timestamps: true,
  indexes: [
    { fields: ['date'] },
    { fields: ['status'] },
    { fields: ['nationalId'] }
  ]
});

module.exports = ManagerSession;
