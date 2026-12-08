const fs = require('fs');
const path = require('path');

// The transcript of a chat conversation — printed to PDF, or saved as
// «المحادثة.html» inside the ZIP export next to its files.

const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const _logo = {};
const logo = (name) => {
  if (_logo[name] === undefined) {
    try { _logo[name] = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'public', name)).toString('base64')}`; }
    catch { _logo[name] = null; }
  }
  return _logo[name];
};
const TZ = 'Asia/Riyadh';
const fmtDay = (d) => new Date(d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtTime = (d) => new Date(d).toLocaleTimeString('ar-SA-u-nu-latn', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const fmtShort = (d) => new Date(d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n || 0} B`);
const ext = (name) => (String(name || '').split('.').pop() || '').slice(0, 5).toUpperCase();
const linkify = (s) => esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\r?\n/g, '<br>');

/**
 * conv      { title, type, members: [{ name, role, active }] }
 * messages  [{ senderId, senderName, kind, body, file: { name, size, mime }, deleted, createdAt }]
 * opts      { exportedBy, from, to, me, fileHref(m) → link in ZIP mode,
 *             imageSrc(m) → data URL / relative path to show the image }
 */
const renderChatTranscript = (conv, messages, opts = {}) => {
  const { exportedBy = '', from, to, me, fileHref, imageSrc } = opts;
  const people = conv.members || [];
  const files = messages.filter(m => m.kind === 'file' && !m.deleted).length;
  let lastDay = '';
  const rows = messages.map((m) => {
    const d = dayKey(m.createdAt);
    const sep = d !== lastDay ? `<div class="day"><span>${esc(fmtDay(m.createdAt))}</span></div>` : '';
    lastDay = d;
    if (m.kind === 'system') return `${sep}<div class="sys">${esc(m.body)} · ${esc(fmtTime(m.createdAt))}</div>`;
    const mine = me && m.senderId === me;
    let content;
    if (m.deleted) content = '<div class="gone">حُذفت هذه الرسالة</div>';
    else if (m.kind === 'file') {
      const src = imageSrc ? imageSrc(m) : null;
      const href = fileHref ? fileHref(m) : null;
      const card = `<div class="file"><span class="ext">${esc(ext(m.file?.name) || 'FILE')}</span><span class="fn"><b>${href ? `<a href="${esc(href)}">${esc(m.file?.name)}</a>` : esc(m.file?.name)}</b><small>${esc(fmtSize(m.file?.size))}</small></span></div>`;
      content = `${src ? `<div class="img">${href ? `<a href="${esc(href)}">` : ''}<img src="${esc(src)}" alt="${esc(m.file?.name)}">${href ? '</a>' : ''}</div>` : ''}${card}${m.body ? `<div class="txt">${linkify(m.body)}</div>` : ''}`;
    } else content = `<div class="txt">${linkify(m.body)}</div>`;
    return `${sep}<div class="msg ${mine ? 'me' : ''}"><div class="meta"><b>${esc(m.senderName || '—')}</b><time>${esc(fmtTime(m.createdAt))}</time></div><div class="bub">${content}</div></div>`;
  }).join('');
  const period = messages.length
    ? `${fmtShort(from || messages[0].createdAt)} — ${fmtShort(to || messages[messages.length - 1].createdAt)}`
    : 'لا توجد رسائل';
  const fablab = logo('fablab.png'); const found = logo('found.png');
  return `<!DOCTYPE html>
<html dir="rtl" lang="ar"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(conv.title)} — محادثة</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=JetBrains+Mono:wght@500&display=swap">
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#eef1f5;color:#0f172a;font-family:'IBM Plex Sans Arabic','Segoe UI',Tahoma,sans-serif;font-size:13px;line-height:1.7}
  .page{max-width:900px;margin:0 auto;background:#fff;min-height:100vh}
  .band{background:linear-gradient(135deg,#0f1726,#1c3553 60%,#2A4F7C);color:#fff;padding:20px 26px;border-bottom:4px solid #EE2329}
  .top{display:flex;justify-content:space-between;align-items:center;gap:12px}
  .logos{display:flex;gap:10px;align-items:center}.logos img{height:38px;background:#fff;border-radius:8px;padding:3px 6px}
  .band small{opacity:.75}
  h1{margin:10px 0 2px;font-size:22px}
  .facts{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:8px;font-size:12.5px;opacity:.9}
  .who{padding:14px 26px;border-bottom:1px solid #e2e8f0;display:flex;flex-wrap:wrap;gap:6px}
  .who span{padding:2px 10px;border-radius:999px;background:#f1f5f9;font-size:12px}
  .who span.adm{background:#fee2e2;color:#991b1b}
  .who span.off{opacity:.55;text-decoration:line-through}
  .chat{padding:10px 26px 30px}
  .day{text-align:center;margin:18px 0 8px;break-after:avoid}
  .day span{display:inline-block;padding:3px 14px;border-radius:999px;background:#e8eef6;color:#1f3d63;font-size:12px;font-weight:600}
  .sys{text-align:center;color:#64748b;font-size:12px;margin:6px 0}
  .msg{display:flex;flex-direction:column;align-items:flex-start;margin:8px 0;break-inside:avoid}
  .msg.me{align-items:flex-end}
  .meta{display:flex;gap:8px;font-size:11.5px;color:#64748b;margin:0 4px 2px}
  .meta b{color:#0f172a}
  .bub{max-width:78%;padding:8px 12px;border-radius:14px;background:#f1f5f9;border:1px solid #e2e8f0}
  .msg.me .bub{background:#fff1f1;border-color:#fecaca}
  .txt{white-space:normal;word-wrap:break-word}
  .gone{color:#94a3b8;font-style:italic}
  .img img{max-width:320px;max-height:260px;border-radius:10px;display:block;margin-bottom:6px}
  .file{display:flex;gap:10px;align-items:center;padding:6px 8px;border-radius:10px;background:#fff;border:1px solid #e2e8f0}
  .ext{min-width:42px;padding:6px 4px;text-align:center;border-radius:8px;background:#1f3d63;color:#fff;font:600 11px 'JetBrains Mono',monospace}
  .fn{display:grid}.fn b{unicode-bidi:plaintext;text-align:right}.fn small{color:#64748b;font-family:'JetBrains Mono',monospace;font-size:11px;direction:ltr;unicode-bidi:isolate;text-align:right}
  a{color:#1d4ed8}
  .foot{padding:14px 26px;border-top:1px solid #e2e8f0;color:#64748b;font-size:11.5px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
  @page{size:A4;margin:10mm}
  @media print{body{background:#fff}.page{max-width:none}}
</style></head>
<body><div class="page">
  <header class="band">
    <div class="top">
      <div class="logos">${fablab ? `<img src="${fablab}" alt="FabLab">` : ''}${found ? `<img src="${found}" alt="">` : ''}</div>
      <small>تصدير محادثة · ${esc(fmtShort(new Date()))}</small>
    </div>
    <h1>${esc(conv.title)}</h1>
    <div class="facts">
      <span>${conv.type === 'group' ? 'مجموعة' : 'محادثة خاصة'}</span>
      <span>الفترة: ${esc(period)}</span>
      <span>${messages.filter(m => m.kind !== 'system').length} رسالة · ${files} ملف</span>
      ${exportedBy ? `<span>صدّرها: ${esc(exportedBy)}</span>` : ''}
    </div>
  </header>
  <div class="who">${people.map(p => `<span class="${p.role === 'admin' ? 'adm' : ''} ${p.active === false ? 'off' : ''}">${esc(p.name)}${p.role === 'admin' && conv.type === 'group' ? ' · مشرف' : ''}</span>`).join('')}</div>
  <div class="chat">${rows || '<div class="sys">لا توجد رسائل في هذه الفترة</div>'}</div>
  <div class="foot"><span>فاب لاب الأحساء — محادثات الموظفين</span><span>${esc(conv.title)}</span></div>
</div></body></html>`;
};

module.exports = { renderChatTranscript, fmtSize };
