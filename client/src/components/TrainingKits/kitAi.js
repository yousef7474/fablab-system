// AI help in the kit editor (server: controllers/kitAiController.js).
// The browser sends what it already has — the section JSON, a compact copy
// of the kit and the allowed values from kitModel — and merges the answer
// into EMPTY fields only (fillBlanks), after the employee previews it.
import { normalize, blankState, OPT, OUT_TYPES, uid, has } from './kitModel';
import { FORM_META, MAKE_F, Q_TYPES, SURVEY_METHODS, techOutputs } from './kitForms';

const clone = (x) => (typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x)));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ─────────────── Network ───────────────

export const aiStatus = async (api) => {
  try { return !!(await api.get('/training-kits/ai/status')).data?.enabled; } catch { return false; }
};

/** Starts an AI job for the kit and waits for it (polling). */
export const runAi = async (api, kitId, payload, { signal } = {}) => {
  const { data } = await api.post(`/training-kits/mine/${kitId}/ai`, payload);
  const started = Date.now();
  while (Date.now() - started < 6 * 60 * 1000) {
    await sleep(2000);
    if (signal?.aborted) throw new Error('aborted');
    const { data: j } = await api.get(`/training-kits/ai/jobs/${data.jobId}`);
    if (j.status === 'done') return j.result;
    if (j.status === 'error') { const e = new Error('ai'); e.response = { data: { messageAr: j.messageAr } }; throw e; }
  }
  const e = new Error('timeout'); e.response = { data: { messageAr: 'استغرق الذكاء الاصطناعي وقتًا أطول من المتوقع — حاول مرة أخرى' } }; throw e;
};

// ─────────────── What the AI is told ───────────────

export const ENUMS = {
  'card.type': OPT.type,
  'card.level': OPT.level,
  'card.practical': OPT.practical,
  'card.delivery': OPT.delivery,
  'card.language': OPT.language,
  'outputs[].type': OUT_TYPES.map(o => o.v),
  'outputs[].owner': OPT.owner,
  'needs[].basis': { person: 'الكمية لكل مشارك', group: 'الكمية لكل مجموعة', fixed: 'كمية ثابتة للبرنامج كله' },
  'cert.type': OPT.cert,
  'questions[].type': Object.fromEntries(Q_TYPES.map(t => [t.v, t.l])),
  'survey.method': SURVEY_METHODS,
  'readiness[].lead': 'مدة قبل التنفيذ مثل: يوم واحد، يومان، 3 أيام، أسبوع'
};

// File references never go to the AI and are never taken from it.
const FILE_KEYS = new Set(['images', 'imageFileId', 'fileId', 'files', 'quotes']);
const stripFiles = (v) => {
  if (Array.isArray(v)) return v.map(stripFiles);
  if (!v || typeof v !== 'object') return v;
  const o = {};
  Object.entries(v).forEach(([k, x]) => { if (!FILE_KEYS.has(k)) o[k] = stripFiles(x); });
  return o;
};

/** The kit as context: everything but files, approvals and the finance / media forms. */
export const kitContext = (s) => {
  const c = clone(s);
  ['attachments', 'images', 'manual', 'example', 'v'].forEach(k => delete c[k]);
  if (c.forms) { delete c.forms.finance; delete c.forms.media; }
  c.codes = {
    objectives: s.card.objectives.map((o, i) => ({ id: o.id, code: `ه${i + 1}` })),
    outputs: s.outputs.map((o, i) => ({ id: o.id, code: `م${i + 1}`, name: o.name })),
    planDays: s.plan.map((d, i) => ({ id: d.id, day: i + 1 }))
  };
  return stripFiles(c);
};

