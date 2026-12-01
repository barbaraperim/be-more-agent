#!/usr/bin/env python3
"""Generate the character cast spritesheets (see cast.py for the layout).

Usage (from the repo root):

    python3 frontend/game-design/generator/build_cast.py
    python3 frontend/game-design/generator/build_cast.py --preview /tmp/cast.png

Writes to frontend/public/assets/games/sprites/characters/. Once a sheet has been replaced
by hand-drawn art, remove it from cast.SHEETS so this script does not overwrite it.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import cast  # noqa: E402
import town_cast  # noqa: E402
import uba_cast  # noqa: E402

FRONTEND = HERE.parent.parent
OUT = FRONTEND / "public" / "assets" / "games" / "sprites" / "characters"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--preview", type=Path, help="also write an upscaled contact sheet here")
    args = ap.parse_args()

    written = cast.build_cast(OUT) + uba_cast.build(OUT) + town_cast.build(OUT)
    for path in written:
        print(f"wrote {path.relative_to(FRONTEND)}")

    if args.preview:
        scale, pad = 4, 8
        sheets = [Image.open(p) for p in written if p.name == "walk.png"]
        width = sum(s.width * scale + pad for s in sheets) + pad
        height = max(s.height for s in sheets) * scale + pad * 2
        preview = Image.new("RGBA", (width, height), (127, 176, 105, 255))
        x = pad
        for sheet in sheets:
            big = sheet.resize((sheet.width * scale, sheet.height * scale), Image.NEAREST)
            preview.alpha_composite(big, (x, pad))
            x += big.width + pad
        preview.save(args.preview)
        print(f"preview {args.preview}")


if __name__ == "__main__":
    main()
