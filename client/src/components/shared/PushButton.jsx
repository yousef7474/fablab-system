import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'react-toastify';
import {
  pushState, enablePush, disablePush, sendTestPush, syncPush, currentEndpoint,
  isIOS, canInstall, promptInstall
} from '../../utils/push';
import './PushButton.css';

// «إشعارات الجوال» — the header button of every team board. Opens a small
// window to turn this device's notifications on/off, send a test, and (on
// an iPhone in Safari) shows how to add the app to the Home Screen first.
// A one-time banner nudges phones that haven't turned it on yet.
const NUDGE_KEY = 'pushNudgeDismissedAt';
const NUDGE_DAYS = 14;
const fmtDate = (v) => {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};
const isAndroid = () => /android/i.test(navigator.userAgent || '');
const isPhone = () => /iphone|ipad|ipod|android/i.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const BellPhone = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="2" width="11" height="20" rx="2.5" /><path d="M9 18.5h3" /><path d="M19.5 8.5a3 3 0 0 0-6 0c0 3-1.3 4-1.3 4h8.6s-1.3-1-1.3-4" /><path d="M17.3 14.6a.9.9 0 0 1-1.6 0" /></svg>
);
const ShareIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4" /><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" /></svg>
);
const PlusSquare = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="M12 8v8M8 12h8" /></svg>
);

