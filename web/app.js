// Onchain Graveyard. Graves are rows of one on-chain table, read through the
// gateway; the grave server only carves new ones and counts what visitors leave.
import { TEXT, LANGS, RTL, BY_COUNTRY, langFor, learn } from "./i18n.js";

const LOCAL = /^(localhost|127\.)/.test(location.hostname);
const API = LOCAL ? "http://localhost:8791" : "https://gateway.iqlabs.dev/grave";
const GATEWAY = LOCAL ? "https://dev-gateway.iqlabs.dev" : "https://gateway.iqlabs.dev";
// A shared link goes through the card server, which shows the stone in the preview and sends the visitor on here.
const SHARE = (sig) => LOCAL ? location.origin + location.pathname + "?grave=" + sig : location.origin + "/g/" + sig;
const TX_URL = (sig) => "https://solscan.io/tx/" + sig + (LOCAL ? "?cluster=devnet" : "");

const $ = (id) => document.getElementById(id);
const api = async (path, body) => {
  const res = await fetch(API + path, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, ...(await res.json()) };
};
// ---- language: what the visitor picked, else their country, else their browser ----
let lang = "en", regions;
const t = (key, fill = {}) => (TEXT[lang][key] ?? TEXT.en[key]).replace(/\{(\w+)\}/g, (_, name) => fill[name]);
async function setLang(next) {
  await learn(next).catch(() => { next = "en"; });   // its words did not load: stay readable
  lang = next; document.documentElement.lang = lang; $("lang").value = lang;
  document.documentElement.dir = RTL.includes(lang) ? "rtl" : "ltr";
  regions = new Intl.DisplayNames([lang], { type: "region" });
  for (const el of document.querySelectorAll("[data-t]")) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll("[data-tp]")) el.placeholder = t(el.dataset.tp);
  const picked = $("f_country").value;
  $("f_country").replaceChildren(new Option(t("nowhere"), ""), ...COUNTRIES.map((code) => new Option(regions.of(code), code)).sort((a, b) => a.text.localeCompare(b.text, lang)));
  $("f_country").value = picked;
  showDig(); showSlab(); showList();
}
const COUNTRIES = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");

// ---- state ----
const KINDS = ["flower", "incense", "soju"];
let graves = [];              // in yard order: the gate plots, then newest first, read a page at a time
let pinned = [];              // stones kept by the gate: the most visited, this visitor's, the one a link points at
let hidden = [];
let offerings = {}, given = new Set();   // grave -> { kind: count }, and "grave:kind" this visitor left
let status = { open: true, grave: null, wallet: "" };
let active = null;            // the grave the walker stands before
let shut = null;              // the grave whose slab the visitor put away; it stays away until they stand before another

const left = (g, kind) => offerings[g.sig]?.[kind] || 0;
const visits = (g) => left(g, "flower") + left(g, "incense") + left(g, "soju");
// Older pages only ever append below, so nothing moves under the walker as the yard grows.
function arrange() {
  const spot = (g) => (pinned.indexOf(g.sig) + 1 || pinned.length + 1);
  graves.sort((a, b) => spot(a) - spot(b) || b.at - a.at); graves.forEach(place);
}
function add(rows) {
  const have = new Set(graves.map((g) => g.sig));
  graves.push(...rows.filter((r) => typeof r.epitaph === "string" && !hidden.includes(r.__txSignature) && !have.has(r.__txSignature))
    .map((r) => ({ name: String(r.name || ""), country: String(r.country || ""), epitaph: r.epitaph, at: Number(r.at), sig: r.__txSignature })));
  arrange();
}

const nameOf = (g) => g.name || t("unknown");
const metaOf = (g) => [g.country && regions.of(g.country), t("carved", { date: new Date(g.at * 1000).toLocaleDateString(lang, { year: "numeric", month: "short", day: "numeric" }) }), t("alive")].filter(Boolean).join(" · ");

// ---- the yard ----
// A phone gets a yard two plots wide, one each side of the path, so nothing is off to the side.
const NARROW = innerWidth < 700;
const COLS = NARROW ? 2 : 6, PLOT_W = 56, PLOT_H = 64, LEFT = NARROW ? 9 : 64, TOP = 96, AISLE = 24;
const WORLD_W = LEFT * 2 + COLS * PLOT_W + AISLE;
const worldH = () => { const n = Math.max(graves.length, 1); return TOP + Math.max(Math.ceil(n / COLS), Math.min(Math.ceil(n / 2), GATE / COLS)) * PLOT_H + 60; };
const hour = new Date().getHours(), NIGHT = hour >= 19 || hour < 6;
const GROUND = NIGHT ? "#3a5238" : "#4f7048", WOODS = NIGHT ? "#263a2c" : "#3d5a3c", PATH = NIGHT ? "#6b6152" : "#a39a84", WOOD = "#5b4636", INK = "#1d182c";
const GLYPH = { R: "110101110101101", I: "111010010010111", P: "110101110100100", ".": "000000000000010" };   // 3 x 5 letters for the gate sign
const FAMOUS = 10, GATE = 12, WEEK = 7 * 24 * 3600;
const STONE = "#b9b4a6", SHADE = "#8c8778", BONE = "#efe6c8", AMBER = "#e8a23c";

function hash(text) { let h = 2166136261; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return h >>> 0; }
function place(g, i) {
  // By the gate (the first GATE stones) the two plots beside the path fill first, row
  // after row, then the next two out. Further down a row fills from the path outward.
  const deep = GATE / COLS, slot = i < GATE ? (i % (2 * deep) >> 1) * COLS + Math.floor(i / (2 * deep)) * 2 + i % 2 : i;
  const k = slot % COLS, col = COLS / 2 + (k % 2 ? (k - 1) / 2 : -1 - k / 2);
  g.x = LEFT + col * PLOT_W + PLOT_W / 2 + (col >= COLS / 2 ? AISLE : 0);
  g.y = TOP + Math.floor(slot / COLS) * PLOT_H + 28;
  g.seed = hash(g.sig);
}

