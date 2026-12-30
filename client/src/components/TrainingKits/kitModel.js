// Training kit (الحقيبة التدريبية) data model — the fields, lists and
// completeness checks of the kit template (قالب الحقيبة التدريبية - فاب لاب
// الأحساء, by م. نوف عبدالله البوعبيد). Shared by the employee's editor,
// the reviewers' history view and the change comparison between versions.
// The attachment forms (data.forms) are defined in kitForms.js.
import { FORM_OF, EXT_FORMS, blankForms, normalizeForms, analyzeForm, flattenForms } from './kitForms';
import { uid, has, num, getPath, setPath } from './kitUtil';
import { checkKitObjectives, goalAxes } from './objectiveCheck';
import { OTHER_KIND, MIN_AIDS, aidTitle } from './teachingAids';

export { uid, has, num, getPath, setPath };
const NF = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export const fmt = (n) => NF.format(n);
export const idOf = (p) => `tkf-${p.replace(/\./g, '-')}`;

// Arabic number agreement: [one, two, 3–10, 11+]
export const DAYS = ['يوم واحد', 'يومان', 'أيام', 'يومًا'];
export const HOURS = ['ساعة واحدة', 'ساعتان', 'ساعات', 'ساعة'];
export const GROUPS = ['مجموعة واحدة', 'مجموعتان', 'مجموعات', 'مجموعة'];
export const PEOPLE = ['مشارك واحد', 'مشاركان', 'مشاركين', 'مشاركًا'];
export const NOTES = ['ملاحظة واحدة', 'ملاحظتان', 'ملاحظات', 'ملاحظة'];
export const ar = (n, f) => {
  n = +n;
  if (n === 1) return f[0];
  if (n === 2) return f[1];
  const m = Math.floor(n) % 100;
  return `${fmt(n)} ${Number.isInteger(n) && m >= 3 && m <= 10 ? f[2] : f[3]}`;
};

export const OPT = {
  type: ['قصير', 'ممتد', 'معسكر', 'سلسلة تدريبية ضمن عضوية'],
  level: ['تأسيسي', 'متوسط', 'متقدم'],
  practical: ['فردي', 'جماعي', 'كلاهما'],
  delivery: ['حضوري', 'عن بُعد (أون لاين)'],
  language: ['العربية', 'الإنجليزية'],
  owner: ['المشارك', 'المجموعة', 'فاب لاب الأحساء'],
  basis: [{ v: 'person', l: 'للفرد' }, { v: 'group', l: 'للمجموعة' }, { v: 'fixed', l: 'للبرنامج' }],
  cert: ['شهادة حضور', 'شهادة اجتياز', 'شهادة تميز'],
  // حقيبة تدريبية (برنامج تدريبي) أو حقيبة أنشطة
  category: [{ v: 'training', l: 'حقيبة تدريبية' }, { v: 'activity', l: 'حقيبة أنشطة' }]
};
export const CATEGORY_LABEL = { training: 'حقيبة تدريبية', activity: 'حقيبة أنشطة' };
export const OUT_TYPES = [
  { v: 'منتج مصنّع', tech: true }, { v: 'دائرة إلكترونية', tech: true }, { v: 'برنامج أو كود', tech: true }, { v: 'تصميم رقمي', tech: true },
  { v: 'عرض أو توثيق', tech: false }, { v: 'مهارة أو معرفة', tech: false }
];
export const isTech = (t) => !!(OUT_TYPES.find(o => o.v === t) || {}).tech;
export const STAFF = ['المدرب', 'المدرب المساعد', 'المتطوعون'];
export const READINESS = ['مكان التدريب', 'الأجهزة والأدوات', 'البرامج والحسابات', 'المواد والمستهلكات', 'الملفات الرقمية', 'المخرج النموذجي', 'السلامة', 'البدائل'];
export const ATTACH = [
  ['الاختبار القبلي', 'الأسئلة والدرجات ومفاتيح الإجابة وما يقيسه كل سؤال وربطه بالأهداف.'],
  ['الاختبار البعدي', 'الأسئلة والدرجات ومفاتيح الإجابة وما يقيسه كل سؤال وربطه بالأهداف.'],
  ['المحتوى العلمي التدريبي', 'بيانات الإعداد والإصدار والأهداف والمحتوى حسب الأيام والتطبيقات والصور والمصادر والاعتماد.'],
  ['العرض التقديمي', 'نسخة بصرية مختصرة ومتطابقة مع المحتوى العلمي وخطة التنفيذ.'],
  ['ملفات المخرجات التقنية', 'التصاميم والأكواد والتطبيقات وملفات التشغيل والتصنيع النهائية المجربة.'],
  ['دليل الطالب', 'التعريف بالبرنامج ورحلة المشارك والمخرجات والجدول والتقييم والتعليمات والسلامة.'],
  ['الدليل العلمي المرجعي للطالب', 'ملخص أهم المفاهيم والأوامر والقطع وخطوات إعادة التطبيق.'],
  ['نموذج تقييم التطبيقات والمخرجات', 'معايير تقييم التطبيقات وعمل المخرج وجودته وسلامته ومطابقته.'],
  ['استبانة رضا المستفيد', 'النموذج المستخدم لقياس رضا المشاركين عن المحتوى والمدرب والتنظيم والتجربة.'],
  ['نموذج المالية للحقيبة', 'احتياجات البرنامج وتكلفتها والموارد البشرية والضيافة — عند اعتماد طلب ورشة من الحقيبة (تحويلها إلى ورشة) يصدر لك نموذج مالية للورشة، فترسله لمسؤول إدارة المشاريع ثم المدير.'],
  ['نموذج التصميم الإعلامي للحقيبة', 'بيانات إعلان البرنامج ومحاوره وصوره — يُنشأ منه طلب التصميم تلقائيًا عند الاعتماد النهائي لنموذج المالية للورشة.']
];
export const ATTACH_DESC = Object.fromEntries(ATTACH);
// The attachment's content is online: a link the server verified opens for anyone.
export const attLinked = (a) => (Array.isArray(a?.links) ? a.links : []).some(l => l && l.ok);
export const CHECKS = [
  { t: 'جميع الحقول الأساسية مكتملة', g: ['fields'] },
  { t: 'الأهداف مفصّلة وكل هدف واحد وقابل للقياس — شرط للإرسال', g: ['objectives'] },
  { t: 'المخرجات موصوفة وصورها مرفقة', g: ['outputs'] },
  { t: 'كل هدف مرتبط بمخرج يثبته ونتيجة قابلة للقياس، وكل مخرج يقيس هدفًا', g: ['measures'] },
  { t: 'خطة الأيام مرتبطة بالأهداف والمخرجات', g: ['plan'] },
  { t: 'الوسائل التعليمية محددة وكل وسيلة مرتبطة بالأهداف التي تخدمها — شرط للإرسال', g: ['aids'] },
  { t: 'الاحتياجات محسوبة حسب عدد المشاركين', g: ['needs'] },
  { t: 'جميع الملفات مرفقة ومجربة', g: ['files'], manual: 'filesTested', ml: 'تمت تجربة جميع الملفات المرفقة' },
  { t: 'يمكن لمدرب متخصص تنفيذ البرنامج من الحقيبة مباشرة', g: [], manual: 'trainerReady', ml: 'أؤكد ذلك بعد مراجعة الحقيبة كاملة' }
];
export const SECTIONS = [
  { key: 'card', id: 's1', n: '1', t: 'بطاقة البرنامج' },
  { key: 'outputs', id: 's2', n: '2', t: 'المخرجات والتسليمات' },
  { key: 'plan', id: 's3', n: '3', t: 'خطة التنفيذ' },
  { key: 'resources', id: 's4', n: '4', t: 'الاحتياجات والموارد' },
  { key: 'attachments', id: 's5', n: '5', t: 'مرفقات الحقيبة' },
  { key: 'approval', id: 's6', n: '6', t: 'الاعتماد والشهادة' },
  { key: 'done', id: 's7', n: '7', t: 'اكتمال الحقيبة' }
];

