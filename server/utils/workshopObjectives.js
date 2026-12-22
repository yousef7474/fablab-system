// Measuring a workshop's objectives (قياس تحقق الأهداف): after the
// workshop, مسؤول إدارة المشاريع and the manager each mark every detailed
// objective — achieved fully / partly / not achieved, with an optional
// note. An evaluator's percentage counts full = 1, partial = ½ over the
// objectives they measured; the final percentage is the average of the two
// evaluators' percentages, once both have measured every objective.
//
// Stored on Workshop.objectivesEval:
//   { items:   [{ id, code, goalN, goal, text, outputs, result, proof }],
//     pm:      { marks: { [id]: { status, note } }, by, at },
//     manager: { marks, by, at } }
// Older records ({ items: [{ …, status, note }], by, byRole, at }) read as
// the evaluation of byRole.
//
// The objectives come from the training kit the workshop was made from
// (its general goals and detailed objectives ه1…, each with the outputs
// that prove it and the result required), pinned to the kit version its
// workshop request used; a workshop made by hand uses the lines of its
// «الأهداف» text («الهدف العام: …» lines start a goal).
const { kitGoals } = require('./objectiveCheck');

const STATUSES = ['full', 'partial', 'none'];
const STATUS_AR = { full: 'تحقق بالكامل', partial: 'تحقق جزئيًا', none: 'لم يتحقق' };
const ROLES = ['pm', 'manager'];
const ROLE_AR = { pm: 'مسؤول إدارة المشاريع', manager: 'المدير' };
const SCORE = { full: 1, partial: 0.5, none: 0 };

const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

// The kit's objectives; `data` (the whole kit) adds each one's outputs and
// required result (قياس الأهداف عبر المخرجات).
const itemsFromKit = (card, data) => {
  const { goals, objectives } = kitGoals(card || {});
  const at = new Map(goals.map((g, i) => [g.id, i]));
  const outputs = Array.isArray(data?.outputs) ? data.outputs : [];
  const measures = Array.isArray(data?.measures) ? data.measures : [];
  const outLabel = (id) => { const i = outputs.findIndex(o => o && o.id === id); return i < 0 ? '' : clean(`م${i + 1} ${outputs[i].name || ''}`); };
  return objectives
    .map((o, i) => {
      const gi = at.has(o.goalId) ? at.get(o.goalId) : 0;
      const m = measures.find(x => x && x.objectiveId === o.id) || {};
      return {
        id: String(o.id || `o${i + 1}`), code: `ه${i + 1}`, goalN: gi + 1, goal: clean(goals[gi]?.text), text: clean(o.text),
        outputs: (Array.isArray(m.outputIds) ? m.outputIds : []).map(outLabel).filter(Boolean), result: clean(m.result), proof: clean(m.proof)
      };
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
    if (t) out.push({ id: `t${out.length + 1}`, code: `ه${out.length + 1}`, goalN, goal, text: t, outputs: [], result: '', proof: '' });
  });
  return out;
};

// The stored record → { items (no marks), pm, manager }.
const readEval = (raw) => {
  const e = obj(raw);
  const items = (Array.isArray(e.items) ? e.items : []).filter(Boolean).map(({ status, note, ...it }) => it);
  const slot = (r) => {
    const s = e[r];
    if (s && typeof s === 'object') return { marks: obj(s.marks), by: s.by || null, at: s.at || null };
    if (e.byRole === r && Array.isArray(e.items)) {
      const marks = {};
      e.items.forEach(x => { if (x && (x.status || x.note)) marks[String(x.id)] = { status: STATUSES.includes(x.status) ? x.status : null, note: clean(x.note) }; });
      return { marks, by: e.by || null, at: e.at || null };
    }
    return { marks: {}, by: null, at: null };
  };
  return { items, pm: slot('pm'), manager: slot('manager') };
};

const markOf = (slot, id) => {
  const m = obj(obj(slot?.marks)[String(id)]);
  return { status: STATUSES.includes(m.status) ? m.status : null, note: m.note || '' };
};

// One evaluator over the items.
const summarize = (items = [], slot = {}) => {
  const st = items.map(x => markOf(slot, x.id).status);
  const n = (s) => st.filter(x => x === s).length;
  const full = n('full'); const partial = n('partial'); const none = n('none');
  const measured = full + partial + none;
  const ratio = measured ? (full + partial / 2) / measured : null;
  return {
    total: items.length, full, partial, none, measured, pending: items.length - measured,
    ratio, pct: ratio == null ? null : Math.round(ratio * 100), complete: items.length > 0 && measured === items.length
  };
};

// Both evaluators and the final percentage (their average, once both
// have measured every objective).
const evaluate = (items, ev) => {
  const pm = summarize(items, ev.pm);
  const manager = summarize(items, ev.manager);
  const complete = pm.complete && manager.complete;
  const waiting = ROLES.filter(r => !({ pm, manager })[r].complete);
  return {
    pm: { ...pm, by: ev.pm.by, at: ev.pm.at },
    manager: { ...manager, by: ev.manager.by, at: ev.manager.at },
    final: {
      complete,
      pct: complete ? Math.round(((pm.ratio + manager.ratio) / 2) * 100) : null,
      waiting,
      waitingAr: waiting.map(r => ROLE_AR[r])
    }
  };
};

// Each objective with both marks and its own average (when both marked it).
const itemsWithMarks = (items, ev) => items.map(it => {
  const pm = markOf(ev.pm, it.id);
  const manager = markOf(ev.manager, it.id);
  const both = pm.status && manager.status;
  return { ...it, pm, manager, avg: both ? Math.round(((SCORE[pm.status] + SCORE[manager.status]) / 2) * 100) : null };
});

// The workshop's objectives: pinned ones, else from its kit, else its text.
const loadItems = async (w, models) => {
  const stored = readEval(w.objectivesEval).items;
  if (stored.length) return stored;
  const { WorkshopRequest, TrainingKit, TrainingKitVersion } = models;
  const wr = await WorkshopRequest.findOne({ where: { workshopId: w.workshopId }, order: [['updatedAt', 'DESC']] });
  const kitId = wr?.data?.kit?.kitId;
  if (kitId) {
    const kit = await TrainingKit.findByPk(kitId, { paranoid: false });
    const vn = Number(wr.data.kit.approvedVersion) || kit?.approvedVersion;
    const v = vn ? await TrainingKitVersion.findOne({ where: { kitId, versionNumber: vn } }) : null;
    const data = (v && v.data && v.data.card) ? v.data : kit?.data;
    const items = itemsFromKit(data?.card, data);
    if (items.length) return items;
  }
  return itemsFromText(w.objectives);
};

// Incoming [{ id, status, note }] → the evaluator's marks (unknown ids
// ignored; a note left out keeps the one saved).
const mergeMarks = (items, slot, incoming) => {
  const ids = new Set(items.map(it => String(it.id)));
  const marks = { ...obj(slot?.marks) };
  (Array.isArray(incoming) ? incoming : []).forEach(x => {
    if (!x || x.id == null || !ids.has(String(x.id))) return;
    const id = String(x.id);
    const cur = markOf(slot, id);
    marks[id] = {
      status: STATUSES.includes(x.status) ? x.status : null,
      note: x.note === undefined ? cur.note : clean(x.note).slice(0, 500)
    };
  });
  return marks;
};

module.exports = { STATUSES, STATUS_AR, ROLES, ROLE_AR, itemsFromKit, itemsFromText, readEval, summarize, evaluate, itemsWithMarks, loadItems, mergeMarks, markOf };
