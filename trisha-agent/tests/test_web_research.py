# tests/test_web_research.py
import unittest
from unittest.mock import patch, MagicMock

from actions.web_search import (
    _rank_and_enrich_results,
    _scrape_page_content,
    _format_ddg,
    _search,
    _research,
    web_search,
)


class TestWebResearch(unittest.TestCase):
    def test_official_domain_ranking(self):
        raw_results = [
            {"title": "Blog about CSE", "snippet": "Random blog post", "url": "https://randomblog.com/cse"},
            {"title": "Official DIU Admission", "snippet": "Admission criteria", "url": "https://daffodilvarsity.edu.bd/admission"},
            {"title": "Forum discussion", "snippet": "Student reviews", "url": "https://reddit.com/r/cse"},
        ]

        ranked = _rank_and_enrich_results(raw_results, domain="daffodilvarsity.edu.bd", enrich=False)
        # First result should be the official .edu.bd domain
        self.assertIn("daffodilvarsity.edu.bd", ranked[0]["url"])

    @patch("actions.web_search.requests.get")
    def test_scrape_page_content(self, mock_get):
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.text = """
        <html><body>
            <h1>CSE Program Fees</h1>
            <table border="1">
                <tr><th>Category</th><th>Amount</th></tr>
                <tr><td>Admission Fee</td><td>25000 BDT</td></tr>
            </table>
            <p>Full-time students are eligible for merit waivers based on SSC and HSC GPA.</p>
        </body></html>
        """
        mock_get.return_value = mock_resp

        scraped = _scrape_page_content("https://daffodilvarsity.edu.bd/fees")
        self.assertIn("[Table Data]", scraped)
        self.assertIn("Admission Fee | 25000 BDT", scraped)
        self.assertIn("merit waivers", scraped)

    def test_format_ddg_with_detailed_content(self):
        results = [{
            "title": "DIU CSE Admission",
            "snippet": "Short summary",
            "detailed_content": "Deep extracted table and requirement details",
            "url": "https://daffodilvarsity.edu.bd/admission",
        }]
        formatted = _format_ddg("query", results)
        self.assertIn("[Detailed Page Content]", formatted)
        self.assertIn("Deep extracted table", formatted)

    @patch("actions.web_search._gemini_search")
    def test_domain_query_rewriting(self, mock_gemini):
        mock_gemini.return_value = "Mocked grounded answer"
        _search("CSE requirements", domain="daffodilvarsity.edu.bd")
        # Ensure site: was prepended to the query
        mock_gemini.assert_called_with("site:daffodilvarsity.edu.bd CSE requirements")

    @patch("actions.web_search._search")
    def test_web_search_entry_point(self, mock_s):
        mock_s.return_value = "Search result string"
        res = web_search(parameters={"query": "test query", "domain": "example.edu"})
        self.assertEqual(res, "Search result string")


if __name__ == "__main__":
    unittest.main()
