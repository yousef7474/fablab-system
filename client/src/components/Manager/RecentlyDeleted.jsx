import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../../config/api';
import { KitFilters } from '../TrainingKits/KitList';
import { SECTION_AR } from '../Chat/chatApi';
import '../TrainingKits/TrainingKits.css';
import '../shared/RequestDecisionLog.css';
import './RecentlyDeleted.css';

// «المحذوف مؤخرًا» — what the manager deleted (financial, design, workshop,
// product and meeting requests, execution plans, training kits). Deleting
// only hides a request; restoring brings it back as it was, same status,
// for its employee, project management and the manager
// (server/controllers/recentlyDeletedController.js).

const fmtAt = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  return `${d.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' })} · ${d.toLocaleTimeString('ar-SA-u-nu-latn', { hour: 'numeric', minute: '2-digit' })}`;
};
const sar = (n) => `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س`;
// Search: Arabic letter forms and Latin case don't matter.
const norm = (s) => String(s || '').toLowerCase()
  .replace(/[\u064B-\u0652\u0640]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/[\s\-_.]+/g, ' ').trim();

const RecentlyDeleted = ({ theme }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [type, setType] = useState('all');
  const [q, setQ] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [ask, setAsk] = useState(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const { data: d } = await api.get('/recently-deleted');
      setData(d);
    } catch (err) {
      setError(err?.response?.data?.messageAr || 'تعذّر تحميل المحذوفات');
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const items = useMemo(() => data?.items || [], [data]);
  const shown = useMemo(() => {
    const words = norm(q).split(' ').filter(Boolean);
    return items.filter(i => (type === 'all' || i.type === type)
      && words.every(w => norm(`${i.title} ${i.number} ${i.employeeName} ${i.typeLabel} ${SECTION_AR[i.section] || i.section || ''}`).includes(w)));
  }, [items, type, q]);

  const options = [
    { key: 'all', label: 'الكل', count: items.length },
    ...Object.entries(data?.types || {}).filter(([k]) => data?.counts?.[k]).map(([k, t]) => ({ key: k, label: `${t.icon} ${t.label}`, count: data.counts[k] }))
  ];

  const restore = async (it) => {
    setBusyId(it.id);
    try {
      const { data: r } = await api.post(`/recently-deleted/${it.type}/${it.id}/restore`, { withLinked: true });
      toast.success(r.messageAr || 'استُرجع');
      setAsk(null);
      await load();
    } catch (err) {
      toast.error(err?.response?.data?.messageAr || 'تعذّر الاسترجاع');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="tk rdl rcd" data-theme={theme} dir="rtl">
      <div className="rdl-head">
        <div>
          <h3>🗑 المحذوف مؤخرًا</h3>
          <p>الطلبات التي حذفها المدير لا تُمحى من قاعدة البيانات. استرجع أيًا منها فيعود كما كان قبل الحذف (بنفس حالته ومساره وملفاته) لدى مسؤول القسم وإدارة المشاريع والمدير.</p>
        </div>
      </div>
      <div className="rdl-bar">
        <KitFilters options={options} value={type} onChange={setType} />
        <input className="tk-in rdl-q" type="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="بحث بالعنوان أو الرقم أو اسم الموظف" aria-label="بحث في المحذوفات" />
      </div>

      {error && <div className="rdl-error" role="alert">{error} <button type="button" className="tk-btn" onClick={load}>إعادة المحاولة</button></div>}
      {!error && !data && <div className="rdl-empty">جارٍ التحميل…</div>}
      {!error && data && !shown.length && <div className="rdl-empty">{items.length ? 'لا توجد نتائج مطابقة' : 'لا توجد طلبات محذوفة'}</div>}

      <ul className="rdl-list">
        {shown.map(it => (
          <li key={`${it.type}-${it.id}`} className="rdl-item rcd-item">
            <div className="rdl-top">
              <span className="mono rdl-no" dir="ltr">{it.number}</span>
              <span className="tk-pill violet">{it.icon} {it.typeLabel}</span>
              <span className="tk-pill" title="الحالة التي يعود بها عند الاسترجاع">{it.statusLabel}</span>
              {it.amount != null && it.amount > 0 && <span className="tk-pill">{sar(it.amount)}</span>}
              <span className="rdl-date">🗑 حُذف {fmtAt(it.deletedAt)}{it.deletedBy === 'employee' ? ' — حذفه الموظف' : ''}</span>
            </div>
            <b className="rdl-name">{it.title || `${it.typeLabel} بلا عنوان`}</b>
            <div className="rdl-sub">{it.employeeName || '—'}{it.section ? ` · ${SECTION_AR[it.section] || it.section}` : ''}</div>
            {it.type === 'finance' && it.linked?.length > 0 && (
              <div className="rdl-note"><b>يُسترجع معه</b> {it.linked.map(l => `طلب التصميم ${l.number}${l.title ? ` «${l.title}»` : ''}`).join('، ')}</div>
            )}
            {it.type === 'media' && it.financeDeleted && (
              <div className="rdl-note"><b>مرتبط</b> بطلب الصرف {it.financeNo || ''} المحذوف أيضًا — استرجاع طلب الصرف يعيدهما معًا.</div>
            )}
            <div className="rcd-actions">
              {ask === it.id ? (
                <>
                  <span>استرجاع «{it.title || it.number}»؟</span>
                  <button type="button" className="tk-btn primary" disabled={busyId === it.id} onClick={() => restore(it)}>{busyId === it.id ? 'جارٍ الاسترجاع…' : '↩ نعم، استرجع'}</button>
                  <button type="button" className="tk-btn" disabled={busyId === it.id} onClick={() => setAsk(null)}>إلغاء</button>
                </>
              ) : (
                <button type="button" className="tk-btn" onClick={() => setAsk(it.id)}>↩ استرجاع</button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default RecentlyDeleted;
