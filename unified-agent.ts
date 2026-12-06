import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
  type Part,
} from '@google/genai';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TRISHA_DIR = path.join(ROOT_DIR, 'trisha-agent');
const DATA_DIR = path.join(ROOT_DIR, '.trisha-data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const MEMORY_PATH = path.join(DATA_DIR, 'memory.json');
const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');
const DSH_BIN = path.join(ROOT_DIR, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');

export type AgentMode = 'Executive' | 'Autonomous' | 'Research' | 'DeepSeek Harness';

export interface TrishaSettings {
  assistantName: string;
  userName: string;
  accentColor: string;
  model: string;
  mode: AgentMode;
  ttsEnabled: boolean;
  morningBriefEnabled: boolean;
  remoteEnabled: boolean;
  wakeEnabled: boolean;
}

export interface UploadedFileRecord {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  savedPath: string;
  uploadedAt: string;
}

export interface UndoRecord {
  id: string;
  action: 'write' | 'create';
  filePath: string;
  previousContent: string | null;
  timestamp: string;
}

export interface TaskStep {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'done' | 'failed';
  detail?: string;
}

export interface SystemMetrics {
  cpu: number;
  mem: number;
  net: number;
  proc: number;
  up: number;
  platform: string;
  hostname: string;
  nodeVersion: string;
  dshOnline: boolean;
}

export interface AgentEvent {
  type: 'state' | 'log' | 'report' | 'audio' | 'metrics' | 'settings' | 'task_graph';
  payload: Record<string, unknown>;
}

type MemoryStore = Record<string, Record<string, { value: string; updatedAt: string }>>;

const ALLOWED_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
]);

const DEFAULT_SETTINGS: TrishaSettings = {
  assistantName: 'Trisha',
  userName: 'User',
  accentColor: '#E8451C',
  model: 'gemini-4-hydrogen',
  mode: 'Executive',
  ttsEnabled: false,
  morningBriefEnabled: true,
  remoteEnabled: true,
  wakeEnabled: true,
};

