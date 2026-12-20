import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { Modal } from '../TrainingKits/KitParts';
import GuestImport from './GuestImport';
import {
  errMsg, whenText, durText, shortAt, sizeText, PHASE, stars, waDigits, waMessage, waUrl, uploadRecording, openRecording
} from './meetShared';

const copy = async (text, what) => {
  try { await navigator.clipboard.writeText(text); toast.success(`نُسخ ${what}`); } catch { window.prompt('انسخ الرابط:', text); }
};

/**
 * One online meeting: start the room (host), the beneficiaries with their
 * personal links and what was sent to each (email / WhatsApp, invitation /
 * rating request), who opened and joined, the recording (upload in pieces,
 * play, download, share with the beneficiaries) and the ratings.
 */
const MeetingDetail = ({ api, base, id, scope, onBack, onEdit, onChanged, tick }) => {
  const [m, setM] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [quick, setQuick] = useState({ name: '', phone: '', email: '' });
  const [busy, setBusy] = useState('');
  const [up, setUp] = useState(null); // { name, p }
  const [cancelOpen, setCancelOpen] = useState(false);
  const [notify, setNotify] = useState(true);
  const [recUrl, setRecUrl] = useState('');
  const fileRef = useRef(null);
  const abortRef = useRef(null);
  const url = `${base}/${id}`;
  // onBack changes identity on every parent render — keep it out of load's deps.
  const backRef = useRef(onBack);
  backRef.current = onBack;

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(url);
      setM(data);
      setRecUrl(data.recordingUrl || '');
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر فتح الاجتماع'));
      backRef.current();
    }
  }, [api, url]);
  useEffect(() => { load(); }, [load, tick]);
  const apply = (data) => { setM(data); onChanged?.(); };

  if (!m) return <div className="tk-doc-loading">جارٍ التحميل…</div>;
  const phase = PHASE[m.phase];
  const cancelled = m.phase === 'cancelled';
  const started = new Date(m.startsAt).getTime() <= Date.now() || !!m.endedAt;
  const guests = m.guests;
  const notInvited = guests.filter(g => !g.inviteEmailAt && g.canEmail).length;
  const notRated = guests.filter(g => !g.rating && !g.rateEmailAt && g.canEmail).length;

  const act = async (key, fn, ok) => {
    setBusy(key);
    try {
      const { data } = await fn();
      if (data?.id) apply(data);
      if (ok) toast.success(typeof ok === 'function' ? ok(data) : ok);
      return data;
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر تنفيذ الطلب'));
      return null;
    } finally {
      setBusy('');
    }
  };
  const mailed = (d) => {
    const x = d?.mailed || {};
    return [x.sent ? `أُرسل ${x.sent} بريد` : 'لم يُرسل بريد', x.skipped ? `${x.skipped} بلا بريد صالح` : '', x.failed?.length ? `تعذّر ${x.failed.length}` : ''].filter(Boolean).join(' · ');
  };
  const addQuick = async () => {
    if (!quick.name.trim()) { toast.error('اكتب اسم المستفيد'); return; }
    if (!quick.phone.trim() && !quick.email.trim()) { toast.error('أضف رقم جوال أو بريدًا'); return; }
    const d = await act('add', () => api.post(`${url}/guests`, { guests: [quick] }), (x) => (x.added ? `أُضيف ${quick.name}` : 'موجود في القائمة'));
    if (d?.added) setQuick({ name: '', phone: '', email: '' });
  };
  const wa = async (g, kind) => {
    window.open(waUrl(g.phone, waMessage(kind, { meeting: m, guest: g })), '_blank', 'noopener');
    try {
      const { data } = await api.post(`${url}/guests/${g.id}/whatsapp`, { kind });
      setM(s => ({ ...s, guests: s.guests.map(x => (x.id === g.id ? data : x)) }));
    } catch { /* the message went; logging is best-effort */ }
  };
  const removeGuest = async (g) => {
    if (!window.confirm(`حذف ${g.name} من الاجتماع؟ يتوقف رابطه الخاص عن العمل.`)) return;
    await act('rm', () => api.delete(`${url}/guests/${g.id}`));
    load();
  };
  const pickFile = async (file) => {
    if (!file) return;
    if (!/^(video|audio)\//.test(file.type) && !/\.(webm|mp4|mkv|mov|m4a|mp3|ogg)$/i.test(file.name)) { toast.error('ارفع ملف فيديو أو صوت (WebM أو MP4…)'); return; }
    if (file.size > 2 * 1024 ** 3) { toast.error('حجم التسجيل أكبر من 2 جيجابايت'); return; }
    const ctl = new AbortController(); abortRef.current = ctl;
    setUp({ name: file.name, p: 0 });
    try {
      const data = await uploadRecording(api, url, file, (p) => setUp(u => (u ? { ...u, p } : u)), ctl.signal);
      apply(data);
      toast.success('رُفع التسجيل');
    } catch (err) {
      if (!ctl.signal.aborted) toast.error(errMsg(err, 'تعذّر رفع التسجيل'));
    } finally {
      setUp(null); abortRef.current = null;
    }
  };
  const doCancel = async () => {
    const d = await act('cancel', () => api.post(`${url}/cancel`, { notify }), (x) => (notify ? `أُلغي الاجتماع · ${mailed(x)}` : 'أُلغي الاجتماع'));
    if (d) setCancelOpen(false);
  };
  const doDelete = async () => {
    if (!window.confirm(`حذف «${m.title}» نهائيًا مع قائمة المستفيدين وتقييماتهم وتسجيله؟`)) return;
    const d = await act('del', () => api.delete(url), 'حُذف الاجتماع');
    if (d) onBack();
  };

  const rated = guests.filter(g => g.rating);
  return (
    <div className="om-detail">
      <div className="om-top">
        <button type="button" className="tk-btn ghost" onClick={onBack}>→ الاجتماعات</button>
        <span className="tk-sp" />
        {!cancelled && <button type="button" className="tk-btn" onClick={() => onEdit(m)}>✏️ تعديل</button>}
        {!cancelled && <button type="button" className="tk-btn" onClick={() => setCancelOpen(true)}>⛔ إلغاء الاجتماع</button>}
        <button type="button" className="tk-btn danger" onClick={doDelete} disabled={busy === 'del'}>🗑 حذف</button>
      </div>

      <section className="om-hero">
        <div>
          <p className="om-eyebrow"><span className="mono">{m.no}</span> · اجتماع أونلاين على Jitsi Meet</p>
          <h2>{m.title}</h2>
          <ul className="om-facts">
            <li>📅 {whenText(m.startsAt)}</li>
            <li>⏱ {durText(m.durationMin)}</li>
            <li>👤 {m.hostName}</li>
            <li><span className={`tk-pill ${phase.tone}`}>{phase.label}</span></li>
          </ul>
          {m.description && <p className="om-desc">{m.description}</p>}
        </div>
        {!cancelled && (
          <div className="om-start">
            <a className="tk-btn primary om-big" href={m.hostUrl} target="_blank" rel="noopener noreferrer">🎥 ابدأ الاجتماع</a>
            <button type="button" className="tk-btn" onClick={() => copy(m.roomUrl, 'رابط الغرفة')}>🔗 نسخ رابط الغرفة</button>
            {started && !m.endedAt && <button type="button" className="tk-btn" disabled={busy === 'end'} onClick={() => act('end', () => api.post(`${url}/end`), 'سُجّل انتهاء الاجتماع — يمكنك الآن طلب التقييم')}>✓ انتهى الاجتماع</button>}
          </div>
        )}
      </section>

      {!cancelled && (
        <details className="om-howto">
          <summary>كيف أدير الاجتماع وأسجّله؟</summary>
          <ol>
            <li>اضغط «ابدأ الاجتماع» قبل الموعد بدقائق. قد يطلب Jitsi تسجيل الدخول (Google أو GitHub) لتصبح مشرف الغرفة — بعدها يدخل المستفيدون.</li>
            <li>يفتح كل مستفيد رابطه الخاص ويضغط «انضم إلى الاجتماع» — يُفتح الدخول قبل الموعد بنصف ساعة، ولا يحتاج حسابًا.</li>
            <li>للتسجيل: من القائمة ⋯ ← «بدء التسجيل» ← «حفظ التسجيل على جهازي»، وعند الانتهاء يُحفظ ملف الفيديو في جهازك.</li>
            <li>بعد الاجتماع ارفع الملف في «التسجيل» أدناه (يُرفع على أجزاء ويحتمل حتى 2 جيجابايت)، أو الصق رابطه إن رفعته في Google Drive أو YouTube، ثم اطلب من المستفيدين تقييم الاجتماع.</li>
          </ol>
        </details>
      )}

      <section className="tk-panel">
        <div className="om-panel-head">
          <h3 className="tk-panel-title">المستفيدون <span className="tk-pill muted">{guests.length}</span></h3>
          <span className="tk-sp" />
          {!cancelled && <button type="button" className="tk-btn" onClick={() => setImportOpen(true)}>⤓ إضافة من قائمة</button>}
          {!cancelled && !started && <button type="button" className="tk-btn primary" disabled={!notInvited || busy === 'inv'} onClick={() => act('inv', () => api.post(`${url}/email`, { kind: 'invite', onlyNew: true }), mailed)}>✉️ إرسال الدعوة بالبريد ({notInvited})</button>}
          {!cancelled && started && <button type="button" className="tk-btn primary" disabled={!notRated || busy === 'rate'} onClick={() => act('rate', () => api.post(`${url}/email`, { kind: 'rate', onlyNew: true }), mailed)}>⭐ طلب التقييم بالبريد ({notRated})</button>}
        </div>
        {!cancelled && (
          <div className="om-quick">
            <input className="tk-in" placeholder="اسم المستفيد" value={quick.name} onChange={(e) => setQuick(q => ({ ...q, name: e.target.value }))} aria-label="اسم المستفيد" />
            <input className="tk-in" placeholder="الجوال 05…" dir="ltr" inputMode="tel" value={quick.phone} onChange={(e) => setQuick(q => ({ ...q, phone: e.target.value }))} aria-label="جوال المستفيد" />
            <input className="tk-in" placeholder="البريد الإلكتروني" dir="ltr" type="email" value={quick.email} onChange={(e) => setQuick(q => ({ ...q, email: e.target.value }))} aria-label="بريد المستفيد" onKeyDown={(e) => { if (e.key === 'Enter') addQuick(); }} />
            <button type="button" className="tk-add" onClick={addQuick} disabled={busy === 'add'}>＋ إضافة</button>
          </div>
        )}
        {!guests.length ? <p className="tk-empty">لم يُضف مستفيدون بعد — أضفهم واحدًا واحدًا أو من قائمة (لصق، طلبات التسجيل{scope === 'admin' ? '، نماذج الفاب لاب' : ''}).</p> : (
          <div className="om-guests">
            {guests.map(g => {
              const kind = started ? 'rate' : 'invite';
              const sentWa = kind === 'rate' ? g.rateWaAt : g.inviteWaAt;
              return (
                <div className={`om-guest${g.rating ? ' rated' : ''}`} key={g.id}>
                  <div className="om-g-who">
                    <b>{g.name}</b>
                    <span className="om-g-contact">{g.phone && <span dir="ltr">{g.phone}</span>}{g.email && <span dir="ltr">{g.email}</span>}</span>
                  </div>
                  <div className="om-g-chips">
                    {g.inviteEmailAt && <span className="om-chip" title={shortAt(g.inviteEmailAt)}>✉️ دُعي</span>}
                    {g.inviteWaAt && <span className="om-chip" title={shortAt(g.inviteWaAt)}>🟢 دُعي واتساب</span>}
                    {(g.rateEmailAt || g.rateWaAt) && !g.rating && <span className="om-chip" title={shortAt(g.rateEmailAt || g.rateWaAt)}>⭐ طُلب التقييم</span>}
                    {g.openedAt && !g.joinedAt && <span className="om-chip" title={shortAt(g.openedAt)}>👁 فتح الرابط</span>}
                    {g.joinedAt && <span className="om-chip ok" title={shortAt(g.joinedAt)}>✓ انضم{g.joinCount > 1 ? ` ×${g.joinCount}` : ''}</span>}
                    {g.rating && <span className="om-chip gold" title={g.comment || ''}>{stars(g.rating)}</span>}
                    {!g.inviteEmailAt && !g.inviteWaAt && !g.openedAt && <span className="om-chip muted">لم يُدعَ بعد</span>}
                  </div>
                  <div className="om-g-act">
                    {!cancelled && waDigits(g.phone) && !(kind === 'rate' && g.rating) && (
                      <button type="button" className={`tk-btn sm om-wa${sentWa ? ' done' : ''}`} onClick={() => wa(g, kind)} title={kind === 'rate' ? 'طلب التقييم عبر واتساب' : 'الدعوة عبر واتساب'}>
                        🟢 {kind === 'rate' ? 'تقييم' : 'دعوة'}{sentWa ? ' ✓' : ''}
                      </button>
                    )}
                    <button type="button" className="tk-ibtn" onClick={() => copy(g.link, `رابط ${g.name}`)} title="نسخ رابطه الخاص" aria-label={`نسخ رابط ${g.name}`}>🔗</button>
                    {!cancelled && <button type="button" className="tk-ibtn danger" onClick={() => removeGuest(g)} title="حذف" aria-label={`حذف ${g.name}`}>🗑</button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {!cancelled && (
        <section className="tk-panel">
          <div className="om-panel-head">
            <h3 className="tk-panel-title">🎬 التسجيل</h3>
            <span className="tk-sp" />
            <label className="om-switch">
              <input type="checkbox" checked={m.shareRecording} disabled={busy === 'share'} onChange={(e) => act('share', () => api.put(url, { shareRecording: e.target.checked }), e.target.checked ? 'يظهر التسجيل في صفحات المستفيدين' : 'أُخفي التسجيل عن المستفيدين')} />
              مشاركة التسجيل مع المستفيدين
            </label>
          </div>
          {m.recording ? (
            <div className="om-rec">
              <span className="om-rec-ico">🎞</span>
              <div><b>{m.recording.name}</b><span>{sizeText(m.recording.size)} · رُفع {shortAt(m.recording.at)}</span></div>
              <span className="tk-sp" />
              <button type="button" className="tk-btn" onClick={() => openRecording(api, url, { play: true }).catch(err => toast.error(errMsg(err, 'تعذّر فتح التسجيل')))}>▶ تشغيل</button>
              <button type="button" className="tk-btn" onClick={() => openRecording(api, url).catch(err => toast.error(errMsg(err, 'تعذّر التنزيل')))}>⬇ تنزيل</button>
              <button type="button" className="tk-ibtn danger" title="حذف التسجيل" aria-label="حذف التسجيل" onClick={() => window.confirm('حذف ملف التسجيل؟') && act('rec-del', () => api.delete(`${url}/recording`), 'حُذف التسجيل')}>🗑</button>
            </div>
          ) : up ? (
            <div className="om-up" role="status">
              <div className="om-up-row"><b>جارٍ رفع {up.name}</b><span className="mono">{Math.floor(up.p * 100)}%</span><button type="button" className="tk-btn sm ghost" onClick={() => abortRef.current?.abort()}>إيقاف</button></div>
              <div className="tk-meter lg"><i style={{ width: `${Math.floor(up.p * 100)}%` }} /></div>
            </div>
          ) : (
            <button type="button" className="tk-drop om-drop" onClick={() => fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('over'); }}
              onDragLeave={(e) => e.currentTarget.classList.remove('over')}
              onDrop={(e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); pickFile(e.dataTransfer.files[0]); }}>
              <span className="big">⬆</span><b>ارفع تسجيل الاجتماع</b><span>ملف الفيديو الذي حفظه Jitsi في جهازك (WebM أو MP4) — حتى 2 جيجابايت.</span>
            </button>
          )}
          <input ref={fileRef} type="file" accept="video/*,audio/*,.webm,.mp4,.mkv,.mov" hidden onChange={(e) => { pickFile(e.target.files[0]); e.target.value = ''; }} />
          <div className="om-link">
            <label className="tk-lbl" htmlFor="om-rec-url">أو رابط التسجيل (Google Drive، YouTube…)</label>
            <div className="om-link-row">
              <input id="om-rec-url" className="tk-in" dir="ltr" placeholder="https://" value={recUrl} onChange={(e) => setRecUrl(e.target.value)} />
              <button type="button" className="tk-btn" disabled={busy === 'url' || recUrl.trim() === (m.recordingUrl || '')} onClick={() => act('url', () => api.put(url, { recordingUrl: recUrl.trim() }), 'حُفظ الرابط')}>حفظ</button>
              {m.recordingUrl && <a className="tk-ibtn" href={m.recordingUrl} target="_blank" rel="noopener noreferrer" title="فتح الرابط" aria-label="فتح رابط التسجيل">↗</a>}
            </div>
          </div>
        </section>
      )}

      <section className="tk-panel">
        <h3 className="tk-panel-title">⭐ تقييم المستفيدين لـ{m.hostName}</h3>
        {!rated.length ? <p className="tk-empty">{started ? 'لا توجد تقييمات بعد — أرسل طلب التقييم بالبريد أو الواتساب.' : 'يُفتح التقييم للمستفيدين عند بدء الاجتماع.'}</p> : (
          <div className="om-rating">
            <div className="om-avg"><b>{m.rating.avg}</b><span className="om-stars">{stars(m.rating.avg)}</span><small>{rated.length} من {guests.length} قيّموا</small></div>
            <div className="om-dist">
              {[5, 4, 3, 2, 1].map(n => {
                const c = m.rating.dist[n - 1];
                return <div key={n}><span>{n} ★</span><i><em style={{ width: `${rated.length ? (c / rated.length) * 100 : 0}%` }} /></i><b>{c}</b></div>;
              })}
            </div>
            <ul className="om-comments">
              {rated.map(g => <li key={g.id}><span className="om-stars">{stars(g.rating)}</span> <b>{g.name}</b>{g.comment ? <p>{g.comment}</p> : null}</li>)}
            </ul>
          </div>
        )}
      </section>

      {importOpen && <GuestImport api={api} base={base} scope={scope} existing={guests}
        onClose={() => setImportOpen(false)}
        onAdd={async (list) => {
          const d = await act('import', () => api.post(`${url}/guests`, { guests: list }), (x) => `أُضيف ${x.added}${x.skipped ? ` · ${x.skipped} موجودون مسبقًا` : ''}${x.invalid?.length ? ` · ${x.invalid.length} بلا بيانات تواصل` : ''}`);
          if (d) setImportOpen(false);
        }} />}
      {cancelOpen && (
        <Modal onClose={() => setCancelOpen(false)} labelledBy="om-cancel-title">
          <h3 id="om-cancel-title">إلغاء «{m.title}»؟</h3>
          <p>يبقى الاجتماع في القائمة ملغى، وتتوقف روابط المستفيدين عن الدخول.</p>
          <label className="om-switch"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> إبلاغ من دُعوا بالبريد</label>
          <div className="tk-modal-actions">
            <button type="button" className="tk-btn ghost" onClick={() => setCancelOpen(false)}>تراجع</button>
            <button type="button" className="tk-btn danger" onClick={doCancel} disabled={busy === 'cancel'}>إلغاء الاجتماع</button>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default MeetingDetail;
