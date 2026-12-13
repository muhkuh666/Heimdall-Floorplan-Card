"""DXF-Grundriss -> saubere SVGs je Etage für die Heimdall Floorplan Card.

Entfernt Maßketten, Leitungen und Flächentexte, behält Wände, Fenster, Türen,
Treppen und Dachschrägen und erkennt die Räume (anklickbar / leuchtend).
Ausgelegt auf deutsche CAD-Layernamen (WÄNDE, FENSTER, TÜREN, TREPPEN, SCHRAFFUREN, …).

  pip install ezdxf shapely
  python3 dxf2floors.py plan.dxf out --y 44:62 \
      --floor kg:Keller:82:98 --floor eg:Erdgeschoss:99:115 \
      --floor og:Obergeschoss:116:132 --floor dg:Dachgeschoss:133:149

--floor key:Titel:x0:x1 schneidet ein Geschoss über seinen x-Bereich aus
(Zeichnungseinheiten), --y y0:y1 gilt für alle Geschosse.
"""
import argparse
import sys, re, json, math
import ezdxf
from ezdxf import bbox, path as zpath
from shapely.geometry import Polygon, LineString, Point, MultiPolygon
from shapely.ops import unary_union, polygonize

ap = argparse.ArgumentParser()
ap.add_argument("dxf"); ap.add_argument("out")
ap.add_argument("--floor", action="append", required=True, help="key:Titel:x0:x1")
ap.add_argument("--y", default="-1e9:1e9", help="y0:y1")
A = ap.parse_args()
SRC, OUT = A.dxf, A.out
d = ezdxf.readfile(SRC)
msp = d.modelspace()

FLOORS = []
for f in A.floor:
    k, t, a, b = f.split(":")
    FLOORS.append((k, t, (float(a), float(b))))
Y0, Y1 = map(float, A.y.split(":"))
SKIP = re.compile(r"^(BEMASSUNG|LEITUNG|TEXTE|SONSTIGES|BAUM|FUNDAMENTE|SCHRAFFUREN_5|DACHKONSTRUKTION)")


def cls_for(e):
    L = e.dxf.layer.upper()
    t = e.dxftype()
    if t == "HATCH":
        if L.startswith("TREPPEN"):
            return "stair-arrow"
        if L.startswith("BODENBELAG"):
            return None
        if not e.dxf.solid_fill:
            return None
        return "hatch"
    if L.startswith("WÄNDE"):
        return "wall-line"
    if L.startswith("FENSTER"):
        return "door" if t == "ARC" else "window"  # Türbögen liegen teils auf Fenster-Layern
    if L.startswith("TÜREN"):
        return "door"
    if L.startswith("TREPPEN"):
        return "stair"
    if L == "DACH":
        return "door"  # Türanschläge liegen in diesem Plan auf Layer DACH
    if L.startswith("DACH"):
        return "roof-line"
    if L.startswith(("SANITÄR", "KAMIN", "MÖBEL", "GELÄNDER", "BODENBELAG")):
        return "fixture"
    return None


def poly_area(pts):
    a = 0
    for i in range(len(pts)):
        x1, y1 = pts[i]; x2, y2 = pts[(i + 1) % len(pts)]
        a += x1 * y2 - x2 * y1
    return a / 2


def hatch_polys(e):
    rings = []
    for p in zpath.from_hatch(e):
        pts = [(v.x, v.y) for v in p.flattening(0.005)]
        if len(pts) >= 3:
            rings.append(pts)
    if not rings:
        return None
    rings.sort(key=lambda r: -abs(poly_area(r)))
    # even-odd: largest ring outer, rest holes if inside
    outer = Polygon(rings[0]).buffer(0)
    geom = outer
    for r in rings[1:]:
        pr = Polygon(r).buffer(0)
        if outer.contains(pr.representative_point()):
            geom = geom.difference(pr)
        else:
            geom = geom.union(pr)
    return geom


def entity_paths(e):
    t = e.dxftype()
    try:
        if t == "HATCH":
            return None
        p = zpath.make_path(e)
        return [[(v.x, v.y) for v in p.flattening(0.004)]]
    except Exception:
        return None


