const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// A certificate design added by an admin (admin «الشهادات» → «تصاميم
// الشهادات»): the artwork without its text (a PNG / JPG / WebP image,
// e.g. exported from Canva) and where each piece of text goes on it, in
// the image's own pixels. The built-in FabLab design is not a row
// (utils/fabFormCertificate.js BUILTIN).
const CertificateTemplate = sequelize.define('CertificateTemplate', {
  templateId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  name: { type: DataTypes.STRING(120), allowNull: false },
  orientation: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'landscape' }, // landscape | portrait
  width: { type: DataTypes.INTEGER, allowNull: false }, // the image's pixels
  height: { type: DataTypes.INTEGER, allowNull: false },
  art: { type: DataTypes.BLOB, allowNull: false },
  artMime: { type: DataTypes.STRING(40), allowNull: false },
  artSize: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  // A FONTS name (Google Fonts) | 'FabCert' (the FabLab design's font) | 'custom' (fonts below).
  font: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'Readex Pro' },
  // Uploaded font files: { regular?: { name, ext, size, data (base64) }, bold?: … }.
  fonts: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
  // { title|intro|name|body|signer1|signer2|stamp: { x, y, w, h, size, lh, weight, color, align, hidden } }
  layout: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
  createdBy: { type: DataTypes.STRING(150), allowNull: true },
  updatedBy: { type: DataTypes.STRING(150), allowNull: true }
}, {
  tableName: 'certificate_templates',
  timestamps: true
});

module.exports = CertificateTemplate;