const canvas = $("yard"), ctx = canvas.getContext("2d");
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const walker = { x: WORLD_W / 2, y: 64, tx: null, ty: null, moving: false, facing: 0 };   // facing: 0 down, 1 up, 2 right, 3 left
const keys = new Set();
let scale = 4, viewW = 0, viewH = 0, camX = 0, camY = 0;

function resize() {
  scale = !NARROW ? 4 : innerWidth / 3 >= WORLD_W ? 3 : 2.5;
  viewW = canvas.width = Math.ceil(innerWidth / scale);
  viewH = canvas.height = Math.ceil(innerHeight / scale);
}
addEventListener("resize", resize);
resize();

// Sprites: "Forest / Graveyard tileset" by marionline (CC0, opengameart.org). 20 px tiles on black.
const T = 20, sheet = document.createElement("canvas"), art = new Image();
art.onload = () => {
  sheet.width = art.width; sheet.height = art.height;
  const s = sheet.getContext("2d");
  s.drawImage(art, 0, 0);
  const d = s.getImageData(0, 0, art.width, art.height);
  for (let i = 0; i < d.data.length; i += 4) if (!(d.data[i] | d.data[i + 1] | d.data[i + 2])) d.data[i + 3] = 0;   // black is the sheet's "nothing"
  s.putImageData(d, 0, 0);
};
art.src = "tiles.png";
const tile = ([col, row], x, y) => ctx.drawImage(sheet, col * T, row * T, T, T, Math.round(x - camX), Math.round(y - camY), T, T);
// [column, row] on the sheet
const STONES = [[0, 7], [4, 7], [5, 7], [6, 7], [7, 7], [8, 7], [9, 7], [10, 7], [8, 8], [9, 8], [10, 8], [8, 9], [9, 9], [10, 9]];
const TALL = [[0, 5], [1, 5], [2, 5], [3, 5], [0, 6], [1, 6], [2, 6], [3, 6], [4, 5], [4, 6], [1, 0], [8, 3], [9, 3], [10, 3], [0, 1], [3, 1], [4, 1], [7, 1]];   // trees, bushes, rocks
const GROWTH = [[2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [7, 0], [4, 4], [5, 4], [7, 4], [8, 4], [10, 4], [11, 4], [13, 4], [14, 4], [5, 5], [7, 5], [8, 2], [9, 2]];

const px = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(Math.round(x - camX), Math.round(y - camY), w, h); };

// What is left at a stone is drawn by size, not by count: 10, 100, 1,000 and 10,000
// each change the plot, so a million flowers cost the same to draw as one.
const tier = (n) => n >= 10000 ? 4 : n >= 1000 ? 3 : n >= 100 ? 2 : n >= 10 ? 1 : 0;
const PETALS = ["#e88fb0", "#f3e9d2", "#e8c24a", "#b78fe0"];
function bottle(x, y) { px(x, y + 3, 3, 5, "#3f8f5a"); px(x + 1, y, 1, 3, "#3f8f5a"); px(x, y + 5, 3, 1, BONE); }
function drawStone(g) {
  const { x, y } = g, n = visits(g), flowers = left(g, "flower"), bloom = tier(flowers), drunk = tier(left(g, "soju"));
  // Under the stone: a circle is laid for a thousand visits, a richer one for ten thousand.
  if (tier(n) >= 3) tile(tier(n) === 4 ? [15, 5] : [9, 5], x - 10, y + 14);
  // From a hundred flowers the plot itself blooms: beds behind the stone, then
  // all round it, then two trees in flower.
  if (bloom === 4) { tile([4, 5], x - 31, y - 38); tile([4, 6], x + 11, y - 38); }
  if (bloom >= 2) { tile([12, 4], x - 24, y - 30); tile([15, 4], x + 4, y - 30); }
  if (bloom >= 3) { tile([4, 4], x - 30, y + 16); tile([9, 4], x + 10, y + 16); tile([6, 4], x - 30, y - 8); tile([10, 4], x + 10, y - 8); }
  if (n >= FAMOUS) {                                   // a polished slab between two candles
    tile([15, 9], x - 10, y - 18);
    tile([12, 7], x - 27, y - 14); tile([12, 7], x + 7, y - 14);
  } else if (!n && Date.now() / 1000 - g.at > WEEK) {  // nobody came for a week: it cracks and the weeds take it
    tile([13, 8], x - 10, y - 18); tile([8, 1], x - 22, y - 17); tile([8, 2], x + 5, y - 12);
  } else tile(STONES[g.seed % STONES.length], x - 10, y - 18);
  if (flowers) tile(flowers >= 5 ? [0, 8] : flowers >= 3 ? [4, 8] : flowers === 2 ? [3, 8] : [2, 8], x - 10, y);
  if (left(g, "incense")) tile([11, 8], x - 28, y + 2);
  if (bloom >= 3) tile([0, 9], x - 10, y - 8);   // a second wreath, hung on the stone
  if (left(g, "incense") >= 100) tile([12, 8], x - 30, y + 16);
  // one bottle, two, three, then they stack: six for a thousand, ten for ten thousand
  if (left(g, "soju")) for (let row = 0, wide = [1, 2, 3, 3, 4][drunk], rows = [1, 1, 1, 3, 4][drunk]; row < rows; row++)
    for (let i = 0; i < wide - row; i++) bottle(x + 11 + i * 4 + row * 2, y + 7 - row * 6);
  if (g.sig === status.grave) { px(x + 17, y + 3, 1, 12, SHADE); px(x + 18, y + 3, 4, 5, SHADE); }   // my lantern, on a pole
}

