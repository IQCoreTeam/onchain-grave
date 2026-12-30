// onchain-grave: carves one epitaph per IP address onto Solana, paid for by
// the gravedigger's wallet, and counts what visitors leave at each grave. Graves are
// read straight from the chain through the gateway; this server only writes.
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const MIN_BALANCE = Number(process.env.MIN_BALANCE) || 3_000_000; // below this the yard is closed and asks for donations
const DAILY_MAX = Number(process.env.DAILY_MAX) || 300;           // burials per 24 h, the most the wallet can lose in a day
const OFFER_MAX = 300;                                              // offerings one address may leave in all, so nobody can fill the table with made-up graves
const DAY_MS = 24 * 3600 * 1000;
const HOT = 8, HALF_LIFE_S = 2 * 24 * 3600;                         // the gate shows the 8 stones most visited lately; a visit counts half as much after two days
const SIG = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/;
const KINDS = ["flower", "incense", "soju"];
const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, max);

// `chain` is { wallet, table, balance(), bury(row) }; tests pass a fake one.
export function createApp({ dataDir, chain }) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(dataDir + "/grave.sqlite");
  db.exec("PRAGMA journal_mode = WAL");
  // sig is NULL while the carving is in flight, so a second request from the
  // same address cannot start another one.
  db.exec("CREATE TABLE IF NOT EXISTS graves (ip TEXT PRIMARY KEY, sig TEXT, created_at INTEGER NOT NULL) WITHOUT ROWID");
  db.exec("DELETE FROM graves WHERE sig IS NULL");   // a carving cut short by a restart must not lock its address out
  db.exec("CREATE TABLE IF NOT EXISTS offerings (grave TEXT NOT NULL, ip TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (grave, ip, kind)) WITHOUT ROWID");
  if (!db.prepare("SELECT 1 FROM pragma_table_info('offerings') WHERE name = 'at'").get()) {   // offerings left before visits were timed count as left now
    db.exec("ALTER TABLE offerings ADD COLUMN at INTEGER NOT NULL DEFAULT 0");
    db.prepare("UPDATE offerings SET at = ?").run(Math.floor(Date.now() / 1000));
  }

  // Addresses are stored only as salted hashes; the salt lives beside the database.
  const saltPath = dataDir + "/ip.salt";
  if (!existsSync(saltPath)) writeFileSync(saltPath, randomBytes(32), { mode: 0o600 });
  const salt = readFileSync(saltPath);
  const hashIp = (ip) => createHash("sha256").update(salt).update(ip).digest("hex");

  const graveOf = db.prepare("SELECT sig FROM graves WHERE ip = ?");
  const reserve = db.prepare("INSERT OR IGNORE INTO graves (ip, created_at) VALUES (?, ?)");
  const settle = db.prepare("UPDATE graves SET sig = ? WHERE ip = ?");
  const release = db.prepare("DELETE FROM graves WHERE ip = ? AND sig IS NULL");
  const recent = db.prepare("SELECT COUNT(*) AS n FROM graves WHERE created_at > ?");
  const offer = db.prepare("INSERT OR IGNORE INTO offerings (grave, ip, kind, at) VALUES (?, ?, ?, ?)");
  const offered = db.prepare("SELECT COUNT(*) AS n FROM offerings WHERE grave = ? AND kind = ?");
  const offeredTotal = db.prepare("SELECT COUNT(*) AS n FROM offerings WHERE ip = ?");
  const allOffered = db.prepare("SELECT grave, kind, COUNT(*) AS n FROM offerings GROUP BY grave, kind");
  // Each visit fades with age, so a stone visited this week stands ahead of one visited more, long ago.
  const hot = db.prepare("SELECT grave FROM offerings GROUP BY grave ORDER BY SUM(exp((at - ?) * ln(2) / ?)) DESC, COUNT(*) DESC, grave LIMIT ?");
  const offeredBy = db.prepare("SELECT grave, kind FROM offerings WHERE ip = ?");

  // The balance is asked of the RPC at most once every few seconds, however often visitors ask us.
  let balanceAt = -Infinity, lastBalance = 0;
  async function balanceNow(now) {
    if (now - balanceAt > 4000) { lastBalance = await chain.balance(); balanceAt = now; }
    return lastBalance;
  }

  // { status, body } for one request. `now` is passed in so tests own the clock;
  // `country` is the visitor's, as the proxy reports it, and only picks a language.
  return async function handle(method, url, body, ip, now, country = "") {
    const path = url.pathname, who = hashIp(ip);

    if (method === "GET" && path === "/status") {
      const balance = await balanceNow(now);
      return { status: 200, body: { wallet: chain.wallet, table: chain.table, balance, open: balance >= MIN_BALANCE, country, grave: graveOf.get(who)?.sig ?? null } };
    }

    if (method === "POST" && path === "/bury") {
      const row = { name: clean(body.name, 40), country: clean(body.country, 2).toUpperCase(), epitaph: clean(body.epitaph, 280), at: Math.floor(now / 1000) };
      if (!row.epitaph) return { status: 400, body: { error: "Write an epitaph first." } };
      if (row.country && !/^[A-Z]{2}$/.test(row.country)) return { status: 400, body: { error: "Pick a country from the list." } };
      if (await balanceNow(now) < MIN_BALANCE) return { status: 402, body: { error: "The gravedigger is out of SOL.", wallet: chain.wallet } };
      if (recent.get(now - DAY_MS).n >= DAILY_MAX) return { status: 429, body: { error: "The yard is full for today. Come back tomorrow." } };
      if (!reserve.run(who, now).changes) return { status: 409, body: { error: "This address already has a grave here.", grave: graveOf.get(who).sig } };
      try {
        const sig = await chain.bury(row);
        settle.run(sig, who);
        return { status: 200, body: { grave: sig, row } };
      } catch (e) {
        release.run(who);
        console.error("bury failed:", e);
        return { status: 503, body: { error: "The carving did not land. Nothing was written, try again." } };
      }
    }

    // one of each kind per address per grave
    if (method === "POST" && path === "/offer") {
      const grave = String(body.grave), kind = String(body.kind);
      if (!SIG.test(grave) || !KINDS.includes(kind)) return { status: 400, body: { error: "bad offering" } };
      if (offeredTotal.get(who).n >= OFFER_MAX) return { status: 429, body: { error: "That is enough offerings from one visitor." } };
      offer.run(grave, who, kind, Math.floor(now / 1000));
      return { status: 200, body: { grave, kind, count: offered.get(grave, kind).n } };
    }

    // every grave that has been left something, the ones to stand by the gate, and what this address left ("grave:kind")
    if (method === "GET" && path === "/offerings") {
      const counts = {};
      for (const r of allOffered.all()) (counts[r.grave] ||= {})[r.kind] = r.n;
      return { status: 200, body: { counts, hot: hot.all(Math.floor(now / 1000), HALF_LIFE_S, HOT).map((r) => r.grave), mine: offeredBy.all(who).map((r) => r.grave + ":" + r.kind) } };
    }
    return { status: 404, body: { error: "not found" } };
  };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { openChain } = await import("./chain.mjs");
  const dataDir = process.env.DATA_DIR || "./data";
  mkdirSync(dataDir, { recursive: true });
  const chain = openChain({ dataDir, rpc: process.env.RPC || "https://api.devnet.solana.com", gateway: process.env.GATEWAY || "https://dev-gateway.iqlabs.dev" });
  const handle = createApp({ dataDir, chain });
  const origins = (process.env.CORS_ORIGIN || "").split(",");
  const allowed = (origin) => origins.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || "");

  createServer(async (req, res) => {
    const origin = req.headers.origin;
    const headers = { "Content-Type": "application/json", "Vary": "Origin", "Cache-Control": "no-store" };
    if (allowed(origin)) Object.assign(headers, { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "GET, POST" });
    if (req.method === "OPTIONS") { res.writeHead(204, headers).end(); return; }
    // Behind Cloudflare and Caddy the socket is always the proxy, so the
    // visitor's address comes from the header Cloudflare sets.
    const ip = req.headers["cf-connecting-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress;
    let out;
    try {
      let raw = "";
      for await (const chunk of req) { raw += chunk; if (raw.length > 4096) throw new Error("too large"); }
      out = await handle(req.method, new URL(req.url, "http://x"), raw ? JSON.parse(raw) : {}, ip, Date.now(), req.headers["cf-ipcountry"]);
    } catch (e) { out = { status: 400, body: { error: "bad request" } }; }
    res.writeHead(out.status, headers).end(JSON.stringify(out.body));
  }).listen(Number(process.env.PORT) || 8791, () => console.log("onchain-grave listening, wallet " + chain.wallet + ", table " + chain.table));
}
