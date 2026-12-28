import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { KitFilters } from '../TrainingKits/KitList';
import { compressImage, errorText } from '../TrainingKits/kitApi';
import { Layer, Photo, AddPhotos } from '../Custody/CustodyParts';
import {
  SECTIONS, sectionAr, stageOf, userName, fmtDay, fmtWhen, ageText, stageSince, EVENT, ROLE, CONDITIONS,
  itemsText, searchText, routes, printForm, isOverdue, todayYmd, addDays
} from './borrowModel';
import '../TrainingKits/TrainingKits.css';
import '../Custody/Custody.css';
import './Borrow.css';

const OPEN = ['section', 'manager', 'admin', 'out'];
const forwardedAway = (b, mine) => !mine.includes(b.section) && (b.events || []).some(e => e.type === 'forwarded' && mine.includes(e.from));

// The filters of each board, in order. `open` filters carry a count; the
// closed ones don't (a closed request needs nothing more).
const FILTERS = {
  section: (mine) => [
    ['review', 'بانتظار مراجعتك', (b) => b.stage === 'section' && mine.includes(b.section), true],
    ['manager', 'عند المدير', (b) => b.stage === 'manager' && mine.includes(b.section), true],
    ['admin', 'معتمدة — بانتظار التسليم', (b) => b.stage === 'admin' && mine.includes(b.section), true],
    ['out', 'لدى المستعيرين', (b) => b.stage === 'out' && mine.includes(b.section), true],
    ['forwarded', 'حوّلتها لقسم آخر', (b) => forwardedAway(b, mine), false],
    ['closed', 'مغلقة', (b) => b.stage === 'closed' && mine.includes(b.section), false],
    ['all', 'الكل', () => true, false]
  ],
  manager: () => [
    ['manager', 'بانتظار اعتمادك', (b) => b.stage === 'manager', true],
    ['section', 'عند مسؤولي الأقسام', (b) => b.stage === 'section', true],
    ['admin', 'بانتظار التسليم', (b) => b.stage === 'admin', true],
    ['out', 'لدى المستعيرين', (b) => b.stage === 'out', true],
    ['overdue', 'تجاوزت موعد الإرجاع', isOverdue, true],
    ['closed', 'مغلقة', (b) => b.stage === 'closed', false],
    ['all', 'الكل', () => true, false]
  ],
  admin: () => [
    ['admin', 'بانتظار التسليم', (b) => b.stage === 'admin', true],
    ['out', 'لدى المستعيرين', (b) => b.stage === 'out', true],
    ['overdue', 'تجاوزت موعد الإرجاع', isOverdue, true],
    ['review', 'قيد المراجعة (القسم / المدير)', (b) => ['section', 'manager'].includes(b.stage), true],
    ['closed', 'مغلقة', (b) => b.stage === 'closed', false],
    ['all', 'الكل', () => true, false]
  ]
};
const INTRO = {
  section: 'طلبات الاستعارة الواردة لقسمك من صفحة التسجيل. راجع القطع المطلوبة: وافق مبدئيًا ليصل الطلب للمدير، أو حوّله لقسم آخر إن لم تكن القطع لديكم، أو ارفضه مع ذكر السبب. كل خطوة تصل بالبريد لمن يليك.',
  manager: 'طلبات الاستعارة بعد موافقة مسؤول القسم المبدئية: اعتمدها نهائيًا لتُحال للإدارة لتسليم القطع وطباعة النموذج وتوقيعه، أو ارفضها مع ذكر السبب.',
  admin: 'الاستعارات المعتمدة من المدير: اطبع نموذج الاستعارة ووقّعه مع المستعير ثم سجّل التسليم، وعند الإرجاع وثّق استلام كل القطع ليُغلق الطلب. لا يُطبع النموذج قبل الاعتماد النهائي.'
};
const FLOW = [['section', 'مسؤول القسم'], ['manager', 'اعتماد المدير'], ['admin', 'التسليم والتوقيع'], ['out', 'لدى المستعير'], ['closed', 'الإرجاع']];