// Drawn over the dark, so flames and embers stay bright at night.
function drawLights(g, t) {
  const { x, y } = g, flick = still ? 0 : Math.floor(t / 140 + g.seed) % 2;
  if (visits(g) >= FAMOUS) {
    if (NIGHT) {
      const cx = x - camX, cy = y - camY - 6, glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 34);
      glow.addColorStop(0, "rgba(232,162,60,0.28)"); glow.addColorStop(1, "rgba(232,162,60,0)");
      ctx.fillStyle = glow; ctx.fillRect(cx - 34, cy - 34, 68, 68);
    }
    px(x - 18, y - 11 - flick, 1, 2, AMBER); px(x + 16, y - 11 - flick, 1, 2, AMBER);
  }
  // smoke: one wisp, and from a thousand sticks a column that climbs over the stone
  if (!still) for (let i = 0, wisps = [0, 1, 1, 4, 9][left(g, "incense") ? Math.max(tier(left(g, "incense")), 1) : 0]; i < wisps; i++)
    px(x - 13 + Math.round(Math.sin(t / 400 + g.seed + i * 1.7) * (1 + i / 3)), y + 1 - Math.floor(t / 250 + g.seed + i * 2.3) % (6 + wisps * 2), 1, 1, STONE);
  if (tier(left(g, "flower")) === 4 && !still) for (let i = 0; i < 5; i++) {   // ten thousand flowers: petals keep falling
    const fall = (t / 60 + hash(g.sig + "p" + i) % 400) % 44;
    px(x - 22 + (hash(g.sig + "q" + i) % 44) + Math.round(Math.sin(fall / 6 + i)), y - 26 + fall, 1, 1, PETALS[i % PETALS.length]);
  }
  if (tier(visits(g)) === 4 && Math.floor(t / 300 + g.seed) % 3 === 0) px(x - 8 + (Math.floor(t / 300) * 7 + g.seed) % 16, y - 17 + (Math.floor(t / 300) * 5 + g.seed) % 14, 1, 1, "#fff");   // ten thousand visits: the slab glints
  if (g.sig === status.grave) px(x + 19, y + 4, 2, 3, AMBER);
}

function drawGhosts(t) {
  for (let i = 0; i < 4; i++) {
    const h = hash("ghost" + i);
    const x = camX + (t / 1000 * (5 + i * 2) + h % 400) % (viewW + 40) - 20;
    const y = camY + 70 + (h >>> 8) % Math.max(1, viewH - 150) + Math.sin(t / 700 + i) * 6;
    px(x - 3, y - 9, 6, 8, "rgba(239,230,200,0.55)"); px(x - 2, y - 10, 4, 1, "rgba(239,230,200,0.55)");
    px(x - 3, y - 1, 2, 2, "rgba(239,230,200,0.55)"); px(x + 1, y - 1, 2, 2, "rgba(239,230,200,0.55)");
    px(x - 2, y - 7, 1, 2, INK); px(x + 1, y - 7, 1, 2, INK);
    if (i) continue;
    // the first ghost mumbles somebody's epitaph, a new one every 8 s
    const beat = Math.floor(t / 8000), murmur = $("murmur");
    if (beat !== drawGhosts.beat && graves.length) {
      drawGhosts.beat = beat;
      const words = graves[Math.floor(Math.random() * graves.length)].epitaph;
      murmur.textContent = words.length > 70 ? words.slice(0, 70) + "..." : words;
    }
    murmur.hidden = !murmur.textContent || t % 8000 > 6000;
    murmur.style.left = (x - camX) * scale + "px"; murmur.style.top = (y - camY - 12) * scale + "px";
  }
}

// "16x16 Mage" by saint11 (CC0, opengameart.org): four walk frames each for down, up (top row), right, left (bottom row).
const mage = new Image();
mage.src = "walker.png";
function drawWalker(t) {
  const step = walker.moving && !still ? Math.floor(t / 130) % 4 : 0;
  ctx.drawImage(mage, ((walker.facing & 1) * 4 + step) * 16, (walker.facing >> 1) * 16, 16, 16, Math.round(walker.x - camX) - 8, Math.round(walker.y - camY) - 15, 16, 16);
}

