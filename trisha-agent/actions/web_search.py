#web_search.py
import json
import re
import sys
import urllib.parse
from pathlib import Path

import requests
from bs4 import BeautifulSoup

def _get_base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent
    return Path(__file__).resolve().parent.parent


BASE_DIR        = _get_base_dir()
API_CONFIG_PATH = BASE_DIR / "config" / "api_keys.json"


def _get_api_key() -> str:
    with open(API_CONFIG_PATH, "r", encoding="utf-8") as f:
        return json.load(f)["gemini_api_key"]


import time

_gemini_quota_exhausted_until = 0.0

def _is_gemini_quota_exhausted() -> bool:
    global _gemini_quota_exhausted_until
    return time.time() < _gemini_quota_exhausted_until

def _mark_gemini_quota_exhausted():
    global _gemini_quota_exhausted_until
    _gemini_quota_exhausted_until = time.time() + 900.0  # 15 minutes cooldown


def _gemini_search(query: str) -> str:
    if _is_gemini_quota_exhausted():
        results = _ddg_search(query)
        return _format_ddg(query, results)

    # Silence AFC warning from google-genai
    try:
        from google.genai.models import Models
        Models._logged_afc_warning = True
    except Exception:
        pass

    from google import genai

    try:
        client   = genai.Client(api_key=_get_api_key(), http_options={"timeout": 12000})
        response = client.models.generate_content(
            model="models/gemini-3.5-flash-lite",
            contents=query,
            config={"tools": [{"google_search": {}}]},
        )

        text = ""
        for part in response.candidates[0].content.parts:
            if hasattr(part, "text") and part.text:
                text += part.text

        text = text.strip()
        if not text:
            raise ValueError("Gemini returned an empty response.")
        return text
    except Exception as e:
        err_str = str(e)
        if "429" in err_str or "RESOURCE_EXHAUSTED" in err_str:
            _mark_gemini_quota_exhausted()
            print("[WebSearch] 🌐 Google Search Grounding quota reached (429) — smoothly using DuckDuckGo search.")
        else:
            print(f"[WebSearch] ⚠️ Gemini search note: {e}")
        results = _ddg_search(query)
        return _format_ddg(query, results)


def _ddg_search(query: str, max_results: int = 6) -> list[dict]:
    try:
        from ddgs import DDGS
    except ImportError:
        from duckduckgo_search import DDGS

    results = []
    with DDGS() as ddgs:
        for r in ddgs.text(query, max_results=max_results):
            results.append({
                "title":   r.get("title",  ""),
                "snippet": r.get("body",   ""),
                "url":     r.get("href",   ""),
            })
    return results


def _ddg_news(query: str, max_results: int = 8) -> list[dict]:
    """DDG news search — returns actual articles, not website homepages."""
    try:
        from ddgs import DDGS
    except ImportError:
        from duckduckgo_search import DDGS

    results = []
    try:
        with DDGS() as ddgs:
            for r in ddgs.news(query, max_results=max_results):
                results.append({
                    "title":   r.get("title",  ""),
                    "snippet": r.get("body",   ""),
                    "url":     r.get("url",    ""),
                    "source":  r.get("source", ""),
                })
    except Exception as e:
        print(f"[WebSearch] ⚠️ DDG news() failed ({e}) — falling back to text search")
        results = _ddg_search(query, max_results=max_results)
    return results


