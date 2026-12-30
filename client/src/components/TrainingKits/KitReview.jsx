import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { fmtDateTime, fmtDay, humanSize } from './kitModel';
import { AutoArea, AuthedImage, Portal, useBodyLock, KitHistory, StatusPill, Modal, ActivityNote, WithdrawalNote } from './KitParts';
import { downloadFile, fetchDocument, printDocument, errorText } from './kitApi';
import { KIT_KIND, numberOfDoc, g } from './kinds';
import { LevelsStrip } from './KitLevels';
import './TrainingKits.css';

/**
 * A submitted kit / plan for its reviewers (scope 'pm' = مسؤول إدارة
 * المشاريع, 'admin' = manager) or its owner (scope 'mine'): the document of
 * any version, the edit history with every comment, all files, and — when
 * it is their turn — the approve / return decision. The manager can also
 * delete it.
 */
// extraActions(doc) — more top-bar buttons (e.g. «طلب ورشة» on an
// approved kit).
// managerPart — the manager fills part of the document while reviewing it
// (the financial request's pricing / funding / human resources):
// { title, note, missing(data) → [text], render({ doc, data, onDone }),
//   applies?(data) → false when the document has no such part (older kits
//   without the finance form) }.
// The kit's marketing name next to the names of the kits already sent
// (server: utils/marketingNames.js) — for the project manager and the
// manager to make sure it is not the same as, or similar to, another.
const MarketingNameCheck = ({ api, url, stamp }) => {
  const [r, setR] = useState(null);
  useEffect(() => {
    let live = true;
    api.get(url).then(({ data }) => { if (live) setR(data); }).catch(() => { if (live) setR(null); });
    return () => { live = false; };
  }, [api, url, stamp]);
  if (!r) return null;
  const tone = !r.name ? 'amber' : r.blocking ? 'red' : r.matches.length ? 'amber' : 'mint';
  return (
    <div className={`tk-note ${tone} tk-mcheck`} role="status">
      <span className="tk-note-ico">🏷</span>
      <div>
        <b>{r.name ? <>المسمى التسويقي: «{r.name}»</> : 'لا يوجد مسمى تسويقي'}</b>
        {!r.name
          ? 'الحقيبة بلا مسمى تسويقي — صار مطلوبًا قبل الإرسال.'
          : r.matches.length
            ? <>
                {r.blocking ? 'يطابق أو يشبه مسمى حقيبة أخرى في المنصة — اطلب من مُعدّها تغييره:' : 'لا يطابق أي مسمى، وهذه مسميات قريبة منه للتأكد:'}
                <ul className="tk-mcheck-list">
                  {r.matches.map(m => <li key={m.kitId}><b>{m.levelAr} {m.pct}%</b> «{m.name}» — {m.kitNo}{m.title ? ` · ${m.title}` : ''}{m.statusAr ? ` (${m.statusAr})` : ''}</li>)}
                </ul>
              </>
            : 'لا يطابق ولا يشبه أي مسمى تسويقي لحقيبة أخرى مرفوعة في المنصة.'}
      </div>
    </div>
  );
};

