import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { compressImage, errorText, printDocument } from '../TrainingKits/kitApi';
import { Layer, Photo, AddPhotos } from './CustodyParts';
import {
  OWNERSHIP, CATEGORIES, CONDITIONS, B_TYPES, ROLE, label, statusOf, eventText, fmtDay, fmtWhen, isOverdue, todayYmd, routes, uploadPhoto,
  downloadPdf, blobError
} from './custodyModel';

// Exit (their own items leaving) / return (FabLab's coming back): date,
// who took / returned them, each item's condition and photos.
const ExitForm = ({ api, R, rec, onDone, onCancel }) => {
  const o = OWNERSHIP[rec.ownership];
  const [f, setF] = useState({ exitDate: rec.exitDate || todayYmd(), exitRecipient: rec.exitRecipient || rec.beneficiaryName, exitNote: rec.exitNote || '' });
  const [items, setItems] = useState(() => rec.items.map(i => ({ key: i.key, exitCondition: i.exitCondition || i.condition || 'good', exitNotes: i.exitNotes || '' })));
  const [pending, setPending] = useState({}); // itemKey | '' → [File]
  const [busy, setBusy] = useState(false);
  const saved = (k) => (rec.files || []).filter(x => x.stage === 'exit' && (x.itemKey || '') === k);
  const total = (rec.files || []).filter(x => x.stage === 'exit').length + Object.values(pending).reduce((a, l) => a + l.length, 0);
  const add = async (k, files) => {
    const small = await Promise.all(files.filter(x => /^image\//.test(x.type)).map(compressImage));
    setPending(p => ({ ...p, [k]: [...(p[k] || []), ...small] }));
  };
  const [removed, setRemoved] = useState([]);
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      for (const id of removed) {
        // eslint-disable-next-line no-await-in-loop
        await api.delete(R.removeFile(rec.recordId, id)).catch(() => {});
      }
      for (const [k, list] of Object.entries(pending)) {
        for (const file of list) {
          // eslint-disable-next-line no-await-in-loop
          await uploadPhoto(api, R, rec.recordId, file, 'exit', k || null);
        }
      }
      await api.post(R.exit(rec.recordId), { ...f, items });
      toast.success(`سُجّل ${o.exit} — بانتظار الاعتماد`);
      onDone();
    } catch (err) {
      toast.error(errorText(err, 'تعذّر الحفظ'));
    } finally {
      setBusy(false);
    }
  };
  const photosOf = (k, name) => (
    <div className="cu-photos">
      {saved(k).filter(p => !removed.includes(p.fileId)).map(p => <Photo key={p.fileId} api={api} url={R.file(p.fileId)} alt={name} onRemove={() => setRemoved(r => [...r, p.fileId])} />)}
      {(pending[k] || []).map((file, j) => <Photo key={`p${j}`} file={file} alt={name} onRemove={() => setPending(p => ({ ...p, [k]: p[k].filter((_, x) => x !== j) }))} />)}
      <AddPhotos onPick={(files) => add(k, files)} />
    </div>
  );
  return (
    <div className="cu-exit">
      <h4>↪ {o.requestExit}</h4>
      <div className="cu-grid">
        <div className="tk-field"><span className="tk-lbl">{o.exitDate}</span><input className="tk-in" type="date" min={rec.entryDate} value={f.exitDate} onChange={(e) => setF(x => ({ ...x, exitDate: e.target.value }))} /></div>
        <div className="tk-field"><span className="tk-lbl">{o.recipient}</span><input className="tk-in" value={f.exitRecipient} maxLength={200} onChange={(e) => setF(x => ({ ...x, exitRecipient: e.target.value }))} /></div>
      </div>
      <div className="cu-items">
        {rec.items.map((i, n) => {
          const x = items.find(y => y.key === i.key);
          return (
            <div className="cu-item" key={i.key}>
              <div className="cu-item-head"><span className="cu-item-n">{n + 1}</span><b>{i.name}</b>{i.quantity > 1 && <span className="tk-pill muted">×{i.quantity}</span>}</div>
              <div className="cu-item-grid two">
                <select className="tk-in" value={x.exitCondition} onChange={(e) => setItems(l => l.map(y => (y.key === i.key ? { ...y, exitCondition: e.target.value } : y)))} aria-label="الحالة">
                  {CONDITIONS.map(([v, t]) => <option key={v} value={v}>{`الحالة عند ${o.exit}: ${t}`}</option>)}
                </select>
                <input className="tk-in" value={x.exitNotes} maxLength={1000} placeholder="ملاحظات (نقص، تلف…)" onChange={(e) => setItems(l => l.map(y => (y.key === i.key ? { ...y, exitNotes: e.target.value } : y)))} aria-label="ملاحظات" />
              </div>
              {photosOf(i.key, i.name)}
            </div>
          );
        })}
      </div>
      <div className="tk-field">
        <span className="tk-lbl">صور عامة (اختياري)</span>
        {photosOf('', 'صورة عامة')}
      </div>
      <div className="tk-field"><span className="tk-lbl">ملاحظات</span><textarea className="tk-in" rows={2} maxLength={3000} value={f.exitNote} onChange={(e) => setF(x => ({ ...x, exitNote: e.target.value }))} /></div>
      {!total && <p className="tk-hint">📷 أرفق صورة واحدة على الأقل للقطع عند {o.exit} — الاعتماد يحتاجها.</p>}
      <div className="tk-modal-actions">
        <button type="button" className="tk-btn ghost" onClick={onCancel} disabled={busy}>إلغاء</button>
        <button type="button" className="tk-btn primary" onClick={submit} disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ وإرسال للاعتماد'}</button>
      </div>
    </div>
  );
};

