import React, { useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'react-toastify';
import api from '../../config/api';
import '../Mawhba/Mawhba.css';
import './AttendanceStation.css';

// One attendance page for both Mawhba students and Volunteers.
// The USB HID barcode reader listener runs while this component is
// mounted with open=true. Each scanned code is tried against Mawhba
// first (course-based color grouping) and falls back to Volunteer
// if not found (single orange "Volunteers" group).

// Marker written to the URL hash while the attendance station is open.
// A page refresh keeps the hash, so the station re-opens itself even
// though the parent's `open` state has just been reset to false. This
// is what makes F5 not close the kiosk.
const HASH = '#attendance';
const THEME_KEY = 'attendance-theme';

// Beneficiary appointment sections (Registration.fablabSection) — same
// colors and labels the admin dashboard uses.
const SECTION_INFO = {
  'Electronics and Programming': { ar: 'الإلكترونيات والبرمجة', en: 'Electronics & Programming', color: '#6366f1' },
  'CNC Laser': { ar: 'الليزر CNC', en: 'CNC Laser', color: '#22c55e' },
  'CNC Wood': { ar: 'الخشب CNC', en: 'CNC Wood', color: '#f59e0b' },
  'CNC Metal': { ar: 'المعادن CNC', en: 'CNC Metal', color: '#64748b' },
  '3D': { ar: 'الطباعة ثلاثية الأبعاد', en: '3D Printing', color: '#ef4444' },
  'Robotic and AI': { ar: 'الروبوتات والذكاء الاصطناعي', en: 'Robotics & AI', color: '#8b5cf6' },
  "Kid's Club": { ar: 'نادي الأطفال', en: "Kid's Club", color: '#06b6d4' },
  'Vinyl Cutting': { ar: 'قطع الفينيل', en: 'Vinyl Cutting', color: '#ec4899' },
  'UV Printing and Sticker Making': { ar: 'طباعة UV والملصقات', en: 'UV Printing & Stickers', color: '#14b8a6' }
};
const BENEFICIARY_COLOR = '#be185d';
const sectionLabel = (section, isRTL) => {
  if (!section) return isRTL ? 'بدون موعد اليوم' : 'No appointment today';
  const info = SECTION_INFO[section];
  return info ? (isRTL ? info.ar : info.en) : section;
};
const sectionColor = (section) => (section && SECTION_INFO[section]?.color) || BENEFICIARY_COLOR;
// "14:30:00" → "14:30"
const hhmm = (t) => (t ? String(t).slice(0, 5) : '');
// Keep "08:00–16:00" left-to-right inside Arabic text (otherwise the
// bidi algorithm shows it as "16:00–08:00").
const ltr = (s) => (s ? `⁦${s}⁩` : '');
// Beneficiary member ID as printed on the card QR: U#00001
const BEN_CODE_RE = /^u#?\d{1,7}$/i;
// Consultation cards (استشارة مع مهندس الاستشارات) carry «#» + 10 digits —
// digits only, so a USB scanner on an Arabic keyboard layout still reads it.
const CONSULT_CODE_RE = /^#\d{10}$/;
const CONSULT_COLOR = '#0f766e';
// «جلسات مع المدير»: the QR in the approval email — "#" + 12 digits.
const MGR_CODE_RE = /^#\d{12}$/;
const MGR_COLOR = '#7c3aed';

// "Opportunity title 09:00–13:00" for one volunteering opportunity.
const oppLabel = (o) => {
  const from = hhmm(o?.dailyStartTime);
  const to = hhmm(o?.dailyEndTime);
  return `${o?.title || ''}${from ? ` ${ltr(`${from}${to ? `–${to}` : ''}`)}` : ''}`.trim();
};
// Board-row note for a volunteer: today's opportunity (or "+N" more).
const volunteerNote = (opps, isRTL) => {
  if (!Array.isArray(opps) || opps.length === 0) return isRTL ? 'بدون فرصة اليوم' : 'No opportunity today';
  return oppLabel(opps[0]) + (opps.length > 1 ? ` +${opps.length - 1}` : '');
};

const UnifiedAttendancePage = ({ open, onClose, isRTL }) => {
  // The station renders whenever either the parent asks (open prop)
  // OR the URL hash says the kiosk was open before refresh.
  const [selfOpen, setSelfOpen] = useState(() =>
    typeof window !== 'undefined' && window.location.hash === HASH
  );
  // 'light' | 'dark' — persisted so the operator's pick sticks across
  // refreshes and days. Popup card lives outside .as-shell so we also
  // mirror the theme onto <body> via a data-attribute (see effect).
  const [theme, setTheme] = useState(() => {
    if (typeof window === 'undefined') return 'light';
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  });
  const isOpen = open || selfOpen;

  const [groups, setGroups] = useState([]);
  const [sessionStats, setSessionStats] = useState({ checkins: 0, checkouts: 0, errors: 0 });
  const [recentScans, setRecentScans] = useState([]);
  const [scanPopup, setScanPopup] = useState(null);
  const [clearingToday, setClearingToday] = useState(false);
  const [now, setNow] = useState(new Date());
  const [showExport, setShowExport] = useState(false);
  const [exportFrom, setExportFrom] = useState(() => {
    const d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [exportTo, setExportTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [exporting, setExporting] = useState(false);
  const hwBufferRef = useRef('');
  const hwLastKeyRef = useRef(0);
  const scanPopupTimerRef = useRef(null);
  // Today's board: category filter + search; manual entry (no scanner / damaged card).
  const [groupFilter, setGroupFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [manualCode, setManualCode] = useState('');

  const downloadReport = async () => {
    if (!exportFrom || !exportTo) {
      toast.error(isRTL ? 'حدد نطاق التواريخ' : 'Pick a date range');
      return;
    }
    if (exportFrom > exportTo) {
      toast.error(isRTL ? '"من" يجب أن يكون قبل "إلى"' : '"From" must be before "To"');
      return;
    }
    setExporting(true);
    try {
      const res = await api.get('/attendance/report', {
        params: { from: exportFrom, to: exportTo },
        responseType: 'blob'
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `attendance-report_${exportFrom}_to_${exportTo}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(isRTL ? 'تم تنزيل الملف' : 'File downloaded');
      setShowExport(false);
    } catch (err) {
      console.error(err);
      toast.error(isRTL ? 'فشل التصدير' : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  // Keep the URL hash in sync with the visible state.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = window.location.pathname + window.location.search;
    if (isOpen && window.location.hash !== HASH) {
      window.history.replaceState(null, '', url + HASH);
    } else if (!isOpen && window.location.hash === HASH) {
      window.history.replaceState(null, '', url);
    }
  }, [isOpen]);

  // Bridge the parent's opening intent into selfOpen so a subsequent
  // manual close (which clears selfOpen) actually hides the station.
  useEffect(() => {
    if (open) setSelfOpen(true);
  }, [open]);

  // Persist theme + mirror it to <body> so the scan popup (which is
  // rendered inside .as-shell but has fixed positioning that spans
  // the whole viewport) can inherit the right palette regardless.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    localStorage.setItem(THEME_KEY, theme);
    if (isOpen) {
      document.body.setAttribute('data-attendance-theme', theme);
    } else {
      document.body.removeAttribute('data-attendance-theme');
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.body.removeAttribute('data-attendance-theme');
      }
    };
  }, [theme, isOpen]);

  // Live clock refreshed once per second while the station is open.
  useEffect(() => {
    if (!isOpen) return;
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, [isOpen]);

  const fmtTime = useCallback((iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }, []);

  const fmtTimeLong = useCallback((iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }, []);

  const hydrate = useCallback(async () => {
    try {
      const [m, v, s, i, su, tr, ws, wsp, ben, cs] = await Promise.allSettled([
        api.get('/mawhba/attendance/today'),
        api.get('/volunteers/attendance/today'),
        api.get('/fablab-staff/attendance/today'),
        api.get('/interns/attendance/today'),
        api.get('/summer/attendance/today'),
        api.get('/trainer-assistants/attendance/today'),
        api.get('/workshops/students/attendance/today'),
        api.get('/workspace-requests/attendance/today'),
        api.get('/beneficiaries/attendance/today'),
        api.get('/consultations/attendance/today')
      ]);
      const mData  = m.status  === 'fulfilled' ? m.value.data  : null;
      const vData  = v.status  === 'fulfilled' ? v.value.data  : null;
      const sData  = s.status  === 'fulfilled' ? s.value.data  : null;
      const iData  = i.status  === 'fulfilled' ? i.value.data  : null;
      const suData = su.status === 'fulfilled' ? su.value.data : null;
      const trData = tr.status === 'fulfilled' ? tr.value.data : null;
      const wsData = ws.status === 'fulfilled' ? ws.value.data : null;
      const wspData = wsp.status === 'fulfilled' ? wsp.value.data : null;
      const benData = ben.status === 'fulfilled' ? ben.value.data : null;
      const csList = cs.status === 'fulfilled' && Array.isArray(cs.value.data?.consultations) ? cs.value.data.consultations : [];

      const combined = [];
      // In-person consultations — one group per engineer, each row with its time.
      [...new Set(csList.map(c => c.consultantName))].forEach(who => combined.push({
        category: 'consultation',
        course: `${isRTL ? 'استشارات' : 'Consultations'} · ${who}`,
        color: CONSULT_COLOR,
        students: csList.filter(c => c.consultantName === who).map(c => ({
          attendanceId: c.id, name: c.name, checkInAt: c.checkInAt, checkOutAt: c.checkOutAt, status: c.status,
          note: `${isRTL ? 'موعد' : 'At'} ${ltr(hhmm(c.appointmentTime))} · ${c.no}`
        }))
      }));
      // Beneficiaries with appointments — one group per section, each row
      // carrying the appointment time.
      if (Array.isArray(benData?.groups)) {
        benData.groups.forEach(g => combined.push({
          category: 'beneficiary',
          course: `${isRTL ? 'المستفيدون' : 'Beneficiaries'} · ${sectionLabel(g.section, isRTL)}`,
          color: sectionColor(g.section),
          students: g.students.map(st => ({
            ...st,
            note: st.appointmentTime
              ? `${isRTL ? 'موعد' : 'Appt.'} ${hhmm(st.appointmentTime)}`
              : (isRTL ? 'بدون موعد' : 'No appt.')
          }))
        }));
      }
      // FabLab staff first — they're the fixed team on-site
      if (Array.isArray(sData?.staff) && sData.staff.length > 0) {
        combined.push({
          category: 'staff',
          course: isRTL ? 'موظفو فاب لاب' : 'FabLab Staff',
          color: '#7c3aed',
          students: sData.staff
        });
      }
      // Assistant Trainers (مدرب معاون)
      if (Array.isArray(trData?.trainers) && trData.trainers.length > 0) {
        combined.push({
          category: 'trainer',
          course: isRTL ? 'المدربون المعاونون' : 'Assistant Trainers',
          color: '#059669',
          students: trData.trainers
        });
      }
      // Summer FabLab programs (per-program grouping like Mawhba courses)
      if (Array.isArray(suData?.groups)) {
        suData.groups.forEach(g => combined.push({
          category: 'summer',
          course: g.course,
          color: g.color,
          students: g.students
        }));
      }
      // Mawhba courses
      if (Array.isArray(mData?.groups)) {
        mData.groups.forEach(g => combined.push({
          category: 'mawhba',
          course: g.course,
          color: g.color,
          students: g.students
        }));
      }
      // Volunteers
      if (Array.isArray(vData?.volunteers) && vData.volunteers.length > 0) {
        combined.push({
          category: 'volunteer',
          course: isRTL ? 'المتطوعون' : 'Volunteers',
          color: '#f97316',
          // Each row shows the volunteering opportunity of today.
          students: vData.volunteers.map(st => ({ ...st, note: volunteerNote(st.opportunities, isRTL) }))
        });
      }
      // University Training interns
      if (Array.isArray(iData?.trainees) && iData.trainees.length > 0) {
        combined.push({
          category: 'intern',
          course: isRTL ? 'التدريب الجامعي' : 'University Training',
          color: '#0ea5e9',
          students: iData.trainees
        });
      }
      // Workshop students — one group per workshop, tinted by the
      // workshop's own color so cards from different workshops look
      // clearly distinct on the board.
      if (Array.isArray(wsData?.groups)) {
        wsData.groups.forEach(g => combined.push({
          category: 'workshop',
          course: g.title,
          color: g.color || '#1a56db',
          students: g.students
        }));
      }
      // Workspace teams — one group per booking (مساحة العمل N · WS-0001)
      if (Array.isArray(wspData?.groups)) {
        wspData.groups.forEach(g => combined.push({
          category: 'workspace',
          course: g.course,
          color: '#2A4F7C',
          // Each row shows the booking's hours.
          students: g.students.map(st => ({ ...st, note: st.bookingTime ? `${isRTL ? 'الحجز' : 'Booking'} ${ltr(st.bookingTime)}` : '' }))
        }));
      }
      setGroups(combined);

      const mStats  = mData?.stats  || { checkins: 0, checkouts: 0 };
      const vStats  = vData?.stats  || { checkins: 0, checkouts: 0 };
      const sStats  = sData?.stats  || { checkins: 0, checkouts: 0 };
      const iStats  = iData?.stats  || { checkins: 0, checkouts: 0 };
      const suStats = suData?.stats || { checkins: 0, checkouts: 0 };
      const trStats = trData?.stats || { checkins: 0, checkouts: 0 };
      const wsStats = wsData?.stats || { checkins: 0, checkouts: 0 };
      const wspStats = wspData?.stats || { checkins: 0, checkouts: 0 };
      const benStats = benData?.stats || { checkins: 0, checkouts: 0 };
      const csStats = { checkins: csList.length, checkouts: csList.filter(c => c.checkOutAt).length };
      setSessionStats(prev => ({
        checkins:  (mStats.checkins  || 0) + (vStats.checkins  || 0) + (sStats.checkins  || 0) + (iStats.checkins  || 0) + (suStats.checkins  || 0) + (trStats.checkins  || 0) + (wsStats.checkins  || 0) + (wspStats.checkins  || 0) + (benStats.checkins  || 0) + csStats.checkins,
        checkouts: (mStats.checkouts || 0) + (vStats.checkouts || 0) + (sStats.checkouts || 0) + (iStats.checkouts || 0) + (suStats.checkouts || 0) + (trStats.checkouts || 0) + (wsStats.checkouts || 0) + (wspStats.checkouts || 0) + (benStats.checkouts || 0) + csStats.checkouts,
        errors: prev.errors
      }));
    } catch (err) {
      console.error('unified attendance hydrate failed', err);
    }
  }, [isRTL]);

  useEffect(() => {
    if (!isOpen) return;
    setSessionStats({ checkins: 0, checkouts: 0, errors: 0 });
    setRecentScans([]);
    setGroups([]);
    hydrate();
  }, [isOpen, hydrate]);

  // Auto-refresh the "today's attendance" board every 10s while the
  // kiosk is open, so numbers stay live across multiple screens and
  // any admin edits (manual add, checkout signing) show up without a
  // manual page refresh. Refreshes pause while the browser tab is
  // hidden to avoid useless traffic when the screen is off.
  useEffect(() => {
    if (!isOpen) return;
    const tick = () => { if (!document.hidden) hydrate(); };
    const id = setInterval(tick, 10000);
    // Also refresh immediately when the tab comes back to the front.
    const onVis = () => { if (!document.hidden) hydrate(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [isOpen, hydrate]);

  const showResult = useCallback((payload) => {
    if (scanPopupTimerRef.current) clearTimeout(scanPopupTimerRef.current);
    setScanPopup(payload);
    scanPopupTimerRef.current = setTimeout(() => setScanPopup(null), payload.holdMs || 3000);
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.value = payload.kind === 'error' ? 320 : (payload.kind === 'checkout' ? 880 : 1200);
      gain.gain.value = 0.25;
      osc.start(); osc.stop(ctx.currentTime + 0.13);
    } catch {}
  }, []);

  const labelFor = useCallback((action) => {
    if (action === 'checkout') return { kind: 'checkout', label: isRTL ? 'تم تسجيل الخروج' : 'Checked Out' };
    if (action === 'already_done') return { kind: 'done', label: isRTL ? 'مكتمل اليوم' : 'Already Done Today' };
    if (action === 'duplicate') return { kind: 'warning', label: isRTL ? 'انتظر قليلاً قبل تسجيل الخروج' : 'Wait before checking out' };
    return { kind: 'checkin', label: isRTL ? 'تم تسجيل الدخول' : 'Checked In' };
  }, [isRTL]);

  // Parse a scanned code into { role, id } — mirrors the server's
  // qrPayload helper. If the QR carries FL:{ROLE}:{id} we can jump
  // straight to the correct endpoint instead of trying all 7.
  const parseQrCode = (raw) => {
    const s = String(raw || '').trim();
    const m = /^FL:([A-Z]+):(.+)$/.exec(s);
    if (m) return { role: m[1], id: m[2].trim(), raw: s, prefixed: true };
    // Beneficiary cards carry the bare member ID (U#00001).
    if (BEN_CODE_RE.test(s)) return { role: 'BEN', id: s, raw: s, prefixed: false };
    if (CONSULT_CODE_RE.test(s)) return { role: 'CONSULT', id: s, raw: s, prefixed: false };
    if (MGR_CODE_RE.test(s)) return { role: 'MGR', id: s, raw: s, prefixed: false };
    return { role: null, id: s, raw: s, prefixed: false };
  };

  // Flash-card payload for a beneficiary scan: name, the section of
  // today's appointment and its time — or a clear "no appointment today".
  const beneficiaryPayload = (data, kind, label, refTime) => {
    const b = data.beneficiary || {};
    const ap = data.appointment;
    const apTime = hhmm(ap?.time);
    const apEnd = hhmm(ap?.endTime);
    let detail;
    if (ap) {
      const timePart = apTime
        ? `${isRTL ? 'موعد اليوم' : "Today's appointment"} ${ltr(`${apTime}${apEnd ? `–${apEnd}` : ''}`)}${ap.duration ? ` (${ap.duration} ${isRTL ? 'دقيقة' : 'min'})` : ''}`
        : (isRTL ? 'موعد اليوم' : "Today's appointment");
      detail = `${timePart} · ${ap.registrationId}`;
    } else {
      detail = isRTL ? '⚠ لا يوجد موعد مسجّل لهذا المستفيد اليوم' : '⚠ No appointment booked for today';
    }
    return {
      kind, label,
      name: b.name || b.userId || '',
      badge: ap ? sectionLabel(ap.section, isRTL) : (isRTL ? 'مستفيد' : 'Beneficiary'),
      badgeType: isRTL ? 'مستفيد' : 'Beneficiary',
      detail,
      detailWarn: !ap,
      time: fmtTimeLong(refTime),
      color: ap ? sectionColor(ap.section) : BENEFICIARY_COLOR,
      holdMs: 6000
    };
  };

  // Consultation flash card: who the consultation is with and its time today.
  const consultationPayload = (data, kind, label, refTime) => {
    const c = data.consultation || {};
    const slot = `${hhmm(c.startTime)}${c.endTime ? `–${hhmm(c.endTime)}` : ''}`;
    return {
      kind, label,
      name: c.name || '',
      badge: `${isRTL ? 'استشارة مع' : 'Consultation with'} ${c.consultantName || ''}`.trim(),
      badgeType: isRTL ? 'استشارة' : 'Consultation',
      detail: `${isRTL ? 'موعد الاستشارة اليوم' : "Today's consultation"} ${ltr(slot)} · ${c.no || ''}`,
      time: fmtTimeLong(refTime),
      color: CONSULT_COLOR,
      holdMs: 6000
    };
  };

  // A session with the manager: who it is with and its time today.
  const managerSessionPayload = (data, kind, label, refTime) => {
    const c = data.session || {};
    const slot = `${hhmm(c.startTime)}${c.endTime ? `–${hhmm(c.endTime)}` : ''}`;
    return {
      kind, label,
      name: c.name || '',
      badge: `${isRTL ? 'جلسة مع' : 'Session with'} ${c.managerName || ''}`.trim(),
      badgeType: isRTL ? 'جلسة مع المدير' : 'Manager session',
      detail: `${isRTL ? 'موعد الجلسة اليوم' : "Today's session"} ${ltr(slot)} · ${c.no || ''}`,
      time: fmtTimeLong(refTime),
      color: MGR_COLOR,
      holdMs: 6000
    };
  };

  // Volunteer flash card: today's volunteering opportunity (title + daily
  // hours), or a warning that nothing is scheduled for them today.
  const volunteerPayload = (data, kind, label, refTime) => {
    const v = data.volunteer || {};
    const opps = Array.isArray(data.opportunities) ? data.opportunities : [];
    const detail = opps.length > 0
      ? `${isRTL ? 'فرصة اليوم' : "Today's opportunity"}: ${opps.map(oppLabel).join(' · ')}`
      : (isRTL ? '⚠ لا توجد فرصة تطوعية مجدولة لهذا المتطوع اليوم' : '⚠ No volunteering opportunity scheduled today');
    return {
      kind, label,
      name: v.name || '',
      badge: isRTL ? 'متطوع' : 'Volunteer',
      badgeType: isRTL ? 'متطوع' : 'Volunteer',
      detail,
      detailWarn: opps.length === 0,
      time: fmtTimeLong(refTime),
      color: '#f97316',
      holdMs: 6000
    };
  };

  // Workspace member flash card: the booking they're part of today.
  const workspacePayload = (data, kind, label, refTime) => {
    const mb = data.member || {};
    const parts = [
      mb.requestNumber,
      mb.time && `${isRTL ? 'الحجز' : 'Booking'} ${ltr(mb.time)}`,
      mb.projectName
    ].filter(Boolean);
    return {
      kind, label,
      name: mb.name || '',
      badge: mb.unitLabel || (isRTL ? 'مساحة عمل' : 'Workspace'),
      badgeType: isRTL ? 'عضو مساحة عمل' : 'Workspace member',
      detail: parts.join(' · '),
      time: fmtTimeLong(refTime),
      color: '#2A4F7C',
      holdMs: 6000
    };
  };

  // Refused scan: unknown card, or a known person with nothing booked today
  // (the server then sends their name and the reason). Entry not allowed.
  const showDenied = (err, fallbackName) => {
    const data = err?.response?.data || {};
    const payload = {
      kind: 'error',
      label: (isRTL ? data.messageAr : data.message) || data.messageAr || data.message
        || (isRTL ? 'لم يتم العثور على المستخدم' : 'Not found'),
      name: data.name || fallbackName,
      badge: '',
      time: '',
      detail: isRTL ? '⛔ لا يُسمح بالدخول — يرجى مراجعة الاستقبال' : '⛔ Entry not allowed — please see reception',
      detailWarn: true,
      color: '#ef4444',
      holdMs: 5000
    };
    showResult(payload);
    setSessionStats(p => ({ ...p, errors: p.errors + 1 }));
    setRecentScans(prev => [payload, ...prev].slice(0, 30));
  };

  // Volunteer check-out may auto-mark attendance in today's opportunities.
  const toastAutoMarked = (data, kind) => {
    if (kind === 'checkout' && Array.isArray(data.autoMarked) && data.autoMarked.length > 0) {
      const list = data.autoMarked.map(m => `${m.title} (${m.hours}h)`).join('، ');
      toast.success(isRTL ? `تم تسجيل حضور تلقائي في: ${list}` : `Auto-marked in: ${list}`, { autoClose: 6000 });
    }
  };

  // Endpoint map — kept in sync with the server-side ROLE constants.
  const ROLE_TO_ENDPOINT = {
    STAFF:    '/fablab-staff/attendance/scan',
    VOL:      '/volunteers/attendance/scan',
    INTERN:   '/interns/attendance/scan',
    TRAINER:  '/trainer-assistants/attendance/scan',
    MAWHBA:   '/mawhba/attendance/scan',
    SUMMER:   '/summer/attendance/scan',
    WORKSHOP: '/workshops/students/attendance/scan',
    WSM:      '/workspace-requests/attendance/scan',
    BEN:      '/beneficiaries/attendance/scan',
    CONSULT:  '/consultations/attendance/scan',
    MGR:      '/manager-sessions/attendance/scan'
  };

  const handleScan = useCallback(async (code) => {
    // Fast path: if the QR encodes its role, dispatch directly to the
    // correct endpoint. Every scan is either the right endpoint or a
    // clean "not found" — no wasted round-trips through the wrong
    // tables, no risk of scoring a hit against the wrong person.
    const parsed = parseQrCode(code);
    if (parsed.role && ROLE_TO_ENDPOINT[parsed.role]) {
      try {
        // Send the FULL prefixed code so the server also validates
        // (defense in depth — client and server both agree on role).
        const { data } = await api.post(ROLE_TO_ENDPOINT[parsed.role], { code });
        const refTime = data?.record?.[data.action === 'checkout' ? 'checkOutAt' : 'checkInAt']
          || new Date().toISOString();
        const { kind, label } = labelFor(data.action);

        // Beneficiaries, volunteers and workspace members: the pop-up also
        // shows what they're booked for today.
        const richPayload = {
          BEN: beneficiaryPayload,
          VOL: volunteerPayload,
          WSM: workspacePayload,
          CONSULT: consultationPayload,
          MGR: managerSessionPayload
        }[parsed.role];
        if (richPayload) {
          const payload = richPayload(data, kind, label, refTime);
          if (parsed.role === 'VOL') toastAutoMarked(data, kind);
          showResult(payload);
          if (kind === 'checkin')       setSessionStats(p => ({ ...p, checkins: p.checkins + 1 }));
          else if (kind === 'checkout') setSessionStats(p => ({ ...p, checkouts: p.checkouts + 1 }));
          setRecentScans(prev => [payload, ...prev].slice(0, 30));
          hydrate();
          return;
        }

        // Common per-role display config so the recent-scans row and
        // the flash card show consistent branding.
        const cfg = {
          STAFF:    { name: data.staff?.name,     badge: data.staff?.position     || (isRTL ? 'موظف'     : 'Staff'),        badgeType: isRTL ? 'موظف فاب لاب'      : 'FabLab staff',        color: '#7c3aed' },
          VOL:      { name: data.volunteer?.name, badge: isRTL ? 'متطوع' : 'Volunteer',                                        badgeType: isRTL ? 'متطوع'              : 'Volunteer',           color: '#f97316' },
          INTERN:   { name: data.intern?.name,    badge: data.intern?.university  || (isRTL ? 'تدريب جامعي' : 'University'),   badgeType: isRTL ? 'متدرب جامعي'        : 'University trainee',  color: '#0ea5e9' },
          TRAINER:  { name: data.trainer?.name,   badge: isRTL ? 'مدرب معاون' : 'Assistant Trainer',                          badgeType: isRTL ? 'مدرب معاون'          : 'Assistant Trainer',   color: '#059669' },
          MAWHBA:   { name: data.student?.nameAr || data.student?.nameEn, badge: data.student?.courseName || (isRTL ? 'موهبة' : 'Mawhba'), badgeType: isRTL ? 'طالب موهبة'  : 'Mawhba student',      color: data.color || '#8b5cf6' },
          SUMMER:   { name: data.student?.name,   badge: data.student?.program?.name || (isRTL ? 'صيف فاب لاب' : 'Summer'),    badgeType: isRTL ? 'طالب صيف فاب لاب'    : 'Summer FabLab student', color: data.color || '#f97316' },
          WORKSHOP: { name: data.student?.name,   badge: data.workshop?.title || (isRTL ? 'ورشة' : 'Workshop'),                 badgeType: isRTL ? 'طالب ورشة'          : 'Workshop student',    color: data.workshop?.color || '#1a56db' },
          WSM:      { name: data.member?.name,    badge: data.member?.unitLabel || (isRTL ? 'مساحة عمل' : 'Workspace'),         badgeType: isRTL ? 'عضو مساحة عمل'      : 'Workspace member',    color: '#2A4F7C' }
        }[parsed.role];

        const payload = {
          kind, label,
          name: cfg.name || parsed.id,
          badge: cfg.badge,
          badgeType: cfg.badgeType,
          time: fmtTimeLong(refTime),
          color: cfg.color
        };
        showResult(payload);
        if (kind === 'checkin')       setSessionStats(p => ({ ...p, checkins: p.checkins + 1 }));
        else if (kind === 'checkout') setSessionStats(p => ({ ...p, checkouts: p.checkouts + 1 }));
        setRecentScans(prev => [payload, ...prev].slice(0, 30));
        hydrate();
        return;
      } catch (err) {
        // 404 = person not found for this role. 409 shouldn't happen
        // here because we sent to the role's own endpoint, but if it
        // does, surface the server's Arabic message.
        showDenied(err, parsed.id);
        return;
      }
    }

    // Legacy path (no FL: prefix — previously-printed cards). Fall
    // back to the try-all sequence so old cards keep working.
    // Try Summer FabLab first — the busy program during summer, so
    // matching it first minimizes latency for the on-site scanner
    try {
      const { data } = await api.post('/summer/attendance/scan', { code });
      const s = data.student || {};
      const r = data.record || {};
      const refTime = data.action === 'checkout' ? r.checkOutAt : r.checkInAt;
      const { kind, label } = labelFor(data.action);
      const payload = {
        kind, label,
        name: s.name || code,
        badge: s.program?.name || (isRTL ? 'صيف فاب لاب' : 'Summer FabLab'),
        badgeType: isRTL ? 'طالب صيف فاب لاب' : 'Summer FabLab student',
        time: fmtTimeLong(refTime || new Date().toISOString()),
        color: data.color || '#f97316'
      };
      showResult(payload);
      if (kind === 'checkin') setSessionStats(p => ({ ...p, checkins: p.checkins + 1 }));
      else if (kind === 'checkout') setSessionStats(p => ({ ...p, checkouts: p.checkouts + 1 }));
      setRecentScans(prev => [payload, ...prev].slice(0, 30));
      hydrate();
      return;
    } catch (suErr) { /* fall through to Mawhba */ }

    // Try Mawhba
    try {
      const { data } = await api.post('/mawhba/attendance/scan', { code });
      const s = data.student || {};
      const r = data.record || {};
      const refTime = data.action === 'checkout' ? r.checkOutAt : r.checkInAt;
      const { kind, label } = labelFor(data.action);
      const payload = {
        kind, label,
        name: s.nameAr || s.nameEn || code,
        badge: s.courseName || (isRTL ? 'موهبة' : 'Mawhba'),
        badgeType: isRTL ? 'طالب موهبة' : 'Mawhba student',
        time: fmtTimeLong(refTime || new Date().toISOString()),
        color: data.color || '#8b5cf6'
      };
      showResult(payload);
      if (kind === 'checkin') setSessionStats(p => ({ ...p, checkins: p.checkins + 1 }));
      else if (kind === 'checkout') setSessionStats(p => ({ ...p, checkouts: p.checkouts + 1 }));
      setRecentScans(prev => [payload, ...prev].slice(0, 30));
      hydrate();
      return;
    } catch (mErr) {
      // Fall through to volunteer only if it's a "not found" — other
      // errors (500 etc.) should still surface here as errors.
      if (mErr?.response?.status !== 404) {
        // 404 continues to volunteer; any other status is a hard error
        // unless the payload literally shape-matches a not-found case.
      }
    }

    try {
      const { data } = await api.post('/volunteers/attendance/scan', { code });
      const r = data.record || {};
      const refTime = (data.action === 'checkout' ? r.checkOutAt : r.checkInAt) || new Date().toISOString();
      const { kind, label } = labelFor(data.action);
      const payload = volunteerPayload(data, kind, label, refTime);
      if (!payload.name) payload.name = code;
      showResult(payload);
      if (kind === 'checkin') setSessionStats(p => ({ ...p, checkins: p.checkins + 1 }));
      else if (kind === 'checkout') {
        setSessionStats(p => ({ ...p, checkouts: p.checkouts + 1 }));
        toastAutoMarked(data, kind);
      }
      setRecentScans(prev => [payload, ...prev].slice(0, 30));
      hydrate();
      return;
    } catch (vErr) {
      // 403 = a known volunteer with no opportunity today: refuse entry
      // here instead of falling through to the other roles.
      if (vErr?.response?.status === 403) { showDenied(vErr, code); return; }
      // otherwise fall through to staff
    }

    try {
      const { data } = await api.post('/fablab-staff/attendance/scan', { code });
      const st = data.staff || {};
      const r = data.record || {};
      const refTime = data.action === 'checkout' ? r.checkOutAt : r.checkInAt;
      const { kind, label } = labelFor(data.action);
      const payload = {
        kind, label,
        name: st.name || code,
        badge: st.position || (isRTL ? 'موظف' : 'Staff'),
        badgeType: isRTL ? 'موظف فاب لاب' : 'FabLab staff',
        time: fmtTimeLong(refTime || new Date().toISOString()),
        color: '#7c3aed'
      };
      showResult(payload);
      if (kind === 'checkin') setSessionStats(p => ({ ...p, checkins: p.checkins + 1 }));
      else if (kind === 'checkout') setSessionStats(p => ({ ...p, checkouts: p.checkouts + 1 }));
      setRecentScans(prev => [payload, ...prev].slice(0, 30));
      hydrate();
      return;
    } catch (sErr) {
      // fall through to intern (University Training)
    }

    try {
      const { data } = await api.post('/interns/attendance/scan', { code });
      const it = data.intern || {};
      const r = data.record || {};
      const refTime = data.action === 'checkout' ? r.checkOutAt : r.checkInAt;
      const { kind, label } = labelFor(data.action);
      const payload = {
        kind, label,
        name: it.name || code,
        badge: it.university || (isRTL ? 'تدريب جامعي' : 'University Training'),
        badgeType: isRTL ? 'متدرب جامعي' : 'University trainee',
        time: fmtTimeLong(refTime || new Date().toISOString()),
        color: '#0ea5e9'
      };
      showResult(payload);
      if (kind === 'checkin') setSessionStats(p => ({ ...p, checkins: p.checkins + 1 }));
      else if (kind === 'checkout') setSessionStats(p => ({ ...p, checkouts: p.checkouts + 1 }));
      setRecentScans(prev => [payload, ...prev].slice(0, 30));
      hydrate();
      return;
    } catch (iErr) {
      // fall through to trainer-assistant
    }

    try {
      const { data } = await api.post('/trainer-assistants/attendance/scan', { code });
      const tr = data.trainer || {};
      const r = data.record || {};
      const refTime = data.action === 'checkout' ? r.checkOutAt : r.checkInAt;
      const { kind, label } = labelFor(data.action);
      const payload = {
        kind, label,
        name: tr.name || code,
        badge: isRTL ? 'مدرب معاون' : 'Assistant Trainer',
        badgeType: isRTL ? 'مدرب معاون' : 'Assistant Trainer',
        time: fmtTimeLong(refTime || new Date().toISOString()),
        color: '#059669'
      };
      showResult(payload);
      if (kind === 'checkin') setSessionStats(p => ({ ...p, checkins: p.checkins + 1 }));
      else if (kind === 'checkout') setSessionStats(p => ({ ...p, checkouts: p.checkouts + 1 }));
      setRecentScans(prev => [payload, ...prev].slice(0, 30));
      hydrate();
      return;
    } catch (trErr) {
      // fall through to workshop
    }

    // Workshop-student scan — same check-in → check-out lifecycle as
    // the volunteer/staff scans. First scan checks in, second (after
    // the 15-minute cooldown) checks out.
    try {
      const { data } = await api.post('/workshops/students/attendance/scan', { code });
      const st = data.student || {};
      const w = data.workshop || {};
      const r = data.record || {};
      const refTime = data.action === 'checkout'
        ? (r.checkOutAt || new Date().toISOString())
        : (r.checkInAt || new Date().toISOString());
      const { kind, label } = labelFor(data.action);
      const payload = {
        kind, label,
        name: st.name || code,
        badge: w.title || (isRTL ? 'ورشة تدريبية' : 'Workshop'),
        badgeType: isRTL ? 'طالب ورشة' : 'Workshop student',
        time: fmtTimeLong(refTime),
        color: w.color || '#1a56db'
      };
      showResult(payload);
      if (kind === 'checkin') setSessionStats(p => ({ ...p, checkins: p.checkins + 1 }));
      else if (kind === 'checkout') setSessionStats(p => ({ ...p, checkouts: p.checkouts + 1 }));
      setRecentScans(prev => [payload, ...prev].slice(0, 30));
      hydrate();
      return;
    } catch (wsErr) {
      // fall through to beneficiary (e.g. a national ID typed/scanned)
    }

    try {
      const { data } = await api.post('/beneficiaries/attendance/scan', { code });
      const r = data.record || {};
      const refTime = (data.action === 'checkout' ? r.checkOutAt : r.checkInAt) || new Date().toISOString();
      const { kind, label } = labelFor(data.action);
      const payload = beneficiaryPayload(data, kind, label, refTime);
      showResult(payload);
      if (kind === 'checkin') setSessionStats(p => ({ ...p, checkins: p.checkins + 1 }));
      else if (kind === 'checkout') setSessionStats(p => ({ ...p, checkouts: p.checkouts + 1 }));
      setRecentScans(prev => [payload, ...prev].slice(0, 30));
      hydrate();
      return;
    } catch (benErr) {
      // 403 = known beneficiary without an approved appointment today;
      // anything else = the card matched nobody.
      showDenied(benErr?.response?.status === 403 ? benErr : null, code);
    }
  }, [isRTL, fmtTimeLong, showResult, hydrate, labelFor]);

  // USB HID barcode reader — only while this page is open
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      const tag = (e.target && e.target.tagName) || '';
      const editable = e.target && (e.target.isContentEditable ||
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT');
      if (editable) return;
      const now = Date.now();
      const gap = now - (hwLastKeyRef.current || 0);
      if (gap > 300) hwBufferRef.current = '';
      hwLastKeyRef.current = now;
      if (e.key === 'Enter') {
        const code = (hwBufferRef.current || '').trim();
        hwBufferRef.current = '';
        if (code.length >= 3) { e.preventDefault(); handleScan(code); }
        return;
      }
      if (e.key && e.key.length === 1) hwBufferRef.current += e.key;
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, handleScan]);

  const clearToday = async () => {
    if (!window.confirm(isRTL
      ? 'سيتم حذف جميع سجلات الحضور لهذا اليوم لكل الأقسام. هل أنت متأكد؟'
      : 'This will delete ALL of today\'s attendance records across all sections. Are you sure?')) return;
    setClearingToday(true);
    try {
      const [m, v, s, i, su, tr, ws, wsp, ben, cs] = await Promise.allSettled([
        api.delete('/mawhba/attendance/today'),
        api.delete('/volunteers/attendance/today'),
        api.delete('/fablab-staff/attendance/today'),
        api.delete('/interns/attendance/today'),
        api.delete('/summer/attendance/today'),
        api.delete('/trainer-assistants/attendance/today'),
        api.delete('/workshops/students/attendance/today'),
        api.delete('/workspace-requests/attendance/today'),
        api.delete('/beneficiaries/attendance/today'),
        api.delete('/consultations/attendance/today')
      ]);
      const mCount  = m.status  === 'fulfilled' ? (m.value.data?.count  || 0) : 0;
      const vCount  = v.status  === 'fulfilled' ? (v.value.data?.count  || 0) : 0;
      const sCount  = s.status  === 'fulfilled' ? (s.value.data?.count  || 0) : 0;
      const iCount  = i.status  === 'fulfilled' ? (i.value.data?.count  || 0) : 0;
      const suCount = su.status === 'fulfilled' ? (su.value.data?.count || 0) : 0;
      const trCount = tr.status === 'fulfilled' ? (tr.value.data?.count || 0) : 0;
      const wsCount = ws.status === 'fulfilled' ? (ws.value.data?.count || 0) : 0;
      const wspCount = wsp.status === 'fulfilled' ? (wsp.value.data?.count || 0) : 0;
      const benCount = ben.status === 'fulfilled' ? (ben.value.data?.count || 0) : 0;
      const csCount = cs.status === 'fulfilled' ? (cs.value.data?.count || 0) : 0;
      const total   = mCount + vCount + sCount + iCount + suCount + trCount + wsCount + wspCount + benCount + csCount;
      setGroups([]);
      setRecentScans([]);
      setSessionStats({ checkins: 0, checkouts: 0, errors: 0 });
      toast.success(isRTL
        ? `تم حذف ${total} سجل`
        : `Deleted ${total} record(s)`);
    } catch (err) {
      console.error(err);
      toast.error(isRTL ? 'فشل الحذف' : 'Clear failed');
    } finally {
      setClearingToday(false);
    }
  };

  if (!isOpen) return null;

  // Wraps the parent's onClose so the URL hash is cleared and our
  // internal open state resets in the same call. Passed to every
  // "close the kiosk" trigger (X button, background click if any).
  const handleClose = () => {
    setSelfOpen(false);
    if (typeof window !== 'undefined' && window.location.hash === HASH) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    if (typeof onClose === 'function') onClose();
  };

  const clockTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  const clockDate = new Intl.DateTimeFormat(isRTL ? 'ar-SA-u-ca-gregory' : 'en-GB', {
    weekday: 'long', day: 'numeric', month: 'long'
  }).format(now);

  const categoryIcon = (cat) => ({
    volunteer: '🤝',
    staff: '👥',
    trainer: '🎓',
    intern: '🎒',
    summer: '☀️',
    mawhba: '📚',
    workshop: '🛠',
    workspace: '💼',
    beneficiary: '🪪',
    consultation: '💡'
  })[cat] || '👤';

  const scanIcon = (kind) => ({
    checkin: '📥', checkout: '📤', error: '⚠', warning: '⏱', done: '✓'
  })[kind] || '✓';

  // Derived (plain computations — after the early return, no hooks).
  const allRows = groups.flatMap(g => g.students.map(st => ({ ...st, g })));
  const insideNow = allRows.filter(st => st.status !== 'checked_out').length;
  const totalToday = allRows.length;
  const groupKey = (g) => `${g.category}-${g.course}`;
  const activeFilter = groupFilter !== 'all' && !groups.some(g => groupKey(g) === groupFilter) ? 'all' : groupFilter;
  const needle = search.trim().toLowerCase();
  const shownGroups = groups
    .filter(g => activeFilter === 'all' || groupKey(g) === activeFilter)
    .map(g => ({ ...g, students: needle ? g.students.filter(st => String(st.name || '').toLowerCase().includes(needle)) : g.students }))
    .filter(g => g.students.length > 0);
  const initialOf = (name) => String(name || '?').trim().charAt(0) || '?';
  const kindText = (kind) => ({
    checkin: isRTL ? 'دخول' : 'Check-in',
    checkout: isRTL ? 'خروج' : 'Check-out',
    error: isRTL ? 'غير معروف' : 'Not found',
    warning: isRTL ? 'تنبيه' : 'Notice',
    done: isRTL ? 'تم' : 'Done'
  })[kind] || '';
  const submitManual = (e) => {
    e.preventDefault();
    const code = manualCode.trim();
    if (code.length < 3) return;
    setManualCode('');
    handleScan(code);
  };
  const WHO = isRTL
    ? ['مستفيد', 'متطوع', 'موظف', 'مدرب', 'متدرب جامعي', 'طالب ورشة', 'موهبة', 'الصيفي', 'مساحة عمل', 'استشارة']
    : ['Beneficiary', 'Volunteer', 'Staff', 'Trainer', 'Intern', 'Workshop', 'Mawhba', 'Summer', 'Workspace', 'Consultation'];
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');

  return (
    <div className="as-shell" data-theme={theme} dir={isRTL ? 'rtl' : 'ltr'} role="dialog" aria-modal="true" aria-label={isRTL ? 'محطة الحضور' : 'Attendance station'}>
      <div className="as-aurora" aria-hidden="true" />
      <div className="as-wrap">
        {/* ── Top bar ── */}
        <header className="as-topbar">
          <div className="as-brand">
            <img src="/logo.png" alt="" className="as-brand-logo" />
            <div className="as-brand-text">
              <b>{isRTL ? 'فاب لاب الأحساء' : 'FABLAB Al-Ahsa'}</b>
              <span>{isRTL ? 'محطة الحضور الموحّدة' : 'Unified Attendance Station'}</span>
            </div>
          </div>
          <div className="as-clock" title={clockTime}>
            <span className="as-clock-time" dir="ltr">{hh}<i>:</i>{mm}<small>{ss}</small></span>
            <span className="as-clock-date">{clockDate}</span>
          </div>
          <div className="as-actions">
            <button type="button" className="as-btn" onClick={() => setShowExport(true)} title={isRTL ? 'تنزيل السجل كملف Excel' : 'Download report as Excel'}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></svg>
              <span>{isRTL ? 'تنزيل السجل' : 'Download'}</span>
            </button>
            <button type="button" className="as-btn" onClick={() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))} title={theme === 'dark' ? (isRTL ? 'الوضع الفاتح' : 'Light mode') : (isRTL ? 'الوضع الداكن' : 'Dark mode')}>
              {theme === 'dark'
                ? <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4l1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
                : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>}
              <span>{theme === 'dark' ? (isRTL ? 'فاتح' : 'Light') : (isRTL ? 'داكن' : 'Dark')}</span>
            </button>
            <button type="button" className="as-btn as-btn-danger" onClick={clearToday} disabled={clearingToday} title={isRTL ? 'مسح سجلات اليوم' : "Clear today's logs"}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m-9 0l1 14h8l1-14" /></svg>
              <span>{isRTL ? 'مسح سجلات اليوم' : 'Clear today'}</span>
            </button>
            <button type="button" className="as-btn as-btn-close" onClick={handleClose} aria-label={isRTL ? 'إغلاق المحطة' : 'Close station'} title={isRTL ? 'إغلاق' : 'Close'}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
        </header>

        {/* ── Scanner + today's numbers ── */}
        <section className="as-hero">
          <div className="as-scan">
            <div className="as-scan-visual" aria-hidden="true">
              <span className="as-ring r1" /><span className="as-ring r2" /><span className="as-ring r3" />
              <div className="as-qr">
                <svg viewBox="0 0 48 48">
                  <path d="M6 16V8a2 2 0 0 1 2-2h8M32 6h8a2 2 0 0 1 2 2v8M42 32v8a2 2 0 0 1-2 2h-8M16 42H8a2 2 0 0 1-2-2v-8" className="frame" />
                  <rect x="13" y="13" width="8" height="8" rx="1.5" /><rect x="27" y="13" width="8" height="8" rx="1.5" /><rect x="13" y="27" width="8" height="8" rx="1.5" />
                  <path d="M27 27h3v3h-3zM32 32h3v3h-3zM27 33h2M33 27h2" />
                </svg>
                <span className="as-beam" />
              </div>
            </div>
            <div className="as-scan-text">
              <span className="as-live"><i />{isRTL ? 'مباشر · تحديث تلقائي كل 10 ثوانٍ' : 'Live · auto-refresh every 10s'}</span>
              <h1>{isRTL ? 'جاهز للمسح' : 'Ready to scan'}</h1>
              <p>{isRTL ? 'وجّه الماسح نحو رمز QR على البطاقة — يُصنَّف الحضور تلقائيًا ويظهر الترحيب على الشاشة.' : 'Point the scanner at the QR badge — attendance is categorized automatically.'}</p>
              <form className="as-manual" onSubmit={submitManual}>
                <input value={manualCode} onChange={(e) => setManualCode(e.target.value)} placeholder={isRTL ? 'أو أدخل رقم البطاقة / الهوية يدويًا' : 'Or type the card / ID number'} aria-label={isRTL ? 'إدخال يدوي' : 'Manual entry'} dir="ltr" inputMode="numeric" />
                <button type="submit" disabled={manualCode.trim().length < 3}>{isRTL ? 'تسجيل' : 'Record'}</button>
              </form>
              <div className="as-who" aria-label={isRTL ? 'من يسجّل هنا' : 'Who can scan'}>
                {WHO.map(w => <span key={w}>{w}</span>)}
              </div>
            </div>
          </div>
          <div className="as-kpis">
            <div className="as-kpi inside">
              <span className="as-kpi-label">{isRTL ? 'داخل فاب لاب الآن' : 'Inside now'}</span>
              <b>{insideNow}</b>
              <small>{isRTL ? `من ${totalToday} حضروا اليوم` : `of ${totalToday} today`}</small>
            </div>
            <div className="as-kpi in">
              <span className="as-kpi-label">{isRTL ? 'دخول' : 'Check-ins'}</span>
              <b>{sessionStats.checkins}</b>
              <small>{isRTL ? 'منذ فتح المحطة' : 'this session'}</small>
            </div>
            <div className="as-kpi out">
              <span className="as-kpi-label">{isRTL ? 'خروج' : 'Check-outs'}</span>
              <b>{sessionStats.checkouts}</b>
              <small>{isRTL ? 'منذ فتح المحطة' : 'this session'}</small>
            </div>
            <div className="as-kpi err">
              <span className="as-kpi-label">{isRTL ? 'لم يُتعرَّف عليه' : 'Not found'}</span>
              <b>{sessionStats.errors}</b>
              <small>{isRTL ? 'بطاقات غير مسجلة' : 'unknown cards'}</small>
            </div>
          </div>
        </section>

        {/* ── Recent scans ── */}
        {recentScans.length > 0 && (
          <section className="as-recent" aria-label={isRTL ? 'آخر المسحات' : 'Recent scans'}>
            <h3 className="as-section-title">{isRTL ? 'آخر المسحات' : 'Recent scans'}</h3>
            <div className="as-recent-row">
              {recentScans.slice(0, 10).map((sc, i) => (
                <div key={i} className={`as-recent-card is-${sc.kind}`} style={{ '--recent-color': sc.color }}>
                  <span className="as-avatar">{initialOf(sc.name)}</span>
                  <div className="as-recent-body">
                    <div className="as-recent-name">{sc.name}</div>
                    <div className="as-recent-meta"><span className={`as-tag is-${sc.kind}`}>{kindText(sc.kind)}</span><span>{sc.time || '—'}</span></div>
                    {sc.badge && <div className="as-recent-badge">{sc.badge}</div>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ── Today's attendance ── */}
        <section className="as-today">
          <div className="as-today-head">
            <h3 className="as-section-title">{isRTL ? 'حضور اليوم' : "Today's attendance"} <span className="as-count">{totalToday}</span></h3>
            <input className="as-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={isRTL ? 'ابحث بالاسم…' : 'Search by name…'} aria-label={isRTL ? 'بحث بالاسم' : 'Search by name'} />
          </div>
          {groups.length > 0 && (
            <div className="as-filter" role="tablist" aria-label={isRTL ? 'الفئات' : 'Categories'}>
              <button type="button" role="tab" aria-selected={activeFilter === 'all'} className={activeFilter === 'all' ? 'on' : ''} onClick={() => setGroupFilter('all')}>
                {isRTL ? 'الكل' : 'All'} <b>{totalToday}</b>
              </button>
              {groups.map(g => (
                <button type="button" role="tab" key={groupKey(g)} aria-selected={activeFilter === groupKey(g)} className={activeFilter === groupKey(g) ? 'on' : ''} style={{ '--chip-color': g.color }} onClick={() => setGroupFilter(groupKey(g))}>
                  <i />{categoryIcon(g.category)} {g.course || (isRTL ? 'بدون قسم' : 'Uncategorized')} <b>{g.students.length}</b>
                </button>
              ))}
            </div>
          )}
          {groups.length === 0 ? (
            <div className="as-empty">
              <span aria-hidden="true">🕘</span>
              <b>{isRTL ? 'لا توجد سجلات حضور بعد اليوم' : 'No attendance records yet today'}</b>
              <small>{isRTL ? 'ستظهر هنا كل حالة دخول وخروج فور مسح البطاقة.' : 'Every check-in and check-out appears here as soon as a card is scanned.'}</small>
            </div>
          ) : shownGroups.length === 0 ? (
            <div className="as-empty"><b>{isRTL ? 'لا نتائج مطابقة' : 'No matches'}</b></div>
          ) : (
            <div className="as-groups">
              {shownGroups.map(g => {
                const inside = g.students.filter(st => st.status !== 'checked_out').length;
                return (
                  <div key={groupKey(g)} className="as-group" style={{ '--group-color': g.color }}>
                    <div className="as-group-header">
                      <span className="as-group-name">{categoryIcon(g.category)} {g.course || (isRTL ? 'بدون قسم' : 'Uncategorized')}</span>
                      <span className="as-group-count" title={isRTL ? 'داخل / الإجمالي' : 'inside / total'}>{inside}<small>/{g.students.length}</small></span>
                    </div>
                    <div className="as-group-body">
                      {g.students.map(st => {
                        const isOut = st.status === 'checked_out';
                        return (
                          <div key={`${g.category}-${st.attendanceId}`} className={`as-row ${isOut ? 'is-out' : 'is-in'}`}>
                            <span className="as-avatar sm">{initialOf(st.name)}</span>
                            <span className="as-row-name">
                              {st.name}
                              {st.note && <span className="as-row-note">{st.note}</span>}
                            </span>
                            <span className="as-row-times" dir="ltr">
                              <span title={isRTL ? 'دخول' : 'In'}>↓ <b>{fmtTime(st.checkInAt)}</b></span>
                              {st.checkOutAt && <span title={isRTL ? 'خروج' : 'Out'}>↑ <b>{fmtTime(st.checkOutAt)}</b></span>}
                            </span>
                            <span className={`as-row-badge ${isOut ? 'is-out' : 'is-in'}`}>{isOut ? (isRTL ? 'خرج' : 'Out') : (isRTL ? 'داخل' : 'In')}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Range-based export modal */}
      {showExport && (
        <div className="as-popup-overlay" onClick={() => !exporting && setShowExport(false)}>
          <div className="as-popup as-export" style={{ '--popup-color': '#2A4F7C' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="as-export-h">
            <div className="as-popup-icon">📥</div>
            <div className="as-popup-label" id="as-export-h">{isRTL ? 'تنزيل سجل الحضور' : 'Download attendance report'}</div>
            <p className="as-export-note">
              {isRTL
                ? 'يُصدَّر كل سجل حضور خلال الفترة المحددة (مستفيدون · متطوعون · موظفون · مدربون · طلاب ورش · الصيفي · موهبة · تدريب جامعي) في ملف Excel واحد.'
                : 'Exports every attendance record within the range as one Excel file.'}
            </p>
            <div className="as-export-dates">
              <label><span>{isRTL ? 'من تاريخ' : 'From'}</span>
                <input type="date" value={exportFrom} max={exportTo || undefined} onChange={(e) => setExportFrom(e.target.value)} />
              </label>
              <label><span>{isRTL ? 'إلى تاريخ' : 'To'}</span>
                <input type="date" value={exportTo} min={exportFrom || undefined} onChange={(e) => setExportTo(e.target.value)} />
              </label>
            </div>
            <div className="as-export-presets">
              {[
                { label: isRTL ? 'اليوم' : 'Today', days: 0 },
                { label: isRTL ? 'آخر 7 أيام' : 'Last 7 days', days: 7 },
                { label: isRTL ? 'آخر 30 يومًا' : 'Last 30 days', days: 30 },
                { label: isRTL ? 'آخر 90 يومًا' : 'Last 90 days', days: 90 }
              ].map(p => (
                <button type="button" key={p.label} onClick={() => {
                  const t = new Date();
                  const f = new Date(t.getTime() - p.days * 24 * 60 * 60 * 1000);
                  setExportTo(t.toISOString().slice(0, 10));
                  setExportFrom(f.toISOString().slice(0, 10));
                }}>{p.label}</button>
              ))}
            </div>
            <div className="as-export-actions">
              <button type="button" className="as-btn" onClick={() => setShowExport(false)} disabled={exporting}>{isRTL ? 'إلغاء' : 'Cancel'}</button>
              <button type="button" className="as-btn as-btn-primary" onClick={downloadReport} disabled={exporting}>{exporting ? '…' : (isRTL ? 'تنزيل' : 'Download')}</button>
            </div>
          </div>
        </div>
      )}

      {/* Full-screen scan popup */}
      {scanPopup && (
        <div className="as-popup-overlay" onClick={() => setScanPopup(null)}>
          <div className={`as-popup is-${scanPopup.kind}`} style={{ '--popup-color': scanPopup.color || '#28B070' }} onClick={(e) => e.stopPropagation()} role="status" aria-live="assertive">
            <div className="as-popup-icon">{scanIcon(scanPopup.kind)}</div>
            <div className="as-popup-label">{scanPopup.label}</div>
            <div className="as-popup-name">{scanPopup.name}</div>
            {scanPopup.badge && <div className="as-popup-badge">{scanPopup.badge}</div>}
            {scanPopup.detail && (
              <div className={`as-popup-detail${scanPopup.detailWarn ? ' is-warn' : ''}`}>{scanPopup.detail}</div>
            )}
            {scanPopup.time && <div className="as-popup-time" dir="ltr">{scanPopup.time}</div>}
            <div className="as-popup-fadebar">
              <div style={scanPopup.holdMs ? { animationDuration: `${scanPopup.holdMs}ms` } : undefined} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default UnifiedAttendancePage;
