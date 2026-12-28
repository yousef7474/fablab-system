const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// Training kit (الحقيبة التدريبية) an employee prepares and sends for
// approval: employee → project manager (مسؤول إدارة المشاريع) → manager.
// `data` is the working draft in the shape of the kit template
// (client/src/components/TrainingKits/kitModel.js); every submission
// freezes a copy in TrainingKitVersion, which is what reviewers see.
const TrainingKit = sequelize.define('TrainingKit', {
  kitId: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  kitNumber: {
    type: DataTypes.INTEGER,
    allowNull: true,
    unique: true
  },
  employeeId: {
    type: DataTypes.UUID,
    allowNull: false
  },
  title: {
    type: DataTypes.STRING,
    allowNull: true
  },
  data: {
    type: DataTypes.JSON,
    allowNull: true
  },
  // 'training' (حقيبة تدريبية) | 'activity' (حقيبة أنشطة) — data.card.category,
  // kept here for the lists. The author chooses it; the PM or the manager
  // may convert a kit to an activity kit while reviewing it.
  category: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'training'
  },
  // The reviewer's conversion to an activity kit:
  // { by, role: 'pm' | 'manager', reason, changes, from, at, seenAt, resentAt }
  // (changes → the kit was returned for them, like a return for edits).
  activityNote: {
    type: DataTypes.JSON,
    allowNull: true
  },
  // Completion % of the draft (the template's checks), saved by the editor.
  completion: {
    type: DataTypes.INTEGER,
    defaultValue: 0
  },
  // draft → pm_review → manager_review → approved (or pm_review → approved
  // when the manager reviews it directly); a reviewer can send
  // it back (returned, with returnedBy = 'pm' | 'manager').
  status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'draft'
  },
  returnedBy: {
    type: DataTypes.STRING(10),
    allowNull: true
  },
  currentVersion: {
    type: DataTypes.INTEGER,
    defaultValue: 0
  },
  submittedAt: {
    type: DataTypes.DATE,
    allowNull: true
  },
  approvedAt: {
    type: DataTypes.DATE,
    allowNull: true
  },
  approvedVersion: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  // Training kits reach the project manager and the manager together
  // (status 'pm_review'). Whoever opens it chooses: review it themselves or
  // hand it to the other one. That holds the review — 'pm' | 'manager' —
  // until they decide or let it go. The manager's approval is then final;
  // the PM's goes on to the manager as before.
  reviewLockBy: {
    type: DataTypes.STRING(10),
    allowNull: true
  },
  reviewLockName: {
    type: DataTypes.STRING(200),
    allowNull: true
  },
  reviewLockAt: {
    type: DataTypes.DATE,
    allowNull: true
  },
  // Who handed the review over (null = the holder took it themselves).
  reviewLockVia: {
    type: DataTypes.STRING(200),
    allowNull: true
  },
  // «سحب الاعتماد»: the manager withdrew the approval of an approved kit
  // for changes noticed later: { by, adminId, at, comment, version,
  // approvedAt, seenAt, resentAt, reapprovedAt }. The kit went back to its
  // author (returned) and lost its approved version until it is approved
  // again; the note stays as the kit's history.
  withdrawal: {
    type: DataTypes.JSON,
    allowNull: true
  },
  // ── Levels (مستويات الحقيبة) ──
  // A kit can be split into levels (design, fabrication, programming…):
  // each level is a kit of its own — content, versions and approval — under
  // the first one (the root). Root: parentKitId null, levelNo 1 once it has
  // levels. Level n: parentKitId = root, levelNo n, no kitNumber of its own
  // (groupNumber = the root's). Shown as TK-002.1, TK-002.2 …
  parentKitId: { type: DataTypes.UUID, allowNull: true },
  levelNo: { type: DataTypes.INTEGER, allowNull: true },
  levelTopic: { type: DataTypes.STRING(30), allowNull: true },
  levelName: { type: DataTypes.STRING(150), allowNull: true },
  groupNumber: { type: DataTypes.INTEGER, allowNull: true },
  // The reviewer chosen for the kit (on the root): 'pm' | 'manager'. Every
  // level and version sent later is held for them straight away.
  groupReviewBy: { type: DataTypes.STRING(10), allowNull: true },
  groupReviewName: { type: DataTypes.STRING(200), allowNull: true },
  // Who soft-deleted it: 'employee' (in their «المحذوفة» archive, they can
  // restore it) or 'manager'.
  deletedBy: {
    type: DataTypes.STRING(12),
    allowNull: true
  }
}, {
  tableName: 'training_kits',
  timestamps: true,
  // The manager's delete is a soft delete (deletedAt) — gone from every
  // screen, still recoverable in the database.
  paranoid: true
});

module.exports = TrainingKit;
