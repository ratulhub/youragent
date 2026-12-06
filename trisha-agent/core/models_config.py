"""
core/models_config.py
Centralized model configuration and resilient client helpers for TRISHA.

Ensures all background REST operations (planning, synthesis, grounding, search)
use modern, high-speed, active models (gemini-3.5-flash-lite / gemini-3.1-flash-lite-preview)
with strict timeouts to prevent 503 tenacity retry hangs.
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path
from typing import Any, Optional


def _get_base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent
    return Path(__file__).resolve().parent.parent


BASE_DIR = _get_base_dir()
API_CONFIG_PATH = BASE_DIR / "config" / "api_keys.json"

# Production Models
PRIMARY_FAST_MODEL = "models/gemini-3.5-flash-lite"
FALLBACK_FAST_MODEL = "models/gemini-3.1-flash-lite-preview"
LIVE_AUDIO_MODEL = "models/gemini-3.1-flash-live-preview"


def get_api_key() -> str:
    """Reads the configured Gemini API key."""
    try:
        if API_CONFIG_PATH.exists():
            with open(API_CONFIG_PATH, "r", encoding="utf-8") as f:
                return json.load(f).get("gemini_api_key", "").strip()
    except Exception:
        pass
    return os.environ.get("GEMINI_API_KEY", "").strip()


def safe_generate_content(
    contents: Any,
    model: str = PRIMARY_FAST_MODEL,
    config: Optional[dict] = None,
    timeout_seconds: float = 12.0,
    api_key: Optional[str] = None,
) -> Optional[str]:
    """
    Executes models.generate_content with strict timeout and automatic fallback.
    Prevents tenacity retry loops from freezing the UI thread or agent loop.
    Returns response text or None if both primary and fallback models fail/timeout.
    """
    key = api_key or get_api_key()
    if not key:
        return None

    from google import genai

    # Silence AFC deprecation notices
    try:
        from google.genai.models import Models
        Models._logged_afc_warning = True
    except Exception:
        pass

    candidate_models = [model]
    if model != FALLBACK_FAST_MODEL:
        candidate_models.append(FALLBACK_FAST_MODEL)

    for m in candidate_models:
        try:
            client = genai.Client(
                api_key=key,
                http_options={"timeout": int(timeout_seconds * 1000)},
            )
            resp = client.models.generate_content(
                model=m,
                contents=contents,
                config=config,
            )
            if resp and resp.text:
                return resp.text.strip()
        except Exception as e:
            # Continue to fallback model
            print(f"[ModelConfig] Notice: {m} error ({type(e).__name__}: {e}), trying fallback if available...")
            continue

    return None
