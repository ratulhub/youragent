(function () {
  'use strict';

  const MODELS = [
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
    { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite' },
    { id: 'gemini-4-neon', label: 'Gemini 4 Neon' },
    { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon' },
  ];

  const MODES = ['Executive', 'Plan Mode', 'Autonomous', 'Research'];
  const POLICIES = ['autonomous', 'standard', 'safe'];
  const POLICY_LABELS = { autonomous: 'Full Access', standard: 'Ask Shell', safe: 'Safe Mode' };
  const PRESETS = ['Unified Core', 'Full-Stack Engineer', 'Deep Researcher', 'Executive Assistant'];

  const SLASH_COMMANDS = [
    { cmd: '/plan ', desc: 'Plan Mode' },
    { cmd: '/auto', desc: 'Autonomous' },
    { cmd: '/subagent Researcher: ', desc: 'Sub-Agent' },
    { cmd: '/job ', desc: 'Bg Job' },
    { cmd: '/checkpoint ', desc: 'Checkpoint' },
    { cmd: '/remind ', desc: 'Reminder' },
    { cmd: '/watch ', desc: 'Watch Topic' },
    { cmd: '/brief', desc: 'Morning Brief' },
    { cmd: '/undo', desc: 'Undo Edit' },
  ];

  const ACCENT_PRESETS = [
    { name: 'Vermilion', hex: '#E8451C' },
    { name: 'Forest', hex: '#2F6B4F' },
    { name: 'Cobalt', hex: '#2454A8' },
    { name: 'Ochre', hex: '#B4690E' },
    { name: 'Plum', hex: '#7B3466' },
  ];

  const WORKBENCH_TABS = [
    { id: 'wave', label: 'Wave' },
    { id: 'sessions', label: 'Sessions' },
    { id: 'tasks', label: 'Tasks' },
    { id: 'jobs', label: 'Jobs' },
    { id: 'subagents', label: 'Sub-Agents' },
    { id: 'reminders', label: 'Reminders' },
    { id: 'clipboard', label: 'Clipboard' },
    { id: 'memory', label: 'Memory' },
    { id: 'skills', label: 'Skills' },
  ];

  const state = {
    settings: {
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
    },
    activeTab: 'wave',
    activeSessionId: '',
    sessions: [],
    checkpoints: [],
    todos: [],
    jobs: [],
    subagents: [],
    reminders: [],
    monitors: [],
    memory: {},
    uploads: [],
    skills: [],
    trishaActions: [],
    deepseekPackages: [],
    dshOnline: false,
    clipboardOutput: '',
  };

  let sseConnected = false;
  let eventSource = null;
  let recognition = null;
  let micListening = false;
  let dshModalEl = null;
  let dshIframeLoaded = false;
  let customiseModalEl = null;
  let ttsPulseTimer = null;
  let workbenchEl = null;
  let tabStripEl = null;

  function esc(val) {
    return String(val ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function shortModelLabel(modelId) {
    const found = MODELS.find((m) => m.id === modelId);
    return found ? found.label.replace('Gemini ', 'G') : modelId;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function formatTime(iso) {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  function logSys(text, tag) {
    if (typeof window.addJournalEntry === 'function') {
      window.addJournalEntry('sys', text, tag || 'System');
    }
  }

  function logAi(text) {
    if (typeof window.addJournalEntry === 'function') {
      window.addJournalEntry('ai', text);
    }
  }

  function showReport(title, body) {
    if (typeof window.showContentReport === 'function') {
      window.showContentReport(title, body);
    } else {
      logAi(title + '\n' + body);
    }
  }

  function appendDiffCard(title, diffText) {
    const logEl = document.getElementById('log');
    const logCount = document.getElementById('logCount');
    if (!logEl) return;

    const lines = String(diffText || '')
      .split('\n')
      .map((line) => {
        const cls = line.startsWith('+') && !line.startsWith('+++')
          ? 'ya-diff-line ya-diff-add'
          : line.startsWith('-') && !line.startsWith('---')
            ? 'ya-diff-line ya-diff-del'
            : 'ya-diff-line';
        return '<span class="' + cls + '">' + esc(line) + '</span>';
      })
      .join('');

    const el = document.createElement('div');
    el.className = 'msg ai';
    el.innerHTML =
      '<span class="who">Patch</span>' +
      '<div class="ya-inline-box">' +
        '<div class="ya-inline-head">' + esc(title || 'File Patch') + '</div>' +
        '<div>' + lines + '</div>' +
      '</div>';
    logEl.appendChild(el);
    if (logCount) logCount.textContent = String(logEl.children.length);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function appendApprovalCard(approval) {
    const logEl = document.getElementById('log');
    const logCount = document.getElementById('logCount');
    if (!logEl || !approval || !approval.id) return;
    if (document.getElementById('apr-' + approval.id)) return;

    const el = document.createElement('div');
    el.className = 'msg sys';
    el.id = 'apr-' + approval.id;
    el.innerHTML =
      '<span class="who">Permission</span>' +
      '<div class="ya-inline-box">' +
        '<div class="ya-inline-head">Approve tool execution: ' + esc(approval.toolName) + '</div>' +
        '<pre class="ya-pre" style="margin:0.35rem 0 0.6rem;">' + esc(approval.summary) + '</pre>' +
        '<div class="ya-row">' +
          '<button type="button" class="ya-btn ok sm" data-dec="allow_once">Allow Once</button>' +
          '<button type="button" class="ya-btn primary sm" data-dec="allow_session">Allow Session</button>' +
          '<button type="button" class="ya-btn danger sm" data-dec="deny">Deny</button>' +
        '</div>' +
      '</div>';

    el.querySelectorAll('button[data-dec]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const decision = btn.getAttribute('data-dec');
        el.querySelectorAll('button').forEach((b) => (b.disabled = true));
        await fetch('/trisha/api/approvals/' + encodeURIComponent(approval.id), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ decision }),
        });
      });
    });

    logEl.appendChild(el);
    if (logCount) logCount.textContent = String(logEl.children.length);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function markApprovalResolved(id, decision) {
    const el = document.getElementById('apr-' + id);
    if (!el) return;
    const row = el.querySelector('.ya-row');
    if (row) {
      row.innerHTML =
        '<span class="ya-item-meta">Decision recorded: ' + esc(String(decision).replace('_', ' ')) + '</span>';
    }
  }

  function appendPlanProposalCard(payload) {
    const logEl = document.getElementById('log');
    const logCount = document.getElementById('logCount');
    if (!logEl) return;

    const el = document.createElement('div');
    el.className = 'msg ai';
    el.innerHTML =
      '<span class="who">Plan Mode</span>' +
      '<div class="ya-inline-box">' +
        '<div class="ya-inline-head">Proposed Plan · ' + esc(payload.goal || 'Execution Plan') + '</div>' +
        '<pre class="ya-pre" style="margin:0.35rem 0 0.6rem;">' + esc(payload.body || '') + '</pre>' +
        '<div class="ya-row">' +
          '<button type="button" class="ya-btn primary sm" id="approvePlanBtn">Approve &amp; Execute</button>' +
          '<button type="button" class="ya-btn sm" id="viewPlanTasksBtn">Inspect in Tasks</button>' +
        '</div>' +
      '</div>';

    el.querySelector('#approvePlanBtn').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Executing...';
      try {
        await fetch('/trisha/api/plan/approve', { method: 'POST' });
      } catch {
        logSys('Failed to trigger plan execution.', 'Error');
      }
    });
    el.querySelector('#viewPlanTasksBtn').addEventListener('click', () => switchWorkbenchTab('tasks'));

    logEl.appendChild(el);
    if (logCount) logCount.textContent = String(logEl.children.length);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function renderJournalFromSession(journalItems) {
    const logEl = document.getElementById('log');
    const logCount = document.getElementById('logCount');
    if (!logEl || !Array.isArray(journalItems)) return;

    logEl.innerHTML = '';
    if (logCount) logCount.textContent = '0';

    for (const item of journalItems) {
      if (item.kind === 'report') {
        showReport(item.title || 'Report', item.text || '');
      } else if (item.kind === 'diff') {
        appendDiffCard(item.title || 'Patch', item.text || '');
      } else {
        const who = item.kind === 'you' ? 'You' : item.kind === 'ai' ? state.settings.assistantName : item.tag || 'System';
        const el = document.createElement('div');
        if (item.kind === 'sys') {
          el.className = 'msg sys';
          el.innerHTML =
            '<span class="who">' + esc(who) + '</span>' +
            '<span class="txt"><span class="tag">[' + esc(who) + ']</span> ' + esc(item.text) + '</span>';
        } else {
          el.className = 'msg ' + item.kind;
          el.innerHTML = '<span class="who">' + esc(who) + '</span><span class="txt">' + esc(item.text) + '</span>';
        }
        logEl.appendChild(el);
      }
    }
    if (logCount) logCount.textContent = String(logEl.children.length);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function renderUploadsList() {
    const container = document.getElementById('yaUploadsList');
    const dropNote = document.getElementById('dropNote');
    if (!container) return;

    if (!state.uploads.length) {
      container.innerHTML = '';
      if (dropNote) dropNote.textContent = 'No file loaded';
      return;
    }

    if (dropNote) {
      dropNote.textContent = state.uploads.length + ' file' + (state.uploads.length > 1 ? 's' : '') + ' attached to context';
    }

    container.innerHTML = state.uploads
      .map(
        (u) =>
          '<div class="ya-upload-row">' +
            '<span>' + esc(u.name) + ' · ' + formatBytes(u.size) + '</span>' +
            '<button type="button" class="ya-upload-rm" data-up-id="' + esc(u.id) + '" title="Remove">Remove</button>' +
          '</div>',
      )
      .join('');

    container.querySelectorAll('.ya-upload-rm').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-up-id');
        await fetch('/trisha/api/upload/' + encodeURIComponent(id), { method: 'DELETE' });
      });
    });
  }

  function applySettingsToUi(settings) {
    if (!settings || typeof settings !== 'object') return;
    state.settings = { ...state.settings, ...settings };

    if (state.settings.accentColor) {
      document.documentElement.style.setProperty('--accent', state.settings.accentColor);
    }

    const name = state.settings.assistantName || 'Your-Agent';
    document.title = name;

    const brandEl = document.querySelector('.mh-brand');
    if (brandEl) brandEl.textContent = name.toUpperCase();

    const capBtn = document.getElementById('capBtn');
    if (capBtn) capBtn.textContent = 'What can ' + name + ' do?';

    const cmdInput = document.getElementById('cmd');
    if (cmdInput) cmdInput.placeholder = 'Ask ' + name + ' or type / for commands...';

    const composeSubtitle = document.querySelector('.compose .sh-t i');
    if (composeSubtitle) composeSubtitle.textContent = '· write to ' + name;

    const protoVal = document.querySelector('#protoBtn .act-val');
    if (protoVal) protoVal.textContent = state.settings.mode;
    const protoBtn = document.getElementById('protoBtn');
    if (protoBtn) {
      protoBtn.classList.toggle('on', state.settings.mode === 'Plan Mode' || state.settings.mode === 'Autonomous');
      protoBtn.classList.toggle('acc', state.settings.mode === 'Plan Mode');
    }

    const policyVal = document.getElementById('yaPolicyVal');
    if (policyVal) policyVal.textContent = POLICY_LABELS[state.settings.permissionPolicy] || 'Full Access';

    const presetVal = document.getElementById('yaPresetVal');
    if (presetVal) presetVal.textContent = state.settings.preset.replace('Full-Stack ', '').replace(' Assistant', '');

    const modelVal = document.getElementById('dshModelVal');
    if (modelVal) modelVal.textContent = shortModelLabel(state.settings.model);

    const planDrawer = document.querySelector('.ditem[data-key="planmode"]');
    const planVal = document.getElementById('yaPlanDrawerVal');
    if (planDrawer) planDrawer.classList.toggle('on', state.settings.mode === 'Plan Mode');
    if (planVal) planVal.textContent = state.settings.mode === 'Plan Mode' ? 'On' : 'Off';

    const ttsItem = document.querySelector('.ditem[data-key="tts"]');
    const ttsVal = document.getElementById('ttsVal');
    if (ttsItem) ttsItem.classList.toggle('on', Boolean(state.settings.ttsEnabled));
    if (ttsVal) ttsVal.textContent = state.settings.ttsEnabled ? 'On' : 'Off';

    const morningItem = document.querySelector('.ditem[data-key="morning"]');
    if (morningItem) {
      morningItem.classList.toggle('on', Boolean(state.settings.morningBriefEnabled));
      const dval = morningItem.querySelector('.dval');
      if (dval) dval.textContent = state.settings.morningBriefEnabled ? 'On' : 'Off';
    }

    const remoteItem = document.querySelector('.ditem[data-key="remote"]');
    if (remoteItem) remoteItem.classList.toggle('on', Boolean(state.settings.remoteEnabled));

    const wakeItem = document.querySelector('.ditem[data-key="wake"]');
    if (wakeItem) {
      const dval = wakeItem.querySelector('.dval');
      if (dval) dval.textContent = state.settings.wakeEnabled ? 'Active' : 'Off';
    }
  }

  function applyMetricsToUi(metrics) {
    if (!metrics || typeof metrics !== 'object') return;
    state.dshOnline = Boolean(metrics.dshOnline);
    if (typeof window.updateSystemMetrics === 'function') {
      window.updateSystemMetrics(metrics.cpu, metrics.mem, metrics.net, metrics.proc, metrics.up);
    }

    document.querySelectorAll('.stats-static .stat-row').forEach((row) => {
      const label = row.querySelector('span');
      const val = row.querySelector('b');
      if (label && val && label.textContent && label.textContent.trim() === 'Platform' && metrics.platform) {
        val.textContent = metrics.platform;
      }
    });

    const dshStatVal = document.getElementById('dshStatVal');
    if (dshStatVal) {
      dshStatVal.textContent = metrics.dshOnline ? 'READY' : 'BOOTING';
      dshStatVal.style.color = metrics.dshOnline ? 'var(--ok, #2F6B4F)' : 'var(--accent, #E8451C)';
    }
  }

  async function saveSettings(patch) {
    try {
      const res = await fetch('/trisha/api/settings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const updated = await res.json();
        applySettingsToUi(updated);
        return updated;
      }
    } catch {
      // ignore
    }
    return state.settings;
  }

  function stopSpeaking() {
    if (ttsPulseTimer) {
      clearInterval(ttsPulseTimer);
      ttsPulseTimer = null;
    }
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  function speakText(text) {
    if (!state.settings.ttsEnabled || !('speechSynthesis' in window) || !text) return;
    stopSpeaking();
    try {
      const clean = String(text).replace(/[`*_#>-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
      if (!clean) return;
      const utter = new SpeechSynthesisUtterance(clean);
      utter.rate = 1.03;
      utter.onstart = function () {
        if (typeof window.setAppState === 'function') window.setAppState('SPEAKING');
        ttsPulseTimer = setInterval(function () {
          if (typeof window.setAudioLevel === 'function') {
            window.setAudioLevel(0.28 + Math.random() * 0.45);
          }
        }, 120);
      };
      utter.onend = function () {
        stopSpeaking();
        if (typeof window.setAppState === 'function') window.setAppState('IDLE');
      };
      utter.onerror = stopSpeaking;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore
    }
  }

  // ── Center Workbench Tabs & Live Panels ─────────────────────────────────────
  function updateTabCounts() {
    if (!tabStripEl) return;
    const counts = {
      sessions: state.sessions.length,
      tasks: state.todos.filter((t) => t.status !== 'done').length,
      jobs: state.jobs.filter((j) => j.status === 'running').length,
      subagents: state.subagents.length,
      reminders: state.reminders.filter((r) => !r.completed).length + state.monitors.length,
      memory: Object.values(state.memory).reduce((acc, g) => acc + Object.keys(g || {}).length, 0),
      skills: state.skills.length,
    };

    tabStripEl.querySelectorAll('.ya-tab').forEach((btn) => {
      const id = btn.getAttribute('data-tab');
      btn.classList.toggle('active', id === state.activeTab);
      const countEl = btn.querySelector('.ya-tab-count');
      if (countEl && id && id in counts) {
        const val = counts[id];
        countEl.textContent = val > 0 ? '(' + val + ')' : '';
      }
    });
  }

  function switchWorkbenchTab(tabId) {
    state.activeTab = tabId || 'wave';
    const center = document.getElementById('center');
    if (center) {
      center.classList.toggle('ya-wb-open', state.activeTab !== 'wave');
    }
    updateTabCounts();
    renderWorkbench();

    if (state.activeTab === 'skills' && state.trishaActions.length === 0) {
      fetch('/trisha/api/skills')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d) {
            state.skills = d.skills || [];
            state.trishaActions = d.trishaActions || [];
            state.deepseekPackages = d.deepseekPackages || [];
            renderWorkbench();
          }
        })
        .catch(() => {});
    }
  }

  function renderWorkbench() {
    if (!workbenchEl || state.activeTab === 'wave') return;
    const tab = state.activeTab;

    if (tab === 'sessions') {
      const sessRows = state.sessions
        .map(
          (s) =>
            '<div class="ya-item">' +
              '<div class="ya-item-main">' +
                '<div class="ya-item-title">' + esc(s.title) + (s.active ? ' · Active' : '') + '</div>' +
                '<div class="ya-item-meta">' + s.messageCount + ' entries · ' + s.checkpointCount + ' checkpoints · cwd: ' + esc(s.cwd) + '</div>' +
              '</div>' +
              '<div class="ya-item-actions">' +
                (s.active ? '' : '<button type="button" class="ya-btn sm" data-sw="' + esc(s.id) + '">Open</button>') +
                (state.sessions.length > 1 ? '<button type="button" class="ya-btn danger sm" data-del-s="' + esc(s.id) + '">Delete</button>' : '') +
              '</div>' +
            '</div>',
        )
        .join('');

      const cpRows = state.checkpoints.length
        ? state.checkpoints
            .map(
              (c) =>
                '<div class="ya-item">' +
                  '<div class="ya-item-main">' +
                    '<div class="ya-item-title">' + esc(c.label) + '</div>' +
                    '<div class="ya-item-meta">' + formatTime(c.createdAt) + ' · ' + c.fileCount + ' file snapshot(s)</div>' +
                  '</div>' +
                  '<div class="ya-item-actions">' +
                    '<button type="button" class="ya-btn ok sm" data-restore-cp="' + esc(c.id) + '">Restore</button>' +
                  '</div>' +
                '</div>',
            )
            .join('')
        : '<div class="ya-empty">No checkpoints yet. Save one before big edits to allow instant rollback.</div>';

      workbenchEl.innerHTML =
        '<div class="ya-wb-head">' +
          '<div><span class="ya-wb-title">Sessions &amp; Checkpoints</span><span class="ya-wb-sub">DeepSeek Harness continuity</span></div>' +
          '<div class="ya-row">' +
            '<button type="button" class="ya-btn sm" id="yaForkSess">Fork</button>' +
            '<a class="ya-btn sm" href="/trisha/api/sessions/export" download="your-agent-session.md" style="text-decoration:none;">Export MD</a>' +
          '</div>' +
        '</div>' +
        '<div class="ya-wb-body">' +
          '<div class="ya-row">' +
            '<input class="ya-input" id="yaNewSessInput" placeholder="New session title...">' +
            '<button type="button" class="ya-btn primary" id="yaCreateSess">New Session</button>' +
          '</div>' +
          '<div><div class="ya-sec-label">Workspaces</div><div class="ya-list">' + sessRows + '</div></div>' +
          '<div class="ya-row">' +
            '<input class="ya-input" id="yaCpLabelInput" placeholder="Checkpoint label (e.g. Before refactor)...">' +
            '<button type="button" class="ya-btn" id="yaCreateCp">Save Checkpoint</button>' +
          '</div>' +
          '<div><div class="ya-sec-label">Active Session Checkpoints</div><div class="ya-list">' + cpRows + '</div></div>' +
        '</div>';

      workbenchEl.querySelector('#yaCreateSess').addEventListener('click', async () => {
        const input = workbenchEl.querySelector('#yaNewSessInput');
        const title = input.value.trim();
        await fetch('/trisha/api/sessions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ title }),
        });
        input.value = '';
      });
      workbenchEl.querySelector('#yaForkSess').addEventListener('click', async () => {
        await fetch('/trisha/api/sessions/fork', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      });
      workbenchEl.querySelectorAll('[data-sw]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const res = await fetch('/trisha/api/sessions/switch', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId: btn.getAttribute('data-sw') }),
          });
          if (res.ok) applyBootstrap(await res.json());
        });
      });
      workbenchEl.querySelectorAll('[data-del-s]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await fetch('/trisha/api/sessions/' + encodeURIComponent(btn.getAttribute('data-del-s')), { method: 'DELETE' });
        });
      });
      workbenchEl.querySelector('#yaCreateCp').addEventListener('click', async () => {
        const input = workbenchEl.querySelector('#yaCpLabelInput');
        await fetch('/trisha/api/checkpoints', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ label: input.value.trim() || 'Snapshot' }),
        });
        input.value = '';
        logSys('Checkpoint saved.', 'Checkpoint');
      });
      workbenchEl.querySelectorAll('[data-restore-cp]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const res = await fetch('/trisha/api/checkpoints/restore', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ checkpointId: btn.getAttribute('data-restore-cp') }),
          });
          if (res.ok) logSys('Restored checkpoint.', 'Checkpoint');
        });
      });
      return;
    }

    if (tab === 'tasks') {
      const rows = state.todos.length
        ? state.todos
            .map(
              (t) =>
                '<div class="ya-item">' +
                  '<div class="ya-item-main">' +
                    '<div class="ya-item-title' + (t.status === 'done' ? ' done' : '') + '">' + esc(t.title) + '</div>' +
                    '<div class="ya-item-meta">' + esc(t.status.toUpperCase()) + (t.detail ? ' · ' + esc(t.detail) : '') + '</div>' +
                  '</div>' +
                  '<div class="ya-item-actions">' +
                    '<button type="button" class="ya-btn sm" data-tog-todo="' + esc(t.id) + '">' + (t.status === 'done' ? 'Reopen' : 'Done') + '</button>' +
                  '</div>' +
                '</div>',
            )
            .join('')
        : '<div class="ya-empty">No active task graph yet. Ask Your-Agent to plan or execute a multi-step goal, or enable Plan Mode.</div>';

      workbenchEl.innerHTML =
        '<div class="ya-wb-head">' +
          '<div><span class="ya-wb-title">Tasks &amp; Plan Graph</span><span class="ya-wb-sub">Trisha Task Graph × DSH Plan Mode</span></div>' +
          '<div class="ya-row">' +
            '<button type="button" class="ya-btn sm" id="yaTogglePlan">' + (state.settings.mode === 'Plan Mode' ? 'Exit Plan Mode' : 'Enter Plan Mode') + '</button>' +
            '<button type="button" class="ya-btn sm" id="yaQuickUndo">Undo Last Edit</button>' +
          '</div>' +
        '</div>' +
        '<div class="ya-wb-body">' +
          (state.settings.mode === 'Plan Mode' && state.todos.length
            ? '<div class="ya-row"><button type="button" class="ya-btn primary" id="yaApprovePlanTop">Approve &amp; Execute Plan</button></div>'
            : '') +
          '<div class="ya-list">' + rows + '</div>' +
        '</div>';

      workbenchEl.querySelector('#yaTogglePlan').addEventListener('click', () => {
        void saveSettings({ mode: state.settings.mode === 'Plan Mode' ? 'Executive' : 'Plan Mode' }).then(renderWorkbench);
      });
      workbenchEl.querySelector('#yaQuickUndo').addEventListener('click', async () => {
        await fetch('/trisha/api/undo', { method: 'POST' });
      });
      const approveBtn = workbenchEl.querySelector('#yaApprovePlanTop');
      if (approveBtn) {
        approveBtn.addEventListener('click', async () => {
          approveBtn.disabled = true;
          await fetch('/trisha/api/plan/approve', { method: 'POST' });
        });
      }
      workbenchEl.querySelectorAll('[data-tog-todo]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await fetch('/trisha/api/todos/toggle', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: btn.getAttribute('data-tog-todo') }),
          });
        });
      });
      return;
    }

    if (tab === 'jobs') {
      const rows = state.jobs.length
        ? state.jobs
            .map(
              (j) =>
                '<div class="ya-item">' +
                  '<div class="ya-item-main">' +
                    '<div class="ya-item-title">' + esc(j.command) + '</div>' +
                    '<div class="ya-item-meta">' + esc(j.status.toUpperCase()) + ' · PID ' + (j.pid || '—') + ' · cwd: ' + esc(j.cwd) + (j.exitCode !== null ? ' · exit ' + j.exitCode : '') + '</div>' +
                    (j.output ? '<pre class="ya-pre">' + esc(j.output.slice(-2000)) + '</pre>' : '') +
                  '</div>' +
                  '<div class="ya-item-actions">' +
                    (j.status === 'running' ? '<button type="button" class="ya-btn danger sm" data-stop-job="' + esc(j.id) + '">Stop</button>' : '') +
                  '</div>' +
                '</div>',
            )
            .join('')
        : '<div class="ya-empty">No background processes running. Start a build, watch script, or shell command below.</div>';

      workbenchEl.innerHTML =
        '<div class="ya-wb-head">' +
          '<div><span class="ya-wb-title">Background Jobs</span><span class="ya-wb-sub">DeepSeek Harness persistent processes</span></div>' +
        '</div>' +
        '<div class="ya-wb-body">' +
          '<div class="ya-row">' +
            '<input class="ya-input" id="yaJobCmdInput" placeholder="Shell command (e.g. ls -la && node -v)">' +
            '<button type="button" class="ya-btn primary" id="yaStartJobBtn">Start Job</button>' +
          '</div>' +
          '<div class="ya-list">' + rows + '</div>' +
        '</div>';

      workbenchEl.querySelector('#yaStartJobBtn').addEventListener('click', async () => {
        const input = workbenchEl.querySelector('#yaJobCmdInput');
        const cmd = input.value.trim();
        if (!cmd) return;
        await fetch('/trisha/api/jobs', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ command: cmd }),
        });
        input.value = '';
      });
      workbenchEl.querySelectorAll('[data-stop-job]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await fetch('/trisha/api/jobs/stop', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jobId: btn.getAttribute('data-stop-job') }),
          });
        });
      });
      return;
    }

    if (tab === 'subagents') {
      const rows = state.subagents.length
        ? state.subagents
            .map(
              (s) =>
                '<div class="ya-item">' +
                  '<div class="ya-item-main">' +
                    '<div class="ya-item-title">' + esc(s.role) + ' · ' + esc(s.task) + '</div>' +
                    '<div class="ya-item-meta">' + esc(s.status.toUpperCase()) + ' · ' + formatTime(s.startedAt) + '</div>' +
                    (s.result ? '<pre class="ya-pre">' + esc(s.result) + '</pre>' : '') +
                  '</div>' +
                '</div>',
            )
            .join('')
        : '<div class="ya-empty">No specialist sub-agents dispatched yet. Spawn a Researcher, Reviewer, Architect, or Analyst below.</div>';

      workbenchEl.innerHTML =
        '<div class="ya-wb-head">' +
          '<div><span class="ya-wb-title">Sub-Agents &amp; Team</span><span class="ya-wb-sub">DeepSeek Harness parallel specialists</span></div>' +
        '</div>' +
        '<div class="ya-wb-body">' +
          '<div class="ya-stack">' +
            '<div class="ya-row">' +
              '<select class="ya-select" id="yaSubRole" style="max-width:170px;">' +
                '<option value="Researcher">Researcher</option>' +
                '<option value="Code Reviewer">Code Reviewer</option>' +
                '<option value="Architect">Architect</option>' +
                '<option value="Analyst">Analyst</option>' +
                '<option value="Debugger">Debugger</option>' +
              '</select>' +
              '<input class="ya-input" id="yaSubTask" placeholder="Task for specialist sub-agent...">' +
              '<button type="button" class="ya-btn primary" id="yaRunSubBtn">Dispatch</button>' +
            '</div>' +
          '</div>' +
          '<div class="ya-list">' + rows + '</div>' +
        '</div>';

      workbenchEl.querySelector('#yaRunSubBtn').addEventListener('click', async () => {
        const role = workbenchEl.querySelector('#yaSubRole').value;
        const input = workbenchEl.querySelector('#yaSubTask');
        const task = input.value.trim();
        if (!task) return;
        input.value = '';
        await fetch('/trisha/api/subagents', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ role, task }),
        });
      });
      return;
    }

    if (tab === 'reminders') {
      const remRows = state.reminders.length
        ? state.reminders
            .map(
              (r) =>
                '<div class="ya-item">' +
                  '<div class="ya-item-main">' +
                    '<div class="ya-item-title' + (r.completed ? ' done' : '') + '">' + esc(r.text) + '</div>' +
                    '<div class="ya-item-meta">Due ' + formatTime(r.dueAt) + (r.fired ? ' · Alerted' : '') + '</div>' +
                  '</div>' +
                  '<div class="ya-item-actions">' +
                    '<button type="button" class="ya-btn sm" data-tog-rem="' + esc(r.id) + '">' + (r.completed ? 'Undo' : 'Done') + '</button>' +
                    '<button type="button" class="ya-btn danger sm" data-del-rem="' + esc(r.id) + '">Remove</button>' +
                  '</div>' +
                '</div>',
            )
            .join('')
        : '<div class="ya-empty">No scheduled reminders.</div>';

      const monRows = state.monitors.length
        ? state.monitors
            .map(
              (m) =>
                '<div class="ya-item">' +
                  '<div class="ya-item-main">' +
                    '<div class="ya-item-title">' + esc(m.topic) + '</div>' +
                    '<div class="ya-item-meta">' + (m.lastCheckedAt ? 'Checked ' + formatTime(m.lastCheckedAt) : 'Not checked yet') + '</div>' +
                    (m.lastSummary ? '<pre class="ya-pre">' + esc(m.lastSummary) + '</pre>' : '') +
                  '</div>' +
                  '<div class="ya-item-actions">' +
                    '<button type="button" class="ya-btn ok sm" data-chk-mon="' + esc(m.id) + '">Check Now</button>' +
                    '<button type="button" class="ya-btn danger sm" data-del-mon="' + esc(m.id) + '">Remove</button>' +
                  '</div>' +
                '</div>',
            )
            .join('')
        : '<div class="ya-empty">No watched topics. Add one to monitor breaking news on demand.</div>';

      workbenchEl.innerHTML =
        '<div class="ya-wb-head">' +
          '<div><span class="ya-wb-title">Reminders &amp; Topic Monitors</span><span class="ya-wb-sub">Trisha proactive alerts</span></div>' +
        '</div>' +
        '<div class="ya-wb-body">' +
          '<div class="ya-row">' +
            '<input class="ya-input" id="yaRemText" placeholder="Reminder text...">' +
            '<input class="ya-input" id="yaRemMins" type="number" min="1" value="15" style="max-width:80px;" title="Minutes from now">' +
            '<button type="button" class="ya-btn primary" id="yaAddRem">Add (min)</button>' +
          '</div>' +
          '<div><div class="ya-sec-label">Scheduled Reminders</div><div class="ya-list">' + remRows + '</div></div>' +
          '<div class="ya-row">' +
            '<input class="ya-input" id="yaMonTopic" placeholder="Topic to monitor (e.g. Gemini 4 releases)...">' +
            '<button type="button" class="ya-btn" id="yaAddMon">Watch Topic</button>' +
          '</div>' +
          '<div><div class="ya-sec-label">Background Topic Monitors</div><div class="ya-list">' + monRows + '</div></div>' +
        '</div>';

      workbenchEl.querySelector('#yaAddRem').addEventListener('click', async () => {
        const textEl = workbenchEl.querySelector('#yaRemText');
        const minsEl = workbenchEl.querySelector('#yaRemMins');
        if (!textEl.value.trim()) return;
        await fetch('/trisha/api/reminders', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: textEl.value.trim(), inMinutes: Number(minsEl.value) || 15 }),
        });
        textEl.value = '';
      });
      workbenchEl.querySelectorAll('[data-tog-rem]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await fetch('/trisha/api/reminders/toggle', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: btn.getAttribute('data-tog-rem') }),
          });
        });
      });
      workbenchEl.querySelectorAll('[data-del-rem]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await fetch('/trisha/api/reminders/' + encodeURIComponent(btn.getAttribute('data-del-rem')), { method: 'DELETE' });
        });
      });
      workbenchEl.querySelector('#yaAddMon').addEventListener('click', async () => {
        const topicEl = workbenchEl.querySelector('#yaMonTopic');
        if (!topicEl.value.trim()) return;
        await fetch('/trisha/api/monitors', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ topic: topicEl.value.trim() }),
        });
        topicEl.value = '';
      });
      workbenchEl.querySelectorAll('[data-chk-mon]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          btn.textContent = 'Checking...';
          await fetch('/trisha/api/monitors/check', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: btn.getAttribute('data-chk-mon') }),
          });
        });
      });
      workbenchEl.querySelectorAll('[data-del-mon]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await fetch('/trisha/api/monitors/' + encodeURIComponent(btn.getAttribute('data-del-mon')), { method: 'DELETE' });
        });
      });
      return;
    }

    if (tab === 'clipboard') {
      workbenchEl.innerHTML =
        '<div class="ya-wb-head">' +
          '<div><span class="ya-wb-title">Clipboard Intelligence</span><span class="ya-wb-sub">Trisha instant text &amp; code transform</span></div>' +
          '<button type="button" class="ya-btn sm" id="yaPasteClip">Read Clipboard</button>' +
        '</div>' +
        '<div class="ya-wb-body">' +
          '<textarea class="ya-textarea" id="yaClipInput" placeholder="Paste any text, error stack, article, or code snippet here..."></textarea>' +
          '<div class="ya-row" style="flex-wrap:wrap;">' +
            '<button type="button" class="ya-btn primary" data-clip="summarise">Summarise</button>' +
            '<button type="button" class="ya-btn" data-clip="translate">Translate</button>' +
            '<button type="button" class="ya-btn" data-clip="explain">Explain</button>' +
            '<button type="button" class="ya-btn" data-clip="fix">Fix / Polish</button>' +
          '</div>' +
          (state.clipboardOutput ? '<pre class="ya-pre" style="max-height:280px;">' + esc(state.clipboardOutput) + '</pre>' : '') +
        '</div>';

      workbenchEl.querySelector('#yaPasteClip').addEventListener('click', async () => {
        try {
          const text = await navigator.clipboard.readText();
          workbenchEl.querySelector('#yaClipInput').value = text;
        } catch {
          logSys('Browser clipboard read blocked — paste directly with Ctrl+V / Cmd+V.', 'Clipboard');
        }
      });

      workbenchEl.querySelectorAll('[data-clip]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const text = workbenchEl.querySelector('#yaClipInput').value.trim();
          if (!text) return;
          const action = btn.getAttribute('data-clip');
          btn.disabled = true;
          try {
            const res = await fetch('/trisha/api/clipboard', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ text, action }),
            });
            const data = await res.json();
            state.clipboardOutput = res.ok ? data.output : data.error || 'Clipboard processing failed.';
            renderWorkbench();
          } catch (err) {
            state.clipboardOutput = 'Error: ' + String(err);
            renderWorkbench();
          }
        });
      });
      return;
    }

    if (tab === 'memory') {
      const items = [];
      for (const [cat, entries] of Object.entries(state.memory || {})) {
        for (const [key, item] of Object.entries(entries || {})) {
          items.push({ cat, key, value: item && item.value ? item.value : String(item) });
        }
      }

      const rows = items.length
        ? items
            .map(
              (m) =>
                '<div class="ya-item">' +
                  '<div class="ya-item-main">' +
                    '<div class="ya-item-title">' + esc(m.key) + ' — ' + esc(m.value) + '</div>' +
                    '<div class="ya-item-meta">' + esc(m.cat.toUpperCase()) + '</div>' +
                  '</div>' +
                  '<div class="ya-item-actions">' +
                    '<button type="button" class="ya-btn danger sm" data-del-mem-cat="' + esc(m.cat) + '" data-del-mem-key="' + esc(m.key) + '">Remove</button>' +
                  '</div>' +
                '</div>',
            )
            .join('')
        : '<div class="ya-empty">No persistent facts stored yet. Add preferences, language, or project notes below.</div>';

      workbenchEl.innerHTML =
        '<div class="ya-wb-head">' +
          '<div><span class="ya-wb-title">Persistent Memory</span><span class="ya-wb-sub">Cross-session knowledge</span></div>' +
        '</div>' +
        '<div class="ya-wb-body">' +
          '<div class="ya-row">' +
            '<input class="ya-input" id="yaMemCat" placeholder="Category" value="notes" style="max-width:110px;">' +
            '<input class="ya-input" id="yaMemKey" placeholder="Key" style="max-width:130px;">' +
            '<input class="ya-input" id="yaMemVal" placeholder="Fact to remember...">' +
            '<button type="button" class="ya-btn primary" id="yaSaveMem">Save</button>' +
          '</div>' +
          '<div class="ya-list">' + rows + '</div>' +
        '</div>';

      workbenchEl.querySelector('#yaSaveMem').addEventListener('click', async () => {
        const cat = workbenchEl.querySelector('#yaMemCat').value.trim() || 'notes';
        const key = workbenchEl.querySelector('#yaMemKey').value.trim();
        const val = workbenchEl.querySelector('#yaMemVal').value.trim();
        if (!key || !val) return;
        const res = await fetch('/trisha/api/memory', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ category: cat, key, value: val }),
        });
        if (res.ok) {
          const data = await res.json();
          state.memory = data.memory || {};
          updateTabCounts();
          renderWorkbench();
        }
      });

      workbenchEl.querySelectorAll('[data-del-mem-key]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const res = await fetch('/trisha/api/memory', {
            method: 'DELETE',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              category: btn.getAttribute('data-del-mem-cat'),
              key: btn.getAttribute('data-del-mem-key'),
            }),
          });
          if (res.ok) {
            const data = await res.json();
            state.memory = data.memory || {};
            updateTabCounts();
            renderWorkbench();
          }
        });
      });
      return;
    }

    if (tab === 'skills') {
      const skillRows = state.skills
        .map(
          (s) =>
            '<div class="ya-item">' +
              '<div class="ya-item-main">' +
                '<div class="ya-item-title">' + esc(s.name) + '</div>' +
                '<div class="ya-item-meta">' + esc(s.source.toUpperCase()) + ' · ' + esc(s.description) + '</div>' +
              '</div>' +
            '</div>',
        )
        .join('');

      workbenchEl.innerHTML =
        '<div class="ya-wb-head">' +
          '<div><span class="ya-wb-title">Skills &amp; Unified Modules</span><span class="ya-wb-sub">' + state.trishaActions.length + ' Trisha · ' + state.deepseekPackages.length + ' DeepSeek Harness</span></div>' +
        '</div>' +
        '<div class="ya-wb-body">' +
          '<div class="ya-stack">' +
            '<div class="ya-row">' +
              '<input class="ya-input" id="yaSkillName" placeholder="Skill name (e.g. code-audit)" style="max-width:190px;">' +
              '<input class="ya-input" id="yaSkillDesc" placeholder="Short description...">' +
            '</div>' +
            '<textarea class="ya-textarea" id="yaSkillBody" placeholder="Markdown instructions loaded into Your-Agent system prompt..."></textarea>' +
            '<div class="ya-row"><button type="button" class="ya-btn primary" id="yaCreateSkill">Save Custom Skill</button></div>' +
          '</div>' +
          '<div><div class="ya-sec-label">Active Skills</div><div class="ya-list">' + skillRows + '</div></div>' +
        '</div>';

      workbenchEl.querySelector('#yaCreateSkill').addEventListener('click', async () => {
        const name = workbenchEl.querySelector('#yaSkillName').value.trim();
        const description = workbenchEl.querySelector('#yaSkillDesc').value.trim();
        const content = workbenchEl.querySelector('#yaSkillBody').value.trim();
        if (!name || !content) return;
        const res = await fetch('/trisha/api/skills', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name, description, content }),
        });
        if (res.ok) {
          const all = await fetch('/trisha/api/skills').then((r) => r.json());
          state.skills = all.skills || [];
          updateTabCounts();
          renderWorkbench();
          logSys('Saved custom skill: ' + name, 'Skills');
        }
      });
    }
  }

  function closeDrawerIfOpen() {
    const drawer = document.getElementById('drawer');
    const drawerClose = document.getElementById('drawerClose');
    if (drawer && drawer.classList.contains('on') && drawerClose) {
      drawerClose.click();
    }
  }

  function openDeepSeekConsole() {
    closeDrawerIfOpen();
    if (!dshModalEl) {
      dshModalEl = document.createElement('div');
      dshModalEl.className = 'unified-modal-backdrop';
      dshModalEl.id = 'dshStudioModal';
      dshModalEl.innerHTML =
        '<div class="unified-dsh-shell" role="dialog" aria-label="DeepSeek Harness Console">' +
          '<div class="unified-dsh-bar">' +
            '<div class="unified-dsh-title"><span>DeepSeek Harness Console</span><small>Underlying Cordis Runtime</small></div>' +
            '<div class="ya-row">' +
              '<button class="ya-btn" id="dshReloadBtn" type="button">Reload</button>' +
              '<button class="ya-btn primary" id="dshCloseBtn" type="button">Return to Your-Agent</button>' +
            '</div>' +
          '</div>' +
          '<iframe class="unified-dsh-frame" id="dshStudioFrame" title="DeepSeek Harness Console"></iframe>' +
        '</div>';
      document.body.appendChild(dshModalEl);

      dshModalEl.addEventListener('click', (e) => {
        if (e.target === dshModalEl) dshModalEl.classList.remove('open');
      });
      dshModalEl.querySelector('#dshCloseBtn').addEventListener('click', () => dshModalEl.classList.remove('open'));
      dshModalEl.querySelector('#dshReloadBtn').addEventListener('click', () => {
        const frame = dshModalEl.querySelector('#dshStudioFrame');
        if (frame) frame.src = '/dsh/';
      });
    }
    const frame = dshModalEl.querySelector('#dshStudioFrame');
    if (frame && !dshIframeLoaded) {
      frame.src = '/dsh/';
      dshIframeLoaded = true;
    }
    dshModalEl.classList.add('open');
  }

  function openCustomiseModal() {
    closeDrawerIfOpen();
    if (!customiseModalEl) {
      customiseModalEl = document.createElement('div');
      customiseModalEl.className = 'unified-modal-backdrop';
      customiseModalEl.id = 'yourAgentCustomiseModal';
      document.body.appendChild(customiseModalEl);
      customiseModalEl.addEventListener('click', (e) => {
        if (e.target === customiseModalEl) customiseModalEl.classList.remove('open');
      });
    }

    let selectedAccent = state.settings.accentColor || '#E8451C';
    const modelOptions = MODELS.map(
      (m) => '<option value="' + m.id + '"' + (m.id === state.settings.model ? ' selected' : '') + '>' + m.label + '</option>',
    ).join('');
    const presetOptions = PRESETS.map(
      (p) => '<option value="' + p + '"' + (p === state.settings.preset ? ' selected' : '') + '>' + p + '</option>',
    ).join('');
    const policyOptions = POLICIES.map(
      (p) => '<option value="' + p + '"' + (p === state.settings.permissionPolicy ? ' selected' : '') + '>' + POLICY_LABELS[p] + '</option>',
    ).join('');
    const swatches = ACCENT_PRESETS.map(
      (s) =>
        '<button type="button" class="unified-swatch' +
        (s.hex.toLowerCase() === selectedAccent.toLowerCase() ? ' active' : '') +
        '" data-hex="' + s.hex + '" title="' + s.name + '" style="background:' + s.hex + '"></button>',
    ).join('');

    customiseModalEl.innerHTML =
      '<div class="unified-dialog" role="dialog" aria-label="Customise Your-Agent">' +
        '<div class="unified-dsh-bar">' +
          '<div class="unified-dsh-title"><span>Customise Your-Agent</span><small>Unified Preferences</small></div>' +
          '<button class="ya-btn sm" id="custCloseBtn" type="button">Close</button>' +
        '</div>' +
        '<form class="unified-dialog-body" id="custForm">' +
          '<div class="unified-field"><label for="custAssistantName">Agent Name</label><input class="ya-input" id="custAssistantName" type="text" maxlength="32" value="' + esc(state.settings.assistantName) + '"></div>' +
          '<div class="unified-field"><label for="custUserName">Your Name</label><input class="ya-input" id="custUserName" type="text" maxlength="40" value="' + esc(state.settings.userName) + '"></div>' +
          '<div class="unified-field"><label for="custModel">Active Gemini Model</label><select class="ya-select" id="custModel">' + modelOptions + '</select></div>' +
          '<div class="unified-field"><label for="custPreset">Agent Preset</label><select class="ya-select" id="custPreset">' + presetOptions + '</select></div>' +
          '<div class="unified-field"><label for="custPolicy">Permission Policy</label><select class="ya-select" id="custPolicy">' + policyOptions + '</select></div>' +
          '<div class="unified-field"><label>Accent Palette</label><div class="unified-swatches">' + swatches + '</div></div>' +
          '<div class="unified-dialog-foot">' +
            '<button type="button" class="ya-btn" id="custCancelBtn">Cancel</button>' +
            '<button type="submit" class="ya-btn primary">Save</button>' +
          '</div>' +
        '</form>' +
      '</div>';

    customiseModalEl.querySelector('#custCloseBtn').addEventListener('click', () => customiseModalEl.classList.remove('open'));
    customiseModalEl.querySelector('#custCancelBtn').addEventListener('click', () => customiseModalEl.classList.remove('open'));
    customiseModalEl.querySelectorAll('.unified-swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedAccent = btn.getAttribute('data-hex') || '#E8451C';
        customiseModalEl.querySelectorAll('.unified-swatch').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    customiseModalEl.querySelector('#custForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      await saveSettings({
        assistantName: customiseModalEl.querySelector('#custAssistantName').value.trim() || 'Your-Agent',
        userName: customiseModalEl.querySelector('#custUserName').value.trim() || 'User',
        model: customiseModalEl.querySelector('#custModel').value,
        preset: customiseModalEl.querySelector('#custPreset').value,
        permissionPolicy: customiseModalEl.querySelector('#custPolicy').value,
        accentColor: selectedAccent,
      });
      customiseModalEl.classList.remove('open');
      logSys('Preferences updated.', 'Settings');
    });

    customiseModalEl.classList.add('open');
  }

  // ── Core Command, Voice, Uploads & Drawer Actions ───────────────────────────
  async function runTextCommand(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return;
    stopSpeaking();

    try {
      const res = await fetch('/trisha/api/command', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (!sseConnected) logSys(data.error || 'Command failed.', 'Error');
        return;
      }
      if (!sseConnected && data.reply) logAi(data.reply);
      if (data.reply && state.settings.ttsEnabled) speakText(data.reply);
    } catch (err) {
      logSys('Network error: ' + (err && err.message ? err.message : String(err)), 'Error');
      if (typeof window.setAppState === 'function') window.setAppState('IDLE');
    }
  }

  async function runInterrupt() {
    stopSpeaking();
    stopVoiceRecognition();
    try {
      await fetch('/trisha/api/interrupt', { method: 'POST' });
    } catch {
      // ignore
    }
  }

  function stopVoiceRecognition() {
    micListening = false;
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        // ignore
      }
      recognition = null;
    }
    if (typeof window.setMutedState === 'function') window.setMutedState(true);
  }

  function toggleVoiceRecognition() {
    if (micListening) {
      stopVoiceRecognition();
      logSys('Voice input paused.', 'Voice');
      return;
    }
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      micListening = true;
      if (typeof window.setMutedState === 'function') window.setMutedState(false);
      logSys('Browser speech recognition unavailable — type directly in Message below.', 'Voice');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onstart = () => {
        micListening = true;
        if (typeof window.setAppState === 'function') window.setAppState('LISTENING');
      };
      rec.onresult = (event) => {
        const transcript =
          event.results && event.results[0] && event.results[0][0] ? event.results[0][0].transcript.trim() : '';
        if (transcript) {
          if (typeof window.addJournalEntry === 'function') window.addJournalEntry('you', transcript);
          void runTextCommand(transcript);
        }
      };
      rec.onerror = (event) => {
        if (event.error !== 'no-speech' && event.error !== 'aborted') {
          logSys('Voice input error: ' + event.error, 'Voice');
        }
        stopVoiceRecognition();
      };
      rec.onend = () => {
        micListening = false;
        recognition = null;
        if (typeof window.setMutedState === 'function') window.setMutedState(true);
      };
      recognition = rec;
      rec.start();
    } catch (err) {
      logSys('Could not start voice capture: ' + String(err), 'Voice');
      stopVoiceRecognition();
    }
  }

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
  }

  async function uploadBrowserFiles(fileList) {
    if (!fileList || !fileList.length) return;
    for (const file of Array.from(fileList)) {
      if (file.size > 9 * 1024 * 1024) {
        logSys('Skipped ' + file.name + ' (exceeds 9 MB limit).', 'Upload');
        continue;
      }
      try {
        const dataBase64 = await readFileAsBase64(file);
        const res = await fetch('/trisha/api/upload', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            dataBase64,
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          logSys('Upload failed for ' + file.name + ': ' + (errData.error || res.statusText), 'Upload');
        }
      } catch (err) {
        logSys('Upload error: ' + String(err), 'Upload');
      }
    }
  }

  async function showCapabilitiesReport() {
    try {
      const res = await fetch('/trisha/api/capabilities');
      const data = await res.json();
      showReport(data.title || 'Your-Agent Capabilities', data.body || '');
    } catch {
      logSys('Could not load capabilities index.', 'Core');
    }
  }

  async function showAudioDevicesReport() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      logSys('Audio device enumeration unavailable in this browser.', 'Audio');
      return;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const audio = devices.filter((d) => d.kind === 'audioinput' || d.kind === 'audiooutput');
      const lines = audio.length
        ? audio.map(
            (d, i) =>
              (i + 1) +
              '. [' + (d.kind === 'audioinput' ? 'MIC' : 'OUT') + '] ' +
              (d.label || 'Default ' + (d.kind === 'audioinput' ? 'Microphone' : 'Speaker')),
          )
        : ['No audio devices reported.'];
      showReport('Audio Devices', lines.join('\n'));
    } catch {
      logSys('Grant microphone permission to view audio device names.', 'Audio');
    }
  }

  async function runMorningBrief() {
    closeDrawerIfOpen();
    logSys('Preparing Executive Morning Briefing...', 'Morning Brief');
    try {
      const res = await fetch('/trisha/api/morning-brief', { method: 'POST' });
      const data = await res.json();
      if (!res.ok && !sseConnected) logSys(data.error || 'Morning briefing failed.', 'Error');
      if (!sseConnected && data.reply) logAi(data.reply);
      if (data.reply && state.settings.ttsEnabled) speakText(data.reply);
    } catch (err) {
      logSys('Morning briefing error: ' + String(err), 'Error');
    }
  }

  async function handleDrawerAction(key) {
    switch (key) {
      case 'model': {
        const idx = MODELS.findIndex((m) => m.id === state.settings.model);
        const nextModel = MODELS[(idx + 1) % MODELS.length];
        await saveSettings({ model: nextModel.id });
        logSys('Active model: ' + nextModel.label + '.', 'Model');
        break;
      }
      case 'planmode': {
        const nextMode = state.settings.mode === 'Plan Mode' ? 'Executive' : 'Plan Mode';
        await saveSettings({ mode: nextMode });
        logSys('Plan Mode ' + (nextMode === 'Plan Mode' ? 'enabled (read-only planning).' : 'disabled.'), 'Plan Mode');
        break;
      }
      case 'tts': {
        const next = !state.settings.ttsEnabled;
        await saveSettings({ ttsEnabled: next });
        if (!next) stopSpeaking();
        logSys('Voice output (TTS) ' + (next ? 'enabled' : 'disabled') + '.', 'Voice');
        break;
      }
      case 'sessions':
        closeDrawerIfOpen();
        switchWorkbenchTab('sessions');
        break;
      case 'jobs':
        closeDrawerIfOpen();
        switchWorkbenchTab('jobs');
        break;
      case 'subagents':
        closeDrawerIfOpen();
        switchWorkbenchTab('subagents');
        break;
      case 'reminders':
        closeDrawerIfOpen();
        switchWorkbenchTab('reminders');
        break;
      case 'clipboard':
        closeDrawerIfOpen();
        switchWorkbenchTab('clipboard');
        break;
      case 'memory':
        closeDrawerIfOpen();
        switchWorkbenchTab('memory');
        break;
      case 'plugins':
      case 'pluginsettings':
        closeDrawerIfOpen();
        switchWorkbenchTab('skills');
        break;
      case 'dshconsole':
        openDeepSeekConsole();
        break;
      case 'customise':
        openCustomiseModal();
        break;
      case 'morning': {
        const item = document.querySelector('.ditem[data-key="morning"]');
        const isOn = item ? item.classList.contains('on') : true;
        await saveSettings({ morningBriefEnabled: isOn });
        if (isOn) void runMorningBrief();
        break;
      }
      case 'remote': {
        const item = document.querySelector('.ditem[data-key="remote"]');
        await saveSettings({ remoteEnabled: item ? item.classList.contains('on') : true });
        break;
      }
      case 'wake': {
        const next = !state.settings.wakeEnabled;
        await saveSettings({ wakeEnabled: next });
        logSys('Wake trigger ' + (next ? 'active (Space / F8)' : 'paused') + '.', 'Wake');
        break;
      }
      case 'audio':
        closeDrawerIfOpen();
        void showAudioDevicesReport();
        break;
      case 'shortcut':
        logSys('Bookmark this URL or install via browser menu for instant desktop access.', 'Controls');
        break;
      default:
        break;
    }
  }

  function enhanceDom() {
    // Update footer cleanly
    const footerRight = document.querySelector('.footer > div:last-child');
    if (footerRight) {
      footerRight.innerHTML = 'YOUR-AGENT<span class="sep">·</span>UNIFIED';
    }

    // Add Engine status row in left static telemetry
    const statsStatic = document.querySelector('.stats-static');
    if (statsStatic && !document.getElementById('dshStatVal')) {
      const row = document.createElement('div');
      row.className = 'stat-row';
      row.innerHTML = '<span>Runtime</span><i class="leader"></i><b id="dshStatVal">BOOTING</b>';
      statsStatic.appendChild(row);
    }

    // Replace static Mode button with unified Mode cycler (Executive / Plan Mode / Autonomous / Research)
    const existingProto = document.getElementById('protoBtn');
    if (existingProto) {
      const clone = existingProto.cloneNode(true);
      existingProto.replaceWith(clone);
      clone.addEventListener('click', async () => {
        const idx = MODES.indexOf(state.settings.mode);
        const nextMode = MODES[(idx + 1) % MODES.length];
        await saveSettings({ mode: nextMode });
        logSys('Mode switched to ' + nextMode + '.', 'Mode');
      });
    }

    // Add Policy & Preset buttons to left actions column (native DeepSeek Harness controls)
    const actionsBox = document.querySelector('.col-l .actions');
    if (actionsBox && !document.getElementById('yaPolicyBtn')) {
      const policyBtn = document.createElement('button');
      policyBtn.className = 'act';
      policyBtn.id = 'yaPolicyBtn';
      policyBtn.innerHTML = '<span class="act-label">Policy</span><span class="act-val" id="yaPolicyVal">Full Access</span>';
      policyBtn.addEventListener('click', async () => {
        const idx = POLICIES.indexOf(state.settings.permissionPolicy);
        const nextPolicy = POLICIES[(idx + 1) % POLICIES.length];
        await saveSettings({ permissionPolicy: nextPolicy });
        logSys('Permission policy set to ' + POLICY_LABELS[nextPolicy] + '.', 'Policy');
      });

      const presetBtn = document.createElement('button');
      presetBtn.className = 'act';
      presetBtn.id = 'yaPresetBtn';
      presetBtn.innerHTML = '<span class="act-label">Preset</span><span class="act-val" id="yaPresetVal">Unified Core</span>';
      presetBtn.addEventListener('click', async () => {
        const idx = PRESETS.indexOf(state.settings.preset);
        const nextPreset = PRESETS[(idx + 1) % PRESETS.length];
        await saveSettings({ preset: nextPreset });
        logSys('Agent preset switched to ' + nextPreset + '.', 'Preset');
      });

      actionsBox.appendChild(policyBtn);
      actionsBox.appendChild(presetBtn);
    }

    // Mount Center Workbench container + single-line unboxed tab strip inside #center
    const center = document.getElementById('center');
    if (center && !document.getElementById('yaWorkbench')) {
      workbenchEl = document.createElement('section');
      workbenchEl.className = 'ya-workbench';
      workbenchEl.id = 'yaWorkbench';
      workbenchEl.setAttribute('aria-label', 'Your-Agent Workbench');
      workbenchEl.addEventListener('click', (e) => e.stopPropagation());
      center.appendChild(workbenchEl);

      tabStripEl = document.createElement('nav');
      tabStripEl.className = 'ya-tabs';
      tabStripEl.setAttribute('aria-label', 'Workspace tools');
      tabStripEl.addEventListener('click', (e) => e.stopPropagation());
      tabStripEl.innerHTML = WORKBENCH_TABS.map(
        (t) =>
          '<button type="button" class="ya-tab' +
          (t.id === 'wave' ? ' active' : '') +
          '" data-tab="' + t.id + '">' +
          t.label +
          (t.id !== 'wave' && t.id !== 'clipboard' ? '<span class="ya-tab-count"></span>' : '') +
          '</button>',
      ).join('');
      tabStripEl.querySelectorAll('.ya-tab').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          switchWorkbenchTab(btn.getAttribute('data-tab'));
        });
      });
      center.appendChild(tabStripEl);
    }

    // Add attached uploads container under #dropNote
    const dropNote = document.getElementById('dropNote');
    if (dropNote && !document.getElementById('yaUploadsList')) {
      const list = document.createElement('div');
      list.className = 'ya-uploads-list';
      list.id = 'yaUploadsList';
      dropNote.insertAdjacentElement('afterend', list);
    }

    // Add slash-command hint bar right above #cmd-wrap
    const cmdWrap = document.querySelector('.cmd-wrap');
    const cmdInput = document.getElementById('cmd');
    if (cmdWrap && cmdInput && !document.getElementById('yaSlashHints')) {
      const hints = document.createElement('div');
      hints.className = 'ya-slash-hints';
      hints.id = 'yaSlashHints';
      hints.innerHTML = SLASH_COMMANDS.map(
        (item) =>
          '<button type="button" class="ya-slash-btn" data-slash="' + esc(item.cmd) + '">' +
            esc(item.cmd.trim()) + ' · ' + esc(item.desc) +
          '</button>',
      ).join('');
      hints.querySelectorAll('.ya-slash-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          cmdInput.value = btn.getAttribute('data-slash') || '';
          hints.classList.remove('open');
          cmdInput.focus();
        });
      });
      cmdWrap.insertAdjacentElement('beforebegin', hints);

      cmdInput.addEventListener('input', () => {
        hints.classList.toggle('open', cmdInput.value.startsWith('/') && !cmdInput.value.includes(' '));
      });
      cmdInput.addEventListener('blur', () => {
        setTimeout(() => hints.classList.remove('open'), 180);
      });
    }

    // Enrich slide-out Controls drawer with unified Your-Agent controls
    const drawerList = document.querySelector('.drawer-list');
    if (drawerList && !drawerList.querySelector('[data-key="planmode"]')) {
      const makeDrawerBtn = (key, label, valText, valId, iconPath) => {
        const b = document.createElement('button');
        b.className = 'ditem';
        b.dataset.key = key;
        b.innerHTML =
          '<span class="dicon"><svg viewBox="0 0 16 16">' + iconPath + '</svg></span>' +
          '<span class="dlabel">' + label + '</span>' +
          (valText ? '<span class="dval"' + (valId ? ' id="' + valId + '"' : '') + '>' + valText + '</span>' : '');
        b.addEventListener('click', () => void handleDrawerAction(key));
        return b;
      };

      const extras = [
        makeDrawerBtn('model', 'Active Model', shortModelLabel(state.settings.model), 'dshModelVal', '<path d="M8 2l5 3v6l-5 3-5-3V5l5-3z"/><path d="M8 8l5-3M8 8v6M8 8L3 5"/>'),
        makeDrawerBtn('planmode', 'Plan Mode (Read-Only)', 'Off', 'yaPlanDrawerVal', '<rect x="3" y="2.5" width="10" height="11" rx="1"/><path d="M5.5 6h5M5.5 8.5h5M5.5 11h3"/>'),
        makeDrawerBtn('tts', 'Voice output (TTS)', 'Off', 'ttsVal', '<path d="M3 6.5h2.5L9 3.5v9L5.5 9.5H3z"/><path d="M11.3 5.5a3.5 3.5 0 0 1 0 5"/>'),
        makeDrawerBtn('sessions', 'Sessions & Checkpoints', 'Open', '', '<path d="M3 4h10M3 8h10M3 12h7"/>'),
        makeDrawerBtn('jobs', 'Background Jobs', 'Open', '', '<rect x="2" y="3" width="12" height="10" rx="1.2"/><path d="M5 7l2 1.6-2 1.6M8.5 10.2H11"/>'),
        makeDrawerBtn('subagents', 'Sub-Agents & Team', 'Open', '', '<circle cx="5.5" cy="6" r="2"/><circle cx="11" cy="6.5" r="1.6"/><path d="M2.5 12.5c.5-2 2-3 3-3s2.5 1 3 3M9.5 12.5c.3-1.3 1.2-2 2.2-2s1.7.7 2 2"/>'),
        makeDrawerBtn('reminders', 'Reminders & Monitors', 'Open', '', '<circle cx="8" cy="8.5" r="5"/><path d="M8 5.8v3l2 1.2M5.5 2h5"/>'),
        makeDrawerBtn('clipboard', 'Clipboard Intelligence', 'Open', '', '<rect x="4" y="3" width="8" height="11" rx="1"/><path d="M6 2h4v2H6z"/>'),
      ];
      for (let i = extras.length - 1; i >= 0; i--) {
        drawerList.prepend(extras[i]);
      }

      drawerList.appendChild(
        makeDrawerBtn('dshconsole', 'DeepSeek Harness Console', 'Raw', '', '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M5 6.5l2 1.8-2 1.8M8.5 10.1H11"/>'),
      );
    }

    // Hook real binary file uploads
    const fileInput = document.getElementById('fileInput');
    if (fileInput) {
      fileInput.addEventListener('change', () => {
        if (fileInput.files && fileInput.files.length) void uploadBrowserFiles(fileInput.files);
      });
    }
    const drop = document.getElementById('drop');
    if (drop) {
      drop.addEventListener('drop', (e) => {
        const files = e.dataTransfer && e.dataTransfer.files;
        if (files && files.length) void uploadBrowserFiles(files);
      });
    }

    // Escape closes overlays or returns to Wave view
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (dshModalEl && dshModalEl.classList.contains('open')) {
          e.preventDefault();
          e.stopPropagation();
          dshModalEl.classList.remove('open');
        } else if (customiseModalEl && customiseModalEl.classList.contains('open')) {
          e.preventDefault();
          e.stopPropagation();
          customiseModalEl.classList.remove('open');
        }
      }
    });
  }

  function applyBootstrap(data) {
    if (!data || typeof data !== 'object') return;
    if (data.settings) applySettingsToUi(data.settings);
    if (data.metrics) applyMetricsToUi(data.metrics);
    state.activeSessionId = data.activeSessionId || '';
    state.sessions = data.sessions || [];
    state.checkpoints = data.checkpoints || [];
    state.todos = data.todos || [];
    state.jobs = data.jobs || [];
    state.subagents = data.subagents || [];
    state.reminders = data.reminders || [];
    state.monitors = data.monitors || [];
    state.memory = data.memory || {};
    state.uploads = data.uploads || [];
    state.skills = data.skills || [];

    if (Array.isArray(data.journal) && data.journal.length > 0) {
      renderJournalFromSession(data.journal);
    }
    if (Array.isArray(data.pendingApprovals)) {
      data.pendingApprovals.forEach(appendApprovalCard);
    }
    renderUploadsList();
    updateTabCounts();
    renderWorkbench();
  }

  function connectEventStream() {
    if (eventSource) {
      try {
        eventSource.close();
      } catch {
        // ignore
      }
    }

    eventSource = new EventSource('/trisha/api/events');
    eventSource.onopen = () => {
      sseConnected = true;
    };
    eventSource.onerror = () => {
      sseConnected = false;
    };
    eventSource.onmessage = (ev) => {
      let parsed;
      try {
        parsed = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (!parsed || !parsed.type) return;
      const p = parsed.payload || {};

      switch (parsed.type) {
        case 'metrics':
          applyMetricsToUi(p);
          break;
        case 'settings':
          applySettingsToUi(p);
          break;
        case 'state':
          if (typeof window.setAppState === 'function' && p.state) {
            const hlb = document.querySelector('.hl-b');
            if (p.state === 'PLANNING' && hlb) {
              hlb.innerHTML = 'Planning<span class="hl-dot">.</span>';
              const appEl = document.getElementById('app');
              if (appEl) appEl.classList.add('on');
              const micVal = document.getElementById('micVal');
              if (micVal) micVal.textContent = 'Planning';
            } else {
              window.setAppState(p.state);
            }
          }
          break;
        case 'audio':
          if (typeof window.setAudioLevel === 'function' && typeof p.level === 'number') {
            window.setAudioLevel(p.level);
          }
          break;
        case 'log':
          if (typeof window.addJournalEntry === 'function' && p.text) {
            if (p.kind === 'ai') {
              const logEl = document.getElementById('log');
              const logCount = document.getElementById('logCount');
              if (logEl) {
                const el = document.createElement('div');
                el.className = 'msg ai';
                el.innerHTML =
                  '<span class="who">' + esc(state.settings.assistantName || 'Your-Agent') + '</span>' +
                  '<span class="txt">' + esc(p.text) + '</span>';
                logEl.appendChild(el);
                if (logCount) logCount.textContent = String(logEl.children.length);
                logEl.scrollTop = logEl.scrollHeight;
              }
            } else {
              window.addJournalEntry(p.kind || 'sys', p.text, p.tag);
            }
          }
          break;
        case 'report':
          showReport(p.title || 'Report', p.body || '');
          break;
        case 'diff':
          appendDiffCard(p.title || 'Patch', p.diff || '');
          break;
        case 'todos':
          state.todos = p.items || [];
          updateTabCounts();
          if (state.activeTab === 'tasks') renderWorkbench();
          break;
        case 'jobs':
          state.jobs = p.jobs || [];
          updateTabCounts();
          if (state.activeTab === 'jobs') renderWorkbench();
          break;
        case 'subagents':
          state.subagents = p.subagents || [];
          updateTabCounts();
          if (state.activeTab === 'subagents') renderWorkbench();
          break;
        case 'reminders':
          state.reminders = p.reminders || [];
          updateTabCounts();
          if (state.activeTab === 'reminders') renderWorkbench();
          break;
        case 'monitors':
          state.monitors = p.monitors || [];
          updateTabCounts();
          if (state.activeTab === 'reminders') renderWorkbench();
          break;
        case 'uploads':
          state.uploads = p.uploads || [];
          renderUploadsList();
          break;
        case 'sessions':
          state.activeSessionId = p.activeSessionId || state.activeSessionId;
          state.sessions = p.sessions || state.sessions;
          state.checkpoints = p.checkpoints || state.checkpoints;
          state.todos = p.todos || state.todos;
          if (Array.isArray(p.journal)) renderJournalFromSession(p.journal);
          updateTabCounts();
          if (state.activeTab === 'sessions' || state.activeTab === 'tasks') renderWorkbench();
          break;
        case 'approval_request':
          appendApprovalCard(p);
          break;
        case 'approval_resolved':
          markApprovalResolved(p.id, p.decision);
          break;
        case 'plan_proposal':
          appendPlanProposalCard(p);
          break;
        default:
          break;
      }
    };
  }

  // Expose web pyBridge for Trisha HUD hooks
  window.pyBridge = {
    onTextCommand: (v) => void runTextCommand(v),
    onDrawerAction: (key) => void handleDrawerAction(key),
    onCapabilitiesClick: () => void showCapabilitiesReport(),
    onInterrupt: () => void runInterrupt(),
    toggleMute: () => toggleVoiceRecognition(),
    onFilesLoaded: () => {},
  };

  function boot() {
    enhanceDom();
    connectEventStream();

    fetch('/trisha/api/bootstrap')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) applyBootstrap(data);
      })
      .catch(() => {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