def _scrape_page_content(url: str, max_chars: int = 2000) -> str:
    """Fast HTTP fetch of high-priority official page to extract structured text & tables."""
    try:
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/124.0.0.0 Safari/537.36"
            ),
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9,bn;q=0.8",
        }
        resp = requests.get(url, headers=headers, timeout=8, allow_redirects=True)
        if resp.status_code != 200 or not resp.text:
            return ""
        soup = BeautifulSoup(resp.text, "html.parser")
        for tag in soup(["script", "style", "noscript", "svg", "header", "footer", "nav", "aside", "form"]):
            tag.decompose()

        tables = []
        for table in soup.find_all("table")[:3]:
            rows = []
            for tr in table.find_all("tr")[:12]:
                cells = [td.get_text(" ", strip=True) for td in tr.find_all(["th", "td"])]
                if any(cells):
                    rows.append(" | ".join(cells))
            if rows:
                tables.append("\n".join(rows))
            table.decompose()

        paras = []
        for el in soup.find_all(["p", "li", "h1", "h2", "h3", "h4"]):
            t = el.get_text(" ", strip=True)
            if len(t) > 25 and not any(t == p for p in paras[-3:]):
                paras.append(t)

        out = []
        if tables:
            out.append("[Table Data]\n" + "\n\n".join(tables[:2]))
        if paras:
            out.append("[Content Snippets]\n• " + "\n• ".join(paras[:10]))

        text = "\n\n".join(out).strip()
        return text[:max_chars]
    except Exception as e:
        print(f"[WebSearch] Scrape error for {url}: {e}")
        return ""


def _rank_and_enrich_results(results: list[dict], domain: str = "", enrich: bool = True) -> list[dict]:
    """
    Ranks results prioritizing official domains (.edu, .gov, .edu.bd, exact domain match),
    and enriches top candidate results with direct page scraping.
    """
    def _domain_priority(r: dict) -> int:
        u = r.get("url", "")
        if not u:
            return 0
        netloc = urllib.parse.urlparse(u).netloc.lower()
        score = 0
        if domain and (domain.lower() in netloc):
            score += 100
        if any(netloc.endswith(ext) or (ext in netloc) for ext in (
            ".edu", ".edu.bd", ".ac.bd", ".gov", ".gov.bd", ".org", ".ac"
        )):
            score += 50
        if any(kw in u.lower() for kw in ("admission", "tuition", "fee", "requirement", "cse", "syllabus", "academics")):
            score += 25
        return score

    ranked = sorted(results, key=_domain_priority, reverse=True)

    if enrich and ranked:
        for r in ranked[:2]:
            if _domain_priority(r) >= 25 and not r.get("enriched"):
                deep_text = _scrape_page_content(r["url"])
                if deep_text:
                    r["detailed_content"] = deep_text
                    r["enriched"] = True
    return ranked


def _format_ddg(query: str, results: list[dict]) -> str:
    if not results:
        return f"No results found for: {query}"

    lines = [f"Search results for: {query}\n"]
    for i, r in enumerate(results, 1):
        if r.get("title"):   lines.append(f"{i}. {r['title']}")
        if r.get("snippet"): lines.append(f"   {r['snippet']}")
        if r.get("detailed_content"):
            lines.append(f"   [Detailed Page Content]:\n   {r['detailed_content']}")
        if r.get("url"):     lines.append(f"   Source: {r['url']}")
        lines.append("")
    return "\n".join(lines).strip()


def _format_news(query: str, results: list[dict]) -> str:
    if not results:
        return f"No news found for: {query}"

    lines = [f"Latest news: {query}\n"]
    for i, r in enumerate(results, 1):
        title = r.get("title", "")
        if not title:
            continue
        src = f"  [{r['source']}]" if r.get("source") else ""
        lines.append(f"{i}. {title}{src}")
        if r.get("snippet"):
            lines.append(f"   {r['snippet'][:140]}")
        if r.get("url"):
            lines.append(f"   {r['url']}")
        lines.append("")
    return "\n".join(lines).strip()


# ── Briefing helper ────────────────────────────────────────────────────────────

