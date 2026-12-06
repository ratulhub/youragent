import unittest
import asyncio
import tempfile
import shutil
from pathlib import Path
from core.task_graph import (
    TaskGraph, TaskNode, NodeType, NodeStatus, TaskGraphExecutor,
    create_simple_graph, create_parallel_graph
)


class DummyHandlers:
    @staticmethod
    def success_action(params: dict, context: dict) -> str:
        return f"Success: {params.get('value')}"

    @staticmethod
    def fail_action(params: dict, context: dict) -> str:
        raise ValueError(f"Failed: {params.get('value')}")

    @staticmethod
    def slow_action(params: dict, context: dict) -> str:
        import time
        time.sleep(0.5)
        return "Slow action complete"


class TestTaskGraph(unittest.TestCase):
    def setUp(self):
        self.test_dir = tempfile.mkdtemp()
        self.executor = TaskGraphExecutor(persistence_dir=Path(self.test_dir))
        self.executor.register_handler('success', DummyHandlers.success_action)
        self.executor.register_handler('fail', DummyHandlers.fail_action)
        self.executor.register_handler('slow', DummyHandlers.slow_action)

    def tearDown(self):
        shutil.rmtree(self.test_dir)

    def test_simple_sequential_graph(self):
        steps = [
            {'action': 'success', 'parameters': {'value': '1'}},
            {'action': 'success', 'parameters': {'value': '2'}}
        ]
        graph = create_simple_graph("Test Sequential", steps)

        # Check edges
        self.assertEqual(len(graph.nodes), 2)
        self.assertEqual(graph.nodes['step_1'].dependencies, ['step_0'])

        # Execute
        asyncio.run(self.executor.execute_graph(graph))

        self.assertTrue(graph.is_complete())
        self.assertEqual(graph.nodes['step_0'].status, NodeStatus.COMPLETED)
        self.assertEqual(graph.nodes['step_1'].status, NodeStatus.COMPLETED)

        # Verify persistence
        saved_graphs = self.executor.list_saved_graphs()
        self.assertTrue(len(saved_graphs) == 1)

        loaded = self.executor.load_graph(saved_graphs[0])
        self.assertTrue(loaded.is_complete())

    def test_parallel_graph_execution(self):
        # Group 0: Two steps run in parallel
        # Group 1: One step runs after group 0 finishes
        steps = [
            [
                {'action': 'slow', 'parameters': {}},
                {'action': 'slow', 'parameters': {}}
            ],
            [
                {'action': 'success', 'parameters': {'value': 'final'}}
            ]
        ]
        graph = create_parallel_graph("Test Parallel", steps)

        self.assertEqual(len(graph.nodes), 3)
        # Check dependencies for group 1 step
        self.assertIn('group_0_step_0', graph.nodes['group_1_step_0'].dependencies)
        self.assertIn('group_0_step_1', graph.nodes['group_1_step_0'].dependencies)

        # Execute (should take ~0.5 seconds because first group runs parallel)
        import time
        start_time = time.time()
        asyncio.run(self.executor.execute_graph(graph))
        duration = time.time() - start_time

        self.assertTrue(graph.is_complete())
        self.assertLess(duration, 0.9)  # Proves parallel execution (2 * 0.5 would be > 1.0)

    def test_retry_on_failure(self):
        graph = TaskGraph(graph_id="retry_test", goal="Test Retry")
        node = TaskNode(
            id="fail_step",
            type=NodeType.ACTION,
            action="fail",
            parameters={"value": "test"},
            max_retries=2
        )
        graph.add_node(node)

        asyncio.run(self.executor.execute_graph(graph))

        self.assertTrue(graph.is_complete())
        self.assertEqual(graph.nodes['fail_step'].status, NodeStatus.FAILED)
        self.assertEqual(graph.nodes['fail_step'].retry_count, 2)

    def test_resume_failed_or_interrupted_graph(self):
        graph = TaskGraph(graph_id="resume_test", goal="Test Resume")
        # Step 1 succeeds
        node1 = TaskNode(id="n1", type=NodeType.ACTION, action="success")
        # Step 2 was "running" when system crashed
        node2 = TaskNode(id="n2", type=NodeType.ACTION, action="success", dependencies=["n1"])

        graph.add_node(node1)
        graph.add_node(node2)

        # Simulate partial execution and crash
        node1.status = NodeStatus.COMPLETED
        node2.status = NodeStatus.RUNNING
        self.executor.save_graph(graph)

        # Resume
        resumed_graph = self.executor.resume_graph("resume_test")
        self.assertIsNotNone(resumed_graph)
        self.assertEqual(resumed_graph.nodes['n2'].status, NodeStatus.PENDING)  # Reset to pending

        # Finish execution
        asyncio.run(self.executor.execute_graph(resumed_graph))

        self.assertTrue(resumed_graph.is_complete())
        self.assertEqual(resumed_graph.nodes['n1'].status, NodeStatus.COMPLETED)
        self.assertEqual(resumed_graph.nodes['n2'].status, NodeStatus.COMPLETED)

if __name__ == '__main__':
    unittest.main()