const blobText = async (err, fallback) => {
  const d = err?.response?.data;
  if (typeof d === 'string') { try { const j = JSON.parse(d); return j.messageAr || j.message || fallback; } catch { return fallback; } }
  return errorText(err, fallback);
};

const Card = ({ b, mode, onOpen }) => {
  const s = stageOf(b);
  return (
    <button type="button" className={`cu-card bw-card st-${b.stage}`} onClick={() => onOpen(b.borrowingId)}>
      <span className="cu-thumb"><span>📦</span></span>
      <span className="cu-card-main">
        <span className="cu-card-top"><span className="mono">{b.borrowingId}</span><b>{userName(b.user)}</b></span>
        <span className="cu-card-items" title={itemsText(b)}>{itemsText(b)}</span>
        <span className="cu-meta">
          <span className={`tk-pill ${s.tone}`}>{s.label}</span>
          {mode !== 'section' && <span className="tk-pill muted">🏷 {sectionAr(b.section)}</span>}
          <span>📅 {fmtDay(b.borrowDate)} ← {fmtDay(b.expectedReturnDate)}</span>
          {(b.photoCount > 0 || b.legacyPhoto) && <span>📷 {b.photoCount + (b.legacyPhoto ? 1 : 0)}</span>}
          {OPEN.includes(b.stage) && <span className="bw-age">⏱ {ageText(stageSince(b))}</span>}
        </span>
      </span>
    </button>
  );
};

// Upload one picked file (compressed when it is a photo).
const upload = async (api, R, id, kind, file) => {
  const f = /^image\//.test(file.type) ? await compressImage(file) : file;
  const { data } = await api.post(R.upload(id, kind), f, { headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(f.name || `${kind}.jpg`) } });
  return data.file;
};

const Files = ({ api, R, b, kind, title, canEdit, onChanged, busy }) => {
  const list = (b.files || []).filter(f => f.kind === kind);
  const legacy = kind === 'request' && b.legacyPhoto;
  const [adding, setAdding] = useState(false);
  if (!list.length && !legacy && !canEdit) return null;
  const add = async (files) => {
    setAdding(true);
    try {
      for (const file of files) {
        // eslint-disable-next-line no-await-in-loop
        await upload(api, R, b.borrowingId, kind, file);
      }
      toast.success(files.length > 1 ? `رُفعت ${files.length} ملفات` : 'رُفع الملف');
      onChanged();
    } catch (err) { toast.error(errorText(err, 'تعذّر رفع الملف')); } finally { setAdding(false); }
  };
  const remove = async (f) => {
    try { await api.delete(R.removeFile(b.borrowingId, f.fileId)); onChanged(); } catch (err) { toast.error(errorText(err, 'تعذّر الحذف')); }
  };
  return (
    <div className="cu-photo-row">
      <span className="cu-stage bw-stage">{title}</span>
      <div className="cu-photos">
        {legacy && <Photo api={api} url={R.legacy(b.borrowingId)} alt="صورة المكونات" />}
        {list.map(f => (/^image\//.test(f.mime || '')
          ? <Photo key={f.fileId} api={api} url={R.file(f.fileId)} alt={f.name} onRemove={canEdit ? () => remove(f) : undefined} />
          : <span key={f.fileId} className="tk-pill muted">📄 {f.name}</span>))}
        {!list.length && !legacy && <span className="cu-nophoto bw-none">لا توجد</span>}
        {canEdit && <AddPhotos label={adding ? 'جارٍ الرفع…' : kind === 'signed' ? '📎 رفع النسخة الموقّعة' : '📷 إضافة صورة'} disabled={busy || adding} onPick={add} />}
      </div>
    </div>
  );
};