// The default general objective of older kits (they had a flat list):
// a fixed id, so every normalize() of the same kit agrees.
export const FIRST_GOAL = 'g1';
export const MAKE = {
  // هدف عام, detailed into objectives (goalId → its general objective)
  goal: () => ({ id: uid(), text: '' }),
  objective: (goalId = '') => ({ id: uid(), text: '', goalId }),
  output: () => ({ id: uid(), name: '', type: '', desc: '', count: '', owner: '' }),
  // قياس الأهداف عبر المخرجات: one row per detailed objective — the
  // outputs that prove it, the result required and how it is proved
  // (syncKit keeps the rows in step with the objectives). Older kits had
  // rows per output (outputId, what) — shown apart until moved to an
  // objective.
  measure: (objectiveId = '') => ({ id: uid(), objectiveId, outputIds: [], result: '', proof: '', outputId: '', what: '' }),
  image: () => ({ id: uid(), outputId: '', fileId: '', name: '', caption: '' }),
  day: () => ({ id: uid(), learn: '', topics: '', objectives: [], outputs: [], execution: '', verify: '' }),
  // الوسائل التعليمية وأساليب التقديم (teachingAids.js): its kind from the
  // catalogue, an optional specific name, how and when it is used, and the
  // objectives it serves — checked after each workshop.
  aid: () => ({ id: uid(), kind: '', name: '', use: '', objectives: [] }),
  staff: () => ({ id: uid(), role: '', fixed: false, count: '', expertise: '', tasks: '' }),
  need: () => ({ id: uid(), item: '', specs: '', unit: '', qty: '', basis: 'person', notes: '' })
};

