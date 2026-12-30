// The workshop evaluation (تقييم الورشة): after the workshop,
// مسؤول إدارة المشاريع and the manager each evaluate it, at the same time
// and independently:
//   • every detailed objective — achieved fully / partly / not achieved
//     (full = 1, partial = ½), with an optional note;
//   • every teaching aid of the kit (الوسائل التعليمية) — used ✓ / not
//     used ✗ in presenting the content, with an optional note;
//   • a general comment and recommendations.
// An evaluator's score = objectives × 70% + aids × 30% (objectives only
// when the workshop has no aids). The final result is the average of the
// two scores and is issued only by the manager's final approval, which
// needs both evaluations complete — every objective and every aid. Once
// approved the evaluation is locked; the manager can withdraw the
// approval to change it.
//
// Stored on Workshop.objectivesEval:
//   { items:    [{ id, code, goalN, goal, text, outputs, result, proof }],
//     aids:     [{ id, code, kind, cat, catAr, name, title, use, objectives }],
//     pm:       { marks: { [id]: { status, note } }, aids: { [id]: { used, note } }, comment, by, at },
//     manager:  { marks, aids, comment, by, at },
//     approval: { by, at, note } | null }
// Older records ({ items: [{ …, status, note }], by, byRole, at }) read as
// the evaluation of byRole.
//
// The objectives come from the training kit the workshop was made from
// (its general goals and detailed objectives ه1…, each with the outputs
// that prove it and the result required), pinned to the kit version its
// workshop request used; a workshop made by hand uses the lines of its
// «الأهداف» text («الهدف العام: …» lines start a goal).
const { kitGoals } = require('./objectiveCheck');
const { aidItems } = require('./teachingAids');

const STATUSES = ['full', 'partial', 'none'];
const STATUS_AR = { full: 'تحقق بالكامل', partial: 'تحقق جزئيًا', none: 'لم يتحقق' };
const ROLES = ['pm', 'manager'];
const ROLE_AR = { pm: 'مسؤول إدارة المشاريع', manager: 'المدير' };
const SCORE = { full: 1, partial: 0.5, none: 0 };
// The share of each part in an evaluator's score (aids only when the
// workshop has them).
const WEIGHTS = { objectives: 0.7, aids: 0.3 };
// The final result in words.
const BANDS = [[90, 'ممتاز'], [80, 'جيد جدًا'], [70, 'جيد'], [60, 'مقبول'], [0, 'دون المستوى المطلوب']];
const bandOf = (pct) => (pct == null ? null : BANDS.find(([min]) => pct >= min)[1]);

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

