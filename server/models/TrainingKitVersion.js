const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// One submitted version of a training kit — a frozen copy of the
// employee's draft plus each reviewer's decision and comments on it.
// Together they are the kit's edit history.
const TrainingKitVersion = sequelize.define('TrainingKitVersion', {
  versionId: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  kitId: {
    type: DataTypes.UUID,
    allowNull: false
  },
  versionNumber: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  data: {
    type: DataTypes.JSON,
    allowNull: false
  },
  completion: {
    type: DataTypes.INTEGER,
    defaultValue: 0
  },
  // What the employee changed in this version (required after a return).
  note: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  submittedAt: {
    type: DataTypes.DATE,
    allowNull: false
  },
  // Project manager's review: 'approved' | 'returned'
  pmDecision: { type: DataTypes.STRING(10), allowNull: true },
  pmComment: { type: DataTypes.TEXT, allowNull: true },
  pmName: { type: DataTypes.STRING, allowNull: true },
  pmEmployeeId: { type: DataTypes.UUID, allowNull: true },
  pmAt: { type: DataTypes.DATE, allowNull: true },
  // Manager's review: 'approved' | 'returned'
  managerDecision: { type: DataTypes.STRING(10), allowNull: true },
  managerComment: { type: DataTypes.TEXT, allowNull: true },
  managerName: { type: DataTypes.STRING, allowNull: true },
  managerAdminId: { type: DataTypes.UUID, allowNull: true },
  managerAt: { type: DataTypes.DATE, allowNull: true },
  // «سحب الاعتماد»: the approval of this (approved) version was withdrawn.
  withdrawnAt: { type: DataTypes.DATE, allowNull: true },
  withdrawnBy: { type: DataTypes.STRING, allowNull: true },
  withdrawComment: { type: DataTypes.TEXT, allowNull: true }
}, {
  tableName: 'training_kit_versions',
  timestamps: true,
  indexes: [{ fields: ['kitId', 'versionNumber'], unique: true }]
});

module.exports = TrainingKitVersion;
