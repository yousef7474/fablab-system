// Web Push on this device for the team's app. The API instance passed in
// carries the right token (adminApi / employeeApi).
const SW_URL = '/sw.js';
// Set when the user turns notifications off here, so a later board load
// doesn't quietly turn them back on.
const OPT_OUT = 'pushOptOut';

export const isIOS = () => {
  const ua = navigator.userAgent || '';
  return /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
};
export const isStandalone = () => (
  (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true
);
export const pushSupported = () => (
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
);

export const registerSW = () => {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  return navigator.serviceWorker.register(SW_URL, { scope: '/', updateViaCache: 'none' }).catch(() => null);
};

const swReady = async () => {
  await registerSW();
  return navigator.serviceWorker.ready;
};

const keyBytes = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
};

const platform = () => (isIOS() ? 'ios' : /android/i.test(navigator.userAgent) ? 'android' : 'desktop');

// 'unsupported' | 'ios-install' (iPhone in Safari: add to Home Screen first)
// | 'denied' | 'off' | 'on'
export const pushState = async () => {
  if (!pushSupported()) return (isIOS() && !isStandalone()) ? 'ios-install' : 'unsupported';
  if (isIOS() && !isStandalone()) return 'ios-install';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = reg && await reg.pushManager.getSubscription();
    return sub && Notification.permission === 'granted' ? 'on' : 'off';
  } catch {
    return 'off';
  }
};

export const currentEndpoint = async () => {
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = reg && await reg.pushManager.getSubscription();
    return sub ? sub.endpoint : '';
  } catch { return ''; }
};

// Must run from a tap (iOS asks for permission only on a user gesture).
export const enablePush = async (api) => {
  localStorage.removeItem(OPT_OUT);
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, state: perm === 'denied' ? 'denied' : 'off' };
  const reg = await swReady();
  const { data } = await api.get('/push/config');
  const key = keyBytes(data.publicKey);
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with another server key can't be used — renew it.
  if (sub && sub.options && sub.options.applicationServerKey) {
    const old = new Uint8Array(sub.options.applicationServerKey);
    if (old.length !== key.length || old.some((v, i) => v !== key[i])) { await sub.unsubscribe(); sub = null; }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const res = await api.post('/push/subscribe', { subscription: sub.toJSON(), platform: platform() });
  return { ok: true, state: 'on', devices: res.data && res.data.devices };
};

export const disablePush = async (api) => {
  localStorage.setItem(OPT_OUT, '1');
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub) {
    await api.post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  return { ok: true, state: 'off' };
};

export const sendTestPush = (api) => api.post('/push/test').then(r => r.data);

// On a board's load: bind this device to the signed-in account (the same
// phone may now belong to another account, or was signed out) — silent, and
// only when notifications were already allowed here.
export const syncPush = async (api) => {
  try {
    if (!pushSupported() || Notification.permission !== 'granted') return false;
    if (isIOS() && !isStandalone()) return false;
    if (localStorage.getItem(OPT_OUT)) return false;
    const reg = await swReady();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { data } = await api.get('/push/config');
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(data.publicKey) });
    }
    await api.post('/push/subscribe', { subscription: sub.toJSON(), platform: platform() });
    return true;
  } catch { return false; /* offline / signed out / needs a tap */ }
};

// Sign-out: stop this device's notifications without needing the token
// (the server drops the row on the push service's next 410).
export const dropLocalPush = () => {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.getRegistration('/')
    .then(r => r && r.pushManager.getSubscription())
    .then(s => s && s.unsubscribe())
    .catch(() => {});
};

// Android / desktop Chrome: offer «install» from our own button.
let installEvent = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; });
  window.addEventListener('appinstalled', () => { installEvent = null; });
}
export const canInstall = () => !!installEvent && !isStandalone();
export const promptInstall = async () => {
  if (!installEvent) return false;
  installEvent.prompt();
  const choice = await installEvent.userChoice.catch(() => null);
  installEvent = null;
  return !!(choice && choice.outcome === 'accepted');
};
