import 'dotenv/config';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http, { type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  UnifiedAgentEngine,
  collectSystemMetrics,
  listDeepSeekHarnessPackages,
  listTrishaActions,
  type AgentEvent,
  type TrishaSettings,
} from './unified-agent.ts';

const PUBLIC_HOST = '0.0.0.0';
const PUBLIC_PORT = Number(process.env.PORT ?? '3000');
const UPSTREAM_HOST = '127.0.0.1';
const UPSTREAM_PORT = Number(process.env.DSH_INTERNAL_PORT ?? '3080');
const UPSTREAM_ORIGIN = `http://${UPSTREAM_HOST}:${UPSTREAM_PORT}`;

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DSH_BIN = path.join(ROOT_DIR, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
const TRISHA_DIR = path.join(ROOT_DIR, 'trisha-agent');
const TRISHA_INDEX_PATH = path.join(TRISHA_DIR, 'web_ui', 'index.html');
const TRISHA_BRIDGE_PATH = path.join(ROOT_DIR, 'public', 'trisha-bridge.js');

const GEMINI_PROVIDER_ENTRY = `- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      google:
        displayName: Google Gemini
        apiKeyEnv: GEMINI_API_KEY
`;

const GEMINI_DEFAULT_MODEL_ENTRY = `- id: agent-default-model
  name: "@deepseek-ai/dsh-agent-default-model"
  config:
    provider: google
    model: gemini-4-hydrogen
`;

function ensureGeminiProviderConfigured(env: NodeJS.ProcessEnv): void {
  const dshHome = env.DSH_HOME?.trim() || path.join(os.homedir(), '.dsh');
  const profileDir = path.join(dshHome, 'profiles', 'web');
  const patchPath = path.join(profileDir, 'cordis.patch.yml');

  try {
    fs.mkdirSync(profileDir, { recursive: true });
    const existing = fs.existsSync(patchPath) ? fs.readFileSync(patchPath, 'utf8') : '';
    const nonCommentBody = existing
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n')
      .trim();

    const hasPiAi = /(?:^|\n)\s*-\s*id:\s*["']?llm-pi-ai["']?\s*(?:\n|$)/.test(existing);
    const hasDefaultModel = /(?:^|\n)\s*-\s*id:\s*["']?agent-default-model["']?\s*(?:\n|$)/.test(existing);

    const entriesToAdd: string[] = [];
    if (!hasPiAi) entriesToAdd.push(GEMINI_PROVIDER_ENTRY);
    if (!hasDefaultModel) entriesToAdd.push(GEMINI_DEFAULT_MODEL_ENTRY);
    if (entriesToAdd.length === 0) return;

    const addition = entriesToAdd.join('');
    if (nonCommentBody.length === 0 || nonCommentBody === '[]') {
      const header =
        '# Your patch layer for this dsh profile, applied after every bundle layer:\n' +
        '# a top-level YAML array of loader patch entries.\n';
      fs.writeFileSync(patchPath, `${header}${addition}`, { mode: 0o600 });
    } else {
      const separator = existing.endsWith('\n') ? '' : '\n';
      fs.writeFileSync(patchPath, `${existing}${separator}${addition}`, { mode: 0o600 });
    }
  } catch (err) {
    console.warn('Could not seed Google Gemini profile patch:', err);
  }
}

interface DshSession {
  cookie: string;
  origin: string;
}

let childProcess: ChildProcess | null = null;
let activeSession: DshSession | null = null;
let readyPromise: Promise<DshSession> | null = null;
let shuttingDown = false;

const agentEngine = new UnifiedAgentEngine(() => Boolean(activeSession));

const metricsInterval = setInterval(() => {
  const metrics = collectSystemMetrics(Boolean(activeSession));
  agentEngine.emit({
    type: 'metrics',
    payload: metrics as unknown as Record<string, unknown>,
  });
}, 2_000);
metricsInterval.unref();

function exchangeLaunchToken(launchUrl: string): Promise<DshSession> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(launchUrl);
    const req = http.get(
      {
        hostname: UPSTREAM_HOST,
        port: UPSTREAM_PORT,
        path: `${parsed.pathname}${parsed.search}`,
        headers: {
          host: `${UPSTREAM_HOST}:${UPSTREAM_PORT}`,
        },
      },
      (res) => {
        res.resume();
        const setCookies = res.headers['set-cookie'] ?? [];
        const cookiePairs = setCookies
          .map((raw) => raw.split(';')[0]?.trim())
          .filter((pair): pair is string => Boolean(pair));

        if (cookiePairs.length === 0) {
          reject(new Error(`dsh web did not return an auth cookie (status ${res.statusCode ?? 'unknown'})`));
          return;
        }

        resolve({
          cookie: cookiePairs.join('; '),
          origin: UPSTREAM_ORIGIN,
        });
      },
    );
    req.on('error', reject);
  });
}

