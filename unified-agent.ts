import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
  type Part,
} from '@google/genai';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TRISHA_DIR = path.join(ROOT_DIR, 'trisha-agent');
const DATA_DIR = path.join(ROOT_DIR, '.your-agent');
const LEGACY_DATA_DIR = path.join(ROOT_DIR, '.trisha-data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const SKILLS_DIR = path.join(DATA_DIR, 'skills');
const MEMORY_PATH = path.join(DATA_DIR, 'memory.json');
const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');
const SESSIONS_PATH = path.join(DATA_DIR, 'sessions.json');
const REMINDERS_PATH = path.join(DATA_DIR, 'reminders.json');
const MONITORS_PATH = path.join(DATA_DIR, 'monitors.json');
const DSH_BIN = path.join(ROOT_DIR, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');

export type AgentMode = 'Executive' | 'Plan Mode' | 'Autonomous' | 'Research';
export type PermissionPolicy = 'standard' | 'safe' | 'autonomous';
export type AgentPreset = 'Unified Core' | 'Full-Stack Engineer' | 'Deep Researcher' | 'Executive Assistant';

export interface AgentSettings {
  assistantName: string;
  userName: string;
  accentColor: string;
  model: string;
  mode: AgentMode;
  permissionPolicy: PermissionPolicy;
  preset: AgentPreset;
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
  action: 'write' | 'create' | 'patch';
  filePath: string;
  previousContent: string | null;
  timestamp: string;
}

export interface TodoItem {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'done' | 'failed';
  detail?: string;
}

export interface CheckpointRecord {
  id: string;
  label: string;
  createdAt: string;
  historyLength: number;
  todos: TodoItem[];
  fileSnapshots: Array<{ path: string; existed: boolean; content: string | null }>;
}

export interface JournalRecord {
  id: string;
  kind: 'you' | 'ai' | 'sys' | 'report' | 'diff';
  text: string;
  tag?: string;
  title?: string;
  timestamp: string;
}

export interface SessionRecord {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  cwd: string;
  history: Content[];
  journal: JournalRecord[];
  todos: TodoItem[];
  checkpoints: CheckpointRecord[];
  summary?: string;
}

export interface ReminderRecord {
  id: string;
  text: string;
  dueAt: string;
  completed: boolean;
  fired: boolean;
  createdAt: string;
}

export interface MonitorRecord {
  id: string;
  topic: string;
  createdAt: string;
  lastCheckedAt?: string;
  lastSummary?: string;
}

export interface BackgroundJobRecord {
  id: string;
  command: string;
  cwd: string;
  pid: number | null;
  status: 'running' | 'completed' | 'failed' | 'stopped';
  startedAt: string;
  endedAt?: string;
  exitCode: number | null;
  output: string;
}

export interface SubAgentRunRecord {
  id: string;
  role: string;
  task: string;
  status: 'running' | 'done' | 'failed';
  startedAt: string;
  endedAt?: string;
  result?: string;
}

export interface PendingApproval {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  summary: string;
  createdAt: string;
}

export interface SkillRecord {
  id: string;
  name: string;
  description: string;
  content: string;
  source: 'custom' | 'builtin';
  enabled: boolean;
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
  type:
    | 'state'
    | 'log'
    | 'report'
    | 'diff'
    | 'audio'
    | 'metrics'
    | 'settings'
    | 'todos'
    | 'jobs'
    | 'subagents'
    | 'sessions'
    | 'reminders'
    | 'monitors'
    | 'uploads'
    | 'approval_request'
    | 'approval_resolved'
    | 'plan_proposal';
  payload: Record<string, unknown>;
}

export type MemoryStore = Record<string, Record<string, { value: string; updatedAt: string }>>;

const ALLOWED_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
]);

const MUTATING_TOOLS = new Set([
  'terminal_exec',
  'filesystem_write',
  'str_replace_edit',
  'start_background_job',
  'undo_last_action',
]);

const SHELL_TOOLS = new Set(['terminal_exec', 'start_background_job']);

const DEFAULT_SETTINGS: AgentSettings = {
  assistantName: 'Your-Agent',
  userName: 'User',
  accentColor: '#E8451C',
  model: 'gemini-4-hydrogen',
  mode: 'Executive',
  permissionPolicy: 'autonomous',
  preset: 'Unified Core',
  ttsEnabled: false,
  morningBriefEnabled: true,
  remoteEnabled: true,
  wakeEnabled: true,
};

const PRESET_DIRECTIVES: Record<AgentPreset, string> = {
  'Unified Core':
    'Balance executive responsiveness with rigorous engineering execution, research grounding, and proactive organization.',
  'Full-Stack Engineer':
    'Prioritize code quality, precision patches via str_replace_edit, verification via terminal_exec/tests, git hygiene, and clean architecture.',
  'Deep Researcher':
    'Prioritize multi-angle Google Search & URL Context synthesis, source verification, structured comparisons, and spawning researcher sub-agents.',
  'Executive Assistant':
    'Prioritize concise briefings, proactive reminders, topic monitors, persistent memory hygiene, and rapid decision support.',
};

