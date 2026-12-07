// Product request (طلب إنشاء منتج) data model: the product an employee
// designs to make in the FabLab — what it is, its goal, purpose and basis,
// the design (images, links), materials and cost, and the plan to finish
// it. Shared by the editor, the reviewers' screens and the change
// comparison between versions. computeProduct() mirrors the server
// (server/utils/productRequestDoc.js).
import { uid, has, num, getPath, setPath } from '../TrainingKits/kitUtil';

export { uid, has, num, getPath, setPath };
export const idOf = (p) => `pdf-${p.replace(/\./g, '-')}`;

export const KINDS = ['منتج تعليمي', 'نموذج أولي', 'منتج للبيع', 'هدية / تذكار', 'أداة أو تجهيز للمعمل', 'أخرى'];
export const SECTIONS = ['الإلكترونيات والبرمجة', 'الليزر CNC', 'الخشب CNC', 'المعادن CNC', 'الطباعة ثلاثية الأبعاد', 'الروبوتات والذكاء الاصطناعي', 'قطع الفينيل', 'طباعة UV والملصقات'];
export const TECHNIQUES = ['القص بالليزر', 'الطباعة ثلاثية الأبعاد', 'CNC الخشب', 'CNC المعادن', 'الإلكترونيات', 'البرمجة', 'قطع الفينيل', 'طباعة UV', 'التطريز', 'التجميع اليدوي'];
export const UNITS = ['قطعة', 'لوح', 'متر', 'كجم', 'لتر', 'بكرة', 'علبة', 'طقم'];

export const MAKE = {
  material: () => ({ id: uid(), item: '', specs: '', qty: '', unit: 'قطعة', unitCost: '', fromStock: false, source: '' }),
  cost: () => ({ id: uid(), item: '', amount: '', notes: '' }),
  phase: () => ({ id: uid(), task: '', start: '', end: '', output: '' }),
  link: () => ({ id: uid(), url: '', label: '' })
};

const me = () => { try { return JSON.parse(localStorage.getItem('employeeData') || 'null'); } catch { return null; } };
const SECTION_AR = {
  'Electronics and Programming': 'الإلكترونيات والبرمجة', 'CNC Laser': 'الليزر CNC', 'CNC Wood': 'الخشب CNC', 'CNC Metal': 'المعادن CNC',
  '3D Printing': 'الطباعة ثلاثية الأبعاد', 'Robotics and AI': 'الروبوتات والذكاء الاصطناعي', Vinyl: 'قطع الفينيل'
};

export const blankState = (employee = me()) => ({
  v: 1,
  header: { name: '', kind: '', section: SECTION_AR[employee?.section] || employee?.section || '', requester: employee?.name || '', quantity: '', audience: '' },
  idea: { description: '', goal: '', purpose: '', basis: '', outcomes: '' },
  design: { techniques: [], specs: '' },
  images: [],
  links: [],
  materials: [MAKE.material(), MAKE.material()],
  otherCosts: [],
  plan: {
    start: '', end: '',
    phases: [
      { ...MAKE.phase(), task: 'التصميم والنمذجة' },
      { ...MAKE.phase(), task: 'تجهيز المواد' },
      { ...MAKE.phase(), task: 'التصنيع والتجميع' },
      { ...MAKE.phase(), task: 'الاختبار والتسليم' }
    ]
  },
  attachments: [],
  notes: ''
});

// Fill in anything missing without losing values.
export const normalize = (d) => {
  const b = blankState({});
  if (!d || typeof d !== 'object' || !d.header) return b;
  const arr = (v) => (Array.isArray(v) ? v : []);
  return {
    ...b, ...d,
    header: { ...b.header, ...d.header },
    idea: { ...b.idea, ...(d.idea || {}) },
    design: { ...b.design, ...(d.design || {}), techniques: arr(d.design?.techniques) },
    images: arr(d.images).filter(x => x && x.fileId),
    links: arr(d.links).map(x => ({ ...MAKE.link(), ...x })),
    materials: arr(d.materials).map(x => ({ ...MAKE.material(), ...x })),
    otherCosts: arr(d.otherCosts).map(x => ({ ...MAKE.cost(), ...x })),
    plan: { ...b.plan, ...(d.plan || {}), phases: arr(d.plan?.phases).map(x => ({ ...MAKE.phase(), ...x })) },
    attachments: arr(d.attachments).filter(x => x && x.fileId)
  };
};

const spanDays = (a, b) => {
  if (!a || !b) return null;
  const x = new Date(`${a}T12:00:00`); const y = new Date(`${b}T12:00:00`);
  if (Number.isNaN(x.getTime()) || Number.isNaN(y.getTime()) || y < x) return null;
  return Math.round((y - x) / 86400000) + 1;
};

