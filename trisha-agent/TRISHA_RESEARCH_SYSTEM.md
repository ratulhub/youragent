# TRISHA RESEARCH SYSTEM

## 1. Overview
The Trisha Research System provides high-throughput, targeted web intelligence across educational, institutional, commercial, and technical websites. It combines fast HTTP crawling with BeautifulSoup parsing, heuristic semantic link scoring, structured table extraction, and fallback to Playwright automation when dynamic DOM rendering is necessary.

---

## 2. Core Components

### A. Targeted Content Extraction (`extract_info`)
Located in `actions/browser_control.py`, `extract_info`:
1. **Sanitizes DOM**: Strips `<script>`, `<style>`, `<noscript>`, `<svg>`, `<header>`, `<footer>`, `<nav>`, `<aside>`, and `<form>` elements to eliminate navigation clutter, legal disclaimers, and ads.
2. **Isolates Structured Tables**: Identifies all `<table>` elements and converts them into markdown grid tables before stripping remaining HTML.
3. **Keyword Density Scoring**: Chunks headings (`<h1>`-`<h4>`), paragraphs (`<p>`), and lists (`<li>`). Evaluates each block against:
   - Query keywords (3 points each).
   - High-value domain keywords (1 point each: `admission`, `requirements`, `eligibility`, `tuition`, `fee`, `waiver`, `credit`, `semester`, `cse`, `syllabus`, `undergraduate`).
4. **Ranked Output**: Sorts blocks by score and compiles high-density sections up to the character ceiling (default: 4,000 characters).

### B. Multi-Stage Bounded Crawler (`research_site`)
Located in `actions/browser_control.py`, `research_site` conducts bounded exploratory crawls:
- **Depth 0**: Fetches the root URL (e.g. `https://daffodilvarsity.edu.bd`).
- **Depth 1 Link Discovery**: Parses all `<a>` tags and computes link relevance:
  - Anchor text matches query keywords (+15 points).
  - URL path / slug matches query keywords (+10 points).
  - Priority educational terms in anchor (+6 points).
  - Priority educational terms in href (+4 points).
- **Domain Restriction**: Enforces strict boundary to ensure the crawler stays on the primary domain and authorized subdomains (e.g. `admission.daffodilvarsity.edu.bd`).
- **Depth 2 Detail Extraction**: Fetches the top candidate subpages (capped by `max_pages = 5`), applies `extract_info` to each, and bundles findings into a structured research dossier.

### C. Domain-Targeted Web Search & Enrichment
Located in `actions/web_search.py`:
1. **Query Rewriting**: Accepts an optional `domain` parameter. If targeting an institution (e.g., `daffodilvarsity.edu.bd`), automatically injects `site:<domain>` constraints.
2. **Official Source Prioritization**: Sorts search results giving priority to `.edu`, `.edu.bd`, `.ac.bd`, `.gov`, and exact domain matches.
3. **Deep Detail Page Scraping (`_scrape_page_content`)**: When an official result is detected, performs a direct HTTP GET request to pull the full HTML, extract tables and paragraphs, and pass enriched context directly into the search result.

---

## 3. Performance & Resilience
- **Dual Engine Execution**: Standard HTTP scraping (`requests`/`BeautifulSoup`) executes within 200–500ms per page, avoiding the overhead of heavy browser processes. If JavaScript rendering is required, the controller seamlessly falls back to Playwright.
- **Graceful Degradation**: If Google Search Grounding reaches quota limits (HTTP 429), `web_search.py` instantly shifts to DuckDuckGo search and news without raising exceptions.
