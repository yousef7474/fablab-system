import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'react-toastify';

// 3D printing tab → «أكواد الخصم»: discount codes for the 3D printing
// service. Admins and the 3D printing staff make them; the customer
// enters one on the request form or the quote page (or the staff add it
// to a request). The percent (0–100) comes off the quote total — 100% =
// free. Optional use limit and last valid day.

const QUICK = [10, 15, 25, 50, 100];
const STATE = {
  active: ['فعّال', 'Active', 'ok'],
  inactive: ['موقوف', 'Off', 'off'],
  expired: ['منتهي', 'Expired', 'off'],
  used_up: ['استُنفد', 'Used up', 'warn']
};
const errText = (err, isRTL, fallback) => {
  const d = err?.response?.data;
  return (isRTL ? d?.messageAr : d?.message) || d?.messageAr || fallback;
};
const fmtDay = (d, isRTL) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString(isRTL ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric'
}) : '');
const todayDay = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const BLANK = { code: '', percent: '', maxUses: '', expiresOn: '', note: '' };

const Print3DCoupons = ({ apiClient, isRTL, canEdit, onClose }) => {
  const [list, setList] = useState(null);
  const [draft, setDraft] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(null); // couponId

  const load = useCallback(async () => {
    try {
      const { data } = await apiClient.get('/print3d/coupons');
      setList(data.coupons || []);
    } catch (err) {
      toast.error(errText(err, isRTL, isRTL ? 'تعذّر تحميل أكواد الخصم' : 'Could not load the codes'));
      setList(l => l || []);
    }
  }, [apiClient, isRTL]);
  useEffect(() => { load(); }, [load]);

  const set = (k, v) => setDraft(d => ({ ...d, [k]: v }));
  const pct = draft.percent === '' ? null : Number(draft.percent);
  const pctOk = pct != null && Number.isInteger(pct) && pct >= 0 && pct <= 100;

  const create = async (e) => {
    e.preventDefault();
    if (!pctOk) { toast.error(isRTL ? 'نسبة الخصم رقم صحيح من 0 إلى 100' : 'The discount is a whole number from 0 to 100'); return; }
    setSaving(true);
    try {
      const { data } = await apiClient.post('/print3d/coupons', {
        code: draft.code.trim() || null, percent: pct,
        maxUses: draft.maxUses === '' ? null : Number(draft.maxUses),
        expiresOn: draft.expiresOn || null, note: draft.note.trim() || null
      });
      setList(l => [data.coupon, ...(l || [])]);
      setDraft(BLANK);
      toast.success(isRTL ? `تم إنشاء الكود ${data.coupon.code}` : `Code ${data.coupon.code} created`);
    } catch (err) {
      toast.error(errText(err, isRTL, isRTL ? 'تعذّر إنشاء الكود' : 'Could not create the code'));
    } finally {
      setSaving(false);
    }
  };

  const patch = async (c, body, done) => {
    setBusy(c.couponId);
    try {
      const { data } = await apiClient.patch(`/print3d/coupons/${c.couponId}`, body);
      setList(l => l.map(x => (x.couponId === c.couponId ? data.coupon : x)));
      if (done) toast.success(done);
    } catch (err) {
      toast.error(errText(err, isRTL, isRTL ? 'تعذّر الحفظ' : 'Save failed'));
    } finally {
      setBusy(null);
    }
  };
  const remove = async (c) => {
    if (!window.confirm(isRTL
      ? `حذف الكود ${c.code}؟${c.uses ? ` الطلبات التي استخدمته (${c.uses}) تحتفظ بخصمها.` : ''}`
      : `Delete the code ${c.code}?${c.uses ? ` Requests that used it (${c.uses}) keep their discount.` : ''}`)) return;
    setBusy(c.couponId);
    try {
      await apiClient.delete(`/print3d/coupons/${c.couponId}`);
      setList(l => l.filter(x => x.couponId !== c.couponId));
      toast.success(isRTL ? 'تم حذف الكود' : 'Code deleted');
    } catch (err) {
      toast.error(errText(err, isRTL, isRTL ? 'تعذّر الحذف' : 'Delete failed'));
    } finally {
      setBusy(null);
    }
  };
  const copy = (code) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(code).then(() => toast.success(isRTL ? `نُسخ الكود ${code}` : `Copied ${code}`), () => {});
    }
  };

  return (
    <motion.div className="p3t-modal-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div
        className="p3t-modal p3t-cp"
        dir={isRTL ? 'rtl' : 'ltr'}
        initial={{ opacity: 0, y: 24, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 24, scale: 0.96 }}
        onClick={e => e.stopPropagation()}
      >
        <div className="p3t-modal-head">
          <div>
            <div className="p3t-modal-kicker">{isRTL ? 'خدمة الطباعة ثلاثية الأبعاد' : '3D printing service'}</div>
            <h3 className="p3t-cp-title">{isRTL ? '🏷️ أكواد الخصم' : '🏷️ Discount codes'}</h3>
          </div>
          <button type="button" className="p3t-modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="p3t-modal-body">
          <p className="p3t-staff-intro">
            {isRTL
              ? 'يُدخل العميل الكود في نموذج طلب الطباعة أو في صفحة عرض السعر قبل الموافقة، أو تضيفه أنت من تفاصيل الطلب. تُخصم النسبة من إجمالي عرض السعر، و100% تجعل الطباعة مجانية.'
              : 'The customer enters the code on the request form or on the quote page before accepting, or you add it from the request. The percent comes off the quote total; 100% makes the print free.'}
          </p>

          {canEdit && (
            <form className="p3t-cp-new" onSubmit={create}>
              <div className="p3t-cp-grid">
                <label>
                  <span>{isRTL ? 'نسبة الخصم %' : 'Discount %'} <i>*</i></span>
                  <input type="number" min="0" max="100" step="1" inputMode="numeric" value={draft.percent}
                    onChange={e => set('percent', e.target.value)} placeholder="0 – 100" required />
                </label>
                <label>
                  <span>{isRTL ? 'الكود (اختياري)' : 'Code (optional)'}</span>
                  <input type="text" dir="ltr" maxLength={32} value={draft.code} onChange={e => set('code', e.target.value.toUpperCase())}
                    placeholder={isRTL ? 'يُولَّد تلقائيًا' : 'Made for you'} />
                </label>
                <label>
                  <span>{isRTL ? 'عدد مرات الاستخدام' : 'Uses allowed'}</span>
                  <input type="number" min="1" step="1" value={draft.maxUses} onChange={e => set('maxUses', e.target.value)}
                    placeholder={isRTL ? 'بلا حد' : 'No limit'} />
                </label>
                <label>
                  <span>{isRTL ? 'صالح حتى' : 'Valid until'}</span>
                  <input type="date" min={todayDay()} value={draft.expiresOn} onChange={e => set('expiresOn', e.target.value)} />
                </label>
              </div>
              <div className="p3t-cp-quick">
                {QUICK.map(n => (
                  <button key={n} type="button" className={`p3t-chip ${pct === n ? 'is-active' : ''}`} onClick={() => set('percent', String(n))}>
                    {n}%{n === 100 ? (isRTL ? ' · مجاني' : ' · free') : ''}
                  </button>
                ))}
              </div>
              <label className="p3t-cp-note">
                <span>{isRTL ? 'ملاحظة (لمن هذا الكود؟)' : 'Note (who is it for?)'}</span>
                <input type="text" maxLength={300} value={draft.note} onChange={e => set('note', e.target.value)}
                  placeholder={isRTL ? 'مثال: طلاب مسابقة الروبوت' : 'e.g., robotics contest students'} />
              </label>
              <div className="p3t-cp-actions">
                {pctOk && (
                  <span className={`p3t-cp-hint ${pct === 100 ? 'is-free' : ''}`}>
                    {pct === 100
                      ? (isRTL ? 'خصم كامل — الطلب بدون مقابل' : 'Full discount — the print is free')
                      : (isRTL ? `مثال: عرض بـ 100 ر.س يصبح ${(100 - pct).toFixed(2)} ر.س` : `e.g., a 100 SAR quote becomes ${(100 - pct).toFixed(2)} SAR`)}
                  </span>
                )}
                <span className="p3t-grow" />
                <button type="submit" className="p3t-btn p3t-btn--primary" disabled={saving || !pctOk}>
                  {saving ? '…' : (isRTL ? '＋ إنشاء الكود' : '＋ Create code')}
                </button>
              </div>
            </form>
          )}

          {list === null ? (
            <p className="p3t-staff-empty">{isRTL ? 'جاري التحميل…' : 'Loading…'}</p>
          ) : !list.length ? (
            <p className="p3t-staff-empty">{isRTL ? 'لا توجد أكواد خصم بعد' : 'No discount codes yet'}</p>
          ) : (
            <ul className="p3t-cp-list">
              {list.map(c => {
                const st = STATE[c.state] || STATE.active;
                return (
                  <li key={c.couponId} className={c.state !== 'active' ? 'is-dim' : ''}>
                    <span className={`p3t-cp-pct ${c.percent === 100 ? 'is-free' : ''}`}>{c.percent}%</span>
                    <div className="p3t-cp-main">
                      <div className="p3t-cp-code">
                        <button type="button" dir="ltr" onClick={() => copy(c.code)} title={isRTL ? 'نسخ الكود' : 'Copy'}>{c.code}</button>
                        <span className={`p3t-cp-state is-${st[2]}`}>{isRTL ? st[0] : st[1]}</span>
                      </div>
                      <small>
                        {isRTL ? 'الاستخدام:' : 'Used:'} <b>{c.uses}{c.maxUses != null ? ` / ${c.maxUses}` : ''}</b>
                        {c.expiresOn && <> · {isRTL ? 'حتى' : 'until'} {fmtDay(c.expiresOn, isRTL)}</>}
                        {c.createdBy && <> · {isRTL ? 'أنشأه' : 'by'} {c.createdBy}</>}
                      </small>
                      {c.note && <small className="p3t-cp-notetext">{c.note}</small>}
                    </div>
                    {canEdit && (
                      <div className="p3t-cp-btns">
                        <button type="button" className={`p3t-switch ${c.isActive ? 'is-on' : ''}`} disabled={busy === c.couponId}
                          onClick={() => patch(c, { isActive: !c.isActive }, c.isActive ? (isRTL ? 'أُوقف الكود' : 'Code switched off') : (isRTL ? 'فُعّل الكود' : 'Code switched on'))}
                          aria-pressed={c.isActive} title={c.isActive ? (isRTL ? 'إيقاف' : 'Switch off') : (isRTL ? 'تفعيل' : 'Switch on')}>
                          <span className="p3t-switch-knob" />{c.isActive ? (isRTL ? 'مفعّل' : 'On') : (isRTL ? 'موقوف' : 'Off')}
                        </button>
                        <button type="button" className="p3t-btn p3t-btn--danger p3t-btn--sm" disabled={busy === c.couponId} onClick={() => remove(c)}>
                          {isRTL ? 'حذف' : 'Delete'}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

export default Print3DCoupons;