// Forms keyed by plan-day / output ids get an entry for every day/output,
// so the AI sees (and fills) each one.
const formSkeleton = (key, s) => {
  const f = clone(s.forms[key]);
  if (key === 'content') {
    s.plan.forEach(d => { f.days[d.id] = { ...MAKE_F.contentDay(), ...(f.days[d.id] || {}) }; });
    techOutputs(s).forEach(o => { f.outputs[o.id] = { criteria: '', ...(f.outputs[o.id] || {}) }; });
  }
  if (key === 'guide') s.plan.forEach(d => { f.journey[d.id] = { ...MAKE_F.journeyDay(), ...(f.journey[d.id] || {}) }; });
  return stripFiles(f);
};

const KIT_SECTIONS = {
  card: { label: 'بطاقة البرنامج', get: (s) => ({ card: s.card }), hint: 'عدد أيام البرنامج card.days والساعات اليومية card.hours أرقام. الأهداف: هدف عام أو اثنان في card.goals ({id, text})، ولكل هدف عام هدفان تفصيليان أو أكثر في card.objectives ({id, text, goalId} حيث goalId معرّف الهدف العام). كل هدف تفصيلي سلوك واحد قابل للقياس: «أن + فعل واحد يمكن ملاحظته + المحتوى + معيار الأداء» — بلا «و» تربط فعلين، وبلا أفعال مثل يفهم/يعرف/يتعرف/يكتسب، وبلا موضوعات عامة مثل السلامة أو التعليم وحدها، وليس خطوة تصنيع (يقص/يطبع/يلصق/يجمّع/يركّب القطع) ولا تصنيع منتج (يصنع/ينتج) — بل المهارة أو القرار وراءها. الأهداف العامة تصبح محاور الإعلان، فاكتبها جملًا واضحة. المسمى التسويقي card.marketingName لا تملأه (يختاره الموظف من اقتراحات خاصة).' },
  outputs: { label: 'المخرجات وقياس الأهداف عبرها', get: (s) => ({ outputs: s.outputs, measures: s.measures }), hint: 'measures صف لكل هدف تفصيلي (objectiveId معرّف الهدف — لا تضف صفوفًا ولا تحذفها ولا تغيّر objectiveId): املأ outputIds بمعرّفات المخرجات التي تثبت تحقق الهدف، وresult النتيجة المطلوبة القابلة للقياس، وproof كيف نثبت تحققه. كل مخرج يجب أن يظهر في outputIds لهدف واحد على الأقل. اترك outputId و what فارغين.' },
  plan: { label: 'خطة التنفيذ', get: (s) => ({ plan: s.plan }), hint: 'عدد أيام الخطة يساوي card.days. اربط كل يوم بأهداف (objectives: معرّفات الأهداف) ومخرجات (outputs: معرّفات المخرجات) بحيث يغطي كل هدف وكل مخرج يومًا واحدًا على الأقل.' },
  resources: { label: 'الاحتياجات والموارد', get: (s) => ({ staff: s.staff, needs: s.needs, readiness: s.readiness }), hint: 'الاحتياجات المادية والتقنية بالكميات حسب أساس الحساب basis. بنود الجاهزية ثابتة: املأ prepare و lead لكل بند.' },
  approval: { label: 'الشهادة', get: (s) => ({ cert: s.cert }) }
};
const FORM_HINTS = {
  preTest: 'اكتب 6 – 10 أسئلة تقيس أهداف البرنامج (objectiveId معرّف الهدف)، لكل سؤال درجة وما يقيسه. في الاختيار من متعدد 4 خيارات لكل منها id، وcorrect هو id الصحيح.',
  postTest: 'اكتب 6 – 10 أسئلة تقيس أهداف البرنامج بعد التدريب (objectiveId معرّف الهدف). في الاختيار من متعدد 4 خيارات لكل منها id، وcorrect هو id الصحيح.',
  content: 'المحتوى العلمي لكل يوم من أيام الخطة (المفاتيح معرّفات الأيام)، ومعايير القبول لكل مخرج تقني.',
  guide: 'دليل الطالب بلغة موجّهة للمشارك. لا تكتب التواريخ ولا رقم التواصل ولا أسماء الفريق.',
  reference: 'المفاهيم والأوامر والقطع وخطوات إعادة تطبيق المخرجات.',
  rubric: 'معايير تقييم لكل مخرج (outputId معرّف المخرج) بدرجاتها ووصف المستويات الثلاثة، ودرجة النجاح.',
  survey: 'عبارات الاستبانة والأسئلة المفتوحة وطريقة وموعد التطبيق ونسبة الرضا المستهدفة.'
};

