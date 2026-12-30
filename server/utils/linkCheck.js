// Checks that an online link (a kit attachment hosted online — Google
// Drive, OneDrive, Canva, YouTube, a website…) opens for anyone: http(s)
// only, public hosts only (no internal / private addresses, re-checked on
// every redirect), up to 5 redirects, 10 seconds. A link that ends on a
// sign-in page is not public — the reviewers couldn't open it.
const dns = require('dns').promises;
const net = require('net');

const TIMEOUT = 10e3;
const MAX_HOPS = 5;
const LOGIN_HOSTS = [/^accounts\.google\.com$/i, /^login\.microsoftonline\.com$/i, /^login\.live\.com$/i, /^(www\.)?dropbox\.com$/i];
const LOGIN_PATH = /(servicelogin|signin|login|auth)/i;

const privateV4 = (ip) => {
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
};
const privateIp = (ip) => {
  if (net.isIPv4(ip)) return privateV4(ip);
  const x = ip.toLowerCase();
  if (x.startsWith('::ffff:')) return privateV4(x.slice(7));
  return x === '::1' || x === '::' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe8') || x.startsWith('fe9') || x.startsWith('fea') || x.startsWith('feb');
};
const publicHost = async (host) => {
  if (!host || /^localhost$/i.test(host) || /\.(local|internal|localhost)$/i.test(host)) return false;
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  return addrs.length > 0 && addrs.every(a => !privateIp(a.address));
};

const titleOf = (html) => {
  const m = /<title[^>]*>([^<]{1,300})<\/title>/i.exec(html || '');
  return m ? m[1].replace(/\s+/g, ' ').trim()
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>') : '';
};

// → { ok, status, finalUrl, title, reason } — reason: Arabic, when not ok.
const checkLink = async (raw) => {
  let url;
  try { url = new URL(String(raw || '').trim()); } catch { return { ok: false, reason: 'اكتب رابطًا صحيحًا يبدأ بـ https://' }; }
  if (!['http:', 'https:'].includes(url.protocol)) return { ok: false, reason: 'الرابط يجب أن يبدأ بـ https:// أو http://' };
  if (url.username || url.password) return { ok: false, reason: 'الرابط لا يجب أن يحتوي على اسم مستخدم أو كلمة مرور' };
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (!(await publicHost(url.hostname))) return { ok: false, reason: 'الرابط لا يفتح من الإنترنت (عنوان داخلي أو غير موجود)' };
    if (LOGIN_HOSTS.some(re => re.test(url.hostname)) && LOGIN_PATH.test(url.pathname)) {
      return { ok: false, status: 200, finalUrl: url.href, reason: 'الرابط يطلب تسجيل الدخول — اجعله متاحًا لكل من لديه الرابط ثم أعد التحقق' };
    }
    let res;
    try {
      res = await fetch(url.href, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT),
        headers: { 'User-Agent': 'Mozilla/5.0 (link check)', Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', Range: 'bytes=0-65535' }
      });
    } catch (err) {
      return { ok: false, reason: err?.name === 'TimeoutError' ? 'الموقع لم يستجب خلال 10 ثوانٍ — تأكد من الرابط وأعد المحاولة' : 'تعذّر الوصول إلى الرابط — تأكد منه وأعد المحاولة' };
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      try { url = new URL(res.headers.get('location'), url); } catch { return { ok: false, status: res.status, reason: 'الرابط يحوّل إلى عنوان غير صحيح' }; }
      res.body?.cancel?.().catch(() => {});
      continue;
    }
    const type = String(res.headers.get('content-type') || '');
    let title = '';
    if (res.ok && /html/i.test(type)) {
      try { title = titleOf((await res.text()).slice(0, 65536)); } catch { /* no title */ }
    } else res.body?.cancel?.().catch(() => {});
    if (res.ok || res.status === 206) return { ok: true, status: res.status, finalUrl: url.href, title: title.slice(0, 200) };
    const reason = res.status === 404 || res.status === 410 ? 'الرابط غير موجود (404) — ربما حُذف المحتوى'
      : res.status === 401 || res.status === 403 ? 'الرابط مقفل أو خاص — اجعله متاحًا لكل من لديه الرابط ثم أعد التحقق'
        : `الموقع رد بخطأ (${res.status}) — أعد المحاولة لاحقًا`;
    return { ok: false, status: res.status, finalUrl: url.href, reason };
  }
  return { ok: false, reason: 'الرابط يحوّل مرات كثيرة' };
};

module.exports = { checkLink, _test: { privateIp, titleOf } };
