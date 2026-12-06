(function () {
  'use strict';

  const MODELS = [
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
    { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite' },
    { id: 'gemini-4-neon', label: 'Gemini 4 Neon' },
    { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon' },
  ];

  const MODES = ['Executive', 'Autonomous', 'Research', 'DeepSeek Harness'];

  const ACCENT_PRESETS = [
    { name: 'Vermilion', hex: '#E8451C' },
    { name: 'Forest', hex: '#2F6B4F' },
    { name: 'Cobalt', hex: '#2454A8' },
    { name: 'Ochre', hex: '#B4690E' },
    { name: 'Plum', hex: '#7B3466' },
  ];

  let currentSettings = {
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

  let sseConnected = false;
  let eventSource = null;
  let recognition = null;
  let micListening = false;
  let dshModalEl = null;
  let dshIframeLoaded = false;
  let customiseModalEl = null;
  let ttsPulseTimer = null;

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

  function shortModelLabel(modelId) {
    const found = MODELS.find((m) => m.id === modelId);
    return found ? found.label.replace('Gemini ', 'G') : modelId;
  }

  function injectEditorialStyles() {
    if (document.getElementById('trisha-unified-styles')) return;
    const style = document.createElement('style');
    style.id = 'trisha-unified-styles';
    style.textContent = `
      .unified-modal-backdrop {
        position: fixed;
        inset: 0;
        z-index: 600;
        background: rgba(22, 21, 15, 0.42);
        backdrop-filter: blur(4px);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 1.5rem;
      }
      .unified-modal-backdrop.open {
        display: flex;
      }
      .unified-dsh-shell {
        width: min(1440px, 96vw);
        height: min(92vh, 960px);
        background: var(--paper, #F0ECE4);
        border: 1px solid var(--hair2, rgba(22, 21, 15, 0.24));
        border-radius: 6px;
        box-shadow: 0 28px 80px rgba(22, 21, 15, 0.26);
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .unified-dsh-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0.7rem 1.1rem;
        border-bottom: 1px solid var(--hair, rgba(22, 21, 15, 0.14));
        background: var(--paper, #F0ECE4);
        color: var(--ink, #16150F);
      }
      .unified-dsh-title {
        display: flex;
        align-items: baseline;
        gap: 0.65rem;
        font-family: var(--serif, Georgia, serif);
        font-size: 0.96rem;
        font-weight: 600;
      }
      .unified-dsh-title small {
        font-family: var(--mono, monospace);
        font-size: 0.62rem;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: var(--muted, rgba(22, 21, 15, 0.56));
      }
      .unified-dsh-actions {
        display: flex;
        align-items: center;
        gap: 0.55rem;
      }
      .unified-btn {
        font-family: var(--mono, monospace);
        font-size: 0.64rem;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        padding: 0.42rem 0.78rem;
        border-radius: 3px;
        border: 1px solid var(--hair2, rgba(22, 21, 15, 0.24));
        background: transparent;
        color: var(--ink, #16150F);
        cursor: pointer;
        transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
      }
      .unified-btn:hover {
        border-color: var(--accent, #E8451C);
        color: var(--accent, #E8451C);
      }
      .unified-btn.primary {
        background: var(--ink, #16150F);
        border-color: var(--ink, #16150F);
        color: var(--paper, #F0ECE4);
      }
      .unified-btn.primary:hover {
        background: var(--accent, #E8451C);
        border-color: var(--accent, #E8451C);
        color: #fff;
      }
      .unified-dsh-frame {
        flex: 1 1 auto;
        width: 100%;
        height: 100%;
        border: 0;
        background: #111;
      }
      .unified-dialog {
        width: min(460px, 94vw);
        background: var(--paper, #F0ECE4);
        border: 1px solid var(--hair2, rgba(22, 21, 15, 0.24));
        border-radius: 6px;
        box-shadow: 0 24px 64px rgba(22, 21, 15, 0.24);
        color: var(--ink, #16150F);
        overflow: hidden;
      }
      .unified-dialog-body {
        padding: 1.1rem 1.2rem 1.2rem;
        display: flex;
        flex-direction: column;
        gap: 0.9rem;
      }
      .unified-field {
        display: flex;
        flex-direction: column;
        gap: 0.32rem;
      }
      .unified-field label {
        font-family: var(--mono, monospace);
        font-size: 0.6rem;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: var(--muted, rgba(22, 21, 15, 0.56));
      }
      .unified-field input,
      .unified-field select {
        font-family: var(--sans, sans-serif);
        font-size: 0.85rem;
        padding: 0.52rem 0.65rem;
        border: 1px solid var(--hair2, rgba(22, 21, 15, 0.24));
        border-radius: 3px;
        background: rgba(255, 255, 255, 0.55);
        color: var(--ink, #16150F);
        outline: none;
      }
      .unified-field input:focus,
      .unified-field select:focus {
        border-color: var(--accent, #E8451C);
      }
      .unified-swatches {
        display: flex;
        gap: 0.5rem;
        align-items: center;
      }
      .unified-swatch {
        width: 24px;
        height: 24px;
        border-radius: 999px;
        border: 2px solid transparent;
        cursor: pointer;
      }
      .unified-swatch.active {
        border-color: var(--ink, #16150F);
        transform: scale(1.08);
      }
      .unified-dialog-foot {
        display: flex;
        justify-content: flex-end;
        gap: 0.55rem;
        padding-top: 0.4rem;
      }
    `;
    document.head.appendChild(style);
  }

  function applySettingsToUi(settings) {
    if (!settings || typeof settings !== 'object') return;
    currentSettings = { ...currentSettings, ...settings };

    if (currentSettings.accentColor) {
      document.documentElement.style.setProperty('--accent', currentSettings.accentColor);
    }

    const brandEl = document.querySelector('.mh-brand');
    if (brandEl && currentSettings.assistantName) {
      brandEl.textContent = currentSettings.assistantName.toUpperCase();
    }

    const capBtn = document.getElementById('capBtn');
    if (capBtn && currentSettings.assistantName) {
      capBtn.textContent = 'What can ' + currentSettings.assistantName + ' do?';
    }

    const cmdInput = document.getElementById('cmd');
    if (cmdInput && currentSettings.assistantName) {
      cmdInput.placeholder = 'Ask or command ' + currentSettings.assistantName + '...';
    }

    const protoVal = document.querySelector('#protoBtn .act-val');
    if (protoVal && currentSettings.mode) {
      protoVal.textContent = currentSettings.mode === 'DeepSeek Harness' ? 'DSH Studio' : currentSettings.mode;
    }

    const modelVal = document.getElementById('dshModelVal');
    if (modelVal) {
      modelVal.textContent = shortModelLabel(currentSettings.model);
    }

    const ttsItem = document.querySelector('.ditem[data-key="tts"]');
    const ttsVal = document.getElementById('ttsVal');
    if (ttsItem) ttsItem.classList.toggle('on', Boolean(currentSettings.ttsEnabled));
    if (ttsVal) ttsVal.textContent = currentSettings.ttsEnabled ? 'On' : 'Off';

    const morningItem = document.querySelector('.ditem[data-key="morning"]');
    if (morningItem) {
      morningItem.classList.toggle('on', Boolean(currentSettings.morningBriefEnabled));
      const dval = morningItem.querySelector('.dval');
      if (dval) dval.textContent = currentSettings.morningBriefEnabled ? 'On' : 'Off';
    }

    const remoteItem = document.querySelector('.ditem[data-key="remote"]');
    if (remoteItem) {
      remoteItem.classList.toggle('on', Boolean(currentSettings.remoteEnabled));
    }

    const wakeItem = document.querySelector('.ditem[data-key="wake"]');
    if (wakeItem) {
      const dval = wakeItem.querySelector('.dval');
      if (dval) dval.textContent = currentSettings.wakeEnabled ? 'Active' : 'Off';
    }
  }

  function applyMetricsToUi(metrics) {
    if (!metrics || typeof metrics !== 'object') return;
    if (typeof window.updateSystemMetrics === 'function') {
      window.updateSystemMetrics(metrics.cpu, metrics.mem, metrics.net, metrics.proc, metrics.up);
    }

    const statsRows = document.querySelectorAll('.stats-static .stat-row');
    statsRows.forEach((row) => {
      const label = row.querySelector('span');
      const val = row.querySelector('b');
      if (label && val && label.textContent && label.textContent.trim() === 'Platform' && metrics.platform) {
        val.textContent = metrics.platform;
      }
    });

    const dshStatVal = document.getElementById('dshStatVal');
    if (dshStatVal) {
      dshStatVal.textContent = metrics.dshOnline ? 'ONLINE' : 'BOOTING';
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
    return currentSettings;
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
    if (!currentSettings.ttsEnabled || !('speechSynthesis' in window) || !text) return;
    stopSpeaking();
    try {
      const clean = String(text)
        .replace(/[`*_#>-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 600);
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
      utter.onerror = function () {
        stopSpeaking();
      };
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore
    }
  }

  function closeDrawerIfOpen() {
    const drawer = document.getElementById('drawer');
    const drawerClose = document.getElementById('drawerClose');
    if (drawer && drawer.classList.contains('on') && drawerClose) {
      drawerClose.click();
    }
  }

  function openDeepSeekStudio() {
    closeDrawerIfOpen();
    if (!dshModalEl) {
      dshModalEl = document.createElement('div');
      dshModalEl.className = 'unified-modal-backdrop';
      dshModalEl.id = 'dshStudioModal';
      dshModalEl.innerHTML = `
        <div class="unified-dsh-shell" role="dialog" aria-label="DeepSeek Harness Studio">
          <div class="unified-dsh-bar">
            <div class="unified-dsh-title">
              <span>DeepSeek Harness Studio</span>
              <small>Live Cordis Runtime · /dsh/</small>
            </div>
            <div class="unified-dsh-actions">
              <button class="unified-btn" id="dshReloadBtn" type="button">Reload</button>
              <button class="unified-btn primary" id="dshCloseBtn" type="button">Return to Trisha</button>
            </div>
          </div>
          <iframe class="unified-dsh-frame" id="dshStudioFrame" title="DeepSeek Harness Studio"></iframe>
        </div>
      `;
      document.body.appendChild(dshModalEl);

      dshModalEl.addEventListener('click', function (e) {
        if (e.target === dshModalEl) closeDeepSeekStudio();
      });
      dshModalEl.querySelector('#dshCloseBtn').addEventListener('click', closeDeepSeekStudio);
      dshModalEl.querySelector('#dshReloadBtn').addEventListener('click', function () {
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
    logSys('Opened DeepSeek Harness Studio workbench.', 'Harness');
  }

  function closeDeepSeekStudio() {
    if (dshModalEl) dshModalEl.classList.remove('open');
  }

  function openCustomiseModal() {
    closeDrawerIfOpen();
    if (!customiseModalEl) {
      customiseModalEl = document.createElement('div');
      customiseModalEl.className = 'unified-modal-backdrop';
      customiseModalEl.id = 'trishaCustomiseModal';
      document.body.appendChild(customiseModalEl);
      customiseModalEl.addEventListener('click', function (e) {
        if (e.target === customiseModalEl) customiseModalEl.classList.remove('open');
      });
    }

    let selectedAccent = currentSettings.accentColor || '#E8451C';
    const modelOptions = MODELS.map(
      (m) =>
        '<option value="' +
        m.id +
        '"' +
        (m.id === currentSettings.model ? ' selected' : '') +
        '>' +
        m.label +
        '</option>',
    ).join('');

    const swatches = ACCENT_PRESETS.map(
      (s) =>
        '<button type="button" class="unified-swatch' +
        (s.hex.toLowerCase() === selectedAccent.toLowerCase() ? ' active' : '') +
        '" data-hex="' +
        s.hex +
        '" title="' +
        s.name +
        '" style="background:' +
        s.hex +
        '"></button>',
    ).join('');

    customiseModalEl.innerHTML = `
      <div class="unified-dialog" role="dialog" aria-label="Customise Assistant">
        <div class="unified-dsh-bar">
          <div class="unified-dsh-title">
            <span>Customise Assistant</span>
            <small>Trisha × DeepSeek Harness</small>
          </div>
          <button class="unified-btn" id="custCloseBtn" type="button">Close</button>
        </div>
        <form class="unified-dialog-body" id="custForm">
          <div class="unified-field">
            <label for="custAssistantName">Assistant Name</label>
            <input id="custAssistantName" type="text" maxlength="32" value="${escapeAttr(currentSettings.assistantName)}">
          </div>
          <div class="unified-field">
            <label for="custUserName">Your Name</label>
            <input id="custUserName" type="text" maxlength="40" value="${escapeAttr(currentSettings.userName)}">
          </div>
          <div class="unified-field">
            <label for="custModel">Active Gemini Model</label>
            <select id="custModel">${modelOptions}</select>
          </div>
          <div class="unified-field">
            <label>Accent Palette</label>
            <div class="unified-swatches">${swatches}</div>
          </div>
          <div class="unified-dialog-foot">
            <button type="button" class="unified-btn" id="custCancelBtn">Cancel</button>
            <button type="submit" class="unified-btn primary">Save Changes</button>
          </div>
        </form>
      </div>
    `;

    customiseModalEl.querySelector('#custCloseBtn').addEventListener('click', function () {
      customiseModalEl.classList.remove('open');
    });
    customiseModalEl.querySelector('#custCancelBtn').addEventListener('click', function () {
      customiseModalEl.classList.remove('open');
    });
    customiseModalEl.querySelectorAll('.unified-swatch').forEach(function (btn) {
      btn.addEventListener('click', function () {
        selectedAccent = btn.getAttribute('data-hex') || '#E8451C';
        customiseModalEl.querySelectorAll('.unified-swatch').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    customiseModalEl.querySelector('#custForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const assistantName = customiseModalEl.querySelector('#custAssistantName').value.trim();
      const userName = customiseModalEl.querySelector('#custUserName').value.trim();
      const model = customiseModalEl.querySelector('#custModel').value;
      await saveSettings({
        assistantName: assistantName || 'Trisha',
        userName: userName || 'User',
        accentColor: selectedAccent,
        model,
      });
      customiseModalEl.classList.remove('open');
      logSys('Assistant preferences saved (' + model + ').', 'Settings');
    });

    customiseModalEl.classList.add('open');
  }

  function escapeAttr(val) {
    return String(val || '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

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
        if (!sseConnected) {
          logSys(data.error || 'Command failed.', 'Error');
        }
        return;
      }
      if (!sseConnected && data.reply) {
        logAi(data.reply);
      }
      if (data.reply && currentSettings.ttsEnabled) {
        speakText(data.reply);
      }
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
    if (typeof window.setMutedState === 'function') {
      window.setMutedState(true);
    }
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
      logSys('Browser speech recognition is unavailable here — type directly in Message below.', 'Voice');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      rec.onstart = function () {
        micListening = true;
        if (typeof window.setAppState === 'function') window.setAppState('LISTENING');
      };

      rec.onresult = function (event) {
        const transcript =
          event.results && event.results[0] && event.results[0][0] ? event.results[0][0].transcript.trim() : '';
        if (transcript) {
          if (typeof window.addJournalEntry === 'function') {
            window.addJournalEntry('you', transcript);
          }
          void runTextCommand(transcript);
        }
      };

      rec.onerror = function (event) {
        if (event.error !== 'no-speech' && event.error !== 'aborted') {
          logSys('Voice input error: ' + event.error, 'Voice');
        }
        stopVoiceRecognition();
      };

      rec.onend = function () {
        micListening = false;
        recognition = null;
        if (typeof window.setMutedState === 'function') window.setMutedState(true);
      };

      recognition = rec;
      rec.start();
    } catch (err) {
      logSys('Could not start voice capture: ' + (err && err.message ? err.message : String(err)), 'Voice');
      stopVoiceRecognition();
    }
  }

  async function uploadBrowserFiles(fileList) {
    if (!fileList || !fileList.length) return;
    const files = Array.from(fileList);

    for (const file of files) {
      if (file.size > 9 * 1024 * 1024) {
        logSys('Skipped ' + file.name + ' (exceeds 9 MB upload limit).', 'Upload');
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
        if (res.ok) {
          const rec = await res.json();
          logSys('Attached ' + rec.name + ' (' + formatBytes(rec.size) + ') for multimodal analysis.', 'Upload');
        } else {
          const errData = await res.json().catch(() => ({}));
          logSys('Failed to upload ' + file.name + ': ' + (errData.error || res.statusText), 'Upload');
        }
      } catch (err) {
        logSys('Upload error for ' + file.name + ': ' + (err && err.message ? err.message : String(err)), 'Upload');
      }
    }
  }

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = function () {
        const result = String(reader.result || '');
        const comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  async function showCapabilitiesReport() {
    try {
      const res = await fetch('/trisha/api/capabilities');
      const data = await res.json();
      showReport(data.title || 'Unified Agent Capabilities', data.body || '');
    } catch {
      logSys('Could not load capabilities index.', 'Core');
    }
  }

  async function showMemoryReport() {
    try {
      const res = await fetch('/trisha/api/memory');
      const mem = await res.json();
      const categories = Object.keys(mem || {});
      if (categories.length === 0) {
        showReport('Persistent Memory', 'Memory store is currently empty.\nAsk Trisha to remember facts, preferences, or project notes.');
        return;
      }
      const lines = [];
      for (const cat of categories) {
        lines.push('[' + cat.toUpperCase() + ']');
        for (const [key, item] of Object.entries(mem[cat] || {})) {
          lines.push('  • ' + key + ': ' + (item && item.value ? item.value : String(item)));
        }
      }
      showReport('Persistent Memory', lines.join('\n'));
    } catch {
      logSys('Failed to load memory store.', 'Memory');
    }
  }

  async function showPluginsReport() {
    try {
      const res = await fetch('/trisha/api/plugins');
      const data = await res.json();
      const trishaList = (data.trishaActions || []).map((a) => '  • ' + a.name + ' (' + a.file + ')');
      const dshList = (data.deepseekPackages || []).slice(0, 32).map((p) => '  • ' + p.name + ' @ ' + p.version);
      const moreDsh =
        (data.deepseekPackages || []).length > 32
          ? '\n  … and ' + ((data.deepseekPackages || []).length - 32) + ' more @deepseek-ai Cordis packages'
          : '';
      const body =
        'DEEPSEEK HARNESS RUNTIME (' +
        (data.dshOnline ? 'ONLINE at /dsh/' : 'STARTING') +
        ' · ' +
        (data.deepseekPackages || []).length +
        ' packages)\n' +
        dshList.join('\n') +
        moreDsh +
        '\n\nTRISHA AUTONOMOUS MODULES (' +
        trishaList.length +
        ' preserved modules)\n' +
        trishaList.join('\n');
      showReport('Unified Plugins · Trisha × DeepSeek Harness', body);
    } catch {
      logSys('Failed to inspect plugin registry.', 'Plugins');
    }
  }

  async function showAudioDevicesReport() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      logSys('Browser does not expose audio device enumeration.', 'Audio');
      return;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const audio = devices.filter((d) => d.kind === 'audioinput' || d.kind === 'audiooutput');
      if (audio.length === 0) {
        showReport('Audio Devices', 'No audio devices reported by browser.');
        return;
      }
      const lines = audio.map(
        (d, idx) =>
          (idx + 1) +
          '. [' +
          (d.kind === 'audioinput' ? 'MIC' : 'OUT') +
          '] ' +
          (d.label || 'Default ' + (d.kind === 'audioinput' ? 'Microphone' : 'Speaker')),
      );
      showReport('Audio Devices', lines.join('\n'));
    } catch {
      logSys('Grant microphone permission to inspect audio device names.', 'Audio');
    }
  }

  async function runMorningBrief() {
    closeDrawerIfOpen();
    logSys('Preparing live Morning Briefing (telemetry + search)...', 'Morning Brief');
    try {
      const res = await fetch('/trisha/api/morning-brief', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        if (!sseConnected) logSys(data.error || 'Morning briefing failed.', 'Error');
        return;
      }
      if (!sseConnected && data.reply) logAi(data.reply);
      if (data.reply && currentSettings.ttsEnabled) speakText(data.reply);
    } catch (err) {
      logSys('Morning briefing error: ' + (err && err.message ? err.message : String(err)), 'Error');
    }
  }

  async function handleDrawerAction(key) {
    switch (key) {
      case 'deepseek':
        openDeepSeekStudio();
        break;
      case 'model': {
        const idx = MODELS.findIndex((m) => m.id === currentSettings.model);
        const nextModel = MODELS[(idx + 1) % MODELS.length];
        await saveSettings({ model: nextModel.id });
        logSys('Switched active model to ' + nextModel.label + '.', 'Model');
        break;
      }
      case 'tts': {
        const next = !currentSettings.ttsEnabled;
        await saveSettings({ ttsEnabled: next });
        if (!next) stopSpeaking();
        logSys('Voice output (TTS) ' + (next ? 'enabled' : 'disabled') + '.', 'Voice');
        break;
      }
      case 'customise':
        openCustomiseModal();
        break;
      case 'morning': {
        const item = document.querySelector('.ditem[data-key="morning"]');
        const isOn = item ? item.classList.contains('on') : true;
        await saveSettings({ morningBriefEnabled: isOn });
        if (isOn) {
          void runMorningBrief();
        }
        break;
      }
      case 'remote': {
        const item = document.querySelector('.ditem[data-key="remote"]');
        const isOn = item ? item.classList.contains('on') : true;
        await saveSettings({ remoteEnabled: isOn });
        break;
      }
      case 'wake': {
        const next = !currentSettings.wakeEnabled;
        await saveSettings({ wakeEnabled: next });
        logSys('Wake trigger ' + (next ? 'active (Space / F8)' : 'paused') + '.', 'Wake');
        break;
      }
      case 'audio':
        closeDrawerIfOpen();
        void showAudioDevicesReport();
        break;
      case 'memory':
        closeDrawerIfOpen();
        void showMemoryReport();
        break;
      case 'plugins':
      case 'pluginsettings':
        closeDrawerIfOpen();
        void showPluginsReport();
        break;
      case 'shortcut':
        logSys('Web workspace is already live — bookmark this URL or install as a browser shortcut.', 'Controls');
        break;
      default:
        break;
    }
  }

  function enhanceTrishaDom() {
    injectEditorialStyles();

    // Update footer branding subtly to reflect the unified build
    const footerRight = document.querySelector('.footer > div:last-child');
    if (footerRight) {
      footerRight.innerHTML = 'TRISHA × DEEPSEEK HARNESS<span class="sep">·</span>v2.0';
    }

    // Add Harness live status row in left-column static stats
    const statsStatic = document.querySelector('.stats-static');
    if (statsStatic && !document.getElementById('dshStatVal')) {
      const row = document.createElement('div');
      row.className = 'stat-row';
      row.innerHTML = '<span>Harness</span><i class="leader"></i><b id="dshStatVal">BOOTING</b>';
      statsStatic.appendChild(row);
    }

    // Upgrade Mode button so it cycles modes cleanly & syncs to backend
    const existingProto = document.getElementById('protoBtn');
    if (existingProto) {
      const protoClone = existingProto.cloneNode(true);
      existingProto.replaceWith(protoClone);
      protoClone.addEventListener('click', async function () {
        const idx = MODES.indexOf(currentSettings.mode);
        const nextMode = MODES[(idx + 1) % MODES.length];
        await saveSettings({ mode: nextMode });
        logSys('Mode switched to ' + nextMode + '.', 'Mode');
        if (nextMode === 'DeepSeek Harness') {
          openDeepSeekStudio();
        }
      });
    }

    // Add 1-click Harness Studio button under Mode in the left column
    const actionsBox = document.querySelector('.col-l .actions');
    if (actionsBox && !document.getElementById('dshStudioBtn')) {
      const btn = document.createElement('button');
      btn.className = 'act';
      btn.id = 'dshStudioBtn';
      btn.innerHTML = '<span class="act-label">Harness</span><span class="act-val">Studio</span>';
      btn.addEventListener('click', openDeepSeekStudio);
      actionsBox.appendChild(btn);
    }

    // Inject unified DeepSeek Harness Studio, Model selector, and TTS toggle into Controls drawer
    const drawerList = document.querySelector('.drawer-list');
    if (drawerList && !drawerList.querySelector('[data-key="deepseek"]')) {
      const studioItem = document.createElement('button');
      studioItem.className = 'ditem on ok';
      studioItem.dataset.key = 'deepseek';
      studioItem.innerHTML =
        '<span class="dicon"><svg viewBox="0 0 16 16"><rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M5 6.5l2 1.8-2 1.8M8.5 10.1H11"/></svg></span>' +
        '<span class="dlabel">DeepSeek Harness Studio</span>' +
        '<span class="dval">Open</span>';
      studioItem.addEventListener('click', () => void handleDrawerAction('deepseek'));

      const modelItem = document.createElement('button');
      modelItem.className = 'ditem';
      modelItem.dataset.key = 'model';
      modelItem.innerHTML =
        '<span class="dicon"><svg viewBox="0 0 16 16"><path d="M8 2l5 3v6l-5 3-5-3V5l5-3z"/><path d="M8 8l5-3M8 8v6M8 8L3 5"/></svg></span>' +
        '<span class="dlabel">Active Model</span>' +
        '<span class="dval" id="dshModelVal">' +
        shortModelLabel(currentSettings.model) +
        '</span>';
      modelItem.addEventListener('click', () => void handleDrawerAction('model'));

      const ttsItem = document.createElement('button');
      ttsItem.className = 'ditem';
      ttsItem.dataset.key = 'tts';
      ttsItem.innerHTML =
        '<span class="dicon"><svg viewBox="0 0 16 16"><path d="M3 6.5h2.5L9 3.5v9L5.5 9.5H3z"/><path d="M11.3 5.5a3.5 3.5 0 0 1 0 5"/></svg></span>' +
        '<span class="dlabel">Voice output (TTS)</span>' +
        '<span class="dval" id="ttsVal">Off</span>';
      ttsItem.addEventListener('click', () => void handleDrawerAction('tts'));

      drawerList.prepend(ttsItem);
      drawerList.prepend(modelItem);
      drawerList.prepend(studioItem);
    }

    // Hook real file uploads on #fileInput and #drop
    const fileInput = document.getElementById('fileInput');
    if (fileInput) {
      fileInput.addEventListener('change', function () {
        if (fileInput.files && fileInput.files.length) {
          void uploadBrowserFiles(fileInput.files);
        }
      });
    }

    const drop = document.getElementById('drop');
    if (drop) {
      drop.addEventListener('drop', function (e) {
        const files = e.dataTransfer && e.dataTransfer.files;
        if (files && files.length) {
          void uploadBrowserFiles(files);
        }
      });
    }

    // Close modals on Escape
    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (dshModalEl && dshModalEl.classList.contains('open')) {
          e.preventDefault();
          e.stopPropagation();
          closeDeepSeekStudio();
        } else if (customiseModalEl && customiseModalEl.classList.contains('open')) {
          e.preventDefault();
          e.stopPropagation();
          customiseModalEl.classList.remove('open');
        }
      }
    });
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

    eventSource.onopen = function () {
      sseConnected = true;
    };

    eventSource.onerror = function () {
      sseConnected = false;
    };

    eventSource.onmessage = function (ev) {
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
            window.setAppState(p.state);
          }
          break;
        case 'audio':
          if (typeof window.setAudioLevel === 'function' && typeof p.level === 'number') {
            window.setAudioLevel(p.level);
          }
          break;
        case 'log':
          if (typeof window.addJournalEntry === 'function' && p.text) {
            window.addJournalEntry(p.kind || 'sys', p.text, p.tag);
          }
          break;
        case 'report':
          showReport(p.title || 'Report', p.body || '');
          break;
        default:
          break;
      }
    };
  }

  // Expose web implementation of Trisha's pyBridge
  window.pyBridge = {
    onTextCommand: function (v) {
      void runTextCommand(v);
    },
    onDrawerAction: function (key) {
      void handleDrawerAction(key);
    },
    onCapabilitiesClick: function () {
      void showCapabilitiesReport();
    },
    onInterrupt: function () {
      void runInterrupt();
    },
    toggleMute: function () {
      toggleVoiceRecognition();
    },
    onFilesLoaded: function () {
      // Actual binary payloads are streamed by uploadBrowserFiles()
    },
  };

  function boot() {
    enhanceTrishaDom();
    connectEventStream();

    fetch('/trisha/api/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        if (s) applySettingsToUi(s);
      })
      .catch(() => {});

    fetch('/trisha/api/metrics')
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => {
        if (m) applyMetricsToUi(m);
      })
      .catch(() => {});

    logSys('Unified Trisha × DeepSeek Harness runtime connected.', 'Unified');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
