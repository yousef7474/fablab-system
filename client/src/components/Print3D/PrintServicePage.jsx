import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-toastify';
import axios from 'axios';
import StudioShell, { useStudioTheme } from '../RegistrationForm/StudioShell';
import './PrintService.css';

const API_URL = process.env.NODE_ENV === 'production'
  ? '/api'
  : (process.env.REACT_APP_API_URL || 'http://localhost:5000/api');

// Materials + colors come from the admin-managed list served by
// /public/print3d/options (enabled entries only). A color with a
// non-empty `materials` list is only offered for those material codes.
const colorsFor = (options, code) => (options?.colors || []).filter(c =>
  !c.materials?.length || c.materials.includes(code)
);

// Light swatches get an outline and a dark checkmark.
const isLightHex = (hex) => {
  const n = parseInt(String(hex || '').slice(1), 16);
  if (!Number.isFinite(n)) return false;
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) > 160;
};

const MAX_FILE_MB = 40;
const MAX_FILES = 5;

// The studio rail's intro for this service.
const RAIL_INTRO = (isRTL) => ({
  portal: isRTL ? 'خدمة الطباعة ثلاثية الأبعاد' : '3D printing service',
  title: isRTL ? <>ارفع تصميمك<br /><em>ونطبعه لك بدقة</em></> : <>Upload your design<br /><em>we print it precisely</em></>,
  features: [
    { ar: 'حتى 5 ملفات STL · OBJ · 3MF · STEP · ZIP', en: 'Up to 5 files — STL · OBJ · 3MF · STEP · ZIP', d: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M17 8l-5-5-5 5', 'M12 3v12'] },
    { ar: 'اختر الخامة واللون أو لونًا لكل جزء', en: 'Pick the material and colour — or one per part', d: ['M12 22a10 10 0 1 1 0-20c5.5 0 10 4 10 9 0 3-2.5 5-5 5h-2a2 2 0 0 0-1 3.7A1.5 1.5 0 0 1 12 22z', 'M7.5 10.5h.01', 'M12 7.5h.01', 'M16.5 10.5h.01'] },
    { ar: 'يصلك عرض السعر بالبريد قبل البدء', en: 'The quote reaches your email before we start', d: ['M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M22 6l-10 7L2 6'] }
  ]
});

const PrintServicePage = () => {
  const { i18n } = useTranslation();
  const isRTL = i18n.language === 'ar';
  const navigate = useNavigate();
  const [theme, toggleTheme] = useStudioTheme();
  const shell = {
    isRTL, theme, onToggleTheme: toggleTheme, servicesHref: '/register',
    subtitle: isRTL ? 'خدمة الطباعة ثلاثية الأبعاد' : '3D printing service',
    intro: RAIL_INTRO(isRTL)
  };

  const [supported, setSupported] = useState(['stl','obj','3mf','step','stp','ply','gcode','zip']);

  // Public service-closure status — polled once on mount so we can
  // hide the form and show a friendly notice instead of letting the
  // user fill everything out before being rejected server-side.
  const [closureStatus, setClosureStatus] = useState({
    effectiveClosed: false, from: '', to: '', reason: ''
  });

  // Materials + colors the lab currently offers. null = still loading.
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState(false);

  // material / colors are filled in from `options` once it loads.
  const [form, setForm] = useState({
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    customerNationalId: '',
    deliveryAddress: '',
    notes: '',
    material: '',
    colorMode: 'single',
    singleColor: '',
    multiColorParts: [{ part: '', color: '' }]
  });

  // Array of up to MAX_FILES uploaded files. Each entry:
  //   { name, size, type, dataUrl }
  const [files, setFiles] = useState([]);
  const [terms, setTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null); // { requestNumber }
  const [showTerms, setShowTerms] = useState(false);
  // Optional discount code: typed, then checked with the server.
  const [coupon, setCoupon] = useState({ input: '', applied: null, checking: false, error: '' });

  // Fetch supported file extensions from public settings? The
  // supported list is on print3d settings, but there's no public
  // rates endpoint (admin-only). Fall back to the safe default above.
  useEffect(() => { /* no-op for now */ }, []);

  // Check whether admin has closed the service — done once on mount.
  // Failure = default to open, so a settings-endpoint issue never
  // blocks legitimate submissions.
  useEffect(() => {
    let alive = true;
    axios.get(`${API_URL}/settings/print3d-status`)
      .then(res => { if (alive) setClosureStatus(res.data || { effectiveClosed: false }); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const loadOptions = useCallback(() => {
    setOptionsError(false);
    axios.get(`${API_URL}/public/print3d/options`)
      .then(res => setOptions({
        materials: Array.isArray(res.data?.materials) ? res.data.materials : [],
        colors: Array.isArray(res.data?.colors) ? res.data.colors : []
      }))
      .catch(() => setOptionsError(true));
  }, []);
  useEffect(() => { loadOptions(); }, [loadOptions]);

  // Keep the selection inside what's on offer — runs when the list
  // arrives and whenever the material changes (a color can be limited
  // to specific materials).
  useEffect(() => {
    if (!options) return;
    setForm(f => {
      const material = options.materials.some(m => m.code === f.material)
        ? f.material
        : (options.materials[0]?.code || '');
      const offered = colorsFor(options, material);
      const isOffered = (hex) => offered.some(c => c.hex === hex);
      const fallback = offered[0]?.hex || '';
      const singleColor = isOffered(f.singleColor) ? f.singleColor : fallback;
      const multiColorParts = f.multiColorParts.map(p => isOffered(p.color) ? p : { ...p, color: fallback });
      const changed = material !== f.material
        || singleColor !== f.singleColor
        || multiColorParts.some((p, i) => p !== f.multiColorParts[i]);
      return changed ? { ...f, material, singleColor, multiColorParts } : f;
    });
  }, [options, form.material]);

  const offeredColors = useMemo(() => colorsFor(options, form.material), [options, form.material]);
  const colorName = (hex) => {
    const c = offeredColors.find(x => x.hex === hex);
    return c ? (isRTL ? c.nameAr : c.nameEn) : hex;
  };

  const patch = (k, v) => setForm(f => ({ ...f, [k]: v }));

  // Accept a FileList (or array) and add every valid file up to the
  // MAX_FILES ceiling. Rejects silently on empty input, toasts on
  // unsupported extension / oversize / limit-exceeded.
  const handleFiles = (list) => {
    const incoming = Array.from(list || []);
    if (incoming.length === 0) return;

    setFiles(prev => {
      const remainingSlots = MAX_FILES - prev.length;
      if (remainingSlots <= 0) {
        toast.warning(isRTL
          ? `الحد الأقصى ${MAX_FILES} ملفات — ضع الملفات الزائدة داخل مجلد وارفعها كملف مضغوط (.zip)`
          : `Max ${MAX_FILES} files — for more, please zip them together (.zip)`);
        return prev;
      }
      if (incoming.length > remainingSlots) {
        toast.warning(isRTL
          ? `تجاوزت الحد الأقصى (${MAX_FILES}) — سيتم رفع أول ${remainingSlots} ملفات فقط. للمزيد، اضغطها في ملف .zip`
          : `Over the ${MAX_FILES} limit — only the first ${remainingSlots} will be added. Zip the rest.`);
      }
      return prev;
    });

    // Filter + read outside the setState so async doesn't race.
    const remaining = MAX_FILES - files.length;
    const toAdd = incoming.slice(0, Math.max(0, remaining));
    for (const f of toAdd) {
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      if (!supported.includes(ext)) {
        toast.error(isRTL
          ? `صيغة الملف .${ext} غير مدعومة — المدعوم: ${supported.join(', ').toUpperCase()}`
          : `.${ext} not supported. Supported: ${supported.join(', ').toUpperCase()}`);
        continue;
      }
      if (f.size > MAX_FILE_MB * 1024 * 1024) {
        toast.error(isRTL
          ? `حجم "${f.name}" يجب أن يكون أقل من ${MAX_FILE_MB} ميجابايت`
          : `"${f.name}" must be under ${MAX_FILE_MB} MB`);
        continue;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        setFiles(prev => {
          if (prev.length >= MAX_FILES) return prev;
          return [...prev, {
            name: f.name,
            size: f.size,
            type: ext,
            dataUrl: e.target.result
          }];
        });
      };
      reader.onerror = () => toast.error(isRTL ? `تعذّر قراءة "${f.name}"` : `Failed to read "${f.name}"`);
      reader.readAsDataURL(f);
    }
  };

  const removeFile = (idx) => setFiles(prev => prev.filter((_, i) => i !== idx));

  const addPart = () => setForm(f => ({
    ...f,
    multiColorParts: [...f.multiColorParts, { part: '', color: offeredColors[0]?.hex || '' }]
  }));
  const removePart = (idx) => setForm(f => ({
    ...f,
    multiColorParts: f.multiColorParts.filter((_, i) => i !== idx)
  }));
  const setPart = (idx, key, value) => setForm(f => ({
    ...f,
    multiColorParts: f.multiColorParts.map((p, i) => i === idx ? { ...p, [key]: value } : p)
  }));

  const canSubmit = useMemo(() => {
    if (!form.customerName.trim() || !form.customerPhone.trim() || !form.customerEmail.trim()) return false;
    if (files.length === 0) return false;
    if (!terms) return false;
    if (!options || !options.materials.some(m => m.code === form.material)) return false;
    const isOffered = (hex) => offeredColors.some(c => c.hex === hex);
    if (form.colorMode === 'multi') {
      const namedParts = form.multiColorParts.filter(p => p.part.trim());
      if (namedParts.length === 0 || !namedParts.every(p => isOffered(p.color))) return false;
    } else if (!isOffered(form.singleColor)) {
      return false;
    }
    return true;
  }, [form, files, terms, options, offeredColors]);

  const submit = async (e) => {
    e.preventDefault();
    if (!canSubmit) {
      toast.error(isRTL ? 'يرجى تعبئة جميع الحقول المطلوبة' : 'Fill all required fields');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.customerEmail.trim())) {
      toast.error(isRTL ? 'بريد إلكتروني غير صالح' : 'Invalid email');
      return;
    }
    setSubmitting(true);
    try {
      // Strip the data-URI prefix from each file — the server just
      // needs the raw base64 payload.
      const filesPayload = files.map(f => {
        const b64 = String(f.dataUrl).includes(',')
          ? String(f.dataUrl).split(',').pop()
          : f.dataUrl;
        return {
          fileName: f.name,
          fileType: f.type,
          fileSize: f.size,
          fileData: b64
        };
      });

      const payload = {
        customerName: form.customerName.trim(),
        customerPhone: form.customerPhone.trim(),
        customerEmail: form.customerEmail.trim(),
        customerNationalId: form.customerNationalId.trim() || null,
        deliveryAddress: form.deliveryAddress.trim() || null,
        notes: form.notes.trim() || null,
        files: filesPayload,
        material: form.material,
        colorMode: form.colorMode,
        singleColor: form.colorMode === 'single' ? form.singleColor : null,
        multiColorParts: form.colorMode === 'multi'
          ? form.multiColorParts.filter(p => p.part.trim() && p.color.trim())
          : [],
        termsAccepted: true,
        couponCode: coupon.applied ? coupon.applied.code : null
      };

      const { data } = await axios.post(`${API_URL}/public/print3d`, payload);
      setResult({
        requestNumber: data.requestNumber,
        requestId: data.requestId
      });
      toast.success(isRTL ? 'تم استلام طلبك بنجاح' : 'Request received');
    } catch (err) {
      const body = err?.response?.data || {};
      if (body.code === 'COUPON') setCoupon(c => ({ ...c, applied: null, error: isRTL ? (body.messageAr || body.message) : (body.message || body.messageAr) }));
      toast.error(body.messageAr || body.message || (isRTL ? 'تعذّر إرسال الطلب' : 'Submit failed'));
    } finally {
      setSubmitting(false);
    }
  };

  const checkCoupon = async () => {
    const code = coupon.input.trim();
    if (!code) return;
    setCoupon(c => ({ ...c, checking: true, error: '' }));
    try {
      const { data } = await axios.post(`${API_URL}/public/print3d/coupon/check`, { code });
      setCoupon({ input: '', applied: data, checking: false, error: '' });
    } catch (err) {
      const body = err?.response?.data || {};
      setCoupon(c => ({ ...c, checking: false, applied: null,
        error: (isRTL ? body.messageAr : body.message) || body.messageAr || (isRTL ? 'تعذّر التحقق من الكود' : 'Could not check the code') }));
    }
  };

  const fmtRequestNumber = (n) => `P3D-${String(n).padStart(4, '0')}`;

  if (result) {
    return (
      <StudioShell {...shell}>
        <motion.div
          className="rgx-card p3d-success"
          initial={{ opacity: 0, scale: 0.94, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
        >
          <div className="p3d-success-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
            </svg>
          </div>
          <h2>{isRTL ? 'تم استلام طلب الطباعة بنجاح' : 'Print request received'}</h2>
          <div className="p3d-success-number">
            <span>{isRTL ? 'رقم الطلب' : 'Request'}</span>
            <b>{fmtRequestNumber(result.requestNumber)}</b>
          </div>
          <p>
            {isRTL
              ? 'سنقوم بمراجعة الملف وإرسال عرض السعر إلى بريدك الإلكتروني قريباً. ستتمكن من الموافقة أو الرفض عبر الرابط في البريد.'
              : 'We will review the file and email you a quote shortly. You can accept or reject via the link in that email.'}
          </p>
          <div className="p3d-success-actions">
            <button type="button" className="btn btn-primary" onClick={() => navigate('/register')}>{isRTL ? 'كل الخدمات' : 'All services'}</button>
            <button type="button" className="btn btn-secondary" onClick={() => { setResult(null); setFiles([]); setTerms(false); setForm(f => ({ ...f, notes: '' })); setCoupon({ input: '', applied: null, checking: false, error: '' }); }}>
              {isRTL ? 'طلب طباعة آخر' : 'Another request'}
            </button>
          </div>
        </motion.div>
      </StudioShell>
    );
  }

  return (
    <StudioShell {...shell}>
      {/* Everything under .p3d-inner gets blurred when the service is
          closed; the overlay + card sit above it. */}
      <div className={`p3d-inner ${closureStatus.effectiveClosed ? 'is-blurred' : ''}`}>
      <motion.div
        className="rgx-hero"
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
      >
        <p className="rgx-eyebrow"><i aria-hidden="true" />{isRTL ? 'خدمة الطباعة ثلاثية الأبعاد' : '3D printing service'}</p>
        <h1>{isRTL ? <>ارفع تصميمك — <em>نطبعه لك بدقة</em></> : <>Upload your design — <em>we print it precisely</em></>}</h1>
        <p>{isRTL
          ? 'ارفع ملف الطباعة، اختر الخامة واللون، وستصلك تكلفة الطباعة على بريدك قبل البدء.'
          : 'Upload your file, pick the material and colour — we email you the price before printing.'}</p>
      </motion.div>

      <form onSubmit={submit} className="p3d-form">
        {/* SECTION: Personal Info */}
        <motion.section
          className="p3d-card"
          initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}
        >
          <div className="p3d-card-head">
            <span className="p3d-step">1</span>
            <div>
              <h3>{isRTL ? 'البيانات الشخصية' : 'Your Information'}</h3>
              <p>{isRTL ? 'حتى نتواصل معك حول طلبك' : 'So we can reach you about your order'}</p>
            </div>
          </div>
          <div className="p3d-grid">
            <div className="p3d-field">
              <label>{isRTL ? 'الاسم الكامل *' : 'Full Name *'}</label>
              <input type="text" value={form.customerName} onChange={e => patch('customerName', e.target.value)} required />
            </div>
            <div className="p3d-field">
              <label>{isRTL ? 'الجوال *' : 'Phone *'}</label>
              <input type="tel" dir="ltr" value={form.customerPhone} onChange={e => patch('customerPhone', e.target.value)} placeholder="05XXXXXXXX" required />
            </div>
            <div className="p3d-field">
              <label>{isRTL ? 'البريد الإلكتروني *' : 'Email *'}</label>
              <input type="email" dir="ltr" value={form.customerEmail} onChange={e => patch('customerEmail', e.target.value)} placeholder="name@example.com" required />
            </div>
            <div className="p3d-field">
              <label>{isRTL ? 'رقم الهوية (اختياري)' : 'National ID (optional)'}</label>
              <input type="text" dir="ltr" value={form.customerNationalId} onChange={e => patch('customerNationalId', e.target.value)} />
            </div>
            <div className="p3d-field p3d-field--wide">
              <label>{isRTL ? 'عنوان التسليم (اختياري)' : 'Delivery Address (optional)'}</label>
              <input type="text" value={form.deliveryAddress} onChange={e => patch('deliveryAddress', e.target.value)} />
            </div>
          </div>
        </motion.section>

        {/* SECTION: File Upload */}
        <motion.section
          className="p3d-card"
          initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: 0.05 }}
        >
          <div className="p3d-card-head">
            <span className="p3d-step">2</span>
            <div>
              <h3>{isRTL ? 'ملفات التصميم' : 'Design Files'}</h3>
              <p>
                {isRTL
                  ? `يمكنك رفع حتى ${MAX_FILES} ملفات — الصيغ المدعومة: `
                  : `Upload up to ${MAX_FILES} files — supported formats: `}
                <b>{supported.map(s => s.toUpperCase()).join(', ')}</b>
                {isRTL ? ` — الحد الأقصى ${MAX_FILE_MB} ميجا لكل ملف` : ` — max ${MAX_FILE_MB}MB per file`}
              </p>
              <p className="p3d-tip">
                {isRTL
                  ? `للأعمال التي تزيد عن ${MAX_FILES} ملفات، ضعها في مجلد وارفعها كملف مضغوط .zip`
                  : `Need more than ${MAX_FILES} files? Put them in a folder and upload as a .zip archive.`}
              </p>
            </div>
          </div>

          {/* List of already-added files */}
          {files.length > 0 && (
            <div className="p3d-file-list">
              <AnimatePresence initial={false}>
                {files.map((f, idx) => (
                  <motion.div
                    key={`${f.name}-${idx}`}
                    className="p3d-file"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                  >
                    <div className="p3d-file-icon">
                      {f.type === 'zip' ? (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                          <polyline points="14 2 14 8 20 8"/>
                          <line x1="12" y1="12" x2="12" y2="18"/><line x1="10" y1="14" x2="14" y2="14"/><line x1="10" y1="16" x2="14" y2="16"/>
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                          <polyline points="14 2 14 8 20 8"/>
                        </svg>
                      )}
                    </div>
                    <div className="p3d-file-body">
                      <div className="p3d-file-name">{f.name}</div>
                      <div className="p3d-file-meta">
                        <span>{(f.size / 1024).toFixed(1)} KB</span>
                        <span>·</span>
                        <span className="p3d-file-ext">.{f.type}</span>
                      </div>
                    </div>
                    <button type="button" className="p3d-file-remove" onClick={() => removeFile(idx)}>
                      {isRTL ? 'حذف' : 'Remove'}
                    </button>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}

          {/* Dropzone stays visible until MAX_FILES reached */}
          {files.length < MAX_FILES && (
            <label className={`p3d-dropzone${files.length > 0 ? ' has-files' : ''}`}>
              <input
                type="file"
                multiple
                // Mobile browsers (iOS Safari, Android Chrome) filter the
                // file picker by MIME type, and 3D formats like STL/OBJ/
                // 3MF/STEP/PLY/GCODE have no MIME registered on the OS —
                // so passing an extension-only `accept` list greys them
                // out in the picker even when they're on the device.
                // Using */* here + the client/server extension whitelist
                // (handleFiles + publicCreate) keeps the mobile picker
                // usable without weakening validation.
                accept="*/*"
                onChange={e => { handleFiles(e.target.files); e.target.value = ''; }}
              />
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
              </svg>
              <span className="p3d-dropzone-title">
                {files.length === 0
                  ? (isRTL ? 'اضغط لرفع ملفات الطباعة' : 'Click to upload print files')
                  : (isRTL
                      ? `إضافة المزيد (${files.length}/${MAX_FILES})`
                      : `Add more (${files.length}/${MAX_FILES})`)}
              </span>
              <span className="p3d-dropzone-sub">
                {supported.map(s => `.${s}`).join(' · ')}
              </span>
            </label>
          )}
          {files.length >= MAX_FILES && (
            <div className="p3d-limit">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
              </svg>
              <span>
                {isRTL
                  ? `تم بلوغ الحد الأقصى (${MAX_FILES} ملفات). احذف ملفاً لإضافة آخر، أو للمزيد اضغطها في ملف .zip.`
                  : `Reached the ${MAX_FILES}-file limit. Remove one to add more — or zip them all for a single upload.`}
              </span>
            </div>
          )}
        </motion.section>

        {/* SECTION: Material */}
        <motion.section
          className="p3d-card"
          initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: 0.1 }}
        >
          <div className="p3d-card-head">
            <span className="p3d-step">3</span>
            <div>
              <h3>{isRTL ? 'الخامة' : 'Material'}</h3>
              <p>{isRTL ? 'اختر الخامة المناسبة لاستخدامك' : 'Pick the right material for your use'}</p>
            </div>
          </div>
          {!options ? (
            optionsError ? (
              <div className="p3d-options-note is-warn">
                <span>{isRTL ? 'تعذّر تحميل الخامات والألوان المتاحة' : 'Could not load the available materials and colors'}</span>
                <button type="button" onClick={loadOptions}>{isRTL ? 'إعادة المحاولة' : 'Retry'}</button>
              </div>
            ) : (
              <div className="p3d-options-note">{isRTL ? 'جارٍ تحميل الخامات المتاحة...' : 'Loading available materials...'}</div>
            )
          ) : options.materials.length === 0 ? (
            <div className="p3d-options-note is-warn">
              <span>{isRTL
                ? 'لا تتوفر خامات للطباعة حالياً — يرجى المحاولة لاحقاً أو التواصل معنا'
                : 'No print materials are available right now — please try again later or contact us'}</span>
            </div>
          ) : (
            <div className="p3d-materials">
              {options.materials.map(m => {
                const note = isRTL ? m.noteAr : m.noteEn;
                return (
                  <button
                    key={m.code}
                    type="button"
                    onClick={() => patch('material', m.code)}
                    className={`p3d-material ${form.material === m.code ? 'is-active' : ''}`}
                    aria-pressed={form.material === m.code}
                  >
                    <span className="p3d-material-badge">{m.code}</span>
                    <span className="p3d-material-label">{isRTL ? m.nameAr : m.nameEn}</span>
                    {note && <span className="p3d-material-hint">{note}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </motion.section>

        {/* SECTION: Color */}
        <motion.section
          className="p3d-card"
          initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: 0.15 }}
        >
          <div className="p3d-card-head">
            <span className="p3d-step">4</span>
            <div>
              <h3>{isRTL ? 'اللون' : 'Color'}</h3>
              <p>{isRTL ? 'اختر لوناً واحداً، أو حدد لوناً لكل جزء' : 'Pick one color or specify per-part colors'}</p>
            </div>
          </div>

          {!options || !form.material ? (
            <div className="p3d-options-note">
              {isRTL ? 'تظهر الألوان المتاحة بعد اختيار الخامة' : 'Available colors appear once a material is selected'}
            </div>
          ) : offeredColors.length === 0 ? (
            <div className="p3d-options-note is-warn">
              <span>{isRTL
                ? `لا تتوفر ألوان لخامة ${form.material} حالياً — يرجى اختيار خامة أخرى`
                : `No colors are available for ${form.material} right now — please pick another material`}</span>
            </div>
          ) : (
            <>
              <div className="p3d-color-mode">
                <button type="button" className={`p3d-mode ${form.colorMode === 'single' ? 'is-active' : ''}`} onClick={() => patch('colorMode', 'single')}>
                  {isRTL ? 'لون واحد' : 'Single color'}
                </button>
                <button type="button" className={`p3d-mode ${form.colorMode === 'multi' ? 'is-active' : ''}`} onClick={() => patch('colorMode', 'multi')}>
                  {isRTL ? 'ألوان متعددة' : 'Multi-color'}
                </button>
              </div>

              {form.colorMode === 'single' ? (
                <div>
                  <div className="p3d-palette">
                    {offeredColors.map(c => {
                      const name = isRTL ? c.nameAr : c.nameEn;
                      const active = form.singleColor === c.hex;
                      const light = isLightHex(c.hex);
                      return (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => patch('singleColor', c.hex)}
                          className={`p3d-swatch ${active ? 'is-active' : ''}`}
                          style={{ background: c.hex, border: light ? '1px solid #d1d5db' : '1px solid transparent' }}
                          title={name}
                          aria-label={name}
                          aria-pressed={active}
                        >
                          {active && (
                            <svg viewBox="0 0 24 24" fill="none" stroke={light ? '#000' : '#fff'} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="20 6 9 17 4 12"/>
                            </svg>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <div className="p3d-color-current">
                    <span>{isRTL ? 'اللون المختار:' : 'Selected:'}</span>
                    <span className="p3d-color-chip" style={{ background: form.singleColor }} />
                    <b>{colorName(form.singleColor)}</b>
                  </div>
                </div>
              ) : (
                <div className="p3d-multi">
                  <div className="p3d-multi-head">
                    <span>#</span>
                    <span>{isRTL ? 'اسم الجزء' : 'Part name'}</span>
                    <span>{isRTL ? 'اللون' : 'Color'}</span>
                    <span />
                  </div>
                  <AnimatePresence initial={false}>
                    {form.multiColorParts.map((p, idx) => (
                      <motion.div
                        key={idx}
                        className="p3d-multi-row"
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                      >
                        <span className="p3d-multi-idx">{idx + 1}</span>
                        <input
                          type="text"
                          value={p.part}
                          onChange={e => setPart(idx, 'part', e.target.value)}
                          placeholder={isRTL ? 'مثال: الجسم / الغطاء / الأزرار' : 'e.g., Body / Lid / Buttons'}
                        />
                        <div className="p3d-multi-color">
                          <span
                            className="p3d-multi-chip"
                            style={{ background: p.color || 'transparent' }}
                            title={colorName(p.color)}
                          />
                          <span className="p3d-multi-name">{colorName(p.color)}</span>
                          <div className="p3d-multi-palette">
                            {offeredColors.map(c => {
                              const name = isRTL ? c.nameAr : c.nameEn;
                              return (
                                <button
                                  key={c.hex}
                                  type="button"
                                  onClick={() => setPart(idx, 'color', c.hex)}
                                  className={`p3d-swatch p3d-swatch--sm ${p.color === c.hex ? 'is-active' : ''}`}
                                  style={{ background: c.hex, border: isLightHex(c.hex) ? '1px solid #d1d5db' : '1px solid transparent' }}
                                  title={name}
                                  aria-label={name}
                                  aria-pressed={p.color === c.hex}
                                />
                              );
                            })}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="p3d-multi-del"
                          onClick={() => removePart(idx)}
                          disabled={form.multiColorParts.length <= 1}
                          title={isRTL ? 'حذف' : 'Remove'}
                        >✕</button>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                  <button type="button" className="p3d-multi-add" onClick={addPart}>
                    + {isRTL ? 'إضافة جزء جديد' : 'Add another part'}
                  </button>
                </div>
              )}
            </>
          )}
        </motion.section>

        {/* SECTION: Notes */}
        <motion.section
          className="p3d-card"
          initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: 0.2 }}
        >
          <div className="p3d-card-head">
            <span className="p3d-step">5</span>
            <div>
              <h3>{isRTL ? 'ملاحظات إضافية' : 'Additional Notes'}</h3>
              <p>{isRTL ? 'أي تفاصيل تودّ إخبارنا بها (اختياري)' : 'Anything else we should know (optional)'}</p>
            </div>
          </div>
          <textarea
            rows={3}
            value={form.notes}
            onChange={e => patch('notes', e.target.value)}
            placeholder={isRTL ? 'مثال: أحتاج طباعة عالية الدقة، أو أفضّل جودة معينة...' : 'e.g., I need high-detail printing, or prefer a specific finish...'}
          />
        </motion.section>

        {/* SECTION: Terms & Submit */}
        <motion.section
          className="p3d-card p3d-card--action"
          initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: 0.25 }}
        >
          <div className="p3d-coupon">
            <span className="p3d-coupon-label">{isRTL ? 'كود الخصم (اختياري)' : 'Discount code (optional)'}</span>
            {coupon.applied ? (
              <div className="p3d-coupon-ok">
                <span>
                  <b dir="ltr">{coupon.applied.code}</b>
                  {Number(coupon.applied.percent) === 100
                    ? (isRTL ? ' — خصم 100%، الطباعة مجانية' : ' — 100% off, the print is free')
                    : (isRTL ? ` — خصم ${coupon.applied.percent}% يُطبَّق على عرض السعر` : ` — ${coupon.applied.percent}% off your quote`)}
                </span>
                <button type="button" className="p3d-coupon-x" onClick={() => setCoupon({ input: '', applied: null, checking: false, error: '' })}>
                  {isRTL ? 'إزالة' : 'Remove'}
                </button>
              </div>
            ) : (
              <div className="p3d-coupon-row">
                <input
                  type="text" dir="ltr" maxLength={32} value={coupon.input}
                  onChange={e => setCoupon(c => ({ ...c, input: e.target.value.toUpperCase(), error: '' }))}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); checkCoupon(); } }}
                  placeholder={isRTL ? 'أدخل الكود' : 'Enter code'}
                  aria-label={isRTL ? 'كود الخصم' : 'Discount code'}
                />
                <button type="button" className="btn btn-secondary" onClick={checkCoupon} disabled={!coupon.input.trim() || coupon.checking}>
                  {coupon.checking ? '…' : (isRTL ? 'تطبيق' : 'Apply')}
                </button>
              </div>
            )}
            {coupon.error && <small className="p3d-coupon-err" role="alert">{coupon.error}</small>}
          </div>

          <label className="p3d-terms">
            <input type="checkbox" checked={terms} onChange={e => setTerms(e.target.checked)} />
            <span>
              {isRTL ? 'أوافق على ' : 'I agree to the '}
              <button type="button" className="p3d-terms-link" onClick={() => setShowTerms(true)}>
                {isRTL ? 'الشروط والأحكام' : 'terms & conditions'}
              </button>
              {isRTL ? ' الخاصة بخدمة الطباعة ثلاثية الأبعاد' : ' of the 3D printing service'}
            </span>
          </label>

          <div className="p3d-quote-hint">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>
            </svg>
            <span>
              {isRTL
                ? 'سيتم حساب التكلفة تلقائياً بناءً على وزن التصميم والخامة وعدد الألوان، وستصلك على بريدك للموافقة أو الرفض قبل بدء الطباعة.'
                : 'Cost is auto-calculated from weight, material and color count. You will receive the quote by email to accept or reject before printing begins.'}
            </span>
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-submit p3d-submit"
            disabled={!canSubmit || submitting}
          >
            {submitting
              ? (isRTL ? 'جاري الإرسال...' : 'Submitting...')
              : (isRTL ? 'إرسال طلب الطباعة' : 'Submit print request')}
          </button>
        </motion.section>
      </form>
      </div>{/* /.p3d-inner */}

      {/* Full-page closure overlay — mirrors the store pattern
          (StorePage.st-closed-overlay). Sits above the blurred form
          so users see a clear notice they can't dismiss just by
          scrolling past. */}
      <AnimatePresence>
        {closureStatus.effectiveClosed && (
          <motion.div
            className="p3d-closed-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              className="p3d-closed-card"
              initial={{ scale: 0.9, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.9, y: 20, opacity: 0 }}
              transition={{ type: 'spring', damping: 22, stiffness: 220 }}
            >
              <div className="p3d-closed-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="4" y="10" width="16" height="12" rx="2"/>
                  <path d="M8 10V6a4 4 0 0 1 8 0v4"/>
                </svg>
              </div>
              <h2>{isRTL ? 'خدمة الطباعة ثلاثية الأبعاد مغلقة مؤقتاً' : '3D Printing Service Temporarily Closed'}</h2>
              <p className="p3d-closed-reason">
                {closureStatus.reason
                  || (isRTL
                      ? 'الطلبات الجديدة معطّلة حالياً — سنعود قريباً'
                      : 'New requests are disabled — we will be back soon')}
              </p>
              {(closureStatus.from || closureStatus.to) && (
                <div className="p3d-closed-window">
                  📅 {isRTL ? 'فترة الإغلاق:' : 'Closure period:'}{' '}
                  <b>{closureStatus.from || (isRTL ? 'من الآن' : 'now')}</b>
                  {' → '}
                  <b>{closureStatus.to || (isRTL ? 'غير محدد' : 'open-ended')}</b>
                </div>
              )}
              <div className="p3d-closed-actions">
                <button type="button" className="btn btn-primary" onClick={() => navigate('/register')}>
                  {isRTL ? 'كل الخدمات' : 'All services'}
                </button>
              </div>
              <div className="p3d-closed-hint">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>
                </svg>
                <span>
                  {isRTL
                    ? 'ستُستأنف الطلبات فور فتح الخدمة مجدداً'
                    : 'Requests will resume as soon as the service re-opens'}
                </span>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Terms modal */}
      <AnimatePresence>
        {showTerms && (
          <motion.div
            className="p3d-modal-overlay"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={() => setShowTerms(false)}
          >
            <motion.div
              className="p3d-modal"
              initial={{ opacity: 0, y: 20, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.96 }}
              onClick={e => e.stopPropagation()}
            >
              <div className="p3d-modal-head">
                <h3>{isRTL ? 'الشروط والأحكام — خدمة الطباعة ثلاثية الأبعاد' : 'Terms & Conditions — 3D Printing Service'}</h3>
                <button type="button" onClick={() => setShowTerms(false)}>✕</button>
              </div>
              <div className="p3d-modal-body">
                {isRTL ? (
                  <ol>
                    <li><b>الملفات المدعومة:</b> يقبل النظام صيغ STL, OBJ, 3MF, STEP/STP, PLY, GCODE، بالإضافة إلى الملفات المضغوطة ZIP. الحد الأقصى {MAX_FILES} ملفات في الطلب الواحد، وحجم كل ملف لا يزيد عن {MAX_FILE_MB} ميجابايت. للأعمال الأكبر يرجى ضغط الملفات في مجلد واحد ورفعه كملف .zip.</li>
                    <li><b>عرض السعر:</b> يتم حساب التكلفة بناءً على الوزن التقديري للتصميم والخامة المختارة وعدد الألوان. يُرسل عرض السعر إلى بريدك الإلكتروني وسنبدأ الطباعة فقط بعد موافقتك الكتابية.</li>
                    <li><b>الحق في الرفض:</b> يحق لك رفض عرض السعر دون أي التزام مالي، كما يحق للفاب لاب رفض أي طلب يتعارض مع سياسات المنشأة.</li>
                    <li><b>المحتوى الفكري:</b> أنت مسؤول عن ملكية التصميم أو حصولك على إذن باستخدامه، ولا يتحمل الفاب لاب أي مسؤولية قانونية عن ملفات المستخدمين.</li>
                    <li><b>الجودة:</b> جودة الطباعة تعتمد على جودة الملف المرسل. لن يتم استرداد المبالغ في حال كانت مشاكل الطباعة ناتجة عن ملف تصميم غير صالح.</li>
                    <li><b>مدة التنفيذ:</b> تختلف مدة الطباعة حسب حجم وتعقيد التصميم، وسنتواصل معك لتحديد موعد الاستلام.</li>
                    <li><b>الدفع:</b> يتم الدفع نقداً عند الاستلام. ستُصدر فاتورة رسمية لكل طلب مكتمل.</li>
                    <li><b>الاستلام:</b> يجب استلام الطلب خلال 14 يوماً من إشعار الجاهزية، وبعدها لا يضمن الفاب لاب الاحتفاظ بالنسخة المطبوعة.</li>
                    <li><b>البيانات:</b> يتم حفظ ملفاتك بشكل آمن ولا تُشارك مع أي طرف ثالث. يمكنك طلب حذف ملفاتك في أي وقت.</li>
                    <li><b>التعديلات:</b> يحتفظ الفاب لاب بحق تحديث هذه الشروط في أي وقت.</li>
                  </ol>
                ) : (
                  <ol>
                    <li><b>Supported files:</b> STL, OBJ, 3MF, STEP/STP, PLY, GCODE, plus ZIP archives. Up to {MAX_FILES} files per request, each up to {MAX_FILE_MB}MB. For larger jobs, please put everything in a folder and upload it as a .zip.</li>
                    <li><b>Quote:</b> Cost is calculated from estimated weight, material and color count. You receive a quote by email and printing only begins after your written acceptance.</li>
                    <li><b>Right to refuse:</b> You may reject the quote with no obligation. FabLab may also decline any request that violates lab policies.</li>
                    <li><b>Intellectual property:</b> You are responsible for owning or licensing your design. FabLab assumes no legal responsibility for user-submitted files.</li>
                    <li><b>Quality:</b> Print quality depends on the source file. No refunds for issues caused by invalid design files.</li>
                    <li><b>Turnaround:</b> Time varies with size and complexity. We will contact you to arrange pickup.</li>
                    <li><b>Payment:</b> Cash on pickup. A formal invoice is issued for every completed order.</li>
                    <li><b>Pickup:</b> Please pick up within 14 days of the ready notification; after that we cannot guarantee holding your print.</li>
                    <li><b>Data:</b> Your files are stored securely and never shared. You can request deletion at any time.</li>
                    <li><b>Changes:</b> FabLab reserves the right to update these terms.</li>
                  </ol>
                )}
              </div>
              <div className="p3d-modal-foot">
                <button type="button" className="btn btn-primary" onClick={() => { setTerms(true); setShowTerms(false); }}>
                  {isRTL ? 'قبول والمتابعة' : 'Accept & continue'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </StudioShell>
  );
};

export default PrintServicePage;
