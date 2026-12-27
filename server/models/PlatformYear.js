const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// «العام في المنصة» — the platform's working year (2026, 2027, …).
//
// Exactly one year is `open` (the active year): the overview's year
// figures, the yearly goals and the defaults follow it. Starting a new year
// archives the previous one — nothing is deleted or moved: beneficiaries,
// requests and files stay where they are; the archive keeps a frozen
// snapshot of the year's numbers (refreshed once the calendar year is over)
// and the annual report is printed from it.
const PlatformYear = sequelize.define('PlatformYear', {
  year: { type: DataTypes.INTEGER, primaryKey: true },
  status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'open' }, // open | archived
  openedAt: { type: DataTypes.DATE, allowNull: true },
  openedBy: { type: DataTypes.STRING(200), allowNull: true },
  archivedAt: { type: DataTypes.DATE, allowNull: true },
  archivedBy: { type: DataTypes.STRING(200), allowNull: true },
  // Set when the snapshot was taken after the calendar year ended (final numbers).
  finalizedAt: { type: DataTypes.DATE, allowNull: true },
  // The year's numbers: modules, sections, workshops, projects, services, months…
  snapshot: { type: DataTypes.JSON, allowNull: true },
  // What was still open when the year was archived (carried into the next).
  carried: { type: DataTypes.JSON, allowNull: true },
  // The year's goals: { registrations, workshops, students, visits, projects, successStories }
  targets: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
  notes: { type: DataTypes.TEXT, allowNull: true },
  // What starting this year created: { mawhbaSeasonId, summerSeasonId } (removed on undo while empty).
  meta: { type: DataTypes.JSON, allowNull: true }
}, {
  tableName: 'platform_years',
  timestamps: true
});

module.exports = PlatformYear;
