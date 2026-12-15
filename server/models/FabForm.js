const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// A FabLab form (admin "نماذج فاب لاب"): our own replacement for Google
// Forms. The admin builds the questions (`fields`, see utils/fabForms.js),
// shares /forms/:slug, and turns it on / off by hand or with an open and
// close time. Answers are FabFormResponse rows.
const FabForm = sequelize.define('FabForm', {
  formId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  slug: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  title: { type: DataTypes.STRING(200), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: true },
  // Optional English (the public page offers an English toggle when set).
  titleEn: { type: DataTypes.STRING(200), allowNull: true },
  descriptionEn: { type: DataTypes.TEXT, allowNull: true },
  fields: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  opensAt: { type: DataTypes.DATE, allowNull: true },
  closesAt: { type: DataTypes.DATE, allowNull: true },
  // Shown on the public page while the form is not taking answers.
  closedMessage: { type: DataTypes.TEXT, allowNull: true },
  closedMessageEn: { type: DataTypes.TEXT, allowNull: true },
  // Shown after a successful submission.
  successMessage: { type: DataTypes.TEXT, allowNull: true },
  successMessageEn: { type: DataTypes.TEXT, allowNull: true },
  // null = no limit.
  maxResponses: { type: DataTypes.INTEGER, allowNull: true },
  // Email the respondent a copy of their answers (needs an email field).
  sendConfirmation: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  // A payment page (admin "صفحات الدفع") the respondent pays through after
  // sending the form. null = no payment.
  paymentPageId: { type: DataTypes.UUID, allowNull: true },
  // The event the form registers for: reminder emails go out this many
  // days before it (utils/fabFormReminders.js), optionally asking each
  // person to confirm or decline, plus the admin's own reminder text.
  eventStartsAt: { type: DataTypes.DATE, allowNull: true },
  reminderDays: { type: DataTypes.JSON, allowNull: false, defaultValue: [7, 2] },
  askAttendance: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  reminderMessage: { type: DataTypes.TEXT, allowNull: true },
  // The event's days for taking attendance («التحضير»): 'YYYY-MM-DD'.
  // Empty = the day of eventStartsAt (when set).
  attendanceDays: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  // 'form' (registration) or 'survey' (feedback, no name needed). A survey
  // may belong to a registration form (`parentFormId`) or stand alone.
  kind: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'form' },
  // Certificates for the form's people (admin «الشهادات»): the type,
  // texts, name / gender questions and signatories — see
  // utils/fabFormCertificate.js. null = not set up yet (defaults apply).
  certificate: { type: DataTypes.JSON, allowNull: true },
  parentFormId: { type: DataTypes.UUID, allowNull: true },
  createdBy: { type: DataTypes.STRING(150), allowNull: true },
  updatedBy: { type: DataTypes.STRING(150), allowNull: true }
}, {
  tableName: 'fab_forms',
  timestamps: true
});

module.exports = FabForm;
