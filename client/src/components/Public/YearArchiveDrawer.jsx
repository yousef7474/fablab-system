import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';

/**
 * «أرشيف الأعوام» on the shared overview page — every platform year: the
 * archived ones with their frozen numbers (services, months, workshops,
 * supported projects) and the annual report of each (the current year's
 * report is live). Read-only, through the page's secret link.
 */
const MONTHS = ['ينا', 'فبر', 'مار', 'أبر', 'ماي', 'يون', 'يول', 'أغس', 'سبت', 'أكت', 'نوف', 'ديس'];
const int = (v) => Number(v || 0).toLocaleString('en-US');
const Svg = ({ children, size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const BoxIcon = (p) => <Svg {...p}><rect x="2" y="3" width="20" height="5" rx="1" /><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" /><line x1="10" y1="12" x2="14" y2="12" /></Svg>;

const YearArchiveDrawer = ({ token, apiUrl, isRTL, t }) => {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const btn = useRef(null);
  const base = `${apiUrl}/public/overview/${token}/years`;
  const load = useCallback(async () => {
    try { const { data: d } = await axios.get(base); setData(d); } catch { setData(x => x || { years: [] }); }
  }, [base]);
  useEffect(() => { if (open) load(); }, [open, load]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  const fmt = (d) => (d ? new Date(d).toLocaleDateString(isRTL ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

  return (
    <>
      <button type="button" ref={btn} className="mo-year-btn" onClick={() => setOpen(true)} aria-haspopup="dialog" title={t('أرشيف الأعوام والتقارير السنوية', 'Year archive and annual reports')}>
        <BoxIcon size={16} /><span>{t('أرشيف الأعوام', 'Year archive')}</span>
      </button>
      {open && createPortal(
        <div className="mo-exec-layer" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <section className="mo-exec mo-years" role="dialog" aria-modal="true" aria-labelledby="mo-years-title" dir={isRTL ? 'rtl' : 'ltr'}>
            <header className="mo-exec-head">
              <div>
                <h2 id="mo-years-title"><BoxIcon size={18} /> {t('أرشيف الأعوام', 'Year archive')}</h2>
                <p>{t('أرقام كل عام في المنصة وتقريره السنوي. عند بدء عام جديد تُحفظ أرقام العام السابق هنا — وتبقى كل البيانات في المنصة كما هي.', 'Each platform year with its annual report. Starting a new year keeps the previous year\'s numbers here — all data stays in the platform.')}</p>
              </div>
              <button type="button" className="mo-icon-btn" onClick={() => setOpen(false)} aria-label={t('إغلاق', 'Close')}><Svg><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></Svg></button>
            </header>
            {!data ? <p className="mo-exec-empty">{t('جارٍ التحميل…', 'Loading…')}</p> : (
              <div className="mo-years-list">
                {data.years.map(y => {
                  const s = y.snapshot;
                  const max = s ? Math.max(1, ...s.months) : 1;
                  const final = y.finalizedAt || s?.complete;
                  return (
                    <article key={y.year} className={`mo-year ${y.status === 'open' ? 'is-open' : ''}`}>
                      <div className="mo-year-top">
                        <h3>{t(`عام ${y.year}`, `${y.year}`)}</h3>
                        <span className={`mo-year-tag ${y.status === 'open' ? 'now' : final ? 'final' : ''}`}>
                          {y.status === 'open' ? t('العام الحالي', 'Current year') : final ? t('مؤرشف — أرقام نهائية', 'Archived — final') : t(`مؤرشف — حتى ${fmt(s?.takenAt)}`, `Archived — as of ${fmt(s?.takenAt)}`)}
                        </span>
                      </div>
                      {s ? (
                        <>
                          <div className="mo-year-nums">
                            <div><b>{int(s.total)}</b><small>{t('تسجيل وطلب', 'sign-ups')}</small></div>
                            <div><b>{int(s.beneficiaries)}</b><small>{t('مستفيد', 'beneficiaries')}</small></div>
                            <div><b>{int(s.workshops?.held)}</b><small>{t('ورشة', 'workshops')}</small></div>
                            <div><b>{int(s.projects?.success)}</b><small>{t('قصة نجاح', 'success stories')}</small></div>
                          </div>
                          <div className="mo-year-bars" role="img" aria-label={t(`النشاط الشهري لعام ${y.year}`, `Monthly activity ${y.year}`)}>
                            {s.months.map((v, i) => <div key={i} title={`${MONTHS[i]}: ${int(v)}`}><i style={{ height: `${Math.max(v ? 4 : 0, Math.round((v / max) * 100))}%` }} /><span>{MONTHS[i]}</span></div>)}
                          </div>
                          <ul className="mo-year-top5">
                            {s.modules.slice().sort((a, b) => b.year - a.year).slice(0, 5).map(m => <li key={m.key}><span>{isRTL ? m.ar : m.en}</span><b>{int(m.year)}</b></li>)}
                          </ul>
                        </>
                      ) : <p className="mo-year-live">{t('أرقام هذا العام مباشرة في الصفحة — والتقرير يُحسب لحظة فتحه.', 'This year\'s numbers are live on the page — the report is computed when opened.')}</p>}
                      <a className="mo-year-report" href={`${base}/${y.year}/report`} target="_blank" rel="noopener noreferrer">🖨 {t(`التقرير السنوي ${y.year}`, `Annual report ${y.year}`)}</a>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>,
        btn.current?.closest('.mo-root') || document.body
      )}
    </>
  );
};

export default YearArchiveDrawer;