export const blankState = () => ({
  v: 1,
  card: {
    name: '', marketingName: '', category: 'training', description: '', type: '', level: '', sublevel: '', practical: '', delivery: '', language: '', primaryDomain: '', supportDomains: [], tools: [],
    goals: [{ id: FIRST_GOAL, text: '' }], objectives: [MAKE.objective(FIRST_GOAL), MAKE.objective(FIRST_GOAL)], target: '', ageMin: '', ageMax: '', partMin: '', partMax: '', partNote: '', groupSize: '', groupNote: '', prereq: '', days: '', hours: '',
    author: '', version: '', versionDate: '', costPerson: '', costGroup: '', costNote: '', setup: '', other: '',
    // «امتداد الأيام» (optional): other day counts the kit can run over, and why.
    flexDays: { enabled: false, options: [], note: '' }
  },
  // «منتج نهائي بأشكال مختلفة» (optional): same content, the final product
  // differs only in its look (shape / colours) — with a design of each look.
  variants: { enabled: false, note: '', designs: [] },
  outputs: [MAKE.output()],
  measures: [],
  images: [],
  plan: [MAKE.day()],
  aids: [],
  staff: STAFF.map(r => ({ ...MAKE.staff(), role: r, fixed: true })),
  needs: [MAKE.need()],
  readiness: READINESS.map(l => ({ label: l, prepare: '', lead: '' })),
  // links: content hosted online — { id, url, title, ok, status, checkedAt }
  // (checked by the server; a verified link counts as the attachment).
  attachments: ATTACH.map(a => ({ label: a[0], files: [], links: [], note: '' })),
  cert: { type: '', criteria: '' },
  manual: { filesTested: false, trainerReady: false },
  forms: blankForms()
});

// Fill in anything missing (older drafts, partial data) without losing values.
export const normalize = (d) => {
  const b = blankState();
  if (!d || typeof d !== 'object' || !d.card) return b;
  const s = { ...b, ...d };
  s.card = { ...b.card, ...d.card };
  s.card.flexDays = { ...b.card.flexDays, ...(d.card.flexDays || {}) };
  if (!Array.isArray(s.card.flexDays.options)) s.card.flexDays.options = [];
  s.variants = { ...b.variants, ...(d.variants || {}) };
  if (!Array.isArray(s.variants.designs)) s.variants.designs = [];
  s.cert = { ...b.cert, ...(d.cert || {}) };
  s.manual = { ...b.manual, ...(d.manual || {}) };
  ['supportDomains', 'tools'].forEach(k => { if (!Array.isArray(s.card[k])) s.card[k] = []; });
  const list = (arr, make, fallback) => (Array.isArray(arr) ? arr.map(x => ({ ...make(), ...x })) : fallback);
  // General objectives; each detailed objective belongs to one (older
  // kits: all under the first, whose text the author still has to write).
  // Kept in goal order so the codes ه1، ه2… run through the groups.
  s.card.goals = list(d.card.goals, MAKE.goal, []);
  if (!s.card.goals.length) s.card.goals = [{ id: FIRST_GOAL, text: '' }];
  const goalIds = new Set(s.card.goals.map(g => g.id));
  const objs = list(d.card.objectives, MAKE.objective, b.card.objectives)
    .map(o => (goalIds.has(o.goalId) ? o : { ...o, goalId: s.card.goals[0].id }));
  s.card.objectives = s.card.goals.flatMap(g => objs.filter(o => o.goalId === g.id));
  if (!s.card.objectives.length) s.card.objectives = [MAKE.objective(s.card.goals[0].id)];
  if (!s.card.category) s.card.category = 'training';
  s.outputs = list(d.outputs, MAKE.output, b.outputs);
  s.measures = list(d.measures, MAKE.measure, []);
  s.measures.forEach(m => {
    if (!Array.isArray(m.outputIds)) m.outputIds = [];
    if (m.objectiveId && !m.outputIds.length && m.outputId) m.outputIds = [m.outputId];
  });
  s.images = list(d.images, MAKE.image, []).filter(x => x.fileId);
  s.plan = list(d.plan, MAKE.day, b.plan);
  s.plan.forEach(p => { if (!Array.isArray(p.objectives)) p.objectives = []; if (!Array.isArray(p.outputs)) p.outputs = []; });
  s.aids = list(d.aids, MAKE.aid, []);
  s.aids.forEach(a => { if (!Array.isArray(a.objectives)) a.objectives = []; });
  s.staff = list(d.staff, MAKE.staff, b.staff);
  s.needs = list(d.needs, MAKE.need, b.needs);
  const byLabel = (arr, lbl) => (Array.isArray(arr) ? arr : []).find(r => r && r.label === lbl) || {};
  s.readiness = b.readiness.map(r => ({ ...r, ...byLabel(d.readiness, r.label) }));
  s.attachments = b.attachments.map(r => {
    const x = { ...r, ...byLabel(d.attachments, r.label) };
    if (!Array.isArray(x.files)) x.files = [];
    x.links = (Array.isArray(x.links) ? x.links : []).filter(l => l && l.url).map(l => ({ ...l, id: l.id || uid() }));
    return x;
  });
  s.forms = normalizeForms(d.forms, s);
  return syncKit(s);
};

