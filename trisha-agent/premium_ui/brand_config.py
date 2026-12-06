"""
premium_ui/brand_config.py
Centralized Trisha Brand Configuration — Owner, Creator, Tagline, Version, Accent.
Never duplicate these strings elsewhere.
"""
from pathlib import Path
import json


class BrandConfig:
    """Centralized brand identity — configurable via config/api_keys.json or direct edit."""

    # Default values (immutable unless explicitly changed by owner)
    DEFAULTS = {
        "TRISHA_NAME": "TRISHA",
        "TRISHA_TAGLINE": "Personal Computer Agent",
        "CREATOR_NAME": "MD Abdur Rahim Ratul",
        "OWNER_NAME": "MD Abdur Rahim Ratul",
        "APP_VERSION": "TRISHA AI",
        "APP_PROTOCOL": "PREMIUM",
        "SUPPORT_TEXT": "Created by MD Abdur Rahim Ratul",
        "BRAND_SITE": "https://github.com/ratulhub/trisha-agent",
        "BRAND_COLOR": "#1d4ed8",
        "BRAND_DARK": "#18181B",
        "BRAND_LIGHT": "#FBFBFB",
        "BRAND_ACCENT": "#0284c7",
    }

    def __init__(self, config_path: Path = None):
        # Load from api_keys.json if available; else use defaults
        self.config_path = config_path or Path(__file__).resolve().parent.parent / "config" / "api_keys.json"
        self._data = self.DEFAULTS.copy()
        self._load_from_file()

    def _load_from_file(self):
        try:
            if self.config_path.exists():
                data = json.loads(self.config_path.read_text(encoding="utf-8"))
                # Map config keys to brand keys
                self._data["OWNER_NAME"] = data.get("user_name") or data.get("owner_name") or self.DEFAULTS["OWNER_NAME"]
                self._data["CREATOR_NAME"] = data.get("creator_name") or self.DEFAULTS["CREATOR_NAME"]
                self._data["TRISHA_NAME"] = data.get("assistant_name") or self.DEFAULTS["TRISHA_NAME"]
                self._data["BRAND_COLOR"] = data.get("ui_color") or self.DEFAULTS["BRAND_COLOR"]
        except Exception:
            pass

    def __getitem__(self, key: str) -> str:
        return self._data.get(key, self.DEFAULTS.get(key, ""))

    def get(self, key: str, default: str = "") -> str:
        return self._data.get(key, default)


# Singleton instance
BRAND = BrandConfig()
