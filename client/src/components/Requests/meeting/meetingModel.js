// Technical meeting proposal (مقترح لقاء تقني) data model — the FabLab
// template: the cover and «بطاقة اللقاء», the idea and goals, invitations,
// registration, the programme, the opening / closing script, the dialogue's
// axes, the specialists' interventions, questions and consultations, the
// supported ideas, the budget, and (appendix) each team member's role.
// Shared by the editor, the reviewers' screens and the change comparison
// between versions. computeMeeting() mirrors the server
// (server/utils/meetingRequestDoc.js).
import { uid, has, num, getPath, setPath } from '../../TrainingKits/kitUtil';

export { uid, has, num, getPath, setPath };
export const idOf = (p) => `mtf-${p.replace(/\./g, '-')}`;

export const MAKE = {
  invite: () => ({ id: uid(), group: '', method: '', count: '' }),
  reg: (label = '') => ({ id: uid(), label, text: '' }),
  slot: (item = '') => ({ id: uid(), from: '', to: '', item, owner: '', details: '' }),
  axis: () => ({ id: uid(), title: '', from: '', to: '', questions: '' }),
  expert: () => ({ id: uid(), name: '', specialty: '', topic: '', question: '' }),
  station: () => ({ id: uid(), station: '', owner: '', field: '' }),
  budget: (item = '') => ({ id: uid(), item, qty: '', unit: '' }),
  member: () => ({ id: uid(), name: '', role: '', field: '', parts: '', tasks: '', questions: '', prep: '' })
};

export const FEES = ['مجاني', 'برسوم رمزية', 'برسوم'];
export const METHODS = ['تسجيل إلكتروني مفتوح', 'دعوة داخلية عبر البريد', 'خطاب دعوة رسمي', 'دعوة مباشرة برسالة شخصية'];

const me = () => { try { return JSON.parse(localStorage.getItem('employeeData') || 'null'); } catch { return null; } };

export const blankState = (employee = me()) => ({
  v: 1,
  header: {
    name: '', subtitle: '', organizer: 'الفاب لاب', date: '', timeFrom: '', timeTo: '', breakNote: '', venue: '',
    opening: '', speaker: '', moderator: '', contributors: '', audience: '', capacity: '', capacityNote: '',
    fee: 'مجاني', outputs: '', requester: employee?.name || '', requesterRole: ''
  },
  idea: '',
  goals: '',
  invites: [MAKE.invite(), MAKE.invite(), MAKE.invite()],
  invitesNote: '',
  registration: ['الحد الأدنى للعمر', 'نموذج التسجيل يتضمن', 'حجز استشارة فردية', 'تأكيد الحضور'].map(MAKE.reg),
  schedule: {
    note: '',
    rows: ['الاستقبال والتسجيل', 'الافتتاح والترحيب', 'كلمة الافتتاح', 'الحوار مع المتحدث', 'استراحة وضيافة',
      'مداخلات مختصي الفاب لاب', 'الأسئلة والاستشارات الفردية', 'إعلان الأفكار المختارة والختام'].map(MAKE.slot)
  },
  script: { welcome: '', notes: '', openingSpeech: '', closing: '' },
  axes: { intro: '', opener: '', list: [MAKE.axis(), MAKE.axis()], closing: '' },
  experts: { intro: '', rows: [MAKE.expert()] },
  qa: { open: '', consultIntro: '', stations: [], rules: '' },
  selection: '',
  budget: { note: '', rows: ['الضيافة', 'الهدايا والدروع', 'الطباعة والمواد'].map(MAKE.budget) },
  team: [MAKE.member()],
  attachments: [],
  notes: ''
});

// Fill in anything missing without losing values.
export const normalize = (d) => {
  const b = blankState({});
  if (!d || typeof d !== 'object' || !d.header) return b;
  const arr = (v) => (Array.isArray(v) ? v : []);
  const str = (v) => (typeof v === 'string' ? v : '');
  return {
    ...b, ...d,
    header: { ...b.header, ...d.header },
    idea: str(d.idea),
    goals: str(d.goals),
    invites: arr(d.invites).map(x => ({ ...MAKE.invite(), ...x })),
    invitesNote: str(d.invitesNote),
    registration: arr(d.registration).map(x => ({ ...MAKE.reg(), ...x })),
    schedule: { note: str(d.schedule?.note), rows: arr(d.schedule?.rows).map(x => ({ ...MAKE.slot(), ...x })) },
    script: { ...b.script, ...(d.script || {}) },
    axes: { ...b.axes, ...(d.axes || {}), list: arr(d.axes?.list).map(x => ({ ...MAKE.axis(), ...x })) },
    experts: { intro: str(d.experts?.intro), rows: arr(d.experts?.rows).map(x => ({ ...MAKE.expert(), ...x })) },
    qa: { ...b.qa, ...(d.qa || {}), stations: arr(d.qa?.stations).map(x => ({ ...MAKE.station(), ...x })) },
    selection: str(d.selection),
    budget: { note: str(d.budget?.note), rows: arr(d.budget?.rows).map(x => ({ ...MAKE.budget(), ...x })) },
    team: arr(d.team).map(x => ({ ...MAKE.member(), ...x })),
    attachments: arr(d.attachments).filter(x => x && x.fileId),
    notes: str(d.notes)
  };
};

