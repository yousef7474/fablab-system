const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const { computeMeeting } = require('../utils/meetingRequestDoc');

// Technical meeting proposal (مقترح لقاء تقني): an employee plans a
// meeting / talk — its card, idea, goals, invitations, registration,
// programme, script, dialogue axes, specialists, consultations, supported
// ideas, budget and the team's roles. It goes through the shared review
// flow: employee → project manager → manager (returned with notes to the
// employee to edit). `data` is the working draft
// (client/src/components/Requests/meeting/meetingModel.js); every
// submission freezes a copy in MeetingRequestVersion, which reviewers see.
const MeetingRequest = sequelize.define('MeetingRequest', {
  requestId: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  requestNumber: {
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
    allowNull: true,
    // Keep totalAmount (the budget) in step with the draft, so lists can
    // show it without loading every proposal's data.
    set(value) {
      this.setDataValue('data', value);
      this.setDataValue('totalAmount', value ? Math.round(computeMeeting(value).total * 100) / 100 : null);
      const day = String(value?.header?.date || '');
      this.setDataValue('meetingDate', /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null);
    }
  },
  // الميزانية التقديرية (from the data — see computeMeeting).
  totalAmount: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: true
  },
  // تاريخ اللقاء (from the data), for the lists.
  meetingDate: {
    type: DataTypes.DATEONLY,
    allowNull: true
  },
  // Completion % of the draft (the template's checks), saved by the editor.
  completion: {
    type: DataTypes.INTEGER,
    defaultValue: 0
  },
  // draft → pm_review → manager_review → approved; a reviewer can send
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
  }
}, {
  tableName: 'meeting_requests',
  timestamps: true,
  // The manager's delete is a soft delete (deletedAt) — gone from every
  // screen, still recoverable in the database.
  paranoid: true
});

module.exports = MeetingRequest;
