import unittest
from actions.agent_task import AgentTaskController, TaskStateEnum

class TestUniversalOrchestration(unittest.TestCase):
    def test_heuristic_plan_terminal(self):
        controller = AgentTaskController(goal="run command echo 'Hello Terminal'")
        controller._generate_plan()
        self.assertGreater(len(controller.ctx.plan), 0)
        first_step = controller.ctx.plan[0]
        self.assertEqual(first_step.action, "terminal_agent")
        self.assertEqual(first_step.arguments.get("action"), "run_command")

    def test_heuristic_plan_network(self):
        controller = AgentTaskController(goal="check open listening ports on my computer")
        controller._generate_plan()
        self.assertGreater(len(controller.ctx.plan), 0)
        first_step = controller.ctx.plan[0]
        self.assertEqual(first_step.action, "terminal_agent")
        self.assertEqual(first_step.arguments.get("action"), "network_info")

    def test_heuristic_plan_windows(self):
        controller = AgentTaskController(goal="list open windows on desktop")
        controller._generate_plan()
        self.assertGreater(len(controller.ctx.plan), 0)
        first_step = controller.ctx.plan[0]
        self.assertEqual(first_step.action, "computer_control")
        self.assertEqual(first_step.arguments.get("action"), "list_windows")

    def test_heuristic_plan_filesystem(self):
        controller = AgentTaskController(goal="find file *.txt")
        controller._generate_plan()
        self.assertGreater(len(controller.ctx.plan), 0)
        first_step = controller.ctx.plan[0]
        self.assertEqual(first_step.action, "filesystem_agent")
        self.assertEqual(first_step.arguments.get("action"), "find_file")

    def test_end_to_end_terminal_task_execution(self):
        controller = AgentTaskController(goal="run command echo 'Autonomous Orchestrator Live'")
        result = controller.run()
        self.assertEqual(controller.ctx.state, TaskStateEnum.COMPLETED)
        self.assertIn("Autonomous Orchestrator Live", result)
        self.assertIn("Verified Task Report", result)


if __name__ == "__main__":
    unittest.main()