function ensureDataDirs(): void {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  fs.mkdirSync(SKILLS_DIR, { recursive: true });

  // Migrate legacy memory/settings if present on first boot
  if (!fs.existsSync(MEMORY_PATH) && fs.existsSync(path.join(LEGACY_DATA_DIR, 'memory.json'))) {
    try {
      fs.copyFileSync(path.join(LEGACY_DATA_DIR, 'memory.json'), MEMORY_PATH);
    } catch {
      // ignore
    }
  }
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

function resolveWorkspacePath(targetPath: string, baseDir: string = ROOT_DIR): string {
  const normalized = path.resolve(baseDir, targetPath || '.');
  if (normalized !== ROOT_DIR && !normalized.startsWith(`${ROOT_DIR}${path.sep}`)) {
    throw new Error('Access denied: path must remain inside the project workspace.');
  }
  return normalized;
}

function loadTrishaBasePrompt(): string {
  const promptPath = path.join(TRISHA_DIR, 'core', 'prompt.txt');
  try {
    return fs.readFileSync(promptPath, 'utf8').replace(/\bTRISHA\b/g, 'Your-Agent');
  } catch {
    return 'You are Your-Agent — a unified, razor-sharp autonomous assistant and engineering workstation.';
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

function buildCompactDiff(filePath: string, oldStr: string, newStr: string): string {
  const oldLines = oldStr.split('\n').map((l) => `- ${l}`);
  const newLines = newStr.split('\n').map((l) => `+ ${l}`);
  return `--- ${filePath}\n+++ ${filePath}\n${oldLines.join('\n')}\n${newLines.join('\n')}`;
}

// Live OS telemetry tracking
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
      'Execute a shell command in the session working directory (persistent cwd across calls). Use cd inside command or pass cwd to change directories.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        command: { type: Type.STRING, description: 'Bash command to run.' },
        cwd: { type: Type.STRING, description: 'Optional workspace-relative working directory.' },
      },
      required: ['command'],
    },
  },
  {
    name: 'filesystem_read',
    description: 'Read a file (optionally by line range) or list directory contents inside the workspace.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetPath: { type: Type.STRING, description: 'Workspace-relative path.' },
        startLine: { type: Type.NUMBER, description: 'Optional 1-indexed start line.' },
        endLine: { type: Type.NUMBER, description: 'Optional 1-indexed end line.' },
      },
      required: ['targetPath'],
    },
  },
  {
    name: 'filesystem_write',
    description: 'Create or overwrite a workspace file and record previous state on the Undo Stack.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetPath: { type: Type.STRING, description: 'Workspace-relative file path.' },
        content: { type: Type.STRING, description: 'Full file content.' },
      },
      required: ['targetPath', 'content'],
    },
  },
  {
    name: 'str_replace_edit',
    description:
      'Precision patch editor (DeepSeek Harness str_replace_editor): replace an exact unique text block in a workspace file and emit a live diff.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetPath: { type: Type.STRING, description: 'Workspace-relative file path.' },
        oldText: { type: Type.STRING, description: 'Exact existing text to replace.' },
        newText: { type: Type.STRING, description: 'Replacement text.' },
      },
      required: ['targetPath', 'oldText', 'newText'],
    },
  },
  {
    name: 'filesystem_search',
    description: 'Search text or symbols across workspace files (excluding node_modules and .git).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Pattern or keyword to search for.' },
        subdir: { type: Type.STRING, description: 'Optional subdirectory to scope search.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'git_inspect',
    description: 'Inspect repository git status, diff, or recent commit log.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'One of: status, diff, log.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'undo_last_action',
    description: 'Revert the most recent file write or patch made by Your-Agent.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING, description: 'Why the edit is being reverted.' },
      },
      required: ['reason'],
    },
  },
  {
    name: 'start_background_job',
    description:
      'Start a long-running shell process in the background (DeepSeek Harness Jobs) and capture live output.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        command: { type: Type.STRING, description: 'Command to run in background.' },
        cwd: { type: Type.STRING, description: 'Optional workspace-relative working directory.' },
      },
      required: ['command'],
    },
  },
  {
    name: 'manage_background_jobs',
    description: 'List all background jobs, inspect output logs for a jobId, or stop a running job.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'One of: list, inspect, stop.' },
        jobId: { type: Type.STRING, description: 'Target job ID for inspect or stop.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'spawn_subagent',
    description:
      'Spawn a specialized autonomous sub-agent (DeepSeek Harness Sub-Agent / Agent Team) to perform focused research, code review, architecture, or analysis in parallel and return a verified report.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        role: {
          type: Type.STRING,
          description: 'Specialist role, e.g. Researcher, Code Reviewer, Architect, Analyst, Debugger.',
        },
        task: { type: Type.STRING, description: 'Clear task specification for the sub-agent.' },
      },
      required: ['role', 'task'],
    },
  },
  {
    name: 'todo_manage',
    description:
      'Publish or update the live Task Graph / Todo checklist in the Your-Agent HUD (Trisha Task Graph + DeepSeek Harness Todo/Plan).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        goal: { type: Type.STRING, description: 'Title of the goal or plan.' },
        items: {
          type: Type.ARRAY,
          description: 'Ordered checklist items.',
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
      required: ['goal', 'items'],
    },
  },
  {
    name: 'session_checkpoint',
    description:
      'Create, list, or restore named session checkpoints (DeepSeek Harness Checkpoints) snapshotting conversation, tasks, and tracked files.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'One of: create, list, restore.' },
        label: { type: Type.STRING, description: 'Checkpoint name for create.' },
        checkpointId: { type: Type.STRING, description: 'Checkpoint ID for restore.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'save_memory',
    description: 'Save an important fact, preference, language, or project detail into persistent cross-session memory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: { type: Type.STRING, description: 'Category (identity, preferences, projects, language, notes).' },
        key: { type: Type.STRING, description: 'Entry key.' },
        value: { type: Type.STRING, description: 'Value to remember.' },
      },
      required: ['category', 'key', 'value'],
    },
  },
  {
    name: 'recall_memory',
    description: 'Read or search persistent cross-session memory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Optional search filter; omit for all memory.' },
      },
    },
  },
  {
    name: 'manage_reminders',
    description: 'Add, list, complete, or delete scheduled reminders (Trisha Smart Reminders).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'One of: add, list, complete, delete.' },
        text: { type: Type.STRING, description: 'Reminder message (for add).' },
        inMinutes: { type: Type.NUMBER, description: 'Optional minutes from now (for add).' },
        dueAt: { type: Type.STRING, description: 'Optional ISO timestamp (for add).' },
        reminderId: { type: Type.STRING, description: 'Target reminder ID (for complete/delete).' },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_monitors',
    description:
      'Watch topics in the background and check for fresh news/updates (Trisha Background Monitoring).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'One of: add, list, check, delete.' },
        topic: { type: Type.STRING, description: 'Topic to watch (for add).' },
        monitorId: { type: Type.STRING, description: 'Target monitor ID (for check/delete).' },
      },
      required: ['action'],
    },
  },
  {
    name: 'system_telemetry',
    description: 'Fetch real-time CPU, RAM, network, process count, uptime, platform, and runtime inventory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includeDiscovery: { type: Type.BOOLEAN, description: 'Include workspace & plugin inventory.' },
      },
    },
  },
  {
    name: 'manage_skills',
    description: 'List, read, or save reusable markdown Skills in .your-agent/skills/ (DeepSeek Harness Skills).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'One of: list, read, create.' },
        name: { type: Type.STRING, description: 'Skill name.' },
        description: { type: Type.STRING, description: 'Short skill description (for create).' },
        content: { type: Type.STRING, description: 'Markdown instructions (for create).' },
      },
      required: ['action'],
    },
  },
  {
    name: 'deepseek_harness_inspect',
    description: 'Inspect the live DeepSeek Harness (@deepseek-ai/dsh) Cordis runtime, plugins, models, or config.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        section: { type: Type.STRING, description: 'One of: status, plugins, config, models.' },
      },
      required: ['section'],
    },
  },
];

// Read-only subset given to sub-agents so they stay fast and safe
const SUBAGENT_TOOLS = FUNCTION_DECLARATIONS.filter((fn) =>
  ['filesystem_read', 'filesystem_search', 'git_inspect', 'recall_memory', 'system_telemetry', 'deepseek_harness_inspect'].includes(
    fn.name ?? '',
  ),
);

export class UnifiedAgentEngine {
  private settings: AgentSettings;
  private memory: MemoryStore;
  private sessions: SessionRecord[];
  private activeSessionId: string;
  private reminders: ReminderRecord[];
  private monitors: MonitorRecord[];
  private uploads: UploadedFileRecord[] = [];
  private undoStack: UndoRecord[] = [];
  private jobs = new Map<string, { record: BackgroundJobRecord; child: ChildProcess | null }>();
  private subagents: SubAgentRunRecord[] = [];
  private sessionApprovedTools = new Set<string>();
  private pendingApprovals = new Map<
    string,
    { info: PendingApproval; resolve: (decision: 'allow_once' | 'allow_session' | 'deny') => void }
  >();
  private listeners = new Set<(event: AgentEvent) => void>();
  private activeAbort: AbortController | null = null;
  private isDshOnline: () => boolean;
  private reminderTimer: NodeJS.Timeout;

  constructor(isDshOnline: () => boolean) {
    ensureDataDirs();
    this.isDshOnline = isDshOnline;

    const loadedSettings = loadJsonFile<Partial<AgentSettings>>(SETTINGS_PATH, {});
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...loadedSettings,
    };
    if (!ALLOWED_MODELS.has(this.settings.model)) {
      this.settings.model = DEFAULT_SETTINGS.model;
    }

    this.memory = loadJsonFile<MemoryStore>(MEMORY_PATH, {});
    this.reminders = loadJsonFile<ReminderRecord[]>(REMINDERS_PATH, []);
    this.monitors = loadJsonFile<MonitorRecord[]>(MONITORS_PATH, []);

    const loadedSessions = loadJsonFile<SessionRecord[]>(SESSIONS_PATH, []);
    if (loadedSessions.length > 0) {
      this.sessions = loadedSessions;
      this.activeSessionId = loadedSessions[0].id;
    } else {
      const initial = this.createSessionObject('Main Workspace');
      this.sessions = [initial];
      this.activeSessionId = initial.id;
      this.persistSessions();
    }

