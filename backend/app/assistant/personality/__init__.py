"""BMO's personality: a plain text file, editable without touching code.

Choose another file with ``BMO_PERSONALITY_FILE``. The file is read once at startup.
Providers, tools and the frontend never depend on its contents.
"""

from pathlib import Path

MAX_CHARS = 12_000


def load_personality(path: Path) -> str:
    text = path.read_text(encoding="utf-8").strip()
    if not text:
        raise ValueError(f"personality file is empty: {path}")
    if len(text) > MAX_CHARS:
        raise ValueError(f"personality file is too long ({len(text)} > {MAX_CHARS} chars): {path}")
    return text
