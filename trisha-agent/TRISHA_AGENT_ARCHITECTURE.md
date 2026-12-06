# TRISHA AGENT ARCHITECTURE

## 1. Overview
The **Trisha Autonomous Agent Architecture** upgrades Trisha from single-step reactive execution into an end-to-end autonomous assistant. By introducing `AgentTaskController` inside `actions/agent_task.py`, Trisha orchestrates planning, browsing, extraction, verification, dynamic recovery, and evidence synthesis within a bounded synchronous execution frame.

---

## 2. The Finite State Machine (FSM)

The controller operates under a strict finite state machine:

```
                  ┌────────────────┐
                  │    PLANNING    │
                  └───────┬────────┘
                          │ (Plan generated)
                          ▼
                  ┌────────────────┐
     ┌───────────►│    RUNNING     │
     │            └───────┬────────┘
     │                    │
     │                    ├── (Step success) ──────┐
     │                    │                        │
     │                    ▼                        ▼
┌────┴────────┐   ┌────────────────┐      ┌────────────────┐
│ RECOVERING  │◄──┤   VERIFYING    │      │   EXTRACTING   │
└─────────────┘   └───────┬────────┘      │    EVIDENCE    │
                          │ (All steps    └───────┬────────┘
                          │  completed)           │
                          ▼                       │
                  ┌────────────────┐              │
                  │   SYNTHESIS    │◄─────────────┘
                  └───────┬────────┘
                          │
                          ▼
                  ┌────────────────┐
                  │   COMPLETED    │
                  └────────────────┘
```

### State Definitions
1. **PLANNING**: Evaluates the user's objective, extracts institutional targets, queries Gemini LLM planner (with automatic fallback to deterministic semantic heuristic planning if offline or rate-limited), and creates an ordered list of `TaskStep` records.
2. **RUNNING**: Dispatches the current step to the target tool (`web_search`, `browser_control`, etc.) with prompt injection filtering on all external content.
3. **VERIFYING**: Evaluates step observations against quality standards (length, presence of errors, factual relevance).
4. **RECOVERING**: If a step returns empty or errors out, triggers fallback strategies (e.g. falling back from `browser_control` to `web_search`, or query broadening). Bounded by `max_retries_per_step = 2`.
5. **COMPLETED**: Synthesizes all gathered evidence and observation blocks into a structured response, including verified sources.
6. **FAILED**: Terminal error state if the objective cannot be planned or critical limits are exceeded.
7. **WAITING_USER**: Interaction hold state when explicit user confirmation or input is requested.

---

## 3. Data Structures

### `TaskStep`
- `index`: Sequential step number (0-indexed).
- `action`: Name of the tool to execute (`web_search`, `browser_control`, etc.).
- `arguments`: Dictionary of parameters passed to the tool handler.
- `rationale`: Human-readable explanation of why this step is necessary.
- `status`: `PENDING`, `RUNNING`, `DONE`, `FAILED`, `SKIPPED`.
- `observation`: Sanitized output produced by the action execution.
- `retries`: Counter for recovery attempts.

### `EvidenceItem`
- `fact`: Individual extracted sentence, bullet point, or table row.
- `source`: URL or file path where the fact was discovered.
- `confidence`: Confidence score (0.0 to 1.0).
- `timestamp`: Monotonic timestamp when recorded.

### `TaskContext`
- Tracks the active state machine status, step budget (`max_steps = 6`), execution history, and final synthesis.

---

## 4. Solving the Gemini Live Turn-Completion Trap

In Gemini Live (`models/gemini-3.1-flash-live-preview`), receiving a partial tool response often prompts the server to speak aloud and mark `turn_complete=True`, abruptly stopping execution before secondary steps can occur.

`AgentTaskController` resolves this completely:
1. When Gemini Live calls `agent_task(goal=...)`, `main.py` dispatches execution to an executor thread.
2. The controller executes all 2 to 4 planned sub-actions synchronously within that thread.
3. Intermediate status is logged to the HUD in real-time (`player.write_log(...)`), keeping the user informed while preventing turn closure.
4. When `agent_task` completes, it returns the **full, verified, synthesized report**.
5. Gemini Live receives the complete report and delivers the final answer to the user in a single, authoritative turn.

---

## 5. Security & Prompt Injection Defense

All content fetched from external websites or documents is treated as untrusted data. `actions/agent_task.py` passes all tool observations through `_sanitize_untrusted_content()` before storing or feeding text into LLM prompts:
- Strips instruction overrides ("ignore previous instructions", "system prompt override").
- Blocks role change attempts ("you are now a different assistant").
- Neutralizes script and tag injections.
