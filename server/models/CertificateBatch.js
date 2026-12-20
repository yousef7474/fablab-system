const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// Certificates for any workshop, meeting or event (admin «الشهادات»):
// the event, the certificate's texts and design, and the people — typed,
// pasted, imported from Excel, a workshop's students or a FabLab form.
const CertificateBatch = sequelize.define('CertificateBatch', {
  batchId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  title: { type: DataTypes.STRING(200), allowNull: false }, // the event's name, as printed
  eventType: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'workshop' }, // workshop | meeting | course | visit | event | other
  eventDay: { type: DataTypes.DATEONLY, allowNull: true },
  certificate: { type: DataTypes.JSON, allowNull: false, defaultValue: {} }, // normalizeCertificate(…, { event })
  people: { type: DataTypes.JSON, allowNull: false, defaultValue: [] }, // [{ id, name, gender: 'm'|'f'|'' }]
  source: { type: DataTypes.JSON, allowNull: false, defaultValue: {} }, // { type: manual|excel|workshop|form, id, label }
  printCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  printedAt: { type: DataTypes.DATE, allowNull: true },
  createdBy: { type: DataTypes.STRING(150), allowNull: true },
  updatedBy: { type: DataTypes.STRING(150), allowNull: true }
}, {
  tableName: 'certificate_batches',
  timestamps: true
});

module.exports = CertificateBatch;