export const computeProduct = (s) => {
  const lines = (s.materials || []).map(m => ({ ...m, total: (num(m.qty) || 0) * (num(m.unitCost) || 0) }));
  const materials = lines.reduce((a, m) => a + m.total, 0);
  const stock = lines.filter(m => m.fromStock).reduce((a, m) => a + m.total, 0);
  const other = (s.otherCosts || []).reduce((a, c) => a + (num(c.amount) || 0), 0);
  const qty = num(s.header?.quantity) || 0;
  const total = materials + other;
  return { lines, materials, stock, purchase: materials - stock, other, total, toBuy: materials - stock + other, perUnit: qty > 0 ? total / qty : null, days: spanDays(s.plan?.start, s.plan?.end) };
};

const NF2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n) => (n == null ? '—' : NF2.format(Math.round((n + Number.EPSILON) * 100) / 100));
export const isUrl = (u) => /^https?:\/\/\S+\.\S+/i.test(String(u || '').trim());

// Completeness checks → { sec, issues: [{ sec, text, target }], pct, C }.
export const analyze = (s) => {
  const sec = {}; const issues = [];
  const C = computeProduct(s);
  const chk = (k, ok, text, target) => {
    const x = sec[k] || (sec[k] = { done: 0, total: 0 });
    x.total++;
    if (ok) x.done++; else issues.push({ sec: k, text, target });
  };
  const h = s.header; const idea = s.idea; const p = s.plan;
  [['name', 'اسم المنتج'], ['kind', 'نوع المنتج'], ['section', 'القسم'], ['requester', 'مقدم الطلب']]
    .forEach(([k, l]) => chk('header', has(h[k]), `أكمل «${l}»`, idOf(`header.${k}`)));
  chk('header', (num(h.quantity) || 0) > 0, 'اكتب الكمية المطلوب تصنيعها', idOf('header.quantity'));
  chk('header', String(idea.description || '').trim().length >= 30, 'اكتب شرحًا توضيحيًا كافيًا عن المنتج (30 حرفًا على الأقل)', idOf('idea.description'));

  [['goal', 'الهدف من المنتج'], ['purpose', 'الغرض والاستخدام'], ['basis', 'أساس التصنيع']]
    .forEach(([k, l]) => chk('idea', has(idea[k]), `أكمل «${l}»`, idOf(`idea.${k}`)));

  chk('design', s.design.techniques.length > 0, 'اختر التقنيات أو الأجهزة المستخدمة', idOf('design.techniques'));
  chk('design', s.images.length > 0, 'أرفق صورة واحدة على الأقل للتصميم أو نموذج مشابه', 'pd-images');
  s.links.forEach((l, i) => { if (has(l.url) && !isUrl(l.url)) chk('design', false, `الرابط ${i + 1} غير صحيح — يبدأ بـ https://`, idOf(`links.${i}.url`)); });

  const full = s.materials.filter(m => has(m.item) && (num(m.qty) || 0) > 0 && has(m.unitCost));
  chk('materials', full.length > 0, 'أضف مادة واحدة على الأقل (المادة والكمية وتكلفة الوحدة)', 'pd-materials');
  s.materials.forEach((m, j) => {
    if (!(has(m.item) || has(m.qty) || has(m.unitCost) || has(m.specs))) return;
    const miss = [['item', 'المادة'], ['qty', 'الكمية'], ['unitCost', 'تكلفة الوحدة']].filter(([k]) => !has(m[k]));
    if (miss.length) chk('materials', false, `المادة ${j + 1}: أكمل ${miss.map(x => x[1]).join('، ')}`, idOf(`materials.${j}.${miss[0][0]}`));
  });
  s.otherCosts.forEach((c, j) => {
    if (has(c.amount) && !has(c.item)) chk('materials', false, `التكلفة الأخرى ${j + 1}: اكتب البند`, idOf(`otherCosts.${j}.item`));
  });

  chk('plan', has(p.start), 'حدد تاريخ بداية التنفيذ', idOf('plan.start'));
  chk('plan', has(p.end), 'حدد موعد الانتهاء من المنتج', idOf('plan.end'));
  if (has(p.start) && has(p.end) && p.end < p.start) chk('plan', false, 'موعد الانتهاء قبل تاريخ البداية', idOf('plan.end'));
  const phases = p.phases.filter(x => has(x.task) && has(x.start) && has(x.end));
  chk('plan', phases.length > 0, 'أضف مرحلة تنفيذ واحدة على الأقل بتاريخيها', 'pd-phases');
  p.phases.forEach((x, j) => {
    if (!has(x.task) && !has(x.start) && !has(x.end)) return;
    const miss = [['task', 'المرحلة'], ['start', 'من'], ['end', 'إلى']].filter(([k]) => !has(x[k]));
    if (miss.length) chk('plan', false, `المرحلة ${j + 1}: أكمل ${miss.map(m => m[1]).join('، ')}`, idOf(`plan.phases.${j}.${miss[0][0]}`));
    else if (x.end < x.start) chk('plan', false, `المرحلة ${j + 1}: النهاية قبل البداية`, idOf(`plan.phases.${j}.end`));
    else if ((has(p.start) && x.start < p.start) || (has(p.end) && x.end > p.end)) chk('plan', false, `المرحلة ${j + 1} خارج فترة التنفيذ`, idOf(`plan.phases.${j}.start`));
  });

  let done = 0; let total = 0;
  Object.keys(sec).forEach(k => { done += sec[k].done; total += sec[k].total; });
  return { sec, issues, pct: total ? Math.floor((done / total) * 100) : 0, C };
};

