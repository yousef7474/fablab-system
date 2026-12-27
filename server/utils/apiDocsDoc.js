/**
 * «دليل واجهة البيانات (API)» — the integration guide for the partner
 * platform's developers: auth, endpoints, the incremental sync recipe,
 * pagination, examples, errors, data protection, and every dataset with its
 * fields (generated from the models). HTML for print, or PDF.
 */
const { doc } = require('./projectFileDoc');
const { FILE_OMITTED } = require('./externalData');

const { shell, band, foot, esc } = doc;
const int = (v) => Number(v || 0).toLocaleString('en-US');

const EXTRA = `<style>
  pre.code,code{font-variant-ligatures:none;font-feature-settings:'liga' 0,'calt' 0}
  pre.code{direction:ltr;text-align:left;background:#0f172a;color:#e2e8f0;border-radius:8px;padding:10px 12px;font:12px/1.55 'JetBrains Mono',Consolas,monospace;white-space:pre-wrap;word-break:break-word;margin:6px 0 10px}
  code{direction:ltr;unicode-bidi:embed;font:12px 'JetBrains Mono',Consolas,monospace;background:#f1f5f9;border-radius:4px;padding:0 4px;color:#0f172a}
  ol.recipe{margin:6px 0 4px;padding-inline-start:22px} ol.recipe li{margin-bottom:5px}
  td.fields{font:10.5px/1.6 'JetBrains Mono',Consolas,monospace;direction:ltr;text-align:left;color:#334155;word-break:break-word}
  td.nm{font:11.5px 'JetBrains Mono',Consolas,monospace;direction:ltr;text-align:left;white-space:nowrap}
  tr.priv td{background:#fffbeb}
  @media print{pre.code{-webkit-print-color-adjust:exact;print-color-adjust:exact;font-size:10.5px}tr.priv td{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style>`;

