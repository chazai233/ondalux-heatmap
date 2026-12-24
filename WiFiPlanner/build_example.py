"""Build the wholly imaginary office used in the public demo.

All coordinates below were constructed here, in metres. The drafting layer
and editable RF geometry share a coordinate system. Run with Python + Pillow
only when changing the example. Nothing is read from a user's project.
"""
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw

DEST = Path(__file__).parent / "public" / "samples"
S = 80
A = 2  # supersample furniture and glazing
SIZE = (40 * S, 22 * S)
image = Image.new("RGB", tuple(v * A for v in SIZE), "white")
ink = ImageDraw.Draw(image)
steel = "#172e43"
partition = "#2d4657"
glass = "#4f6978"
detail = "#72828b"
light = "#99a7ae"
floor = "#ffffff"
walls, rooms, fixtures = [], [], []
outline = [(0, 0), (26, 0), (26, 1.6), (40, 1.6), (40, 22),
           (27.2, 22), (27.2, 19), (12.8, 19), (12.8, 22), (0, 22)]


def u(t):
    return round(t * S * A)


def coords(pts):
    return [(u(x), u(y)) for x, y in pts]


def path(*pts, color=detail, width=.036):
    ink.line(coords(pts), fill=color, width=u(width), joint="curve")


def rect(x, y, w, h, radius=.025, color=detail, fill=floor, width=.032):
    box = (u(x), u(y), u(x + w), u(y + h))
    ink.rounded_rectangle(box, u(radius), fill=fill, outline=color, width=u(width))


def circle(x, y, r, color=detail, fill=floor, width=.032):
    ink.ellipse((u(x - r), u(y - r), u(x + r), u(y + r)),
                fill=fill, outline=color, width=u(width))


def fixture(kind, *values):
    fixtures.append([kind, *(round(v, 3) for v in values)])


def plant(x, y, r=.43):
    fixture("plant", x, y, r)
    circle(x, y, r * .66, color=glass, width=.04)
    for i in range(11):
        a = math.tau * i / 11
        size = r * (1.14 if i % 2 else .82)
        def leaf(k, delta):
            return x + k * size * math.cos(a + delta), y + k * size * math.sin(a + delta)
        path((x, y), leaf(.65, -.24), leaf(1, 0), leaf(.55, .22), (x, y),
             color=glass, width=.025)


def chair(x, y, side=1, rotate=False):
    fixture("chair", x, y, side, int(rotate))
    # seat and back
    rect(x - .27, y - .27, .54, .54, .13)
    if rotate:
        rect(x + .23 * side - .05, y - .27, .1, .54, .04, fill="#e7ecee")
    else:
        rect(x - .27, y + .23 * side - .05, .54, .1, .04, fill="#e7ecee")


def workstations(x, y, count, pitch=1.52):
    for j in range(count):
        xx = x + pitch * j
        fixture("desk", xx, y, pitch)
        for d in [-1, 1]:
            rect(xx, y - (.77 if d < 0 else 0), pitch, .77, .04)
            chair(xx + pitch / 2, y + d * 1.13, d)
            # monitor, stand, keyboard, drawer unit
            rect(xx + pitch / 2 - .13, y + d * .18 - .08, .26, .16)
            rect(xx + pitch / 2 - .36, y + d * .23 - .04, .72, .08, fill=glass)
            rect(xx + pitch / 2 - .22, y + d * .51 - .067, .44, .134, color=light)
            rect(xx + .065, y + d * .38 - .28, .26, .56, color=light, width=.02)
    path((x, y), (x + count * pitch, y), width=.065, color=glass)


def boardroom(x, y, w, h, seats):
    fixture("table", x - w / 2, y - h / 2, w, h)
    rect(x - w / 2, y - h / 2, w, h, min(.4, h / 3), color=glass, width=.047)
    rect(x - w * .28, y - .07, w * .56, .14, .05, color=light)
    for d in [-1, 1]:
        chair(x + d * (w / 2 + .39), y, d, True)
        for i in range(seats):
            chair(x + (i - (seats - 1) / 2) * (w - .25) / seats, y + d * (h / 2 + .38), d)


