// «المحادثات» — API calls and small helpers for the employee chat.

export const MAX_FILE = 50 * 1024 * 1024;

export const errText = (err, fallback) => {
  const d = err?.response?.data;
  if (err?.response?.status === 413) return 'الملف أكبر من الحد المسموح به (50 MB)';
  return d?.messageAr || d?.message || fallback;
};

// Error text when the response was a blob (exports).
export const blobErrText = async (err, fallback) => {
  try {
    const j = JSON.parse(await err?.response?.data?.text?.());
    return j.messageAr || j.message || fallback;
  } catch { return errText(err, fallback); }
};

export const R = {
  people: '/chat/people',
  unread: '/chat/unread',
  list: '/chat/conversations',
  direct: '/chat/conversations/direct',
  group: '/chat/conversations/group',
  conv: (id) => `/chat/conversations/${id}`,
  messages: (id) => `/chat/conversations/${id}/messages`,
  upload: (id) => `/chat/conversations/${id}/files`,
  files: (id) => `/chat/conversations/${id}/files`,
  read: (id) => `/chat/conversations/${id}/read`,
  mute: (id) => `/chat/conversations/${id}/mute`,
  members: (id) => `/chat/conversations/${id}/members`,
  member: (id, emp) => `/chat/conversations/${id}/members/${emp}`,
  admin: (id, emp) => `/chat/conversations/${id}/admins/${emp}`,
  exportChat: (id) => `/chat/conversations/${id}/export`,
  message: (id) => `/chat/messages/${id}`,
  file: (fid) => `/chat/files/${fid}`,
  thumb: (fid) => `/chat/files/${fid}/thumb`
};

// A phone notification opens the board with ?chat=<conversation id>: take
// it once (and drop it from the address) so a later visit to «المحادثات»
// opens the last conversation as usual.
export const chatFromLink = () => {
  try {
    const url = new URL(window.location.href);
    const id = url.searchParams.get('chat');
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
    url.searchParams.delete('chat');
    sessionStorage.setItem('chatActive', id);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    return id;
  } catch { return null; }
};

// A small JPEG preview of an image (≤ 640px), or null.
export const makeThumb = (file) => new Promise((resolve) => {
  if (!/^image\/(png|jpe?g|gif|webp|bmp)$/i.test(file.type)) { resolve(null); return; }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    try {
      const k = Math.min(1, 640 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => { URL.revokeObjectURL(url); resolve(b && b.size < 400 * 1024 ? b : null); }, 'image/jpeg', 0.78);
    } catch { URL.revokeObjectURL(url); resolve(null); }
  };
  img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
  img.src = url;
});

// Uploads one file as a message (with its preview for images).
export const uploadChatFile = async (api, conversationId, file, { caption, onProgress } = {}) => {
  const { data } = await api.post(R.upload(conversationId), file, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name || 'file'),
      'X-File-Type': file.type || 'application/octet-stream',
      ...(caption ? { 'X-Caption': encodeURIComponent(caption) } : {})
    },
    timeout: 0,
    onUploadProgress: (e) => { if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100)); }
  });
  const thumb = await makeThumb(file);
  if (thumb && data.message?.file?.id) {
    try {
      await api.post(R.thumb(data.message.file.id), thumb, { headers: { 'Content-Type': 'application/octet-stream' } });
      data.message.file.hasThumb = true;
    } catch { /* the full image is shown instead */ }
  }
  return data.message;
};

// Saves a blob from an authenticated GET.
export const saveBlob = (blob, name) => {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name || 'file';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 8000);
};
export const downloadChatFile = async (api, file) => {
  const res = await api.get(R.file(file.id), { responseType: 'blob', timeout: 0 });
  saveBlob(res.data, file.name);
};

// Blob URLs of previews, kept for the session.
const _blobs = new Map();
export const blobUrl = async (api, url) => {
  if (_blobs.has(url)) return _blobs.get(url);
  const p = api.get(url, { responseType: 'blob' }).then(r => URL.createObjectURL(r.data));
  _blobs.set(url, p);
  try { return await p; } catch (e) { _blobs.delete(url); throw e; }
};

