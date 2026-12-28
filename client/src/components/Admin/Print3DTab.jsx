import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-toastify';
import api from '../../config/api';
import Print3DOptionsEditor from './Print3DOptionsEditor';
import Print3DStaffAccess from './Print3DStaffAccess';
import Print3DServiceStatus from './Print3DServiceStatus';
import Print3DCoupons from './Print3DCoupons';
import './Print3DTab.css';
import { useActiveYear, inYear } from '../../config/activeYear';

const API_URL = process.env.NODE_ENV === 'production'
  ? '/api'
  : (process.env.REACT_APP_API_URL || 'http://localhost:5000/api');

const SAR = (n) => `${Number(n || 0).toFixed(2)} ر.س`;
const fmtNo = (n) => n == null ? '—' : `P3D-${String(n).padStart(4, '0')}`;
const fmtWhen = (v) => v ? new Date(v).toLocaleString('ar-SA-u-ca-gregory-nu-latn', {
  calendar: 'gregory', hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short'
}) : '—';

const STATUS_BADGES = {
  submitted: { text: 'مستلم',          bg: '#e0e7ff', fg: '#3730a3', border: '#c7d2fe' },
  quoted:    { text: 'بانتظار القرار', bg: '#fef3c7', fg: '#92400e', border: '#fde68a' },
  accepted:  { text: 'تمت الموافقة',   bg: '#dcfce7', fg: '#166534', border: '#86efac' },
  rejected:  { text: 'مرفوض',           bg: '#fee2e2', fg: '#b91c1c', border: '#fecaca' },
  printing:  { text: 'قيد الطباعة',    bg: '#e0f2fe', fg: '#0369a1', border: '#7dd3fc' },
  ready:     { text: 'جاهز للاستلام',  bg: '#ccfbf1', fg: '#0f766e', border: '#5eead4' },
  completed: { text: 'مكتمل',           bg: '#dcfce7', fg: '#166534', border: '#86efac' },
  cancelled: { text: 'ملغى',            bg: '#f3f4f6', fg: '#4b5563', border: '#d1d5db' }
};
const STATUS_ORDER = ['submitted','quoted','accepted','rejected','printing','ready','completed','cancelled'];

// Writes to the materials/colors list are manager-only server-side
// (requireManager) — mirror that so other roles get a read-only view.
const canManageOptions = () => {
  try {
    return ['manager', 'admin'].includes(JSON.parse(localStorage.getItem('adminData') || '{}').role);
  } catch {
    return false;
  }
};