// Kept in step on every change (the editor's update) and on load:
//   • one measurement row per detailed objective, in objective order,
//     then the older per-output rows that still hold something;
//   • links only to outputs that exist;
//   • the media form's axes = the general objectives (goalAxes).
export const syncKit = (s) => {
  const rows = Array.isArray(s.measures) ? s.measures : [];
  const byObj = new Map(rows.filter(m => m && m.objectiveId).map(m => [m.objectiveId, m]));
  const legacy = rows.filter(m => m && !m.objectiveId && (has(m.what) || has(m.result) || has(m.proof)));
  const outIds = new Set(s.outputs.map(o => o.id));
  s.measures = [...s.card.objectives.map(o => byObj.get(o.id) || MAKE.measure(o.id)), ...legacy];
  s.measures.forEach(m => { m.outputIds = (Array.isArray(m.outputIds) ? m.outputIds : []).filter(x => outIds.has(x)); });
  const objIds = new Set(s.card.objectives.map(o => o.id));
  (Array.isArray(s.aids) ? s.aids : []).forEach(a => { a.objectives = (Array.isArray(a.objectives) ? a.objectives : []).filter(x => objIds.has(x)); });
  if (s.forms && s.forms.media) s.forms.media.axes = goalAxes(s.card, s.forms.media.axes);
  return s;
};
export const measureOf = (s, objectiveId) => s.measures.find(m => m.objectiveId === objectiveId) || null;

// Derived numbers used by the editor and its checks.
export const derive = (s) => {
  const c = s.card;
  const d = num(c.days); const h = num(c.hours); const pmin = num(c.partMin); const pmax = num(c.partMax); const gs = num(c.groupSize);
  const groups = (p) => (gs && p ? Math.ceil(p / gs) : null);
  const cp = num(c.costPerson) || 0; const cg = num(c.costGroup) || 0;
  const cost = (p) => (p == null || (cg && !gs) ? null : cp * p + cg * (groups(p) || 0));
  const gmax = groups(pmax);
  const needTotal = (x) => {
    const q = num(x.qty);
    if (q == null) return null;
    if (x.basis === 'fixed') return q;
    if (x.basis === 'group') return gmax != null ? q * gmax : null;
    return pmax != null ? q * pmax : null;
  };
  return { d, h, pmin, pmax, gs, groups, cp, cg, cost, gmax, needTotal };
};

