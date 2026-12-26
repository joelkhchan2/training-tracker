# Hand-drawn 34x34 pixel icons for gear the CC0 icon pack lacks (original work for this app).
from PIL import Image, ImageDraw, ImageFilter
import sys
OUT = sys.argv[1]
N = 34
OUTLINE = (34, 22, 30, 255)

def finish(img, name):
    # dark 1px outline around the opaque shape, like the 7Soul icons
    a = img.split()[3]
    grown = a.filter(ImageFilter.MaxFilter(3))
    out = Image.new('RGBA', img.size, (0, 0, 0, 0))
    ol = Image.new('RGBA', img.size, OUTLINE)
    out.paste(ol, (0, 0), grown)
    out.paste(img, (0, 0), a)
    out.save(f'{OUT}/{name}.png')

def shade(d, poly, base, light, dark):
    d.polygon(poly, fill=base)

def pants(name, base, light, dark, short=False):
    img = Image.new('RGBA', (N, N), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    bottom = 20 if short else 30
    d.polygon([(8, 4), (26, 4), (28, bottom), (19, bottom), (17, 12), (15, bottom), (6, bottom)], fill=base)
    d.polygon([(8, 4), (12, 4), (10, bottom), (6, bottom)], fill=light)
    d.polygon([(19, 12), (22, bottom), (19, bottom)], fill=dark)
    d.rectangle([8, 4, 26, 7], fill=dark)
    d.rectangle([16, 4, 18, 7], fill=light)
    finish(img, name)

def greaves(name):
    img = Image.new('RGBA', (N, N), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    for x in (5, 19):
        d.polygon([(x, 4), (x + 10, 4), (x + 9, 26), (x + 11, 30), (x - 1, 30), (x + 1, 26)], fill=(170, 178, 192, 255))
        d.polygon([(x, 4), (x + 3, 4), (x + 3, 26), (x + 1, 26)], fill=(232, 236, 244, 255))
        d.rectangle([x + 1, 13, x + 9, 16], fill=(120, 126, 140, 255))
        d.rectangle([x + 4, 14, x + 6, 15], fill=(240, 200, 90, 255))
    finish(img, name)

def sleeves(name):
    img = Image.new('RGBA', (N, N), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    for x in (4, 19):
        d.rounded_rectangle([x, 7, x + 11, 27], radius=3, fill=(52, 58, 72, 255))
        d.rectangle([x + 1, 8, x + 3, 26], fill=(90, 98, 118, 255))
        d.rectangle([x, 15, x + 11, 18], fill=(210, 60, 60, 255))
    finish(img, name)

def belt(name):
    img = Image.new('RGBA', (N, N), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    d.polygon([(2, 11), (32, 9), (32, 23), (2, 25)], fill=(120, 72, 40, 255))
    d.polygon([(2, 11), (32, 9), (32, 12), (2, 14)], fill=(170, 108, 62, 255))
    d.rectangle([12, 8, 22, 26], fill=(210, 170, 60, 255))
    d.rectangle([14, 11, 20, 23], fill=(120, 72, 40, 255))
    d.rectangle([12, 8, 14, 26], fill=(250, 220, 120, 255))
    for x in (26, 29): d.rectangle([x, 16, x + 1, 17], fill=(60, 34, 20, 255))
    finish(img, name)

def chalkbag(name):
    img = Image.new('RGBA', (N, N), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    d.rounded_rectangle([8, 10, 26, 30], radius=4, fill=(220, 80, 60, 255))
    d.rectangle([9, 11, 12, 29], fill=(245, 130, 100, 255))
    d.ellipse([7, 6, 27, 14], fill=(245, 245, 245, 255))
    d.ellipse([10, 7, 24, 11], fill=(255, 255, 255, 255))
    d.rectangle([8, 12, 26, 14], fill=(60, 60, 70, 255))
    d.line([(26, 13), (30, 18), (28, 22)], fill=(60, 60, 70, 255), width=2)
    finish(img, name)

pants('g-joggers', (70, 80, 110, 255), (110, 122, 160, 255), (45, 52, 75, 255))
pants('g-climbing-pants', (150, 120, 80, 255), (190, 160, 110, 255), (105, 82, 52, 255))
pants('g-shorts', (40, 120, 200, 255), (90, 160, 230, 255), (25, 80, 140, 255), short=True)
greaves('g-greaves')
sleeves('g-knee-sleeves')
belt('g-belt')
chalkbag('g-chalk-bag')