const renderApiDocs = ({ baseUrl, list, generatedAt = new Date() }) => {
  const title = 'دليل واجهة البيانات (API) — للقراءة فقط';
  const day = generatedAt.toISOString().slice(0, 10);
  const pub = list.filter(d => !d.private);
  const priv = list.filter(d => d.private);
  const sample = list.find(d => d.name === 'registrations') || list[0];
  const example = `curl -H "X-API-Key: $FABLAB_API_KEY" \\
  "${baseUrl}/datasets/${sample ? sample.name : 'registrations'}?limit=200&updatedSince=2026-12-01T00:00:00Z"`;
  const js = `// Node.js 18+ (server-side only — never ship the key to a browser or an app)
const BASE = '${baseUrl}';
const headers = { 'X-API-Key': process.env.FABLAB_API_KEY };

async function pull(dataset, updatedSince) {
  let url = \`\${BASE}/datasets/\${dataset}?limit=1000\` +
    (updatedSince ? \`&updatedSince=\${encodeURIComponent(updatedSince)}\` : '');
  let until = null;
  while (url) {
    const res = await fetch(url.startsWith('http') ? url : new URL(url, BASE).href, { headers });
    if (res.status === 429) {                 // rate limit: wait, then retry
      const wait = 1000 * (+res.headers.get('Retry-After') || 5);
      await new Promise(r => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) throw new Error((await res.json()).message);
    const page = await res.json();
    until = page.until;
    await save(dataset, page.data);          // upsert by primary key
    url = page.next;                          // null on the last page
  }
  return until;                               // store it: next run's updatedSince
}`;
  const py = `import os, requests
BASE = "${baseUrl}"
H = {"X-API-Key": os.environ["FABLAB_API_KEY"]}
r = requests.get(f"{BASE}/datasets", headers=H, timeout=60)
for d in r.json()["datasets"]:
    print(d["name"], d["count"], d["syncField"])`;
  const resp = `{
  "dataset": "registrations",
  "page": 1, "limit": 200, "total": 1240, "pages": 7, "hasMore": true,
  "syncField": "updatedAt",
  "updatedSince": null,
  "until": "2027-01-04T09:12:30.000Z",
  "next": "/api/v1/external/datasets/registrations?page=2&limit=200&until=2027-01-04T09%3A12%3A30.000Z",
  "data": [ { "id": "…", "fullName": "…", "createdAt": "…", "updatedAt": "…" } ]
}`;

  const page1 = `<section class="page">
    ${band({ title, sub: 'دليل الربط للمنصة الشريكة — قراءة كل بيانات منصة فاب لاب الأحساء', meta: `API v1<br>${esc(day)}<br>${list.length} datasets` })}
    <div class="body">
      <h2>نظرة عامة</h2>
      <table class="kv">
        <tr><th>الرابط الأساسي</th><td><code>${esc(baseUrl)}</code></td></tr>
        <tr><th>المصادقة</th><td>المفتاح في الترويسة <code>X-API-Key: &lt;key&gt;</code> (أو <code>Authorization: Bearer &lt;key&gt;</code>). يُسلَّم المفتاح من مدير فاب لاب مرة واحدة.</td></tr>
        <tr><th>الصلاحية</th><td>قراءة فقط — طلبات <code>GET</code> فقط؛ أي طريقة أخرى تُرفض (405).</td></tr>
        <tr><th>الصيغة</th><td>JSON بترميز UTF-8. التواريخ بصيغة ISO 8601 بتوقيت UTC (الرياض = UTC+3).</td></tr>
        <tr><th>حد الطلبات</th><td>لكل مفتاح حد في الدقيقة (الافتراضي 120). الترويسات <code>X-RateLimit-Limit / Remaining / Reset</code>، وعند التجاوز 429 مع <code>Retry-After</code>.</td></tr>
        <tr><th>المجموعات</th><td>${int(pub.length)} مجموعة بيانات${priv.length ? ` + ${int(priv.length)} للمراسلات الداخلية (لا تُتاح إلا إذا فعّلها المدير للمفتاح)` : ''} — تُبنى تلقائيًا من جداول المنصة، فأي جدول جديد يظهر في الواجهة.</td></tr>
      </table>

      <h2>المسارات</h2>
      <table class="grid">
        <tr><th>المسار</th><th>الوصف</th></tr>
        <tr><td class="nm">GET /</td><td>معلومات الواجهة والمفتاح.</td></tr>
        <tr><td class="nm">GET /datasets</td><td>المجموعات المتاحة للمفتاح: الحقول وأنواعها والمفتاح الأساسي وعدد السجلات وحقل المزامنة.</td></tr>
        <tr><td class="nm">GET /datasets/{name}</td><td>سجلات المجموعة مرتبة بـ updatedAt ثم المفتاح الأساسي — مع الترقيم والتحديث التدريجي.</td></tr>
        <tr><td class="nm">GET /datasets/{name}/ids</td><td>كل المفاتيح الأساسية الحالية (حتى 10,000 في الصفحة) — لمعرفة السجلات المحذوفة.</td></tr>
        <tr><td class="nm">GET /datasets/{name}/{id}</td><td>سجل واحد بمفتاحه الأساسي.</td></tr>
        <tr><td class="nm">GET /changes?since=ISO</td><td>أي المجموعات تغيّرت منذ لحظة معيّنة، وعدد التغييرات في كل منها.</td></tr>
        <tr><td class="nm">GET /openapi.json</td><td>وصف OpenAPI 3 كامل (يُولّد تلقائيًا) — يمكن استيراده في Postman أو مولّدات الأكواد.</td></tr>
      </table>

      <h2>المعاملات</h2>
      <table class="grid">
        <tr><th>المعامل</th><th>الوصف</th></tr>
        <tr><td class="nm">page, limit</td><td>رقم الصفحة (من 1) وحجمها (الافتراضي 200، الأقصى 1000). الاستجابة تحمل <code>total</code> و<code>pages</code> و<code>hasMore</code> ورابط <code>next</code> جاهزًا.</td></tr>
        <tr><td class="nm">updatedSince</td><td>السجلات التي أُنشئت أو عُدّلت بعد هذه اللحظة (غير شاملة).</td></tr>
        <tr><td class="nm">until</td><td>الحد الأعلى (شامل) — الافتراضي الآن. رابط <code>next</code> يثبّته على قيمة الصفحة الأولى فتبقى الصفحات متسقة أثناء القراءة.</td></tr>
        <tr><td class="nm">fields</td><td>حقول محددة مفصولة بفاصلة (المفتاح الأساسي يُضاف دائمًا).</td></tr>
      </table>

      <h2>المزامنة الذكية</h2>
      <ol class="recipe">
        <li><b>أول مرة:</b> اقرأ كل مجموعة كاملة بتتبع <code>next</code> حتى يصبح <code>null</code>، واحفظ قيمة <code>until</code> من الاستجابة.</li>
        <li><b>كل دورة بعدها:</b> اطلب <code>GET /changes?since=&lt;previousUntil&gt;</code> (قيمة until المحفوظة من الدورة السابقة) لمعرفة المجموعات المتغيرة فقط، ثم اقرأ كلًا منها بـ <code>updatedSince=&lt;previousUntil&gt;</code>، وأدرج/حدّث السجلات بمفتاحها الأساسي، واحفظ until الجديدة.</li>
        <li><b>الحذف:</b> بين حين وآخر قارن <code>/datasets/{name}/ids</code> بما لديك واحذف ما لم يعد موجودًا.</li>
        <li>المجموعات التي بلا طوابع زمنية (<code>incremental: false</code>) تُقرأ كاملة في كل مرة.</li>
      </ol>

      <h2>مثال الاستجابة</h2>
      <pre class="code">${esc(resp)}</pre>
      ${foot(title)}
    </div>
  </section>`;

  const page2 = `<section class="page">
    <div class="body">
      <h2>أمثلة</h2>
      <pre class="code">${esc(example)}</pre>
      <pre class="code">${esc(js)}</pre>
      <pre class="code">${esc(py)}</pre>

      <h2>الأخطاء</h2>
      <table class="grid">
        <tr><th>الحالة</th><th>error</th><th>المعنى</th></tr>
        <tr><td class="nm">400</td><td class="nm">bad_date · unknown_fields · not_incremental</td><td>معامل غير صحيح.</td></tr>
        <tr><td class="nm">401</td><td class="nm">missing_api_key · invalid_api_key · key_disabled · key_expired</td><td>المفتاح مفقود أو غير صحيح أو موقوف أو منتهٍ.</td></tr>
        <tr><td class="nm">403</td><td class="nm">ip_not_allowed</td><td>العنوان غير مسموح لهذا المفتاح (عند تحديد عناوين IP).</td></tr>
        <tr><td class="nm">404</td><td class="nm">unknown_dataset · not_found</td><td>مجموعة خارج صلاحية المفتاح، أو سجل غير موجود.</td></tr>
        <tr><td class="nm">405</td><td class="nm">read_only</td><td>الواجهة للقراءة فقط.</td></tr>
        <tr><td class="nm">429</td><td class="nm">rate_limited · too_many_failures</td><td>تجاوز حد الطلبات — انتظر <code>Retry-After</code> ثانية.</td></tr>
      </table>
      <p class="note">كل خطأ يعود بالشكل <code>{"error","message","messageAr"}</code>.</p>

      <h2>حماية البيانات</h2>
      <ul>
        <li>لا تُعاد أبدًا: كلمات المرور، الرموز (tokens) والأسرار، اشتراكات الإشعارات، جدول الإعدادات، ومحتوى الملفات (BLOB). الملفات المحفوظة داخل الحقول تظهر بالقيمة <code>${esc(FILE_OMITTED)}</code> وتبقى بياناتها الوصفية (الاسم والنوع والحجم).</li>
        <li>المراسلات الداخلية (المحادثات ومراسلة الموظفين ورسائل المدير الأعلى ومهام المدير وتقييمات الموظفين) لا تُتاح إلا إذا فعّلها المدير للمفتاح.</li>
        <li>يمكن للمدير إخفاء أرقام الهوية الوطنية (تظهر آخر 4 أرقام فقط)، وتحديد عناوين IP المسموحة، وتاريخ انتهاء، وإيقاف المفتاح أو تجديده في أي وقت.</li>
        <li>كل طلب يُسجَّل (الوقت، المسار، الحالة، عدد السجلات، العنوان) ويظهر في لوحة المدير.</li>
        <li>احفظ المفتاح في متغير بيئة على الخادم فقط — لا تضعه في متصفح أو تطبيق جوال أو مستودع أكواد.</li>
      </ul>
      ${foot(title)}
    </div>
  </section>`;

  const rows = list.map((d, i) => `<tr class="${d.private ? 'priv' : ''}">
      <td class="c">${i + 1}</td>
      <td class="nm">${esc(d.name)}</td>
      <td>${esc(d.label)}${d.private ? ' <span class="tag wait">مراسلات داخلية</span>' : ''}</td>
      <td class="n">${d.count == null ? '—' : int(d.count)}</td>
      <td class="nm">${d.syncField ? esc(d.syncField) : '<span class="nil">كاملة</span>'}</td>
      <td class="fields">${esc(d.fields.map(f => f.name).join(', '))}</td>
    </tr>`).join('');
  const page3 = `<section class="page">
    <div class="body">
      <h2>مجموعات البيانات <small>${int(list.length)} مجموعة — الحقول كما تعود في الواجهة</small></h2>
      <table class="grid">
        <thead><tr><th>#</th><th>name</th><th>الوصف</th><th>السجلات</th><th>المزامنة</th><th>الحقول</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${foot(title)}
    </div>
  </section>`;

  return shell(title, [page1, page2, page3]).replace('</head>', `${EXTRA}</head>`);
};

module.exports = { renderApiDocs };
