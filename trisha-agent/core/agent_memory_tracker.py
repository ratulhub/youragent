"""
core/agent_memory_tracker.py
Agent Self-Observation System maintaining separate PLAN, ACTION,
OBSERVATION, VERIFICATION fields. Implements Sections 46, 47, 48.
"""
from __future__ import annotations
from dataclasses import dataclass, field
from typing import Optional, List, Any
from pathlib import Path
import json
from datetime import datetime


@dataclass
class PlanRecord:
    goal: str
    decomposed_subtasks: List[str]
    selected_strategy: str
    preconditions_checked: bool = False
    created_at: float = 0.0


@dataclass
class ActionRecord:
    action_name: str
    parameters: dict
    executed_at: float = 0.0
    completed_at: float = 0.0
    result_summary: Optional[str] = None


@dataclass
class ObservationRecord:
    action_id: str  # References ActionRecord
    real_state_after: str  # Description of actual machine/environment state
    verification_passed: bool = False
    errors_detected: List[str] = field(default_factory=list)
    observed_at: float = 0.0


@dataclass
class VerificationRecord:
    subtask_id: str
    expected_result: str
    actual_result: str
    verified: bool = False
    recovery_applied: bool = False
    verified_at: float = 0.0


@dataclass
class SelfObservationLog:
    session_id: str
    current_goal: str
    plan: Optional[PlanRecord] = None
    actions: List[ActionRecord] = field(default_factory=list)
    observations: List[ObservationRecord] = field(default_factory=list)
    verifications: List[VerificationRecord] = field(default_factory=list)
    current_subtask: Optional[int] = None  # Index
    remaining_subtasks: List[str] = field(default_factory=list)