def coffee(x, y, r=.52):
    fixture("round", x, y, r)
    circle(x, y, r)
    for i in [-1, 1]:
        chair(x + i * (r + .39), y, i, True)
        chair(x, y + i * (r + .39), i)


def sofa(x, y, n=3, d=1):
    fixture("sofa", x, y, n, d)
    rect(x, y, n * .78 + .22, .87, .12, color=glass)
    for i in range(n):
        rect(x + .11 + i * .78, y + (.07 if d == 1 else .18), .78, .62, .07)


def store(x, y, n, pitch=.78, vertical=False):
    for j in range(n):
        if vertical:
            fixture("shelf", x, y + pitch * j, .54, pitch)
            rect(x, y + pitch * j, .54, pitch, .01)
            path((x + .08, y + pitch * j), (x + .08, y + pitch * (j + 1)), color=light)
        else:
            fixture("shelf", x + pitch * j, y, pitch, .54)
            rect(x + pitch * j, y, pitch, .54, .01)
            path((x + pitch * j, y + .08), (x + pitch * (j + 1), y + .08), color=light)


def segment(a, b, mat=1, thick=12):
    if a == b:
        return
    walls.append([*[round(i * S) for i in (*a, *b)], mat, thick])
    path(a, b, width=thick / 100, color=steel if mat == 5 else partition)
    if mat == 3:
        path(a, b, width=.038, color=floor)


def divide(a, b, doors=(), mat=1, thick=12):
    """Leave actual door openings and draw swing arcs in the same local axes."""
    x, y = a
    dx, dy = int(a[1] == b[1]), int(a[0] == b[0])
    def at(t, offset=0):
        return (t if dx else x + offset, t if dy else y + offset)
    start = x if dx else y
    for t, size, side in doors:
        lo, hi = min(t, t + size), max(t, t + size)
        segment(at(start), at(lo), mat, thick)
        path(at(t), at(t, side * abs(size)), width=.055, color=glass)
        path(*(at(t + size * math.cos(i * math.pi / 48),
                   side * abs(size) * math.sin(i * math.pi / 48))
               for i in range(25)), width=.031)
        start = hi
    segment(at(start), b, mat, thick)


def room(name, x, y, a, b):
    rooms.append([*[round(i * S) for i in (x, y, a, b)], name])


def shell():
    for a, b in zip(outline, outline[1:] + outline[:1]):
        if a == (27.2, 19):
            divide(b, a, [(18.8, 1.2, -1), (21.2, -1.2, -1)], 3, 16)
            continue
        segment(a, b, 5, 24)
        # Facade fenestration is drafting detail. Outer wall uses a single
        # effective concrete material in the model.
        d = math.dist(a, b)
        if d < 4:
            continue
        horizontal = a[1] == b[1]
        n = max(2, round(d / 3.4))
        for j in range(n):
            along = min(a[0 if horizontal else 1], b[0 if horizontal else 1]) + j * d / n + .34
            span = d / n - .68
            if horizontal:
                rect(along, a[1] - .082, span, .164, 0, glass, width=.018)
                path((along, a[1]), (along + span, a[1]), color=glass)
                path((along + span / 2, a[1] - .1), (along + span / 2, a[1] + .1), color=steel, width=.056)
            else:
                rect(a[0] - .082, along, .164, span, 0, glass, width=.018)
                path((a[0], along), (a[0], along + span), color=glass)
                path((a[0] - .1, along + span / 2), (a[0] + .1, along + span / 2), color=steel, width=.056)


