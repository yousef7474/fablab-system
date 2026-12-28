const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// «الشكاوى والاستفسارات والاقتراحات» — sent by a beneficiary from the
// registration page (/register), followed up and answered from the admin
// dashboard. See controllers/feedbackController.js.
const BeneficiaryFeedback = sequelize.define('BeneficiaryFeedback', {
  feedbackId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  // FB-001, FB-002 … (the reference the beneficiary is given)
  number: { type: DataTypes.INTEGER, allowNull: true, unique: true },
  // complaint | inquiry | suggestion
  type: { type: DataTypes.STRING(12), allowNull: false },
  // registration | workshops | consultations | borrowing | print3d | facility | staff | platform | other
  category: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'other' },
  subject: { type: DataTypes.STRING(200), allowNull: false },
  message: { type: DataTypes.TEXT, allowNull: false },
  // A registration / request number it is about (optional, free text).
  reference: { type: DataTypes.STRING(60), allowNull: true },
  name: { type: DataTypes.STRING(150), allowNull: false },
  phone: { type: DataTypes.STRING(20), allowNull: true },
  email: { type: DataTypes.STRING(150), allowNull: true },
  // email | phone | whatsapp
  contactPref: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'email' },
  // new | in_progress | closed
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'new' },
  // The answer sent to the beneficiary (by email when there is one).
  reply: { type: DataTypes.TEXT, allowNull: true },
  repliedAt: { type: DataTypes.DATE, allowNull: true },
  repliedBy: { type: DataTypes.STRING(150), allowNull: true },
  replyEmailed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  // Staff-only note (not sent).
  internalNote: { type: DataTypes.TEXT, allowNull: true },
  closedAt: { type: DataTypes.DATE, allowNull: true },
  ackEmailed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }
}, {
  tableName: 'beneficiary_feedback',
  timestamps: true
});

module.exports = BeneficiaryFeedback;
