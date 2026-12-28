// Section closures («فترات تعطيل القسم», models/SectionAvailability.js):
// whether a section is closed on a day / over a range of days. The
// registration calendar already greys those days out; this is the server
// side of the same rule.
const { Op } = require('sequelize');

const SECTIONS = () => require('../models').SectionAvailability.rawAttributes.section.values || [];

// The closure in effect on any day of [from, to] ('YYYY-MM-DD'), or null.
const closureOn = async (section, from, to = from) => {
  if (!section || !from || !SECTIONS().includes(section)) return null;
  const { SectionAvailability } = require('../models');
  return SectionAvailability.findOne({
    where: { section, isActive: true, startDate: { [Op.lte]: String(to).slice(0, 10) }, endDate: { [Op.gte]: String(from).slice(0, 10) } },
    order: [['startDate', 'ASC']]
  });
};

const dmy = (d) => String(d).slice(0, 10).split('-').reverse().join('/');
const closedMessage = (c) => ({
  code: 'SECTION_CLOSED',
  message: `The section is closed from ${dmy(c.startDate)} to ${dmy(c.endDate)}${c.reasonEn ? ` (${c.reasonEn})` : ''} — choose another date`,
  messageAr: `القسم مغلق من ${dmy(c.startDate)} إلى ${dmy(c.endDate)}${c.reasonAr || c.reasonEn ? ` (${c.reasonAr || c.reasonEn})` : ''} — اختر تاريخًا آخر`,
  closure: { startDate: c.startDate, endDate: c.endDate, reason: c.reasonAr || c.reasonEn || null }
});

module.exports = { closureOn, closedMessage, SECTIONS };