/** { label, current, hint } for a kit section key or an attachment form key. */
export const aiSection = (key, s) => {
  if (KIT_SECTIONS[key]) { const x = KIT_SECTIONS[key]; return { label: x.label, current: stripFiles(x.get(s)), hint: x.hint || '' }; }
  if (FORM_HINTS[key]) return { label: FORM_META[key].label, current: { forms: { [key]: formSkeleton(key, s) } }, hint: FORM_HINTS[key] };
  return null;
};
export const AI_KIT_SECTIONS = Object.keys(KIT_SECTIONS);
export const AI_FORMS = Object.keys(FORM_HINTS);

/** The empty kit the Excel import fills (no files, approvals or finance / media). */
export const importTemplate = () => {
  const b = blankState();
  ['attachments', 'images', 'manual', 'v'].forEach(k => delete b[k]);
  // one measurement row per objective (the shape for the AI to follow)
  b.measures = b.card.objectives.map(o => ({ id: uid(), objectiveId: o.id, outputIds: [], result: '', proof: '' }));
  delete b.forms.finance; delete b.forms.media;
  return stripFiles(b);
};

// ─────────────── Excel → text ───────────────

export const readSpreadsheet = async (file) => {
  const XLSX = await import('xlsx');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const parts = wb.SheetNames.map(name => {
    const csv = XLSX.utils.sheet_to_csv(wb.Sheets[name], { blankrows: false, dateNF: 'yyyy-mm-dd' })
      .split('\n').map(l => l.replace(/,+$/, '')).filter(l => l.replace(/[,\s"]/g, '').length > 0).join('\n');
    return csv ? `=== ورقة: ${name} ===\n${csv}` : '';
  }).filter(Boolean);
  return parts.join('\n\n');
};

// ─────────────── Merging (empty fields only) ───────────────

const IGNORE = new Set(['id', 'type', 'basis', 'marks', 'fixed', 'correct', 'outputId', 'objectiveId', 'goalId']);
const isBlank = (v) => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0);
const hasContent = (v, key) => {
  if (IGNORE.has(key) || FILE_KEYS.has(key)) return false;
  if (Array.isArray(v)) return v.some(x => hasContent(x));
  if (v && typeof v === 'object') return Object.entries(v).some(([k, x]) => hasContent(x, k));
  if (typeof v === 'number') return true;
  return typeof v === 'string' && v.trim() !== '';
};
const MAPS = new Set(['days', 'journey']); // objects keyed by plan-day / output ids
const withId = (x) => (x && typeof x === 'object' && !Array.isArray(x) && !has(x.id) ? { ...x, id: uid() } : x);

export const fillBlanks = (cur, sug, key) => {
  if (sug === undefined || sug === null || FILE_KEYS.has(key)) return cur;
  if (Array.isArray(cur)) {
    if (!Array.isArray(sug)) return cur;
    if (!hasContent(cur)) return sug.map(withId);
    const byId = new Map(sug.filter(x => x && typeof x === 'object' && x.id).map(x => [x.id, x]));
    const out = cur.map((c, i) => {
      if (c && typeof c === 'object') return fillBlanks(c, c.id ? byId.get(c.id) : sug[i]);
      return isBlank(c) && sug[i] != null ? sug[i] : c;
    });
    const have = new Set(cur.map(c => c && c.id).filter(Boolean));
    if (cur.some(c => c && c.id)) sug.forEach(x => { if (x && typeof x === 'object' && x.id && !have.has(x.id)) out.push(x); });
    return out;
  }
  if (cur && typeof cur === 'object') {
    if (!sug || typeof sug !== 'object' || Array.isArray(sug)) return cur;
    if (!Object.keys(cur).length) return sug;
    const out = { ...cur };
    Object.keys(cur).forEach(k => { out[k] = fillBlanks(cur[k], sug[k], k); });
    if (MAPS.has(key) || key === 'outputs') Object.keys(sug).forEach(k => { if (!(k in cur)) out[k] = sug[k]; });
    return out;
  }
  if (isBlank(cur) && (typeof sug === 'string' || typeof sug === 'number')) return sug;
  return cur;
};

// After a merge: unique ids, links to existing items only, allowed values.
const sanitize = (raw) => {
  const s = normalize(raw);
  const dedupe = (list) => { const seen = new Set(); list.forEach(x => { if (!x.id || seen.has(x.id)) x.id = uid(); seen.add(x.id); }); };
  [s.card.objectives, s.outputs, s.measures, s.plan, s.needs].forEach(dedupe);
  const objIds = new Set(s.card.objectives.map(o => o.id));
  const outIds = new Set(s.outputs.map(o => o.id));
  s.plan.forEach(d => { d.objectives = d.objectives.filter(x => objIds.has(x)); d.outputs = d.outputs.filter(x => outIds.has(x)); });
  s.measures.forEach(m => {
    if (m.outputId && !outIds.has(m.outputId)) m.outputId = '';
    if (m.objectiveId && !objIds.has(m.objectiveId)) m.objectiveId = '';
    m.outputIds = (Array.isArray(m.outputIds) ? m.outputIds : []).filter(x => outIds.has(x));
  });
  const pick = (v, list) => (list.includes(v) ? v : '');
  const c = s.card;
  c.type = pick(c.type, OPT.type); c.level = pick(c.level, OPT.level); c.practical = pick(c.practical, OPT.practical);
  c.delivery = pick(c.delivery, OPT.delivery); c.language = pick(c.language, OPT.language);
  if (!['training', 'activity'].includes(c.category)) c.category = 'training';
  ['supportDomains', 'tools'].forEach(k => { c[k] = c[k].filter(x => typeof x === 'string' && x.trim()); });
  s.outputs.forEach(o => { o.type = pick(o.type, OUT_TYPES.map(x => x.v)); o.owner = pick(o.owner, OPT.owner); });
  s.needs.forEach(n => { if (!['person', 'group', 'fixed'].includes(n.basis)) n.basis = 'person'; });
  s.cert.type = pick(s.cert.type, OPT.cert);
  return normalize(s); // forms: drops links to removed days / outputs / objectives
};

/** The kit with an AI section answer merged into its empty fields. */
export const mergeSection = (s, key, answer) => {
  const n = clone(s);
  const a = answer && typeof answer === 'object' ? stripFiles(answer) : {};
  if (KIT_SECTIONS[key]) {
    const cur = KIT_SECTIONS[key].get(n);
    Object.keys(cur).forEach(k => { n[k] = fillBlanks(cur[k], a[k], k); });
  } else if (FORM_HINTS[key]) {
    const sug = a.forms?.[key] || a[key] || a;
    n.forms[key] = fillBlanks(n.forms[key], sug, key);
  }
  return sanitize(n);
};

/** The kit with an imported (Excel) kit merged into its empty fields. */
export const mergeImport = (s, answer) => {
  const n = clone(s);
  const a = answer && typeof answer === 'object' ? stripFiles(answer) : {};
  ['card', 'outputs', 'measures', 'plan', 'staff', 'needs', 'readiness', 'cert'].forEach(k => { n[k] = fillBlanks(n[k], a[k], k); });
  Object.keys(a.forms || {}).forEach(k => { if (n.forms[k] && !['finance', 'media'].includes(k)) n.forms[k] = fillBlanks(n.forms[k], a.forms[k], k); });
  return sanitize(n);
};