const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
export const mins = (t) => { const m = TIME_RE.exec(String(t || '').trim()); return m ? (+m[1]) * 60 + (+m[2]) : null; };
// 15:00 → 3:00 م
export const fmtTime = (t) => {
  const m = mins(t);
  if (m == null) return '';
  const h = Math.floor(m / 60);
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
};
export const minutesText = (n) => {
  if (!n) return '';
  const h = Math.floor(n / 60); const m = n % 60;
  const hs = h === 1 ? 'ساعة' : h === 2 ? 'ساعتان' : h >= 3 && h <= 10 ? `${h} ساعات` : h ? `${h} ساعة` : '';
  return [hs, m ? `${m} دقيقة` : ''].filter(Boolean).join(' و');
};
export const lines = (v) => String(v || '').split(/\r?\n/).map(x => x.replace(/^\s*[-•*·]\s*/, '').trim()).filter(Boolean);

export const computeMeeting = (s) => {
  const budget = (s.budget?.rows || []).map(r => {
    const q = num(r.qty); const u = num(r.unit);
    return { ...r, total: q != null && u != null ? q * u : 0 };
  });
  const start = mins(s.header?.timeFrom); const end = mins(s.header?.timeTo);
  return {
    budget,
    total: budget.reduce((a, r) => a + r.total, 0),
    invited: (s.invites || []).reduce((a, r) => a + (num(r.count) || 0), 0),
    minutes: start != null && end != null && end > start ? end - start : null
  };
};

const NF2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n) => (n == null ? '—' : NF2.format(Math.round((n + Number.EPSILON) * 100) / 100));

