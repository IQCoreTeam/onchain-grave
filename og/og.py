"""Share cards for the Onchain Graveyard. A grave's shared link lands here:
/s/<tx> answers with the stone's name, epitaph and picture for link previews,
then sends the visitor on to the yard. /og/<tx>.png is that picture. This
service holds no keys; it only reads the public table through the gateway.

Art: "Forest / Graveyard tileset" by marionline and "16x16 Mage" by saint11,
both CC0 (opengameart.org). Font: Galmuri11, OFL-1.1.
"""
import html, json, os, re, sys, time, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__)) + "/assets/"
SITE = os.environ.get("SITE", "https://onchain-grave.web.app")
SELF = os.environ.get("SELF", "https://browser.iqlabs.dev/grave")
GATEWAY = os.environ.get("GATEWAY", "https://gateway.iqlabs.dev")
TABLE = os.environ.get("TABLE", "2eeUV6dK1nGC4BSASnvNTSmwvzKJbQvFK8u9uo1ns1Tp")
OFFERINGS = os.environ.get("OFFERINGS", "http://onchain-grave:8791/offerings")
SIG = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{80,90}$")
TREES = [(0, 5), (1, 5), (2, 5), (3, 5), (4, 5), (0, 6), (1, 6), (2, 6), (3, 6), (4, 6)]


def font(size, bold=False):
    return ImageFont.truetype(HERE + ("Galmuri11-Bold.ttf" if bold else "Galmuri11.ttf"), size)


def wrap(text, face, width):
    """Lines no wider than `width`, broken at spaces where there are any."""
    lines = []
    for para in text.split("\n"):
        line = ""
        for word in re.findall(r"\S+\s*|\s+", para) or [""]:
            if face.getlength((line + word).rstrip()) <= width:
                line += word
                continue
            if line.strip():
                lines.append(line.rstrip())
                line = ""
            for ch in word:   # a word longer than the stone is cut by the letter
                if face.getlength(line + ch) > width:
                    lines.append(line)
                    line = ""
                line += ch
        lines.append(line.rstrip())
    return lines