// chat: the account has «المحادثات» (employees, the manager) — new chat
// messages reach the phone too.
const PushButton = ({ api, isRTL = true, className = '', nudge = true, bell = false, chat = true }) => {
  const [state, setState] = useState('loading');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [devices, setDevices] = useState([]);
  const [theme, setTheme] = useState('light');
  const [showNudge, setShowNudge] = useState(false);
  const btnRef = useRef(null);
  const T = (ar, en) => (isRTL ? ar : en);
  // bell: true / 'manager' → the manager board; 'pm' → the project manager's board.
  const bellBoard = bell === 'pm' ? 'لوحة إدارة المشاريع' : (bell ? 'لوحة المدير' : '');

  const refresh = useCallback(async () => {
    const s = await pushState();
    setState(s);
    return s;
  }, []);

  useEffect(() => {
    let live = true;
    (async () => {
      // Bind this device to the signed-in account when already allowed.
      await syncPush(api);
      const s = await pushState();
      if (!live) return;
      setState(s);
      if (nudge && isPhone() && (s === 'off' || s === 'ios-install')) {
        const at = Number(localStorage.getItem(NUDGE_KEY) || 0);
        if (!at || Date.now() - at > NUDGE_DAYS * 864e5) setShowNudge(true);
      }
    })();
    return () => { live = false; };
  }, [api, nudge]);

  const loadDevices = useCallback(async () => {
    try {
      const ep = await currentEndpoint();
      const { data } = await api.get('/push/mine', { params: ep ? { endpoint: ep } : {} });
      setDevices(data.devices || []);
    } catch { setDevices([]); }
  }, [api]);

  const openPanel = () => {
    const host = btnRef.current && btnRef.current.closest('[data-theme]');
    setTheme((host && host.getAttribute('data-theme')) || document.documentElement.getAttribute('data-theme') || 'light');
    setOpen(true);
    setShowNudge(false);
    refresh();
    loadDevices();
  };
  const dismissNudge = () => { localStorage.setItem(NUDGE_KEY, String(Date.now())); setShowNudge(false); };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const turnOn = async () => {
    setBusy(true);
    try {
      const r = await enablePush(api);
      setState(r.state);
      if (r.ok) {
        toast.success(T('تم تفعيل الإشعارات على هذا الجهاز', 'Notifications are on for this device'));
        loadDevices();
      } else if (r.state === 'denied') {
        toast.error(T('تم رفض الإذن — فعّله من إعدادات الجهاز', 'Permission denied — allow it in the device settings'));
      }
    } catch (err) {
      toast.error(T('تعذّر تفعيل الإشعارات، حاول مرة أخرى', 'Could not turn notifications on, try again'));
    } finally { setBusy(false); }
  };
  const turnOff = async () => {
    setBusy(true);
    try {
      await disablePush(api);
      setState('off');
      loadDevices();
      toast.info(T('تم إيقاف الإشعارات على هذا الجهاز', 'Notifications are off for this device'));
    } finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true);
    try {
      const r = await sendTestPush(api);
      if (r.ok) toast.success(T('أُرسل إشعار تجريبي — سيصل خلال ثوانٍ', 'Test sent — it arrives in a few seconds'));
      else toast.error(T('لم يصل الإشعار لأي جهاز — أعد التفعيل', 'No device got it — turn it on again'));
    } catch { toast.error(T('تعذّر الإرسال', 'Could not send')); } finally { setBusy(false); }
  };
  const install = async () => { await promptInstall(); refresh(); };

  const on = state === 'on';
  const platformName = (p) => ({ ios: T('آيفون', 'iPhone'), android: T('أندرويد', 'Android'), desktop: T('متصفح الحاسب', 'Desktop browser') })[p] || p;

  const panel = open && createPortal(
    <div className="pb-overlay" data-theme={theme} dir={isRTL ? 'rtl' : 'ltr'} onClick={() => setOpen(false)}>
      <div className="pb-modal" role="dialog" aria-modal="true" aria-labelledby="pb-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="pb-close" onClick={() => setOpen(false)} aria-label={T('إغلاق', 'Close')}>×</button>
        <div className={`pb-hero ${on ? 'is-on' : ''}`}>
          <span className="pb-hero-icon"><BellPhone /></span>
          <div>
            <h3 id="pb-title" className="pb-title">{T('إشعارات الجوال', 'Phone notifications')}</h3>
            <p className="pb-sub">{T(
              `تصلك على هذا الجهاز ${[bellBoard && `إشعارات الجرس في ${bellBoard}`, chat && 'رسائل المحادثات'].filter(Boolean).join(' و')}${bellBoard || chat ? '، و' : ''}نفس الإشعارات التي تصل إلى بريدك — فورًا.`,
              `Get ${[bellBoard && 'your board\'s bell notifications', chat && 'chat messages'].filter(Boolean).join(', ')}${bellBoard || chat ? ' and ' : ''}your e-mail notifications, instantly, on this device.`
            )}</p>
          </div>
        </div>

        {state === 'loading' && <p className="pb-text">…</p>}

        {state === 'on' && (
          <>
            <div className="pb-status is-on"><i />{T('مفعّلة على هذا الجهاز', 'On for this device')}</div>
            <div className="pb-actions">
              <button type="button" className="pb-primary" onClick={test} disabled={busy}>{T('إرسال إشعار تجريبي', 'Send a test')}</button>
              <button type="button" className="pb-ghost" onClick={turnOff} disabled={busy}>{T('إيقاف على هذا الجهاز', 'Turn off here')}</button>
            </div>
            {isAndroid() && (
              // Android shows a web app's notification on top of the screen only
              // when its category allows «pop on screen» — Chrome creates the
              // category without it, and only the user can turn it on.
              <details className="pb-tip">
                <summary>{T('يصل الإشعار في القائمة العلوية فقط ولا يظهر منبثقًا على الشاشة؟', 'Arrives in the shade only, no pop-up on screen?')}</summary>
                <p className="pb-text">{T('أندرويد يقرّر ذلك من إعدادات الإشعارات في الجوال نفسه، وتُفعَّل مرة واحدة:', 'Android decides this from the phone\'s notification settings — turn it on once:')}</p>
                <ol className="pb-steps">
                  <li><span>{T('اضغط «إرسال إشعار تجريبي»، ثم اضغط مطولًا على الإشعار حين يصل في القائمة العلوية', 'Send a test, then long-press the notification in the shade')}</span></li>
                  <li><span>{T('اضغط ⚙ «الإعدادات» أو «إعدادات الإشعارات» (أو: الإعدادات ← التطبيقات ← «فاب لاب» أو Chrome ← الإشعارات)', 'Tap ⚙ Settings (or: Settings → Apps → «فاب لاب» or Chrome → Notifications)')}</span></li>
                  <li><span>{T('اختر الفئة التي يصل منها الإشعار (اسم موقعنا أو «عام») واجعلها «تنبيه / Alerting» لا «صامت»', 'Open the category the notification uses (our site or «General») and set it to «Alerting», not «Silent»')}</span></li>
                  <li><span>{T('فعّل «الظهور على الشاشة» أو «إظهار كنافذة منبثقة» (Pop on screen)، ويفضّل تفعيل الصوت', 'Turn on «Pop on screen» (and sound)')}</span></li>
                </ol>
                <p className="pb-text pb-small">{T('سامسونج: الإعدادات ← الإشعارات ← «نمط الإشعارات المنبثقة» = موجز أو مفصّل. وللوصول الفوري: الإعدادات ← التطبيقات ← «فاب لاب» أو Chrome ← البطارية ← «غير مقيّد»، وتأكّد أن «عدم الإزعاج» متوقف.', 'Samsung: Settings → Notifications → «Notification pop-up style» = Brief or Detailed. For instant delivery: the app (or Chrome) → Battery → «Unrestricted», and Do Not Disturb off.')}</p>
              </details>
            )}
          </>
        )}

        {state === 'off' && (
          <>
            <ul className="pb-points">
              {bellBoard && <li>{T(`كل إشعار جديد في جرس ${bellBoard}`, 'Every new bell notification of your board')}</li>}
              {chat && <li>{T('رسائل المحادثات الخاصة والمجموعات (ويمكن كتم أي محادثة)', 'Chat and group messages (any chat can be muted)')}</li>}
              <li>{T('الاعتمادات والطلبات والمهام الجديدة', 'New approvals, requests and tasks')}</li>
              <li>{T('ردود المدير ومدير المشاريع على أعمالك', 'Replies from the manager and the PM')}</li>
              <li>{T('يفتح الإشعار الصفحة المرتبطة مباشرة', 'A tap opens the related page')}</li>
            </ul>
            <div className="pb-actions">
              <button type="button" className="pb-primary" onClick={turnOn} disabled={busy}>{busy ? '…' : T('تفعيل الإشعارات', 'Turn on notifications')}</button>
              {canInstall() && <button type="button" className="pb-ghost" onClick={install}>{T('تثبيت التطبيق', 'Install the app')}</button>}
            </div>
          </>
        )}

        {state === 'ios-install' && (
          <>
            <p className="pb-text">{T('على الآيفون تعمل الإشعارات من التطبيق المثبّت على الشاشة الرئيسية (iOS 16.4 أو أحدث):', 'On iPhone, notifications work from the app on your Home Screen (iOS 16.4+):')}</p>
            <ol className="pb-steps">
              <li><span className="pb-step-icon"><ShareIcon /></span><span>{T('اضغط زر «مشاركة» أسفل Safari', 'Tap «Share» in Safari')}</span></li>
              <li><span className="pb-step-icon"><PlusSquare /></span><span>{T('اختر «إضافة إلى الشاشة الرئيسية» ثم «إضافة»', 'Choose «Add to Home Screen», then «Add»')}</span></li>
              <li><span className="pb-step-icon"><img src="/icons/apple-touch-icon.png" alt="" /></span><span>{T('افتح «فاب لاب» من الشاشة الرئيسية وسجّل الدخول', 'Open «فاب لاب» from the Home Screen and sign in')}</span></li>
              <li><span className="pb-step-icon"><BellPhone /></span><span>{T('اضغط هذا الزر من جديد ثم «تفعيل الإشعارات»', 'Tap this button again, then «Turn on»')}</span></li>
            </ol>
          </>
        )}

        {state === 'denied' && (
          <div className="pb-warn">
            {isIOS()
              ? T('الإشعارات محظورة. افتح «الإعدادات» ← «الإشعارات» ← «فاب لاب» وفعّل «السماح بالإشعارات»، ثم عد إلى هنا.', 'Notifications are blocked. Open Settings → Notifications → فاب لاب and allow them, then come back.')
              : T('الإشعارات محظورة لهذا الموقع. اسمح بها من قفل العنوان في المتصفح (إعدادات الموقع ← الإشعارات)، ثم أعد المحاولة.', 'Notifications are blocked for this site. Allow them from the address-bar lock (Site settings → Notifications), then try again.')}
          </div>
        )}

        {state === 'unsupported' && (
          <div className="pb-warn">{T('هذا المتصفح لا يدعم الإشعارات. استخدم Safari على الآيفون، أو Chrome على الأندرويد والحاسب.', 'This browser has no push support. Use Safari on iPhone, or Chrome on Android and desktop.')}</div>
        )}

        {devices.length > 0 && (
          <div className="pb-devices">
            <div className="pb-devices-h">{T('أجهزتك المفعّلة', 'Your devices')} <b>{devices.length}</b></div>
            {devices.map(d => (
              <div key={d.id} className="pb-device">
                <span>{platformName(d.platform)}{d.current ? T(' · هذا الجهاز', ' · this device') : ''}</span>
                <small dir="ltr">{fmtDate(d.lastSuccessAt || d.createdAt)}</small>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body
  );

  const nudgeBar = showNudge && !open && createPortal(
    <div className="pb-nudge" dir={isRTL ? 'rtl' : 'ltr'} role="status">
      <span className="pb-nudge-icon"><BellPhone /></span>
      <span className="pb-nudge-text">{state === 'ios-install'
        ? T('ثبّت التطبيق على الشاشة الرئيسية لتصلك الإشعارات على جوالك', 'Add the app to your Home Screen to get notifications')
        : T('فعّل إشعارات الجوال لتصلك الطلبات والاعتمادات فورًا', 'Turn on phone notifications to get requests instantly')}</span>
      <button type="button" className="pb-nudge-go" onClick={openPanel}>{state === 'ios-install' ? T('كيف؟', 'How?') : T('تفعيل', 'Turn on')}</button>
      <button type="button" className="pb-nudge-x" onClick={dismissNudge} aria-label={T('لاحقًا', 'Later')}>×</button>
    </div>,
    document.body
  );

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`pb-btn ${className} ${on ? 'is-on' : ''}`}
        onClick={openPanel}
        title={on ? T('إشعارات الجوال مفعّلة', 'Phone notifications on') : T('إشعارات الجوال', 'Phone notifications')}
        aria-label={T('إشعارات الجوال', 'Phone notifications')}
      >
        <BellPhone />
        <span className={`pb-dot ${on ? 'is-on' : ''}`} aria-hidden="true" />
      </button>
      {panel}
      {nudgeBar}
    </>
  );
};

export default PushButton;