function startDshWeb(): Promise<DshSession> {
  if (readyPromise) return readyPromise;

  readyPromise = new Promise<DshSession>((resolve, reject) => {
    let settled = false;
    let stdoutBuffer = '';

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DSH_TELEMETRY_DISABLED: process.env.DSH_TELEMETRY_DISABLED ?? '1',
    };

    ensureGeminiProviderConfigured(env);

    const child = spawn(
      process.execPath,
      [DSH_BIN, 'web', '--no-open', '--host', UPSTREAM_HOST, '--port', String(UPSTREAM_PORT)],
      {
        cwd: ROOT_DIR,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    childProcess = child;

    const finishReject = (err: Error) => {
      if (!settled) {
        settled = true;
        readyPromise = null;
        reject(err);
      }
    };

    const timeout = setTimeout(() => {
      finishReject(new Error('Timed out waiting for DeepSeek Harness web server to start'));
    }, 30_000);

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stdoutBuffer += text;

      if (!settled) {
        const match = stdoutBuffer.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[^\s]+/);
        if (match) {
          const launchUrl = match[0];
          exchangeLaunchToken(launchUrl)
            .then((session) => {
              clearTimeout(timeout);
              activeSession = session;
              settled = true;
              console.log(`DeepSeek Harness ready on http://${PUBLIC_HOST}:${PUBLIC_PORT}/dsh/`);
              resolve(session);
            })
            .catch((err: unknown) => {
              clearTimeout(timeout);
              finishReject(err instanceof Error ? err : new Error(String(err)));
            });
        }
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      process.stderr.write(chunk);
    });

    child.on('error', (err) => {
      clearTimeout(timeout);
      finishReject(err);
    });

    child.on('exit', (code, signal) => {
      clearTimeout(timeout);
      childProcess = null;
      activeSession = null;
      readyPromise = null;

      if (!settled) {
        finishReject(new Error(`dsh web exited before ready (code=${code ?? 'null'}, signal=${signal ?? 'null'})`));
      } else if (!shuttingDown) {
        console.warn(`dsh web exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'null'}); restarting...`);
        setTimeout(() => {
          if (!shuttingDown) {
            void startDshWeb().catch((err: unknown) => {
              console.error('Failed to restart dsh web:', err);
            });
          }
        }, 1_000);
      }
    });
  });

  return readyPromise;
}

async function ensureSession(): Promise<DshSession> {
  if (activeSession) return activeSession;
  return startDshWeb();
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(payload);
}

function readJsonBody<T>(req: IncomingMessage, maxBytes: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request payload exceeds size limit.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve((raw ? JSON.parse(raw) : {}) as T);
      } catch {
        reject(new Error('Invalid JSON payload.'));
      }
    });

    req.on('error', reject);
  });
}