function frame(t) {
  const dt = Math.min(50, t - (frame.last || t)) / 1000; frame.last = t;
  // move: keys win over a tapped target
  let dx = (keys.has("ArrowRight") || keys.has("d")) - (keys.has("ArrowLeft") || keys.has("a"));
  let dy = (keys.has("ArrowDown") || keys.has("s")) - (keys.has("ArrowUp") || keys.has("w"));
  if (dx || dy) walker.tx = null;
  else if (walker.tx !== null) {
    dx = walker.tx - walker.x; dy = walker.ty - walker.y;
    if (Math.hypot(dx, dy) < 2) { walker.tx = null; dx = dy = 0; }
  }
  walker.moving = !!(dx || dy);
  if (walker.moving) walker.facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 2 : 3) : dy > 0 ? 0 : 1;
  if (walker.moving) {
    const len = Math.hypot(dx, dy);
    walker.x = Math.max(8, Math.min(WORLD_W - 8, walker.x + dx / len * 80 * dt));
    walker.y = Math.max(56, Math.min(worldH() - 8, walker.y + dy / len * 80 * dt));
    $("hint").classList.add("gone");
  }
  camX = Math.max(Math.min(0, (WORLD_W - viewW) / 2), Math.min(Math.max(WORLD_W - viewW, (WORLD_W - viewW) / 2), walker.x - viewW / 2));
  const top = NARROW ? Math.min(0, -Math.ceil($("top").offsetHeight / scale)) : 0;   // on a phone the gate starts below the buttons
  camY = Math.max(top, Math.min(Math.max(top, worldH() - viewH), walker.y - viewH / 2));

  ctx.fillStyle = GROUND; ctx.fillRect(0, 0, viewW, viewH);
  const mid = WORLD_W / 2, west = Math.min(0, Math.floor(camX / T) * T), east = Math.max(WORLD_W, camX + viewW);   // a wide screen sees past the yard
  px(west, top, east - west, 40 - top, WOODS);                 // the woods outside the fence
  px(mid - 9, 0, 18, Math.max(worldH(), camY + viewH), PATH);   // the path runs on past the last row
  for (let x = west - T; x < east; x += 13) {
    const h = hash("wood" + x);
    if (Math.abs(x + 10 - mid) > 26) { tile(TALL[h % 10], x, -8 + (h >>> 4) % 7); tile(TALL[(h >>> 8) % 10], x + 6, 8 + (h >>> 12) % 8); }
  }
  // undergrowth, fixed by position, only where the camera is
  for (let cy = Math.max(1, Math.floor(camY / 40) - 1); cy * 40 < camY + viewH; cy++) for (let cx = 0; cx * 40 < WORLD_W - T; cx++) {
    const h = hash(cx + "," + cy), x = cx * 40 + (h >>> 8) % 20;
    if (h % 5 < 2 && Math.abs(x + 10 - WORLD_W / 2) > 20) tile(GROWTH[(h >>> 4) % GROWTH.length], x, cy * 40 + 10 + (h >>> 14) % 20);
  }
  for (let x = mid + 30; x < east; x += T) { tile([12, 0], x, 30); tile([12, 0], 2 * mid - x - T, 30); }   // rope fence, mirrored about the gate
  for (const x of [mid - 30, mid + 10]) tile([15, 8], x, 28);                                             // gate pillars
  tile([12, 7], mid - 50, 38); tile([12, 7], mid + 30, 38);                                               // a candle at each
  px(mid - 33, 22, 66, 5, WOOD); px(mid - 33, 22, 66, 1, "#7a6048"); px(mid - 33, 27, 66, 1, INK);        // the beam across them
  px(mid - 9, 28, 1, 3, INK); px(mid + 8, 28, 1, 3, INK); px(mid - 12, 31, 24, 9, INK); px(mid - 11, 32, 22, 7, WOOD);   // and its hanging sign
  [..."R.I.P"].forEach((letter, n) => { for (let k = 0; k < 15; k++) if (GLYPH[letter][k] === "1") px(mid - 9 + n * 4 + k % 3, 33 + Math.floor(k / 3), 1, 1, BONE); });
  const tall = [];                                     // trees, bushes and rocks down both edges
  for (let k = Math.max(0, Math.floor((camY - 80) / 44)); 56 + k * 44 < camY + viewH + 40 && 56 + k * 44 < worldH() - 20 && !NARROW; k++) for (const side of [0, 1]) {
    const h = hash("tall" + side + k);
    tall.push({ sprite: TALL[h % TALL.length], x: (side ? WORLD_W - 42 : 0) + (h >>> 6) % 22, y: 76 + k * 44 + (h >>> 12) % 16 });
  }

  // only the rows on screen: the yard can hold thousands
  const first = Math.max(0, Math.floor((camY - TOP - 30) / PLOT_H)) * COLS, last = Math.ceil((camY + viewH - TOP + 40) / PLOT_H) * COLS;
  const seen = graves.slice(first < GATE ? 0 : first, last > 0 ? Math.max(last, GATE) : 0);   // the gate's rows are not filled in reading order
  const layer = (front) => {                           // what stands behind the walker, then what stands in front
    for (const it of tall) if ((it.y > walker.y) === front) tile(it.sprite, it.x, it.y - T);
    for (const g of seen) if ((g.y > walker.y) === front) drawStone(g);
  };
  layer(false); drawWalker(t); layer(true);

  if (NIGHT) {                                         // a lantern's worth of light around the walker
    const wx = walker.x - camX, wy = walker.y - camY - 6;
    const dark = ctx.createRadialGradient(wx, wy, 14, wx, wy, 110);
    dark.addColorStop(0, "rgba(29,24,44,0)"); dark.addColorStop(1, "rgba(29,24,44,0.78)");
    ctx.fillStyle = dark; ctx.fillRect(0, 0, viewW, viewH);
    if (!still) {
      for (let i = 0; i < 12; i++) {                   // fireflies
        const h = hash("fly" + i), s = t / 1000 + i;
        if (Math.sin(s * 1.7 + i) > 0) px(h % WORLD_W + Math.sin(s * 0.6) * 14, 60 + (h >>> 8) % (worldH() - 60) + Math.cos(s * 0.4) * 10, 1, 1, AMBER);
      }
      drawGhosts(t);
    }
  }
  for (const x of [mid - 41, mid + 39]) px(x, 41 - (still ? 0 : Math.floor(t / 140 + x) % 2), 1, 2, AMBER);   // gate candles
  for (const g of seen) drawLights(g, t);

  let near = null, best = 22;
  for (const g of seen) { const d = Math.hypot(g.x - walker.x, g.y + 16 - walker.y); if (d < best) { best = d; near = g; } }
  if (near !== active) { active = near; shut = null; showSlab(); }
  if (walker.y > worldH() - 6 * PLOT_H) more();
  requestAnimationFrame(frame);
}

function standBefore(g) { walker.x = g.x; walker.y = g.y + 20; walker.tx = null; $("hint").classList.add("gone"); }

addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("dig").open) setView(false); else if (!e.target.closest("input, textarea, select, dialog")) { keys.add(e.key); if (e.key.startsWith("Arrow")) e.preventDefault(); } });
addEventListener("keyup", (e) => keys.delete(e.key));
addEventListener("blur", () => keys.clear());
canvas.addEventListener("pointerdown", (e) => { walker.tx = e.clientX / scale + camX; walker.ty = e.clientY / scale + camY; });

// ---- the slab: the stone you are standing before ----
$("slab_close").onclick = () => { shut = active; showSlab(); };
function showSlab() {
  $("slab").hidden = !active || active === shut || !$("list").hidden;
  if (!active) return;
  $("slab_name").textContent = nameOf(active);
  $("slab_meta").textContent = (active.sig === status.grave ? t("yours") + " · " : "") + metaOf(active);
  // A stone is read in the visitor's language first; the original is one press away.
  const said = translated.get(active.sig + lang), other = said && said !== active.epitaph;
  $("slab_epitaph").textContent = other && !raw.has(active.sig) ? said : active.epitaph;
  $("slab_translate").hidden = said === active.epitaph;
  $("slab_translate").textContent = said === undefined && !raw.has(active.sig) ? "..." : t(other && !raw.has(active.sig) ? "original" : "translate");
  if (said === undefined && !raw.has(active.sig)) readInMine(active);
  $("slab_tx").href = TX_URL(active.sig);
  $("slab_picture").textContent = t("savePicture");
  $("slab_link").textContent = t("copyLink");
  $("slab_id").textContent = t("copyId");
  for (const kind of KINDS) {
    const done = given.has(active.sig + ":" + kind);
    $("offer_" + kind).textContent = t(done ? kind + "Done" : kind) + " (" + left(active, kind) + ")";
    $("offer_" + kind).disabled = done;
  }
}
for (const kind of KINDS) $("offer_" + kind).onclick = async () => {
  const g = active, out = await api("/offer", { grave: g.sig, kind });
  if (out.status !== 200) return;
  (offerings[g.sig] ||= {})[kind] = out.count; given.add(g.sig + ":" + kind);
  showSlab();
};
// The picture is what the visitor sees: the yard around the stone and, under it,
// the slab with the words as they are shown (translated or not), signed with the
// site's address so a picture passed around still leads back here.
async function snapshot() {
  await document.fonts.load('700 24px "Galmuri11"');
  const wide = Math.min(180, viewW), K = Math.floor(1080 / wide), W = wide * K, U = (W - 48) / 520;   // U: one slab pixel
  const out = document.createElement("canvas"), pen = out.getContext("2d");
  const face = (size, bold) => (bold ? "700 " : "") + size * U + 'px "Galmuri11", monospace';
  const room = 472 * U, lines = [];
  pen.font = face(16);
  for (const para of $("slab_epitaph").textContent.split("\n")) {
    let line = "";
    for (const ch of para) {
      if (pen.measureText(line + ch).width <= room) { line += ch; continue; }
      const cut = line.lastIndexOf(" ");
      if (cut > 0 && ch !== " ") { lines.push(line.slice(0, cut)); line = line.slice(cut + 1) + ch; } else { lines.push(line); line = ch.trim(); }
    }
    lines.push(line);
  }
  const yardH = 106 * K, slabH = (125 + lines.length * 25.6) * U, step = 8 * U;
  out.width = W; out.height = yardH + slabH + 24;
  pen.imageSmoothingEnabled = false;
  pen.fillStyle = GROUND; pen.fillRect(0, 0, W, out.height);
  const sx = Math.max(0, Math.min(viewW - wide, Math.round(active.x - camX - wide / 2))), sy = Math.max(0, Math.round(active.y - camY - 62));
  const tall = Math.min(viewH - sy, Math.ceil(out.height / K));
  pen.drawImage(canvas, sx, sy, wide, tall, 0, 0, W, tall * K);
  pen.fillStyle = "#b9b4a6";
  pen.fillRect(24, yardH + step, W - 48, slabH - 2 * step); pen.fillRect(24 + step, yardH, W - 48 - 2 * step, slabH);
  pen.textBaseline = "top"; pen.direction = document.documentElement.dir;   // "start" is the right edge in a right-to-left language
  const far = 24 + 24 * U, x = pen.direction === "rtl" ? W - far : far; let y = yardH + 24 * U;
  pen.fillStyle = INK; pen.font = face(24, true); pen.fillText($("slab_name").textContent, x, y, room); y += 36 * U;
  pen.fillStyle = "#5a5648"; pen.font = face(12); pen.fillText($("slab_meta").textContent, x, y, room); y += 30 * U;
  pen.fillStyle = INK; pen.font = face(16);
  for (const line of lines) { pen.fillText(line, x, y + 4 * U); y += 25.6 * U; }
  y += 16 * U;
  pen.font = face(12, true); pen.fillText("ONCHAIN GRAVEYARD", x, y);
  pen.fillStyle = "#5a5648"; pen.font = face(12); pen.textAlign = "end"; pen.fillText(location.host, W - x, y);
  return new Promise((done) => out.toBlob(done, "image/png"));
}
// A phone hands the picture to its share sheet (save, or send to a chat); a computer downloads it.
$("slab_picture").onclick = async () => {
  const g = active, file = new File([await snapshot()], "grave-" + g.sig.slice(0, 8) + ".png", { type: "image/png" });
  const save = () => Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: file.name }).click();
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) navigator.share({ files: [file] }).catch((e) => e.name === "AbortError" || save());   // AbortError: the visitor closed the sheet
  else save();
};
$("slab_link").onclick = async () => {
  await navigator.clipboard.writeText(SHARE(active.sig));
  $("slab_link").textContent = t("linkCopied");
};
// The tx id is the stone's permanent address: it finds the grave here and on any explorer.
$("slab_id").onclick = async () => {
  await navigator.clipboard.writeText(active.sig);
  $("slab_id").textContent = t("idCopied");
};

