#!/usr/bin/env python3
"""Generate the dialogue portraits (see portraits.py).

Usage (from the repo root):

    python3 frontend/game-design/generator/build_portraits.py
    python3 frontend/game-design/generator/build_portraits.py --preview /tmp/portraits.png

Writes to frontend/public/assets/games/sprites/portraits/.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import portraits  # noqa: E402

FRONTEND = HERE.parent.parent
OUT = FRONTEND / "public" / "assets" / "games" / "sprites" / "portraits"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--preview", type=Path, help="also write an upscaled contact sheet here")
    args = ap.parse_args()

    for path in portraits.build(OUT):
        print(f"wrote {path.relative_to(FRONTEND)}")

    if args.preview:
        scale, pad = 6, 6
        sheets = [Image.open(OUT / name) for name in portraits.SHEETS]
        width = max(s.width for s in sheets) * scale + pad * 2
        height = sum(s.height * scale + pad for s in sheets) + pad
        preview = Image.new("RGBA", (width, height), (251, 246, 234, 255))
        y = pad
        for sheet in sheets:
            big = sheet.resize((sheet.width * scale, sheet.height * scale), Image.NEAREST)
            preview.alpha_composite(big, (pad, y))
            y += big.height + pad
        preview.save(args.preview)
        print(f"preview {args.preview}")


if __name__ == "__main__":
    main()