    this.reminderTimer = setInterval(() => this.checkDueReminders(), 15_000);
    this.reminderTimer.unref();
  }

  dispose(): void {
    clearInterval(this.reminderTimer);
    for (const entry of this.jobs.values()) {
      if (entry.child && !entry.child.killed) {
        entry.child.kill('SIGTERM');
      }
    }
  }

  private createSessionObject(title: string): SessionRecord {
    const now = new Date().toISOString();
    return {
      id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      createdAt: now,
      updatedAt: now,
      cwd: '.',
      history: [],
      journal: [
        {
          id: `j-${Date.now()}`,
          kind: 'sys',
          tag: 'Your-Agent',
          text: 'Unified Trisha × DeepSeek Harness runtime ready — voice, tools, sessions, sub-agents, jobs & memory online.',
          timestamp: now,
        },
      ],
      todos: [],
      checkpoints: [],
    };
  }

  private getActiveSession(): SessionRecord {
    const found = this.sessions.find((s) => s.id === this.activeSessionId);
    if (found) return found;
    const fallback = this.sessions[0] ?? this.createSessionObject('Main Workspace');
    if (this.sessions.length === 0) this.sessions.push(fallback);
    this.activeSessionId = fallback.id;
    return fallback;
  }

  private persistSessions(): void {
    saveJsonFile(SESSIONS_PATH, this.sessions.slice(0, 25));
  }

  private appendJournal(entry: Omit<JournalRecord, 'id' | 'timestamp'>): JournalRecord {
    const session = this.getActiveSession();
    const record: JournalRecord = {
      ...entry,
      id: `j-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    };
    session.journal.push(record);
    if (session.journal.length > 140) {
      session.journal = session.journal.slice(-140);
    }
    session.updatedAt = record.timestamp;
    this.persistSessions();
    return record;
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
        // ignore closed SSE connections
      }
    }
  }

  getSettings(): AgentSettings {
    return { ...this.settings };
  }

  updateSettings(patch: Partial<AgentSettings>): AgentSettings {
    const next: AgentSettings = { ...this.settings };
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
      patch.mode === 'Plan Mode' ||
      patch.mode === 'Autonomous' ||
      patch.mode === 'Research'
    ) {
      next.mode = patch.mode;
    }
    if (
      patch.permissionPolicy === 'standard' ||
      patch.permissionPolicy === 'safe' ||
      patch.permissionPolicy === 'autonomous'
    ) {
      next.permissionPolicy = patch.permissionPolicy;
    }
    if (
      patch.preset === 'Unified Core' ||
      patch.preset === 'Full-Stack Engineer' ||
      patch.preset === 'Deep Researcher' ||
      patch.preset === 'Executive Assistant'
    ) {
      next.preset = patch.preset;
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

  getBootstrapState(): Record<string, unknown> {
    const active = this.getActiveSession();
    return {
      settings: this.getSettings(),
      metrics: collectSystemMetrics(this.isDshOnline()),
      activeSessionId: active.id,
      sessions: this.listSessionsSummary(),
      journal: active.journal,
      todos: active.todos,
      checkpoints: active.checkpoints.map((c) => ({
        id: c.id,
        label: c.label,
        createdAt: c.createdAt,
        historyLength: c.historyLength,
        fileCount: c.fileSnapshots.length,
      })),
      jobs: this.listJobs(),
      subagents: this.listSubAgents(),
      reminders: this.listReminders(),
      monitors: this.listMonitors(),
      memory: this.getMemory(),
      uploads: this.getUploads().map(({ savedPath: _ignored, ...pub }) => pub),
      pendingApprovals: Array.from(this.pendingApprovals.values()).map((p) => p.info),
      skills: this.listSkills(),
      undoCount: this.undoStack.length,
    };
  }

  // ── Sessions & Checkpoints ──────────────────────────────────────────────────
  listSessionsSummary(): Array<{
    id: string;
    title: string;
    updatedAt: string;
    messageCount: number;
    checkpointCount: number;
    cwd: string;
    active: boolean;
  }> {
    return this.sessions.map((s) => ({
      id: s.id,
      title: s.title,
      updatedAt: s.updatedAt,
      messageCount: s.journal.length,
      checkpointCount: s.checkpoints.length,
      cwd: s.cwd,
      active: s.id === this.activeSessionId,
    }));
  }

  createSession(title?: string): SessionRecord {
    const sess = this.createSessionObject(title?.trim() || `Session ${this.sessions.length + 1}`);
    this.sessions.unshift(sess);
    this.activeSessionId = sess.id;
    this.sessionApprovedTools.clear();
    this.persistSessions();
    this.emitSessionsUpdate();
    return sess;
  }

  switchSession(sessionId: string): SessionRecord {
    const target = this.sessions.find((s) => s.id === sessionId);
    if (!target) throw new Error('Session not found.');
    this.activeSessionId = target.id;
    this.sessionApprovedTools.clear();
    this.emitSessionsUpdate();
    return target;
  }

  forkActiveSession(newTitle?: string): SessionRecord {
    const current = this.getActiveSession();
    const now = new Date().toISOString();
    const forked: SessionRecord = {
      id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: newTitle?.trim() || `${current.title} (Fork)`,
      createdAt: now,
      updatedAt: now,
      cwd: current.cwd,
      history: structuredClone(current.history),
      journal: structuredClone(current.journal),
      todos: structuredClone(current.todos),
      checkpoints: structuredClone(current.checkpoints),
    };
    this.sessions.unshift(forked);
    this.activeSessionId = forked.id;
    this.persistSessions();
    this.emitSessionsUpdate();
    return forked;
  }

  deleteSession(sessionId: string): void {
    if (this.sessions.length <= 1) {
      throw new Error('Cannot delete the only remaining session.');
    }
    this.sessions = this.sessions.filter((s) => s.id !== sessionId);
    if (this.activeSessionId === sessionId) {
      this.activeSessionId = this.sessions[0].id;
    }
    this.persistSessions();
    this.emitSessionsUpdate();
  }

  exportSession(sessionId?: string): string {
    const sess = sessionId ? this.sessions.find((s) => s.id === sessionId) : this.getActiveSession();
    if (!sess) throw new Error('Session not found.');
    const lines = [
      `# ${sess.title}`,
      `Exported: ${new Date().toISOString()} | Working Dir: ${sess.cwd}`,
      '',
      ...sess.journal.map((j) => {
        const who = j.kind === 'you' ? 'You' : j.kind === 'ai' ? this.settings.assistantName : j.tag || 'System';
        return `### ${who} (${j.timestamp})\n${j.title ? `**${j.title}**\n` : ''}${j.text}\n`;
      }),
    ];
    return lines.join('\n');
  }

  createCheckpoint(label: string): CheckpointRecord {
    const session = this.getActiveSession();
    const touchedPaths = Array.from(new Set(this.undoStack.map((u) => u.filePath)));
    const fileSnapshots = touchedPaths.map((absPath) => ({
      path: path.relative(ROOT_DIR, absPath),
      existed: fs.existsSync(absPath),
      content: fs.existsSync(absPath) ? fs.readFileSync(absPath, 'utf8') : null,
    }));

    const cp: CheckpointRecord = {
      id: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: label.trim() || `Checkpoint ${session.checkpoints.length + 1}`,
      createdAt: new Date().toISOString(),
      historyLength: session.history.length,
      todos: structuredClone(session.todos),
      fileSnapshots,
    };
    session.checkpoints.unshift(cp);
    if (session.checkpoints.length > 20) session.checkpoints.pop();
    this.persistSessions();
    this.emitSessionsUpdate();
    return cp;
  }

  restoreCheckpoint(checkpointId: string): { label: string; restoredFiles: number } {
    const session = this.getActiveSession();
    const cp = session.checkpoints.find((c) => c.id === checkpointId);
    if (!cp) throw new Error('Checkpoint not found.');

    session.history = session.history.slice(0, cp.historyLength);
    session.todos = structuredClone(cp.todos);

    let restoredFiles = 0;
    for (const snap of cp.fileSnapshots) {
      const abs = resolveWorkspacePath(snap.path);
      if (snap.existed && snap.content !== null) {
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, snap.content, 'utf8');
        restoredFiles++;
      } else if (!snap.existed && fs.existsSync(abs)) {
        fs.unlinkSync(abs);
        restoredFiles++;
      }
    }

    this.appendJournal({
      kind: 'sys',
      tag: 'Checkpoint',
      text: `Restored checkpoint "${cp.label}" (${restoredFiles} file snapshot(s)).`,
    });
    this.emit({ type: 'todos', payload: { items: session.todos } });
    this.emitSessionsUpdate();
    return { label: cp.label, restoredFiles };
  }

  private emitSessionsUpdate(): void {
    const active = this.getActiveSession();
    this.emit({
      type: 'sessions',
      payload: {
        activeSessionId: active.id,
        sessions: this.listSessionsSummary(),
        journal: active.journal,
        todos: active.todos,
        checkpoints: active.checkpoints.map((c) => ({
          id: c.id,
          label: c.label,
          createdAt: c.createdAt,
          historyLength: c.historyLength,
          fileCount: c.fileSnapshots.length,
        })),
      },
    });
  }

  // ── Memory ──────────────────────────────────────────────────────────────────
  getMemory(): MemoryStore {
    return structuredClone(this.memory);
  }

  setMemoryEntry(category: string, key: string, value: string): MemoryStore {
    const cat = category.trim() || 'notes';
    const k = key.trim();
    if (!k) throw new Error('key is required');
    if (!this.memory[cat]) this.memory[cat] = {};
    this.memory[cat][k] = { value: value.trim(), updatedAt: new Date().toISOString() };
    saveJsonFile(MEMORY_PATH, this.memory);
    return this.getMemory();
  }

  deleteMemoryEntry(category: string, key: string): MemoryStore {
    if (this.memory[category]) {
      delete this.memory[category][key];
      if (Object.keys(this.memory[category]).length === 0) {
        delete this.memory[category];
      }
      saveJsonFile(MEMORY_PATH, this.memory);
    }
    return this.getMemory();
  }

  // ── Uploads ─────────────────────────────────────────────────────────────────
  getUploads(): UploadedFileRecord[] {
    return [...this.uploads];
  }

  registerUpload(name: string, mimeType: string, contentBase64: string): UploadedFileRecord {
    ensureDataDirs();
    const safeBase = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_') || 'upload.bin';
    const id = `up-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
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
    this.emit({
      type: 'uploads',
      payload: { uploads: this.uploads.map(({ savedPath: _ignored, ...pub }) => pub) },
    });
    return record;
  }

  removeUpload(id: string): void {
    const idx = this.uploads.findIndex((u) => u.id === id);
    if (idx >= 0) {
      const [removed] = this.uploads.splice(idx, 1);
      try {
        if (fs.existsSync(removed.savedPath)) fs.unlinkSync(removed.savedPath);
      } catch {
        // ignore
      }
      this.emit({
        type: 'uploads',
        payload: { uploads: this.uploads.map(({ savedPath: _ignored, ...pub }) => pub) },
      });
    }
  }

  // ── Todos ───────────────────────────────────────────────────────────────────
  updateTodos(items: TodoItem[], goal?: string): TodoItem[] {
    const session = this.getActiveSession();
    session.todos = items;
    this.persistSessions();
    this.emit({ type: 'todos', payload: { goal, items: session.todos } });
    return session.todos;
  }

  toggleTodoItem(id: string): TodoItem[] {
    const session = this.getActiveSession();
    session.todos = session.todos.map((item) =>
      item.id === id ? { ...item, status: item.status === 'done' ? 'pending' : 'done' } : item,
    );
    this.persistSessions();
    this.emit({ type: 'todos', payload: { items: session.todos } });
    return session.todos;
  }

  // ── Reminders & Background Monitors (Trisha) ────────────────────────────────
  listReminders(): ReminderRecord[] {
    return [...this.reminders];
  }

  addReminder(text: string, dueAtIso?: string, inMinutes?: number): ReminderRecord {
    const dueMs =
      typeof inMinutes === 'number' && Number.isFinite(inMinutes)
        ? Date.now() + Math.max(0.5, inMinutes) * 60_000
        : dueAtIso
          ? Date.parse(dueAtIso) || Date.now() + 15 * 60_000
          : Date.now() + 15 * 60_000;

    const rec: ReminderRecord = {
      id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: text.trim(),
      dueAt: new Date(dueMs).toISOString(),
      completed: false,
      fired: false,
      createdAt: new Date().toISOString(),
    };
    this.reminders.unshift(rec);
    saveJsonFile(REMINDERS_PATH, this.reminders);
    this.emit({ type: 'reminders', payload: { reminders: this.reminders } });
    return rec;
  }

  completeReminder(id: string): ReminderRecord[] {
    this.reminders = this.reminders.map((r) => (r.id === id ? { ...r, completed: !r.completed } : r));
    saveJsonFile(REMINDERS_PATH, this.reminders);
    this.emit({ type: 'reminders', payload: { reminders: this.reminders } });
    return this.reminders;
  }

  deleteReminder(id: string): ReminderRecord[] {
    this.reminders = this.reminders.filter((r) => r.id !== id);
    saveJsonFile(REMINDERS_PATH, this.reminders);
    this.emit({ type: 'reminders', payload: { reminders: this.reminders } });
    return this.reminders;
  }

  private checkDueReminders(): void {
    const now = Date.now();
    let changed = false;
    for (const rem of this.reminders) {
      if (!rem.completed && !rem.fired && Date.parse(rem.dueAt) <= now) {
        rem.fired = true;
        changed = true;
        this.appendJournal({
          kind: 'sys',
          tag: 'Reminder',
          text: `Due now: ${rem.text}`,
        });
        this.emit({
          type: 'log',
          payload: { kind: 'sys', tag: 'Reminder', text: `Due now: ${rem.text}` },
        });
      }
    }
    if (changed) {
      saveJsonFile(REMINDERS_PATH, this.reminders);
      this.emit({ type: 'reminders', payload: { reminders: this.reminders } });
    }
  }

  listMonitors(): MonitorRecord[] {
    return [...this.monitors];
  }

  addMonitor(topic: string): MonitorRecord {
    const rec: MonitorRecord = {
      id: `mon-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      topic: topic.trim(),
      createdAt: new Date().toISOString(),
    };
    this.monitors.unshift(rec);
    saveJsonFile(MONITORS_PATH, this.monitors);
    this.emit({ type: 'monitors', payload: { monitors: this.monitors } });
    return rec;
  }

  deleteMonitor(id: string): MonitorRecord[] {
    this.monitors = this.monitors.filter((m) => m.id !== id);
    saveJsonFile(MONITORS_PATH, this.monitors);
    this.emit({ type: 'monitors', payload: { monitors: this.monitors } });
    return this.monitors;
  }

  async checkMonitor(id: string): Promise<MonitorRecord> {
    const target = this.monitors.find((m) => m.id === id);
    if (!target) throw new Error('Monitor not found.');
    const ai = this.getGeminiClient();
    const res = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Give a crisp 3-bullet update on the latest news and developments about: ${target.topic}`,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });
    target.lastCheckedAt = new Date().toISOString();
    target.lastSummary = (res.text ?? 'No new updates found.').trim();
    saveJsonFile(MONITORS_PATH, this.monitors);
    this.emit({ type: 'monitors', payload: { monitors: this.monitors } });
    return target;
  }

  // ── Background Jobs (DeepSeek Harness) ──────────────────────────────────────
  listJobs(): BackgroundJobRecord[] {
    return Array.from(this.jobs.values()).map((j) => ({ ...j.record }));
  }

  startBackgroundJob(command: string, relCwd?: string): BackgroundJobRecord {
    const session = this.getActiveSession();
    const baseCwd = resolveWorkspacePath(relCwd ?? session.cwd);
    const id = `job-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

    const child = spawn('bash', ['-lc', command], {
      cwd: baseCwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const record: BackgroundJobRecord = {
      id,
      command,
      cwd: path.relative(ROOT_DIR, baseCwd) || '.',
      pid: child.pid ?? null,
      status: 'running',
      startedAt: new Date().toISOString(),
      exitCode: null,
      output: '',
    };

    const appendOutput = (chunk: Buffer) => {
      record.output = (record.output + chunk.toString('utf8')).slice(-12_000);
      this.emit({ type: 'jobs', payload: { jobs: this.listJobs() } });
    };

    child.stdout?.on('data', appendOutput);
    child.stderr?.on('data', appendOutput);
    child.on('exit', (code) => {
      if (record.status === 'running') {
        record.status = code === 0 ? 'completed' : 'failed';
      }
      record.exitCode = code;
      record.endedAt = new Date().toISOString();
      this.emit({ type: 'jobs', payload: { jobs: this.listJobs() } });
    });

    this.jobs.set(id, { record, child });
    this.emit({ type: 'jobs', payload: { jobs: this.listJobs() } });
    return { ...record };
  }

  stopBackgroundJob(jobId: string): BackgroundJobRecord {
    const entry = this.jobs.get(jobId);
    if (!entry) throw new Error(`Job not found: ${jobId}`);
    if (entry.child && !entry.child.killed) {
      entry.child.kill('SIGTERM');
    }
    entry.record.status = 'stopped';
    entry.record.endedAt = new Date().toISOString();
    this.emit({ type: 'jobs', payload: { jobs: this.listJobs() } });
    return { ...entry.record };
  }

  // ── Sub-Agents (DeepSeek Harness) ───────────────────────────────────────────
  listSubAgents(): SubAgentRunRecord[] {
    return [...this.subagents];
  }

  async runSubAgent(role: string, task: string): Promise<SubAgentRunRecord> {
    const run: SubAgentRunRecord = {
      id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      role: role.trim() || 'Specialist',
      task: task.trim(),
      status: 'running',
      startedAt: new Date().toISOString(),
    };
    this.subagents.unshift(run);
    if (this.subagents.length > 20) this.subagents.pop();
    this.emit({ type: 'subagents', payload: { subagents: this.listSubAgents() } });

    try {
      const ai = this.getGeminiClient();
      const contents: Content[] = [{ role: 'user', parts: [{ text: task }] }];
      const tools = [{ googleSearch: {} }, { urlContext: {} }, { functionDeclarations: SUBAGENT_TOOLS }];
      const toolConfig = { includeServerSideToolInvocations: true };

      let answer = '';
      for (let round = 0; round < 5; round++) {
        const response = await ai.models.generateContent({
          model: this.settings.model,
          contents,
          config: {
            systemInstruction: `You are a focused ${run.role} sub-agent working inside Your-Agent (Unified Trisha × DeepSeek Harness). Use tools to verify facts inside the workspace or web, then return a concise, high-signal specialist report.`,
            tools,
            toolConfig,
          },
        });

        const modelContent = response.candidates?.[0]?.content;
        if (modelContent) contents.push(modelContent);

        const calls = response.functionCalls;
        if (calls && calls.length > 0) {
          const responseParts: Part[] = [];
          for (const call of calls) {
            const toolName = call.name ?? 'unknown';
            const result = await this.executeTool(toolName, (call.args ?? {}) as Record<string, unknown>, true);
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

        answer = (response.text ?? '').trim();
        break;
      }

      run.status = 'done';
      run.endedAt = new Date().toISOString();
      run.result = answer || 'Sub-agent completed without text output.';
      this.emit({ type: 'subagents', payload: { subagents: this.listSubAgents() } });
      this.emit({
        type: 'report',
        payload: { title: `Sub-Agent · ${run.role}`, body: run.result },
      });
      this.appendJournal({ kind: 'report', title: `Sub-Agent · ${run.role}`, text: run.result });
      return run;
    } catch (err: unknown) {
      run.status = 'failed';
      run.endedAt = new Date().toISOString();
      run.result = err instanceof Error ? err.message : String(err);
      this.emit({ type: 'subagents', payload: { subagents: this.listSubAgents() } });
      return run;
    }
  }

  // ── Skills (DeepSeek Harness + Trisha Plugins) ──────────────────────────────
  listSkills(): SkillRecord[] {
    ensureDataDirs();
    const custom: SkillRecord[] = [];
    try {
      const files = fs.readdirSync(SKILLS_DIR).filter((f) => f.endsWith('.md')).sort();
      for (const file of files) {
        const full = fs.readFileSync(path.join(SKILLS_DIR, file), 'utf8');
        const firstLine = full.split('\n').find((l) => l.trim().length > 0) ?? file;
        custom.push({
          id: file.replace(/\.md$/, ''),
          name: file.replace(/\.md$/, ''),
          description: firstLine.replace(/^#+\s*/, '').slice(0, 120),
          content: full,
          source: 'custom',
          enabled: true,
        });
      }
    } catch {
      // ignore
    }

    const builtins: SkillRecord[] = [
      {
        id: 'precision-patch-workflow',
        name: 'Precision Patch Workflow',
        description: 'Inspect code, checkpoint before edits, apply str_replace_edit diffs, verify via terminal.',
        content: 'Read target files first, create a checkpoint for risky edits, patch via str_replace_edit, and verify.',
        source: 'builtin',
        enabled: true,
      },
      {
        id: 'grounded-research-synthesis',
        name: 'Grounded Research Synthesis',
        description: 'Verify web claims with Google Search + URL Context and emit structured source citations.',
        content: 'Use Google Search and URL Context for live data, compare sources, and present crisp verified findings.',
        source: 'builtin',
        enabled: true,
      },
      {
        id: 'executive-morning-ops',
        name: 'Executive Morning Operations',
        description: 'Combine live OS telemetry, due reminders, topic monitors, and memory recaps into one brief.',
        content: 'Pull system_telemetry, reminders, monitors, and top news into an actionable executive brief.',
        source: 'builtin',
        enabled: true,
      },
    ];

    return [...custom, ...builtins];
  }

  saveSkill(name: string, description: string, content: string): SkillRecord {
    ensureDataDirs();
    const safeId = name
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    if (!safeId) throw new Error('Valid skill name is required.');
    const body = `# ${description.trim() || name}\n\n${content.trim()}\n`;
    fs.writeFileSync(path.join(SKILLS_DIR, `${safeId}.md`), body, 'utf8');
    return {
      id: safeId,
      name: safeId,
      description: description.trim() || name,
      content: body,
      source: 'custom',
      enabled: true,
    };
  }

  // ── Permission Approvals (DeepSeek Harness) ─────────────────────────────────
  resolveApproval(approvalId: string, decision: 'allow_once' | 'allow_session' | 'deny'): boolean {
    const pending = this.pendingApprovals.get(approvalId);
    if (!pending) return false;
    this.pendingApprovals.delete(approvalId);
    if (decision === 'allow_session') {
      this.sessionApprovedTools.add(pending.info.toolName);
    }
    this.emit({ type: 'approval_resolved', payload: { id: approvalId, decision } });
    pending.resolve(decision);
    return true;
  }

  private async requestApprovalIfNeeded(
    toolName: string,
    args: Record<string, unknown>,
    abortSignal?: AbortSignal,
  ): Promise<{ allowed: boolean; reason?: string }> {
    const policy = this.settings.permissionPolicy;
    const isMutating = MUTATING_TOOLS.has(toolName);
    const isShell = SHELL_TOOLS.has(toolName);

    if (this.settings.mode === 'Plan Mode' && isMutating) {
      return {
        allowed: false,
        reason:
          'Plan Mode is active (read-only). Publish your step-by-step plan using todo_manage and ask the user to approve before running mutating tools.',
      };
    }

    if (policy === 'autonomous') return { allowed: true };
    if (policy === 'standard' && !isShell) return { allowed: true };
    if (policy === 'safe' && !isMutating) return { allowed: true };
    if (this.sessionApprovedTools.has(toolName)) return { allowed: true };

    const id = `apr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const summary = `${toolName}(${JSON.stringify(args).slice(0, 180)})`;
    const info: PendingApproval = {
      id,
      toolName,
      args,
      summary,
      createdAt: new Date().toISOString(),
    };

    this.emit({ type: 'state', payload: { state: 'PLANNING' } });
    this.emit({ type: 'approval_request', payload: info as unknown as Record<string, unknown> });

    const decision = await new Promise<'allow_once' | 'allow_session' | 'deny'>((resolve) => {
      const onAbort = () => {
        this.pendingApprovals.delete(id);
        this.emit({ type: 'approval_resolved', payload: { id, decision: 'deny' } });
        resolve('deny');
      };
      if (abortSignal) {
        abortSignal.addEventListener('abort', onAbort, { once: true });
      }
      this.pendingApprovals.set(id, {
        info,
        resolve: (dec) => {
          if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
          resolve(dec);
        },
      });
    });

    this.emit({ type: 'state', payload: { state: 'THINKING' } });
    if (decision === 'deny') {
      return { allowed: false, reason: `User denied execution of ${toolName}.` };
    }
    return { allowed: true };
  }

  // ── Clipboard Intelligence (Trisha) ─────────────────────────────────────────
  async runClipboardIntelligence(
    text: string,
    action: 'summarise' | 'translate' | 'explain' | 'fix' | 'custom',
    instruction?: string,
  ): Promise<string> {
    const trimmed = text.trim();
    if (!trimmed) throw new Error('Clipboard text is required.');
    const ai = this.getGeminiClient();
    const actionPrompt =
      action === 'summarise'
        ? 'Summarise the following text into crisp, high-signal bullet points:'
        : action === 'translate'
          ? `Translate the following text clearly (${instruction || 'into clear English'}):`
          : action === 'explain'
            ? 'Explain the following text or code clearly, highlighting key concepts and any subtle details:'
            : action === 'fix'
              ? 'Fix grammar, bugs, or clarity issues in the following text/code and briefly note what was improved:'
              : `${instruction || 'Analyze the following text'}:`;

    const res = await ai.models.generateContent({
      model: this.settings.model,
      contents: `${actionPrompt}\n\n${trimmed.slice(0, 16_000)}`,
    });
    const output = (res.text ?? '').trim();
    this.appendJournal({
      kind: 'report',
      title: `Clipboard · ${action.toUpperCase()}`,
      text: output,
    });
    this.emit({
      type: 'report',
      payload: { title: `Clipboard · ${action.toUpperCase()}`, body: output },
    });
    return output;
  }

  interrupt(): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    for (const [id, entry] of this.pendingApprovals.entries()) {
      this.pendingApprovals.delete(id);
      this.emit({ type: 'approval_resolved', payload: { id, decision: 'deny' } });
      entry.resolve('deny');
    }
    this.emit({ type: 'state', payload: { state: 'IDLE' } });
  }

  private getGeminiClient(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        'GEMINI_API_KEY is not configured yet. Add GEMINI_API_KEY in AI Studio Settings > Secrets to activate live AI responses.',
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
    const session = this.getActiveSession();
    const basePrompt = loadTrishaBasePrompt();
    const trishaActions = listTrishaActions().length;
    const dshPackages = listDeepSeekHarnessPackages().length;
    const activeSkills = this.listSkills()
      .map((s) => `- ${s.name}: ${s.description}`)
      .join('\n');
    const pendingReminders = this.reminders.filter((r) => !r.completed);
    const uploadedSummary =
      this.uploads.length > 0
        ? this.uploads.map((u) => `- ${u.name} (${u.mimeType}, ${u.size} bytes)`).join('\n')
        : 'None';

    return `${basePrompt}

YOUR-AGENT — UNIFIED ARCHITECTURE (TRISHA AGENT × DEEPSEEK HARNESS):
- Identity: ${this.settings.assistantName} (for ${this.settings.userName})
- Active Session: "${session.title}" (working dir: ${session.cwd})
- Mode: ${this.settings.mode} | Permission Policy: ${this.settings.permissionPolicy} | Preset: ${this.settings.preset}
- Preset Guidance: ${PRESET_DIRECTIVES[this.settings.preset]}
- Active Model: ${this.settings.model}
- Live Runtimes: Trisha Agent (${trishaActions} modules) + DeepSeek Harness (@deepseek-ai/dsh ${this.isDshOnline() ? 'ONLINE' : 'STARTING'}, ${dshPackages} Cordis packages)
- Active Skills:
${activeSkills}
- Active Reminders (${pendingReminders.length}): ${pendingReminders.map((r) => r.text).join('; ') || 'None'}
- Background Monitors (${this.monitors.length}): ${this.monitors.map((m) => m.topic).join('; ') || 'None'}
- Attached Files:
${uploadedSummary}
- Persistent Memory:
${JSON.stringify(this.memory)}

OPERATIONAL RULES:
1. You unite ALL functionalities of Trisha Agent (voice HUD, persistent memory, smart reminders, background topic monitors, morning briefing, multimodal uploads, clipboard intelligence, live telemetry, undo) AND DeepSeek Harness (multi-session checkpoints, Plan Mode, permission policies, precision str_replace_edit diffs, persistent bash working directory, background jobs, parallel sub-agents, todo/goal graphs, custom skills, git inspection).
2. Prefer \`str_replace_edit\` over rewriting whole files when making targeted edits.
3. For complex multi-step work, publish a clear checklist via \`todo_manage\`, optionally spawn specialist \`spawn_subagent\` workers, and create a \`session_checkpoint\` before major refactors.
4. In Plan Mode, NEVER mutate files or run mutating commands — research read-only, publish the complete plan via \`todo_manage\`, and ask the user to approve.
5. Keep replies crisp, direct, and verified.`;
  }

  private async executeTool(
    name: string,
    args: Record<string, unknown>,
    isSubAgent = false,
    abortSignal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    if (!isSubAgent) {
      const check = await this.requestApprovalIfNeeded(name, args, abortSignal);
      if (!check.allowed) {
        return { blocked: true, reason: check.reason };
      }
      this.emit({
        type: 'log',
        payload: {
          kind: 'sys',
          tag: name,
          text: `${name}(${JSON.stringify(args).slice(0, 140)})`,
        },
      });
    }

    const session = this.getActiveSession();

    switch (name) {
      case 'terminal_exec': {
        const command = String(args.command ?? '').trim();
        if (!command) return { error: 'command is required' };
        const startCwd = resolveWorkspacePath(args.cwd ? String(args.cwd) : session.cwd);
        const marker = '__YOUR_AGENT_PWD__';
        try {
          const { stdout, stderr } = await execFileAsync(
            'bash',
            ['-lc', `${command}\n__ec=$?\nprintf "\\n${marker}%s\\n" "$PWD"\nexit $__ec`],
            {
              cwd: startCwd,
              timeout: 25_000,
              maxBuffer: 512 * 1024,
            },
          );
          let cleanOut = stdout;
          const idx = stdout.lastIndexOf(marker);
          if (idx >= 0) {
            const newPwd = stdout.slice(idx + marker.length).trim();
            cleanOut = stdout.slice(0, idx).trimEnd();
            if (newPwd.startsWith(ROOT_DIR)) {
              session.cwd = path.relative(ROOT_DIR, newPwd) || '.';
              this.persistSessions();
            }
          }
          return {
            exitCode: 0,
            cwd: session.cwd,
            stdout: cleanOut.slice(0, 8000),
            stderr: stderr.slice(0, 4000),
          };
        } catch (err: unknown) {
          const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
          const rawOut = (e.stdout ?? '').split(marker)[0] ?? '';
          return {
            exitCode: e.code ?? 1,
            cwd: session.cwd,
            stdout: rawOut.slice(0, 4000),
            stderr: (e.stderr ?? e.message ?? 'Execution failed').slice(0, 4000),
          };
        }
      }

      case 'filesystem_read': {
        const target = resolveWorkspacePath(String(args.targetPath ?? '.'), resolveWorkspacePath(session.cwd));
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
        const lines = raw.split('\n');
        const start = Math.max(1, Number(args.startLine ?? 1));
        const end = Math.min(lines.length, Number(args.endLine ?? Math.min(lines.length, start + 249)));
        const slice = lines
          .slice(start - 1, end)
          .map((l, i) => `${start + i}: ${l}`)
          .join('\n');
        return {
          path: path.relative(ROOT_DIR, target),
          type: 'file',
          totalLines: lines.length,
          range: `${start}-${end}`,
          content: slice.slice(0, 16_000),
        };
      }

      case 'filesystem_write': {
        const target = resolveWorkspacePath(String(args.targetPath ?? ''), resolveWorkspacePath(session.cwd));
        const content = String(args.content ?? '');
        const existed = fs.existsSync(target);
        const previousContent = existed ? fs.readFileSync(target, 'utf8') : null;
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content, 'utf8');

        this.undoStack.push({
          id: `undo-${Date.now()}`,
          action: existed ? 'write' : 'create',
          filePath: target,
          previousContent,
          timestamp: new Date().toISOString(),
        });
        if (this.undoStack.length > 40) this.undoStack.shift();

        return {
          ok: true,
          path: path.relative(ROOT_DIR, target),
          bytes: Buffer.byteLength(content, 'utf8'),
          undoAvailable: true,
        };
      }

      case 'str_replace_edit': {
        const target = resolveWorkspacePath(String(args.targetPath ?? ''), resolveWorkspacePath(session.cwd));
        const oldText = String(args.oldText ?? '');
        const newText = String(args.newText ?? '');
        if (!fs.existsSync(target)) return { error: `File not found: ${args.targetPath}` };
        const current = fs.readFileSync(target, 'utf8');
        const occurrences = oldText ? current.split(oldText).length - 1 : 0;
        if (occurrences === 0) return { error: 'oldText was not found in target file.' };
        if (occurrences > 1) return { error: `oldText matched ${occurrences} locations; provide more context.` };

        const updated = current.replace(oldText, newText);
        fs.writeFileSync(target, updated, 'utf8');

        this.undoStack.push({
          id: `undo-${Date.now()}`,
          action: 'patch',
          filePath: target,
          previousContent: current,
          timestamp: new Date().toISOString(),
        });
        if (this.undoStack.length > 40) this.undoStack.shift();

        const rel = path.relative(ROOT_DIR, target);
        const diff = buildCompactDiff(rel, oldText, newText);
        this.appendJournal({ kind: 'diff', title: `Patch · ${rel}`, text: diff });
        this.emit({ type: 'diff', payload: { title: `Patch · ${rel}`, diff } });

        return { ok: true, path: rel, diff, undoAvailable: true };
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
            .slice(0, 45)
            .map((line) => line.replace(`${ROOT_DIR}/`, ''));
          return { matches: lines, count: lines.length };
        } catch {
          return { matches: [], count: 0 };
        }
      }

      case 'git_inspect': {
        const action = String(args.action ?? 'status');
        const gitArgs =
          action === 'diff'
            ? ['diff', '--stat']
            : action === 'log'
              ? ['log', '-n', '10', '--oneline']
              : ['status', '--short'];
        try {
          const { stdout } = await execFileAsync('git', gitArgs, { cwd: ROOT_DIR, timeout: 8_000 });
          return { action, output: stdout.trim() || '(clean / empty)' };
        } catch (err: unknown) {
          return { action, error: err instanceof Error ? err.message : 'Git not initialized in workspace.' };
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

      case 'start_background_job': {
        const command = String(args.command ?? '').trim();
        if (!command) return { error: 'command is required' };
        const job = this.startBackgroundJob(command, args.cwd ? String(args.cwd) : undefined);
        return { ok: true, job };
      }

      case 'manage_background_jobs': {
        const action = String(args.action ?? 'list');
        if (action === 'stop' && args.jobId) {
          return { ok: true, job: this.stopBackgroundJob(String(args.jobId)) };
        }
        if (action === 'inspect' && args.jobId) {
          const found = this.jobs.get(String(args.jobId));
          return found ? { job: found.record } : { error: 'Job not found.' };
        }
        return { jobs: this.listJobs() };
      }

      case 'spawn_subagent': {
        const role = String(args.role ?? 'Specialist');
        const task = String(args.task ?? '').trim();
        if (!task) return { error: 'task is required' };
        const result = await this.runSubAgent(role, task);
        return {
          id: result.id,
          role: result.role,
          status: result.status,
          report: result.result,
        };
      }

      case 'todo_manage': {
        const goal = String(args.goal ?? 'Execution Plan');
        const items = Array.isArray(args.items) ? (args.items as TodoItem[]) : [];
        this.updateTodos(items, goal);

        const formatted = items
          .map((item, idx) => {
            const mark =
              item.status === 'done'
                ? '[DONE]'
                : item.status === 'in_progress'
                  ? '[RUN ]'
                  : item.status === 'failed'
                    ? '[FAIL]'
                    : '[WAIT]';
            return `${idx + 1}. ${mark} ${item.title}${item.detail ? ` — ${item.detail}` : ''}`;
          })
          .join('\n');

        if (this.settings.mode === 'Plan Mode') {
          this.emit({ type: 'plan_proposal', payload: { goal, items, body: formatted } });
        } else {
          this.appendJournal({ kind: 'report', title: `Plan · ${goal}`, text: formatted || 'No steps.' });
          this.emit({ type: 'report', payload: { title: `Plan · ${goal}`, body: formatted || 'No steps.' } });
        }
        return { updated: true, count: items.length };
      }

      case 'session_checkpoint': {
        const action = String(args.action ?? 'list');
        if (action === 'create') {
          const cp = this.createCheckpoint(String(args.label ?? 'Snapshot'));
          return { created: true, checkpoint: { id: cp.id, label: cp.label, createdAt: cp.createdAt } };
        }
        if (action === 'restore' && args.checkpointId) {
          return { restored: true, ...this.restoreCheckpoint(String(args.checkpointId)) };
        }
        return {
          checkpoints: session.checkpoints.map((c) => ({
            id: c.id,
            label: c.label,
            createdAt: c.createdAt,
            fileCount: c.fileSnapshots.length,
          })),
        };
      }

      case 'save_memory': {
        const category = String(args.category ?? 'notes');
        const key = String(args.key ?? '');
        const value = String(args.value ?? '');
        this.setMemoryEntry(category, key, value);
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

      case 'manage_reminders': {
        const action = String(args.action ?? 'list');
        if (action === 'add' && args.text) {
          const rec = this.addReminder(
            String(args.text),
            args.dueAt ? String(args.dueAt) : undefined,
            typeof args.inMinutes === 'number' ? args.inMinutes : undefined,
          );
          return { added: true, reminder: rec };
        }
        if (action === 'complete' && args.reminderId) {
          return { ok: true, reminders: this.completeReminder(String(args.reminderId)) };
        }
        if (action === 'delete' && args.reminderId) {
          return { ok: true, reminders: this.deleteReminder(String(args.reminderId)) };
        }
        return { reminders: this.listReminders() };
      }

      case 'manage_monitors': {
        const action = String(args.action ?? 'list');
        if (action === 'add' && args.topic) {
          return { added: true, monitor: this.addMonitor(String(args.topic)) };
        }
        if (action === 'check' && args.monitorId) {
          const checked = await this.checkMonitor(String(args.monitorId));
          return { checked: true, monitor: checked };
        }
        if (action === 'delete' && args.monitorId) {
          return { ok: true, monitors: this.deleteMonitor(String(args.monitorId)) };
        }
        return { monitors: this.listMonitors() };
      }

      case 'system_telemetry': {
        const metrics = collectSystemMetrics(this.isDshOnline());
        if (args.includeDiscovery) {
          return {
            metrics,
            trishaActionsCount: listTrishaActions().length,
            deepseekHarnessPackagesCount: listDeepSeekHarnessPackages().length,
            activeJobs: this.listJobs().filter((j) => j.status === 'running').length,
            activeReminders: this.reminders.filter((r) => !r.completed).length,
            workspaceRoot: ROOT_DIR,
          };
        }
        return { metrics };
      }

      case 'manage_skills': {
        const action = String(args.action ?? 'list');
        if (action === 'create' && args.name && args.content) {
          const created = this.saveSkill(
            String(args.name),
            String(args.description ?? args.name),
            String(args.content),
          );
          return { created: true, skill: created };
        }
        if (action === 'read' && args.name) {
          const found = this.listSkills().find((s) => s.id === args.name || s.name === args.name);
          return found ? { skill: found } : { error: 'Skill not found.' };
        }
        return { skills: this.listSkills().map(({ id, name, description, source }) => ({ id, name, description, source })) };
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

  // Handle crisp slash commands directly in Your-Agent
  private async tryHandleSlashCommand(trimmed: string): Promise<{ handled: boolean; reply?: string }> {
    if (!trimmed.startsWith('/')) return { handled: false };
    const [rawCmd, ...restParts] = trimmed.split(/\s+/);
    const cmd = rawCmd.toLowerCase();
    const rest = restParts.join(' ').trim();

    switch (cmd) {
      case '/plan': {
        this.updateSettings({ mode: 'Plan Mode' });
        if (rest) {
          return { handled: false }; // continue with Plan Mode active
        }
        const msg = 'Switched to Plan Mode (read-only research & plan approval enabled).';
        this.appendJournal({ kind: 'ai', text: msg });
        this.emit({ type: 'log', payload: { kind: 'ai', text: msg } });
        return { handled: true, reply: msg };
      }
      case '/exec':
      case '/auto': {
        this.updateSettings({ mode: 'Autonomous' });
        const msg = 'Switched to Autonomous execution mode.';
        this.appendJournal({ kind: 'ai', text: msg });
        this.emit({ type: 'log', payload: { kind: 'ai', text: msg } });
        return { handled: true, reply: msg };
      }
      case '/checkpoint': {
        const cp = this.createCheckpoint(rest || 'Manual Checkpoint');
        const msg = `Saved checkpoint "${cp.label}" (${cp.id}).`;
        this.appendJournal({ kind: 'ai', text: msg });
        this.emit({ type: 'log', payload: { kind: 'ai', text: msg } });
        return { handled: true, reply: msg };
      }
      case '/undo': {
        const res = await this.executeTool('undo_last_action', { reason: 'User /undo command' }, true);
        const msg = res.ok
          ? `Reverted ${String(res.revertedPath)} (${String(res.action)}).`
          : String(res.message ?? 'Nothing to undo.');
        this.appendJournal({ kind: 'ai', text: msg });
        this.emit({ type: 'log', payload: { kind: 'ai', text: msg } });
        return { handled: true, reply: msg };
      }
      case '/job': {
        if (!rest) {
          const msg = 'Usage: /job <shell command> — starts a tracked background process.';
          this.emit({ type: 'log', payload: { kind: 'sys', tag: 'Jobs', text: msg } });
          return { handled: true, reply: msg };
        }
        const job = this.startBackgroundJob(rest);
        const msg = `Started background job ${job.id} (PID ${job.pid ?? 'pending'}): ${job.command}`;
        this.appendJournal({ kind: 'ai', text: msg });
        this.emit({ type: 'log', payload: { kind: 'ai', text: msg } });
        return { handled: true, reply: msg };
      }
      case '/remind': {
        if (!rest) {
          const msg = 'Usage: /remind <text> (optional: "in 10m")';
          this.emit({ type: 'log', payload: { kind: 'sys', tag: 'Reminders', text: msg } });
          return { handled: true, reply: msg };
        }
        const minsMatch = rest.match(/\bin\s+(\d+)\s*m(?:in(?:utes?)?)?\b/i);
        const mins = minsMatch ? Number(minsMatch[1]) : 15;
        const cleanText = rest.replace(/\bin\s+\d+\s*m(?:in(?:utes?)?)?\b/i, '').trim() || rest;
        const rem = this.addReminder(cleanText, undefined, mins);
        const msg = `Reminder scheduled for ${new Date(rem.dueAt).toLocaleTimeString()}: ${rem.text}`;
        this.appendJournal({ kind: 'ai', text: msg });
        this.emit({ type: 'log', payload: { kind: 'ai', text: msg } });
        return { handled: true, reply: msg };
      }
      case '/watch': {
        if (!rest) {
          const msg = 'Usage: /watch <topic> — adds a background topic monitor.';
          this.emit({ type: 'log', payload: { kind: 'sys', tag: 'Monitor', text: msg } });
          return { handled: true, reply: msg };
        }
        const mon = this.addMonitor(rest);
        const msg = `Now watching topic: "${mon.topic}". Check updates anytime in the Monitors panel.`;
        this.appendJournal({ kind: 'ai', text: msg });
        this.emit({ type: 'log', payload: { kind: 'ai', text: msg } });
        return { handled: true, reply: msg };
      }
      case '/subagent': {
        if (!rest) {
          const msg = 'Usage: /subagent <Role>: <task> (e.g. /subagent Reviewer: audit server.ts)';
          this.emit({ type: 'log', payload: { kind: 'sys', tag: 'Sub-Agent', text: msg } });
          return { handled: true, reply: msg };
        }
        const colon = rest.indexOf(':');
        const role = colon > 0 ? rest.slice(0, colon).trim() : 'Specialist';
        const task = colon > 0 ? rest.slice(colon + 1).trim() : rest;
        this.emit({ type: 'state', payload: { state: 'THINKING' } });
        const run = await this.runSubAgent(role, task);
        this.emit({ type: 'state', payload: { state: 'IDLE' } });
        return { handled: true, reply: run.result ?? 'Sub-agent finished.' };
      }
      case '/brief': {
        const reply = await this.runMorningBrief();
        return { handled: true, reply };
      }
      default:
        return { handled: false };
    }
  }

  async runCommand(userText: string): Promise<{ reply: string; sources: Array<{ title: string; uri: string }> }> {
    const trimmed = userText.trim();
    if (!trimmed) return { reply: '', sources: [] };

    const session = this.getActiveSession();
    // Auto-title session from first real prompt (DeepSeek Harness session-title-first-prompt)
    if (session.history.length === 0 && (session.title === 'Main Workspace' || session.title.startsWith('Session '))) {
      session.title = trimmed.replace(/^\/\w+\s*/, '').slice(0, 44) || session.title;
      this.emitSessionsUpdate();
    }

    this.appendJournal({ kind: 'you', text: trimmed });

    const slashResult = await this.tryHandleSlashCommand(trimmed);
    if (slashResult.handled) {
      return { reply: slashResult.reply ?? '', sources: [] };
    }

    if (this.activeAbort) {
      this.activeAbort.abort();
    }
    const abort = new AbortController();
    this.activeAbort = abort;

    this.emit({ type: 'state', payload: { state: this.settings.mode === 'Plan Mode' ? 'PLANNING' : 'THINKING' } });

    try {
      const ai = this.getGeminiClient();
      const effectivePrompt = trimmed.startsWith('/plan ') ? trimmed.slice(6).trim() : trimmed;
      const userParts: Part[] = [{ text: effectivePrompt }, ...this.buildUploadParts()];
      const contents: Content[] = [...session.history.slice(-16), { role: 'user', parts: userParts }];

      const tools = [
        { googleSearch: {} },
        { urlContext: {} },
        { functionDeclarations: FUNCTION_DECLARATIONS },
      ];
      const toolConfig = { includeServerSideToolInvocations: true };

      let finalText = '';
      const collectedSources: Array<{ title: string; uri: string }> = [];

      for (let round = 0; round < 10; round++) {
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
            const result = await this.executeTool(toolName, toolArgs, false, abort.signal);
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

      session.history.push({ role: 'user', parts: [{ text: effectivePrompt }] });
      session.history.push({ role: 'model', parts: [{ text: finalText }] });
      if (session.history.length > 36) {
        session.history = session.history.slice(-36);
      }
      session.summary = finalText.slice(0, 220);
      this.appendJournal({ kind: 'ai', text: finalText });

      const uniqueSources = Array.from(
        new Map(collectedSources.map((s) => [s.uri, s])).values(),
      ).slice(0, 8);

      this.emit({ type: 'state', payload: { state: 'SPEAKING' } });
      this.emit({ type: 'audio', payload: { level: 0.65 } });
      this.emit({ type: 'log', payload: { kind: 'ai', text: finalText } });

      if (uniqueSources.length > 0) {
        const sourceLines = uniqueSources.map((s) => `• ${s.title}\n  ${s.uri}`).join('\n');
        this.appendJournal({ kind: 'report', title: 'Verified Web Sources', text: sourceLines });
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
      this.appendJournal({ kind: 'sys', tag: 'Error', text: friendly });
      this.emit({ type: 'log', payload: { kind: 'sys', tag: 'Error', text: friendly } });
      this.emit({ type: 'state', payload: { state: 'IDLE' } });
      throw new Error(friendly);
    } finally {
      if (this.activeAbort === abort) {
        this.activeAbort = null;
      }
    }
  }

  async approvePlanAndExecute(): Promise<{ reply: string; sources: Array<{ title: string; uri: string }> }> {
    this.updateSettings({ mode: 'Autonomous' });
    return this.runCommand('The plan is approved. Execute the planned steps now and verify each step.');
  }

  async runMorningBrief(): Promise<string> {
    const prompt =
      'Deliver a crisp Executive Morning Briefing right now: greet warmly, state the current date/time, summarize live hardware telemetry (via system_telemetry), review any active reminders and background monitors, note our recent session context, and share 3 top technology headlines via Google Search.';
    const { reply } = await this.runCommand(prompt);
    return reply;
  }
}