def meeting_suite():
    spaces = [0, 8.4, 13.6, 20.4, 26, 32.8, 40]
    names = ["大会议室", "洽谈室", "项目室", "总监室", "财务室", "培训室"]
    for i, (x, right) in enumerate(zip(spaces, spaces[1:])):
        y = 0 if i < 4 else 1.6
        room(names[i], x, y, right, 6.6)
        if x:
            divide((x, y), (x, 6.6), mat=0 if x in (26, 32.8) else 1)
    divide((0, 6.6), (20.4, 6.6), [(6, .93, -1), (7.86, -.93, -1),
                                     (9, 1, -1), (19.8, -1, -1)], 3, 10)
    divide((20.4, 6.6), (32.8, 6.6), [(21.1, 1, -1), (31.9, -1, -1)])
    divide((32.8, 6.6), (40, 6.6), [(33.4, 1, -1)], 0, 14)
    boardroom(4.24, 3.06, 4.85, 1.8, 5)
    rect(.26, 1.61, .22, 3.1, .02, color=glass)
    store(.85, 5.92, 5)
    plant(.86, .9)
    plant(7.57, .95)
    coffee(10.92, 2.83, .9)
    store(10.34, 5.91, 3)
    plant(12.85, .82)
    workstations(14.57, 2.33, 3)
    store(13.83, 4.45, 2, vertical=True)
    sofa(15.5, 5.46, 3)
    rect(16.04, 4.47, 1.47, .59, .17)
    plant(19.58, .84)
    for x, y in [(23.4, 2.48), (37.4, 19.92)]:
        fixture("table", x - 1.3, y - .48, 2.6, .96)
        rect(x - 1.3, y - .48, 2.6, .96, .11)
        chair(x, y - .91, -1)
        chair(x - .6, y + .91)
        chair(x + .6, y + .91)
        store(x - 1.6, y - 2.13, 4)
    plant(21.25, .83)
    sofa(22.79, 5.49, 3)
    workstations(27.16, 3.79, 3, 1.34)
    store(26.38, 5.85, 4)
    store(32.06, 2.04, 4, vertical=True)
    for y in [2.72, 4.38]:
        for x in [34.53, 37]:
            fixture("table", x, y, 2.15, .61)
            rect(x, y, 2.15, .61)
            for dx in [.54, 1.62]:
                chair(x + dx, y + .97)
    rect(33, 2.28, .24, 2.4)


def core():
    # Stair, two passenger lifts, equipment room. All doors open into aisles.
    for x in [15.2, 18.9, 23.1, 24.8]:
        divide((x, 8.8), (x, 14.4), mat=5, thick=20)
    divide((15.2, 8.8), (24.8, 8.8), [(15.53, 1.12, 1), (24.45, -.96, 1)], 5, 20)
    divide((15.2, 14.4), (18.9, 14.4), [(18.5, -1.12, -1)], 5, 20)
    segment((23.1, 14.4), (24.8, 14.4), 5, 20)
    for x in [15.57, 17.17]:
        rect(x, 10.19, 1.32, 2.87, 0, glass, width=.042)
        for i in range(1, 11):
            y = 10.19 + i * 2.87 / 11
            path((x, y), (x + 1.32, y))
    path((16.23, 10.62), (16.23, 12.5), (17.83, 12.5), (17.83, 10.62), color=partition)
    path((17.65, 10.9), (17.83, 10.62), (18.01, 10.9), color=partition)
    divide((18.9, 11.6), (23.1, 11.6), mat=5, thick=18)
    divide((21, 8.8), (21, 11.6), mat=5, thick=18)
    for x in [19.1, 21.2]:
        rect(x, 9.05, 1.7, 2.26, .04, glass)
        path((x, 9.05), (x + 1.7, 11.31))
        path((x, 11.31), (x + 1.7, 9.05))
        rect(x + .29, 11.47, 1.12, .26, 0, glass)
        path((x + .85, 11.5), (x + .85, 11.7))
    store(23.28, 10.5, 4, .85, vertical=True)
    room("电梯厅", 18.9, 11.6, 23.1, 14.4)
    room("前厅", 12.8, 14.4, 27.2, 19)
    fixture("table", 15.34, 15.91, 3.55, .83)
    fixture("shelf", 15.34, 14.73, .65, 1.52)
    rect(15.34, 15.91, 3.55, .83, .18, glass, width=.055)
    rect(15.34, 14.73, .65, 1.52)
    chair(16.77, 15.47, -1)
    chair(18.04, 15.47, -1)
    plant(14.7, 16.42)
    sofa(23.75, 17.77)
    rect(24.3, 16.71, 1.53, .62, .18)
    plant(22.91, 18.1)


