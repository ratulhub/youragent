# tests/test_evidence.py
import unittest
from actions.agent_task import EvidenceItem, TaskStep, AgentTaskController


class TestEvidence(unittest.TestCase):
    def test_evidence_item_creation(self):
        item = EvidenceItem(
            fact="Tuition fee is 8,50,000 BDT for 148 credits",
            source="https://daffodilvarsity.edu.bd/tuition",
            confidence=0.98,
        )
        self.assertEqual(item.confidence, 0.98)
        self.assertIn("daffodilvarsity.edu.bd", item.source)
        d = item.to_dict()
        self.assertEqual(d["fact"], item.fact)

    def test_evidence_extraction_from_observation(self):
        controller = AgentTaskController(goal="Test extraction")
        step = TaskStep(
            index=0,
            action="web_search",
            arguments={"url": "https://example.com/admission"},
        )
        obs = (
            "Official Admission Notice:\n"
            "• Minimum GPA 2.50 in SSC and HSC\n"
            "• Total Credits required: 148\n"
            "Source: https://example.com/admission"
        )
        controller._extract_evidence(step, obs)
        self.assertGreaterEqual(len(controller.ctx.evidence), 2)
        self.assertTrue(any("GPA 2.50" in e.fact for e in controller.ctx.evidence))
        self.assertTrue(any("148" in e.fact for e in controller.ctx.evidence))

    def test_evidence_synthesis_ordering_and_sources(self):
        controller = AgentTaskController(goal="Admission summary")
        controller.ctx.evidence.append(EvidenceItem(
            fact="• Requirement: GPA 2.50 in SSC & HSC",
            source="https://example.com/page1",
        ))
        controller.ctx.evidence.append(EvidenceItem(
            fact="• Cost: 8,50,000 BDT",
            source="https://example.com/page2",
        ))
        controller.ctx.observations = [
            "Requirement: GPA 2.50 https://example.com/page1",
            "Cost: 8,50,000 BDT https://example.com/page2",
        ]

        synthesized = controller._synthesize_result()
        self.assertIn("GPA 2.50", synthesized)
        self.assertIn("8,50,000 BDT", synthesized)
        self.assertIn("https://example.com/page1", synthesized)
        self.assertIn("https://example.com/page2", synthesized)


if __name__ == "__main__":
    unittest.main()