// Completeness + traceability — the template's checks. Each issue knows
// the field (target id) it points to.
export const analyze = (s) => {
  const c = s.card; const sec = {}; const issues = [];
  const chk = (k, ok, text, target, group) => {
    const x = sec[k] || (sec[k] = { done: 0, total: 0 });
    x.total++;
    if (ok) x.done++; else issues.push({ sec: k, text, target, group });
  };
  [['name', 'المسمى العلمي للبرنامج'], ['marketingName', 'المسمى التسويقي'], ['description', 'وصف البرنامج التدريبي'], ['type', 'نوع البرنامج'], ['level', 'المستوى'], ['practical', 'نوع التطبيق العملي'],
    ['delivery', 'آلية تقديم البرنامج'], ['language', 'لغة البرنامج'], ['primaryDomain', 'المجال الأساسي'], ['tools', 'الأجهزة والبرامج'], ['target', 'الفئة المستهدفة'],
    ['ageMin', 'الحد الأدنى للعمر'], ['ageMax', 'الحد الأعلى للعمر'], ['partMin', 'الحد الأدنى للمشاركين'], ['partMax', 'الحد الأعلى للمشاركين'],
    ['days', 'عدد أيام البرنامج'], ['hours', 'الساعات اليومية'], ['prereq', 'شروط الالتحاق'], ['author', 'مُعدّ المحتوى العلمي'], ['version', 'رقم الإصدار']]
    .forEach(f => chk('card', has(c[f[0]]), `أكمل حقل «${f[1]}»`, idOf(`card.${f[0]}`), 'fields'));
  // Objectives: a written general objective with at least two detailed
  // ones, each a single measurable behaviour (objectiveCheck.js) — the
  // same check refuses the kit on the server.
  const oc = checkKitObjectives(c);
  if (!oc.blocking.length) chk('card', c.objectives.some(o => has(o.text)), 'اكتب هدفًا واحدًا على الأقل للبرنامج', idOf('card.objectives.0.text'), 'fields');
  oc.blocking.forEach(b => {
    const gi = c.goals.findIndex(g => g.id === b.id);
    const oi = c.objectives.findIndex(o => o.id === b.id);
    chk('card', false, b.msg, b.kind === 'goal' ? idOf(`card.goals.${gi}.text`) : idOf(`card.objectives.${oi}.text`), 'objectives');
  });
  chk('card', has(c.costPerson) || has(c.costGroup), 'حدد تكلفة المستهلكات للمشارك أو للمجموعة', idOf('card.costPerson'), 'fields');
  if (c.practical && c.practical !== 'فردي') chk('card', has(c.groupSize), 'حدد عدد المشاركين في كل مجموعة', idOf('card.groupSize'), 'fields');
  if (num(c.ageMin) != null && num(c.ageMax) != null && num(c.ageMin) > num(c.ageMax)) chk('card', false, 'الحد الأدنى للعمر أكبر من الحد الأعلى', idOf('card.ageMin'), 'fields');
  if (num(c.partMin) != null && num(c.partMax) != null && num(c.partMin) > num(c.partMax)) chk('card', false, 'الحد الأدنى للمشاركين أكبر من الحد الأعلى', idOf('card.partMin'), 'fields');

  chk('outputs', s.outputs.length > 0, 'أضف مخرجًا واحدًا على الأقل', 'tk-list-outputs', 'outputs');
  s.outputs.forEach((o, i) => {
    const code = `م${i + 1}`;
    const miss = [['name', 'الاسم'], ['type', 'النوع'], ['count', 'العدد'], ['owner', 'الملكية'], ['desc', 'الوصف']].filter(f => !has(o[f[0]]));
    chk('outputs', !miss.length, `المخرج ${code}: أكمل ${miss.map(f => f[1]).join('، ')}`, idOf(`outputs.${i}.${miss[0] ? miss[0][0] : 'name'}`), 'outputs');
    if (isTech(o.type)) chk('outputs', s.images.some(im => im.outputId === o.id), `المخرج ${code} تقني ويحتاج صورة مرجعية`, 'tk-list-images', 'outputs');
  });
  // Measuring the objectives through the outputs: every objective proved
  // by an output with a measurable result, every output measuring one.
  c.objectives.forEach((o, i) => {
    if (!has(o.text)) return;
    const mi = s.measures.findIndex(m => m.objectiveId === o.id);
    const m = s.measures[mi] || {};
    const miss = [[!(m.outputIds || []).length, 'المخرج الذي يثبته', 'outputIds'], [!has(m.result), 'النتيجة المطلوبة', 'result'], [!has(m.proof), 'كيف نثبت تحققه', 'proof']].filter(x => x[0]);
    chk('outputs', !miss.length, `الهدف ه${i + 1}: حدد ${miss.map(x => x[1]).join('، ')}`, miss.length && mi >= 0 ? idOf(`measures.${mi}.${miss[0][2]}`) : 'tk-list-measures', 'measures');
  });
  s.outputs.forEach((o, i) => chk('outputs', s.measures.some(m => m.objectiveId && m.outputIds.includes(o.id)), `المخرج م${i + 1} لا يقيس أي هدف — اربطه بهدف في «قياس الأهداف عبر المخرجات»`, 'tk-list-measures', 'measures'));
  s.images.forEach((im, i) => { if (!im.outputId) chk('outputs', false, `حدد رقم المخرج للصورة ${i + 1}`, idOf(`images.${i}.outputId`), 'outputs'); });

  const d = num(c.days);
  chk('plan', s.plan.length > 0, 'أضف يومًا واحدًا على الأقل إلى الخطة', 'tk-list-plan', 'plan');
  if (d && s.plan.length) chk('plan', s.plan.length === d, `خطة التنفيذ تضم ${ar(s.plan.length, DAYS)} ومدة البرنامج ${ar(d, DAYS)}`, 'tk-list-plan', 'plan');
  s.plan.forEach((p, i) => {
    const miss = [['learn', 'ماذا سنتعلم'], ['topics', 'المحاور'], ['execution', 'التنفيذ والمدة'], ['verify', 'التحقق']].filter(f => !has(p[f[0]]));
    chk('plan', !miss.length, `اليوم ${i + 1}: أكمل ${miss.map(f => f[1]).join('، ')}`, idOf(`plan.${i}.${miss[0] ? miss[0][0] : 'learn'}`), 'plan');
    chk('plan', p.objectives.length > 0, `اليوم ${i + 1} غير مرتبط بأي هدف`, `tk-day-${p.id}`, 'plan');
    chk('plan', p.outputs.length > 0, `اليوم ${i + 1} غير مرتبط بأي مخرج`, `tk-day-${p.id}`, 'plan');
  });
  c.objectives.forEach((o, i) => { if (has(o.text)) chk('plan', s.plan.some(p => p.objectives.includes(o.id)), `الهدف ه${i + 1} لا يغطيه أي يوم في الخطة`, 'tk-list-plan', 'plan'); });
  s.outputs.forEach((o, i) => chk('plan', s.plan.some(p => p.outputs.includes(o.id)), `المخرج م${i + 1} لا يُنفَّذ في أي يوم`, 'tk-list-plan', 'plan'));
  // Teaching aids: at least MIN_AIDS, each with its kind, how it is used
  // and the objectives it serves.
  chk('plan', s.aids.length >= MIN_AIDS, 'حدد وسيلتين تعليميتين على الأقل — ما الذي ستستخدمه في تقديم الحقيبة؟', 'tk-list-aids', 'aids');
  s.aids.forEach((a, i) => {
    const miss = [[!has(a.kind), 'نوع الوسيلة', 'kind'], [a.kind === OTHER_KIND && !has(a.name), 'اسم الوسيلة', 'name'], [!has(a.use), 'كيف ومتى تُستخدم', 'use']].filter(x => x[0]);
    chk('plan', !miss.length, `الوسيلة و${i + 1}: حدد ${miss.map(x => x[1]).join('، ')}`, idOf(`aids.${i}.${miss[0] ? miss[0][2] : 'kind'}`), 'aids');
    chk('plan', a.objectives.length > 0, `الوسيلة و${i + 1}${has(a.kind) ? ` (${aidTitle(a)})` : ''}: اختر الأهداف التي تخدمها`, `tk-aid-${a.id}`, 'aids');
  });

  const tr = s.staff[0];
  if (tr) chk('resources', has(tr.count) && has(tr.expertise) && has(tr.tasks), 'أكمل بيانات المدرب: العدد والخبرة والمهام', idOf('staff.0.count'), 'resources');
  s.staff.forEach((x, i) => { if (i > 0 && num(x.count) > 0) chk('resources', has(x.expertise) && has(x.tasks), `أكمل خبرة ومهام «${x.role || 'الدور'}»`, idOf(`staff.${i}.expertise`), 'resources'); });
  chk('resources', num(c.partMax) != null, 'حدد الحد الأعلى للمشاركين لحساب الكميات الإجمالية', idOf('card.partMax'), 'needs');
  chk('resources', s.needs.some(x => has(x.item)), 'أضف احتياجًا ماديًا أو تقنيًا واحدًا على الأقل', 'tk-list-needs', 'needs');
  s.needs.forEach((x, i) => {
    if (has(x.item)) chk('resources', has(x.unit) && has(x.qty), `الاحتياج «${x.item}»: حدد الوحدة والكمية`, idOf(`needs.${i}.${has(x.unit) ? 'qty' : 'unit'}`), 'needs');
    if (has(x.item) && x.basis === 'group' && !has(c.groupSize)) chk('resources', false, `الاحتياج «${x.item}» محسوب للمجموعة، فحدد حجم المجموعة`, idOf('card.groupSize'), 'needs');
  });
  s.readiness.forEach((r, i) => chk('resources', has(r.prepare) && has(r.lead), `بند الجاهزية «${r.label}»: حدد ما يجب تجهيزه والمدة`, idOf(`readiness.${i}.${has(r.prepare) ? 'lead' : 'prepare'}`), 'resources'));

  // An attachment with a form counts once, done when its form passes its
  // own checks; the issue opens the form at its first missing field. Its
  // content may be online instead: a verified link counts as the attachment
  // (not for the finance / media forms — the system uses their data).
  s.attachments.forEach((a, i) => {
    const key = FORM_OF[a.label];
    const online = attLinked(a);
    if (!key) { chk('attachments', a.files.length > 0 || online, `أرفق ملف «${a.label}» أو رابطه الأونلاين`, `tk-att-${i}`, 'files'); return; }
    if (online && !EXT_FORMS.includes(key)) { chk('attachments', true, '', `tk-att-${i}`, 'files'); return; }
    const r = analyzeForm(key, s);
    const text = !r.issues.length ? '' : r.started
      ? `«${a.label}»: ${ar(r.issues.length, NOTES)} — ${r.issues[0].text}`
      : `عبّئ نموذج «${a.label}»`;
    chk('attachments', !r.issues.length, text, r.issues.length ? `form:${key}:${r.issues[0].target}` : `tk-att-${i}`, 'files');
  });

  chk('approval', has(s.cert.type), 'حدد نوع الشهادة', idOf('cert.type'), 'approval');
  chk('approval', has(s.cert.criteria), 'اكتب معايير استحقاق الشهادة', idOf('cert.criteria'), 'approval');

  let done = 0; let total = 0;
  Object.keys(sec).forEach(k => { done += sec[k].done; total += sec[k].total; });
  return { sec, issues, pct: total ? Math.floor((done / total) * 100) : 0 };
};