def studios():
    for x, right, name in [(0, 12.8, "产品设计区"), (27.2, 40, "研发办公区")]:
        room(name, x, 8.8, right, 17.2)
        for left in [x + 1.04, x + 7.24]:
            for y in [10.74, 14.87]:
                workstations(left, y, 3, 1.49)
        plant(x + .69, 12.86)
        plant(right - .69, 12.86)
        for off in [1.39, 8.07]:
            store(x + off, 12.53, 4, .85)
        for pos in [x, right - 3.81]:
            divide((pos, 8.8), (pos + 3.81, 8.8), mat=3, thick=10)
    divide((0, 17.2), (12.8, 17.2), [(5.57, 1, 1), (12.16, -1, 1)], 3, 10)
    divide((7.25, 17.2), (7.25, 22))
    divide((27.2, 17.2), (40, 17.2), [(27.92, 1, 1), (34.84, 1, 1)], 3, 10)
    divide((34.2, 17.2), (34.2, 22))
    for x in [12.8, 27.2]:
        divide((x, 17.2), (x, 19))
    room("茶水间", 0, 17.2, 7.25, 22)
    room("休息室", 7.25, 17.2, 12.8, 22)
    room("小会议室", 27.2, 17.2, 34.2, 22)
    room("经理室", 34.2, 17.2, 40, 22)
    store(.23, 17.56, 5, vertical=True)
    store(.78, 21.19, 6)
    for x in [1.19, 1.98]:
        rect(x, 21.26, .67, .38, .08)
        circle(x + .35, 21.46, .046)
    coffee(2.47, 19.1)
    coffee(5.54, 19.66)
    for d in [-1, 1]:
        sofa(8.54, 19.05 + 1.45 * d, 3, d)
    rect(9.09, 19.17, 1.44, .58, .12)
    plant(11.9, 21.21)
    plant(8.04, 18.09)
    boardroom(30.93, 19.53, 3.34, 1.4, 3)
    store(33.48, 17.79, 5, vertical=True)
    plant(28.09, 21.17)
    plant(39.24, 21.19)


def build():
    shell()
    meeting_suite()
    studios()
    core()
    for x, y in outline + [(x, y) for x in [0, 8.4, 20.4, 32.8, 40] for y in [6.6, 17.2]]:
        fixture("column", x, y)
        rect(x - .22, y - .22, .44, .44, 0, steel, steel)
    target = image.resize(SIZE, Image.Resampling.LANCZOS)
    target.save(DEST / "demo_office.png", optimize=True)
    obj = dict(name="澜岸设计中心", floor="综合办公层", fictional=True, scale=S,
               w=SIZE[0], h=SIZE[1], walls=walls, rooms=rooms, fixtures=fixtures,
               footprint=[[round(x * S), round(y * S)] for x, y in outline],
               routers=[[round(x * S), round(y * S), dbm, channel] for x, y, dbm, channel in
                        [(5.65, 7.64, 7, 36), (16.91, 5.15, 6, 44), (28.33, 7.67, 7, 149),
                         (6.26, 14.54, 5, 157), (22.11, 15.96, 6, 36), (34.67, 12.85, 5, 44)]])
    (DEST / "demo_office.json").write_text(
        json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    build()