const KitReview = ({ api, scope, kitId: openedId, portalTarget, theme = 'dark', onClose, onChanged, onEdit, extraActions, kind = KIT_KIND, managerPart, onOpenLevel }) => {
  useBodyLock();
  // Levels (مستويات الحقيبة): the strip switches to another level in place.
  const [levelId, setLevelId] = useState(null);
  useEffect(() => { setLevelId(null); }, [openedId]);
  const kitId = levelId || openedId;
  const R = kind.routes[scope];
  const [kit, setKit] = useState(null);
  const [version, setVersion] = useState(null);
  const [tab, setTab] = useState('doc');
  const [html, setHtml] = useState('');
  const [docLoading, setDocLoading] = useState(false);
  const [comment, setComment] = useState('');
  const [deciding, setDeciding] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [delText, setDelText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [partOpen, setPartOpen] = useState(false);
  const [actOpen, setActOpen] = useState(false); // «تحويل إلى حقيبة أنشطة»
  const [actReason, setActReason] = useState('');
  const [actChanges, setActChanges] = useState('');
  const [actBusy, setActBusy] = useState(false);
  const [wdOpen, setWdOpen] = useState(false); // «سحب الاعتماد»
  const [wdText, setWdText] = useState('');
  const [wdBusy, setWdBusy] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(R.kit(kitId));
      setKit(data);
      setVersion(v => v || data.currentVersion || null);
    } catch (err) {
      toast.error(errorText(err, `تعذّر تحميل ${kind.the}`));
      closeRef.current?.();
    }
  }, [api, R, kitId, kind.the]);
  useEffect(() => { setKit(null); setVersion(null); }, [kitId]);
  useEffect(() => { load(); }, [load]);

  // Document of the selected version (or the draft for an unsent one).
  useEffect(() => {
    if (!kit) return undefined;
    let live = true;
    setDocLoading(true);
    fetchDocument(api, R.doc(kitId), version ? { version } : { draft: 1 })
      .then(h => { if (live) setHtml(h); })
      .catch(err => { if (live) { setHtml(''); toast.error(errorText(err, 'تعذّر تحميل المستند')); } })
      .finally(() => { if (live) setDocLoading(false); });
    return () => { live = false; };
  }, [api, R, kitId, kit, version]);

  const shown = useMemo(() => {
    if (!kit) return null;
    const v = (kit.versions || []).find(x => x.versionNumber === version);
    return v ? kind.normalize(v.data) : kind.normalize(kit.data);
  }, [kit, version, kind]);

  const no = kit ? (kit.label || kind.fmtNo(numberOfDoc(kit))) : '';
  // Reviewers open only levels sent at least once; the author opens any
  // (drafts in the editor, through onOpenLevel).
  const levels = (kit?.levels || []).map(l => ({ ...l, current: l.id === kitId, closed: scope !== 'mine' && !l.currentVersion }));
  const openLevel = (l) => {
    if (l.closed) { toast.info(`${l.label} مسودة لم يرسلها معدّها بعد`); return; }
    if (scope === 'mine' && onOpenLevel) onOpenLevel(l); else setLevelId(l.id);
  };
  // Kits (kind.direct) reach the PM and the manager together: whoever
  // opens it chooses who reviews it (themselves or the other); the other
  // sees who has it, and only the holder decides.
  const heldByOther = !!(kind.direct && kit?.lockMessage);
  const reviewer = scope === 'pm' || scope === 'admin';
  const choosing = !!(kind.direct && reviewer && kit?.status === 'pm_review' && !kit.lock && !heldByOther);
  const isDirect = !!(kind.direct && scope === 'admin' && kit?.status === 'pm_review');
  // kind.managerOnly: no project manager stage — older documents still
  // at pm_review are the manager's too.
  const myTurn = kit && !heldByOther && ((scope === 'pm' && kit.status === 'pm_review' && !kind.managerOnly && (!kind.direct || kit.lockMine))
    || (scope === 'admin' && (kit.status === 'manager_review' || (kind.managerOnly && kit.status === 'pm_review') || (isDirect && kit.lockMine))));
  // The manager's part is checked on the version under review (not the one being viewed).
  const reviewed = kit ? (kit.versions || []).find(v => v.versionNumber === kit.currentVersion)?.data : null;
  const hasPart = !!(myTurn && scope === 'admin' && managerPart && reviewed && (!managerPart.applies || managerPart.applies(reviewed)));
  const partLeft = hasPart ? managerPart.missing(reviewed) : [];
  const otherName = scope === 'admin' ? 'إدارة المشاريع' : 'المدير';
  const [claiming, setClaiming] = useState('');
  const claim = async (to) => {
    setClaiming(to);
    try {
      const { data } = await api.post(R.claim(kitId), { to });
      setKit(data);
      toast.success(to === 'me'
        ? `${g(kind, 'حُجزت', 'حُجز')} ${kind.the} لمراجعتك`
        : `${g(kind, 'حُوّلت', 'حُوّل')} ${kind.the} إلى ${otherName}`);
      onChanged?.(data);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر حفظ اختيارك'));
      if (err?.response?.data?.code === 'HELD') load();
    } finally {
      setClaiming('');
    }
  };
  const release = async () => {
    setReleasing(true);
    try {
      const { data } = await api.post(R.release(kitId));
      setKit(data);
      toast.success(`أُلغي الحجز — ${g(kind, 'أصبحت', 'أصبح')} ${kind.the} ${g(kind, 'متاحة', 'متاحًا')} للمراجعة من جديد`);
      onChanged?.(data);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر إلغاء الحجز'));
    } finally {
      setReleasing(false);
    }
  };
  const decide = async (decision) => {
    if (decision === 'return' && !comment.trim()) { toast.error(`اكتب الملاحظات المطلوب تعديلها قبل إعادة ${kind.the}`); return; }
    setDeciding(true);
    try {
      // The version read: a newer one sent meanwhile is refused (NEW_VERSION).
      const { data } = await api.post(R.decide(kitId), { decision, comment: comment.trim(), version: kit?.currentVersion });
      setKit(data);
      setVersion(data.currentVersion);
      setComment('');
      toast.success(decision === 'return'
        ? `${g(kind, 'أُعيدت', 'أُعيد')} ${kind.the} إلى الموظف مع ملاحظاتك`
        : scope === 'pm' ? `اعتُمدت المراجعة ${g(kind, 'وأُرسلت', 'وأُرسل')} ${kind.the} إلى المدير` : `${g(kind, 'اعتُمدت', 'اعتُمد')} ${kind.the} اعتمادًا نهائيًا`);
      onChanged?.(data);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر حفظ القرار'));
      // Someone else holds the review now (show who), or a newer version came.
      if (['HELD', 'NEW_VERSION'].includes(err?.response?.data?.code)) load();
    } finally {
      setDeciding(false);
    }
  };

  // Kits: the PM or the manager turns it into an activity kit while
  // reviewing it (reason → the author; changes → returned for them).
  const canConvert = !!(kind.activity && kit && R.activity && !heldByOther && (scope === 'pm'
    ? kit.status === 'pm_review' && kit.lock?.by !== 'manager'
    : scope === 'admin' && (kit.status === 'manager_review' || (kit.status === 'pm_review' && kit.lock?.by !== 'pm'))));
  const convert = async () => {
    if (actReason.trim().length < 5) { toast.error('اكتب سبب التحويل — يصل لمُعدّ الحقيبة'); return; }
    setActBusy(true);
    try {
      const { data } = await api.post(R.activity(kitId), { reason: actReason.trim(), changes: actChanges.trim() });
      toast.success(data.messageAr || 'حُوّلت إلى حقيبة أنشطة');
      setActOpen(false); setActReason(''); setActChanges('');
      await load();
      onChanged?.(data);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر التحويل'));
    } finally {
      setActBusy(false);
    }
  };

  // «سحب الاعتماد»: the manager withdraws an approval for changes noticed
  // later — the kit goes back to its author with the notes.
  const canWithdraw = !!(kind.withdraw && scope === 'admin' && R.withdraw && kit?.approvedVersion);
  const withdraw = async () => {
    if (wdText.trim().length < 5) { toast.error(`اكتب الملاحظات المطلوب تعديلها — تصل لمُعدّ ${kind.the}`); return; }
    if (!window.confirm(`سحب اعتماد ${kind.the} وإعادتها لمُعدّها مع ملاحظاتك؟ لا تُستخدم في طلب ورشة حتى تُعدَّل وتُعتمد من جديد.`)) return;
    setWdBusy(true);
    try {
      const { data } = await api.post(R.withdraw(kitId), { comment: wdText.trim() });
      toast.success(data.messageAr || 'سُحب الاعتماد');
      setWdOpen(false); setWdText('');
      setKit(data);
      onChanged?.(data);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر سحب الاعتماد'));
    } finally {
      setWdBusy(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await api.delete(R.remove(kitId));
      toast.success(`${g(kind, 'حُذفت', 'حُذف')} ${kind.the} ${no}`);
      setDelOpen(false);
      onChanged?.(null);
      onClose?.();
    } catch (err) {
      toast.error(errorText(err, 'تعذّر الحذف'));
    } finally {
      setDeleting(false);
    }
  };

  const zip = async () => {
    setZipping(true);
    try {
      const name = `${no} - ${kit.title || kind.a}${version ? ` - v${version}` : ''}.zip`;
      await downloadFile(api, `${R.zip(kitId)}${version ? `?version=${version}` : '?draft=1'}`, name);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر تجهيز الملف المضغوط'));
    } finally {
      setZipping(false);
    }
  };

  const docParams = version ? { version } : { draft: 1 };
  const printPart = (part, audience) => printDocument(api, R.doc(kitId), { ...docParams, part, ...(audience ? { audience } : {}) })
    .catch(err => toast.error(errorText(err, 'تعذّر تجهيز الطباعة')));

  const fileRows = shown ? kind.filesOf(shown) : [];
  const linkRows = shown && kind.linksOf ? kind.linksOf(shown) : [];
  const imageRows = shown ? kind.imagesOf(shown) : [];
  const parts = shown ? kind.partsOf(shown) : [];

  return (
    <Portal target={portalTarget}>
      <div className="tk tk-overlay" data-theme={theme} dir="rtl" lang="ar">
        <header className="tk-top">
          <button type="button" className="tk-btn ghost" onClick={onClose}>→ <span className="hide-sm">رجوع</span></button>
          <div className="tk-top-title"><b>{kit?.title || kind.a}</b><span className="mono">{no}</span></div>
          <span className="tk-sp" />
          {kit && scope === 'mine' && (['draft', 'returned'].includes(kit.status) || kit.editOpen) && onEdit && (
            <button type="button" className="tk-btn primary" onClick={() => onEdit(kit)} title={['draft', 'returned'].includes(kit.status) ? '' : ['pm_review', 'manager_review'].includes(kit.status) && !kit.approvedVersion ? 'عدّل ثم أعد الإرسال كإصدار جديد قبل الاعتماد' : 'التعديل المؤقت مفتوح: عدّل ثم أعد الإرسال كإصدار جديد'}>✎ <span className="hide-sm">تعديل {kind.the}</span></button>
          )}
          {kit && extraActions && extraActions(kit)}
          {kit && scope === 'admin' && R.remove && (
            <button type="button" className="tk-btn danger" onClick={() => { setDelText(''); setDelOpen(true); }} title={`حذف ${kind.the} — للمدير فقط`}>🗑 <span className="hide-sm">حذف</span></button>
          )}
        </header>

        {!kit ? <div className="tk-review"><div className="tk-doc-loading">جارٍ تحميل {kind.the}…</div></div> : (
          <div className="tk-review">
            <div className="tk-rv-head">
              <div className="ttl">
                <div className="sub"><span className="mono">{no}</span><StatusPill kit={kit} m={kind.m} statusOf={kind.statusOf} />{kit.levelNo ? <span className="tk-level">🧩 المستوى {kit.levelNo}{kit.levelName || kit.levelTopicAr ? ` · ${kit.levelName || kit.levelTopicAr}` : ''}</span> : null}{kind.activity && kit.category === 'activity' && <span className="tk-cat">🎯 حقيبة أنشطة</span>}{kit.author?.name && <span>إعداد: <b>{kit.author.name}</b></span>}{kit.submittedAt && <span>آخر إرسال: {fmtDateTime(kit.submittedAt)}</span>}</div>
                <h2>{kit.title || kind.untitled}</h2>
              </div>
              {(kit.versions || []).length > 0 && (
                <select className="tk-select" value={version || ''} onChange={(e) => setVersion(Number(e.target.value) || null)} aria-label="الإصدار المعروض">
                  {[...kit.versions].reverse().map(v => (
                    <option key={v.versionNumber} value={v.versionNumber}>الإصدار {v.versionNumber}{v.versionNumber === kit.currentVersion ? ' (الأحدث)' : ''}{v.managerDecision === 'approved' ? (v.withdrawnAt ? ' — سُحب اعتماده' : ' — معتمد') : ''}</option>
                  ))}
                  {scope === 'mine' && ['draft', 'returned'].includes(kit.status) && <option value="">المسودة الحالية</option>}
                </select>
              )}
              <button type="button" className="tk-btn" onClick={() => printDocument(api, R.doc(kitId), docParams).catch(err => toast.error(errorText(err, 'تعذّر تجهيز الطباعة')))}>🖨 <span className="hide-sm">طباعة / PDF</span></button>
              <button type="button" className="tk-btn" onClick={zip} disabled={zipping}>{zipping ? '⏳' : '⬇'} <span className="hide-sm">{zipping ? 'جارٍ التجهيز…' : 'تنزيل الكل (ZIP)'}</span></button>
            </div>

            {levels.length > 0 && <LevelsStrip levels={levels} onOpen={openLevel} />}

            {kit.unsent && ['pm_review', 'manager_review'].includes(kit.status) && (
              <div className="tk-note amber" role="status">
                <span className="tk-note-ico">✎</span>
                {scope === 'mine'
                  ? <div><b>لديك تعديلات على {kind.the} لم ترسلها بعد</b>يراجع المراجع الإصدار {kit.currentVersion} كما {g(kind, 'أُرسلت', 'أُرسل')}. افتح «تعديل {kind.the}» ثم «إعادة الإرسال» لتصله تعديلاتك.</div>
                  : <div><b>{g(kind, 'يعدّل صاحبها', 'يعدّل صاحبه')} {kind.the} الآن</b>لديه تعديلات لم يرسلها بعد على الإصدار {kit.currentVersion}. إن {g(kind, 'أعاد إرسالها', 'أعاد إرساله')} {g(kind, 'تعود', 'يعود')} إلى مسؤول إدارة المشاريع بإصدار جديد — يمكنك الانتظار، أو اتخاذ القرار على الإصدار المعروض.</div>}
              </div>
            )}
            {heldByOther && (
              <div className="tk-note amber" role="status">
                <span className="tk-note-ico">🔒</span>
                <div>
                  <b>{kit.lockMessage}</b>
                  {kit.lock?.via ? `${g(kind, 'حوّلها', 'حوّله')} ${kit.lock.via} للمراجعة` : `${g(kind, 'حُجزت', 'حُجز')} للمراجعة`}{kit.lock?.at ? ` · ${fmtDateTime(kit.lock.at)}` : ''}. يمكنك الاطلاع على {kind.the}، ويعود القرار {kit.lock?.by === 'pm' ? 'لإدارة المشاريع' : 'للمدير'} أولًا. {scope === 'admin'
                    ? `إن ${g(kind, 'اعتمدتها', 'اعتمدته')} إدارة المشاريع ${g(kind, 'تصلك', 'يصلك')} للاعتماد النهائي.`
                    : `إن ${g(kind, 'اعتمدها', 'اعتمده')} المدير ${g(kind, 'تُعتمد', 'يُعتمد')} نهائيًا.`}
                </div>
              </div>
            )}
            {choosing && (
              <section className="tk-decision tk-claim" aria-labelledby="tk-claim-title">
                <h3 id="tk-claim-title">من {g(kind, 'يراجع هذه', 'يراجع هذا')} {kind.the}؟</h3>
                <p className="tk-muted-s" style={{ margin: 0 }}>
                  {g(kind, 'وصلت', 'وصل')} {kind.the} إليك وإلى {otherName} معًا. اختر من {g(kind, 'يراجعها', 'يراجعه')}، {g(kind, 'فتُحجز', 'فيُحجز')} له ويرى الطرف الآخر أنها قيد المراجعة عنده، فلا تتداخل المراجعتان. يمكنك الاطلاع على {kind.the} أدناه قبل الاختيار.
                </p>
                {kind === KIT_KIND && (
                  <p className="tk-muted-s" style={{ margin: 0 }}>
                    🧩 {levels.length > 1
                      ? `الاختيار للحقيبة كاملة: كل مستوياتها (${levels.length}) — ما أُرسل منها وما يُرسل لاحقًا — تصل إلى المراجع نفسه.`
                      : 'الاختيار للحقيبة كاملة: إعادة إرسالها وأي مستوى يُضاف إليها لاحقًا تصل إلى المراجع نفسه.'}
                  </p>
                )}
                <div className="tk-decision-actions">
                  <button type="button" className="tk-btn ok" disabled={!!claiming} onClick={() => claim('me')}>{claiming === 'me' ? '…' : '🙋'} {g(kind, 'أراجعها', 'أراجعه')} أنا</button>
                  <button type="button" className="tk-btn" disabled={!!claiming} onClick={() => claim('other')}>{claiming === 'other' ? '…' : '↪'} {g(kind, 'أحوّلها', 'أحوّله')} إلى {otherName}</button>
                </div>
              </section>
            )}
            {kind.direct && kit.lockMine && kit.status === 'pm_review' && (
              <div className="tk-note cyan" role="status">
                <span className="tk-note-ico">🔐</span>
                <div>
                  <b>{g(kind, 'هذه', 'هذا')} {kind.the} {g(kind, 'محجوزة', 'محجوز')} لمراجعتك{kit.lock?.via ? ` — ${g(kind, 'حوّلها', 'حوّله')} إليك ${kit.lock.via}` : ''}</b>
                  {scope === 'admin' ? 'لا تستطيع إدارة المشاريع مراجعتها' : 'لا يستطيع المدير مراجعتها'} حتى تتخذ قرارك أو تلغي الحجز، فتعود {kind.the} متاحة للطرفين.
                </div>
                <button type="button" className="tk-btn sm ghost" style={{ marginInlineStart: 'auto', alignSelf: 'center' }} onClick={release} disabled={releasing}>
                  {releasing ? '…' : '🔓 إلغاء الحجز'}
                </button>
              </div>
            )}
            {kind.activity && kit.activityNote && <ActivityNote api={api} kit={kit} mine={scope === 'mine'} />}
            {kind.withdraw && kit.withdrawal && <WithdrawalNote api={api} kit={kit} mine={scope === 'mine'} seenUrl={kind.routes.mine.withdrawalSeen?.(kitId)} />}
            {canConvert && (
              <section className="tk-decision tk-act" aria-labelledby="tk-act-title">
                <div className="tk-act-head">
                  <h3 id="tk-act-title">🎯 {kit.category === 'activity' ? 'حقيبة أنشطة' : 'تحويل إلى حقيبة أنشطة'}</h3>
                  {!actOpen && <button type="button" className="tk-btn sm" onClick={() => setActOpen(true)}>{kit.category === 'activity' ? 'طلب تعديلات عليها كحقيبة أنشطة' : 'تحويل إلى حقيبة أنشطة'}</button>}
                </div>
                {!actOpen ? (
                  <p className="tk-muted-s" style={{ margin: 0 }}>{kit.category === 'activity'
                    ? 'الحقيبة مصنفة حقيبة أنشطة. يمكنك طلب تعديلات تناسبها كحقيبة أنشطة، فتُعاد لمُعدّها حتى يجريها.'
                    : 'إن كانت الحقيبة أنسب كحقيبة أنشطة فحوّلها مع ذكر السبب — يُبلغ مُعدّها في صفحته وبالبريد. ويمكنك طلب تعديلات مع التحويل، فتُعاد إليه ولا تُعتمد حتى يجريها.'}</p>
                ) : (
                  <>
                    <label className="tk-lbl" htmlFor="tk-act-reason">سبب التحويل <span className="tk-req">*</span></label>
                    <AutoArea id="tk-act-reason" rows={2} value={actReason} onChange={setActReason} placeholder="مثال: المحتوى أنشطة تطبيقية قصيرة لا تمثل برنامجًا تدريبيًا متكاملًا" />
                    <label className="tk-lbl" htmlFor="tk-act-changes">التعديلات المطلوبة (اختياري)</label>
                    <AutoArea id="tk-act-changes" rows={2} value={actChanges} onChange={setActChanges} placeholder="إن كتبتها تُعاد الحقيبة لمُعدّها لإجرائها، ولا تُعتمد قبل ذلك" />
                    <div className="tk-decision-actions">
                      <button type="button" className="tk-btn primary" disabled={actBusy} onClick={convert}>{actBusy ? '…' : actChanges.trim() ? '🎯 تحويل وإعادة للتعديل' : '🎯 تحويل إلى حقيبة أنشطة'}</button>
                      <button type="button" className="tk-btn ghost" disabled={actBusy} onClick={() => setActOpen(false)}>إلغاء</button>
                    </div>
                  </>
                )}
              </section>
            )}
            {hasPart && (
              <section className={`tk-decision tk-mgr-part ${partLeft.length ? 'todo' : 'done'}`} aria-labelledby="tk-part-title">
                <h3 id="tk-part-title">{managerPart.title}</h3>
                <p className="tk-muted-s" style={{ margin: 0 }}>{managerPart.note}</p>
                {partLeft.length > 0
                  ? <ul className="tk-part-left">{partLeft.map(x => <li key={x}>{x}</li>)}</ul>
                  : <p className="tk-part-ok">✓ اكتملت بنود المدير — يمكنك الاعتماد.</p>}
                <div className="tk-decision-actions">
                  <button type="button" className="tk-btn primary" onClick={() => setPartOpen(true)}>✏️ {partLeft.length ? 'تعبئة بنود المدير' : 'مراجعة بنود المدير وتعديلها'}</button>
                </div>
              </section>
            )}
            {kind.marketingCheck?.[scope] && <MarketingNameCheck api={api} url={kind.marketingCheck[scope](kitId)} stamp={kit.updatedAt || kit.currentVersion} />}
            {myTurn && (
              <section className="tk-decision" aria-labelledby="tk-dec-title">
                <h3 id="tk-dec-title">قرارك على الإصدار {kit.currentVersion}</h3>
                <p className="tk-muted-s" style={{ margin: 0 }}>
                  {scope === 'pm'
                    ? `اعتمادك يرسل ${kind.the} إلى المدير للاعتماد النهائي. الإعادة ${g(kind, 'ترجعها', 'ترجعه')} للموظف مع ملاحظاتك ${g(kind, 'ليعدّلها', 'ليعدّله')} ويرسل إصدارًا جديدًا.`
                    : isDirect
                    ? `${g(kind, 'وصلتك', 'وصلك')} ${kind.the} مباشرة: اعتمادك نهائي دون المرور بإدارة المشاريع، ${g(kind, 'وتُحفظ', 'ويُحفظ')} في ${kind.archive}. الإعادة ${g(kind, 'ترجعها', 'ترجعه')} للموظف مع ملاحظاتك.`
                    : kind.direct || kind.managerOnly
                    ? `اعتمادك نهائي ويحفظ ${kind.the} في ${kind.archive}. الإعادة ${g(kind, 'ترجعها', 'ترجعه')} للموظف مع ملاحظاتك، ثم ${g(kind, 'تعود', 'يعود')} ${kind.managerOnly ? 'إليك مباشرة' : 'للمراجعة'} بعد التعديل.`
                    : `اعتمادك نهائي ويحفظ ${kind.the} في ${kind.archive}. الإعادة ${g(kind, 'ترجعها للموظف، ثم تمر', 'ترجعه للموظف، ثم يمر')} على مسؤول إدارة المشاريع قبل أن ${g(kind, 'تعود', 'يعود')} إليك.`}
                </p>
                <AutoArea rows={3} value={comment} onChange={setComment} placeholder="الملاحظات — مطلوبة عند الإعادة، واختيارية عند الاعتماد" aria-label="ملاحظات القرار" />
                <div className="tk-decision-actions">
                  <button type="button" className="tk-btn ok" disabled={deciding || partLeft.length > 0} title={partLeft.length ? 'أكمل بنود المدير أولًا' : ''} onClick={() => decide('approve')}>✓ {scope === 'pm' ? 'اعتماد وإرسال للمدير' : 'اعتماد نهائي'}</button>
                  <button type="button" className="tk-btn warn" disabled={deciding} onClick={() => decide('return')}>↩ إعادة للموظف مع الملاحظات</button>
                </div>
              </section>
            )}

            {scope === 'mine' && kit.status === 'returned' && !(kit.withdrawal && !kit.withdrawal.resentAt) && (() => {
              const v = kit.versions[kit.versions.length - 1];
              const byManager = kit.returnedBy === 'manager';
              return (
                <div className="tk-note red">
                  <span className="tk-note-ico">↩</span>
                  <div>
                    <b>أعاد {byManager ? (v?.managerName || 'المدير') : (v?.pmName || 'مسؤول إدارة المشاريع')} {kind.the} للتعديل · {fmtDay(byManager ? v?.managerAt : v?.pmAt)}</b>
                    <div className="tk-quote">{byManager ? v?.managerComment : v?.pmComment}</div>
                  </div>
                </div>
              );
            })()}
            {kit.status === 'approved' && (
              <div className="tk-note mint"><span className="tk-note-ico">✓</span><div><b>{kind.a} {g(kind, 'معتمدة', 'معتمد')} — الإصدار {kit.approvedVersion}</b>{g(kind, 'اعتُمدت', 'اعتُمد')} بتاريخ {fmtDay(kit.approvedAt)}.{scope === 'mine' ? kind.approvedMine : ''}</div></div>
            )}
            {canWithdraw && (
              <section className="tk-decision tk-withdraw" aria-labelledby="tk-wd-title">
                <div className="tk-act-head">
                  <h3 id="tk-wd-title">⛔ سحب الاعتماد</h3>
                  {!wdOpen && <button type="button" className="tk-btn sm warn" onClick={() => setWdOpen(true)}>سحب الاعتماد للتعديل</button>}
                </div>
                {!wdOpen ? (
                  <p className="tk-muted-s" style={{ margin: 0 }}>لاحظت تعديلات مطلوبة بعد الاعتماد؟ اسحب الاعتماد مع كتابة الملاحظات: {g(kind, 'تعود', 'يعود')} {kind.the} لمُعدّها للتعديل (يُبلَّغ بالبريد والجوال)، ولا {g(kind, 'تُستخدم', 'يُستخدم')} في طلب ورشة حتى {g(kind, 'تُعدَّل وتُعتمد', 'يُعدَّل ويُعتمد')} من جديد. يبقى السحب مسجلًا في سجل الإصدارات.{kit.status !== 'approved' ? ` (${g(kind, 'لها', 'له')} إصدار أحدث قيد التعديل أو المراجعة — يُعاد معه بالملاحظات نفسها.)` : ''}</p>
                ) : (
                  <>
                    <label className="tk-lbl" htmlFor="tk-wd-text">الملاحظات المطلوب تعديلها <span className="tk-req">*</span></label>
                    <AutoArea id="tk-wd-text" rows={3} value={wdText} onChange={setWdText} placeholder="مثال: تعديل عدد ساعات اليوم الثاني، وإضافة اختبار قبلي للمشاركين، وتحديث أسعار القطع في نموذج المالية" />
                    <div className="tk-decision-actions">
                      <button type="button" className="tk-btn warn" disabled={wdBusy || wdText.trim().length < 5} onClick={withdraw}>{wdBusy ? '…' : '⛔ سحب الاعتماد وإعادتها للتعديل'}</button>
                      <button type="button" className="tk-btn ghost" disabled={wdBusy} onClick={() => { setWdOpen(false); setWdText(''); }}>إلغاء</button>
                    </div>
                  </>
                )}
              </section>
            )}

            <div className="tk-tabs" role="tablist">
              {[['doc', kind.docTab], ['history', `🕘 السجل والملاحظات (${(kit.versions || []).length})`], ['files', `📎 الملفات (${fileRows.length + linkRows.length + imageRows.length})`]].map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
              ))}
            </div>

            {tab === 'doc' && (docLoading && !html
              ? <div className="tk-doc-loading">جارٍ تجهيز المستند…</div>
              : <iframe className="tk-doc-frame" title={kind.a} srcDoc={html}
                  onLoad={(e) => { try { e.currentTarget.style.height = `${e.currentTarget.contentDocument.documentElement.scrollHeight + 4}px`; } catch { /* keep default */ } }} />)}

            {tab === 'history' && (
              <KitHistory versions={kit.versions} currentVersion={kit.currentVersion} diff={kind.diff} the={kind.the} onView={(n) => { setVersion(n); setTab('doc'); }} />
            )}

            {tab === 'files' && shown && (
              <div className="tk-panel">
                {parts.length > 0 && (
                  <>
                    <div className="tk-panel-head"><h3 className="tk-panel-title">النماذج المعبأة</h3><p className="tk-panel-note">كل نموذج مستند مستقل للطباعة أو الحفظ PDF.</p></div>
                    <div className="tk-files" style={{ marginBottom: 20 }}>
                      {parts.map(p => (
                        <div className="tk-file" key={p.key}>
                          <span aria-hidden="true">📝</span>
                          <span className="name" title={p.label}><b>{p.label}</b></span>
                          {(p.audiences || [null]).map(a => (
                            <button key={a || 'all'} type="button" className="tk-btn sm" onClick={() => printPart(p.key, a)}>🖨 {a === 'participant' ? 'نسخة المشارك' : a === 'trainer' ? 'نسخة المدرب' : 'طباعة'}</button>
                          ))}
                        </div>
                      ))}
                    </div>
                  </>
                )}
                <div className="tk-panel-head"><h3 className="tk-panel-title">مرفقات {version ? `الإصدار ${version}` : 'المسودة'}</h3><p className="tk-panel-note">«تنزيل الكل» يجمعها في ملف واحد مع المستند.</p></div>
                {!fileRows.length && !linkRows.length && <p className="tk-empty">لا توجد ملفات مرفقة.</p>}
                <div className="tk-files">
                  {fileRows.map(f => (
                    <div className="tk-file" key={f.fileId}>
                      <span aria-hidden="true">📎</span>
                      <span className="name" title={f.name}><b>{f.label}</b> — {f.name}</span>
                      <span className="size">{f.size ? humanSize(f.size) : ''}</span>
                      <button type="button" className="tk-ibtn" title="تنزيل" aria-label={`تنزيل ${f.name}`} onClick={() => downloadFile(api, R.file(f.fileId), f.name).catch(err => toast.error(errorText(err, 'تعذّر التنزيل')))}>⬇</button>
                    </div>
                  ))}
                  {linkRows.map(l => (
                    <div className={`tk-file tk-link${l.ok ? '' : ' bad'}`} key={l.id}>
                      <span aria-hidden="true">🔗</span>
                      <a className="name" href={/^https?:\/\//i.test(l.url) ? l.url : undefined} target="_blank" rel="noopener noreferrer" title={l.url}><b>{l.label}</b> — {l.title || l.url}</a>
                      <span className={`tk-pill ${l.ok ? 'mint' : 'red'}`}>{l.ok ? '✓ رابط تم التحقق منه' : '✕ لا يعمل'}</span>
                    </div>
                  ))}
                </div>
                {imageRows.length > 0 && (
                  <>
                    <div className="tk-panel-head" style={{ marginTop: 20 }}><h3 className="tk-panel-title">الصور</h3></div>
                    <div className="tk-igrid">
                      {imageRows.map(im => (
                        <figure className="tk-itile" key={im.id || im.fileId}>
                          <div className="ph"><AuthedImage api={api} url={R.file(im.fileId)} alt={im.caption} /></div>
                          <figcaption className="meta">
                            <span>{im.code && <b className="mono">{im.code}</b>} {im.caption}</span>
                            <button type="button" className="tk-btn sm" onClick={() => downloadFile(api, R.file(im.fileId), im.name || 'image.jpg').catch(err => toast.error(errorText(err, 'تعذّر التنزيل')))}>⬇ تنزيل</button>
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {delOpen && kit && (
          <Modal onClose={() => !deleting && setDelOpen(false)} labelledBy="tk-del-title">
            <h3 id="tk-del-title">حذف {kind.the} {no}</h3>
            <p>{g(kind, 'ستختفي', 'سيختفي')} «{kit.title || kind.untitled}» من جميع الشاشات: لوحة الموظف ولوحة إدارة المشاريع ولوحة المدير، مع {g(kind, 'إصداراتها وملفاتها', 'إصداراته وملفاته')}. يمكن استرجاع{g(kind, 'ها', 'ه')} لاحقًا من «الاعتمادات والطلبات ← المحذوف مؤخرًا».</p>
            <div className="tk-field">
              <label className="tk-lbl" htmlFor="tk-del-confirm">للتأكيد اكتب الرقم <b className="mono">{no}</b></label>
              <input id="tk-del-confirm" className="tk-in" dir="ltr" autoComplete="off" value={delText} onChange={(e) => setDelText(e.target.value)} placeholder={no} />
            </div>
            <div className="tk-modal-actions">
              <button type="button" className="tk-btn ghost" onClick={() => setDelOpen(false)} disabled={deleting}>إلغاء</button>
              <button type="button" className="tk-btn danger solid" onClick={remove} disabled={deleting || delText.trim().toUpperCase() !== no.toUpperCase()}>{deleting ? 'جارٍ الحذف…' : '🗑 حذف نهائيًا'}</button>
            </div>
          </Modal>
        )}

        {partOpen && kit && managerPart && managerPart.render({
          doc: kit,
          data: (kit.versions || []).find(v => v.versionNumber === kit.currentVersion)?.data,
          onDone: () => { setPartOpen(false); load(); onChanged?.(kit); }
        })}
      </div>
    </Portal>
  );
};

export default KitReview;