def fit(text, sizes, width, height):
    """The largest size whose wrapped text fits; at the smallest, cut with an ellipsis."""
    for size in sizes:
        face, step = font(size), int(size * 1.45)
        lines = wrap(text, face, width)
        if len(lines) * step <= height:
            return face, step, lines
    keep = max(height // step, 1)
    return face, step, lines[:keep - 1] + [lines[keep - 1][:-2] + "..."]


def card(name, country, epitaph, at, left_here):
    """1200 x 630, the size link previews show. `left_here` is {kind: count}."""
    image = Image.new("RGBA", (1200, 630), "#3a5238")
    draw = ImageDraw.Draw(image)
    tiles = Image.open(HERE + "tiles.png").convert("RGBA")
    tiles.putdata([(r, g, b, 0) if r + g + b == 0 else (r, g, b, a) for r, g, b, a in tiles.getdata()])   # black is the sheet's "nothing"

    def put(col, row, x, y, scale=4, sheet=tiles, size=20):
        sprite = sheet.crop((col * size, row * size, (col + 1) * size, (row + 1) * size)).resize((size * scale, size * scale), Image.Resampling.NEAREST)
        image.paste(sprite, (x, y), sprite)

    def middle(text, face, y, fill):
        draw.text((600 - face.getlength(text) / 2, y), text, font=face, fill=fill)

    draw.rectangle((0, 0, 1200, 118), fill="#263a2c")           # the woods behind the fence
    for i, x in enumerate(range(-30, 1200, 52)):
        put(*TREES[i * 7 % 10], x, -34 + i * 37 % 24)
        put(*TREES[i * 3 % 10], x + 26, 14 + i * 53 % 26)
    for x in range(0, 1200, 80):
        put(12, 0, x, 82)
    for i, (col, row) in enumerate([(2, 0), (4, 4), (5, 0), (10, 4), (8, 2), (13, 4), (3, 0), (7, 4)]):   # undergrowth
        put(col, row, [40, 1080, 110, 1010, 30, 1100, 150, 990, 60, 1060][i], 190 + (i // 2) * 78 + i % 2 * 30)

    left, right, top, bottom = 250, 950, 138, 512
    stone = [(left, top + 32), (left + 16, top + 32), (left + 16, top + 16), (left + 32, top + 16), (left + 32, top),
             (right - 32, top), (right - 32, top + 16), (right - 16, top + 16), (right - 16, top + 32), (right, top + 32),
             (right, bottom), (left, bottom)]
    draw.rectangle((left - 40, bottom - 8, right + 40, bottom + 30), fill="#2b3d2c")   # its shadow on the grass
    draw.polygon(stone, fill="#8e8aa6")
    draw.rectangle((right - 32, top + 40, right - 8, bottom - 8), fill="#77738f")
    draw.rectangle((left + 40, top + 8, right - 40, top + 16), fill="#a9a6c2")
    draw.polygon(stone, outline="#1d182c", width=8)

    small = font(20)
    middle("R . I . P", small, top + 30, "#55516e")
    name_face, _, name_lines = fit(name, [48, 40, 32], 600, 60)
    middle(name_lines[0], name_face, top + 58, "#1d182c")
    meta = " · ".join(part for part in [country, "carved " + time.strftime("%b %d, %Y", time.gmtime(at)), "not dead yet"] if part)
    middle(meta, small, top + 124, "#55516e")
    draw.rectangle((left + 100, top + 160, right - 100, top + 163), fill="#77738f")
    room = bottom - 24 - (top + 180)
    face, step, lines = fit(epitaph, [34, 28, 24, 20, 17], 600, room)
    y = top + 180 + (room - len(lines) * step) // 2
    for line in lines:
        middle(line, face, y, "#1d182c")
        y += step

    glow = Image.new("RGBA", image.size, (0, 0, 0, 0))
    for x in (left - 52, right + 52):                            # candlelight, fading outward in steps
        for reach in (110, 85, 60, 35):
            ImageDraw.Draw(glow).ellipse((x - reach, bottom - 40 - reach, x + reach, bottom - 40 + reach), fill=(232, 162, 60, 14))
    image.alpha_composite(glow)
    put(12, 7, left - 92, bottom - 56)
    put(12, 7, right + 12, bottom - 56)
    for x in (left - 56, right + 48):
        draw.rectangle((x, bottom - 52, x + 4, bottom - 40), fill="#e8a23c")
    # what visitors have left, as it lies in the yard
    if left_here.get("flower"):
        put(0, 8, 560, bottom - 28)
    if left_here.get("incense"):
        put(11, 8, left + 20, bottom - 20)
    for i in range(min(left_here.get("soju", 0), 3)):
        x = right - 70 - i * 22
        draw.rectangle((x, bottom + 2, x + 11, bottom + 22), fill="#3f8f5a")
        draw.rectangle((x + 4, bottom - 10, x + 7, bottom + 2), fill="#3f8f5a")
        draw.rectangle((x, bottom + 10, x + 11, bottom + 13), fill="#efe6c8")
    put(4, 0, 690, bottom + 2, 5, Image.open(HERE + "walker.png").convert("RGBA"), 16)   # a visitor, facing the stone

    draw.text((40, 544), "ONCHAIN GRAVEYARD", font=font(30, True), fill="#e8a23c")
    draw.text((40, 584), SITE.split("//")[1], font=small, fill="#efe6c8")   # a saved picture has to say where it came from
    gifts = [str(left_here[kind]) + " " + word for kind, word in [("flower", "flowers"), ("incense", "incense"), ("soju", "soju")] if left_here.get(kind)]
    invite = (" · ".join(gifts) + " left here. " if gifts else "Nobody has visited yet. ") + "Come pay your respects."
    draw.text((1160 - small.getlength(invite), 568), invite, font=small, fill="#efe6c8")

    out = BytesIO()
    image.convert("RGB").save(out, format="PNG", optimize=True)
    return out.getvalue()


def read_json(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "onchain-grave-og"}), timeout=8) as res:
        return json.load(res)


def grave(sig):
    rows = read_json(GATEWAY + "/table/" + TABLE + "/slice?sigs=" + sig).get("rows") or []
    row = rows[0] if rows and isinstance(rows[0].get("epitaph"), str) else None
    return row and {"name": str(row.get("name") or "")[:40] or "Unknown", "country": str(row.get("country") or "")[:2],
                    "epitaph": row["epitaph"][:280], "at": int(float(row.get("at") or time.time()))}


CARDS = {}   # sig -> (made at, png); a card is redrawn after ten minutes so new offerings show


def card_for(sig):
    made = CARDS.get(sig)
    if made and time.time() - made[0] < 600:
        return made[1]
    found = grave(sig)
    if not found:
        return None
    try:
        left_here = read_json(OFFERINGS).get("counts", {}).get(sig, {})
    except Exception:
        left_here = {}
    png = card(found["name"], found["country"], found["epitaph"], found["at"], left_here)
    if len(CARDS) > 400:
        CARDS.clear()
    CARDS[sig] = (time.time(), png)
    return png


PAGE = """<!doctype html><html><head><meta charset="utf-8">
<title>{title}</title>
<meta property="og:type" content="website"><meta property="og:site_name" content="Onchain Graveyard">
<meta property="og:title" content="{title}"><meta property="og:description" content="{text}">
<meta property="og:image" content="{image}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:url" content="{here}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{text}"><meta name="twitter:image" content="{image}">
<meta http-equiv="refresh" content="0;url={go}"><link rel="canonical" href="{go}">
</head><body><a href="{go}">Visit the grave</a></body></html>"""


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, kind, body, cache="no-store"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("Access-Control-Allow-Origin", "*")   # the site reads the card to save it as a picture
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0]
        try:
            # /<tx>.png and /<tx>; the /og/ and /s/ forms are links shared before the cards moved hosts
            picture = re.match(r"^/(?:og/)?([^/.]+)\.png$", path)
            shared = re.match(r"^/(?:s/)?([^/.]+)$", path)
            if shared and SIG.match(shared.group(1)):
                sig = shared.group(1)
                found = grave(sig)
                fill = {"go": SITE + "/?grave=" + sig, "here": SITE + "/g/" + sig, "image": SELF + "/" + sig + ".png",
                        "title": html.escape((found["name"] if found else "A grave") + " · Onchain Graveyard", quote=True),
                        "text": html.escape(found["epitaph"] if found else "Nobody knows the day. Carve your stone now, on Solana, for free.", quote=True)}
                return self.reply(200, "text/html; charset=utf-8", PAGE.format(**fill).encode(), "public, max-age=300")
            if picture and SIG.match(picture.group(1)):
                png = card_for(picture.group(1))
                if png:
                    return self.reply(200, "image/png", png, "public, max-age=600")
            self.reply(404, "text/plain", b"no such grave")
        except Exception as e:
            print("og failed:", repr(e), file=sys.stderr)
            self.reply(503, "text/plain", b"try again")

    do_HEAD = do_GET

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    if len(sys.argv) > 1:   # python og.py out.png: the card for the site itself
        open(sys.argv[1], "wb").write(card("Your name here", "", "Nobody knows the day.\nCarve your stone now, on Solana, for free.", int(time.time()), {"flower": 1, "incense": 1, "soju": 1}))
    else:
        ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8792"))), Handler).serve_forever()