function mimeTypeForFile(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.html':
      return 'text/html; charset=utf-8';
    case '.js':
    case '.mjs':
      return 'application/javascript; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.json':
      return 'application/json; charset=utf-8';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.svg':
      return 'image/svg+xml';
    case '.webp':
      return 'image/webp';
    case '.ico':
      return 'image/x-icon';
    case '.txt':
    case '.md':
      return 'text/plain; charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}

function serveTrishaIndex(res: ServerResponse): void {
  try {
    let html = fs.readFileSync(TRISHA_INDEX_PATH, 'utf8');
    // Remove desktop QtWebChannel script so browser loads cleanly with zero errors
    html = html.replace(/<script\s+src="qrc:\/\/\/qtwebchannel\/qwebchannel\.js"><\/script>\s*/i, '');
    html = html.replace(/<title>.*?<\/title>/i, '<title>TRISHA × DeepSeek Harness</title>');
    html = html.replace(/<\/body>/i, '<script src="/trisha-bridge.js" defer></script>\n</body>');

    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    });
    res.end(html);
  } catch (err) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`Failed to load Trisha UI: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function serveStaticFile(res: ServerResponse, filePath: string): void {
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const content = fs.readFileSync(filePath);
    res.writeHead(200, {
      'content-type': mimeTypeForFile(filePath),
      'cache-control': 'no-store',
    });
    res.end(content);
  } catch (err) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`Failed to read file: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function handleSseStream(req: IncomingMessage, res: ServerResponse): void {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });

  const sendEvent = (event: AgentEvent) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  };

  sendEvent({
    type: 'settings',
    payload: agentEngine.getSettings() as unknown as Record<string, unknown>,
  });
  sendEvent({
    type: 'metrics',
    payload: collectSystemMetrics(Boolean(activeSession)) as unknown as Record<string, unknown>,
  });

  const unsubscribe = agentEngine.subscribe(sendEvent);
  const keepalive = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': keepalive\n\n');
    }
  }, 20_000);

  req.on('close', () => {
    clearInterval(keepalive);
    unsubscribe();
  });
}

