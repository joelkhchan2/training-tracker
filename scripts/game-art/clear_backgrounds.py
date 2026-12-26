"""Make the solid black background of Tiny Creatures sprites transparent.

The Tiny Creatures tiles (CC0, Clint Bellanger) ship on an opaque black square. This flood-fills
pure black from the edges to transparent, leaving the creature's own dark outline intact.
Usage: python3 clear_backgrounds.py public/game/sprites
"""
import os
import sys
from PIL import Image

d = sys.argv[1]
for f in sorted(os.listdir(d)):
    if not f.startswith('m-'):
        continue
    im = Image.open(os.path.join(d, f)).convert('RGBA')
    w, h = im.size
    px = im.load()
    if px[0, 0][3] == 0:
        continue
    bg = px[0, 0][:3]
    stack = [(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)]
    seen = set()
    while stack:
        x, y = stack.pop()
        if (x, y) in seen or not (0 <= x < w and 0 <= y < h):
            continue
        seen.add((x, y))
        if px[x, y][3] > 0 and px[x, y][:3] == bg:
            px[x, y] = (0, 0, 0, 0)
            stack += [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]
    im.save(os.path.join(d, f))