// Completeness checks → { sec, issues: [{ sec, text, target }], pct, C }.
export const analyze = (s) => {
  const sec = {}; const issues = [];
  const C = computeMeeting(s);
  const chk = (k, ok, text, target) => {
    const x = sec[k] || (sec[k] = { done: 0, total: 0 });
    x.total++;
    if (ok) x.done++; else issues.push({ sec: k, text, target });
  };
  const h = s.header;
  [['name', 'اسم اللقاء'], ['organizer', 'الجهة المنظِّمة'], ['venue', 'المكان'], ['speaker', 'المتحدث الرئيس'],
    ['moderator', 'المحاور / المحاورة'], ['audience', 'الجمهور'], ['outputs', 'مخرجات اللقاء'], ['requester', 'إعداد']]
    .forEach(([k, l]) => chk('card', has(h[k]), `أكمل «${l}»`, idOf(`header.${k}`)));
  chk('card', has(h.date), 'حدد تاريخ اللقاء', idOf('header.date'));
  chk('card', mins(h.timeFrom) != null, 'حدد وقت بداية اللقاء', idOf('header.timeFrom'));
  chk('card', mins(h.timeTo) != null, 'حدد وقت نهاية اللقاء', idOf('header.timeTo'));
  if (mins(h.timeFrom) != null && mins(h.timeTo) != null && mins(h.timeTo) <= mins(h.timeFrom)) chk('card', false, 'وقت النهاية قبل وقت البداية', idOf('header.timeTo'));
  chk('card', (num(h.capacity) || 0) > 0, 'اكتب الطاقة الاستيعابية (الحد الأعلى للحضور)', idOf('header.capacity'));

  chk('idea', String(s.idea || '').trim().length >= 40, 'اكتب فكرة اللقاء ومبرراته (40 حرفًا على الأقل)', idOf('idea'));
  chk('idea', lines(s.goals).length >= 2, 'اكتب هدفين على الأقل — هدف في كل سطر', idOf('goals'));

  const inv = s.invites.filter(r => has(r.group));
  chk('invites', inv.length > 0, 'أضف فئة مستهدفة واحدة على الأقل', 'mt-invites');
  s.invites.forEach((r, j) => {
    if (!(has(r.group) || has(r.method) || has(r.count))) return;
    const miss = [['group', 'الفئة'], ['method', 'آلية الدعوة'], ['count', 'العدد التقديري']].filter(([k]) => !has(r[k]));
    if (miss.length) chk('invites', false, `الفئة ${j + 1}: أكمل ${miss.map(x => x[1]).join('، ')}`, idOf(`invites.${j}.${miss[0][0]}`));
  });
  if (C.invited > 0 && (num(h.capacity) || 0) > 0 && C.invited > num(h.capacity)) chk('invites', false, `مجموع المدعوين (${C.invited}) أكبر من الطاقة الاستيعابية (${num(h.capacity)})`, idOf('header.capacity'));
  chk('invites', s.registration.some(r => has(r.text)), 'اكتب شروط التسجيل والحضور', 'mt-registration');

  const slots = s.schedule.rows.filter(r => has(r.item));
  chk('schedule', slots.length >= 3, 'أكمل الجدول التنفيذي (3 فقرات على الأقل)', 'mt-schedule');
  s.schedule.rows.forEach((r, j) => {
    if (!has(r.item) && !has(r.from) && !has(r.to) && !has(r.owner)) return;
    const miss = [['from', 'من'], ['to', 'إلى'], ['item', 'الفقرة'], ['owner', 'المسؤول']].filter(([k]) => !has(r[k]));
    if (miss.length) chk('schedule', false, `الفقرة ${j + 1}: أكمل ${miss.map(x => x[1]).join('، ')}`, idOf(`schedule.rows.${j}.${miss[0][0]}`));
    else if (mins(r.to) != null && mins(r.from) != null && mins(r.to) <= mins(r.from)) chk('schedule', false, `الفقرة ${j + 1}: النهاية قبل البداية`, idOf(`schedule.rows.${j}.to`));
  });
  chk('schedule', has(s.script.welcome), 'اكتب نص الترحيب المقترح', idOf('script.welcome'));
  chk('schedule', has(s.script.closing), 'اكتب كلمة الختام المقترحة', idOf('script.closing'));

  const axes = s.axes.list.filter(a => has(a.title));
  chk('dialogue', axes.length > 0, 'أضف محورًا واحدًا على الأقل للحوار', 'mt-axes');
  s.axes.list.forEach((a, j) => {
    if (has(a.title) && !lines(a.questions).length) chk('dialogue', false, `المحور ${j + 1}: اكتب أسئلة المحور`, idOf(`axes.list.${j}.questions`));
    if (!has(a.title) && lines(a.questions).length) chk('dialogue', false, `المحور ${j + 1}: اكتب عنوان المحور`, idOf(`axes.list.${j}.title`));
  });
  s.experts.rows.forEach((r, j) => {
    if (!(has(r.name) || has(r.topic) || has(r.question))) return;
    const miss = [['name', 'المختص'], ['topic', 'المحور']].filter(([k]) => !has(r[k]));
    if (miss.length) chk('dialogue', false, `المختص ${j + 1}: أكمل ${miss.map(x => x[1]).join('، ')}`, idOf(`experts.rows.${j}.${miss[0][0]}`));
  });

  chk('qa', lines(s.selection).length > 0, 'اكتب آلية اختيار الأفكار المدعومة أو مخرجات اللقاء', idOf('selection'));
  s.budget.rows.forEach((r, j) => {
    if ((has(r.qty) || has(r.unit)) && !has(r.item)) chk('budget', false, `بند الميزانية ${j + 1}: اكتب البند`, idOf(`budget.rows.${j}.item`));
    if (has(r.item) && has(r.qty) !== has(r.unit)) chk('budget', false, `بند الميزانية ${j + 1}: أكمل الكمية وسعر الوحدة`, idOf(`budget.rows.${j}.${has(r.qty) ? 'unit' : 'qty'}`));
  });

  s.team.forEach((t, j) => {
    if (!(has(t.name) || has(t.field) || has(t.tasks))) return;
    if (!has(t.name)) chk('team', false, `عضو الفريق ${j + 1}: اكتب الاسم`, idOf(`team.${j}.name`));
    else if (!lines(t.tasks).length) chk('team', false, `${t.name}: اكتب المهام والدور في اللقاء`, idOf(`team.${j}.tasks`));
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
  const H = {
    name: 'اسم اللقاء', subtitle: 'المحاور الرئيسة', organizer: 'الجهة المنظمة', date: 'التاريخ', timeFrom: 'من', timeTo: 'إلى', breakNote: 'الاستراحة',
    venue: 'المكان', opening: 'كلمة الافتتاح', speaker: 'المتحدث الرئيس', moderator: 'المحاورة', contributors: 'المداخلات', audience: 'الجمهور',
    capacity: 'الطاقة الاستيعابية', capacityNote: 'توزيع المقاعد', fee: 'رسوم الحضور', outputs: 'مخرجات اللقاء', requester: 'إعداد', requesterRole: 'صفة المُعد'
  };
  Object.entries(H).forEach(([k, l]) => put(`h.${k}`, `بطاقة اللقاء › ${l}`, s.header[k]));
  put('idea', 'فكرة اللقاء ومبرراته', s.idea);
  put('goals', 'أهداف اللقاء', s.goals);
  s.invites.forEach((r, j) => put(`i.${r.id}`, `الفئات المستهدفة › ${j + 1}`, has(r.group) || has(r.count) ? `${r.group} — ${r.method} (${r.count || 0})` : ''));
  put('invNote', 'الفئات المستهدفة › ملاحظة', s.invitesNote);
  s.registration.forEach((r, j) => put(`r.${r.id}`, `التسجيل › ${r.label || j + 1}`, r.text));
  put('sch.note', 'الجدول التنفيذي › مقدمة', s.schedule.note);
  s.schedule.rows.forEach((r, j) => put(`s.${r.id}`, `الجدول التنفيذي › ${j + 1}`, has(r.item) ? `${r.from || '—'}–${r.to || '—'} ${r.item} · ${r.owner}${has(r.details) ? ` — ${r.details}` : ''}` : ''));
  const SC = { welcome: 'نص الترحيب', notes: 'تنبيهات عامة', openingSpeech: 'محاور كلمة الافتتاح', closing: 'كلمة الختام' };
  Object.entries(SC).forEach(([k, l]) => put(`sc.${k}`, `السيناريو › ${l}`, s.script[k]));
  put('ax.intro', 'محاور الحوار › مقدمة', s.axes.intro);
  put('ax.opener', 'محاور الحوار › سؤال افتتاحي', s.axes.opener);
  s.axes.list.forEach((a, j) => put(`ax.${a.id}`, `محاور الحوار › المحور ${j + 1}`, has(a.title) || has(a.questions) ? `${a.title}${has(a.from) ? ` (${a.from}–${a.to})` : ''}\n${a.questions}` : ''));
  put('ax.closing', 'محاور الحوار › رسالة ختامية', s.axes.closing);
  put('ex.intro', 'مداخلات المختصين › مقدمة', s.experts.intro);
  s.experts.rows.forEach((r, j) => put(`ex.${r.id}`, `مداخلات المختصين › ${j + 1}`, has(r.name) || has(r.topic) ? `${r.name} (${r.specialty}) — ${r.topic}: ${r.question}` : ''));
  put('qa.open', 'الأسئلة › الأسئلة المفتوحة', s.qa.open);
  put('qa.intro', 'الأسئلة › الاستشارات الفردية', s.qa.consultIntro);
  s.qa.stations.forEach((r, j) => put(`qa.${r.id}`, `الأسئلة › المحطة ${j + 1}`, has(r.station) ? `${r.station} · ${r.owner} — ${r.field}` : ''));
  put('qa.rules', 'الأسئلة › تنظيم الاستشارات', s.qa.rules);
  put('sel', 'اختيار الأفكار المدعومة', s.selection);
  put('b.note', 'الميزانية › ملاحظة', s.budget.note);
  s.budget.rows.forEach((r, j) => put(`b.${r.id}`, `الميزانية › ${j + 1}`, has(r.item) || has(r.qty) ? `${r.item}: ${r.qty || 0} × ${r.unit || 0}` : ''));
  s.team.forEach((t, j) => {
    if (!(has(t.name) || has(t.tasks))) return;
    put(`t.${t.id}`, `فريق الفاب لاب › ${t.name || j + 1}`, [t.role, t.field, t.parts].filter(has).join(' · '));
    put(`t.${t.id}.tasks`, `فريق الفاب لاب › ${t.name || j + 1} › المهام`, t.tasks);
    put(`t.${t.id}.q`, `فريق الفاب لاب › ${t.name || j + 1} › أسئلة متوقعة`, t.questions);
    put(`t.${t.id}.prep`, `فريق الفاب لاب › ${t.name || j + 1} › التحضير`, t.prep);
  });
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

export const fmtMeetingNo = (n) => (n == null ? 'MT-—' : `MT-${String(n).padStart(3, '0')}`);