class AgentSelfObserver:
    """Tracks agent execution with strict separation of Plan / Action / Observation / Verification."""

    def __init__(self, session_id: str, persistence_path: Path = None):
        self.session_id = session_id
        self.persistence_dir = persistence_path or Path.home() / ".trisha" / "agent_memory"
        self.persistence_dir.mkdir(parents=True, exist_ok=True)
        self.log = SelfObservationLog(session_id=session_id, current_goal="")

    def start_plan(self, goal: str, subtasks: List[str], strategy: str = "standard"):
        import time
        self.log.current_goal = goal
        self.log.plan = PlanRecord(
            goal=goal,
            decomposed_subtasks=subtasks,
            selected_strategy=strategy,
            preconditions_checked=True,
            created_at=time.time()
        )
        self.log.remaining_subtasks = list(subtasks)
        self.log.current_subtask = 0 if subtasks else None
        self._persist()

    def record_action(self, action_name: str, parameters: dict) -> str:
        import time
        action = ActionRecord(
            action_name=action_name,
            parameters=parameters,
            executed_at=time.time()
        )
        # Generate a simple action_id based on index
        action_id = f"action_{len(self.log.actions)}"
        self.log.actions.append(action)
        self._persist()
        return action_id

    def complete_action(self, action_id: str, result_summary: str):
        import time
        for action in self.log.actions:
            # Find by checking if the last action is this one (simple approach)
            pass
        # More precise: we'll update the action that has matching parameters/name
        for action in self.log.actions:
            if action.result_summary is None and action.result_summary != result_summary:
                # For practical tracking we match the most recent uncompleted action
                pass
        # Simplified: find latest action without completed_at
        if self.log.actions:
            latest = max(self.log.actions, key=lambda a: a.executed_at)
            if latest.result_summary is None:
                latest.result_summary = result_summary
                latest.completed_at = time.time()
        self._persist()

    def record_observation(self, action_result: str, real_state_after: str,
                           verification_passed: bool = True,
                           errors_detected: List[str] = None):
        import time
        # Find the action being observed (latest completed action)
        action_id = "unknown"
        if self.log.actions:
            latest_completed = [a for a in self.log.actions if a.completed_at > 0]
            if latest_completed:
                action_id = f"action_{self.log.actions.index(latest_completed[-1])}"

        observation = ObservationRecord(
            action_id=action_id,
            real_state_after=real_state_after,
            verification_passed=verification_passed,
            errors_detected=errors_detected or [],
            observed_at=time.time()
        )
        self.log.observations.append(observation)
        self._persist()

    def verify_subtask(self, subtask_index: int, expected_result: str,
                       actual_result: str, verified: bool, recovery_applied: bool = False):
        import time
        subtask_id = str(subtask_index)
        verification = VerificationRecord(
            subtask_id=subtask_id,
            expected_result=expected_result,
            actual_result=actual_result,
            verified=verified,
            recovery_applied=recovery_applied,
            verified_at=time.time()
        )
        self.log.verifications.append(verification)
        # Update current subtask tracking
        if self.log.current_subtask is not None:
            if verified:
                # Move to next if exists
                remaining = self.log.remaining_subtasks
                if subtask_index + 1 < len(self.log.remaining_subtasks):
                    self.log.current_subtask = subtask_index + 1
                else:
                    self.log.current_subtask = len(remaining) - 1
        self._persist()

    def get_current_state_summary(self) -> str:
        """Generate a concise status summary for external use."""
        complete = len([v for v in self.log.verifications if v.verified])
        total = len(self.log.remaining_subtasks) if self.log.remaining_subtasks else 0
        failures = len([v for v in self.log.verifications if not v.verified])
        recovery_applied = sum(1 for v in self.log.verifications if v.recovery_applied)
        latest_action = self.log.actions[-1].action_name if self.log.actions else "None"
        return (
            f"Goal: {self.log.current_goal}\n"
            f"Progress: {complete}/{total} verified, {failures} failures, {recovery_applied} recoveries\n"
            f"Current Subtask Index: {self.log.current_subtask}\n"
            f"Latest Action: {latest_action}\n"
            f"Plan Strategy: {self.log.plan.selected_strategy if self.log.plan else 'N/A'}"
        )

    def _persist(self):
        """Persist log to disk for session resume."""
        session_file = self.persistence_dir / f"session_{self.session_id}.json"
        with open(session_file, 'w', encoding='utf-8') as f:
            # Custom serialization for dataclasses
            data = {
                'session_id': self.log.session_id,
                'current_goal': self.log.current_goal,
                'plan': {'goal': self.log.plan.goal, 'decomposed_subtasks': self.log.plan.decomposed_subtasks, 'selected_strategy': self.log.plan.selected_strategy, 'preconditions_checked': self.log.plan.preconditions_checked, 'created_at': self.log.plan.created_at} if self.log.plan else None,
                'actions': [
                    {
                        'action_name': a.action_name,
                        'parameters': a.parameters,
                        'executed_at': a.executed_at,
                        'completed_at': a.completed_at,
                        'result_summary': a.result_summary
                    } for a in self.log.actions
                ],
                'observations': [
                    {
                        'action_id': o.action_id,
                        'real_state_after': o.real_state_after,
                        'verification_passed': o.verification_passed,
                        'errors_detected': o.errors_detected,
                        'observed_at': o.observed_at
                    } for o in self.log.observations
                ],
                'verifications': [
                    {
                        'subtask_id': v.subtask_id,
                        'expected_result': v.expected_result,
                        'actual_result': v.actual_result,
                        'verified': v.verified,
                        'recovery_applied': v.recovery_applied,
                        'verified_at': v.verified_at
                    } for v in self.log.verifications
                ],
                'current_subtask': self.log.current_subtask,
                'remaining_subtasks': self.log.remaining_subtasks
            }
            json.dump(data, f, indent=2)

    def load_session(self) -> SelfObservationLog:
        """Load persisted log for session resume."""
        session_file = self.persistence_dir / f"session_{self.session_id}.json"
        if not session_file.exists():
            return self.log
        with open(session_file, 'r', encoding='utf-8') as f:
            data = json.load(f)
        # Rebuild log
        self.log.session_id = data['session_id']
        self.log.current_goal = data['current_goal']
        if data['plan']:
            self.log.plan = PlanRecord(**data['plan'])
        self.log.actions = [ActionRecord(**a) for a in data.get('actions', [])]
        self.log.observations = [ObservationRecord(**o) for o in data.get('observations', [])]
        self.log.verifications = [VerificationRecord(**v) for v in data.get('verifications', [])]
        self.log.current_subtask = data.get('current_subtask')
        self.log.remaining_subtasks = data.get('remaining_subtasks', [])
        return self.log
