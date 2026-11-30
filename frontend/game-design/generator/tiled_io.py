"""Tileset registry + Tiled writers (.tsx, .tmx, and the embedded-tileset .json Phaser loads)."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

from PIL import Image

from pixel import Canvas

TILE = 16
MARGIN = 1  # tileset image is extruded by 1px to avoid seams while the camera scrolls
SPACING = 2
COLUMNS = 32


class Tileset:
    def __init__(self, name: str) -> None:
        self.name = name
        self.tiles: list[Canvas] = []
        self._index: dict[bytes, int] = {}
        self.props: dict[int, dict[str, Any]] = {}
        self.wangsets: list[dict[str, Any]] = []

    # Local ids start at 0; map gids are local id + 1 (firstgid = 1).
    def add(self, cv: Canvas, **props: Any) -> int:
        assert cv.w == TILE and cv.h == TILE, (cv.w, cv.h)
        key = cv.im.tobytes()
        tid = self._index.get(key)
        if tid is None:
            tid = len(self.tiles)
            self.tiles.append(cv)
            self._index[key] = tid
        if props:
            self.props.setdefault(tid, {}).update(props)
        return tid

    def gid(self, cv: Canvas, **props: Any) -> int:
        return self.add(cv, **props) + 1

    def sprite(self, cv: Canvas) -> list[list[int]]:
        """Slice a multi-tile image into gids (0 for fully transparent cells)."""
        assert cv.w % TILE == 0 and cv.h % TILE == 0, (cv.w, cv.h)
        grid = []
        for ty in range(cv.h // TILE):
            row = []
            for tx in range(cv.w // TILE):
                part = cv.crop(tx * TILE, ty * TILE, TILE, TILE)
                row.append(0 if part.im.getbbox() is None else self.gid(part))
            grid.append(row)
        return grid

    def image_size(self) -> tuple[int, int]:
        rows = (len(self.tiles) + COLUMNS - 1) // COLUMNS
        stride = TILE + SPACING
        return (MARGIN * 2 + COLUMNS * stride - SPACING, MARGIN * 2 + rows * stride - SPACING)

    def save_png(self, path: Path) -> None:
        w, h = self.image_size()
        sheet = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        stride = TILE + SPACING
        for i, cv in enumerate(self.tiles):
            x = MARGIN + (i % COLUMNS) * stride
            y = MARGIN + (i // COLUMNS) * stride
            # extrude: paste shifted copies first, then the tile itself on top
            for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (1, 1), (-1, 1), (1, -1)):
                sheet.paste(cv.im, (x + dx, y + dy))
            sheet.paste(cv.im, (x, y))
        path.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(path, optimize=True)

    # --- Tiled representations ---------------------------------------------------------
    def _tiles_json(self) -> list[dict[str, Any]]:
        return [
            {"id": tid, "properties": _props_json(p)} for tid, p in sorted(self.props.items())
        ]

    def _wangsets_json(self) -> list[dict[str, Any]]:
        out = []
        for ws in self.wangsets:
            out.append(
                {
                    "name": ws["name"],
                    "type": "mixed",
                    "tile": ws["icon"],
                    "colors": [
                        {
                            "name": ws["name"],
                            "color": ws["color"],
                            "tile": ws["icon"],
                            "probability": 1,
                        }
                    ],
                    "wangtiles": [
                        {"tileid": tid, "wangid": wid} for tid, wid in sorted(ws["tiles"].items())
                    ],
                }
            )
        return out

    def to_json(self, image_rel: str) -> dict[str, Any]:
        w, h = self.image_size()
        data: dict[str, Any] = {
            "name": self.name,
            "image": image_rel,
            "imagewidth": w,
            "imageheight": h,
            "tilewidth": TILE,
            "tileheight": TILE,
            "margin": MARGIN,
            "spacing": SPACING,
            "columns": COLUMNS,
            "tilecount": len(self.tiles),
            "tiles": self._tiles_json(),
        }
        if self.wangsets:
            data["wangsets"] = self._wangsets_json()
        return data

    def write_tsx(self, path: Path, image_rel: str) -> None:
        w, h = self.image_size()
        lines = [
            '<?xml version="1.0" encoding="UTF-8"?>',
            f'<tileset version="1.10" tiledversion="1.11.0" name="{self.name}" '
            f'tilewidth="{TILE}" tileheight="{TILE}" spacing="{SPACING}" margin="{MARGIN}" '
            f'tilecount="{len(self.tiles)}" columns="{COLUMNS}">',
            f' <image source="{image_rel}" width="{w}" height="{h}"/>',
        ]
        for tid, props in sorted(self.props.items()):
            lines.append(f' <tile id="{tid}">')
            lines.extend(_props_xml(props, "  "))
            lines.append(" </tile>")
        if self.wangsets:
            lines.append(" <wangsets>")
            for ws in self.wangsets:
                lines.append(f'  <wangset name="{ws["name"]}" type="mixed" tile="{ws["icon"]}">')
                lines.append(
                    f'   <wangcolor name="{ws["name"]}" color="{ws["color"]}" '
                    f'tile="{ws["icon"]}" probability="1"/>'
                )
                for tid, wid in sorted(ws["tiles"].items()):
                    lines.append(
                        f'   <wangtile tileid="{tid}" wangid="{",".join(map(str, wid))}"/>'
                    )
                lines.append("  </wangset>")
            lines.append(" </wangsets>")
        lines.append("</tileset>")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")


@dataclass
class TiledObject:
    name: str
    type: str
    x: float
    y: float
    width: float = 0
    height: float = 0
    point: bool = False
    ellipse: bool = False
    polygon: list[tuple[float, float]] | None = None
    properties: dict[str, Any] = field(default_factory=dict)


@dataclass
class Layer:
    name: str
    kind: str  # "tile" | "object"
    data: list[int] | None = None
    objects: list[TiledObject] = field(default_factory=list)
    visible: bool = True
    opacity: float = 1.0
    properties: dict[str, Any] = field(default_factory=dict)


class TileMap:
    def __init__(self, width: int, height: int) -> None:
        self.width = width
        self.height = height
        self.layers: list[Layer] = []
        self.properties: dict[str, Any] = {}

    def tile_layer(self, name: str, **kw: Any) -> Layer:
        layer = Layer(name, "tile", data=[0] * (self.width * self.height), **kw)
        self.layers.append(layer)
        return layer

    def object_layer(self, name: str, **kw: Any) -> Layer:
        layer = Layer(name, "object", **kw)
        self.layers.append(layer)
        return layer

    def layer(self, name: str) -> Layer:
        for layer in self.layers:
            if layer.name == name:
                return layer
        raise KeyError(name)

    def get(self, name: str, x: int, y: int) -> int:
        if 0 <= x < self.width and 0 <= y < self.height:
            data = self.layer(name).data
            assert data is not None
            return data[y * self.width + x]
        return 0

    def set(self, name: str, x: int, y: int, gid: int) -> None:
        if 0 <= x < self.width and 0 <= y < self.height:
            data = self.layer(name).data
            assert data is not None
            data[y * self.width + x] = gid

    # --- writers -------------------------------------------------------------------------
    def _object_ids(self) -> None:
        next_id = 1
        for layer in self.layers:
            for obj in layer.objects:
                obj.id = next_id  # type: ignore[attr-defined]
                next_id += 1
        self._next_object_id = next_id

    def write_tmx(self, path: Path, tsx_rel: str, export_rel: str) -> None:
        self._object_ids()
        lines = [
            '<?xml version="1.0" encoding="UTF-8"?>',
            f'<map version="1.10" tiledversion="1.11.0" orientation="orthogonal" '
            f'renderorder="right-down" width="{self.width}" height="{self.height}" '
            f'tilewidth="{TILE}" tileheight="{TILE}" infinite="0" '
            f'nextlayerid="{len(self.layers) + 1}" nextobjectid="{self._next_object_id}">',
            " <editorsettings>",
            f'  <export target="{export_rel}" format="json"/>',
            " </editorsettings>",
        ]
        lines.extend(_props_xml(self.properties, " "))
        lines.append(f' <tileset firstgid="1" source="{tsx_rel}"/>')
        for i, layer in enumerate(self.layers, start=1):
            attrs = f'id="{i}" name="{layer.name}"'
            if not layer.visible:
                attrs += ' visible="0"'
            if layer.opacity != 1:
                attrs += f' opacity="{layer.opacity}"'
            if layer.kind == "tile":
                assert layer.data is not None
                lines.append(f" <layer {attrs} width=\"{self.width}\" height=\"{self.height}\">")
                lines.extend(_props_xml(layer.properties, "  "))
                lines.append('  <data encoding="csv">')
                rows = []
                for y in range(self.height):
                    row = layer.data[y * self.width : (y + 1) * self.width]
                    rows.append(",".join(map(str, row)))
                lines.append(",\n".join(rows))
                lines.append("</data>")
                lines.append(" </layer>")
            else:
                lines.append(f" <objectgroup {attrs}>")
                lines.extend(_props_xml(layer.properties, "  "))
                for obj in layer.objects:
                    lines.extend(_object_xml(obj))
                lines.append(" </objectgroup>")
        lines.append("</map>")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    def write_json(self, path: Path, tileset: Tileset, image_rel: str) -> None:
        self._object_ids()
        layers = []
        for i, layer in enumerate(self.layers, start=1):
            base: dict[str, Any] = {
                "id": i,
                "name": layer.name,
                "opacity": layer.opacity,
                "visible": layer.visible,
                "x": 0,
                "y": 0,
            }
            if layer.properties:
                base["properties"] = _props_json(layer.properties)
            if layer.kind == "tile":
                base.update(
                    type="tilelayer", width=self.width, height=self.height, data=layer.data
                )
            else:
                base.update(
                    type="objectgroup",
                    draworder="topdown",
                    objects=[_object_json(o) for o in layer.objects],
                )
            layers.append(base)
        tileset_json = {"firstgid": 1, **tileset.to_json(image_rel)}
        doc = {
            "compressionlevel": -1,
            "width": self.width,
            "height": self.height,
            "tilewidth": TILE,
            "tileheight": TILE,
            "infinite": False,
            "orientation": "orthogonal",
            "renderorder": "right-down",
            "nextlayerid": len(self.layers) + 1,
            "nextobjectid": self._next_object_id,
            "tiledversion": "1.11.0",
            "type": "map",
            "version": "1.10",
            "layers": layers,
            "tilesets": [tileset_json],
        }
        if self.properties:
            doc["properties"] = _props_json(self.properties)
        path.parent.mkdir(parents=True, exist_ok=True)
        # Compact rows keep the file small; it is a build artefact, not edited by hand.
        path.write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False) + "\n")


def _ptype(v: Any) -> str:
    if isinstance(v, bool):
        return "bool"
    if isinstance(v, int):
        return "int"
    if isinstance(v, float):
        return "float"
    return "string"


def _props_json(props: dict[str, Any]) -> list[dict[str, Any]]:
    return [{"name": k, "type": _ptype(v), "value": v} for k, v in props.items()]


def _props_xml(props: dict[str, Any], indent: str) -> list[str]:
    if not props:
        return []
    out = [f"{indent}<properties>"]
    for k, v in props.items():
        t = _ptype(v)
        val = ("true" if v else "false") if t == "bool" else escape(str(v), {'"': "&quot;"})
        if t == "string" and "\n" in str(v):
            out.append(f'{indent} <property name="{k}">{escape(str(v))}</property>')
        else:
            type_attr = "" if t == "string" else f' type="{t}"'
            out.append(f'{indent} <property name="{k}"{type_attr} value="{val}"/>')
    out.append(f"{indent}</properties>")
    return out


def _object_xml(o: TiledObject) -> list[str]:
    attrs = f'id="{o.id}" name="{escape(o.name)}" type="{o.type}" x="{o.x:g}" y="{o.y:g}"'  # type: ignore[attr-defined]
    if not o.point and o.polygon is None:
        attrs += f' width="{o.width:g}" height="{o.height:g}"'
    out = [f"  <object {attrs}>"]
    out.extend(_props_xml(o.properties, "   "))
    if o.point:
        out.append("   <point/>")
    if o.ellipse:
        out.append("   <ellipse/>")
    if o.polygon is not None:
        pts = " ".join(f"{x:g},{y:g}" for x, y in o.polygon)
        out.append(f'   <polygon points="{pts}"/>')
    out.append("  </object>")
    return out


def _object_json(o: TiledObject) -> dict[str, Any]:
    d: dict[str, Any] = {
        "id": o.id,  # type: ignore[attr-defined]
        "name": o.name,
        "type": o.type,
        "x": o.x,
        "y": o.y,
        "width": o.width,
        "height": o.height,
        "rotation": 0,
        "visible": True,
    }
    if o.point:
        d["point"] = True
    if o.ellipse:
        d["ellipse"] = True
    if o.polygon is not None:
        d["polygon"] = [{"x": x, "y": y} for x, y in o.polygon]
    if o.properties:
        d["properties"] = _props_json(o.properties)
    return d
