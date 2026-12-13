import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const logDir = path.join(root, 'build-output');
const logPath = path.join(logDir, 'web-smoke.log');
const chromePath =
  process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const ROUTES = [
  { name: 'home', urlPath: '/' },
  { name: 'login', urlPath: '/login' },
  { name: 'privacy', urlPath: '/legal/privacy' },
  { name: 'terms', urlPath: '/legal/terms' },
  { name: 'copyright', urlPath: '/legal/copyright' },
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.wasm': 'application/wasm',
};

const FATAL_CONSOLE_PATTERNS = [
  /Uncaught/i,
  /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|EvalError|URIError)\b/,
  /Invariant Violation/i,
  /is not a function/i,
  /Cannot read propert/i,
  /Failed to load resource/i,
  /net::ERR_/i,
  /Maximum update depth exceeded/i,
  /Unable to resolve module/i,
  /Unhandled (?:Runtime )?(?:Error|Promise|Rejection)/i,
  /Application error/i,
];

const ROOT_ERROR_TEXT_PATTERNS = [
  /Unhandled Runtime Error/i,
  /Application error/i,
  /Invariant Violation/i,
  /Unable to resolve module/i,
  /Uncaught (?:Error|TypeError|ReferenceError)/i,
];

const OVERLAY_PATTERN =
  /(?:id|class|data-[a-zA-Z-]+)="[^"]*(?:error-overlay|expo-error|redbox|logbox)[^"]*"/i;

function failSetup(message) {
  console.error(`[smoke:web] ${message}`);
  process.exit(2);
}

if (!existsSync(path.join(distDir, 'index.html'))) {
  failSetup('dist/index.html is missing. Run `npm run export:web` first.');
}
if (!existsSync(chromePath)) {
  failSetup(
    `Chrome not found at "${chromePath}". Set CHROME_PATH to the Chrome executable and retry.`,
  );
}

function resolveStaticFile(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const relative = decoded.replace(/^\/+/, '');
  const base = path.resolve(distDir, relative);
  if (base !== distDir && !base.startsWith(distDir + path.sep)) return null;

  const candidates = decoded.endsWith('/')
    ? [path.join(base, 'index.html')]
    : [base, `${base}.html`, path.join(base, 'index.html')];

  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      continue;
    }
  }
  return null;
}

let activeRequestLog = [];