// ─────────────── Change comparison (edit history) ───────────────

const short = (v) => {
  if (Array.isArray(v)) return v.join('، ');
  if (typeof v === 'boolean') return v ? 'نعم' : 'لا';
  return String(v == null ? '' : v);
};

// Every field of a kit as [key, label, value], keyed by item ids so a
// moved or removed item reads as such.
export const flatten = (raw) => {
  const s = normalize(raw);
  const out = [];
  const put = (key, label, value) => out.push([key, label, short(value)]);
  const c = s.card;
  const CARD = {
    name: 'المسمى العلمي', marketingName: 'المسمى التسويقي', category: 'نوع الحقيبة', description: 'وصف البرنامج', type: 'نوع البرنامج', level: 'المستوى', sublevel: 'رقم المستوى', practical: 'نوع التطبيق العملي',
    delivery: 'آلية التقديم', language: 'لغة البرنامج', primaryDomain: 'المجال الأساسي', supportDomains: 'المجالات المساندة', tools: 'الأجهزة والبرامج',
    target: 'الفئة المستهدفة', ageMin: 'الحد الأدنى للعمر', ageMax: 'الحد الأعلى للعمر', partMin: 'الحد الأدنى للمشاركين', partMax: 'الحد الأعلى للمشاركين',
    partNote: 'توزيع المشاركين', groupSize: 'حجم المجموعة', groupNote: 'تفاصيل تقسيم المشاركين', prereq: 'شروط الالتحاق', days: 'عدد الأيام', hours: 'الساعات اليومية', author: 'مُعدّ المحتوى',
    version: 'رقم الإصدار', versionDate: 'تاريخ التحديث', costPerson: 'التكلفة لكل مشارك', costGroup: 'التكلفة لكل مجموعة', costNote: 'تفاصيل التكلفة', setup: 'التكلفة التأسيسية', other: 'اعتبارات أخرى'
  };
  Object.entries(CARD).forEach(([k, l]) => put(`card.${k}`, `بطاقة البرنامج › ${l}`, k === 'category' ? (CATEGORY_LABEL[c[k]] || c[k]) : c[k]));
  // The optional extras: «امتداد الأيام» and «منتج نهائي بأشكال مختلفة».
  put('card.flexDays', 'بطاقة البرنامج › امتداد الأيام', c.flexDays?.enabled ? `${(c.flexDays.options || []).join(' أو ')} أيام${c.flexDays.note ? ` — ${c.flexDays.note}` : ''}` : '');
  put('variants', 'المخرجات › الأشكال النهائية للمنتج', s.variants?.enabled ? `${(s.variants.designs || []).length} تصاميم${s.variants.note ? ` — ${s.variants.note}` : ''}${(s.variants.designs || []).map(x => x.caption).filter(Boolean).length ? ` (${(s.variants.designs || []).map(x => x.caption).filter(Boolean).join('، ')})` : ''}` : '');
  c.goals.forEach((g, i) => put(`goal.${g.id}`, `الأهداف › الهدف العام ${i + 1}`, g.text));
  c.objectives.forEach((o, i) => {
    const gi = c.goals.findIndex(g => g.id === o.goalId);
    put(`obj.${o.id}`, `الأهداف › ه${i + 1}`, o.text);
    if (c.goals.length > 1) put(`obj.${o.id}.goal`, `الأهداف › ه${i + 1} › الهدف العام`, gi < 0 ? '' : `الهدف العام ${gi + 1}`);
  });
  const outCode = (id) => { const i = s.outputs.findIndex(o => o.id === id); return i < 0 ? '—' : `م${i + 1}`; };
  const objCode = (id) => { const i = c.objectives.findIndex(o => o.id === id); return i < 0 ? '—' : `ه${i + 1}`; };
  const OUT = { name: 'الاسم', type: 'النوع', count: 'العدد', owner: 'الملكية', desc: 'الوصف' };
  s.outputs.forEach((o, i) => Object.entries(OUT).forEach(([k, l]) => put(`out.${o.id}.${k}`, `المخرجات › م${i + 1} › ${l}`, o[k])));
  const MS = { what: 'ما الذي سنقيسه', result: 'النتيجة المطلوبة', proof: 'كيف نثبت تحققها' };
  s.measures.forEach((m, i) => {
    if (m.objectiveId) {
      const code = objCode(m.objectiveId);
      put(`ms.${m.id}.outs`, `قياس الأهداف › ${code} › المخرجات`, m.outputIds.map(outCode));
      put(`ms.${m.id}.result`, `قياس الأهداف › ${code} › النتيجة المطلوبة`, m.result);
      put(`ms.${m.id}.proof`, `قياس الأهداف › ${code} › كيف نثبت تحققه`, m.proof);
      return;
    }
    put(`ms.${m.id}.out`, `قياس المخرجات › معيار ${i + 1} › المخرج`, outCode(m.outputId));
    Object.entries(MS).forEach(([k, l]) => put(`ms.${m.id}.${k}`, `قياس المخرجات › معيار ${i + 1} › ${l}`, m[k]));
  });
  s.images.forEach((im, i) => put(`img.${im.id}`, `الصور المرجعية › صورة ${i + 1}`, `${outCode(im.outputId)} ${im.name || ''} ${im.caption || ''}`.trim()));
  const DAY = { learn: 'ماذا سنتعلم', topics: 'المحاور', execution: 'التنفيذ والمدة', verify: 'التحقق' };
  s.plan.forEach((p, i) => {
    Object.entries(DAY).forEach(([k, l]) => put(`day.${p.id}.${k}`, `خطة التنفيذ › اليوم ${i + 1} › ${l}`, p[k]));
    put(`day.${p.id}.obj`, `خطة التنفيذ › اليوم ${i + 1} › الأهداف المرتبطة`, p.objectives.map(objCode));
    put(`day.${p.id}.out`, `خطة التنفيذ › اليوم ${i + 1} › المخرجات المرتبطة`, p.outputs.map(outCode));
  });
  s.aids.forEach((a, i) => {
    put(`aid.${a.id}`, `الوسائل التعليمية › و${i + 1}`, [aidTitle(a), has(a.name) && a.name !== a.kind ? a.kind : ''].filter(has).join(' — '));
    put(`aid.${a.id}.use`, `الوسائل التعليمية › و${i + 1} › كيف ومتى تُستخدم`, a.use);
    put(`aid.${a.id}.obj`, `الوسائل التعليمية › و${i + 1} › الأهداف`, a.objectives.map(objCode));
  });
  s.staff.forEach((x) => ['count', 'expertise', 'tasks'].forEach(k => put(`staff.${x.id}.${k}`, `الموارد البشرية › ${x.role || 'دور'} › ${{ count: 'العدد', expertise: 'الخبرة', tasks: 'المهام' }[k]}`, x[k])));
  const ND = { item: 'الاحتياج', specs: 'المواصفات', unit: 'الوحدة', qty: 'الكمية', basis: 'أساس الحساب', notes: 'ملاحظات' };
  s.needs.forEach((x, i) => Object.entries(ND).forEach(([k, l]) => put(`need.${x.id}.${k}`, `الاحتياجات › ${x.item || `بند ${i + 1}`} › ${l}`, k === 'basis' ? ({ person: 'للفرد', group: 'للمجموعة', fixed: 'للبرنامج' }[x[k]] || x[k]) : x[k])));
  s.readiness.forEach(r => { put(`ready.${r.label}.p`, `الجاهزية › ${r.label} › ما يجب تجهيزه`, r.prepare); put(`ready.${r.label}.l`, `الجاهزية › ${r.label} › المدة`, r.lead); });
  s.attachments.forEach(a => { put(`att.${a.label}.files`, `المرفقات › ${a.label} › الملفات`, a.files.map(f => f.name)); put(`att.${a.label}.links`, `المرفقات › ${a.label} › الروابط`, (a.links || []).map(l => l.url)); put(`att.${a.label}.note`, `المرفقات › ${a.label} › ملاحظة`, a.note); });
  put('cert.type', 'الشهادة › النوع', s.cert.type);
  put('cert.criteria', 'الشهادة › معايير الاستحقاق', s.cert.criteria);
  flattenForms(s, put);
  put('manual.filesTested', 'الاكتمال › تمت تجربة الملفات', s.manual.filesTested);
  put('manual.trainerReady', 'الاكتمال › جاهزة للتنفيذ من مدرب متخصص', s.manual.trainerReady);
  return out;
};

