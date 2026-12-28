const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// استشارة مع مهندس الاستشارات (براءات الاختراع وأصالة الفكرة). A
// beneficiary books a slot from the engineer's weekly schedule, in person
// or remote; the engineer accepts (may switch the mode, adds a note) or
// rejects with a reason. Accepted remote consultations get an online
// meeting (OnlineMeeting) with the beneficiary as its guest; in-person ones
// are checked in at the attendance station with the consultation card
// (QR "#" + cardCode).
const Consultation = sequelize.define('Consultation', {
  consultationId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  consultationNumber: { type: DataTypes.INTEGER, allowNull: true, unique: true },
  token: { type: DataTypes.STRING(40), allowNull: false, unique: true }, // the beneficiary's page
  cardCode: { type: DataTypes.STRING(12), allowNull: false, unique: true }, // digits on the card's QR

  consultantEmployeeId: { type: DataTypes.UUID, allowNull: true },
  consultantName: { type: DataTypes.STRING(200), allowNull: false },

  userId: { type: DataTypes.STRING(20), allowNull: true }, // registered beneficiary (U#…) if matched
  name: { type: DataTypes.STRING(200), allowNull: false },
  nationalId: { type: DataTypes.STRING(20), allowNull: true },
  phone: { type: DataTypes.STRING(20), allowNull: true },
  email: { type: DataTypes.STRING(200), allowNull: true },
  entity: { type: DataTypes.STRING(200), allowNull: true }, // الجهة أو التخصص

  topic: { type: DataTypes.STRING(20), allowNull: false }, // patent_holder | patent_apply | originality
  patentNumber: { type: DataTypes.STRING(80), allowNull: true },
  ideaTitle: { type: DataTypes.STRING(200), allowNull: false },
  ideaSummary: { type: DataTypes.TEXT, allowNull: false },

  requestedMode: { type: DataTypes.STRING(10), allowNull: false }, // remote | onsite — the beneficiary's choice
  mode: { type: DataTypes.STRING(10), allowNull: false }, // final (the engineer may change it)
  date: { type: DataTypes.DATEONLY, allowNull: false },
  startTime: { type: DataTypes.STRING(5), allowNull: false },
  endTime: { type: DataTypes.STRING(5), allowNull: false },
  startsAt: { type: DataTypes.DATE, allowNull: false },
  durationMin: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 60 },

  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' }, // pending | accepted | rejected | cancelled
  note: { type: DataTypes.TEXT, allowNull: true }, // the engineer's note, sent with the acceptance
  reason: { type: DataTypes.TEXT, allowNull: true }, // rejection / cancellation reason
  decidedAt: { type: DataTypes.DATE, allowNull: true },
  decidedByType: { type: DataTypes.STRING(10), allowNull: true }, // employee | admin
  decidedByName: { type: DataTypes.STRING(200), allowNull: true },

  onlineMeetingId: { type: DataTypes.UUID, allowNull: true },
  meetGuestId: { type: DataTypes.UUID, allowNull: true },

  receivedEmailAt: { type: DataTypes.DATE, allowNull: true },
  // The 3-day review window (utils/autoAccept.js).
  autoReminderAt: { type: DataTypes.DATE, allowNull: true },
  autoAccepted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  decisionEmailAt: { type: DataTypes.DATE, allowNull: true },
  decisionWaAt: { type: DataTypes.DATE, allowNull: true },
  checkInAt: { type: DataTypes.DATE, allowNull: true },
  checkOutAt: { type: DataTypes.DATE, allowNull: true },

  // After the consultation the engineer may turn the idea into a project to
  // execute: it becomes a project support request that waits for the
  // manager's confirmation, then follows the same steps (assignment, plan,
  // follow-up, handover).
  projectRequestId: { type: DataTypes.UUID, allowNull: true },
  projectAt: { type: DataTypes.DATE, allowNull: true },
  projectNote: { type: DataTypes.TEXT, allowNull: true }, // the engineer's notes for the manager
  projectBy: { type: DataTypes.STRING(200), allowNull: true }
}, {
  tableName: 'consultations',
  timestamps: true,
  indexes: [
    { fields: ['consultantEmployeeId'] },
    { fields: ['date'] },
    { fields: ['status'] },
    { fields: ['nationalId'] }
  ]
});

module.exports = Consultation;