function ensureDataDirs(): void {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function loadJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function saveJsonFile(filePath: string, data: unknown): void {
  ensureDataDirs();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function resolveWorkspacePath(targetPath: string): string {
  const normalized = path.resolve(ROOT_DIR, targetPath || '.');
  if (normalized !== ROOT_DIR && !normalized.startsWith(`${ROOT_DIR}${path.sep}`)) {
    throw new Error('Access denied: path must stay within the project workspace.');
  }
  return normalized;
}

function loadTrishaBasePrompt(): string {
  const promptPath = path.join(TRISHA_DIR, 'core', 'prompt.txt');
  try {
    return fs.readFileSync(promptPath, 'utf8');
  } catch {
    return 'You are Trisha — an ultra-advanced, brilliant, warm, and razor-sharp AI assistant.';
  }
}

export function listTrishaActions(): Array<{ name: string; file: string; source: 'trisha' }> {
  const actionsDir = path.join(TRISHA_DIR, 'actions');
  try {
    return fs
      .readdirSync(actionsDir)
      .filter((f) => f.endsWith('.py') && !f.startsWith('__'))
      .sort()
      .map((file) => ({
        name: file.replace(/\.py$/, ''),
        file: `trisha-agent/actions/${file}`,
        source: 'trisha' as const,
      }));
  } catch {
    return [];
  }
}

export function listDeepSeekHarnessPackages(): Array<{ name: string; version: string; source: 'deepseek-harness' }> {
  const scopeDir = path.join(ROOT_DIR, 'node_modules', '@deepseek-ai');
  try {
    return fs
      .readdirSync(scopeDir)
      .sort()
      .map((dir) => {
        const pkgPath = path.join(scopeDir, dir, 'package.json');
        let version = 'installed';
        try {
          const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
          if (parsed.version) version = parsed.version;
        } catch {
          // ignore
        }
        return {
          name: `@deepseek-ai/${dir}`,
          version,
          source: 'deepseek-harness' as const,
        };
      });
  } catch {
    return [];
  }
}

// Track CPU ticks and network bytes for live system telemetry
let prevCpuIdle = 0;
let prevCpuTotal = 0;
let prevNetBytes = 0;
let prevNetTime = Date.now();
const bootTimestamp = Date.now();

function readLinuxNetBytes(): number {
  try {
    const content = fs.readFileSync('/proc/net/dev', 'utf8');
    let total = 0;
    for (const line of content.split('\n').slice(2)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('lo:')) continue;
      const parts = trimmed.split(/[:\s]+/).filter(Boolean);
      const rx = Number(parts[1] ?? 0);
      const tx = Number(parts[9] ?? 0);
      if (Number.isFinite(rx)) total += rx;
      if (Number.isFinite(tx)) total += tx;
    }
    return total;
  } catch {
    return 0;
  }
}

function readProcessCount(): number {
  try {
    return fs.readdirSync('/proc').filter((entry) => /^\d+$/.test(entry)).length;
  } catch {
    return 1;
  }
}

export function collectSystemMetrics(dshOnline: boolean): SystemMetrics {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq + cpu.times.idle;
  }

  let cpuPct = 6;
  if (prevCpuTotal > 0 && total > prevCpuTotal) {
    const deltaIdle = idle - prevCpuIdle;
    const deltaTotal = total - prevCpuTotal;
    cpuPct = Math.max(1, Math.min(100, Math.round(((deltaTotal - deltaIdle) / deltaTotal) * 100)));
  }
  prevCpuIdle = idle;
  prevCpuTotal = total;

  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const memPct = totalMem > 0 ? Math.round(((totalMem - freeMem) / totalMem) * 100) : 0;

  const now = Date.now();
  const netBytes = readLinuxNetBytes();
  let netMbps = 0.2;
  if (prevNetBytes > 0 && now > prevNetTime) {
    const elapsedSec = (now - prevNetTime) / 1000;
    const deltaBytes = Math.max(0, netBytes - prevNetBytes);
    netMbps = Number((deltaBytes / (1024 * 1024) / elapsedSec).toFixed(2));
  }
  prevNetBytes = netBytes;
  prevNetTime = now;

  const platformLabel =
    process.platform === 'linux' ? 'LINUX' : process.platform === 'darwin' ? 'MACOS' : 'WIN';

  return {
    cpu: cpuPct,
    mem: memPct,
    net: netMbps,
    proc: readProcessCount(),
    up: Math.max(1, Math.floor((now - bootTimestamp) / 60_000)),
    platform: platformLabel,
    hostname: os.hostname(),
    nodeVersion: process.version,
    dshOnline,
  };
}

const FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'terminal_exec',
    description:
      'Execute a shell command inside the workspace (Trisha terminal_agent + DeepSeek Harness tool-bash). Returns stdout, stderr, and exit code.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        command: {
          type: Type.STRING,
          description: 'Shell command to execute (bash -lc).',
        },
        cwd: {
          type: Type.STRING,
          description: 'Optional relative working directory inside the workspace.',
        },
      },
      required: ['command'],
    },
  },
  {
    name: 'filesystem_read',
    description:
      'Read a file or list a directory inside the workspace (Trisha filesystem_agent + DeepSeek Harness tool-fs).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetPath: {
          type: Type.STRING,
          description: 'Workspace-relative file or directory path (e.g. "trisha-agent/readme.md" or ".").',
        },
        maxChars: {
          type: Type.NUMBER,
          description: 'Optional max characters to read (default 12000).',
        },
      },
      required: ['targetPath'],
    },
  },
  {
    name: 'filesystem_write',
    description:
      'Create or update a text file inside the workspace and record the previous state on Trisha undo stack.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetPath: {
          type: Type.STRING,
          description: 'Workspace-relative path to write.',
        },
        content: {
          type: Type.STRING,
          description: 'Complete file content to write.',
        },
      },
      required: ['targetPath', 'content'],
    },
  },
  {
    name: 'filesystem_search',
    description:
      'Search workspace filenames or text content (Trisha filesystem_agent + DeepSeek Harness tool-fs-search).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Text or filename pattern to search for.',
        },
        subdir: {
          type: Type.STRING,
          description: 'Optional subdirectory to scope search (e.g. "trisha-agent").',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'undo_last_action',
    description: 'Revert the most recent file write/create made by Trisha.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: {
          type: Type.STRING,
          description: 'Short explanation of why the action is being reverted.',
        },
      },
      required: ['reason'],
    },
  },
  {
    name: 'save_memory',
    description: 'Persist an important fact about the user, preferences, projects, or language into Trisha memory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description: 'Category such as identity, preferences, projects, notes.',
        },
        key: {
          type: Type.STRING,
          description: 'Key name inside the category.',
        },
        value: {
          type: Type.STRING,
          description: 'Value to remember.',
        },
      },
      required: ['category', 'key', 'value'],
    },
  },
  {
    name: 'recall_memory',
    description: 'Search or read Trisha persistent memory across all stored categories.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Optional keyword to filter stored memory entries; leave empty to return all.',
        },
      },
    },
  },
  {
    name: 'system_telemetry',
    description: 'Return real-time CPU, RAM, network, process count, uptime, platform, and runtime versions.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includeDiscovery: {
          type: Type.BOOLEAN,
          description: 'If true, also include discovered installed packages and Trisha/DSH runtime inventory.',
        },
      },
    },
  },
  {
    name: 'task_graph_update',
    description: 'Publish a structured multi-step autonomous execution plan (Trisha task_graph) to the user HUD.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        goal: {
          type: Type.STRING,
          description: 'High-level goal being executed.',
        },
        steps: {
          type: Type.ARRAY,
          description: 'Ordered steps in the task graph.',
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              title: { type: Type.STRING },
              status: { type: Type.STRING, description: 'pending | in_progress | done | failed' },
              detail: { type: Type.STRING },
            },
            required: ['id', 'title', 'status'],
          },
        },
      },
      required: ['goal', 'steps'],
    },
  },
  {
    name: 'deepseek_harness_inspect',
    description:
      'Inspect the live DeepSeek Harness (@deepseek-ai/dsh) Cordis runtime, installed plugin packages, and active web profile configuration.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        section: {
          type: Type.STRING,
          description: 'One of: status, plugins, config, models.',
        },
      },
      required: ['section'],
    },
  },
];

