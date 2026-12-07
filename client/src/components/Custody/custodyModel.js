// «العهد» — labels and helpers shared by the custody board, editor and
// view. Mirrors server/utils/custodyDoc.js.

export const OWNERSHIP = {
  personal: {
    label: 'عهدة شخصية مُدخلة', short: 'ملك المستفيد', icon: '🎒',
    hint: 'أدوات أو أجهزة أو منتجات يملكها المستفيد وأدخلها معه إلى فاب لاب أو إلى مساحة العمل.',
    entry: 'الدخول', exit: 'الخروج', entryDate: 'تاريخ الدخول', exitDate: 'تاريخ الخروج', expected: 'التاريخ المتوقع للخروج',
    approveEntry: 'اعتماد الدخول', approveExit: 'اعتماد الخروج', requestExit: 'تسجيل خروج القطع', recipient: 'من استلمها عند الخروج'
  },
  fablab: {
    label: 'عهدة فاب لاب مُسلّمة', short: 'ملك فاب لاب', icon: '🏷',
    hint: 'أدوات أو قطع أو أجهزة يملكها فاب لاب وسُلّمت إلى المستفيد، وتُعاد بعد الاستخدام.',
    entry: 'التسليم', exit: 'الإرجاع', entryDate: 'تاريخ التسليم', exitDate: 'تاريخ الإرجاع', expected: 'التاريخ المتوقع للإرجاع',
    approveEntry: 'اعتماد التسليم', approveExit: 'اعتماد الإرجاع', requestExit: 'تسجيل إرجاع القطع', recipient: 'من أعادها'
  }
};

const STATUS = {
  personal: {
    entry_pending: ['بانتظار اعتماد الدخول', 'amber'], active: ['داخل فاب لاب', 'cyan'], rejected: ['رُفض الدخول', 'red'],
    exit_pending: ['بانتظار اعتماد الخروج', 'amber'], closed: ['خرجت مع صاحبها', 'mint']
  },
  fablab: {
    entry_pending: ['بانتظار اعتماد التسليم', 'amber'], active: ['لدى المستفيد', 'violet'], rejected: ['رُفض التسليم', 'red'],
    exit_pending: ['بانتظار اعتماد الإرجاع', 'amber'], closed: ['أُعيدت لفاب لاب', 'mint']
  }
};
export const statusOf = (r) => {
  const [label, tone] = (STATUS[r.ownership] || STATUS.personal)[r.status] || [r.status, 'muted'];
  return { label, tone };
};

export const CATEGORIES = [
  ['tool', 'أداة'], ['device', 'جهاز'], ['machine', 'آلة'], ['product', 'منتج'], ['part', 'قطعة'], ['material', 'خامة'], ['other', 'أخرى']
];
export const CONDITIONS = [['new', 'جديدة'], ['good', 'سليمة'], ['used', 'مستعملة'], ['damaged', 'بها تلف']];
export const B_TYPES = [
  ['Beneficiary', 'مستفيد'], ['Talented', 'موهوب'], ['Visitor', 'زائر'], ['Entity', 'جهة'], ['Volunteer', 'متطوع'], ['Trainee', 'متدرب'], ['Other', 'أخرى']
];
export const label = (list, v) => (list.find(x => x[0] === v) || [null, v || ''])[1];

export const ROLE = { admin: 'الإدارة', manager: 'المدير', pm: 'مسؤول إدارة المشاريع', beneficiary: 'المستفيد' };
export const EVENT = {
  created: 'سجّل العهدة',
  declared: 'ذكرها عند حجز مساحة العمل',
  edited: 'عدّل البيانات',
  resubmitted: 'عدّلها وأعاد إرسالها للاعتماد',
  entry_approved: 'اعتمد',
  entry_rejected: 'رفض',
  exit_requested: 'سجّل',
  exit_edited: 'عدّل بيانات',
  exit_cancelled: 'ألغى طلب',
  exit_approved: 'اعتمد',
  exit_rejected: 'رفض'
};
export const eventText = (e, o) => {
  const base = EVENT[e.type] || e.type;
  if (e.type.startsWith('entry_')) return `${base} ${o.entry}`;
  if (e.type.startsWith('exit_')) return `${base} ${o.exit}`;
  return base;
};

export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(5))).map(b => b.toString(16).padStart(2, '0')).join('');
export const blankItem = () => ({ key: newKey(), name: '', category: 'tool', quantity: 1, brand: '', serial: '', condition: 'good', notes: '' });

export const todayYmd = () => {
  const d = new Date(Date.now() + 3 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
};
export const fmtDay = (d) => {
  if (!d) return '—';
  const x = new Date(String(d).length <= 10 ? `${d}T12:00:00` : d);
  if (Number.isNaN(x.getTime())) return String(d);
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' }).format(x);
};
export const fmtWhen = (d) => {
  if (!d) return '';
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return '';
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(x);
};

export const isOverdue = (r) => r.status === 'active' && r.expectedExitDate && r.expectedExitDate < todayYmd();
export const itemCount = (r) => (r.items || []).reduce((a, i) => a + (Number(i.quantity) || 1), 0);
export const personKey = (r) => r.userId || (r.beneficiary?.nationalId ? `id:${r.beneficiary.nationalId}` : `n:${r.beneficiaryName}`);
export const searchText = (r) => [
  r.recordNumber, r.beneficiaryName, r.beneficiary?.nationalId, r.beneficiary?.phone, r.beneficiary?.email, r.userId,
  r.workspaceNumber, r.location, ...(r.items || []).flatMap(i => [i.name, i.serial, i.brand])
].filter(Boolean).join(' ').toLowerCase();

// API paths under the board's base: '/custody' (admin page) or
// '/custody/pm' (project manager).
export const routes = (base) => ({
  list: base,
  one: (id) => `${base}/${id}`,
  users: `${base}/lookup/users`,
  workspaces: `${base}/lookup/workspaces`,
  file: (fileId) => `${base}/files/${fileId}`,
  upload: (id) => `${base}/${id}/files`,
  removeFile: (id, fileId) => `${base}/${id}/files/${fileId}`,
  document: (id) => `${base}/${id}/document`,
  pdf: (id) => `${base}/${id}/pdf`,
  bundle: `${base}/pdf`,
  exit: (id) => `${base}/${id}/exit`,
  cancelExit: (id) => `${base}/${id}/exit/cancel`,
  decide: (id) => `${base}/${id}/decide`
});

// Downloads a server-made PDF (GET, or POST with a body).
export const downloadPdf = async (api, url, name, body) => {
  const res = body
    ? await api.post(url, body, { responseType: 'blob', timeout: 180000 })
    : await api.get(url, { responseType: 'blob', timeout: 180000 });
  const href = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = href;
  a.download = name.endsWith('.pdf') ? name : `${name}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 8000);
};
// Error text from a blob response (PDF requests).
export const blobError = async (err, fallback) => {
  try {
    const t = await err?.response?.data?.text?.();
    const j = JSON.parse(t || '{}');
    return j.messageAr || j.message || fallback;
  } catch { return fallback; }
};

export const uploadPhoto = async (api, R, id, file, stage, itemKey) => {
  const { data } = await api.post(R.upload(id), file, {
    params: { stage, ...(itemKey ? { itemKey } : {}) },
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name || 'photo.jpg'),
      'X-File-Type': file.type || 'image/jpeg'
    },
    maxBodyLength: Infinity,
    maxContentLength: Infinity
  });
  return data.file;
};
