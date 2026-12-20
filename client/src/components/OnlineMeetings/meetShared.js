// Shared helpers of the online meetings screens (الاجتماعات الأونلاين).
import { formatPhoneForWhatsApp } from '../../utils/whatsappHelper';

export const errMsg = (err, fallback) => err?.response?.data?.messageAr || err?.response?.data?.message || fallback;

const TZ = 'Asia/Riyadh';
export const whenText = (d) => (d ? new Date(d).toLocaleString('ar-SA-u-ca-gregory-nu-latn', {
  timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit'
}) : '');
export const dayText = (d) => (d ? new Date(d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }) : '');
export const timeText = (d) => (d ? new Date(d).toLocaleTimeString('ar-SA-u-ca-gregory-nu-latn', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }) : '');
export const shortAt = (d) => (d ? new Date(d).toLocaleString('ar-SA-u-ca-gregory-nu-latn', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
// Arabic counted noun: 1 ساعة، 2 ساعتان، 3–10 ساعات، 11+ ساعة.
export const arCount = (n, [one, two, few, many]) => (n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${n} ${few}` : `${n} ${many}`);
export const HOURS = ['ساعة', 'ساعتان', 'ساعات', 'ساعة'];
export const MINUTES = ['دقيقة', 'دقيقتان', 'دقائق', 'دقيقة'];
export const durText = (m) => {
  const h = Math.floor(m / 60); const r = m % 60;
  return [h ? arCount(h, HOURS) : '', r ? arCount(r, MINUTES) : ''].filter(Boolean).join(' و') || arCount(m, MINUTES);
};
export const sizeText = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2)} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

// <input type=datetime-local> value in Riyadh time ↔ ISO.
export const toLocalInput = (d) => {
  if (!d) return '';
  const x = new Date(new Date(d).getTime() + 3 * 3600e3);
  return x.toISOString().slice(0, 16);
};
export const fromLocalInput = (v) => (v ? new Date(`${v}:00+03:00`).toISOString() : '');

export const PHASE = {
  before: { label: 'قادم', tone: 'cyan' },
  live: { label: 'الآن', tone: 'mint' },
  after: { label: 'انتهى', tone: 'muted' },
  cancelled: { label: 'ملغى', tone: 'red' }
};

export const stars = (n) => '★★★★★'.slice(0, Math.round(n || 0)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(n || 0));

// WhatsApp-ready digits (Saudi numbers get 966), or '' when it can't be one.
export const waDigits = (phone) => {
  const d = formatPhoneForWhatsApp(String(phone || '').replace(/[٠-٩]/g, ch => '٠١٢٣٤٥٦٧٨٩'.indexOf(ch)));
  return d && d.length >= 10 && d.length <= 15 ? d : '';
};
export const waMessage = (kind, { meeting: m, guest: g }) => {
  const hello = `مرحبًا${g.name ? ` ${g.name.split(/\s+/)[0]}` : ''} 👋`;
  if (kind === 'rate') {
    return [
      hello,
      `شكرًا لحضورك «${m.title}» مع ${m.hostName}.`,
      'رأيك يهمنا — قيّم الاجتماع في أقل من دقيقة:',
      g.link,
      '\nفاب لاب الأحساء'
    ].join('\n');
  }
  return [
    hello,
    `ندعوك إلى اجتماع أونلاين: «${m.title}» مع ${m.hostName}.`,
    `📅 ${whenText(m.startsAt)}`,
    `⏱ المدة: ${durText(m.durationMin)}`,
    '',
    'رابطك الخاص للانضمام (افتحه قبل الموعد بدقائق، يعمل من المتصفح أو تطبيق Jitsi Meet دون حساب):',
    g.link,
    '\nفاب لاب الأحساء'
  ].join('\n');
};
export const waUrl = (phone, text) => `https://wa.me/${waDigits(phone)}?text=${encodeURIComponent(text)}`;

// Splits pasted lines «الاسم، الجوال، البريد» (any order after the name;
// tabs, commas, Arabic commas or « - » between) into guests.
export const parsePasted = (text) => String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
  const parts = line.split(/\t|,|،|;|\s+[-–]\s+/).map(x => x.trim()).filter(Boolean);
  const email = parts.find(p => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(p)) || '';
  const phone = parts.find(p => /^[+\d٠-٩][\d٠-٩\s-]{7,}$/.test(p)) || '';
  const name = parts.filter(p => p !== email && p !== phone).join(' ').trim();
  return { name, email, phone: phone.replace(/\s|-/g, '') };
});

// Uploads a recording in 8 MB pieces; onProgress(0..1). Returns the meeting.
// Pieces of 8 MB. If a proxy in front of the API refuses that size (a 413
// that is not the API's own JSON answer), start again with smaller pieces.
export const CHUNK_SIZES = [8, 4, 2, 0.875].map(x => Math.round(x * 1024 * 1024));
const uploadIn = async (api, base, file, chunk, onProgress, signal) => {
  const total = Math.max(1, Math.ceil(file.size / chunk));
  const upload = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  let last = null;
  for (let i = 0; i < total; i++) {
    if (signal?.aborted) throw new Error('aborted');
    const piece = file.slice(i * chunk, Math.min(file.size, (i + 1) * chunk));
    const params = { upload, index: i, total, size: file.size, name: file.name, type: file.type || 'video/webm' };
    try {
      const { data } = await api.post(`${base}/recording/chunk`, piece, {
        params, headers: { 'Content-Type': 'application/octet-stream' }, signal,
        onUploadProgress: (e) => onProgress?.((i * chunk + Math.min(e.loaded, piece.size)) / file.size)
      });
      last = data;
    } catch (err) {
      err.firstPiece = i === 0;
      throw err;
    }
  }
  onProgress?.(1);
  return last;
};
export const uploadRecording = async (api, base, file, onProgress, signal) => {
  for (let s = 0; ; s++) {
    try {
      return await uploadIn(api, base, file, CHUNK_SIZES[s], onProgress, signal);
    } catch (err) {
      const proxyTooBig = err?.response?.status === 413 && !err.response.data?.messageAr && err.firstPiece;
      if (!proxyTooBig || s === CHUNK_SIZES.length - 1) throw err;
    }
  }
};

// Opens a recording through a short signed link: the browser streams the
// download (or plays it) itself — recordings can be very large.
export const openRecording = async (api, base, { play = false } = {}) => {
  const { data } = await api.post(`${base}/recording/link`);
  if (play) { window.open(data.play, '_blank', 'noopener'); return; }
  const a = document.createElement('a');
  a.href = data.url; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
};