export class UnifiedAgentEngine {
  private settings: TrishaSettings;
  private memory: MemoryStore;
  private history: Content[] = [];
  private uploads: UploadedFileRecord[] = [];
  private undoStack: UndoRecord[] = [];
  private listeners = new Set<(event: AgentEvent) => void>();
  private activeAbort: AbortController | null = null;
  private isDshOnline: () => boolean;

  constructor(isDshOnline: () => boolean) {
    ensureDataDirs();
    this.isDshOnline = isDshOnline;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...loadJsonFile<Partial<TrishaSettings>>(SETTINGS_PATH, {}),
    };
    if (!ALLOWED_MODELS.has(this.settings.model)) {
      this.settings.model = DEFAULT_SETTINGS.model;
    }
    this.memory = loadJsonFile<MemoryStore>(MEMORY_PATH, {});
  }

  subscribe(listener: (event: AgentEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: AgentEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // ignore broken SSE subscribers
      }
    }
  }

  getSettings(): TrishaSettings {
    return { ...this.settings };
  }

  updateSettings(patch: Partial<TrishaSettings>): TrishaSettings {
    const next: TrishaSettings = { ...this.settings };
    if (typeof patch.assistantName === 'string' && patch.assistantName.trim()) {
      next.assistantName = patch.assistantName.trim().slice(0, 32);
    }
    if (typeof patch.userName === 'string' && patch.userName.trim()) {
      next.userName = patch.userName.trim().slice(0, 40);
    }
    if (typeof patch.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.accentColor.trim())) {
      next.accentColor = patch.accentColor.trim();
    }
    if (typeof patch.model === 'string' && ALLOWED_MODELS.has(patch.model)) {
      next.model = patch.model;
    }
    if (
      patch.mode === 'Executive' ||
      patch.mode === 'Autonomous' ||
      patch.mode === 'Research' ||
      patch.mode === 'DeepSeek Harness'
    ) {
      next.mode = patch.mode;
    }
    if (typeof patch.ttsEnabled === 'boolean') next.ttsEnabled = patch.ttsEnabled;
    if (typeof patch.morningBriefEnabled === 'boolean') next.morningBriefEnabled = patch.morningBriefEnabled;
    if (typeof patch.remoteEnabled === 'boolean') next.remoteEnabled = patch.remoteEnabled;
    if (typeof patch.wakeEnabled === 'boolean') next.wakeEnabled = patch.wakeEnabled;

    this.settings = next;
    saveJsonFile(SETTINGS_PATH, this.settings);
    this.emit({ type: 'settings', payload: this.settings as unknown as Record<string, unknown> });
    return this.getSettings();
  }

  getMemory(): MemoryStore {
    return structuredClone(this.memory);
  }

  getUploads(): UploadedFileRecord[] {
    return [...this.uploads];
  }

  registerUpload(name: string, mimeType: string, contentBase64: string): UploadedFileRecord {
    ensureDataDirs();
    const safeBase = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_') || 'upload.bin';
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const savedPath = path.join(UPLOADS_DIR, `${id}-${safeBase}`);
    const buffer = Buffer.from(contentBase64, 'base64');
    fs.writeFileSync(savedPath, buffer);

    const record: UploadedFileRecord = {
      id,
      name: safeBase,
      mimeType: mimeType || 'application/octet-stream',
      size: buffer.length,
      savedPath,
      uploadedAt: new Date().toISOString(),
    };
    this.uploads.push(record);
    if (this.uploads.length > 12) this.uploads.shift();
    return record;
  }

  interrupt(): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    this.emit({ type: 'state', payload: { state: 'IDLE' } });
  }

  private getGeminiClient(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        'GEMINI_API_KEY is not configured yet. Open AI Studio Settings > Secrets and add GEMINI_API_KEY to activate live AI responses.',
      );
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  private buildSystemInstruction(): string {
    const basePrompt = loadTrishaBasePrompt();
    const trishaActions = listTrishaActions().map((a) => a.name);
    const dshPackages = listDeepSeekHarnessPackages();
    const memorySummary = JSON.stringify(this.memory);
    const uploadedSummary =
      this.uploads.length > 0
        ? this.uploads.map((u) => `- ${u.name} (${u.mimeType}, ${u.size} bytes)`).join('\n')
        : 'None';

    return `${basePrompt}

UNIFIED MASTERCLASS ARCHITECTURE (TRISHA AGENT × DEEPSEEK HARNESS):
- Assistant Name: ${this.settings.assistantName}
- User Name: ${this.settings.userName}
- Active Mode: ${this.settings.mode}
- Active Model: ${this.settings.model}
- DeepSeek Harness Runtime (@deepseek-ai/dsh): ${this.isDshOnline() ? 'ONLINE (live at /dsh/ with ' + dshPackages.length + ' Cordis packages)' : 'STARTING'}
- Imported Trisha Repository: ./trisha-agent/ (${trishaActions.length} autonomous Python action modules preserved)
- Currently Uploaded Files:
${uploadedSummary}
- Persistent Memory Snapshot:
${memorySummary}

OPERATIONAL DIRECTIVES FOR THIS UNIFIED WORKSPACE:
- You combine Trisha's executive voice/HUD persona, persistent memory, task graph planning, and undo stack WITH DeepSeek Harness's Cordis plugin architecture, terminal/filesystem execution, and Gemini 4 hybrid search + tool calling.
- For complex multi-step requests, call \`task_graph_update\` to outline and track your steps, execute real tools (\`terminal_exec\`, \`filesystem_read\`, \`filesystem_write\`, \`filesystem_search\`, \`system_telemetry\`, \`deepseek_harness_inspect\`, Google Search, URL Context), and deliver verified, complete answers.
- When referencing DeepSeek Harness's full IDE/plugin workbench, mention that the user can open "DeepSeek Harness Studio" directly from the Controls drawer (top-left menu) or cycle the Mode button.
- Keep responses sharp, well-structured, and free of empty filler.`;
  }

  private async executeTool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    this.emit({
      type: 'log',
      payload: {
        kind: 'sys',
        tag: name,
        text: `Executing ${name}(${JSON.stringify(args).slice(0, 140)})`,
      },
    });

    switch (name) {
      case 'terminal_exec': {
        const command = String(args.command ?? '').trim();
        if (!command) return { error: 'command is required' };
        const cwd = args.cwd ? resolveWorkspacePath(String(args.cwd)) : ROOT_DIR;
        try {
          const { stdout, stderr } = await execFileAsync('bash', ['-lc', command], {
            cwd,
            timeout: 20_000,
            maxBuffer: 512 * 1024,
          });
          return {
            exitCode: 0,
            stdout: stdout.slice(0, 8000),
            stderr: stderr.slice(0, 4000),
          };
        } catch (err: unknown) {
          const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
          return {
            exitCode: e.code ?? 1,
            stdout: (e.stdout ?? '').slice(0, 4000),
            stderr: (e.stderr ?? e.message ?? 'Execution failed').slice(0, 4000),
          };
        }
      }

      case 'filesystem_read': {
        const target = resolveWorkspacePath(String(args.targetPath ?? '.'));
        const maxChars = Math.min(30_000, Math.max(500, Number(args.maxChars ?? 12_000)));
        if (!fs.existsSync(target)) return { error: `Path does not exist: ${args.targetPath}` };
        const stat = fs.statSync(target);
        if (stat.isDirectory()) {
          const entries = fs.readdirSync(target, { withFileTypes: true }).map((entry) => ({
            name: entry.name,
            type: entry.isDirectory() ? 'dir' : 'file',
          }));
          return { path: path.relative(ROOT_DIR, target) || '.', type: 'directory', entries: entries.slice(0, 200) };
        }
        const raw = fs.readFileSync(target, 'utf8');
        return {
          path: path.relative(ROOT_DIR, target),
          type: 'file',
          bytes: stat.size,
          truncated: raw.length > maxChars,
          content: raw.slice(0, maxChars),
        };
      }

      case 'filesystem_write': {
        const target = resolveWorkspacePath(String(args.targetPath ?? ''));
        const content = String(args.content ?? '');
        const existed = fs.existsSync(target);
        const previousContent = existed ? fs.readFileSync(target, 'utf8') : null;
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content, 'utf8');

        this.undoStack.push({
          id: `${Date.now()}`,
          action: existed ? 'write' : 'create',
          filePath: target,
          previousContent,
          timestamp: new Date().toISOString(),
        });
        if (this.undoStack.length > 30) this.undoStack.shift();

        return {
          ok: true,
          path: path.relative(ROOT_DIR, target),
          bytes: Buffer.byteLength(content, 'utf8'),
          undoAvailable: true,
        };
      }

      case 'filesystem_search': {
        const query = String(args.query ?? '').trim();
        if (!query) return { error: 'query is required' };
        const base = args.subdir ? resolveWorkspacePath(String(args.subdir)) : ROOT_DIR;
        try {
          const { stdout } = await execFileAsync(
            'grep',
            ['-rnI', '--exclude-dir=node_modules', '--exclude-dir=.git', '--max-count=3', query, base],
            { timeout: 10_000, maxBuffer: 256 * 1024 },
          );
          const lines = stdout
            .split('\n')
            .filter(Boolean)
            .slice(0, 40)
            .map((line) => line.replace(`${ROOT_DIR}/`, ''));
          return { matches: lines, count: lines.length };
        } catch {
          return { matches: [], count: 0 };
        }
      }

      case 'undo_last_action': {
        const last = this.undoStack.pop();
        if (!last) return { ok: false, message: 'Undo stack is empty.' };
        if (last.previousContent === null) {
          if (fs.existsSync(last.filePath)) fs.unlinkSync(last.filePath);
        } else {
          fs.writeFileSync(last.filePath, last.previousContent, 'utf8');
        }
        return {
          ok: true,
          revertedPath: path.relative(ROOT_DIR, last.filePath),
          action: last.action,
        };
      }

      case 'save_memory': {
        const category = String(args.category ?? 'notes').trim() || 'notes';
        const key = String(args.key ?? '').trim();
        const value = String(args.value ?? '').trim();
        if (!key) return { error: 'key is required' };
        if (!this.memory[category]) this.memory[category] = {};
        this.memory[category][key] = { value, updatedAt: new Date().toISOString() };
        saveJsonFile(MEMORY_PATH, this.memory);
        return { saved: true, category, key, value };
      }

      case 'recall_memory': {
        const query = String(args.query ?? '').trim().toLowerCase();
        if (!query) return { memory: this.memory };
        const filtered: MemoryStore = {};
        for (const [cat, entries] of Object.entries(this.memory)) {
          for (const [k, item] of Object.entries(entries)) {
            if (
              cat.toLowerCase().includes(query) ||
              k.toLowerCase().includes(query) ||
              item.value.toLowerCase().includes(query)
            ) {
              if (!filtered[cat]) filtered[cat] = {};
              filtered[cat][k] = item;
            }
          }
        }
        return { memory: filtered };
      }

      case 'system_telemetry': {
        const metrics = collectSystemMetrics(this.isDshOnline());
        if (args.includeDiscovery) {
          return {
            metrics,
            trishaActionsCount: listTrishaActions().length,
            deepseekHarnessPackagesCount: listDeepSeekHarnessPackages().length,
            workspaceRoot: ROOT_DIR,
          };
        }
        return { metrics };
      }

      case 'task_graph_update': {
        const goal = String(args.goal ?? 'Task Plan');
        const steps = Array.isArray(args.steps) ? (args.steps as TaskStep[]) : [];
        const lines = steps.map((s, idx) => {
          const icon =
            s.status === 'done'
              ? '[DONE]'
              : s.status === 'in_progress'
                ? '[RUN ]'
                : s.status === 'failed'
                  ? '[FAIL]'
                  : '[WAIT]';
          return `${idx + 1}. ${icon} ${s.title}${s.detail ? ` — ${s.detail}` : ''}`;
        });
        this.emit({
          type: 'report',
          payload: { title: `Task Graph · ${goal}`, body: lines.join('\n') || 'No steps provided.' },
        });
        this.emit({ type: 'task_graph', payload: { goal, steps } });
        return { updated: true, stepCount: steps.length };
      }

      case 'deepseek_harness_inspect': {
        const section = String(args.section ?? 'status');
        const packages = listDeepSeekHarnessPackages();
        if (section === 'plugins') {
          return {
            online: this.isDshOnline(),
            totalPackages: packages.length,
            plugins: packages.slice(0, 60).map((p) => `${p.name}@${p.version}`),
          };
        }
        if (section === 'config' || section === 'models') {
          try {
            const { stdout } = await execFileAsync(process.execPath, [DSH_BIN, '--profile', 'web', '--dump-config'], {
              cwd: ROOT_DIR,
              timeout: 10_000,
              maxBuffer: 1024 * 1024,
            });
            const snippet =
              section === 'models'
                ? stdout
                    .split('\n')
                    .filter((l) => /llm|google|gemini|deepseek|provider|model/i.test(l))
                    .slice(0, 60)
                    .join('\n')
                : stdout.slice(0, 5000);
            return { online: this.isDshOnline(), config: snippet };
          } catch (err: unknown) {
            return { online: this.isDshOnline(), error: err instanceof Error ? err.message : String(err) };
          }
        }
        return {
          online: this.isDshOnline(),
          studioUrl: '/dsh/',
          totalPackages: packages.length,
          defaultProfile: 'web',
          geminiProviderConfigured: true,
        };
      }

      default:
        return { error: `Unknown tool: ${name}` };
    }
  }

  private buildUploadParts(): Part[] {
    const parts: Part[] = [];
    // Attach up to 3 most recently uploaded files if not yet consumed
    const recent = this.uploads.slice(-3);
    for (const file of recent) {
      if (!fs.existsSync(file.savedPath)) continue;
      if (
        file.mimeType.startsWith('image/') ||
        file.mimeType === 'application/pdf' ||
        file.mimeType.startsWith('audio/')
      ) {
        if (file.size <= 8 * 1024 * 1024) {
          parts.push({
            inlineData: {
              mimeType: file.mimeType,
              data: fs.readFileSync(file.savedPath).toString('base64'),
            },
          });
        }
      } else if (file.size <= 256 * 1024) {
        const text = fs.readFileSync(file.savedPath, 'utf8');
        parts.push({
          text: `[Attached file: ${file.name} (${file.mimeType})]\n${text.slice(0, 16_000)}`,
        });
      }
    }
    return parts;
  }

  async runCommand(userText: string): Promise<{ reply: string; sources: Array<{ title: string; uri: string }> }> {
    const trimmed = userText.trim();
    if (!trimmed) return { reply: '', sources: [] };

    if (this.activeAbort) {
      this.activeAbort.abort();
    }
    const abort = new AbortController();
    this.activeAbort = abort;

    this.emit({ type: 'state', payload: { state: 'THINKING' } });

    try {
      const ai = this.getGeminiClient();
      const userParts: Part[] = [{ text: trimmed }, ...this.buildUploadParts()];
      const contents: Content[] = [...this.history.slice(-16), { role: 'user', parts: userParts }];

      const tools = [
        { googleSearch: {} },
        { urlContext: {} },
        { functionDeclarations: FUNCTION_DECLARATIONS },
      ];
      const toolConfig = { includeServerSideToolInvocations: true };

      let finalText = '';
      const collectedSources: Array<{ title: string; uri: string }> = [];

      for (let round = 0; round < 8; round++) {
        if (abort.signal.aborted) {
          throw new Error('Interrupted by user.');
        }

        const response = await ai.models.generateContent({
          model: this.settings.model,
          contents,
          config: {
            systemInstruction: this.buildSystemInstruction(),
            tools,
            toolConfig,
          },
        });

        const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (Array.isArray(groundingChunks)) {
          for (const chunk of groundingChunks) {
            if (chunk.web?.uri) {
              collectedSources.push({
                title: chunk.web.title || chunk.web.uri,
                uri: chunk.web.uri,
              });
            }
          }
        }

        const modelContent = response.candidates?.[0]?.content;
        if (modelContent) {
          contents.push(modelContent);
        }

        const functionCalls = response.functionCalls;
        if (functionCalls && functionCalls.length > 0) {
          const responseParts: Part[] = [];
          for (const call of functionCalls) {
            const toolName = call.name ?? 'unknown';
            const toolArgs = (call.args ?? {}) as Record<string, unknown>;
            const result = await this.executeTool(toolName, toolArgs);
            responseParts.push({
              functionResponse: {
                id: call.id,
                name: toolName,
                response: { result },
              },
            });
          }
          contents.push({ role: 'user', parts: responseParts });
          continue;
        }

        finalText = (response.text ?? '').trim();
        break;
      }

      if (!finalText) {
        finalText = 'Completed the requested operations.';
      }

      this.history.push({ role: 'user', parts: [{ text: trimmed }] });
      this.history.push({ role: 'model', parts: [{ text: finalText }] });
      if (this.history.length > 32) {
        this.history = this.history.slice(-32);
      }

      // Deduplicate grounding sources
      const uniqueSources = Array.from(
        new Map(collectedSources.map((s) => [s.uri, s])).values(),
      ).slice(0, 8);

      this.emit({ type: 'state', payload: { state: 'SPEAKING' } });
      this.emit({ type: 'audio', payload: { level: 0.65 } });
      this.emit({ type: 'log', payload: { kind: 'ai', text: finalText } });

      if (uniqueSources.length > 0) {
        const sourceLines = uniqueSources.map((s) => `• ${s.title}\n  ${s.uri}`).join('\n');
        this.emit({
          type: 'report',
          payload: { title: 'Verified Web Sources', body: sourceLines },
        });
      }

      setTimeout(() => {
        if (!abort.signal.aborted) {
          this.emit({ type: 'state', payload: { state: 'IDLE' } });
        }
      }, 900);

      return { reply: finalText, sources: uniqueSources };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      let friendly = msg;
      if (/API_KEY_INVALID|PERMISSION_DENIED|403|400/.test(msg) && /key|auth|permission/i.test(msg)) {
        friendly = 'Gemini API key error — please check your GEMINI_API_KEY in AI Studio Settings > Secrets.';
      } else if (/RESOURCE_EXHAUSTED|429/.test(msg)) {
        friendly = 'Gemini quota exceeded (429). Try switching to gemini-4-hydrogen or check billing in Settings > Secrets.';
      }
      this.emit({ type: 'log', payload: { kind: 'sys', tag: 'Error', text: friendly } });
      this.emit({ type: 'state', payload: { state: 'IDLE' } });
      throw new Error(friendly);
    } finally {
      if (this.activeAbort === abort) {
        this.activeAbort = null;
      }
    }
  }

  async runMorningBrief(): Promise<string> {
    const prompt =
      'Deliver a concise, crisp Morning Briefing right now: greet warmly, note the current date/time, summarize our workspace status (Trisha Agent + DeepSeek Harness) using system_telemetry, and highlight 3 top technology headlines via Google Search.';
    const { reply } = await this.runCommand(prompt);
    return reply;
  }
}
