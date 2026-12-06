"""
core/task_graph.py
Dynamic Task Graph Engine with Parallel Execution, Dependencies, and Persistence.
Implements Sections 6, 36, 37, 39, 48 of the TRISHA specification.
"""
from __future__ import annotations
import asyncio
import json
import time
import hashlib
from dataclasses import dataclass, field, asdict
from enum import Enum, auto
from pathlib import Path
from typing import Optional, List, Dict, Set, Any, Callable
import threading


class NodeStatus(str, Enum):
    PENDING = "pending"
    READY = "ready"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    SKIPPED = "skipped"


class NodeType(str, Enum):
    ACTION = "action"
    CONDITION = "condition"
    PARALLEL = "parallel"
    SEQUENCE = "sequence"


@dataclass
class TaskNode:
    """Represents a node in the task execution graph."""
    id: str
    type: NodeType
    action: Optional[str] = None
    parameters: Dict[str, Any] = field(default_factory=dict)
    dependencies: List[str] = field(default_factory=list)
    status: NodeStatus = NodeStatus.PENDING
    result: Optional[Any] = None
    error: Optional[str] = None
    started_at: Optional[float] = None
    completed_at: Optional[float] = None
    retry_count: int = 0
    max_retries: int = 3

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> TaskNode:
        data['type'] = NodeType(data['type'])
        data['status'] = NodeStatus(data['status'])
        return cls(**data)


@dataclass
class TaskGraph:
    """Dynamic execution graph with parallel execution and persistence."""
    graph_id: str
    goal: str
    nodes: Dict[str, TaskNode] = field(default_factory=dict)
    edges: Dict[str, List[str]] = field(default_factory=dict)  # node_id -> [dependent_node_ids]
    global_context: Dict[str, Any] = field(default_factory=dict)
    created_at: float = field(default_factory=time.time)
    completed_at: Optional[float] = None

    def add_node(self, node: TaskNode):
        """Add a node to the graph."""
        self.nodes[node.id] = node
        for dep_id in node.dependencies:
            if dep_id not in self.edges:
                self.edges[dep_id] = []
            self.edges[dep_id].append(node.id)

    def get_ready_nodes(self) -> List[TaskNode]:
        """Get all nodes whose dependencies are satisfied and are ready to execute."""
        ready = []
        for node in self.nodes.values():
            if node.status != NodeStatus.PENDING:
                continue
            # Check if all dependencies are completed
            deps_satisfied = all(
                self.nodes[dep_id].status == NodeStatus.COMPLETED
                for dep_id in node.dependencies
                if dep_id in self.nodes
            )
            if deps_satisfied:
                ready.append(node)
        return ready

    def is_complete(self) -> bool:
        """Check if all nodes are in a terminal state."""
        return all(
            node.status in (NodeStatus.COMPLETED, NodeStatus.FAILED, NodeStatus.SKIPPED)
            for node in self.nodes.values()
        )

    def to_dict(self) -> dict:
        return {
            'graph_id': self.graph_id,
            'goal': self.goal,
            'nodes': {k: v.to_dict() for k, v in self.nodes.items()},
            'edges': self.edges,
            'global_context': self.global_context,
            'created_at': self.created_at,
            'completed_at': self.completed_at
        }

    @classmethod
    def from_dict(cls, data: dict) -> TaskGraph:
        nodes = {k: TaskNode.from_dict(v) for k, v in data['nodes'].items()}
        graph = cls(
            graph_id=data['graph_id'],
            goal=data['goal'],
            nodes=nodes,
            edges=data['edges'],
            global_context=data['global_context'],
            created_at=data['created_at'],
            completed_at=data.get('completed_at')
        )
        return graph


