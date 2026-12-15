// Shared task vocabulary for the employee tasks tab, the manager / project
// manager boards and the notifications feed (server: utils/taskFlow.js).

export const STATUS = {
  pending: { label: 'لم تبدأ', tone: 'slate', icon: '○' },
  in_progress: { label: 'قيد التنفيذ', tone: 'blue', icon: '▶' },
  completed: { label: 'مكتملة', tone: 'green', icon: '✓' },
  overdue: { label: 'متأخرة', tone: 'red', icon: '⏰' },
  pending_review: { label: 'بانتظار المراجعة', tone: 'amber', icon: '⏳' },
  uncompleted: { label: 'غير مكتملة', tone: 'red', icon: '✕' },
  cancelled: { label: 'ملغاة', tone: 'gray', icon: '⊘' }
};
export const ACCEPTANCE = {
  awaiting: { label: 'بانتظار الرد', tone: 'violet', icon: '✉' },
  accepted: { label: 'مقبولة', tone: 'green', icon: '✓' },
  rejected: { label: 'مرفوضة', tone: 'gray', icon: '✕' }
};
export const PRIORITY = {
  high: { label: 'عالية', tone: 'red' },
  medium: { label: 'متوسطة', tone: 'amber' },
  low: { label: 'منخفضة', tone: 'green' }
};
export const statusLabel = (s) => STATUS[s]?.label || s || '';
// The employee's own progress on a task only the assigner closes; their
// «مكتملة» waits for the assigner to confirm the final completion.
export const PROGRESS = {
  in_progress: { label: 'قيد التنفيذ', tone: 'blue', icon: '▶' },
  pending_review: { label: 'قيد المراجعة', tone: 'amber', icon: '⏳' },
  overdue: { label: 'متأخرة', tone: 'red', icon: '⏰' },
  completed: { label: 'مكتملة', tone: 'green', icon: '✓' }
};
export const PROGRESS_ORDER = ['in_progress', 'pending_review', 'overdue', 'completed'];
/** Who confirms the completion, as the employee reads it. */
export const confirmerText = (t) => (t.assignerType === 'pm' ? 'مسؤول إدارة المشاريع' : t.assignerType === 'admin' ? 'المدير' : 'من أسندها');

/** Who assigned the task, as shown on a card. */
export const assignerText = (t) => {
  if (t.assignerType === 'admin') return `من المدير${t.creator?.fullName ? `: ${t.creator.fullName}` : ''}`;
  if (t.assignerType === 'pm') return `من مسؤول إدارة المشاريع${t.employeeCreator?.name ? `: ${t.employeeCreator.name}` : ''}`;
  if (t.assignerType === 'employee') return t.selfCreated ? 'أضفتها أنت' : `أضافك إليها: ${t.employeeCreator?.name || 'زميل'}`;
  return 'مهمة ذاتية';
};

/**
 * The bucket a task sits in on the employee's list: awaiting (answer
 * first) → overdue → active (in progress / not started / in review) →
 * done → closed (rejected / cancelled / uncompleted).
 */
export const bucketOf = (t) => {
  if (t.acceptance === 'awaiting') return 'awaiting';
  if (t.acceptance === 'rejected' || t.status === 'cancelled' || t.status === 'uncompleted') return 'closed';
  if (t.status === 'overdue') return 'overdue';
  if (t.status === 'completed') return 'done';
  return 'active';
};
export const BUCKETS = [
  { key: 'awaiting', label: 'بانتظار ردك', hint: 'اقبل المهمة أو ارفضها مع ذكر السبب', tone: 'violet' },
  { key: 'overdue', label: 'متأخرة', hint: 'انتهى موعدها ولم تكتمل — أنجزها وحدّث حالتها', tone: 'red' },
  { key: 'active', label: 'قيد التنفيذ', hint: 'المهام المقبولة التي بدأت أو لم تبدأ بعد', tone: 'blue' },
  { key: 'done', label: 'مكتملة', hint: '', tone: 'green' },
  { key: 'closed', label: 'مرفوضة وملغاة', hint: '', tone: 'gray' }
];

/** Newest first: start date, then creation. */
export const newestFirst = (a, b) => {
  const ad = a.startDate || ''; const bd = b.startDate || '';
  if (ad !== bd) return ad < bd ? 1 : -1;
  const ac = a.createdAt || ''; const bc = b.createdAt || '';
  return ac < bc ? 1 : ac > bc ? -1 : 0;
};

const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const weekday = (iso) => { const d = new Date(`${iso}T12:00:00`); return Number.isNaN(d.getTime()) ? '' : AR_DAYS[d.getDay()]; };
export const fmtDay = (iso) => {
  if (!iso) return '';
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short' });
};
export const fmtTime = (t) => {
  if (!t) return '';
  const [h, m] = String(t).split(':').map(Number);
  return `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h >= 12 ? 'م' : 'ص'}`;
};
export const whenText = (t) => {
  const range = t.endDate && t.endDate !== t.startDate ? `${fmtDay(t.startDate)} ← ${fmtDay(t.endDate)}` : `${weekday(t.startDate)} ${fmtDay(t.startDate)}`;
  const time = t.dueTime ? ` · ${fmtTime(t.dueTime)}${t.dueTimeEnd ? ` – ${fmtTime(t.dueTimeEnd)}` : ''}` : '';
  return `${range}${time}`;
};
export const timeAgo = (v) => {
  const s = Math.max(0, (Date.now() - new Date(v).getTime()) / 1000);
  if (s < 60) return 'الآن';
  if (s < 3600) return `قبل ${Math.floor(s / 60)} د`;
  if (s < 86400) return `قبل ${Math.floor(s / 3600)} س`;
  if (s < 7 * 86400) return `قبل ${Math.floor(s / 86400)} يوم`;
  return new Date(v).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' });
};
export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());

export const errText = (err, fallback) => err?.response?.data?.messageAr || err?.response?.data?.message || fallback;