// ─────────────── Change comparison (edit history) ───────────────

export const flatten = (raw) => {
  const s = normalize(raw);
  const out = [];
  const put = (key, label, value) => out.push([key, label, String(value == null ? '' : value)]);
  const H = { name: 'اسم المنتج', kind: 'نوع المنتج', section: 'القسم', requester: 'مقدم الطلب', quantity: 'الكمية', audience: 'الفئة المستفيدة' };
  Object.entries(H).forEach(([k, l]) => put(`h.${k}`, `بيانات المنتج › ${l}`, s.header[k]));
  const I = { description: 'الشرح التوضيحي', goal: 'الهدف', purpose: 'الغرض والاستخدام', basis: 'أساس التصنيع', outcomes: 'المخرجات ومؤشرات النجاح' };
  Object.entries(I).forEach(([k, l]) => put(`i.${k}`, `الهدف والغرض › ${l}`, s.idea[k]));
  put('d.tech', 'التصميم › التقنيات', s.design.techniques.join('، '));
  put('d.specs', 'التصميم › المواصفات', s.design.specs);
  put('d.images', 'التصميم › الصور', s.images.map(x => x.caption || x.name).join('، '));
  s.links.forEach((l, i) => put(`l.${l.id}`, `التصميم › الرابط ${i + 1}`, has(l.url) ? `${l.label ? `${l.label}: ` : ''}${l.url}` : ''));
  s.materials.forEach((m, j) => put(`m.${m.id}`, `المواد › ${j + 1}`,
    has(m.item) || has(m.qty) ? `${m.item} × ${m.qty || 0} ${m.unit || ''} @ ${m.unitCost || 0}${m.fromStock ? ' (متوفر)' : ''}${has(m.specs) ? ` — ${m.specs}` : ''}` : ''));
  s.otherCosts.forEach((c, j) => put(`c.${c.id}`, `تكاليف أخرى › ${j + 1}`, has(c.item) || has(c.amount) ? `${c.item}: ${c.amount || 0}` : ''));
  put('p.start', 'خطة التنفيذ › البداية', s.plan.start);
  put('p.end', 'خطة التنفيذ › الانتهاء', s.plan.end);
  s.plan.phases.forEach((x, j) => put(`p.${x.id}`, `خطة التنفيذ › المرحلة ${j + 1}`, has(x.task) ? `${x.task} ${x.start || ''} → ${x.end || ''}${has(x.output) ? ` — ${x.output}` : ''}` : ''));
  put('att', 'المرفقات', s.attachments.map(a => a.name).join('، '));
  put('notes', 'ملاحظات', s.notes);
  return out;
};

export const diffData = (prev, next) => {
  const a = new Map(flatten(prev).map(([k, l, v]) => [k, { l, v }]));
  const changes = [];
  const seen = new Set();
  flatten(next).forEach(([k, l, v]) => {
    seen.add(k);
    const old = a.get(k);
    if (!old) { if (v.trim()) changes.push({ label: l, before: '', after: v, kind: 'added' }); return; }
    if (old.v !== v) changes.push({ label: l, before: old.v, after: v, kind: old.v.trim() ? (v.trim() ? 'changed' : 'removed') : 'added' });
  });
  a.forEach((o, k) => { if (!seen.has(k) && o.v.trim()) changes.push({ label: o.l, before: o.v, after: '', kind: 'removed' }); });
  return changes;
};

export const fmtProductNo = (n) => (n == null ? 'PD-—' : `PD-${String(n).padStart(3, '0')}`);