async function handleTrishaRoutes(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const method = (req.method ?? 'GET').toUpperCase();
  const parsedUrl = new URL(req.url ?? '/', `http://${UPSTREAM_HOST}:${PUBLIC_PORT}`);
  const pathname = parsedUrl.pathname;

  if (method === 'GET' && pathname === '/') {
    serveTrishaIndex(res);
    return true;
  }

  if (method === 'GET' && pathname === '/trisha-bridge.js') {
    serveStaticFile(res, TRISHA_BRIDGE_PATH);
    return true;
  }

  if (method === 'GET' && pathname.startsWith('/trisha-assets/')) {
    const relPath = decodeURIComponent(pathname.slice('/trisha-assets/'.length));
    const resolved = path.resolve(TRISHA_DIR, relPath);
    if (resolved !== TRISHA_DIR && !resolved.startsWith(`${TRISHA_DIR}${path.sep}`)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return true;
    }
    serveStaticFile(res, resolved);
    return true;
  }

  if (method === 'GET' && pathname === '/trisha/api/events') {
    handleSseStream(req, res);
    return true;
  }

  if (method === 'GET' && pathname === '/trisha/api/metrics') {
    sendJson(res, 200, collectSystemMetrics(Boolean(activeSession)));
    return true;
  }

  if (method === 'GET' && pathname === '/trisha/api/settings') {
    sendJson(res, 200, agentEngine.getSettings());
    return true;
  }

  if (method === 'POST' && pathname === '/trisha/api/settings') {
    try {
      const patch = await readJsonBody<Partial<TrishaSettings>>(req, 64 * 1024);
      const updated = agentEngine.updateSettings(patch);
      sendJson(res, 200, updated);
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
    return true;
  }

  if (method === 'POST' && pathname === '/trisha/api/command') {
    try {
      const body = await readJsonBody<{ text?: string }>(req, 256 * 1024);
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text) {
        sendJson(res, 400, { error: 'Command text is required.' });
        return true;
      }
      const result = await agentEngine.runCommand(text);
      sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
    return true;
  }

  if (method === 'POST' && pathname === '/trisha/api/interrupt') {
    agentEngine.interrupt();
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (method === 'POST' && pathname === '/trisha/api/morning-brief') {
    try {
      const reply = await agentEngine.runMorningBrief();
      sendJson(res, 200, { ok: true, reply });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
    return true;
  }

  if (method === 'POST' && pathname === '/trisha/api/upload') {
    try {
      const body = await readJsonBody<{ name?: string; mimeType?: string; dataBase64?: string }>(
        req,
        14 * 1024 * 1024,
      );
      if (!body.name || !body.dataBase64) {
        sendJson(res, 400, { error: 'name and dataBase64 are required.' });
        return true;
      }
      const rec = agentEngine.registerUpload(body.name, body.mimeType || 'application/octet-stream', body.dataBase64);
      sendJson(res, 200, {
        id: rec.id,
        name: rec.name,
        mimeType: rec.mimeType,
        size: rec.size,
        uploadedAt: rec.uploadedAt,
      });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
    return true;
  }

  if (method === 'GET' && pathname === '/trisha/api/memory') {
    sendJson(res, 200, agentEngine.getMemory());
    return true;
  }

  if (method === 'GET' && pathname === '/trisha/api/plugins') {
    sendJson(res, 200, {
      trishaActions: listTrishaActions(),
      deepseekPackages: listDeepSeekHarnessPackages(),
      dshOnline: Boolean(activeSession),
    });
    return true;
  }

  if (method === 'GET' && pathname === '/trisha/api/capabilities') {
    const trishaCount = listTrishaActions().length;
    const dshCount = listDeepSeekHarnessPackages().length;
    const settings = agentEngine.getSettings();
    const body = [
      'UNIFIED MASTERCLASS AGENT · TRISHA × DEEPSEEK HARNESS',
      '',
      '1. Executive HUD & Voice Interface (Trisha Agent)',
      `   • Active Model: ${settings.model} (${settings.mode} mode)`,
      '   • Live Web Speech dictation (Space / F8 / Center click) & optional TTS',
      '   • Drag-and-drop multimodal analysis (Images, PDF, Audio, Code, Data)',
      '   • Persistent Memory & Task Graph planning with file Undo stack',
      '',
      '2. Live Tool Execution & Grounding (Gemini 4 Hybrid Tools)',
      '   • Workspace Shell (terminal_exec), Filesystem Read/Write/Search, Undo',
      '   • Real-time Google Search & URL Context verification',
      '   • Live Linux System Telemetry & Morning Briefing',
      '',
      '3. Embedded DeepSeek Harness Studio (@deepseek-ai/dsh)',
      `   • Status: ${activeSession ? 'ONLINE at /dsh/' : 'STARTING'} (${dshCount} Cordis packages)`,
      `   • Preserved Trisha Repository: ./trisha-agent/ (${trishaCount} autonomous modules)`,
      '   • Click "Harness → Studio" (left panel) or open the Controls menu to launch the full DeepSeek Harness workbench anytime.',
    ].join('\n');
    sendJson(res, 200, { title: 'Trisha × DeepSeek Harness Capabilities', body });
    return true;
  }

  if (method === 'GET' && pathname === '/dsh') {
    res.writeHead(302, { location: '/dsh/' });
    res.end();
    return true;
  }

  return false;
}

function stripDshPrefix(rawUrl: string): string {
  if (rawUrl === '/dsh' || rawUrl === '/dsh/') return '/';
  if (rawUrl.startsWith('/dsh/')) return rawUrl.slice('/dsh'.length);
  if (rawUrl.startsWith('/dsh?')) return `/${rawUrl.slice('/dsh'.length)}`;
  return rawUrl;
}

function buildUpstreamHeaders(incoming: IncomingHttpHeaders, session: DshSession): Record<string, string | string[]> {
  const headers: Record<string, string | string[]> = {};

  for (const [key, value] of Object.entries(incoming)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (
      lower === 'host' ||
      lower === 'origin' ||
      lower === 'referer' ||
      lower === 'cookie' ||
      lower === 'x-forwarded-host' ||
      lower === 'x-forwarded-proto' ||
      lower === 'x-forwarded-for'
    ) {
      continue;
    }
    headers[key] = value;
  }

  headers.host = `${UPSTREAM_HOST}:${UPSTREAM_PORT}`;

  if (incoming.origin) {
    headers.origin = session.origin;
  }

  if (typeof incoming.referer === 'string') {
    try {
      const refUrl = new URL(incoming.referer);
      const refPath = stripDshPrefix(`${refUrl.pathname}${refUrl.search}`);
      headers.referer = `${session.origin}${refPath}`;
    } catch {
      headers.referer = `${session.origin}/`;
    }
  }

  const clientCookies = (typeof incoming.cookie === 'string' ? incoming.cookie : '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !part.startsWith('dsh-auth-'));
  headers.cookie = [session.cookie, ...clientCookies].join('; ');

  return headers;
}

function sanitizeResponseHeaders(upstreamHeaders: IncomingHttpHeaders): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};

  for (const [key, value] of Object.entries(upstreamHeaders)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();

    // Allow embedding inside Trisha overlay & AI Studio preview iframe
    if (lower === 'x-frame-options') continue;
    if (lower === 'content-security-policy') {
      const stripFrameAncestors = (csp: string) =>
        csp
          .split(';')
          .map((part) => part.trim())
          .filter((part) => part.length > 0 && !part.toLowerCase().startsWith('frame-ancestors'))
          .join('; ');
      out[key] = Array.isArray(value) ? value.map(stripFrameAncestors) : stripFrameAncestors(value);
      continue;
    }

    out[key] = value;
  }

  return out;
}

async function handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const handled = await handleTrishaRoutes(req, res);
  if (handled) return;

  let session: DshSession;
  try {
    session = await ensureSession();
  } catch (err) {
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`DeepSeek Harness is starting up: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }

  const upstreamPath = stripDshPrefix(req.url ?? '/');
  const headers = buildUpstreamHeaders(req.headers, session);

  const proxyReq = http.request(
    {
      hostname: UPSTREAM_HOST,
      port: UPSTREAM_PORT,
      method: req.method,
      path: upstreamPath,
      headers,
    },
    (proxyRes) => {
      const responseHeaders = sanitizeResponseHeaders(proxyRes.headers);
      res.writeHead(proxyRes.statusCode ?? 502, proxyRes.statusMessage, responseHeaders);
      proxyRes.pipe(res);
    },
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    }
    res.end(`Upstream error: ${err.message}`);
  });

  req.on('aborted', () => {
    proxyReq.destroy();
  });

  req.pipe(proxyReq);
}

async function handleUpgrade(req: IncomingMessage, clientSocket: net.Socket, head: Buffer): Promise<void> {
  let session: DshSession;
  try {
    session = await ensureSession();
  } catch {
    clientSocket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    clientSocket.destroy();
    return;
  }

  const upstreamPath = stripDshPrefix(req.url ?? '/');
  const upstreamHeaders = buildUpstreamHeaders(req.headers, session);
  const rawLines: string[] = [`${req.method ?? 'GET'} ${upstreamPath} HTTP/1.1`];

  for (const [key, value] of Object.entries(upstreamHeaders)) {
    if (Array.isArray(value)) {
      for (const item of value) rawLines.push(`${key}: ${item}`);
    } else {
      rawLines.push(`${key}: ${value}`);
    }
  }
  rawLines.push('', '');

  const upstreamSocket = net.connect(UPSTREAM_PORT, UPSTREAM_HOST, () => {
    upstreamSocket.write(rawLines.join('\r\n'));
    if (head.length > 0) {
      upstreamSocket.write(head);
    }
    upstreamSocket.pipe(clientSocket);
    clientSocket.pipe(upstreamSocket);
  });

  upstreamSocket.on('error', () => {
    clientSocket.destroy();
  });

  clientSocket.on('error', () => {
    upstreamSocket.destroy();
  });
}

const server = http.createServer((req, res) => {
  void handleHttpRequest(req, res);
});

server.on('upgrade', (req, socket, head) => {
  if (socket instanceof net.Socket) {
    void handleUpgrade(req, socket, head);
  } else {
    socket.destroy();
  }
});

function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(metricsInterval);
  server.close();
  if (childProcess && !childProcess.killed) {
    childProcess.kill('SIGTERM');
  }
  setTimeout(() => {
    process.exit(0);
  }, 2_000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PUBLIC_PORT, PUBLIC_HOST, () => {
  console.log(`Unified Trisha × DeepSeek Harness server listening on http://${PUBLIC_HOST}:${PUBLIC_PORT}`);
  void startDshWeb().catch((err: unknown) => {
    console.error('DeepSeek Harness startup error:', err);
  });
});
