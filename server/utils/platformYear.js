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

module.exports = { riyadhNow, riyadhToday, riyadhYear, yearOf, yearRange, activeYear, activeYearSafe, forget };
