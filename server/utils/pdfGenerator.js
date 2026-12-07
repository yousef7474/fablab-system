const puppeteer = require('puppeteer-core');

const fs = require('fs');
const { execSync } = require('child_process');

// Find chromium - prefer system install over npm package
let chromiumPath;
try {
  chromiumPath = execSync('which chromium || which chromium-browser || which google-chrome 2>/dev/null').toString().trim();
} catch {}
if (!chromiumPath) {
  const paths = ['/snap/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/chromium', '/usr/bin/google-chrome'];
  chromiumPath = paths.find(p => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; } });
}
if (!chromiumPath) {
  try { chromiumPath = require('chromium').path; } catch {}
}
// Local development on Windows / macOS: the installed Chrome.
if (!chromiumPath || !fs.existsSync(chromiumPath)) {
  const local = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  chromiumPath = local.find(p => fs.existsSync(p)) || chromiumPath;
}

console.log('PDF Generator: Chromium path =', chromiumPath);

const BASE_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--disable-gpu',
  '--disable-extensions'
];
// Reduce memory footprint on the 2GB droplet — many small reports with
// lots of embedded images can otherwise OOM. Chromium's single-process
// mode is unsupported though, and some (auto-updated snap) versions crash
// in it, so a failed attempt is retried once in the normal mode.
const LOW_MEMORY_ARGS = ['--single-process', '--no-zygote'];

const generatePdfFromHtml = async (html, options = {}) => {
  if (!chromiumPath) throw new Error('Chromium not found');
  try {
    return await _render(html, options, [...BASE_ARGS, ...LOW_MEMORY_ARGS]);
  } catch (err) {
    console.error('PDF Generator: low-memory mode failed, retrying normally:', err.message);
    return _render(html, options, BASE_ARGS);
  }
};

const _render = async (html, options, args) => {
  const browser = await puppeteer.launch({
    executablePath: chromiumPath,
    headless: 'new',
    args
  });

  try {
    const page = await browser.newPage();
    // 'load' waits for every subresource — but our HTML is fully
    // self-contained (all images are inline data URIs), so
    // 'domcontentloaded' is enough and much faster.
    await page.setContent(html, {
      waitUntil: 'domcontentloaded',
      timeout: options.timeout || 60000
    });
    // Web fonts (Arabic) must be in before printing, else the PDF falls
    // back to a system font; never wait more than a few seconds for them.
    await Promise.race([
      page.evaluate(() => document.fonts && document.fonts.ready.then(() => true)).catch(() => {}),
      new Promise(r => setTimeout(r, 6000))
    ]);
    // Brief settle time for fonts / large inline images to decode.
    await new Promise(r => setTimeout(r, 800));

    const pdfData = await page.pdf({
      format: options.format || 'A4',
      landscape: options.landscape !== undefined ? options.landscape : true,
      printBackground: true,
      preferCSSPageSize: true,
      margin: options.margin || { top: 0, right: 0, bottom: 0, left: 0 },
      timeout: options.timeout || 60000
    });

    // Ensure it's a proper Buffer
    return Buffer.from(pdfData);
  } finally {
    await browser.close();
  }
};

module.exports = { generatePdfFromHtml };
