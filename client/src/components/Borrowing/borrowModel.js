// «الاستعارة» — labels and helpers shared by the section / manager /
// admin boards. Mirrors server/controllers/borrowingController.js.

export const SECTIONS = [
  ['Electronics and Programming', 'الإلكترونيات والبرمجة'],
  ['CNC Laser', 'الليزر CNC'],
  ['CNC Wood', 'الخشب CNC'],
  ['CNC Metal', 'المعادن CNC'],
  ['3D', 'الطباعة ثلاثية الأبعاد'],
  ['Robotic and AI', 'الروبوتات والذكاء الاصطناعي'],
  ["Kid's Club", 'نادي الأطفال'],
  ['Vinyl Cutting', 'قص الفينيل'],
  ['UV Printing and Sticker Making', 'طباعة UV والملصقات']
];
export const sectionAr = (s) => (SECTIONS.find(x => x[0] === s) || [null, s || '—'])[1];

export const todayYmd = () => new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
export const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const isOverdue = (b) => b.stage === 'out' && b.expectedReturnDate < todayYmd();

export const stageOf = (b) => {
  if (b.status === 'rejected') return { label: b.rejectedStage === 'admin' ? 'أُلغي' : 'مرفوض', tone: 'red' };
  if (b.status === 'returned') return { label: 'أُرجعت — مغلق', tone: 'mint' };
  if (b.stage === 'section') return { label: 'عند مسؤول القسم', tone: 'amber' };
  if (b.stage === 'manager') return { label: 'بانتظار اعتماد المدير', tone: 'violet' };
  if (b.stage === 'admin') return { label: 'معتمد — بانتظار التسليم', tone: 'cyan' };
  if (isOverdue(b)) return { label: 'تجاوز موعد الإرجاع', tone: 'red' };
  return { label: 'لدى المستعير', tone: 'cyan' };
};

export const userName = (u) => (u ? (u.firstName && u.lastName ? `${u.firstName} ${u.lastName}` : (u.name || '')).trim() : '') || '—';

const fmt = (opts) => new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', opts);
export const fmtDay = (d) => {
  if (!d) return '—';
  const x = new Date(String(d).length <= 10 ? `${d}T12:00:00` : d);
  return Number.isNaN(x.getTime()) ? String(d) : fmt({ day: 'numeric', month: 'short', year: 'numeric' }).format(x);
};
export const fmtWhen = (d) => {
  if (!d) return '';
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? '' : fmt({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' }).format(x);
};
// «منذ 3 أيام» since the request reached its current stage.
export const ageText = (iso) => {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '';
  const h = Math.floor(ms / 3600000);
  if (h < 1) return 'الآن';
  if (h < 24) return h === 1 ? 'منذ ساعة' : h === 2 ? 'منذ ساعتين' : `منذ ${h} ساعات`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'منذ يوم' : d === 2 ? 'منذ يومين' : d <= 10 ? `منذ ${d} أيام` : `منذ ${d} يومًا`;
};
// When the request entered its current stage (the last event).
export const stageSince = (b) => (b.events && b.events.length ? b.events[b.events.length - 1].at : b.createdAt);

export const EVENT = {
  created: 'قدّم الطلب',
  forwarded: 'حوّل الطلب',
  section_approved: 'وافق مبدئيًا',
  section_rejected: 'رفض الطلب',
  manager_approved: 'اعتمد الطلب نهائيًا',
  manager_rejected: 'رفض الطلب',
  handed_over: 'سلّم القطع ووُقّع النموذج',
  returned: 'وثّق إرجاع القطع كاملة',
  cancelled: 'ألغى الطلب'
};
export const ROLE = { beneficiary: 'المستفيد', section: 'مسؤول القسم', manager: 'المدير', admin: 'الإدارة' };
export const CONDITIONS = [['good', 'سليمة'], ['damaged', 'بها تلف'], ['missing_parts', 'ناقصة']];

export const itemsText = (b) => (b.items || []).map(i => `${i.name}${Number(i.quantity) > 1 ? ` ×${i.quantity}` : ''}`).join('، ');
export const searchText = (b) => [b.borrowingId, userName(b.user), b.user?.phoneNumber, b.user?.nationalId, b.user?.email, sectionAr(b.section), itemsText(b)]
  .filter(Boolean).join(' ').toLowerCase();

// Routes per board: the section's employees use their own prefix.
export const routes = (mode) => {
  const base = mode === 'section' ? '/borrowing/section' : '/borrowing';
  const id = (x) => encodeURIComponent(x);
  return {
    list: base,
    one: (x) => `${base}/${id(x)}`,
    file: (fileId) => `${base}/files/${fileId}`,
    legacy: (x) => `${base}/${id(x)}/legacy-photo`,
    forward: (x) => `/borrowing/section/${id(x)}/forward`,
    sectionApprove: (x) => `/borrowing/section/${id(x)}/approve`,
    sectionReject: (x) => `/borrowing/section/${id(x)}/reject`,
    managerApprove: (x) => `/borrowing/manager/${id(x)}/approve`,
    managerReject: (x) => `/borrowing/manager/${id(x)}/reject`,
    document: (x) => `/borrowing/${id(x)}/document`,
    upload: (x, kind) => `/borrowing/${id(x)}/files?kind=${kind}`,
    removeFile: (x, fileId) => `/borrowing/${id(x)}/files/${fileId}`,
    handover: (x) => `/borrowing/${id(x)}/handover`,
    ret: (x) => `/borrowing/${id(x)}/return`,
    cancel: (x) => `/borrowing/${id(x)}/cancel`
  };
};

// The form opens in a new tab and prints (it needs the admin token, so the
// HTML is fetched first).
export const printForm = async (api, url) => {
  const w = window.open('', '_blank');
  if (w) w.document.write('<p dir="rtl" style="font-family:sans-serif;padding:24px">جارٍ تجهيز نموذج الاستعارة…</p>');
  try {
    const { data } = await api.get(url, { responseType: 'text', transformResponse: [(d) => d] });
    if (!w) return;
    w.document.open();
    w.document.write(data);
    w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch { /* print from the tab */ } }, 900);
  } catch (err) {
    if (w) w.close();
    throw err;
  }
};