// What changed between two versions: [{ label, before, after, kind }]
export const diffData = (prev, next) => {
  const a = new Map(flatten(prev).map(([k, l, v]) => [k, { l, v }]));
  const b = flatten(next);
  const seen = new Set();
  const changes = [];
  b.forEach(([k, l, v]) => {
    seen.add(k);
    const old = a.get(k);
    if (!old) { if (v.trim()) changes.push({ label: l, before: '', after: v, kind: 'added' }); return; }
    if (old.v !== v) changes.push({ label: l, before: old.v, after: v, kind: old.v.trim() ? (v.trim() ? 'changed' : 'removed') : 'added' });
  });
  a.forEach((o, k) => { if (!seen.has(k) && o.v.trim()) changes.push({ label: o.l, before: o.v, after: '', kind: 'removed' }); });
  return changes;
};

// ─────────────── Workflow labels ───────────────

// TK-002, or TK-002.3 for the third level of kit 2. Takes the kit (its
// `label` from the server, or kitNumber / number + levelNo / groupNumber)
// or just a number.
const padKitNo = (n) => (n == null || n === '' ? 'TK-—' : `TK-${String(n).padStart(3, '0')}`);
export const fmtKitNo = (x) => {
  if (x && typeof x === 'object') {
    if (x.label) return x.label;
    const own = x.kitNumber != null ? x.kitNumber : x.number;
    if (!x.levelNo) return padKitNo(own);
    return `${padKitNo(x.groupNumber != null ? x.groupNumber : own)}.${x.levelNo}`;
  }
  return padKitNo(x);
};

