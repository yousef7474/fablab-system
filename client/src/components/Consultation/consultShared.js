// Shared helpers of the consultations with the consultation engineer
// (استشارات براءات الاختراع وأصالة الفكرة): the public booking page, the
// beneficiary's page and card, the engineer's desk and the admin.
import { waUrl, waDigits } from '../OnlineMeetings/meetShared';

export { waUrl, waDigits };
export const API_URL = process.env.NODE_ENV === 'production' ? '/api' : (process.env.REACT_APP_API_URL || 'http://localhost:5000/api');
export const photoUrl = (p) => (p ? `${API_URL}${p}` : null);
export const errMsg = (err, fallback) => err?.response?.data?.messageAr || err?.response?.data?.message || fallback;

export const TOPICS = [
  { key: 'patent_holder', label: 'لديّ براءة اختراع', hint: 'مسجلة أو قيد الفحص — نناقش حمايتها وتطويرها وتسويقها', icon: '📜' },
  { key: 'patent_apply', label: 'أرغب في التقديم على براءة اختراع', hint: 'نراجع جاهزية الفكرة وخطوات التقديم ومتطلباته', icon: '📝' },
  { key: 'originality', label: 'مناقشة أصالة فكرتي', hint: 'هل الفكرة جديدة؟ ما الذي يميّزها عن الموجود؟', icon: '💡' }
];
export const TOPIC_AR = Object.fromEntries(TOPICS.map(t => [t.key, t.label]));
export const MODES = {
  onsite: { label: 'حضوري', long: 'حضوري في فاب لاب الأحساء', hint: 'تحضر إلى فاب لاب وتُبرز بطاقة الاستشارة عند الدخول', icon: '🏢' },
  remote: { label: 'عن بعد', long: 'عن بعد (اجتماع أونلاين)', hint: 'اجتماع أونلاين — يصلك رابطه على بريدك عند القبول', icon: '💻' }
};
export const STATUS = {
  pending: { label: 'بانتظار القرار', public: 'قيد المراجعة', tone: 'amber' },
  accepted: { label: 'مقبولة', public: 'مقبولة', tone: 'mint' },
  rejected: { label: 'مرفوضة', public: 'لم تُقبل', tone: 'red' },
  cancelled: { label: 'ملغاة', public: 'ملغاة', tone: 'muted' }
};

const TZ = 'Asia/Riyadh';
const L = 'ar-SA-u-ca-gregory-nu-latn';
const at = (date) => new Date(`${date}T12:00:00+03:00`);
export const dayLong = (date) => (date ? at(date).toLocaleDateString(L, { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '');
export const dayMid = (date) => (date ? at(date).toLocaleDateString(L, { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }) : '');
export const weekdayShort = (date) => at(date).toLocaleDateString(L, { timeZone: TZ, weekday: 'long' });
export const dayNum = (date) => at(date).toLocaleDateString(L, { timeZone: TZ, day: 'numeric' });
export const monthShort = (date) => at(date).toLocaleDateString(L, { timeZone: TZ, month: 'short' });
export const timeAr = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  if (!m) return '';
  const h = +m[1];
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? 'ص' : 'م'}`;
};
export const slotText = (c) => `${timeAr(c.startTime)} – ${timeAr(c.endTime)}`;
export const whenText = (c) => `${dayMid(c.date)} · ${slotText(c)}`;
export const shortAt = (d) => (d ? new Date(d).toLocaleString(L, { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
// Arabic counted noun: 1 ساعة، 2 ساعتان، 3–10 ساعات، 11+ ساعة.
const arCount = (n, [one, two, few, many]) => (n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${n} ${few}` : `${n} ${many}`);
export const durText = (min) => {
  const h = Math.floor(min / 60); const r = min % 60;
  const MIN = ['دقيقة', 'دقيقتان', 'دقائق', 'دقيقة'];
  return [h ? arCount(h, ['ساعة', 'ساعتان', 'ساعات', 'ساعة']) : '', r ? arCount(r, MIN) : ''].filter(Boolean).join(' و') || arCount(min, MIN);
};
export const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';

// WhatsApp message for the decision (what the email says, shorter).
export const waMessage = (c) => {
  const hi = `مرحبًا ${firstName(c.name)} 👋`;
  const sign = '\nفاب لاب الأحساء';
  if (c.status === 'accepted') {
    const head = [hi, `تم قبول طلب استشارتك (${c.no}) مع ${c.consultantName}.`, `📅 ${dayMid(c.date)}`, `🕐 ${slotText(c)}`, `${MODES[c.mode].icon} ${MODES[c.mode].long}`];
    if (c.mode !== c.requestedMode) head.push(`ℹ️ تم تغيير نوع الاستشارة من «${MODES[c.requestedMode].label}» إلى «${MODES[c.mode].label}».`);
    if (c.note) head.push('', `ملاحظة المهندس: ${c.note}`);
    if (c.mode === 'remote') head.push('', 'رابطك الخاص للاجتماع (افتحه قبل الموعد بدقائق، دون حساب):', c.meetLink || c.statusLink);
    else head.push('', 'يرجى الحضور في الموعد وإحضار بطاقة الاستشارة (على الجوال أو مطبوعة) لمسحها عند الدخول:', c.statusLink);
    return head.join('\n') + sign;
  }
  if (c.status === 'pending') {
    return [hi, `استلمنا طلب استشارتك (${c.no}) مع ${c.consultantName}، وسيُراجع خلال 3 أيام عمل.`, 'تابع طلبك من هنا:', c.statusLink].join('\n') + sign;
  }
  const rejected = c.status === 'rejected';
  return [hi, rejected ? `نعتذر، لم يُقبل طلب استشارتك (${c.no}) في الموعد المطلوب.` : `نعتذر، أُلغيت استشارتك (${c.no}) المحددة ${dayMid(c.date)}.`,
    c.reason ? `السبب: ${c.reason}` : '', '', 'يمكنك تسجيل طلب جديد في موعد آخر:', c.bookingLink || `${window.location.origin}/consultation`].filter((x, i) => x !== '' || i === 3).join('\n') + sign;
};