class TaskGraphExecutor:
    """Executes task graphs with parallel execution, persistence, and resource awareness."""

    def __init__(self, persistence_dir: Path = None, max_parallel: int = 4):
        self.persistence_dir = persistence_dir or Path.home() / ".trisha" / "task_graphs"
        self.persistence_dir.mkdir(parents=True, exist_ok=True)
        self.max_parallel = max_parallel
        self.handlers: Dict[str, Callable] = {}
        self._running_nodes: Set[str] = set()
        self._lock = threading.Lock()

    def register_handler(self, action: str, handler: Callable):
        """Register an action handler."""
        self.handlers[action] = handler

    def save_graph(self, graph: TaskGraph):
        """Persist graph state to disk."""
        graph_file = self.persistence_dir / f"{graph.graph_id}.json"
        with open(graph_file, 'w', encoding='utf-8') as f:
            json.dump(graph.to_dict(), f, indent=2)

    def load_graph(self, graph_id: str) -> Optional[TaskGraph]:
        """Load graph state from disk."""
        graph_file = self.persistence_dir / f"{graph_id}.json"
        if not graph_file.exists():
            return None
        with open(graph_file, 'r', encoding='utf-8') as f:
            data = json.load(f)
        return TaskGraph.from_dict(data)

    def list_saved_graphs(self) -> List[str]:
        """List all saved graph IDs."""
        return [f.stem for f in self.persistence_dir.glob("*.json")]

    async def execute_node(self, node: TaskNode, graph: TaskGraph) -> Any:
        """Execute a single node."""
        with self._lock:
            if node.id in self._running_nodes:
                return None
            self._running_nodes.add(node.id)

        try:
            node.status = NodeStatus.RUNNING
            node.started_at = time.time()
            self.save_graph(graph)

            # Get handler
            handler = self.handlers.get(node.action)
            if not handler:
                raise ValueError(f"No handler registered for action: {node.action}")

            # Execute with timeout
            result = await asyncio.wait_for(
                asyncio.to_thread(handler, node.parameters, graph.global_context),
                timeout=300.0  # 5 minute default timeout
            )

            node.result = result
            node.status = NodeStatus.COMPLETED
            node.completed_at = time.time()

            # Update global context with result
            graph.global_context[f"node_{node.id}_result"] = result

            return result

        except Exception as e:
            node.error = str(e)
            node.retry_count += 1

            if node.retry_count < node.max_retries:
                node.status = NodeStatus.PENDING  # Retry
            else:
                node.status = NodeStatus.FAILED

            raise
        finally:
            with self._lock:
                self._running_nodes.discard(node.id)
            node.completed_at = time.time()
            self.save_graph(graph)

    async def execute_parallel(self, nodes: List[TaskNode], graph: TaskGraph):
        """Execute multiple nodes in parallel."""
        tasks = [self.execute_node(node, graph) for node in nodes]
        results = await asyncio.gather(*tasks, return_exceptions=True)
        return results

    async def execute_graph(self, graph: TaskGraph) -> TaskGraph:
        """Execute the entire task graph with intelligent parallelism."""
        self.save_graph(graph)

        while not graph.is_complete():
            ready_nodes = graph.get_ready_nodes()

            if not ready_nodes:
                # Check if we're stuck (no ready nodes but graph not complete)
                incomplete = [n for n in graph.nodes.values()
                            if n.status not in (NodeStatus.COMPLETED, NodeStatus.FAILED, NodeStatus.SKIPPED)]
                if incomplete:
                    # Deadlock or all failed - mark remaining as skipped
                    for node in incomplete:
                        node.status = NodeStatus.SKIPPED
                    self.save_graph(graph)
                break

            # Execute ready nodes in parallel (up to max_parallel)
            batch = ready_nodes[:self.max_parallel]
            await self.execute_parallel(batch, graph)

            # Small delay to prevent tight loop
            await asyncio.sleep(0.1)

        graph.completed_at = time.time()
        self.save_graph(graph)
        return graph

    def resume_graph(self, graph_id: str) -> Optional[TaskGraph]:
        """Resume execution of a persisted graph."""
        graph = self.load_graph(graph_id)
        if not graph:
            return None

        # Reset running nodes to pending (in case of crash during execution)
        for node in graph.nodes.values():
            if node.status == NodeStatus.RUNNING:
                node.status = NodeStatus.PENDING

        return graph


def create_simple_graph(goal: str, steps: List[Dict[str, Any]]) -> TaskGraph:
    """Helper to create a simple sequential task graph."""
    graph_id = hashlib.md5(f"{goal}{time.time()}".encode()).hexdigest()[:16]
    graph = TaskGraph(graph_id=graph_id, goal=goal)

    prev_id = None
    for i, step in enumerate(steps):
        node = TaskNode(
            id=f"step_{i}",
            type=NodeType.ACTION,
            action=step.get('action'),
            parameters=step.get('parameters', {}),
            dependencies=[prev_id] if prev_id else []
        )
        graph.add_node(node)
        prev_id = node.id

    return graph


def create_parallel_graph(goal: str, parallel_steps: List[List[Dict[str, Any]]]) -> TaskGraph:
    """Helper to create a graph with parallel execution groups."""
    graph_id = hashlib.md5(f"{goal}{time.time()}".encode()).hexdigest()[:16]
    graph = TaskGraph(graph_id=graph_id, goal=goal)

    prev_group_ids = []
    for group_idx, group in enumerate(parallel_steps):
        current_group_ids = []
        for step_idx, step in enumerate(group):
            node = TaskNode(
                id=f"group_{group_idx}_step_{step_idx}",
                type=NodeType.ACTION,
                action=step.get('action'),
                parameters=step.get('parameters', {}),
                dependencies=prev_group_ids.copy()
            )
            graph.add_node(node)
            current_group_ids.append(node.id)
        prev_group_ids = current_group_ids

    return graph