def room_labels(x0, x1):
    out = []
    for t in msp.query("MTEXT"):
        if t.dxf.layer != "STANDARD":
            continue
        ins = t.dxf.insert
        if not (x0 <= ins.x < x1 and Y0 < ins.y < Y1):
            continue
        txt = t.plain_text().strip()
        if "m2" not in txt and "m²" not in txt:
            continue
        name = txt.split("\n")[0].strip()
        b = bbox.extents([t])
        w = (b.extmax.x - b.extmin.x) if b.has_data else 9
        if w > 2.5:
            w = len(name) * 0.2
        cx = ins.x + w / 2
        cy = ins.y - 0.25
        out.append((name, cx, cy))
    return out


def slug(s):
    s = s.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def build(key, title, xr):
    x0, x1 = xr
    groups = {k: [] for k in ["roof", "hatch", "wall-line", "window", "door", "stair", "stair-arrow", "roof-line", "fixture"]}
    wall_geoms, line_geoms, door_close, swings, door_arcs = [], [], [], [], []
    for e in msp:
        if SKIP.match(e.dxf.layer.upper()) or e.dxftype() in ("MTEXT", "TEXT", "DIMENSION", "INSERT"):
            continue
        b = bbox.extents([e])
        if not b.has_data:
            continue
        cx = (b.extmin.x + b.extmax.x) / 2
        if not (x0 <= cx < x1 and Y0 < b.extmin.y and b.extmax.y < Y1):
            continue
        c = cls_for(e)
        if not c:
            continue
        if e.dxftype() == "HATCH":
            g = hatch_polys(e)
            if g is None or g.is_empty:
                continue
            if c == "hatch" and e.dxf.color in (254, 255) and g.area > 2:
                groups["roof"].append(g)
            elif c == "hatch":
                groups["hatch"].append(g)
                wall_geoms.append(g)
            else:
                groups[c].append(g)
        else:
            if e.dxftype() == "LINE" and c == "wall-line" and e.dxf.start.distance(e.dxf.end) > 11:
                continue  # Schnittlinie A-A
            if c == "door" and e.dxftype() == "ARC":
                c3 = e.ocs().to_wcs(e.dxf.center)
                for pnt in (e.start_point, e.end_point):
                    door_close.append(LineString([(c3.x, c3.y), (pnt.x, pnt.y)]))
                ap = [(v.x, v.y) for v in zpath.make_path(e).flattening(0.005)]
                swings.append(Polygon([(c3.x, c3.y)] + ap).buffer(0.05))
                door_arcs.append(((c3.x, c3.y), (e.start_point.x, e.start_point.y), (e.end_point.x, e.end_point.y)))
            for pts in entity_paths(e) or []:
                if len(pts) < 2:
                    continue
                groups[c].append(LineString(pts))
                if c in ("wall-line", "window"):
                    line_geoms.append(LineString(pts))

    # room detection: free space between wall/window/door linework
    from shapely.geometry import box, MultiPoint
    from shapely.ops import voronoi_diagram
    L = [g.boundary for g in wall_geoms] + line_geoms + door_close + groups["door"]
    band = unary_union([g.buffer(0.035) for g in L])
    walls = band
    hull = unary_union(wall_geoms).convex_hull
    # Schnittmarken A–A: kurze 0,5-m-Striche außerhalb des Gebäudes
    groups["wall-line"] = [g for g in groups["wall-line"] if not (g.distance(hull) > 0.3 and 0.4 < g.length < 0.6)]
    fr = hull.difference(band)
    faces = [f for f in (fr.geoms if fr.geom_type == "MultiPolygon" else [fr]) if f.area > 1.5]
    labels = room_labels(x0, x1)
    assign = {}
    for name, lx, ly in labels:
        pt = Point(lx, ly)
        cand = [i for i, f in enumerate(faces) if f.contains(pt)]
        if not cand:
            ds = sorted((f.distance(pt), i) for i, f in enumerate(faces))
            if ds and ds[0][0] < 0.8:
                cand = [ds[0][1]]
        if cand:
            assign.setdefault(cand[0], []).append((name, lx, ly))
    rooms, used = [], set()
    def nice(n):
        return re.sub(r"^(Flur)(\d)", r"\1 \2", n.strip())
    for fi, labs in assign.items():
        f = faces[fi]
        if len(labs) == 1:
            parts = [(labs[0], f)]
        else:
            vd = voronoi_diagram(MultiPoint([(l[1], l[2]) for l in labs]), envelope=f.envelope.buffer(5))
            parts = []
            for l in labs:
                cell = next(c for c in vd.geoms if c.contains(Point(l[1], l[2])))
                g = f.intersection(cell)
                if g.geom_type != "Polygon":
                    g = max([q for q in getattr(g, "geoms", [g]) if q.geom_type == "Polygon"], key=lambda q: q.area)
                parts.append((l, g))
        for (name, lx, ly), g in parts:
            name = nice(name)
            rid = slug(name); n = 2
            while rid in used:
                rid = f"{slug(name)}-{n}"; n += 1
            used.add(rid)
            if swings:
                g = g.difference(unary_union(swings))
                if g.geom_type == "MultiPolygon":
                    g = max(g.geoms, key=lambda q: q.area)
            rooms.append((rid, name, g.buffer(0.02).simplify(0.01), (lx, ly), fi))
    roof = unary_union(groups["roof"]) if groups["roof"] else None
    # bounds: everything drawn
    allg = unary_union([g if g.geom_type != "LineString" else g.buffer(0.01) for k in groups for g in groups[k]])
    minx, miny, maxx, maxy = allg.bounds
    pad = 0.25
    minx -= pad; miny -= pad; maxx += pad; maxy += pad
    S = 100.0  # 1 m = 100 units (cm)
    W, H = (maxx - minx) * S, (maxy - miny) * S
    tx = lambda x: round((x - minx) * S, 1)
    ty = lambda y: round((maxy - y) * S, 1)

    def ring_d(coords):
        pts = list(coords)
        return "M" + " L".join(f"{tx(x)},{ty(y)}" for x, y in pts[:-1]) + "Z"

    def geom_d(g):
        if g.is_empty:
            return ""
        if g.geom_type == "Polygon":
            return ring_d(g.exterior.coords) + "".join(ring_d(r.coords) for r in g.interiors)
        if g.geom_type in ("MultiPolygon", "GeometryCollection"):
            return "".join(geom_d(q) for q in g.geoms if q.geom_type in ("Polygon", "MultiPolygon"))
        if g.geom_type == "LineString":
            c = list(g.coords)
            return "M" + " L".join(f"{tx(x)},{ty(y)}" for x, y in c)
        return ""

    out = []
    out.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:.0f} {H:.0f}" data-floor="{key}" data-title="{title}" data-scale="100">')
    out.append("""<style>
.hd-roof{fill:var(--hd-roof,rgba(127,127,127,.16));stroke:none}
.hd-roofx{stroke:var(--hd-roof-line,rgba(127,127,127,.28));stroke-width:2;fill:none}
.hd-room{fill:var(--hd-room,rgba(127,127,127,.06));stroke:none}
.hd-wall{fill:var(--hd-wall,#2b2f36);stroke:none}
.hd-wl{stroke:var(--hd-wall,#2b2f36);stroke-width:2;fill:none;stroke-linecap:round}
.hd-win{stroke:var(--hd-window,#6fb6ff);stroke-width:2.2;fill:none}
.hd-door{stroke:var(--hd-door,rgba(127,127,127,.7));stroke-width:2;fill:none;stroke-dasharray:none}
.hd-stair{stroke:var(--hd-stair,rgba(127,127,127,.65));stroke-width:1.6;fill:none}
.hd-arrow{fill:var(--hd-stair,rgba(127,127,127,.65))}
.hd-rline{stroke:var(--hd-roof-line,rgba(127,127,127,.35));stroke-width:1.5;fill:none}
.hd-fix{stroke:var(--hd-fixture,rgba(127,127,127,.6));stroke-width:1.6;fill:none}
.hd-label{font:600 22px system-ui,sans-serif;fill:var(--hd-label,rgba(127,127,127,.85));text-anchor:middle;dominant-baseline:middle;pointer-events:none}
</style>""")
    out.append('<defs><pattern id="hd-hatch" width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="24" class="hd-roofx"/></pattern></defs>')
    # rooms
    out.append('<g class="hd-rooms">')
    for rid, name, g, _, _ in rooms:
        out.append(f'<path class="hd-room" id="room-{rid}" data-room="{rid}" data-name="{name}" d="{geom_d(g)}"/>')
    out.append("</g>")
    if roof is not None:
        rd = geom_d(roof)
        out.append(f'<g class="hd-roofs"><path class="hd-roof" d="{rd}"/><path d="{rd}" fill="url(#hd-hatch)"/></g>')
    def lines(k, c):
        ds = "".join(geom_d(g) for g in groups[k])
        if ds:
            out.append(f'<path class="{c}" d="{ds}"/>')
    lines("roof-line", "hd-rline")
    lines("stair", "hd-stair")
    lines("fixture", "hd-fix")
    if groups["stair-arrow"]:
        out.append(f'<path class="hd-arrow" d="{"".join(geom_d(g) for g in groups["stair-arrow"])}"/>')
    wall_union = unary_union(groups["hatch"])
    out.append(f'<path class="hd-wall" d="{geom_d(wall_union)}" fill-rule="evenodd"/>')
    lines("wall-line", "hd-wl")
    # einzelne Türen/Fenster (verschiebbar in der Karte) inkl. Wandöffnung (data-gap)
    wall_solid = unary_union(wall_geoms + [l.buffer(0.03) for l in groups["wall-line"]])
    def comps(geoms, r):
        if not geoms:
            return []
        u = unary_union([g.buffer(r) for g in geoms])
        parts = list(u.geoms) if hasattr(u, "geoms") else [u]
        return [[g for g in geoms if g.intersects(pp)] for pp in parts]
    def gap_of_arc(c, a, b):
        import numpy as np
        best = None
        for pk, other in ((a, b), (b, a)):
            v = np.subtract(pk, c); L = float(np.hypot(*v))
            if L < 0.3:
                continue
            u = v / L
            probe = Point(pk[0] + u[0] * 0.08, pk[1] + u[1] * 0.08)
            hit = wall_solid.distance(probe) < 0.02
            if hit and best is None:
                w = np.subtract(other, c); w = w / max(1e-9, float(np.hypot(*w)))
                # Wanddicke: Schnitt senkrecht durch die Laibung
                cut = LineString([(probe.x - w[0] * 0.6, probe.y - w[1] * 0.6), (probe.x + w[0] * 0.6, probe.y + w[1] * 0.6)]).intersection(wall_solid)
                T = max(0.08, min(0.5, cut.length if not cut.is_empty else 0.12))
                n = -w  # Wand liegt auf der dem Türblatt abgewandten Seite
                best = Polygon([c, pk, (pk[0] + n[0] * T, pk[1] + n[1] * T), (c[0] + n[0] * T, c[1] + n[1] * T)])
        return best
    ops = []
    for i, cg in enumerate(comps(groups["window"], 0.17)):
        g = unary_union(cg)
        rect = g.minimum_rotated_rectangle
        ops.append(("w", i + 1, "hd-win", "".join(geom_d(x) for x in cg), rect))
    for i, cg in enumerate(comps(groups["door"], 0.06)):
        cu = unary_union([x.buffer(0.06) for x in cg])
        gaps = [gap_of_arc(*a) for a in door_arcs if cu.contains(Point(a[0])) or cu.distance(Point(a[0])) < 0.02]
        gaps = [x for x in gaps if x is not None]
        rect = unary_union(gaps).convex_hull if gaps else None
        ops.append(("d", i + 1, "hd-door", "".join(geom_d(x) for x in cg), rect))
    out.append('<g class="hd-ops">')
    for kind, n, cls, dd, rect in ops:
        gap = ""
        if rect is not None and not rect.is_empty and rect.geom_type == "Polygon":
            gap = " ".join(f"{tx(x)},{ty(y)}" for x, y in list(rect.exterior.coords)[:-1])
        out.append(f'<path class="{cls}" data-op="{kind}{n}" data-gap="{gap}" d="{dd}"/>')
    out.append("</g>")
    out.append('<g class="hd-labels">')
    for rid, name, g, (lx, ly), _ in rooms:
        c = g.representative_point() if not g.contains(g.centroid) else g.centroid
        out.append(f'<text class="hd-label" data-room="{rid}" x="{tx(c.x)}" y="{ty(c.y)}">{name}</text>')
    out.append("</g></svg>")
    svg = "\n".join(out)
    with open(f"{OUT}/{key}.svg", "w") as f:
        f.write(svg)
    print(key, f"{W:.0f}x{H:.0f}", len(svg)//1024, "KB", [r[1] for r in rooms], "labels", [l[0] for l in labels])
    return [(r[0], r[1]) for r in rooms]


meta = {}
for k, t, xr in FLOORS:
    meta[k] = {"title": t, "rooms": build(k, t, xr)}
json.dump(meta, open(f"{OUT}/floors.json", "w"), ensure_ascii=False, indent=1)