// Translation always lands in the slab. The browser's own translator does it
// when its language pack is already there (Chrome, Edge); otherwise MyMemory's
// free API does, 140 characters a call to stay inside its 500-byte limit.
const translated = new Map();   // grave + language -> text
async function translateHere(text) {
  if (!("Translator" in self && "LanguageDetector" in self) || await LanguageDetector.availability() !== "available") return null;
  const from = (await (await LanguageDetector.create()).detect(text))[0].detectedLanguage;
  if (from === lang) return text;
  const pair = { sourceLanguage: from, targetLanguage: lang };
  if (await Translator.availability(pair) !== "available") { Translator.create(pair).catch(() => {}); return null; }   // fetches the pack for next time
  return (await Translator.create(pair)).translate(text);
}
async function translate(text) {
  const here = await translateHere(text).catch(() => null);
  if (here) return here;
  const parts = await Promise.all(text.match(/[\s\S]{1,140}(?=\s|$)|[\s\S]{1,140}/g).map(async (piece) => {
    const out = await (await fetch("https://api.mymemory.translated.net/get?langpair=autodetect|" + lang + "&q=" + encodeURIComponent(piece))).json();
    if (out.responseDetails === "PLEASE SELECT TWO DISTINCT LANGUAGES") return piece;   // already in this language
    if (out.responseStatus !== 200) throw new Error(out.responseDetails);
    return out.responseData.translatedText;
  }));
  return parts.join(" ");
}
// Waits a moment first, so walking past a row of stones does not translate them all.
const asked = new Set(), raw = new Set();   // being translated; stones the visitor wants as written
async function readInMine(g) {
  const key = g.sig + lang;
  if (asked.has(key)) return;
  asked.add(key);
  await new Promise((done) => setTimeout(done, 400));
  const text = g === active ? await translate(g.epitaph).catch(() => null) : undefined;
  asked.delete(key);
  if (text === undefined) return;
  if (text) translated.set(key, text); else raw.add(g.sig);
  if (g === active) { showSlab(); if (!text) $("slab_translate").textContent = t("translateFail"); }
}
$("slab_translate").onclick = () => {
  if (!raw.delete(active.sig)) raw.add(active.sig);
  showSlab();
};

// ---- the list ----
let byVisits = false;
const sought = new Set();
function showList() {
  // a pasted tx id, explorer url or grave link all carry the signature
  const typed = $("find").value.trim(), sig = typed.match(/[1-9A-HJ-NP-Za-km-z]{32,}/)?.[0], words = typed.toLowerCase();
  const found = graves.filter((g) => sig ? g.sig.startsWith(sig) : (g.name + "\n" + g.epitaph).toLowerCase().includes(words));
  found.sort(byVisits ? (a, b) => visits(b) - visits(a) : (a, b) => b.at - a.at);
  const items = found.map((g, rank) => {
    const li = document.createElement("li"), n = visits(g);
    li.tabIndex = 0;
    li.append(Object.assign(document.createElement("em"), { textContent: (byVisits && !typed ? "#" + (rank + 1) + " · " : "") + (n ? t("offerings", { n }) : "") }),
      Object.assign(document.createElement("b"), { textContent: nameOf(g) }),
      Object.assign(document.createElement("i"), { textContent: metaOf(g) }),
      Object.assign(document.createElement("p"), { textContent: g.epitaph }));
    li.onclick = () => { standBefore(g); setView(false); };
    li.onkeydown = (e) => { if (e.key === "Enter") li.onclick(); };
    return li;
  });
  if (sig && !found.length && sig.length >= 80 && !sought.has(sig)) { sought.add(sig); pinned.push(sig); fetchStones([sig]).then(showList); }   // a stone further down than the yard has been read
  if (!items.length) items.push(Object.assign(document.createElement("li"), { className: "empty", textContent: graves.length ? t("noMatch") : t("empty") }));
  if (cursor !== null) items.push(Object.assign(document.createElement("li"), { className: "empty", tabIndex: 0, textContent: t("moreStones"), onclick: more }));
  $("stones").replaceChildren(...items);
}
function setView(list) {
  $("list").hidden = !list;
  $("nav_walk").setAttribute("aria-pressed", !list);
  $("nav_list").setAttribute("aria-pressed", list);
  if (list) showList();
  showSlab();
}
$("nav_walk").onclick = () => setView(false);
$("nav_list").onclick = () => setView(true);
$("list_close").onclick = () => setView(false);
$("sort_new").onclick = $("sort_visits").onclick = (e) => {
  byVisits = e.target.id === "sort_visits";
  $("sort_new").setAttribute("aria-pressed", !byVisits);
  $("sort_visits").setAttribute("aria-pressed", byVisits);
  showList();
};
$("find").oninput = showList;
$("nav_stranger").onclick = () => {
  if (!graves.length) return;
  standBefore(graves[Math.floor(Math.random() * graves.length)]); setView(false);
};

// ---- digging ----
function showDig() {
  $("nav_dig").textContent = t(status.grave ? "mine" : "dig");
  $("count").textContent = t("buried", { n: graves.length + (cursor === null ? "" : "+") });
}
// The wallet is empty: keep what was typed, and carve it the moment somebody's SOL arrives.
let waiting = 0;
function showBroke(wallet) {
  $("dig_form").hidden = true; $("broke").hidden = false;
  $("broke_wallet").textContent = wallet;
  clearInterval(waiting);
  waiting = setInterval(async () => { if ((await api("/status").catch(() => ({}))).open) $("dig_form").requestSubmit(); }, 5000);
}
$("dig").onclose = () => clearInterval(waiting);
$("nav_dig").onclick = () => {
  const mine = graves.find((g) => g.sig === status.grave);
  if (mine) { standBefore(mine); setView(false); return; }
  $("dig_form").hidden = false; $("broke").hidden = true; $("dig_error").hidden = true;
  $("dig").showModal();
};
$("dig_cancel").onclick = $("broke_close").onclick = () => $("dig").close();
$("broke_copy").onclick = async () => { await navigator.clipboard.writeText($("broke_wallet").textContent); $("broke_copy").textContent = t("addressCopied"); };
$("f_epitaph").oninput = () => { $("f_left").textContent = 280 - $("f_epitaph").value.length; };