// The kit's teaching aids, with the codes of the objectives each serves.
const aidsFromKit = (data) => {
  const { objectives } = kitGoals(data?.card || {});
  return aidItems(data, new Map(objectives.map((o, i) => [String(o.id), `ه${i + 1}`])));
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

// The stored record → { items, aids (no marks), pm, manager, approval }.
const readEval = (raw) => {
  const e = obj(raw);
  const items = (Array.isArray(e.items) ? e.items : []).filter(Boolean).map(({ status, note, ...it }) => it);
  const aids = (Array.isArray(e.aids) ? e.aids : []).filter(Boolean);
  const slot = (r) => {
    const s = e[r];
    if (s && typeof s === 'object') return { marks: obj(s.marks), aids: obj(s.aids), comment: s.comment || '', by: s.by || null, at: s.at || null };
    if (e.byRole === r && Array.isArray(e.items)) {
      const marks = {};
      e.items.forEach(x => { if (x && (x.status || x.note)) marks[String(x.id)] = { status: STATUSES.includes(x.status) ? x.status : null, note: clean(x.note) }; });
      return { marks, aids: {}, comment: '', by: e.by || null, at: e.at || null };
    }
    return { marks: {}, aids: {}, comment: '', by: null, at: null };
  };
  const ap = obj(e.approval);
  const approval = ap.at ? { by: ap.by || null, at: ap.at, note: ap.note || '' } : null;
  return { items, aids, pm: slot('pm'), manager: slot('manager'), approval };
};
// The record to store (pinned items and aids, both evaluations, approval).
const toStored = (items, aids, ev) => ({ items, aids, pm: ev.pm, manager: ev.manager, approval: ev.approval || null });

const markOf = (slot, id) => {
  const m = obj(obj(slot?.marks)[String(id)]);
  return { status: STATUSES.includes(m.status) ? m.status : null, note: m.note || '' };
};

const aidMarkOf = (slot, id) => {
  const m = obj(obj(slot?.aids)[String(id)]);
  return { used: m.used === true ? true : m.used === false ? false : null, note: m.note || '' };
};

// One evaluator over the objectives.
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

// One evaluator over the teaching aids.
const summarizeAids = (aids = [], slot = {}) => {
  const st = aids.map(a => aidMarkOf(slot, a.id).used);
  const used = st.filter(x => x === true).length;
  const unused = st.filter(x => x === false).length;
  const checked = used + unused;
  const ratio = checked ? used / checked : null;
  return { total: aids.length, used, unused, checked, pending: aids.length - checked, ratio, pct: ratio == null ? null : Math.round(ratio * 100), complete: checked === aids.length };
};

// One evaluator: the objectives (top level, as before), the aids, and the
// score once they evaluated everything.
const evaluator = (items, aids, slot) => {
  const o = summarize(items, slot);
  const a = summarizeAids(aids, slot);
  const complete = o.complete && a.complete;
  const ratio = complete ? (aids.length ? o.ratio * WEIGHTS.objectives + a.ratio * WEIGHTS.aids : o.ratio) : null;
  return {
    ...o, objectivesComplete: o.complete, aids: a,
    complete, pending: o.pending + a.pending, started: o.measured + a.checked > 0,
    scoreRatio: ratio, score: ratio == null ? null : Math.round(ratio * 100),
    comment: slot?.comment || '', by: slot?.by || null, at: slot?.at || null
  };
};

// Both evaluators and the final result: their average, issued by the
// manager's approval once both evaluated everything.
//   final.stage: 'evaluating' → 'approval' (both done, the manager approves) → 'approved'
const evaluate = (items, ev, aidsArg) => {
  const aids = aidsArg || ev.aids || [];
  const pm = evaluator(items, aids, ev.pm);
  const manager = evaluator(items, aids, ev.manager);
  const ready = pm.complete && manager.complete;
  const approved = ready && !!ev.approval;
  const waiting = ROLES.filter(r => !({ pm, manager })[r].complete);
  const avg = (a, b) => Math.round(((a + b) / 2) * 100);
  const pct = approved ? avg(pm.scoreRatio, manager.scoreRatio) : null;
  return {
    pm, manager,
    weights: aids.length ? WEIGHTS : { objectives: 1, aids: 0 },
    final: {
      complete: approved, ready, approved,
      stage: approved ? 'approved' : ready ? 'approval' : 'evaluating',
      pct, band: bandOf(pct),
      objectivesPct: approved ? avg(pm.ratio, manager.ratio) : null,
      aidsPct: approved && aids.length ? avg(pm.aids.ratio, manager.aids.ratio) : null,
      // before the approval: what the two scores would make
      preview: ready ? avg(pm.scoreRatio, manager.scoreRatio) : null,
      approval: approved ? ev.approval : null,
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

// Each aid with both checks; `both` = both evaluators saw it used.
const aidsWithMarks = (aids, ev) => aids.map(a => {
  const pm = aidMarkOf(ev.pm, a.id);
  const manager = aidMarkOf(ev.manager, a.id);
  return { ...a, pm, manager, both: pm.used === true && manager.used === true };
});

// The kit data the workshop was made from (the version its request used).
const kitDataOf = async (w, models) => {
  const { WorkshopRequest, TrainingKit, TrainingKitVersion } = models;
  const wr = await WorkshopRequest.findOne({ where: { workshopId: w.workshopId }, order: [['updatedAt', 'DESC']] });
  const kitId = wr?.data?.kit?.kitId;
  if (!kitId) return null;
  const kit = await TrainingKit.findByPk(kitId, { paranoid: false });
  const vn = Number(wr.data.kit.approvedVersion) || kit?.approvedVersion;
  const v = vn ? await TrainingKitVersion.findOne({ where: { kitId, versionNumber: vn } }) : null;
  const data = (v && v.data && v.data.card) ? v.data : kit?.data;
  return data ? { data, kit, version: vn || null } : null;
};

// What the workshop is evaluated on: { items, aids } — pinned ones, else
// from its kit, else (objectives only) its objectives text.
const loadPlan = async (w, models) => {
  const ev = readEval(w.objectivesEval);
  if (ev.items.length) return { items: ev.items, aids: ev.aids };
  const k = await kitDataOf(w, models);
  const items = k ? itemsFromKit(k.data.card, k.data) : [];
  if (items.length) return { items, aids: aidsFromKit(k.data) };
  return { items: itemsFromText(w.objectives), aids: [] };
};
// The workshop's objectives.
const loadItems = async (w, models) => (await loadPlan(w, models)).items;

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

// Incoming [{ id, used, note }] → the evaluator's aid checks.
const mergeAidMarks = (aids, slot, incoming) => {
  const ids = new Set(aids.map(a => String(a.id)));
  const marks = { ...obj(slot?.aids) };
  (Array.isArray(incoming) ? incoming : []).forEach(x => {
    if (!x || x.id == null || !ids.has(String(x.id))) return;
    const id = String(x.id);
    const cur = aidMarkOf(slot, id);
    marks[id] = {
      used: x.used === true ? true : x.used === false ? false : null,
      note: x.note === undefined ? cur.note : clean(x.note).slice(0, 500)
    };
  });
  return marks;
};

module.exports = {
  STATUSES, STATUS_AR, ROLES, ROLE_AR, WEIGHTS, BANDS, bandOf, itemsFromKit, aidsFromKit, itemsFromText, readEval, toStored,
  summarize, summarizeAids, evaluate, itemsWithMarks, aidsWithMarks, kitDataOf, loadPlan, loadItems, mergeMarks, mergeAidMarks, markOf, aidMarkOf
};
