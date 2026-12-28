const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Borrowing = sequelize.define('Borrowing', {
  borrowingId: {
    type: DataTypes.STRING,
    primaryKey: true,
    unique: true
  },
  userId: {
    type: DataTypes.STRING,
    allowNull: false,
    references: {
      model: 'users',
      key: 'userId'
    }
  },
  section: {
    type: DataTypes.STRING,
    allowNull: false
  },
  purpose: {
    type: DataTypes.TEXT,
    allowNull: false
  },
  componentDescription: {
    type: DataTypes.TEXT,
    allowNull: false
  },
  // Legacy single photo (base64) of the first version; new requests keep
  // their photos in borrowing_files.
  componentPhotoBefore: {
    type: DataTypes.TEXT('long'),
    allowNull: true
  },
  componentPhotoAfter: {
    type: DataTypes.TEXT('long'),
    allowNull: true
  },
  borrowDate: {
    type: DataTypes.DATEONLY,
    allowNull: false
  },
  expectedReturnDate: {
    type: DataTypes.DATEONLY,
    allowNull: false
  },
  actualReturnDate: {
    type: DataTypes.DATEONLY,
    allowNull: true
  },
  status: {
    type: DataTypes.ENUM('pending', 'approved', 'borrowed', 'returned', 'overdue', 'rejected'),
    defaultValue: 'pending'
  },
  signature: {
    type: DataTypes.STRING,
    allowNull: false
  },
  termsAccepted: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  adminNotes: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  approvedById: {
    type: DataTypes.UUID,
    allowNull: true,
    references: {
      model: 'admins',
      key: 'adminId'
    }
  },
  approvedAt: {
    type: DataTypes.DATE,
    allowNull: true
  },
  returnedById: {
    type: DataTypes.UUID,
    allowNull: true,
    references: {
      model: 'admins',
      key: 'adminId'
    }
  },
  warningCount: {
    type: DataTypes.INTEGER,
    defaultValue: 0
  },
  lastWarningAt: {
    type: DataTypes.DATE,
    allowNull: true
  },
  // ── The review chain ──────────────────────────────────────────
  // stage: section (the section's employee reviews; may forward it to
  // another section) → manager (final approval) → admin (hand-over: print,
  // sign) → out (with the beneficiary) → closed (returned, or rejected).
  stage: { type: DataTypes.STRING(12), allowNull: true },
  // [{ key, name, quantity, notes, returned, returnCondition, returnNote }]
  items: { type: DataTypes.JSON, allowNull: true },
  photoCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  sectionDecidedBy: { type: DataTypes.STRING(200), allowNull: true },
  sectionDecidedAt: { type: DataTypes.DATE, allowNull: true },
  sectionNote: { type: DataTypes.TEXT, allowNull: true },
  managerDecidedBy: { type: DataTypes.STRING(200), allowNull: true },
  managerDecidedAt: { type: DataTypes.DATE, allowNull: true },
  managerNote: { type: DataTypes.TEXT, allowNull: true },
  handedOverBy: { type: DataTypes.STRING(200), allowNull: true },
  handedOverAt: { type: DataTypes.DATE, allowNull: true },
  handoverNote: { type: DataTypes.TEXT, allowNull: true },
  returnedByName: { type: DataTypes.STRING(200), allowNull: true },
  returnedAt: { type: DataTypes.DATE, allowNull: true },
  returnNote: { type: DataTypes.TEXT, allowNull: true },
  rejectedStage: { type: DataTypes.STRING(12), allowNull: true },
  rejectionReason: { type: DataTypes.TEXT, allowNull: true },
  // [{ type, at, by, role, note, from, to }]
  events: { type: DataTypes.JSON, allowNull: true }
}, {
  tableName: 'borrowings',
  timestamps: true,
  indexes: [{ fields: ['stage'] }, { fields: ['section'] }, { fields: ['status'] }],
  hooks: {
    beforeCreate: (borrowing) => {
      const nullableFields = [
        'componentPhotoAfter', 'actualReturnDate', 'adminNotes',
        'approvedById', 'approvedAt', 'returnedById', 'lastWarningAt'
      ];
      nullableFields.forEach(field => {
        if (borrowing[field] === '') borrowing[field] = null;
      });
    }
  }
});

module.exports = Borrowing;
