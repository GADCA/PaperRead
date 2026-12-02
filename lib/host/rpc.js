/**
 * Standalone HTTP/RPC layer for PaperRead.
 *
 * Serves both the Web UI and the backend RPC/streaming/asset endpoints from a
 * single loopback Node.js HTTP server:
 *   GET  /                                    standalone HTML shell
 *   GET  /paperread/client.js                 built client bundle
 *   GET  /paperread/assets/react/<file>       vendored React 18 UMD bundles
 *   GET  /paperread/assets/katex/<file>       vendored KaTeX css + fonts
 *   GET  /paperread/assets/icon.svg           app icon / favicon
 *   GET  /paperread/assets/project?root&path  project images / PDFs
 *   GET  /paperread/assets/health             health probe
 *   POST /paperread/rpc                       JSON envelope {method, params}
 *   POST /paperread/chat                      NDJSON streaming AI chat
 *
 * Browser-origin requests must match our origin or carry the per-process token
 * injected into index.html, preventing other local web pages from driving RPC.
 * Non-browser callers (curl, tests) send no Origin header and are allowed; the
 * listener binds loopback by default.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeRoot } from './assets.js';

const HOST_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(HOST_DIR, '..', '..');
const KATEX_DIR = path.join(APP_DIR, 'vendor', 'katex');
const REACT_DIR = path.join(APP_DIR, 'vendor', 'react');
const CLIENT_BUNDLE = path.join(APP_DIR, 'client.js');
const ICON_PATH = path.join(APP_DIR, 'icon.svg');
const ICON_PNG_PATH = path.join(APP_DIR, 'icon.png');
const ICON_ICO_PATH = path.join(APP_DIR, 'icon.ico');
const VERSION = '1.0.0';
const MAX_BODY_BYTES = 64 * 1024 * 1024;
const REPORT_LIMIT = 80;

const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.pdf': 'application/pdf',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
};

const MODULE_SPECS = {
  project: './project.js',
  latex: './latex/index.js',
  git: './git.js',
  diff: './diff.js',
  annotations: './annotations.js',
  translate: './translate.js',
  katex: './katex.js',
  figures: './figures.js',
  chat: './chat.js',
  picker: './picker.js',
  stats: './stats.js',
};

function sendJson(res, status, value) {
  const body = Buffer.from(JSON.stringify(value), 'utf8');
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(body.length),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  const body = Buffer.from(String(text), 'utf8');
  res.writeHead(status, { 'content-type': type, 'content-length': String(body.length) });
  res.end(body);
}

function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('request body too large'), { code: 'BODY_TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function renderIndexHtml({ token, version, initialProject }) {
  const bootPayload = [
    `window.__PAPERREAD_TOKEN__=${JSON.stringify(token)};`,
    `window.__PAPERREAD_VERSION__=${JSON.stringify(version)};`,
    `window.__PAPERREAD_STANDALONE__=true;`,
    initialProject ? `window.__PAPERREAD_INITIAL_PROJECT__=${JSON.stringify(initialProject)};` : '',
    `(function(){try{var t=localStorage.getItem('paperread.theme');if(t==='dark'||(!t&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.setAttribute('data-theme','dark');}}catch(_){}})();`,
  ]
    .filter(Boolean)
    .join('');

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>PaperRead — LaTeX 论文阅读器</title>
  <link rel="icon" type="image/png" href="/paperread/assets/icon.png" />
  <link rel="shortcut icon" href="/favicon.ico" />
  <style>
    html, body, #root { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
    body { background: #ffffff; color: #1f2329; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
    html[data-theme="dark"] body, body[data-ds-dark-theme] { background: #14161a; color: #e6e8ec; }
    #pr-boot-loading { display: flex; align-items: center; justify-content: center; height: 100%; font-size: 14px; color: #64748b; }
  </style>
  <script>${bootPayload}</script>
</head>
<body>
  <script>(function(){try{if(document.documentElement.getAttribute('data-theme')==='dark'){document.body.setAttribute('data-ds-dark-theme','true');}}catch(_){}})();</script>
  <div id="root"><div id="pr-boot-loading">正在加载 PaperRead…</div></div>
  <script src="/paperread/assets/react/react.production.min.js"></script>
  <script src="/paperread/assets/react/react-dom.production.min.js"></script>
  <script src="/paperread/client.js"></script>
</body>
</html>`;
}

/**
 * Create a standalone Node HTTP request handler `(req, res) => Promise<void>`.
 */
