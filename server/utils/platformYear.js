// The platform's active year (PlatformYear) and Riyadh-time year helpers.
// Riyadh is UTC+3 all year; servers run in UTC, so `new Date().getFullYear()`
// is wrong between 21:00 and midnight UTC on Dec 31.
const riyadhNow = () => new Date(Date.now() + 3 * 3600e3);
const riyadhToday = () => riyadhNow().toISOString().slice(0, 10);
const riyadhYear = () => Number(riyadhToday().slice(0, 4));
const yearOf = (d) => Number(new Date(new Date(d).getTime() + 3 * 3600e3).toISOString().slice(0, 4));
// [from, to) of a year in Riyadh time.
const yearRange = (y) => ({ from: new Date(`${y}-01-01T00:00:00+03:00`), to: new Date(`${y + 1}-01-01T00:00:00+03:00`), start: `${y}-01-01`, end: `${y + 1}-01-01` });

let cache = { at: 0, year: null };
const forget = () => { cache = { at: 0, year: null }; };

// The open year; the first call creates it for the current Riyadh year.
const activeYear = async () => {
  if (cache.year && Date.now() - cache.at < 30000) return cache.year;
  const PlatformYear = require('../models/PlatformYear');
  let row = await PlatformYear.findOne({ where: { status: 'open' }, order: [['year', 'DESC']] });
  if (!row) {
    const y = riyadhYear();
    [row] = await PlatformYear.findOrCreate({ where: { year: y }, defaults: { year: y, status: 'open', openedAt: new Date(), openedBy: 'النظام' } });
    if (row.status !== 'open') await row.update({ status: 'open' });
  }
  cache = { at: Date.now(), year: row.year };
  return row.year;
};
// Never throws: falls back to the Riyadh calendar year.
const activeYearSafe = () => activeYear().catch(() => riyadhYear());

// The active year's bounds: { year, from, to, start, end } — every
// dashboard's statistics count only what falls inside it (a new year
// started by the manager starts every board's numbers from zero; the
// data itself is never touched). Queues of open work (pending approvals,
// kits in review, open requests…) are NOT filtered by it.
const activeRange = async () => { const year = await activeYearSafe(); return { year, ...yearRange(year) }; };
// Sequelize `where` fragment: { [field]: { [Op.gte]: from, [Op.lt]: to } }.
const inActiveYear = async (field = 'createdAt') => {
  const { Op } = require('sequelize');
  const { from, to } = await activeRange();
  return { [field]: { [Op.gte]: from, [Op.lt]: to } };
};
// The same for a DATEONLY column ('YYYY-MM-DD').
const inActiveYearDay = async (field) => {
  const { Op } = require('sequelize');
  const { start, end } = await activeRange();
  return { [field]: { [Op.gte]: start, [Op.lt]: end } };
};

// Is a value inside a range from activeRange()? A 'YYYY-MM-DD' (DATEONLY)
// compares as a day; anything else as a moment.
const within = (v, r) => {
  if (!v || !r) return false;
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v >= r.start && v < r.end;
  const t = new Date(v).getTime();
  return t >= r.from.getTime() && t < r.to.getTime();
};

module.exports = { riyadhNow, riyadhToday, riyadhYear, yearOf, yearRange, activeYear, activeYearSafe, activeRange, inActiveYear, inActiveYearDay, within, forget };