$("dig_form").onsubmit = async (e) => {
  e.preventDefault();
  clearInterval(waiting); $("dig_form").hidden = false; $("broke").hidden = true;
  $("dig_submit").disabled = true; $("dig_submit").textContent = t("carving");
  $("dig_error").hidden = true;
  const out = await api("/bury", { name: $("f_name").value, country: $("f_country").value, epitaph: $("f_epitaph").value }).catch(() => ({}));
  $("dig_submit").disabled = false; $("dig_submit").textContent = t("carve");
  if (out.status === 402) { showBroke(out.wallet); return; }
  if (out.grave) localStorage.setItem("grave", status.grave = out.grave);
  if (out.status === 200) {
    pinned.push(out.grave); add([{ ...out.row, __txSignature: out.grave }]);
    $("hint").textContent = t("carvedHint");
    $("hint").classList.remove("gone");
  }
  const mine = graves.find((g) => g.sig === status.grave);
  if (out.status !== 200 && !mine) { $("dig_error").textContent = t("err" + out.status in TEXT.en ? "err" + out.status : "errNet"); $("dig_error").hidden = false; return; }
  $("dig").close(); showDig(); standBefore(mine); setView(false);
  $("hint").classList.toggle("gone", out.status !== 200);   // standBefore hides it
};

// ---- load ----
// The yard has no last page: the newest hundred stones are read first, and older
// ones a hundred at a time as the walker nears the bottom.
let cursor = "", reading = false;   // cursor is null once the oldest stone has been read
async function more() {
  if (reading || cursor === null || !status.table) return;
  reading = true;
  const res = await fetch(GATEWAY + "/table/" + status.table + "/rows?limit=100" + (cursor && "&before=" + cursor)).catch(() => ({}));
  if (res.ok) { const data = await res.json(); add(data.rows); cursor = data.nextCursor || null; }
  setTimeout(() => { reading = false; }, res.ok ? 0 : 5000);
  showDig(); if (!$("list").hidden) showList();
}
async function fetchStones(sigs) {
  if (!sigs.length) return;
  const res = await fetch(GATEWAY + "/table/" + status.table + "/slice?sigs=" + sigs.join(",")).catch(() => ({}));
  if (res.ok) add((await res.json()).rows);
}

async function load() {
  const [st, hide, off] = await Promise.all([api("/status"), fetch("hidden.json").then((r) => r.json()), api("/offerings")]);
  // the server knows this address's stone; the browser remembers it when the address changes
  status = { ...st, grave: st.grave || localStorage.getItem("grave") };
  if (!localStorage.getItem("lang") && BY_COUNTRY[st.country]) await setLang(BY_COUNTRY[st.country]);
  if (!$("f_country").value && COUNTRIES.includes(st.country)) $("f_country").value = st.country;   // a guess from the address, theirs to change
  hidden = hide; offerings = off.counts; given = new Set(off.mine);
  const linked = (new URLSearchParams(location.search).get("grave") || "").match(/^[1-9A-HJ-NP-Za-km-z]{80,90}$/)?.[0];
  // By the gate: the stones most visited lately, as the server ranks them. They do not fill it, so the newest stones stand there too.
  pinned = [...new Set([...off.hot, status.grave, linked].filter(Boolean))];
  await Promise.all([more(), fetchStones(pinned)]);
  showDig();
  if (graves.some((g) => g.sig === linked)) standBefore(graves.find((g) => g.sig === linked));
}