export function createPaperReadHandler(options = {}) {
  const getOrigin = typeof options.getOrigin === 'function' ? options.getOrigin : () => options.origin || null;
  const initialProject = typeof options.initialProject === 'string' ? options.initialProject : '';
  const token = randomUUID();
  const reports = [];
  const moduleCache = new Map();
  const moduleErrors = [];

  function report(kind, message, detail) {
    reports.push({ at: new Date().toISOString(), kind: String(kind), message: String(message ?? ''), detail: detail ?? null });
    if (reports.length > REPORT_LIMIT) reports.splice(0, reports.length - REPORT_LIMIT);
  }

  async function loadModule(name) {
    if (moduleCache.has(name)) return moduleCache.get(name);
    const spec = MODULE_SPECS[name];
    if (!spec) throw Object.assign(new Error(`unknown module ${name}`), { code: 'NO_MODULE' });
    try {
      const url = new URL(spec, import.meta.url);
      const mod = await import(url.href);
      moduleCache.set(name, mod);
      return mod;
    } catch (error) {
      moduleErrors.push({ module: name, at: new Date().toISOString(), message: String(error && error.message ? error.message : error) });
      if (moduleErrors.length > 40) moduleErrors.splice(0, moduleErrors.length - 40);
      throw Object.assign(new Error(`模块 ${name} 加载失败: ${error && error.message ? error.message : error}`), { code: 'MODULE_LOAD_FAILED' });
    }
  }

  async function call(moduleName, fnName, params) {
    const mod = await loadModule(moduleName);
    const fn = mod[fnName];
    if (typeof fn !== 'function') {
      throw Object.assign(new Error(`模块 ${moduleName} 未实现 ${fnName}`), { code: 'METHOD_NOT_IMPLEMENTED' });
    }
    return fn(params ?? {});
  }

  const handlers = {
    async ping() {
      return { ok: true, version: VERSION, token, katex: true, standalone: true };
    },
    async clientReport(params) {
      report(params.kind || 'client', params.message, params.detail);
      return { ok: true };
    },
    async debugState() {
      const state = {
        version: VERSION,
        standalone: true,
        hostRev: 'standalone-v1',
        reports: reports.slice(),
        moduleErrors,
        modules: [...moduleCache.keys()],
        jobs: [],
      };
      try {
        const translate = await loadModule('translate');
        if (typeof translate.debugJobs === 'function') state.jobs = translate.debugJobs();
      } catch {
        /* optional */
      }
      return state;
    },
    async pickDirectory(params) {
      return call('picker', 'pickDirectory', params);
    },
    async openProject(params) {
      return call('project', 'openProject', params);
    },
    async loadDocument(params) {
      const projectRoot = String(params.projectRoot || '');
      const relPath = String(params.relPath || '');
      const doc = await call('latex', 'parseDocument', { root: projectRoot, relPath });
      let annotations = [];
      try {
        const res = await call('annotations', 'listAnnotations', { projectRoot, relPath });
        annotations = (res && res.annotations) || [];
      } catch (error) {
        report('annotations-load', String(error && error.message ? error.message : error));
      }
      try {
        const figures = await loadModule('figures');
        if (typeof figures.materializeDocumentImages === 'function') {
          await figures.materializeDocumentImages(doc, projectRoot);
        }
      } catch (error) {
        report('figures-materialize', String(error && error.message ? error.message : error));
      }
      return { doc, annotations };
    },
    async renderMath(params) {
      const items = Array.isArray(params && params.items) ? params.items : [];
      const mod = await loadModule('katex');
      const out = items.slice(0, 200).map((item) => {
        const tex = String((item && item.tex) || '');
        const display = !!(item && item.display);
        try {
          const rendered = mod.renderMath(tex, { display });
          return { html: rendered.html, ok: rendered.ok !== false, error: rendered.ok === false ? rendered.error || 'render failed' : undefined };
        } catch (error) {
          return { html: '', ok: false, error: String(error && error.message ? error.message : error) };
        }
      });
      return { items: out };
    },
    async chatConfig() {
      return call('chat', 'chatConfig', {});
    },
    async chat(params) {
      return call('chat', 'chat', params);
    },
    async parseDocument(params) {
      return call('latex', 'parseDocument', params);
    },
    async gitLog(params) {
      return call('git', 'gitLog', params);
    },
    async gitShow(params) {
      return call('git', 'gitShow', params);
    },
    async buildDiff(params) {
      return call('diff', 'buildDiff', params);
    },
    async listAnnotations(params) {
      return call('annotations', 'listAnnotations', params);
    },
    async saveAnnotation(params) {
      return call('annotations', 'saveAnnotation', params);
    },
    async deleteAnnotation(params) {
      return call('annotations', 'deleteAnnotation', params);
    },
    async applyAnnotationPatch(params) {
      return call('annotations', 'applyAnnotationPatch', params);
    },
    async locateAnnotationLatex(params) {
      return call('annotations', 'locateAnnotationLatex', params);
    },
    async applyDirectManualEdit(params) {
      return call('annotations', 'applyDirectManualEdit', params);
    },
    async revertAnnotationPatch(params) {
      return call('annotations', 'revertAnnotationPatch', params);
    },
    async rejectAnnotationProposal(params) {
      return call('annotations', 'rejectAnnotationProposal', params);
    },
    async pollProjectUpdates(params) {
      return call('annotations', 'pollProjectUpdates', params);
    },
    async finalizeAnnotations(params) {
      return call('annotations', 'finalizeAnnotations', params);
    },
    async exportAnnotations(params) {
      return call('annotations', 'exportAnnotations', params);
    },
    async translateStart(params) {
      return call('translate', 'translateStart', params);
    },
    async translatePoll(params) {
      return call('translate', 'translatePoll', params);
    },
    async translateCancel(params) {
      return call('translate', 'translateCancel', params);
    },
    async translateSelection(params) {
      return call('translate', 'translateSelection', params);
    },
    async lookupWord(params) {
      return call('translate', 'lookupWord', params);
    },
    async getSettings(params) {
      return call('translate', 'getSettings', params);
    },
    async saveSettings(params) {
      return call('translate', 'saveSettings', params);
    },
    async getUsageStats() {
      return call('stats', 'getUsageStats', {});
    },
    async recordUsage(params) {
      return call('stats', 'recordUsage', params);
    },
    async getProjectAssetUrl(params) {
      const root = String(params.projectRoot || '');
      const rel = String(params.relPath || '');
      return { url: `/paperread/assets/project?root=${Buffer.from(root, 'utf8').toString('base64url')}&path=${encodeURIComponent(rel)}` };
    },
  };

  function authorized(req) {
    const origin = req.headers.origin;
    if (!origin) return true; // non-browser caller on loopback
    const own = getOrigin();
    if (own && origin === own) return true;
    const host = req.headers.host;
    if (host && (origin === `http://${host}` || origin === `https://${host}`)) return true;
    const supplied = req.headers['x-paperread-token'];
    if (typeof supplied === 'string' && supplied === token) return true;
    return false;
  }

  async function handleRpc(req, res) {
    if (!authorized(req)) {
      sendJson(res, 403, { ok: false, error: { code: 'FORBIDDEN_ORIGIN', message: '请求来源不被允许' } });
      return;
    }
    let body;
    try {
      body = await readBody(req);
    } catch {
      sendJson(res, 413, { ok: false, error: { code: 'BODY_TOO_LARGE', message: '请求体过大' } });
      return;
    }
    let envelope;
    try {
      envelope = body ? JSON.parse(body) : {};
    } catch {
      sendJson(res, 400, { ok: false, error: { code: 'BAD_JSON', message: '请求不是合法 JSON' } });
      return;
    }
    const method = String(envelope && envelope.method ? envelope.method : '');
    const handler = handlers[method];
    if (!handler) {
      sendJson(res, 404, { ok: false, error: { code: 'NO_METHOD', message: `未知方法: ${method}` } });
      return;
    }
    try {
      const data = await handler(envelope.params || {});
      sendJson(res, 200, { ok: true, data });
    } catch (error) {
      const code = (error && error.code) || 'HANDLER_FAILED';
      const message = String(error && error.message ? error.message : error);
      report('rpc-error', `${method}: ${message}`, { code });
      sendJson(res, 200, { ok: false, error: { code, message, detail: error && error.detail ? error.detail : null } });
    }
  }

  async function handleChatStream(req, res) {
    if (!authorized(req)) {
      sendJson(res, 403, { ok: false, error: { code: 'FORBIDDEN_ORIGIN', message: '请求来源不被允许' } });
      return;
    }
    let body;
    try {
      body = await readBody(req, 16 * 1024 * 1024);
    } catch {
      sendJson(res, 413, { ok: false, error: { code: 'BODY_TOO_LARGE', message: '请求体过大' } });
      return;
    }
    let payload;
    try {
      payload = body ? JSON.parse(body) : {};
    } catch {
      sendJson(res, 400, { ok: false, error: { code: 'BAD_JSON', message: '请求不是合法 JSON' } });
      return;
    }
    const ac = new AbortController();
    const onClose = () => {
      try {
        ac.abort();
      } catch {
        /* ignore */
      }
    };
    res.on('close', onClose);
    res.writeHead(200, {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    });
    let wroteDone = false;
    const write = (frame) => {
      if (res.writableEnded) return;
      try {
        res.write(`${JSON.stringify(frame)}\n`);
      } catch {
        /* client gone */
      }
    };
    try {
      const chat = await loadModule('chat');
      if (payload.stream === false) {
        const result = await chat.chat({ ...payload, signal: ac.signal });
        write({ type: 'done', model: result && result.model, usage: (result && result.usage) || null });
        if (result && result.content) write({ type: 'content', text: result.content });
        wroteDone = true;
      } else {
        if (typeof chat.streamChat !== 'function') {
          throw Object.assign(new Error('chat 模块未实现 streamChat'), { code: 'METHOD_NOT_IMPLEMENTED' });
        }
        const stream = chat.streamChat({ ...payload, signal: ac.signal });
        for await (const evt of stream) {
          if (!evt) continue;
          if (evt.type === 'delta' && evt.text !== undefined && evt.text !== null) {
            write({ type: 'delta', text: String(evt.text) });
          } else if (evt.type === 'done') {
            write({ type: 'done', model: evt.model || payload.model || null, usage: evt.usage || null });
            wroteDone = true;
          } else if (evt.type === 'error') {
            write({ type: 'error', message: String(evt.message || 'chat failed') });
            wroteDone = true;
          }
        }
      }
    } catch (error) {
      const message = String(error && error.message ? error.message : error);
      report('chat-error', message, { code: error && error.code });
      write({ type: 'error', message, code: error && error.code ? String(error.code) : null });
      wroteDone = true;
    } finally {
      if (!wroteDone) write({ type: 'done', model: payload.model || null, usage: null });
      res.removeListener('close', onClose);
      try {
        res.end();
      } catch {
        /* ignore */
      }
    }
  }

  async function serveStaticFile(res, absPath, cacheControl = 'private, max-age=86400') {
    try {
      const st = await fs.stat(absPath);
      if (!st.isFile()) throw new Error('not a file');
      if (st.size > 32 * 1024 * 1024) throw new Error('too large');
      const body = await fs.readFile(absPath);
      const ext = path.extname(absPath).toLowerCase();
      res.writeHead(200, {
        'content-type': MIME[ext] || 'application/octet-stream',
        'content-length': String(body.length),
        'cache-control': cacheControl,
      });
      res.end(body);
    } catch {
      sendText(res, 404, 'not found');
    }
  }

  async function handleStaticDir(res, baseDir, prefix, url, { allowJs = false, cacheControl = 'private, max-age=86400' } = {}) {
    let rel = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : '';
    try {
      rel = decodeURIComponent(rel);
    } catch {
      sendText(res, 400, 'bad path');
      return;
    }
    const abs = path.resolve(baseDir, rel);
    if (!rel || !isInside(baseDir, abs)) {
      sendText(res, 403, 'forbidden');
      return;
    }
    if (!allowJs && /\.(js|mjs)$/i.test(rel)) {
      sendText(res, 404, 'not found');
      return;
    }
    await serveStaticFile(res, abs, cacheControl);
  }

  async function handleProjectAsset(req, res, url) {
    let root;
    try {
      root = decodeRoot(url.searchParams.get('root') || '');
    } catch {
      sendText(res, 400, 'bad root');
      return;
    }
    const rel = url.searchParams.get('path') || '';
    if (!root || !rel) {
      sendText(res, 400, 'missing path');
      return;
    }
    const rootAbs = path.resolve(root);
    const abs = path.resolve(rootAbs, rel);
    if (!isInside(rootAbs, abs)) {
      sendText(res, 403, 'forbidden');
      return;
    }
    try {
      const st = await fs.stat(abs);
      if (!st.isFile()) throw new Error('not a file');
      if (st.size > 32 * 1024 * 1024) throw new Error('too large');
      const ext = path.extname(abs).toLowerCase();
      const type = MIME[ext];
      if (!type) {
        sendText(res, 415, 'unsupported media type');
        return;
      }
      const body = await fs.readFile(abs);
      res.writeHead(200, { 'content-type': type, 'content-length': String(body.length), 'cache-control': 'private, max-age=300' });
      res.end(body);
    } catch {
      sendText(res, 404, 'not found');
    }
  }

  report('activate', `paperread standalone v${VERSION}`, { token: `${token.slice(0, 8)}…` });

  return async function handleRequest(req, res) {
    const url = new URL(req.url || '/', 'http://localhost');
    const pathname = url.pathname;

    // 1. Standalone Web Entry
    if (pathname === '/' || pathname === '/index.html') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendText(res, 405, 'method not allowed');
        return;
      }
      const html = renderIndexHtml({ token, version: VERSION, initialProject });
      const body = Buffer.from(html, 'utf8');
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-length': String(body.length),
        'cache-control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }

    // 2. Client bundle
    if (pathname === '/paperread/client.js') {
      if (req.method !== 'GET') {
        sendText(res, 405, 'method not allowed');
        return;
      }
      await serveStaticFile(res, CLIENT_BUNDLE, 'no-store');
      return;
    }

    // 3. RPC endpoint
    if (pathname === '/paperread/rpc') {
      if (req.method === 'POST') {
        await handleRpc(req, res);
        return;
      }
      sendText(res, 405, 'method not allowed');
      return;
    }

    // 4. Streaming AI chat (NDJSON)
    if (pathname === '/paperread/chat') {
      if (req.method === 'POST') {
        await handleChatStream(req, res);
        return;
      }
      sendText(res, 405, 'method not allowed');
      return;
    }

    // 5. Vendored React 18 UMD assets
    if (pathname.startsWith('/paperread/assets/react/')) {
      await handleStaticDir(res, REACT_DIR, '/paperread/assets/react/', url, { allowJs: true });
      return;
    }

    // 6. Vendored KaTeX CSS & fonts
    if (pathname.startsWith('/paperread/assets/katex/')) {
      await handleStaticDir(res, KATEX_DIR, '/paperread/assets/katex/', url, { allowJs: false });
      return;
    }

    // 7. App icon / favicon
    if (pathname === '/paperread/assets/icon.png') {
      await serveStaticFile(res, ICON_PNG_PATH, 'private, max-age=86400');
      return;
    }
    if (pathname === '/favicon.ico') {
      await serveStaticFile(res, ICON_ICO_PATH, 'private, max-age=86400');
      return;
    }
    if (pathname === '/paperread/assets/icon.svg') {
      await serveStaticFile(res, ICON_PATH, 'private, max-age=86400');
      return;
    }

    // 8. Paper project images / PDFs
    if (pathname === '/paperread/assets/project') {
      await handleProjectAsset(req, res, url);
      return;
    }

    // 9. Health / version probe
    if (pathname === '/paperread/assets/health') {
      sendJson(res, 200, { ok: true, version: VERSION, standalone: true });
      return;
    }

    sendText(res, 404, 'not found');
  };
}
