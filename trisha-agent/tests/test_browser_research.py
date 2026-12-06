# tests/test_browser_research.py
import unittest
from unittest.mock import patch, MagicMock

from actions.browser_control import (
    _clean_html_to_sections,
    extract_info_page,
    research_site_crawl,
    browser_control,
)


SAMPLE_HTML = """
<!DOCTYPE html>
<html>
<head>
    <title>Daffodil International University - Admission & Tuition</title>
</head>
<body>
    <header><nav><a href="/home">Home</a><a href="/about">About</a></nav></header>
    <main>
        <h1>Department of Computer Science and Engineering (CSE)</h1>
        <p>Welcome to DIU CSE. Our curriculum prepares future leaders in technology and software engineering.</p>
        
        <h2>Admission Requirements</h2>
        <p>Candidates must have minimum GPA 2.50 in both SSC and HSC examinations with Physics and Mathematics.</p>
        
        <h2>Tuition Fees & Waiver</h2>
        <p>Total cost for B.Sc. in CSE (148 credits) is approximately 8,50,000 BDT. Up to 100% scholarship is offered based on SSC/HSC results.</p>
        
        <table border="1">
            <tr><th>Program</th><th>Total Credits</th><th>Total Cost</th></tr>
            <tr><td>B.Sc. in CSE (Day)</td><td>148</td><td>8,50,000 BDT</td></tr>
            <tr><td>B.Sc. in Software Engineering</td><td>145</td><td>7,90,000 BDT</td></tr>
        </table>
    </main>
    <footer><p>Copyright 2026 Daffodil International University</p></footer>
    <script>console.log("tracking script");</script>
</body>
</html>
"""


class TestBrowserResearch(unittest.TestCase):
    def test_clean_html_to_sections(self):
        cleaned = _clean_html_to_sections(SAMPLE_HTML, query="CSE admission requirements tuition")
        # Ensure title extracted
        self.assertIn("Title: Daffodil International University", cleaned)
        # Ensure script and footer stripped
        self.assertNotIn("tracking script", cleaned)
        self.assertNotIn("Copyright 2026", cleaned)
        # Ensure structured tables extracted
        self.assertIn("--- Structured Tables ---", cleaned)
        self.assertIn("B.Sc. in CSE (Day) | 148 | 8,50,000 BDT", cleaned)
        # Ensure key sections extracted
        self.assertIn("Admission Requirements", cleaned)
        self.assertIn("Tuition Fees & Waiver", cleaned)

    def test_extract_info_page_with_direct_html(self):
        info = extract_info_page(query="tuition fee", html=SAMPLE_HTML)
        self.assertIn("Structured Tables", info)
        self.assertIn("8,50,000 BDT", info)

    @patch("actions.browser_control._fetch_page_text")
    def test_research_site_crawl_bounded_depth(self, mock_fetch):
        # Homepage with links
        home_html = """
        <html><body>
            <a href="/admission">Admission & Requirements</a>
            <a href="/cse-tuition">CSE Tuition Fees</a>
            <a href="/unrelated">Unrelated Page</a>
        </body></html>
        """
        detail_html = """
        <html><body>
            <h2>Admission Details</h2>
            <p>Requirements: GPA 2.5 in SSC and HSC with Math.</p>
        </body></html>
        """
        def fake_fetch(url, timeout=10):
            if "admission" in url or "tuition" in url:
                return url, detail_html
            return url, home_html

        mock_fetch.side_effect = fake_fetch

        report = research_site_crawl(
            url="https://daffodilvarsity.edu.bd",
            topic="CSE admission requirements",
            max_depth=1,
            max_pages=3,
        )

        self.assertIn("RESEARCH REPORT", report)
        self.assertIn("Pages Explored", report)
        self.assertIn("Requirements: GPA 2.5", report)

    def test_browser_control_action_dispatch(self):
        # Test extract_info dispatch with url parameter
        with patch("actions.browser_control.extract_info_page") as mock_extract:
            mock_extract.return_value = "Extracted information"
            res = browser_control(parameters={"action": "extract_info", "url": "https://example.com", "query": "test"})
            self.assertEqual(res, "Extracted information")


if __name__ == "__main__":
    unittest.main()