def _gemini_headlines(n: int = 5) -> tuple[list[str], str]:
    """
    Fetches current headlines via Gemini grounded search.
    Optimised for speed: minimal prompt + strict token cap.
    Returns (headline_list, raw_text_for_display).
    """
    import re
    from google import genai

    client = genai.Client(api_key=_get_api_key(), http_options={"timeout": 12000})
    response = client.models.generate_content(
        model="models/gemini-3.5-flash-lite",
        contents=f"Current world news: {n} headlines. Numbered list, titles only.",
        config={"tools": [{"google_search": {}}]},
    )

    raw = ""
    for part in response.candidates[0].content.parts:
        if hasattr(part, "text") and part.text:
            raw += part.text

    headlines = []
    for line in raw.strip().split("\n"):
        line = line.strip()
        if not line:
            continue
        # Only accept lines that begin with a number — skips preamble/closing sentences
        if not re.match(r'^[\d]+[.\)\-]', line):
            continue
        clean = re.sub(r'^[\d]+[.\)\-]\s*', '', line)
        clean = re.sub(r'^\*+\s*',          '', clean).strip()
        if clean and len(clean) > 10:
            headlines.append(clean)

    return headlines[:n], raw.strip()


# ── Modes ──────────────────────────────────────────────────────────────────────

def _search(query: str, domain: str = "") -> str:
    """Default search — Gemini grounded, DDG fallback with official ranking."""
    eff_query = f"site:{domain} {query}" if domain and "site:" not in query else query
    try:
        return _gemini_search(eff_query)
    except Exception as e:
        print(f"[WebSearch] ⚠️ Gemini failed ({e}) — trying DDG...")
        results = _ddg_search(eff_query)
        ranked = _rank_and_enrich_results(results, domain=domain)
        return _format_ddg(eff_query, ranked)


def _news(query: str) -> str:
    """
    Runs Gemini grounded search AND DDG news in parallel.
    Returns whichever delivers a valid result first; cancels the other.
    If Google Search quota is exhausted, uses DDG news directly.
    """
    import threading

    ddg_query    = query if query else "world news today"
    gemini_query = f"latest news today: {query}" if query else "top world news today"

    if _is_gemini_quota_exhausted():
        results = _ddg_news(ddg_query, max_results=8)
        return _format_news(ddg_query, results)

    result_box  = [None]   # first valid result lands here
    lock        = threading.Lock()
    done_evt    = threading.Event()
    failures    = [0]

    def _store(r: str) -> None:
        if r and len(r) > 60:
            with lock:
                if result_box[0] is None:
                    result_box[0] = r
            done_evt.set()
        else:
            with lock:
                failures[0] += 1
                if failures[0] >= 2:   # both failed — unblock caller
                    done_evt.set()

    def _try_gemini():
        try:
            _store(_gemini_search(gemini_query))
        except Exception as e:
            err_str = str(e)
            if "429" in err_str or "RESOURCE_EXHAUSTED" in err_str:
                _mark_gemini_quota_exhausted()
                print("[WebSearch] 🌐 Google Search Grounding quota reached (429) — smoothly using DuckDuckGo.")
            else:
                print(f"[WebSearch] ⚠️ Gemini news notice: {e}")
            _store("")

    def _try_ddg():
        try:
            results = _ddg_news(ddg_query, max_results=8)
            _store(_format_news(ddg_query, results))
        except Exception as e:
            print(f"[WebSearch] ⚠️ DDG news failed ({e})")
            _store("")

    threading.Thread(target=_try_gemini, daemon=True).start()
    threading.Thread(target=_try_ddg,    daemon=True).start()

    done_evt.wait(timeout=10.0)
    return result_box[0] or f"No news found for: {query}"


def _research(query: str, domain: str = "") -> str:
    """
    Deep dive — asks Gemini for a comprehensive answer with context.
    Falls back to a wider DDG fetch with domain targeting & deep detail scraping.
    """
    eff_query = f"site:{domain} {query}" if domain and "site:" not in query else query
    research_query = (
        f"Comprehensive, detailed explanation of: {eff_query}. "
        "Include background context, key facts, requirements, figures, and nuances."
    )
    try:
        return _gemini_search(research_query)
    except Exception as e:
        print(f"[WebSearch] ⚠️ Research Gemini failed ({e}) — DDG fallback with deep scraping...")
        results = _ddg_search(eff_query, max_results=10)
        ranked = _rank_and_enrich_results(results, domain=domain, enrich=True)
        return _format_ddg(eff_query, ranked)


