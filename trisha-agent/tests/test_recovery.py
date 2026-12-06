# tests/test_recovery.py
import unittest
from unittest.mock import patch, MagicMock

from actions.agent_task import (
    AgentTaskController,
    TaskStep,
    StepStatusEnum,
    TaskStateEnum,
)


class TestRecovery(unittest.TestCase):
    @patch("actions.web_search.web_search")
    def test_browser_control_failure_recovers_via_web_search(self, mock_web_search):
        mock_web_search.return_value = (
            "Recovered Search Results:\n"
            "• Found admission requirements: GPA 2.50 in SSC and HSC\n"
            "Source: https://daffodilvarsity.edu.bd/recovered"
        )
        controller = AgentTaskController(goal="Find Daffodil CSE admission")
        step = TaskStep(
            index=0,
            action="browser_control",
            arguments={"action": "research_site", "url": "https://invalid-site-broken.edu.bd"},
            rationale="Crawl site",
        )

        # Execute recovery
        recovered = controller._recover_step(step)
        self.assertTrue(recovered)
        self.assertIn("GPA 2.50", step.observation)
        self.assertEqual(step.retries, 1)

    def test_max_retries_budget(self):
        controller = AgentTaskController(goal="Test retry limit")
        step = TaskStep(
            index=0,
            action="web_search",
            arguments={"query": "non-existent-keyword-xyz-999"},
        )
        step.retries = 2  # Already reached max_retries_per_step (default 2)

        recovered = controller._recover_step(step)
        self.assertFalse(recovered)
        self.assertGreater(step.retries, 2)


if __name__ == "__main__":
    unittest.main()
