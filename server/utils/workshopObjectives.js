// Measuring a workshop's objectives (قياس تحقق الأهداف): each detailed
// objective is marked after the workshop as achieved fully / partly / not
// achieved, with an optional note. Stored on Workshop.objectivesEval
// ({ items, by, byRole, at }).
//
// The objectives come from the training kit the workshop was made from
// (its general goals and detailed objectives, ه1…), pinned to the kit
// version its workshop request used; a workshop made by hand uses the
// lines of its «الأهداف» text («الهدف العام: …» lines start a goal).
const { kitGoals } = require('./objectiveCheck');

const STATUSES = ['full', 'partial', 'none'];
const STATUS_AR = { full: 'تحقق بالكامل', partial: 'تحقق جزئيًا', none: 'لم يتحقق' };

const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

const itemsFromKit = (card) => {
  const { goals, objectives } = kitGoals(card || {});
  const at = new Map(goals.map((g, i) => [g.id, i]));
  return objectives
    .map((o, i) => {
      const gi = at.has(o.goalId) ? at.get(o.goalId) : 0;
      return { id: String(o.id || `o${i + 1}`), code: `ه${i + 1}`, goalN: gi + 1, goal: clean(goals[gi]?.text), text: clean(o.text), status: null, note: '' };
    })
    .filter(x => x.text);
};

const itemsFromText = (text) => {
  const out = [];
  let goal = ''; let goalN = 0;
  String(text || '').split(/\r?\n/).forEach(raw => {
    const l = raw.replace(/^[\s•\-–*·]+/, '').trim();
    if (!l) return;
    const g = l.match(/^الهدف العام(?:\s*[0-9٠-٩]+)?\s*[:：]\s*(.*)$/);
    if (g) { goal = clean(g[1]); goalN += 1; return; }
    const t = clean(l.replace(/^[0-9٠-٩]+\s*[.)\-–:]\s*/, ''));
    if (t) out.push({ id: `t${out.length + 1}`, code: `ه${out.length + 1}`, goalN, goal, text: t, status: null, note: '' });
  });
  return out;
};

const summarize = (items = []) => {
  const n = (s) => items.filter(x => x.status === s).length;
  const full = n('full'); const partial = n('partial'); const none = n('none');
  const measured = full + partial + none;
  return {
    total: items.length, full, partial, none, pending: items.length - measured, measured,
    // Achievement: full = 1, partial = ½, of the measured objectives.
    pct: measured ? Math.round(((full + partial / 2) / measured) * 100) : null
  };
};

// The workshop's objectives: stored ones, else from its kit, else its text.
const loadItems = async (w, models) => {
  if (Array.isArray(w.objectivesEval?.items) && w.objectivesEval.items.length) return w.objectivesEval.items;
  const { WorkshopRequest, TrainingKit, TrainingKitVersion } = models;
  const wr = await WorkshopRequest.findOne({ where: { workshopId: w.workshopId }, order: [['updatedAt', 'DESC']] });
  const kitId = wr?.data?.kit?.kitId;
  if (kitId) {
    const kit = await TrainingKit.findByPk(kitId, { paranoid: false });
    const vn = Number(wr.data.kit.approvedVersion) || kit?.approvedVersion;
    const v = vn ? await TrainingKitVersion.findOne({ where: { kitId, versionNumber: vn } }) : null;
    const items = itemsFromKit((v && v.data && v.data.card) || kit?.data?.card);
    if (items.length) return items;
  }
  return itemsFromText(w.objectives);
};

// Incoming [{ id, status, note }] onto the current items (unknown ids ignored).
const mergeItems = (items, incoming) => {
  const byId = new Map((Array.isArray(incoming) ? incoming : []).filter(x => x && x.id != null).map(x => [String(x.id), x]));
  return items.map(it => {
    const x = byId.get(String(it.id));
    if (!x) return it;
    return {
      ...it,
      status: STATUSES.includes(x.status) ? x.status : null,
      note: x.note === undefined ? (it.note || '') : clean(x.note).slice(0, 500)
    };
  });
};

module.exports = { STATUSES, STATUS_AR, itemsFromKit, itemsFromText, summarize, loadItems, mergeItems };