def _price(query: str) -> str:
    """Product price lookup — searches for current market prices."""
    price_query = f"current price of {query} — how much does it cost today"
    try:
        return _gemini_search(price_query)
    except Exception as e:
        print(f"[WebSearch] ⚠️ Price Gemini failed ({e}) — DDG fallback...")
        results = _ddg_search(f"{query} price buy", max_results=6)
        return _format_ddg(query, results)


def _compare(items: list[str], aspect: str) -> str:
    query = (
        f"Compare {', '.join(items)} in terms of {aspect}. "
        "Give specific facts and data."
    )
    try:
        return _gemini_search(query)
    except Exception as e:
        print(f"[WebSearch] ⚠️ Gemini compare failed: {e} — falling back to DDG")

    all_results: dict[str, list] = {}
    for item in items:
        try:
            all_results[item] = _ddg_search(f"{item} {aspect}", max_results=3)
        except Exception:
            all_results[item] = []

    lines = [f"Comparison — {aspect.upper()}", "─" * 40]
    for item in items:
        lines.append(f"\n▸ {item}")
        for r in all_results.get(item, [])[:2]:
            if r.get("snippet"):
                lines.append(f"  • {r['snippet']}")
            if r.get("url"):
                lines.append(f"    {r['url']}")
    return "\n".join(lines)


# ── Public entry point ─────────────────────────────────────────────────────────

def web_search(
    parameters:     dict,
    response=None,
    player=None,
    session_memory=None,
) -> str:
    params = parameters or {}
    query  = params.get("query", "").strip()
    mode   = params.get("mode",  "search").lower().strip()
    domain = params.get("domain", "").strip()
    items  = params.get("items", [])
    aspect = params.get("aspect", "general").strip() or "general"

    if not query and not items:
        return "Please provide a search query."

    if items and mode not in ("compare",):
        mode = "compare"

    if player:
        log_desc = f"{query or ', '.join(items)}"
        if domain:
            log_desc += f" (site:{domain})"
        player.write_log(f"[Search:{mode}] {log_desc[:60]}")

    print(f"[WebSearch] [Search] mode={mode!r} domain={domain!r} query={query!r}")

    try:
        if mode == "compare" and items:
            return _compare(items, aspect)
        if mode == "news":
            return _news(query)
        if mode == "research":
            return _research(query, domain=domain)
        if mode == "price":
            return _price(query)
        return _search(query, domain=domain)

    except Exception as e:
        print(f"[WebSearch] ❌ All backends failed: {e}")
        return f"Search failed: {e}"


# ── Tool declaration (auto-discovered by core/action_loader.py) ──────────────
TOOL = {
    "name": "web_search",
    "description": "Searches the web with official source prioritization and deep detail page scraping. Use for current facts, events, prices, or topics. Modes: 'search' (default), 'news' (latest headlines), 'research' (deep comprehensive answer with page extraction), 'price' (product cost lookup), 'compare' (side-by-side comparison). Use 'domain' to restrict to official institution/organization websites.",
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "query": {
                "type": "STRING",
                "description": "Search query or topic"
            },
            "domain": {
                "type": "STRING",
                "description": "Optional domain constraint (e.g. 'daffodilvarsity.edu.bd') to prioritize official websites via site:<domain>"
            },
            "mode": {
                "type": "STRING",
                "description": "search | news | research | price | compare"
            },
            "items": {
                "type": "ARRAY",
                "items": {
                    "type": "STRING"
                },
                "description": "Items to compare (compare mode)"
            },
            "aspect": {
                "type": "STRING",
                "description": "Comparison aspect: price | specs | reviews | features"
            }
        },
        "required": [
            "query"
        ]
    },
    "handler": web_search,
}