// The admin tab, and — with `staffView` — the same tab on the employee
// board for the 3D printing staff (apiClient = employeeApi, tokenKey =
// 'employeeToken'), who also open / close the service from here.
// `toolsOnly` (the employee board): just the service tools — open / close,
// materials & colors, discount codes. The requests themselves are worked
// from the assignment cards once the manager assigns them.
const Print3DTab = ({ apiClient = api, tokenKey = 'adminToken', staffView = false, toolsOnly = false }) => {
  const { i18n } = useTranslation();
  const isRTL = i18n.language === 'ar';
  const [showStaff, setShowStaff] = useState(false);
  const [showCoupons, setShowCoupons] = useState(false);
  // Discount code on the open request («أكواد الخصم»).
  const [couponInput, setCouponInput] = useState('');
  const [savingCoupon, setSavingCoupon] = useState(false);

  const [rows, setRows] = useState([]);
  const [rates, setRates] = useState(null);
  // Admin-managed materials + colors (disabled ones included) — drives
  // the header rate chips, the options editor, and the names shown in
  // the request detail.
  const [options, setOptions] = useState(null);
  const [showOptions, setShowOptions] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');

  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [weight, setWeight] = useState('');
  // Per-request pricing overrides — default to the global settings but
  // let the admin tune them for one specific job.
  const [rateOverride, setRateOverride] = useState('');
  const [setupOverride, setSetupOverride] = useState('');
  const [multiOverride, setMultiOverride] = useState('');
  const [sendEmail, setSendEmail] = useState(true);
  // The estimated print time and the expected ready date (in the quote e-mail
  // and in the manager's «سجل العملية»).
  const [printHours, setPrintHours] = useState('');
  const [readyBy, setReadyBy] = useState('');
  const [savingQuote, setSavingQuote] = useState(false);
  const [adminNote, setAdminNote] = useState('');
  const [statusEdit, setStatusEdit] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  // Status email to the customer; the note goes in only when ticked.
  const [notifyCustomer, setNotifyCustomer] = useState(false);
  const [includeNote, setIncludeNote] = useState(false);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [r, rt, op] = await Promise.all([
        toolsOnly ? Promise.resolve({ data: [] }) : apiClient.get('/print3d'),
        apiClient.get('/print3d/rates').catch(() => ({ data: null })),
        apiClient.get('/print3d/options').catch(() => ({ data: null }))
      ]);
      setRows(Array.isArray(r.data) ? r.data : []);
      setRates(rt.data);
      setOptions(op.data);
    } catch (err) {
      toast.error(isRTL ? 'تعذّر تحميل طلبات الطباعة' : 'Failed to load print requests');
    } finally {
      setLoading(false);
    }
  }, [isRTL, apiClient, toolsOnly]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // Totals, completed and revenue count the platform's active year (a new
  // year starts them from zero); the open requests always count.
  const ay = useActiveYear();
  const stats = useMemo(() => {
    const finished = ['completed', 'cancelled', 'rejected'];
    const cur = rows.filter(r => !finished.includes(r.status) || inYear([r.completedAt, r.updatedAt, r.createdAt], ay));
    return {
      total: cur.length,
      submitted: rows.filter(r => r.status === 'submitted').length,
      quoted: rows.filter(r => r.status === 'quoted').length,
      accepted: rows.filter(r => r.status === 'accepted').length,
      printing: rows.filter(r => r.status === 'printing').length,
      completed: cur.filter(r => r.status === 'completed').length,
      revenue: rows.filter(r => !!r.paidAt && inYear(r.paidAt, ay)).reduce((s, r) => s + Number(r.estimatedCost || 0), 0)
    };
  }, [rows, ay]);

  const filtered = useMemo(() => {
    let list = rows;
    if (statusFilter !== 'all') list = list.filter(r => r.status === statusFilter);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(r =>
        String(r.requestNumber || '').includes(q) ||
        (r.customerName || '').toLowerCase().includes(q) ||
        (r.customerPhone || '').toLowerCase().includes(q) ||
        (r.customerEmail || '').toLowerCase().includes(q) ||
        (r.fileName || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [rows, statusFilter, search]);

  const openDetail = async (r) => {
    setSelected(r);
    setDetail(null);
    setWeight(r.estimatedWeight || '');
    setPrintHours(r.printHours != null ? Number(r.printHours) : '');
    setReadyBy(r.readyBy ? String(r.readyBy).slice(0, 10) : '');
    setRateOverride(r.materialRate != null ? r.materialRate : (rates?.[String(r.material || '').toUpperCase()] ?? ''));
    setSetupOverride(r.setupFee != null ? r.setupFee : (rates?.setupFee ?? ''));
    setMultiOverride(r.multiColorFee != null ? r.multiColorFee : (rates?.multiColorFee ?? ''));
    setAdminNote(r.adminNotes || '');
    setStatusEdit(r.status);
    setNotifyCustomer(false);
    setIncludeNote(false);
    setCouponInput('');
    try {
      const { data } = await apiClient.get(`/print3d/${r.requestId}`);
      setDetail(data);
      if (data.materialRate != null) setRateOverride(data.materialRate);
      if (data.setupFee != null) setSetupOverride(data.setupFee);
      if (data.multiColorFee != null) setMultiOverride(data.multiColorFee);
    } catch (err) {
      toast.error(isRTL ? 'تعذّر تحميل الطلب' : 'Failed to load request');
    }
  };

  const closeDetail = () => {
    setSelected(null); setDetail(null); setWeight(''); setRateOverride(''); setSetupOverride(''); setMultiOverride(''); setPrintHours(''); setReadyBy(''); setAdminNote(''); setStatusEdit('');
  };

  const submitQuote = async () => {
    const w = Number(weight);
    if (!Number.isFinite(w) || w <= 0) {
      toast.error(isRTL ? 'أدخل وزناً صحيحاً بالغرام' : 'Enter a valid weight in grams');
      return;
    }
    setSavingQuote(true);
    try {
      const body = { estimatedWeight: w, sendEmail, printHours: printHours === '' ? null : Number(printHours), readyBy: readyBy || null };
      if (rateOverride !== '' && Number.isFinite(Number(rateOverride))) body.materialRate = Number(rateOverride);
      if (setupOverride !== '' && Number.isFinite(Number(setupOverride))) body.setupFee = Number(setupOverride);
      if (multiOverride !== '' && Number.isFinite(Number(multiOverride))) body.multiColorFee = Number(multiOverride);
      const { data } = await apiClient.post(`/print3d/${selected.requestId}/quote`, body);
      toast.success(isRTL ? 'تم إرسال عرض السعر' : 'Quote sent');
      setDetail(data);
      setRows(rs => rs.map(x => x.requestId === selected.requestId ? { ...x, ...data, fileData: undefined } : x));
    } catch (err) {
      toast.error((isRTL ? err?.response?.data?.messageAr : null) || err?.response?.data?.message || (isRTL ? 'تعذّر إرسال العرض' : 'Quote failed'));
    } finally {
      setSavingQuote(false);
    }
  };

  const saveStatus = async () => {
    if (!statusEdit) return;
    setSavingStatus(true);
    try {
      const { data } = await apiClient.patch(`/print3d/${selected.requestId}/status`, {
        status: statusEdit,
        adminNotes: adminNote,
        notifyCustomer,
        includeNote: notifyCustomer && includeNote && !!adminNote.trim()
      });
      setDetail(data);
      setRows(rs => rs.map(x => x.requestId === selected.requestId ? { ...x, status: data.status, adminNotes: data.adminNotes } : x));
      if (!notifyCustomer) {
        toast.success(isRTL ? 'تم تحديث الحالة' : 'Status updated');
      } else if (data.emailSent) {
        toast.success(isRTL ? 'تم تحديث الحالة وإرسال البريد للعميل' : 'Status updated and the customer was emailed');
        setNotifyCustomer(false);
        setIncludeNote(false);
      } else {
        toast.warn(isRTL
          ? `تم تحديث الحالة، لكن تعذّر إرسال البريد للعميل (${data.emailError || 'غير معروف'})`
          : `Status updated, but the email could not be sent (${data.emailError || 'unknown'})`);
      }
    } catch (err) {
      toast.error(isRTL ? 'تعذّر التحديث' : 'Update failed');
    } finally {
      setSavingStatus(false);
    }
  };

  // Apply a discount code to the request (empty = remove it). The server
  // checks the code and redoes the total when there is a quote.
  const applyCoupon = async (code) => {
    setSavingCoupon(true);
    try {
      const { data } = await apiClient.post(`/print3d/${selected.requestId}/coupon`, { code });
      setDetail(d => ({ ...d, ...data }));
      setRows(rs => rs.map(x => x.requestId === selected.requestId
        ? { ...x, couponCode: data.couponCode, discountPercent: data.discountPercent, discountAmount: data.discountAmount, estimatedCost: data.estimatedCost }
        : x));
      setCouponInput('');
      toast.success(code
        ? (isRTL ? `طُبّق الكود ${data.couponCode} — خصم ${data.discountPercent}%` : `Code ${data.couponCode} applied — ${data.discountPercent}% off`)
        : (isRTL ? 'أُزيل كود الخصم' : 'Discount code removed'));
    } catch (err) {
      const b = err?.response?.data;
      toast.error((isRTL ? b?.messageAr : b?.message) || b?.messageAr || (isRTL ? 'تعذّر تطبيق الكود' : 'Could not apply the code'));
    } finally {
      setSavingCoupon(false);
    }
  };

  const markPaid = async () => {
    try {
      const { data } = await apiClient.post(`/print3d/${selected.requestId}/mark-paid`);
      setDetail(data);
      setRows(rs => rs.map(x => x.requestId === selected.requestId ? { ...x, paidAt: data.paidAt } : x));
      toast.success(isRTL ? 'تم تسجيل الدفع' : 'Marked as paid');
    } catch {
      toast.error(isRTL ? 'تعذّر التحديث' : 'Update failed');
    }
  };

  const deleteRequest = async () => {
    if (!window.confirm(isRTL ? 'حذف طلب الطباعة نهائياً؟' : 'Delete this print request permanently?')) return;
    try {
      await apiClient.delete(`/print3d/${selected.requestId}`);
      setRows(rs => rs.filter(x => x.requestId !== selected.requestId));
      closeDetail();
      toast.success(isRTL ? 'تم الحذف' : 'Deleted');
    } catch {
      toast.error(isRTL ? 'تعذّر الحذف' : 'Delete failed');
    }
  };

  // Download the file at `index` in the request's files[] array.
  // Falls back to the legacy single-file endpoint when index === 0.
  const downloadFile = (index = 0, fileName) => {
    (async () => {
      try {
        const url = index > 0
          ? `${API_URL}/print3d/${selected.requestId}/download/${index}`
          : `${API_URL}/print3d/${selected.requestId}/download`;
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${localStorage.getItem(tokenKey) || ''}` }
        });
        if (!res.ok) throw new Error('download failed');
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = fileName || selected.fileName || 'print.stl';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(blobUrl);
      } catch (err) {
        toast.error(isRTL ? 'تعذّر تحميل الملف' : 'Download failed');
      }
    })();
  };

  const openInvoice = () => {
    window.open(`${API_URL}/public/print3d/${selected.requestId}/invoice`, '_blank');
  };

  const onOptionsSaved = (data) => {
    setOptions(data);
    // Rates may have changed with the save — refresh the header chips
    // and quote placeholders.
    apiClient.get('/print3d/rates').then(res => setRates(res.data)).catch(() => {});
  };

  // Lookups over the full list (disabled entries included) so older
  // requests still show friendly names; `offered: false` flags options
  // customers can no longer pick.
  const materialInfo = (code) => {
    const m = options?.materials?.find(x => x.code === String(code || '').toUpperCase());
    return { name: m ? (isRTL ? m.nameAr : m.nameEn) : '', offered: !options || !!m?.enabled };
  };
  const colorInfo = (hex) => {
    const c = options?.colors?.find(x => x.hex === String(hex || '').toLowerCase());
    return { name: c ? (isRTL ? c.nameAr : c.nameEn) : '', offered: !options || !!c?.enabled };
  };
  const notOfferedTag = (
    <span className="p3t-off-tag">{isRTL ? 'لم يعد متاحاً' : 'No longer offered'}</span>
  );

  return (
    <div className={`p3t${toolsOnly ? ' p3t--tools' : ''}`} dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="p3t-head">
        <div>
          <h2>{isRTL ? '🖨️ خدمة الطباعة ثلاثية الأبعاد' : '🖨️ 3D Printing Service'}</h2>
          <p>{toolsOnly
            ? (isRTL ? 'تصل الطلبات بعد أن يسندها المدير إليك — تجدها في البطاقات أدناه: اقبلها، سعّرها، ثم تابعها حتى التسليم.' : 'Requests reach you once the manager assigns them — work them from the cards below.')
            : (isRTL ? 'مراجعة الطلبات، إصدار عروض الأسعار، ومتابعة الإنتاج' : 'Review requests, issue quotes, and track production')}</p>
        </div>
        <div className="p3t-head-side">
          {rates && (
            <div className="p3t-rates">
              {(options?.materials
                ? options.materials.filter(m => m.enabled).map(m => m.code)
                : ['PLA', 'PETG', 'TPU']
              ).map(code => (
                <span key={code}>{code}: <b>{SAR(rates[code])}/g</b></span>
              ))}
              <span>{isRTL ? 'رسوم الإعداد:' : 'Setup:'} <b>{SAR(rates.setupFee)}</b></span>
            </div>
          )}
          <button
            type="button"
            className="p3t-btn p3t-btn--primary p3t-btn--sm"
            onClick={() => setShowOptions(true)}
            disabled={!options}
          >
            ⚙️ {isRTL ? 'الخامات والألوان' : 'Materials & colors'}
          </button>
          <button type="button" className="p3t-btn p3t-btn--ghost p3t-btn--sm" onClick={() => setShowCoupons(true)}>
            🏷️ {isRTL ? 'أكواد الخصم' : 'Discount codes'}
          </button>
          {!staffView && canManageOptions() && (
            <button type="button" className="p3t-btn p3t-btn--ghost p3t-btn--sm" onClick={() => setShowStaff(true)}>
              👤 {isRTL ? 'موظفو الخدمة' : 'Service staff'}
            </button>
          )}
        </div>
      </div>

      {/* Open / close the service (the admins do this from Settings) */}
      {staffView && <Print3DServiceStatus apiClient={apiClient} isRTL={isRTL} />}

      {!toolsOnly && (<>
      {/* Stats */}
      <div className="p3t-stats">
        {[
          { label: isRTL ? `طلبات ${ay?.year || ''}`.trim() : 'Total',  val: stats.total,     tint: '#6366f1' },
          { label: isRTL ? 'جديد' : 'New',                val: stats.submitted, tint: '#8b5cf6' },
          { label: isRTL ? 'بانتظار القرار' : 'Awaiting', val: stats.quoted,    tint: '#d97706' },
          { label: isRTL ? 'موافق عليه' : 'Accepted',     val: stats.accepted,  tint: '#16a34a' },
          { label: isRTL ? 'قيد الطباعة' : 'Printing',    val: stats.printing,  tint: '#0284c7' },
          { label: isRTL ? 'مكتمل' : 'Completed',         val: stats.completed, tint: '#15803d' },
          { label: isRTL ? `إيراد ${ay?.year || ''}`.trim() : 'Revenue', val: SAR(stats.revenue), tint: '#EE2329', ink: 'var(--fx-red-ink, #c8161d)', wide: true }
        ].map((s, i) => (
          <div key={i} className="p3t-stat" style={{ borderColor: `${s.tint}55` }}>
            <div className="p3t-stat-val" style={{ color: s.ink || s.tint, fontSize: s.wide ? 18 : 24 }}>{s.val}</div>
            <div className="p3t-stat-label">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Filter bar */}
      <div className="p3t-toolbar">
        <div className="p3t-filters">
          <button className={`p3t-chip ${statusFilter === 'all' ? 'is-active' : ''}`} onClick={() => setStatusFilter('all')}>
            {isRTL ? 'الكل' : 'All'}
          </button>
          {STATUS_ORDER.map(s => (
            <button
              key={s}
              className={`p3t-chip ${statusFilter === s ? 'is-active' : ''}`}
              onClick={() => setStatusFilter(s)}
              style={statusFilter === s ? { background: STATUS_BADGES[s].bg, color: STATUS_BADGES[s].fg, borderColor: STATUS_BADGES[s].border } : {}}
            >
              {isRTL ? STATUS_BADGES[s].text : s}
              <span className="p3t-chip-count">{rows.filter(r => r.status === s).length}</span>
            </button>
          ))}
        </div>
        <div className="p3t-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
          </svg>
          <input
            type="search"
            placeholder={isRTL ? 'بحث بالرقم أو الاسم أو الملف...' : 'Search number, name, file...'}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Rows */}
      {loading ? (
        <div className="p3t-loading">
          <div className="p3t-spinner" />
          <span>{isRTL ? 'جارٍ التحميل...' : 'Loading...'}</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="p3t-empty">
          <div style={{ fontSize: 44, opacity: 0.4 }}>🖨️</div>
          <p>{isRTL ? 'لا توجد طلبات طباعة حالياً' : 'No print requests yet'}</p>
        </div>
      ) : (
        <div className="p3t-list">
          {filtered.map(r => {
            const badge = STATUS_BADGES[r.status] || { text: r.status, bg: '#f3f4f6', fg: '#374151', border: '#d1d5db' };
            return (
              <motion.button
                type="button"
                key={r.requestId}
                className="p3t-row"
                onClick={() => openDetail(r)}
                initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                whileHover={{ y: -2 }}
              >
                <div className="p3t-row-no">
                  <span className="p3t-row-hash">{fmtNo(r.requestNumber)}</span>
                  <span className="p3t-row-when">{fmtWhen(r.createdAt)}</span>
                </div>
                <div className="p3t-row-cust">
                  <b>{r.customerName}</b>
                  <span dir="ltr">{r.customerPhone}</span>
                </div>
                <div className="p3t-row-file">
                  <span className="p3t-row-file-ext">.{r.fileType}</span>
                  <span className="p3t-row-file-name" title={r.fileName}>
                    {r.fileName}
                    {Array.isArray(r.files) && r.files.length > 1 && (
                      <span style={{
                        marginInlineStart: 6,
                        padding: '1px 8px',
                        background: '#e0f2fe',
                        color: '#0369a1',
                        borderRadius: 999,
                        fontSize: 10.5,
                        fontWeight: 800
                      }}>
                        +{r.files.length - 1}
                      </span>
                    )}
                  </span>
                </div>
                <div className="p3t-row-material">
                  <span className="p3t-row-mat-badge">{r.material}</span>
                  <span className="p3t-row-color-mode">
                    {r.colorMode === 'multi' ? (isRTL ? '🎨 متعدد' : '🎨 Multi') : (isRTL ? '● لون واحد' : '● Single')}
                  </span>
                </div>
                <div className="p3t-row-cost">
                  {r.estimatedCost != null && r.subtotal != null
                    ? <b>{Number(r.estimatedCost) === 0 && r.couponCode ? (isRTL ? 'مجاني' : 'Free') : SAR(r.estimatedCost)}</b>
                    : <span className="p3t-row-noquote">{isRTL ? 'بدون عرض' : 'No quote'}</span>}
                  {r.couponCode && <span className="p3t-row-coupon" title={r.couponCode}>🏷️ {r.discountPercent}%</span>}
                  {r.paidAt && <span className="p3t-row-paid">✓ {isRTL ? 'مدفوع' : 'Paid'}</span>}
                </div>
                <div className="p3t-row-status">
                  <span className="p3t-badge" style={{ background: badge.bg, color: badge.fg, border: `1px solid ${badge.border}` }}>
                    {isRTL ? badge.text : r.status}
                  </span>
                </div>
              </motion.button>
            );
          })}
        </div>
      )}

      {/* Detail modal */}
      <AnimatePresence>
        {selected && (
          <motion.div
            className="p3t-modal-overlay"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={closeDetail}
          >
            <motion.div
              className="p3t-modal"
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.96 }}
              onClick={e => e.stopPropagation()}
            >
              <div className="p3t-modal-head">
                <div>
                  <div className="p3t-modal-kicker">{isRTL ? 'طلب طباعة ثلاثية الأبعاد' : '3D Print Request'}</div>
                  <h3>{fmtNo(selected.requestNumber)}</h3>
                </div>
                <button type="button" className="p3t-modal-close" onClick={closeDetail}>✕</button>
              </div>

              {!detail ? (
                <div className="p3t-modal-body">
                  <div className="p3t-loading">
                    <div className="p3t-spinner" />
                    <span>{isRTL ? 'جارٍ التحميل...' : 'Loading...'}</span>
                  </div>
                </div>
              ) : (
                <div className="p3t-modal-body">
                  {/* Customer */}
                  <section className="p3t-section">
                    <h4>{isRTL ? '👤 بيانات العميل' : '👤 Customer'}</h4>
                    <div className="p3t-kv">
                      <div><span>{isRTL ? 'الاسم:' : 'Name:'}</span><b>{detail.customerName}</b></div>
                      <div><span>{isRTL ? 'الجوال:' : 'Phone:'}</span><b dir="ltr">{detail.customerPhone}</b></div>
                      <div><span>{isRTL ? 'البريد:' : 'Email:'}</span><b dir="ltr">{detail.customerEmail}</b></div>
                      {detail.customerNationalId && <div><span>{isRTL ? 'الهوية:' : 'ID:'}</span><b dir="ltr">{detail.customerNationalId}</b></div>}
                      {detail.deliveryAddress && <div><span>{isRTL ? 'العنوان:' : 'Address:'}</span><b>{detail.deliveryAddress}</b></div>}
                    </div>
                  </section>

                  {/* Files — supports up to 5 uploads or a single .zip */}
                  <section className="p3t-section">
                    {(() => {
                      // Prefer the new files[] array; fall back to the
                      // legacy single-file columns for older records.
                      const fileList = Array.isArray(detail.files) && detail.files.length
                        ? detail.files
                        : (detail.fileName
                            ? [{ fileName: detail.fileName, fileType: detail.fileType, fileSize: detail.fileSize }]
                            : []);
                      return (
                        <>
                          <h4>
                            {isRTL
                              ? (fileList.length > 1 ? `📄 الملفات (${fileList.length})` : '📄 الملف')
                              : (fileList.length > 1 ? `📄 Files (${fileList.length})` : '📄 File')}
                          </h4>
                          {fileList.length === 0 ? (
                            <div style={{ padding: 12, color: 'var(--p3t-muted)', fontStyle: 'italic', fontSize: 13 }}>
                              {isRTL ? 'لا توجد ملفات مرفقة' : 'No files attached'}
                            </div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                              {fileList.map((f, i) => (
                                <div key={i} className="p3t-file-row">
                                  <span className="p3t-file-ext">.{f.fileType}</span>
                                  <div className="p3t-file-info">
                                    <b>{f.fileName}</b>
                                    <span>{((f.fileSize || 0) / 1024).toFixed(1)} KB</span>
                                  </div>
                                  <button
                                    type="button"
                                    className="p3t-btn p3t-btn--primary"
                                    onClick={() => downloadFile(i, f.fileName)}
                                  >
                                    ⬇ {isRTL ? 'تحميل' : 'Download'}
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </section>

                  {/* Print options */}
                  <section className="p3t-section">
                    <h4>{isRTL ? '⚙️ خيارات الطباعة' : '⚙️ Print options'}</h4>
                    <div className="p3t-kv">
                      <div>
                        <span>{isRTL ? 'الخامة:' : 'Material:'}</span>
                        <b>{detail.material}{materialInfo(detail.material).name ? ` — ${materialInfo(detail.material).name}` : ''}</b>
                        {!materialInfo(detail.material).offered && notOfferedTag}
                      </div>
                      <div><span>{isRTL ? 'نمط اللون:' : 'Color mode:'}</span><b>{detail.colorMode === 'multi' ? (isRTL ? 'متعدد الألوان' : 'Multi-color') : (isRTL ? 'لون واحد' : 'Single')}</b></div>
                    </div>

                    {detail.colorMode === 'multi' && Array.isArray(detail.multiColorParts) && detail.multiColorParts.length > 0 ? (
                      <div className="p3t-parts">
                        {detail.multiColorParts.map((p, i) => {
                          const info = colorInfo(p.color);
                          return (
                            <div key={i} className="p3t-part">
                              <span className="p3t-part-chip" style={{ background: p.color }} />
                              <b>{p.part}</b>
                              {!info.offered && notOfferedTag}
                              <span className="p3t-part-hex">{info.name ? `${info.name} · ` : ''}{p.color}</span>
                            </div>
                          );
                        })}
                      </div>
                    ) : detail.singleColor && (
                      <div className="p3t-parts">
                        <div className="p3t-part">
                          <span className="p3t-part-chip" style={{ background: detail.singleColor }} />
                          <b>{isRTL ? 'اللون الكامل' : 'Full print color'}</b>
                          {!colorInfo(detail.singleColor).offered && notOfferedTag}
                          <span className="p3t-part-hex">
                            {colorInfo(detail.singleColor).name ? `${colorInfo(detail.singleColor).name} · ` : ''}{detail.singleColor}
                          </span>
                        </div>
                      </div>
                    )}
                    {detail.notes && (
                      <div className="p3t-notes">
                        <div className="p3t-notes-title">{isRTL ? 'ملاحظات العميل' : 'Customer notes'}</div>
                        <p>{detail.notes}</p>
                      </div>
                    )}
                  </section>

                  {/* Quote */}
                  <section className="p3t-section">
                    <h4>{isRTL ? '💵 عرض السعر' : '💵 Quote'}</h4>
                    <div className="p3t-quote-grid">
                      <label>
                        <span>{isRTL ? 'الوزن (غرام)' : 'Weight (g)'}</span>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          value={weight}
                          onChange={e => setWeight(e.target.value)}
                          placeholder={isRTL ? 'مثال: 45.5' : 'e.g., 45.5'}
                        />
                      </label>
                      <label>
                        <span>{isRTL ? `سعر الغرام (${detail.material})` : `Rate / g (${detail.material})`}</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={rateOverride}
                          onChange={e => setRateOverride(e.target.value)}
                          placeholder={rates ? String(rates[detail.material] || '') : '0.00'}
                        />
                      </label>
                      <label>
                        <span>{isRTL ? 'رسوم الإعداد' : 'Setup fee'}</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={setupOverride}
                          onChange={e => setSetupOverride(e.target.value)}
                          placeholder={rates ? String(rates.setupFee || '') : '0'}
                        />
                      </label>
                      {detail.colorMode === 'multi' && (
                        <label>
                          <span>{isRTL ? 'رسوم الألوان' : 'Multi-color fee'}</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={multiOverride}
                            onChange={e => setMultiOverride(e.target.value)}
                            placeholder={rates ? String(rates.multiColorFee || '') : '0'}
                          />
                        </label>
                      )}
                      <label>
                        <span>{isRTL ? 'مدة الطباعة (ساعات)' : 'Print time (hours)'}</span>
                        <input type="number" step="0.25" min="0" value={printHours} onChange={e => setPrintHours(e.target.value)} placeholder={isRTL ? 'مثال: 3.5' : 'e.g., 3.5'} />
                      </label>
                      <label>
                        <span>{isRTL ? 'موعد الجاهزية المتوقع' : 'Ready by'}</span>
                        <input type="date" value={readyBy} onChange={e => setReadyBy(e.target.value)} />
                      </label>
                    </div>
                    <div className="p3t-quote-preview">
                      {(() => {
                        const w = Number(weight) || 0;
                        const rate = Number(rateOverride) || (rates?.[detail.material] || 0);
                        const setup = Number(setupOverride) || (rates?.setupFee || 0);
                        const multi = detail.colorMode === 'multi' ? (Number(multiOverride) || (rates?.multiColorFee || 0)) : 0;
                        const preSub = w * rate + setup + multi;
                        const sub = Math.max(preSub, rates?.minCharge || 0);
                        // VAT retired — total equals subtotal, less any discount code.
                        const pct = detail.couponCode ? Number(detail.discountPercent) || 0 : 0;
                        const off = Math.round(sub * pct) / 100;
                        return (
                          <>
                            <span>{isRTL ? 'المعاينة:' : 'Preview:'}</span>
                            <b>{w} × {SAR(rate)} + {SAR(setup)}{multi > 0 ? ` + ${SAR(multi)}` : ''} → </b>
                            {pct > 0 ? (
                              <>
                                <b>{SAR(sub)}</b>
                                <b className="p3t-off">− {pct}% ({SAR(off)}) →</b>
                                <b style={{ fontSize: 15 }}>{sub - off === 0 ? (isRTL ? 'مجاني' : 'Free') : SAR(sub - off)}</b>
                              </>
                            ) : <b style={{ fontSize: 15 }}>{SAR(sub)}</b>}
                          </>
                        );
                      })()}
                    </div>
                    {(() => {
                      // Discount code: the customer's (from the form / quote
                      // page), or one the staff add here.
                      const frozen = !!detail.paidAt || ['completed', 'cancelled', 'rejected'].includes(detail.status);
                      return (
                        <div className={`p3t-coupon ${detail.couponCode ? 'has-code' : ''}`}>
                          <span className="p3t-coupon-label">🏷️ {isRTL ? 'كود الخصم' : 'Discount code'}</span>
                          {detail.couponCode ? (
                            <>
                              <b dir="ltr" className="p3t-coupon-code">{detail.couponCode}</b>
                              <span className={`p3t-coupon-pct ${Number(detail.discountPercent) === 100 ? 'is-free' : ''}`}>
                                {isRTL ? `خصم ${detail.discountPercent}%` : `${detail.discountPercent}% off`}
                                {Number(detail.discountPercent) === 100 ? (isRTL ? ' · مجاني' : ' · free') : ''}
                              </span>
                              {!frozen && (
                                <button type="button" className="p3t-btn p3t-btn--ghost p3t-btn--sm" disabled={savingCoupon} onClick={() => applyCoupon(null)}>
                                  {isRTL ? 'إزالة' : 'Remove'}
                                </button>
                              )}
                            </>
                          ) : frozen ? (
                            <span className="p3t-coupon-none">{isRTL ? 'بدون خصم' : 'No discount'}</span>
                          ) : (
                            <form className="p3t-coupon-form" onSubmit={e => { e.preventDefault(); if (couponInput.trim()) applyCoupon(couponInput.trim()); }}>
                              <input type="text" dir="ltr" value={couponInput} onChange={e => setCouponInput(e.target.value.toUpperCase())}
                                placeholder={isRTL ? 'أدخل الكود' : 'Enter a code'} maxLength={32} />
                              <button type="submit" className="p3t-btn p3t-btn--secondary p3t-btn--sm" disabled={savingCoupon || !couponInput.trim()}>
                                {savingCoupon ? '…' : (isRTL ? 'تطبيق' : 'Apply')}
                              </button>
                            </form>
                          )}
                        </div>
                      );
                    })()}
                    <div className="p3t-quote-actions">
                      <label className="p3t-quote-check">
                        <input type="checkbox" checked={sendEmail} onChange={e => setSendEmail(e.target.checked)} />
                        <span>{isRTL ? 'إرسال العرض بالبريد للعميل' : 'Email quote to customer'}</span>
                      </label>
                      <button type="button" className="p3t-btn p3t-btn--primary" onClick={submitQuote} disabled={savingQuote}>
                        {savingQuote
                          ? (isRTL ? 'جاري الحفظ...' : 'Saving...')
                          : detail.subtotal != null
                            ? (isRTL ? '🔄 إعادة حساب وإرسال' : '🔄 Recompute & send')
                            : (isRTL ? '💵 إرسال عرض السعر' : '💵 Send quote')}
                      </button>
                    </div>

                    {detail.estimatedCost != null && detail.subtotal != null && (
                      <div className="p3t-quote-breakdown">
                        <div><span>{isRTL ? 'المجموع الفرعي' : 'Subtotal'}</span><b>{SAR(detail.subtotal)}</b></div>
                        {Number(detail.taxAmount) > 0 && (
                          <div><span>{isRTL ? `ضريبة (${Math.round((detail.taxRate || 0) * 100)}%)` : `VAT (${Math.round((detail.taxRate || 0) * 100)}%)`}</span><b>{SAR(detail.taxAmount)}</b></div>
                        )}
                        {detail.couponCode && detail.discountAmount != null && (
                          <div className="p3t-off-row"><span>{isRTL ? `خصم ${detail.discountPercent}% (${detail.couponCode})` : `${detail.discountPercent}% off (${detail.couponCode})`}</span><b>− {SAR(detail.discountAmount)}</b></div>
                        )}
                        <div className="p3t-quote-total"><span>{isRTL ? 'الإجمالي' : 'Total'}</span><b>{Number(detail.estimatedCost) === 0 && detail.couponCode ? (isRTL ? 'مجاني' : 'Free') : SAR(detail.estimatedCost)}</b></div>
                        {detail.quotedAt && <div className="p3t-quote-when">{isRTL ? 'أُرسل في:' : 'Sent:'} {fmtWhen(detail.quotedAt)}</div>}
                      </div>
                    )}

                    {(detail.acceptedAt || detail.rejectedAt) && (
                      <div className={`p3t-decision ${detail.rejectedAt ? 'is-reject' : 'is-accept'}`}>
                        <b>
                          {detail.acceptedAt
                            ? (isRTL ? '✓ العميل وافق' : '✓ Customer accepted')
                            : (isRTL ? '✕ العميل رفض' : '✕ Customer rejected')}
                        </b>
                        <span>{fmtWhen(detail.acceptedAt || detail.rejectedAt)}</span>
                        {detail.customerDecisionMessage && <p>"{detail.customerDecisionMessage}"</p>}
                      </div>
                    )}
                  </section>

                  {/* Status */}
                  <section className="p3t-section">
                    <h4>{isRTL ? '📊 الحالة والملاحظات' : '📊 Status & admin notes'}</h4>
                    <div className="p3t-status-edit">
                      <label>
                        <span>{isRTL ? 'الحالة' : 'Status'}</span>
                        <select value={statusEdit} onChange={e => { setStatusEdit(e.target.value); setNotifyCustomer(e.target.value !== detail.status); }}>
                          {STATUS_ORDER.map(s => (
                            <option key={s} value={s}>{isRTL ? STATUS_BADGES[s].text : s}</option>
                          ))}
                        </select>
                      </label>
                      <label className="p3t-status-note">
                        <span>{isRTL ? 'ملاحظة / رسالة' : 'Note / message'}</span>
                        <textarea
                          rows={2}
                          value={adminNote}
                          onChange={e => setAdminNote(e.target.value)}
                          placeholder={isRTL ? 'لا تظهر للعميل إلا إذا اخترت إرفاقها بالبريد...' : 'Stays private unless you include it in the email...'}
                        />
                      </label>
                      <button type="button" className="p3t-btn p3t-btn--secondary" onClick={saveStatus} disabled={savingStatus}>
                        {savingStatus
                          ? (isRTL ? 'جاري الحفظ...' : 'Saving...')
                          : notifyCustomer
                            ? (isRTL ? 'حفظ وإرسال' : 'Save & email')
                            : (isRTL ? 'حفظ التحديث' : 'Save update')}
                      </button>
                      <div className="p3t-status-email">
                        <label className="p3t-quote-check">
                          <input type="checkbox" checked={notifyCustomer} onChange={e => setNotifyCustomer(e.target.checked)} />
                          <span>
                            📧 {isRTL ? 'إرسال تحديث الحالة للعميل بالبريد' : 'Email the status update to the customer'}
                            {detail.customerEmail && <> <span dir="ltr" className="p3t-status-email-to">({detail.customerEmail})</span></>}
                          </span>
                        </label>
                        <label className={`p3t-quote-check ${!notifyCustomer || !adminNote.trim() ? 'is-off' : ''}`}>
                          <input
                            type="checkbox"
                            checked={notifyCustomer && includeNote && !!adminNote.trim()}
                            disabled={!notifyCustomer || !adminNote.trim()}
                            onChange={e => setIncludeNote(e.target.checked)}
                          />
                          <span>💬 {isRTL ? 'إرفاق الملاحظة / الرسالة في البريد' : 'Include the note / message in the email'}</span>
                        </label>
                      </div>
                    </div>
                  </section>
                </div>
              )}

              {/* Actions footer */}
              <div className="p3t-modal-foot">
                <div className="p3t-foot-left">
                  {detail?.subtotal != null && Number(detail?.estimatedCost) > 0 && !detail?.paidAt && (
                    <button type="button" className="p3t-btn p3t-btn--success" onClick={markPaid}>
                      ✓ {isRTL ? 'تسجيل الدفع' : 'Mark paid'}
                    </button>
                  )}
                  {detail?.subtotal != null && (
                    <button type="button" className="p3t-btn p3t-btn--primary" onClick={openInvoice}>
                      🖨️ {isRTL ? 'طباعة الفاتورة' : 'Print invoice'}
                    </button>
                  )}
                </div>
                <div className="p3t-foot-right">
                  <button type="button" className="p3t-btn p3t-btn--danger" onClick={deleteRequest}>
                    🗑️ {isRTL ? 'حذف' : 'Delete'}
                  </button>
                  <button type="button" className="p3t-btn p3t-btn--ghost" onClick={closeDetail}>
                    {isRTL ? 'إغلاق' : 'Close'}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      </>)}

      {/* Materials + colors editor */}
      <AnimatePresence>
        {showOptions && options && (
          <Print3DOptionsEditor
            initial={options}
            canEdit={staffView || canManageOptions()}
            isRTL={isRTL}
            apiClient={apiClient}
            onClose={() => setShowOptions(false)}
            onSaved={onOptionsSaved}
          />
        )}
      </AnimatePresence>

      {/* Discount codes (admins + the 3D printing staff) */}
      <AnimatePresence>
        {showCoupons && (
          <Print3DCoupons apiClient={apiClient} isRTL={isRTL} canEdit={staffView || canManageOptions()} onClose={() => setShowCoupons(false)} />
        )}
      </AnimatePresence>

      {/* Which employees run the service from their own board */}
      <AnimatePresence>
        {showStaff && <Print3DStaffAccess isRTL={isRTL} onClose={() => setShowStaff(false)} />}
      </AnimatePresence>
    </div>
  );
};

export default Print3DTab;