// ---- about: a strip of paper, with small pictures drawn between the lines ----
const ART = {
  alone(r) {      // one stone on a hill under the moon
    r(0, 0, 48, 24, "#1d182c"); r(36, 3, 5, 5, "#efe6c8"); r(38, 3, 3, 3, "#1d182c");
    for (const [x, y] of [[5, 4], [14, 2], [24, 6], [44, 11], [9, 10]]) r(x, y, 1, 1, "#b9b4a6");
    r(0, 20, 48, 4, "#3a5238"); r(10, 18, 28, 2, "#3a5238"); r(16, 17, 16, 1, "#3a5238");
    r(21, 9, 6, 9, "#b9b4a6"); r(22, 8, 4, 1, "#b9b4a6"); r(26, 10, 1, 8, "#8c8778"); r(22, 11, 3, 1, "#55516e"); r(22, 13, 3, 1, "#55516e");
  },
  coins(r) {      // a pile of money, going
    r(0, 0, 48, 24, "#efe6c8");
    for (let i = 0; i < 4; i++) { r(8, 18 - i * 3, 9, 2, "#e8a23c"); r(8, 20 - i * 3, 9, 1, "#a0621a"); }
    for (let i = 0; i < 2; i++) { r(20, 18 - i * 3, 9, 2, "#e8a23c"); r(20, 20 - i * 3, 9, 1, "#a0621a"); }
    for (let x = 32; x < 41; x += 2) r(x, 18, 1, 1, "#e8a23c");                 // the next pile is only an outline
    for (let x = 32; x < 41; x += 2) r(x, 20, 1, 1, "#a0621a");
    for (const [x, y] of [[36, 13], [39, 9], [43, 6], [45, 2]]) r(x, y, 1, 1, "#8c8778");   // and the last one is dust
    r(4, 21, 40, 1, "#8c8778");
  },
  chain(r) {      // a stone carved with three bars, linked both ways
    r(0, 0, 48, 24, "#efe6c8"); r(4, 21, 40, 1, "#8c8778");
    for (const x of [3, 9, 35, 41]) { r(x, 11, 5, 1, "#55516e"); r(x, 14, 5, 1, "#55516e"); r(x, 11, 1, 4, "#55516e"); r(x + 4, 11, 1, 4, "#55516e"); }
    for (const x of [7, 39]) r(x, 12, 3, 2, "#8c8778");
    r(16, 5, 16, 16, "#8e8aa6"); r(17, 4, 14, 1, "#8e8aa6"); r(30, 6, 2, 15, "#77738f"); r(15, 21, 18, 1, "#1d182c");
    r(20, 8, 9, 2, "#9945ff"); r(19, 12, 9, 2, "#5f8fe0"); r(20, 16, 9, 2, "#19c98a");
    r(19, 8, 1, 2, "#9945ff"); r(28, 12, 1, 2, "#5f8fe0"); r(19, 16, 1, 2, "#19c98a");
  },
  rocket(r) {     // the Earth cracks; the rocket is already on its way to Mars
    r(0, 0, 48, 24, "#1d182c");
    for (const [x, y] of [[3, 3], [12, 8], [22, 2], [30, 14], [18, 19], [45, 20], [27, 21]]) r(x, y, 1, 1, "#b9b4a6");
    r(3, 13, 10, 10, "#3f73c9"); r(4, 12, 8, 1, "#3f73c9"); r(2, 15, 1, 6, "#3f73c9"); r(13, 15, 1, 6, "#3f73c9");
    r(5, 14, 4, 3, "#3f8f5a"); r(9, 18, 3, 3, "#3f8f5a"); r(8, 12, 1, 4, "#1d182c"); r(7, 16, 1, 3, "#1d182c"); r(8, 19, 1, 4, "#1d182c");
    r(38, 2, 7, 7, "#c9553f"); r(39, 1, 5, 1, "#c9553f"); r(37, 3, 1, 5, "#c9553f"); r(45, 3, 1, 5, "#c9553f"); r(40, 4, 2, 2, "#a0432f");
    r(27, 8, 4, 3, "#efe6c8"); r(31, 7, 2, 2, "#efe6c8"); r(33, 6, 1, 1, "#c9553f"); r(28, 9, 1, 1, "#3f73c9");   // rocket, nose up and right
    r(25, 10, 2, 2, "#e8a23c"); r(23, 12, 2, 1, "#e8a23c"); r(21, 13, 1, 1, "#a0621a"); r(18, 15, 1, 1, "#8c8778");
  },
  jar(r) {        // a coin dropped in keeps the candle lit
    r(0, 0, 48, 24, "#efe6c8"); r(4, 21, 40, 1, "#8c8778");
    r(11, 10, 12, 11, "#b9b4a6"); r(12, 9, 10, 1, "#8c8778"); r(12, 11, 10, 9, "#dcd3b4"); r(13, 17, 8, 3, "#e8a23c"); r(13, 16, 3, 1, "#e8a23c"); r(18, 16, 2, 1, "#a0621a");
    r(15, 3, 4, 4, "#e8a23c"); r(16, 4, 2, 2, "#a0621a"); r(17, 8, 1, 1, "#8c8778");
    r(32, 12, 5, 9, "#efe6c8"); r(32, 12, 5, 1, "#b9b4a6"); r(36, 13, 1, 8, "#b9b4a6"); r(31, 20, 7, 1, "#8c8778"); r(34, 10, 1, 2, "#1d182c"); r(33, 6, 3, 4, "#e8a23c"); r(34, 5, 1, 1, "#e8a23c"); r(34, 8, 1, 2, "#efe6c8");
  },
};
for (const el of document.querySelectorAll(".art")) {
  const pen = el.getContext("2d");
  ART[el.dataset.art]((x, y, w, h, color) => { pen.fillStyle = color; pen.fillRect(x, y, w, h); });
}
$("nav_about").onclick = () => { $("about_wallet").textContent = status.wallet; $("about_copy").textContent = t("copyAddress"); $("about").showModal(); $("about").scrollTop = 0; };
$("about_close").onclick = () => $("about").close();
$("about_copy").onclick = async () => { await navigator.clipboard.writeText(status.wallet); $("about_copy").textContent = t("addressCopied"); };

// ---- music: "Slow melancholic theme (C64 style)" by skrjablin (CC0, opengameart.org), starts with the first tap ----
const music = Object.assign(new Audio(), { loop: true, volume: 0.5, preload: "none" });
// Browsers only let sound start from a tap, so the first tap anywhere starts it.
// Turning it off with the button is remembered, and then only the button turns it back on.
function play(on) {
  $("nav_music").setAttribute("aria-pressed", on);
  if (!music.src) music.src = "music.m4a";
  if (on) music.play(); else music.pause();
}
$("nav_music").onclick = () => { localStorage.setItem("music", music.paused ? "on" : "off"); play(music.paused); };
addEventListener("pointerdown", (e) => { if (music.paused && localStorage.getItem("music") !== "off" && !e.target.closest("#nav_music")) play(true); });

$("lang").onchange = () => { localStorage.setItem("lang", $("lang").value); setLang($("lang").value); };
$("lang").replaceChildren(...LANGS.map(([code, name]) => new Option(name, code)));
await setLang(localStorage.getItem("lang") || langFor(navigator.language));
requestAnimationFrame(frame);
load().catch((e) => { console.error(e); $("hint").textContent = t("loadFail"); });