const server = createServer((req, res) => {
  let pathname = '/';
  try {
    pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
  } catch {
    pathname = '/';
  }

  const filePath = resolveStaticFile(pathname);
  if (!filePath) {
    activeRequestLog.push({ path: pathname, status: 404, bytes: 0, type: 'not-found' });
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  try {
    const body = readFileSync(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME_TYPES[ext] || 'application/octet-stream';
    activeRequestLog.push({ path: pathname, status: 200, bytes: body.length, type });
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    res.end(body);
  } catch (error) {
    activeRequestLog.push({ path: pathname, status: 500, bytes: 0, type: 'error' });
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Read error: ${error instanceof Error ? error.message : String(error)}`);
  }
});

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function stripTags(value) {
  return value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
}

function extractTitle(html) {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? decodeEntities(match[1]).trim() : '';
}

function extractRootHtml(html) {
  const idIndex = html.search(/<div\b[^>]*\bid="root"/i);
  if (idIndex === -1) return null;

  const openEnd = html.indexOf('>', idIndex);
  if (openEnd === -1) return null;

  let depth = 1;
  let cursor = openEnd + 1;
  while (depth > 0 && cursor < html.length) {
    const nextOpen = html.indexOf('<div', cursor);
    const nextClose = html.indexOf('</div>', cursor);
    if (nextClose === -1) break;
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth += 1;
      cursor = nextOpen + 4;
    } else {
      depth -= 1;
      cursor = nextClose + 6;
    }
  }
  return depth === 0 ? html.slice(openEnd + 1, cursor - 6) : html.slice(openEnd + 1);
}

function parseConsoleLines(stderr) {
  const entries = [];
  for (const line of stderr.split(/\r?\n/)) {
    const match = line.match(/:(INFO|WARNING|ERROR):CONSOLE(?::\d+)?\]\s*(.*)$/);
    if (!match) continue;
    const raw = match[2];
    const quoted = raw.match(/^"([\s\S]*)",\s*source:/);
    entries.push({ severity: match[1], message: (quoted ? quoted[1] : raw).trim() });
  }
  return entries;
}

function classifyConsoleEntry(entry) {
  if (entry.severity === 'ERROR') return true;
  return FATAL_CONSOLE_PATTERNS.some((pattern) => pattern.test(entry.message));
}

function isAssetFailure(request) {
  if (request.status < 400) return false;
  if (request.path.startsWith('/.well-known/')) return false;
  return /\.(?:js|mjs|css)$/i.test(request.path);
}

function isImportant404(request) {
  if (request.status !== 404) return false;
  if (request.path.startsWith('/.well-known/')) return false;
  return !/\.(?:ico|png|jpe?g|gif|webp|svg|woff2?|ttf|otf|map)$/i.test(request.path);
}

async function launchChrome(url, profileDir) {
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-default-apps',
    '--metrics-recording-only',
    '--mute-audio',
    '--hide-scrollbars',
    '--window-size=1280,900',
    `--user-data-dir=${profileDir}`,
    '--virtual-time-budget=8000',
    '--dump-dom',
    '--enable-logging=stderr',
    '--log-level=0',
    url,
  ];

  try {
    const result = await execFileAsync(chromePath, args, {
      timeout: 120_000,
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
      encoding: 'utf8',
    });
    return { stdout: result.stdout || '', stderr: result.stderr || '', ok: true, error: '' };
  } catch (error) {
    const killed = Boolean(error.killed);
    return {
      stdout: error.stdout || '',
      stderr: error.stderr || '',
      ok: false,
      error: killed
        ? 'Chrome timed out or was killed before dumping the DOM'
        : `Chrome exited with code ${error.code ?? 'unknown'}: ${error.message}`,
    };
  }
}

async function runRoute(route, baseUrl, profileRoot) {
  const url = `${baseUrl}${route.urlPath}`;
  const profileDir = mkdtempSync(path.join(profileRoot, 'profile-'));
  activeRequestLog = [];

  const chrome = await launchChrome(url, profileDir);
  const requests = activeRequestLog.slice();
  const routeRequest = requests.find((request) => request.path === route.urlPath);

  const dom = chrome.stdout;
  const title = extractTitle(dom);
  const rootHtml = extractRootHtml(dom);
  const rootWithoutComments = (rootHtml || '').replace(/<!--[\s\S]*?-->/g, '');
  const rootElements = (rootWithoutComments.match(/<[a-zA-Z][^>]*>/g) || []).length;
  const rootText = decodeEntities(stripTags(rootWithoutComments)).replace(/\s+/g, ' ').trim();
  const rootTextLength = rootText.length;
  const mounted = rootElements > 1 || rootTextLength > 0;
  const overlayDetected = OVERLAY_PATTERN.test(dom);
  const rootErrorText = ROOT_ERROR_TEXT_PATTERNS.find((pattern) => pattern.test(rootText));

  const consoleEntries = parseConsoleLines(chrome.stderr);
  const fatalConsole = consoleEntries.filter(classifyConsoleEntry);
  const failedAssets = requests.filter(isAssetFailure);
  const important404s = requests.filter(isImportant404);

  const failures = [];
  if (!chrome.ok) failures.push(chrome.error);
  if (!routeRequest) failures.push('Route request was never observed by the static server');
  else if (routeRequest.status !== 200) failures.push(`HTTP ${routeRequest.status}`);
  if (!rootHtml) failures.push('#root element missing from DOM');
  else if (!mounted) failures.push('Blank #root (React did not mount)');
  if (overlayDetected) failures.push('Error overlay detected in DOM');
  if (rootErrorText) failures.push(`Runtime error text in #root: ${rootErrorText}`);
  if (failedAssets.length > 0) {
    failures.push(
      `Failed JS/CSS assets: ${failedAssets.map((request) => `${request.path} (${request.status})`).join(', ')}`,
    );
  }
  for (const entry of fatalConsole) {
    failures.push(`Console error: ${entry.message}`);
  }
  for (const request of important404s) {
    if (!failures.some((failure) => failure.includes(`HTTP 404`))) {
      failures.push(`404: ${request.path}`);
    }
  }

  const warnings = requests
    .filter((request) => {
      if (request.status < 400) return false;
      if (request.path.startsWith('/.well-known/')) return false;
      if (isAssetFailure(request) || isImportant404(request)) return false;
      return true;
    })
    .map((request) => `${request.status} ${request.path}`);

  return {
    route,
    url,
    status: routeRequest ? routeRequest.status : 0,
    title,
    rootElements,
    rootTextLength,
    rootTextSample: rootText.slice(0, 200),
    mounted,
    overlayDetected,
    consoleEntries,
    fatalConsole,
    requests,
    warnings,
    failures: [...new Set(failures)],
    chromeError: chrome.ok ? '' : chrome.error,
    chromeExitOk: chrome.ok,
  };
}

function formatRow(values, widths) {
  return values
    .map((value, index) => String(value).padEnd(widths[index]))
    .join(' | ')
    .trimEnd();
}

function buildLog(results, baseUrl, startedAt) {
  const lines = [];
  lines.push('Web smoke test');
  lines.push(`Started: ${startedAt}`);
  lines.push(`Finished: ${new Date().toISOString()}`);
  lines.push(`Root: ${root}`);
  lines.push(`Dist: ${distDir}`);
  lines.push(`Chrome: ${chromePath}`);
  lines.push(`Command: npm run smoke:web`);
  lines.push(`Server: ${baseUrl}`);
  lines.push(`Routes: ${ROUTES.map((route) => route.urlPath).join(', ')}`);
  lines.push('');

  for (const result of results) {
    lines.push(`=== ${result.route.name} ${result.route.urlPath} ===`);
    lines.push(`URL: ${result.url}`);
    lines.push(`HTTP: ${result.status}`);
    lines.push(`Title: ${JSON.stringify(result.title)}`);
    lines.push(`Root elements: ${result.rootElements}`);
    lines.push(`Root text chars: ${result.rootTextLength}`);
    lines.push(`Root text sample: ${JSON.stringify(result.rootTextSample)}`);
    lines.push(`React mounted: ${result.mounted ? 'yes' : 'no'}`);
    lines.push(`Error overlay: ${result.overlayDetected ? 'yes' : 'no'}`);
    lines.push(`Chrome process: ${result.chromeExitOk ? 'ok' : result.chromeError}`);
    lines.push(`Result: ${result.failures.length === 0 ? 'PASS' : 'FAIL'}`);
    for (const failure of result.failures) lines.push(`  FAIL: ${failure}`);
    for (const warning of result.warnings) lines.push(`  WARN: ${warning}`);

    lines.push('Requests:');
    if (result.requests.length === 0) {
      lines.push('  (none)');
    } else {
      for (const request of result.requests) {
        lines.push(`  ${request.status} ${request.type} ${request.path} (${request.bytes} bytes)`);
      }
    }

    lines.push('Console:');
    if (result.consoleEntries.length === 0) {
      lines.push('  (no console lines captured)');
    } else {
      for (const entry of result.consoleEntries) {
        const flagged = classifyConsoleEntry(entry) ? ' [FATAL]' : '';
        lines.push(`  ${entry.severity}${flagged} ${entry.message}`);
      }
    }
    lines.push('');
  }

  const passed = results.filter((result) => result.failures.length === 0).length;
  lines.push(`Summary: ${passed}/${results.length} routes passed`);
  return `${lines.join('\n')}\n`;
}

async function main() {
  mkdirSync(logDir, { recursive: true });
  const startedAt = new Date().toISOString();
  const profileRoot = mkdtempSync(path.join(tmpdir(), 'kilo-web-smoke-'));
  const results = [];

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    for (const route of ROUTES) {
      process.stdout.write(`[smoke:web] checking ${route.urlPath} ... `);
      const result = await runRoute(route, baseUrl, profileRoot);
      results.push(result);
      console.log(result.failures.length === 0 ? 'PASS' : 'FAIL');
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    try {
      rmSync(profileRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch {}
    writeFileSync(logPath, buildLog(results, baseUrl, startedAt), 'utf8');
  }

  const widths = [12, 38, 6, 30, 14];
  const header = formatRow(['Route', 'Path', 'HTTP', 'Title', 'Root (el/text)'], widths);
  console.log('');
  console.log(header);
  console.log('-'.repeat(header.length));
  for (const result of results) {
    console.log(
      formatRow(
        [
          result.route.name,
          result.route.urlPath,
          result.status || '-',
          JSON.stringify(result.title || ''),
          `${result.rootElements}/${result.rootTextLength}`,
        ],
        widths,
      ),
    );
  }
  console.log('');

  const failed = results.filter((result) => result.failures.length > 0);
  if (failed.length > 0) {
    console.log(`[smoke:web] FAIL: ${failed.length}/${results.length} route(s) failed`);
    for (const result of failed) {
      for (const failure of result.failures) {
        console.log(`  ${result.route.urlPath}: ${failure}`);
      }
    }
    console.log(`[smoke:web] Details: ${logPath}`);
    process.exit(1);
  }

  console.log(`[smoke:web] PASS: ${results.length}/${results.length} routes passed`);
  console.log(`[smoke:web] Details: ${logPath}`);
}

main().catch((error) => {
  try {
    server.close();
  } catch {}
  console.error('[smoke:web] Unhandled failure:', error);
  process.exit(1);
});