// ── Levels (مستويات الحقيبة) — each level is a kit of its own under the first ──
export const LEVEL_TOPICS = [
  { v: 'design', l: 'التصميم', icon: '✏️' },
  { v: 'fabrication', l: 'التصنيع', icon: '🛠' },
  { v: 'programming', l: 'البرمجة', icon: '💻' },
  { v: 'calculations', l: 'الحسابات', icon: '🧮' },
  { v: 'soldering', l: 'التلحيم', icon: '🔥' },
  { v: 'electronics', l: 'الإلكترونيات', icon: '🔌' },
  { v: 'other', l: 'أخرى', icon: '•' }
];
export const levelTopicText = (k) => (k?.levelName || LEVEL_TOPICS.find(t => t.v === k?.levelTopic)?.l || '');
export const levelText = (k) => (k?.levelNo ? `المستوى ${k.levelNo}${levelTopicText(k) ? ` · ${levelTopicText(k)}` : ''}` : '');

// m = masculine noun (طلب) — the labels agree with it.
export const statusOf = (kit, m = false) => {
  switch (kit?.status) {
    case 'pm_review': return { label: 'لدى مسؤول إدارة المشاريع', tone: 'amber' };
    case 'manager_review': return { label: 'لدى المدير للاعتماد', tone: 'cyan' };
    // «سحب الاعتماد»: an approved kit sent back by the manager for changes.
    case 'returned': if (kit.withdrawal && !kit.withdrawal.resentAt) return { label: 'سُحب الاعتماد — للتعديل', tone: 'red' };
      return { label: kit.returnedBy === 'manager' ? (m ? 'أعاده المدير للتعديل' : 'أعادها المدير للتعديل') : (m ? 'معاد للتعديل' : 'معادة للتعديل'), tone: 'red' };
    case 'approved': return { label: m ? 'معتمد' : 'معتمدة', tone: 'mint' };
    default: return { label: 'مسودة', tone: 'muted' };
  }
};

export const fmtDateTime = (v) => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
};
export const fmtDay = (v) => {
  if (!v) return '';
  const d = new Date(String(v).length <= 10 ? `${v}T12:00:00` : v);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
};
export const humanSize = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`);