// ── Presentation ──
export const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n || 0} B`);
export const extOf = (name) => (String(name || '').includes('.') ? String(name).split('.').pop().toLowerCase() : '');

// Kind of a file by extension → colour + short label on its card.
const KINDS = [
  { k: 'pdf', exts: ['pdf'], label: 'PDF', tone: 'red' },
  { k: 'cad', exts: ['dxf', 'dwg', 'svg', 'ai', 'eps', 'cdr', 'lbrn', 'lbrn2'], label: 'CAD', tone: 'cyan' },
  { k: '3d', exts: ['stl', 'obj', '3mf', 'step', 'stp', 'iges', 'igs', 'f3d', 'gcode', 'fbx', 'blend', 'skp'], label: '3D', tone: 'violet' },
  { k: 'slides', exts: ['ppt', 'pptx', 'key', 'odp'], label: 'عرض', tone: 'amber' },
  { k: 'sheet', exts: ['xls', 'xlsx', 'csv', 'ods'], label: 'جدول', tone: 'mint' },
  { k: 'doc', exts: ['doc', 'docx', 'odt', 'rtf', 'txt', 'md'], label: 'مستند', tone: 'blue' },
  { k: 'zip', exts: ['zip', 'rar', '7z', 'tar', 'gz'], label: 'مضغوط', tone: 'muted' },
  { k: 'video', exts: ['mp4', 'mov', 'avi', 'mkv', 'webm'], label: 'فيديو', tone: 'violet' },
  { k: 'audio', exts: ['mp3', 'wav', 'm4a', 'ogg'], label: 'صوت', tone: 'cyan' },
  { k: 'code', exts: ['ino', 'py', 'js', 'c', 'cpp', 'h', 'json', 'html', 'css'], label: 'كود', tone: 'mint' },
  { k: 'image', exts: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'heic', 'tif', 'tiff'], label: 'صورة', tone: 'amber' }
];
export const kindOf = (name) => {
  const e = extOf(name);
  return KINDS.find(x => x.exts.includes(e)) || { k: 'file', label: 'ملف', tone: 'muted' };
};

const TZ_OPTS = { timeZone: 'Asia/Riyadh' };
export const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', TZ_OPTS);
export const timeText = (d) => new Date(d).toLocaleTimeString('ar-SA-u-nu-latn', { ...TZ_OPTS, hour: '2-digit', minute: '2-digit' });
export const dayText = (d) => {
  const k = dayKey(d);
  if (k === dayKey(new Date())) return 'اليوم';
  if (k === dayKey(Date.now() - 864e5)) return 'أمس';
  return new Date(d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { ...TZ_OPTS, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
};
export const listTime = (d) => {
  if (!d) return '';
  const k = dayKey(d);
  if (k === dayKey(new Date())) return timeText(d);
  if (k === dayKey(Date.now() - 864e5)) return 'أمس';
  return new Date(d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { ...TZ_OPTS, day: 'numeric', month: 'short' });
};
export const initials = (name) => String(name || '؟').trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0)).join('');
const PALETTE = ['#2A4F7C', '#b45309', '#0e7490', '#7c3aed', '#15803d', '#be123c', '#4d7c0f', '#9333ea', '#0369a1', '#c2410c'];
export const colorOf = (id) => {
  let h = 0;
  String(id || '').split('').forEach(c => { h = (h * 31 + c.charCodeAt(0)) >>> 0; });
  return PALETTE[h % PALETTE.length];
};
// Links in message text.
export const splitLinks = (text) => String(text || '').split(/(https?:\/\/[^\s]+)/g);

// Section names in Arabic, for pages that don't pass their own labels.
export const SECTION_AR = {
  'Electronics and Programming': 'الإلكترونيات والبرمجة',
  'CNC Laser': 'ليزر CNC',
  'CNC Wood': 'خشب CNC',
  'CNC Metal': 'معادن CNC',
  '3D': 'الطباعة ثلاثية الأبعاد',
  'Robotic and AI': 'الروبوتات والذكاء الاصطناعي',
  "Kid's Club": 'نادي الأطفال',
  'Vinyl Cutting': 'قص الفينيل',
  'UV Printing and Sticker Making': 'طباعة UV والملصقات'
};
