// Targets added on top of an approved execution plan — the extra
// assignments of the month (PlanDisruption: تكليف إضافي with its effect on
// the plan: ترحيل / تعثر / none). For the plan document: those of the
// plan's author dated in the plan's period, with the plan phases each one
// pushed (target + phase names) and whether the monthly report ticks it
// done.
const { Op } = require('sequelize');
const models = require('../models');

const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// The plan's period as dates: a month, or the three months of a quarter.
const periodRange = (h = {}) => {
  const year = Number(h.year);
  if (!year) return null;
  let m1;
  let m2;
  if (h.periodType === 'quarter' && Number(h.quarter) >= 1 && Number(h.quarter) <= 4) {
    m1 = (Number(h.quarter) - 1) * 3 + 1;
    m2 = m1 + 2;
  } else if (h.periodType === 'month' && Number(h.month) >= 1 && Number(h.month) <= 12) {
    m1 = Number(h.month);
    m2 = m1;
  } else return null;
  return { first: `${year}-${pad(m1)}-01`, last: `${year}-${pad(m2)}-${pad(lastDay(year, m2))}`, year, months: Array.from({ length: m2 - m1 + 1 }, (_, i) => m1 + i) };
};

const addedForPlan = async (plan, data) => {
  const { PlanDisruption, PlanSession, MonthlyReport } = models;
  if (!plan || !PlanDisruption || !(plan.approvedVersion > 0)) return [];
  const range = periodRange(data?.header);
  if (!range) return [];
  const rows = await PlanDisruption.findAll({
    where: { employeeId: plan.employeeId, startDate: { [Op.between]: [range.first, range.last] } },
    order: [['startDate', 'ASC'], ['createdAt', 'ASC']]
  });
  if (!rows.length) return [];
  // Names of the phases they pushed (any of the author's approved plans).
  const pairs = [];
  rows.forEach(r => (r.affected || []).forEach(a => a && a.planId && a.phaseId && pairs.push({ planId: a.planId, phaseId: String(a.phaseId) })));
  const phases = pairs.length && PlanSession ? await PlanSession.findAll({
    where: { employeeId: plan.employeeId, kind: 'phase', [Op.or]: pairs },
    attributes: ['planId', 'phaseId', 'targetName', 'phaseTask', 'planNumber'], raw: true
  }) : [];
  const nameOf = (a) => phases.find(p => p.planId === a.planId && String(p.phaseId) === String(a.phaseId));
  // Done / note from the monthly reports of the period.
  const reports = MonthlyReport ? await MonthlyReport.findAll({
    where: { employeeId: plan.employeeId, year: range.year, month: range.months },
    attributes: ['items', 'status']
  }) : [];
  const tick = (id) => {
    for (const r of reports) {
      const it = r.items?.disruptions?.[id];
      if (it) return { done: it.done === true, doneNote: it.note || '', reported: r.status === 'submitted' };
    }
    return { done: false, doneNote: '', reported: false };
  };
  return rows.map(r => ({
    id: r.disruptionId,
    title: r.title,
    start: r.startDate,
    end: r.endDate || r.startDate,
    assignedBy: r.assignedBy,
    reason: r.reason,
    note: r.note,
    effect: r.effect,
    postponedTo: r.postponedTo,
    affected: (r.affected || []).map(a => {
      const p = nameOf(a);
      return p ? { targetName: p.targetName || '', phaseTask: p.phaseTask || '', samePlan: a.planId === plan.planId, planNumber: p.planNumber } : null;
    }).filter(Boolean),
    ...tick(r.disruptionId)
  }));
};

module.exports = { addedForPlan, periodRange };