const View = ({ api, mode, mine, theme, target, id, onClose, onChanged }) => {
  const R = useMemo(() => routes(mode), [mode]);
  const [b, setB] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [panel, setPanel] = useState(null); // forward | reject | cancel
  const [toSection, setToSection] = useState('');
  const [signed, setSigned] = useState(false);
  const [retDate, setRetDate] = useState('');
  const [ret, setRet] = useState({});

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(R.one(id));
      setB(data.borrowing);
      setRetDate(d => d || data.borrowing.expectedReturnDate);
      setRet(r => (Object.keys(r).length ? r : Object.fromEntries((data.borrowing.items || []).map(i => [i.key, { returned: false, condition: 'good', note: '' }]))));
    } catch (err) { toast.error(errorText(err, 'تعذّر فتح الطلب')); onClose(); }
  }, [api, R, id, onClose]);
  useEffect(() => { load(); }, [load]);

  const act = async (url, body, after) => {
    if (busy) return;
    setBusy(true);
    try {
      const { data } = await api.post(url, body);
      toast.success(data.messageAr || 'تم');
      setB(data.borrowing); setNote(''); setPanel(null);
      onChanged();
      after?.();
    } catch (err) { toast.error(errorText(err, 'تعذّر تنفيذ الطلب')); } finally { setBusy(false); }
  };
  const print = async () => {
    try { await printForm(api, R.document(b.borrowingId)); } catch (err) { toast.error(await blobText(err, 'تعذّر تجهيز النموذج')); }
  };

  if (!b) return <Layer target={target} theme={theme} onClose={onClose} labelledBy="bw-v-t"><div className="tk-doc-loading" id="bw-v-t">جارٍ التحميل…</div></Layer>;

  const s = stageOf(b);
  const u = b.user || {};
  const isAdminPage = mode !== 'section';
  const printable = isAdminPage && (['admin', 'out'].includes(b.stage) || b.status === 'returned' || (b.status === 'rejected' && b.rejectedStage === 'admin'));
  const flowAt = b.status === 'rejected' ? -1 : FLOW.findIndex(f => f[0] === b.stage);
  const kv = (k, v, mono) => (v ? <><dt>{k}</dt><dd className={mono ? 'mono' : undefined} dir={mono ? 'ltr' : undefined}>{v}</dd></> : null);
  const sectionMine = mine.includes(b.section);
  const maxRet = addDays(todayYmd(), 30);
  const allBack = (b.items || []).every(i => ret[i.key]?.returned);

  return (
    <Layer target={target} theme={theme} onClose={() => !busy && onClose()} labelledBy="bw-v-t">
      <div className="cu-head">
        <div>
          <span className="cu-eyebrow">📦 طلب استعارة · <span className="mono">{b.borrowingId}</span> · {sectionAr(b.section)}</span>
          <h3 id="bw-v-t">{userName(u)}</h3>
          <div className="cu-meta">
            <span className={`tk-pill ${s.tone}`}>{s.label}</span>
            {OPEN.includes(b.stage) && <span className="tk-pill muted">⏱ في هذه المرحلة {ageText(stageSince(b))}</span>}
          </div>
        </div>
        <div className="cu-head-actions">
          {printable && <button type="button" className="tk-btn sm" onClick={print}>🖨 نموذج الاستعارة</button>}
          <button type="button" className="tk-btn ghost icon" onClick={onClose} disabled={busy} aria-label="إغلاق">✕</button>
        </div>
      </div>

      <ol className="bw-flow" aria-label="مسار الطلب">
        {FLOW.map(([k, t], i) => (
          <li key={k} className={flowAt < 0 ? '' : i < flowAt || (b.status === 'returned') ? 'done' : i === flowAt ? 'now' : ''}>
            <span className="n">{i + 1}</span>{t}
          </li>
        ))}
      </ol>

      {b.status === 'rejected' && (
        <div className="tk-note red" style={{ margin: 0 }}><span className="tk-note-ico">✕</span><div><b>{b.rejectedStage === 'admin' ? 'أُلغي الطلب' : `رُفض الطلب — ${b.rejectedStage === 'section' ? 'مسؤول القسم' : 'المدير'}`}</b>{b.rejectionReason}</div></div>
      )}

      {/* ── Section's decision ── */}
      {mode === 'section' && b.stage === 'section' && sectionMine && (
        <div className="cu-decision">
          <b>راجع الطلب — هل القطع المطلوبة متوفرة في قسمك؟</b>
          {panel === 'forward' ? (
            <>
              <p>اختر القسم الذي تتوفر لديه القطع، واكتب ملاحظة لمسؤوله — يصله الطلب بالبريد فورًا.</p>
              <select className="tk-in" value={toSection} onChange={(e) => setToSection(e.target.value)} aria-label="القسم">
                <option value="">— اختر القسم —</option>
                {SECTIONS.filter(([v]) => v !== b.section).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
              <textarea className="tk-in" rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة التحويل (مثال: القطع متوفرة لدى قسم الروبوتات)" aria-label="ملاحظة التحويل" />
              <div className="tk-modal-actions">
                <button type="button" className="tk-btn ghost" onClick={() => setPanel(null)} disabled={busy}>رجوع</button>
                <button type="button" className="tk-btn primary" disabled={busy || !toSection || note.trim().length < 3} onClick={() => act(R.forward(b.borrowingId), { section: toSection, note })}>↪ تحويل الطلب</button>
              </div>
            </>
          ) : panel === 'reject' ? (
            <>
              <p>سبب الرفض يصل للمستفيد بالبريد.</p>
              <textarea className="tk-in" rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="سبب الرفض" aria-label="سبب الرفض" />
              <div className="tk-modal-actions">
                <button type="button" className="tk-btn ghost" onClick={() => setPanel(null)} disabled={busy}>رجوع</button>
                <button type="button" className="tk-btn danger" disabled={busy || note.trim().length < 3} onClick={() => act(R.sectionReject(b.borrowingId), { reason: note })}>✕ رفض الطلب</button>
              </div>
            </>
          ) : (
            <>
              <p>الموافقة المبدئية ترسل الطلب للمدير للاعتماد النهائي، ثم تسلّمه الإدارة للمستعير.</p>
              <textarea className="tk-in" rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة للمدير (اختياري)" aria-label="ملاحظة" />
              <div className="tk-modal-actions">
                <button type="button" className="tk-btn danger" onClick={() => { setNote(''); setPanel('reject'); }} disabled={busy}>✕ رفض</button>
                <button type="button" className="tk-btn" onClick={() => { setNote(''); setPanel('forward'); }} disabled={busy}>↪ تحويل لقسم آخر</button>
                <button type="button" className="tk-btn ok" onClick={() => act(R.sectionApprove(b.borrowingId), { note })} disabled={busy}>✓ موافقة مبدئية</button>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Manager's final approval ── */}
      {mode === 'manager' && b.stage === 'manager' && (
        <div className="cu-decision">
          <b>الاعتماد النهائي</b>
          <p>وافق {b.sectionDecidedBy || 'مسؤول القسم'} مبدئيًا{b.sectionNote ? ` — «${b.sectionNote}»` : ''}. بعد اعتمادك يُحال الطلب للإدارة لتسليم القطع وطباعة النموذج وتوقيعه، ويُبلغ المستفيد.</p>
          <textarea className="tk-in" rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder={panel === 'reject' ? 'سبب الرفض — يصل للمستفيد ومسؤول القسم' : 'ملاحظة (اختياري؛ مطلوبة عند الرفض)'} aria-label="ملاحظة" />
          <div className="tk-modal-actions">
            <button type="button" className="tk-btn danger" disabled={busy || note.trim().length < 3} onClick={() => act(R.managerReject(b.borrowingId), { reason: note })} title="اكتب السبب أولًا">✕ رفض</button>
            <button type="button" className="tk-btn ok" disabled={busy} onClick={() => act(R.managerApprove(b.borrowingId), { note })}>✓ اعتماد نهائي</button>
          </div>
        </div>
      )}

      {/* ── Admin: hand-over ── */}
      {mode === 'admin' && b.stage === 'admin' && (
        <div className="cu-decision bw-handover">
          <b>📦 التسليم — اعتمده {b.managerDecidedBy || 'المدير'} {fmtWhen(b.managerDecidedAt)}</b>
          {panel === 'cancel' ? (
            <>
              <p>يُلغى الطلب إن لم يحضر المستعير أو تعذّر التسليم — يصل السبب للمستفيد.</p>
              <textarea className="tk-in" rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="سبب الإلغاء" aria-label="سبب الإلغاء" />
              <div className="tk-modal-actions">
                <button type="button" className="tk-btn ghost" onClick={() => setPanel(null)} disabled={busy}>رجوع</button>
                <button type="button" className="tk-btn danger" disabled={busy || note.trim().length < 3} onClick={() => act(R.cancel(b.borrowingId), { reason: note })}>✕ إلغاء الطلب</button>
              </div>
            </>
          ) : (
            <>
              <ol className="bw-steps">
                <li><button type="button" className="tk-btn sm" onClick={print}>🖨 اطبع نموذج الاستعارة</button> <span>بيانات المستعير والتوقيع في الصفحة الأولى، وصور القطع في الثانية.</span></li>
                <li>وقّع النموذج مع المستعير وسلّمه القطع — أرفق صورها عند التسليم أو النسخة الموقّعة إن شئت.</li>
                <li>أكّد التسليم وموعد الإرجاع.</li>
              </ol>
              <Files api={api} R={R} b={b} kind="handover" title="صور التسليم" canEdit onChanged={load} busy={busy} />
              <Files api={api} R={R} b={b} kind="signed" title="النسخة الموقّعة" canEdit onChanged={load} busy={busy} />
              <div className="cu-grid bw-two">
                <div className="tk-field"><span className="tk-lbl">موعد الإرجاع</span><input className="tk-in" type="date" min={addDays(todayYmd(), 1)} max={maxRet} value={retDate} onChange={(e) => setRetDate(e.target.value)} /></div>
                <div className="tk-field"><span className="tk-lbl">ملاحظة (اختياري)</span><input className="tk-in" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} /></div>
              </div>
              <label className="cu-check">
                <input type="checkbox" checked={signed} onChange={(e) => setSigned(e.target.checked)} />
                <span><b>وُقّع نموذج الاستعارة مع المستعير واستلم القطع</b><small>يُسجَّل التسليم باسمك، ويصل المستفيدَ بريدٌ بالقطع وموعد الإرجاع.</small></span>
              </label>
              <div className="tk-modal-actions">
                <button type="button" className="tk-btn ghost" onClick={() => { setNote(''); setPanel('cancel'); }} disabled={busy}>إلغاء الطلب</button>
                <button type="button" className="tk-btn ok" disabled={busy || !signed} onClick={() => act(R.handover(b.borrowingId), { signed, expectedReturnDate: retDate, note })}>📦 تسليم القطع</button>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Admin: the documented return ── */}
      {mode === 'admin' && b.stage === 'out' && (
        <div className="cu-exit">
          <h4>↩ توثيق الإرجاع {isOverdue(b) && <span className="tk-pill red">تجاوز الموعد ({fmtDay(b.expectedReturnDate)})</span>}</h4>
          <p className="bw-hint">أكّد استلام كل قطعة وحالتها — يُغلق الطلب عند إرجاع القطع كاملة، ويصل المستفيدَ بريدُ إثبات الإرجاع.</p>
          <div className="cu-items">
            {(b.items || []).map((i, n) => {
              const x = ret[i.key] || {};
              const set = (patch) => setRet(r => ({ ...r, [i.key]: { ...x, ...patch } }));
              return (
                <div className="cu-item" key={i.key}>
                  <label className="bw-ret">
                    <input type="checkbox" checked={!!x.returned} onChange={(e) => set({ returned: e.target.checked })} />
                    <span className="cu-item-n">{n + 1}</span><b>{i.name}</b>{Number(i.quantity) > 1 && <span className="tk-pill muted">×{i.quantity}</span>}
                  </label>
                  <div className="cu-item-grid two">
                    <select className="tk-in" value={x.condition || 'good'} onChange={(e) => set({ condition: e.target.value })} aria-label="الحالة عند الإرجاع">
                      {CONDITIONS.map(([v, t]) => <option key={v} value={v}>{`الحالة: ${t}`}</option>)}
                    </select>
                    <input className="tk-in" value={x.note || ''} maxLength={500} placeholder="ملاحظة (تلف، نقص…)" onChange={(e) => set({ note: e.target.value })} aria-label="ملاحظة" />
                  </div>
                </div>
              );
            })}
          </div>
          <Files api={api} R={R} b={b} kind="return" title="صور الإرجاع" canEdit onChanged={load} busy={busy} />
          <Files api={api} R={R} b={b} kind="signed" title="النسخة الموقّعة" canEdit onChanged={load} busy={busy} />
          <textarea className="tk-in" rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة عامة (اختياري)" aria-label="ملاحظة عامة" />
          <div className="tk-modal-actions">
            <button type="button" className="tk-btn ok" disabled={busy || !allBack}
              onClick={() => act(R.ret(b.borrowingId), { note, items: (b.items || []).map(i => ({ key: i.key, ...ret[i.key] })) })}>
              ✓ اعتماد الإرجاع الكامل
            </button>
          </div>
          {!allBack && <small className="bw-hint">حدّد كل القطع المُرجعة لتفعيل الاعتماد.</small>}
        </div>
      )}

      <div className="cu-cols">
        <section className="cu-box">
          <h4>👤 المستعير</h4>
          <dl className="cu-kv">
            {kv('رقم الهوية / الإقامة', u.nationalId, true)}
            {kv('الجوال', u.phoneNumber, true)}
            {kv('البريد', u.email)}
            {kv('الجنسية', u.nationality)}
            {kv('رقم المستفيد', b.userId, true)}
          </dl>
        </section>
        <section className="cu-box">
          <h4>📋 الاستعارة</h4>
          <dl className="cu-kv">
            {kv('القسم', sectionAr(b.section))}
            {kv(b.handedOverAt ? 'تاريخ الاستلام' : 'التاريخ المطلوب', fmtDay(b.borrowDate))}
            {kv('موعد الإرجاع', fmtDay(b.expectedReturnDate))}
            {kv('أُرجعت في', b.actualReturnDate ? fmtDay(b.actualReturnDate) : '')}
            {kv('الغرض', b.purpose)}
            {kv('توقيع المستفيد', b.signature)}
          </dl>
        </section>
      </div>

      <section className="cu-sec">
        <h4>القطع المطلوبة <small>({(b.items || []).length})</small></h4>
        <ol className="bw-items">
          {(b.items || []).map(i => (
            <li key={i.key}>
              <b>{i.name}</b>{Number(i.quantity) > 1 && <span className="tk-pill muted">×{i.quantity}</span>}
              {i.notes && <span className="bw-inote">{i.notes}</span>}
              {b.status === 'returned' && <span className={`tk-pill ${i.returnCondition === 'good' ? 'mint' : 'amber'}`}>↩ {(CONDITIONS.find(c => c[0] === i.returnCondition) || [null, 'أُرجعت'])[1]}{i.returnNote ? ` — ${i.returnNote}` : ''}</span>}
            </li>
          ))}
        </ol>
        <Files api={api} R={R} b={b} kind="request" title="صور المستفيد" onChanged={load} />
        {b.stage !== 'admin' && <Files api={api} R={R} b={b} kind="handover" title="صور التسليم" onChanged={load} />}
        {b.stage !== 'out' && <Files api={api} R={R} b={b} kind="return" title="صور الإرجاع" onChanged={load} />}
        {!['admin', 'out'].includes(b.stage) && <Files api={api} R={R} b={b} kind="signed" title="النسخة الموقّعة" onChanged={load} />}
      </section>

      <section className="cu-sec">
        <h4>السجل</h4>
        <ol className="cu-events">
          {(b.events || []).map((e, k) => (
            <li key={k} className={/rejected|cancelled/.test(e.type) ? 'no' : /approved|returned|handed/.test(e.type) ? 'ok' : ''}>
              <b>{e.by || '—'}</b> <small>{ROLE[e.role] || ''}</small> — {EVENT[e.type] || e.type}
              {e.type === 'forwarded' && <> من قسم {sectionAr(e.from)} إلى قسم <b>{sectionAr(e.to)}</b></>}
              <span className="when"> · {fmtWhen(e.at)}</span>
              {e.note && <div className="cmt">{e.note}</div>}
            </li>
          ))}
        </ol>
      </section>
    </Layer>
  );
};

/**
 * «الاستعارات» — one board for the three desks of the borrowing chain:
 *   mode 'section' (employee dashboard): the section's requests
 *   mode 'manager' (approvals hub): final approval
 *   mode 'admin'   (admin page): hand-over, printing and the return
 * onCount(n): the requests not closed yet (the tab badge).
 */
const BorrowBoard = ({ api, mode = 'admin', theme, target, onCount }) => {
  const R = useMemo(() => routes(mode), [mode]);
  const [rows, setRows] = useState(null);
  const [mine, setMine] = useState([]);
  const [filter, setFilter] = useState(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const close = useCallback(() => setOpen(null), []);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(R.list);
      const list = Array.isArray(data.borrowings) ? data.borrowings : [];
      setRows(list);
      if (Array.isArray(data.sections)) setMine(data.sections);
      const scope = mode === 'section' ? list.filter(b => (data.sections || []).includes(b.section)) : list;
      onCount?.(scope.filter(b => OPEN.includes(b.stage)).length);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر تحميل طلبات الاستعارة'));
      setRows([]);
    }
  }, [api, R, mode, onCount]);
  useEffect(() => { load(); }, [load]);

  const filters = FILTERS[mode](mine);
  const needle = q.trim().toLowerCase();
  const scoped = (rows || []).filter(b => !needle || searchText(b).includes(needle));
  const counts = Object.fromEntries(filters.map(([k, , fn]) => [k, scoped.filter(fn).length]));
  const active = filter || (filters.find(([k, , , o]) => o && counts[k] > 0) || filters[0])[0];
  const fn = (filters.find(f => f[0] === active) || filters[filters.length - 1])[2];
  const shown = scoped.filter(fn);

  return (
    <div className="tk cu bw" data-theme={theme} dir="rtl">
      <div className="tk-tab-head">
        <div>
          <h3>📦 {mode === 'section' ? 'طلبات الاستعارة' : mode === 'manager' ? 'اعتماد الاستعارات' : 'إدارة الاستعارات'}</h3>
          <p>{INTRO[mode]}</p>
          {mode === 'section' && mine.length > 0 && <p className="bw-mine">أقسامك: {mine.map(sectionAr).join('، ')}</p>}
        </div>
        <div className="cu-tools">
          <input className="tk-in" style={{ maxWidth: 300 }} placeholder="بحث بالاسم أو الرقم أو الجوال أو القطعة…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث" />
          <button type="button" className="tk-btn" onClick={load}>↻ تحديث</button>
        </div>
      </div>

      <KitFilters value={active} onChange={setFilter} options={filters.map(([k, label, , o]) => ({ key: k, label, count: o ? counts[k] : null }))} />

      {rows === null ? <div className="tk-doc-loading">جارٍ التحميل…</div> : shown.length ? (
        <div className="cu-list">{shown.map(b => <Card key={b.borrowingId} b={b} mode={mode} onOpen={setOpen} />)}</div>
      ) : (
        <div className="tk-blank">
          <span className="big">📦</span>
          <b>{mode === 'section' && !mine.length ? 'لست مسؤولًا عن قسم من أقسام فاب لاب' : 'لا توجد طلبات هنا'}</b>
          {mode === 'section' && active === 'review' && <span>تصل هنا طلبات الاستعارة التي يختار فيها المستفيد قسمك، وما يحوّله إليك مسؤولو الأقسام الأخرى.</span>}
        </div>
      )}

      {open && <View api={api} mode={mode} mine={mine} theme={theme} target={target} id={open} onClose={close} onChanged={load} />}
    </div>
  );
};

export default BorrowBoard;