/** One custody record: details, photos, history and its actions. */
const CustodyView = ({ api, base, theme, target, recordId, onClose, onChanged, onEdit }) => {
  const R = useMemo(() => routes(base), [base]);
  const [rec, setRec] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(R.one(recordId));
      setRec(data.record);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر تحميل العهدة'));
      onClose();
    }
  }, [api, R, recordId, onClose]);
  useEffect(() => { load(); }, [load]);
  const changed = () => { load(); onChanged?.(); };

  const decide = async (decision) => {
    const stage = rec.status === 'exit_pending' ? 'exit' : 'entry';
    if (decision === 'reject' && !note.trim()) { toast.error('اكتب سبب الرفض في الملاحظات'); return; }
    setBusy(true);
    try {
      await api.post(R.decide(rec.recordId), { stage, decision, note: note.trim() });
      const o = OWNERSHIP[rec.ownership];
      toast.success(decision === 'approve' ? `تم ${stage === 'entry' ? o.approveEntry : o.approveExit}` : 'تم الرفض');
      setNote('');
      changed();
    } catch (err) {
      toast.error(errorText(err, 'تعذّر الحفظ'));
    } finally {
      setBusy(false);
    }
  };
  const cancelExit = async () => {
    if (!window.confirm('إلغاء طلب الخروج وحذف صوره؟ تبقى العهدة قائمة.')) return;
    setBusy(true);
    try { await api.post(R.cancelExit(rec.recordId)); toast.success('أُلغي الطلب'); changed(); } catch (err) { toast.error(errorText(err, 'تعذّر الإلغاء')); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm(`حذف العهدة ${rec.recordNumber}؟`)) return;
    setBusy(true);
    try { await api.delete(R.one(rec.recordId)); toast.success('حُذفت العهدة'); onChanged?.(); onClose(); } catch (err) { toast.error(errorText(err, 'تعذّر الحذف')); setBusy(false); }
  };
  // Reception can photograph the items right here before approving.
  const addEntryPhotos = async (itemKey, files) => {
    setBusy(true);
    try {
      const small = await Promise.all(files.filter(x => /^image\//.test(x.type)).map(compressImage));
      for (const file of small) {
        // eslint-disable-next-line no-await-in-loop
        await uploadPhoto(api, R, rec.recordId, file, 'entry', itemKey);
      }
      toast.success('أُضيفت الصورة');
      changed();
    } catch (err) {
      toast.error(errorText(err, 'تعذّر رفع الصورة'));
    } finally {
      setBusy(false);
    }
  };
  const print = () => printDocument(api, R.document(rec.recordId)).catch(err => toast.error(errorText(err, 'تعذّر تجهيز النموذج')));
  const [pdfBusy, setPdfBusy] = useState(false);
  const pdf = async () => {
    setPdfBusy(true);
    try { await downloadPdf(api, R.pdf(rec.recordId), `${rec.recordNumber} - ${rec.beneficiaryName}`); }
    catch (err) { toast.error(await blobError(err, 'تعذّر إنشاء ملف PDF')); }
    finally { setPdfBusy(false); }
  };

  if (!rec) {
    return <Layer target={target} theme={theme} onClose={onClose}><div className="tk-doc-loading">جارٍ التحميل…</div></Layer>;
  }
  const o = OWNERSHIP[rec.ownership];
  const s = statusOf(rec);
  const b = rec.beneficiary || {};
  const photos = (stage, key) => (rec.files || []).filter(f => f.stage === stage && (key === undefined ? !f.itemKey : f.itemKey === key));
  const showExit = ['exit_pending', 'closed'].includes(rec.status);
  const waiting = ['entry_pending', 'exit_pending'].includes(rec.status);
  // The entry is approved by the manager; until then the admin page only
  // prepares the record (data and photos) and cannot print it.
  const canDecide = rec.status === 'entry_pending' ? rec.can?.decideEntry !== false : true;
  const canPrint = rec.can?.print !== false;
  const lastNo = [...(rec.events || [])].reverse().find(e => ['entry_rejected', 'exit_rejected'].includes(e.type));
  const kv = (k, v, mono) => <div className="cu-kv"><dt>{k}</dt><dd className={mono ? 'mono' : undefined}>{v || '—'}</dd></div>;

  return (
    <Layer target={target} theme={theme} onClose={() => !busy && onClose()} labelledBy="cu-v-title">
      <div className="cu-head">
        <div>
          <span className="cu-eyebrow">{o.icon} {o.label} · <span className="mono">{rec.recordNumber}</span></span>
          <h3 id="cu-v-title">{rec.beneficiaryName}</h3>
          <div className="cu-meta">
            <span className={`tk-pill ${s.tone}`}>{s.label}</span>
            <span className={`tk-pill ${rec.ownership === 'fablab' ? 'violet' : 'cyan'}`}>{o.short}</span>
            {isOverdue(rec) && <span className="tk-pill red">تجاوز الموعد المتوقع</span>}
            {rec.workspaceNumber && <span className="tk-pill muted">🪑 {rec.workspaceNumber}</span>}
          </div>
        </div>
        <div className="cu-head-actions">
          {canPrint && <button type="button" className="tk-btn sm" onClick={pdf} disabled={pdfBusy}>{pdfBusy ? 'جارٍ التجهيز…' : '⬇ PDF'}</button>}
          {canPrint && <button type="button" className="tk-btn sm" onClick={print}>🖨 طباعة</button>}
          <button type="button" className="tk-btn ghost icon" onClick={onClose} disabled={busy} aria-label="إغلاق">✕</button>
        </div>
      </div>

      {rec.status === 'rejected' && lastNo && (
        <div className="tk-note red" style={{ margin: 0 }}><span className="tk-note-ico">✕</span><div><b>رُفض {o.entry} — {lastNo.by} ({ROLE[lastNo.role] || ''})</b>{lastNo.note}</div></div>
      )}
      {rec.status === 'active' && lastNo?.type === 'exit_rejected' && (
        <div className="tk-note amber" style={{ margin: 0 }}><span className="tk-note-ico">↩</span><div><b>رُفض طلب {o.exit} — {lastNo.by}</b>{lastNo.note}</div></div>
      )}

      {waiting && !exitOpen && !canDecide && (
        <div className="cu-decision">
          <b>⏳ بانتظار اعتماد المدير</b>
          <p>أُرسلت العهدة لصفحة المدير ليعتمدها («الاعتمادات والطلبات» ← العهد). يمكنك تعديل بياناتها وإضافة صورها حتى يعتمدها — ولا تُطبع ولا يُسجَّل خروجها قبل الاعتماد.</p>
        </div>
      )}
      {waiting && !exitOpen && canDecide && (
        <div className="cu-decision">
          <b>{rec.status === 'entry_pending' ? `بانتظار ${o.approveEntry}` : `بانتظار ${o.approveExit}`}</b>
          <p>{rec.status === 'entry_pending' ? 'راجع البيانات والصور، ثم اعتمد أو ارفض. بعد اعتمادك تُطبع العهدة ويعمل عليها فريق الإدارة.' : 'راجع بيانات الخروج وصوره، ثم اعتمد أو ارفض.'}</p>
          <textarea className="tk-in" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظات (مطلوبة عند الرفض)" maxLength={2000} aria-label="ملاحظات القرار" />
          <div className="tk-modal-actions">
            <button type="button" className="tk-btn danger" onClick={() => decide('reject')} disabled={busy}>✕ رفض</button>
            <button type="button" className="tk-btn ok" onClick={() => decide('approve')} disabled={busy}>✓ {rec.status === 'entry_pending' ? o.approveEntry : o.approveExit}</button>
          </div>
        </div>
      )}

      <div className="cu-cols">
        <section className="cu-box">
          <h4>👤 المستفيد</h4>
          <dl>
            {kv('رقم الهوية / الإقامة', b.nationalId, true)}
            {kv('الجوال', b.phone, true)}
            {kv('البريد', b.email)}
            {kv('الصفة', label(B_TYPES, b.type))}
            {kv('الجنسية', b.nationality)}
            {kv('الجهة / الوظيفة', [b.organization, b.job].filter(Boolean).join(' — '))}
            {rec.userId && kv('سجل المستفيد', rec.userId, true)}
          </dl>
        </section>
        <section className="cu-box">
          <h4>📋 {o.entry}</h4>
          <dl>
            {kv(o.entryDate, fmtDay(rec.entryDate))}
            {kv(o.expected, rec.expectedExitDate ? fmtDay(rec.expectedExitDate) : '')}
            {kv('مكان الحفظ / الاستخدام', rec.location)}
            {kv('الغرض', rec.purpose)}
            {kv('ملاحظات', rec.entryNote)}
            {kv('سجّلها', rec.createdByName)}
          </dl>
        </section>
      </div>

      <section className="cu-sec">
        <h4>القطع <small>({rec.items.length})</small></h4>
        <div className="cu-items">
          {rec.items.map((i, n) => (
            <div className="cu-item view" key={i.key}>
              <div className="cu-item-head">
                <span className="cu-item-n">{n + 1}</span>
                <b>{i.name}</b>
                {i.quantity > 1 && <span className="tk-pill muted">×{i.quantity}</span>}
                <span className="tk-pill muted">{label(CATEGORIES, i.category)}</span>
                <span className="tk-pill muted">{label(CONDITIONS, i.condition)}</span>
              </div>
              {(i.brand || i.serial || i.notes) && (
                <div className="cu-item-sub">
                  {i.brand && <span>{i.brand}</span>}
                  {i.serial && <span className="mono" dir="ltr">S/N {i.serial}</span>}
                  {i.notes && <span>{i.notes}</span>}
                </div>
              )}
              <div className="cu-photo-row">
                <span className="cu-stage">{o.entry}</span>
                <div className="cu-photos">
                  {photos('entry', i.key).length ? photos('entry', i.key).map(p => <Photo key={p.fileId} api={api} url={R.file(p.fileId)} alt={i.name} />) : <span className="cu-nophoto">بلا صورة</span>}
                  {['entry_pending', 'rejected'].includes(rec.status) && <AddPhotos disabled={busy} onPick={(files) => addEntryPhotos(i.key, files)} />}
                </div>
              </div>
              {showExit && (
                <div className="cu-photo-row">
                  <span className="cu-stage">{o.exit}</span>
                  <div className="cu-photos">
                    <span className="tk-pill muted">{label(CONDITIONS, i.exitCondition)}</span>
                    {i.exitNotes && <span className="cu-item-sub">{i.exitNotes}</span>}
                    {photos('exit', i.key).map(p => <Photo key={p.fileId} api={api} url={R.file(p.fileId)} alt={i.name} />)}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
        {photos('exit').length > 0 && showExit && (
          <div className="cu-photo-row"><span className="cu-stage">صور عامة</span><div className="cu-photos">{photos('exit').map(p => <Photo key={p.fileId} api={api} url={R.file(p.fileId)} />)}</div></div>
        )}
      </section>

      {showExit && !exitOpen && (
        <section className="cu-box">
          <h4>↪ {o.exit}</h4>
          <dl>
            {kv(o.exitDate, fmtDay(rec.exitDate))}
            {kv(o.recipient, rec.exitRecipient)}
            {kv('ملاحظات', rec.exitNote)}
          </dl>
        </section>
      )}

      {exitOpen && <ExitForm api={api} R={R} rec={rec} onCancel={() => setExitOpen(false)} onDone={() => { setExitOpen(false); changed(); }} />}

      <section className="cu-sec">
        <h4>السجل</h4>
        <ol className="cu-events">
          {(rec.events || []).map((e, k) => (
            <li key={k} className={e.type.endsWith('rejected') ? 'no' : e.type.endsWith('approved') ? 'ok' : ''}>
              <b>{e.by || '—'}</b> <small>{ROLE[e.role] || ''}</small> — {eventText(e, o)} <span className="when">· {fmtWhen(e.at)}</span>
              {e.note && <div className="cmt">{e.note}</div>}
            </li>
          ))}
        </ol>
      </section>

      {!exitOpen && (
        <div className="tk-modal-actions">
          {['entry_pending', 'rejected'].includes(rec.status) && <button type="button" className="tk-btn danger" onClick={remove} disabled={busy}>🗑 حذف</button>}
          {['entry_pending', 'rejected'].includes(rec.status) && <button type="button" className="tk-btn" onClick={() => onEdit(rec)} disabled={busy}>✎ {rec.status === 'rejected' ? 'تعديل وإعادة الإرسال' : 'تعديل'}</button>}
          {rec.status === 'exit_pending' && <button type="button" className="tk-btn ghost" onClick={cancelExit} disabled={busy}>إلغاء طلب {o.exit}</button>}
          {rec.status === 'exit_pending' && <button type="button" className="tk-btn" onClick={() => setExitOpen(true)} disabled={busy}>✎ تعديل بيانات {o.exit}</button>}
          {rec.status === 'active' && <button type="button" className="tk-btn primary" onClick={() => setExitOpen(true)} disabled={busy}>↪ {o.requestExit}</button>}
        </div>
      )}
    </Layer>
  );
};

export default CustodyView;
