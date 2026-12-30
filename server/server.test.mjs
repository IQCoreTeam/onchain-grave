import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { createApp } from "./server.mjs";

const SIG_A = "5".repeat(88), SIG_B = "4".repeat(88);
function app(over = {}) {
  const chain = { wallet: "W", table: "T", lamports: 1e9, fail: false, next: SIG_A, buried: [],
    balance: async () => chain.lamports,
    bury: async (row) => { if (chain.fail) throw new Error("rpc"); chain.buried.push(row); return chain.next; }, ...over };
  const handle = createApp({ dataDir: mkdtempSync(tmpdir() + "/grave-"), chain });
  const call = (method, path, body = {}, ip = "1.1.1.1", now = 1_700_000_000_000) => handle(method, new URL(path, "http://x"), body, ip, now);
  return { chain, call };
}

test("one grave per address", async () => {
  const { chain, call } = app();
  const first = await call("POST", "/bury", { name: " Zo ", country: "kr", epitaph: "brb" });
  assert.equal(first.status, 200);
  assert.deepEqual(chain.buried[0], { name: "Zo", country: "KR", epitaph: "brb", at: 1_700_000_000 });
  const again = await call("POST", "/bury", { epitaph: "second" });
  assert.equal(again.status, 409);
  assert.equal(again.body.grave, SIG_A);
  assert.equal((await call("GET", "/status")).body.grave, SIG_A);
  chain.next = SIG_B;
  assert.equal((await call("POST", "/bury", { epitaph: "other" }, "2.2.2.2")).status, 200);
});

test("a failed carving frees the address", async () => {
  const { chain, call } = app();
  chain.fail = true;
  assert.equal((await call("POST", "/bury", { epitaph: "x" })).status, 503);
  chain.fail = false;
  assert.equal((await call("POST", "/bury", { epitaph: "x" })).status, 200);
});

test("closed when the wallet is empty", async () => {
  const { chain, call } = app();
  chain.lamports = 1000;
  const out = await call("POST", "/bury", { epitaph: "x" });
  assert.equal(out.status, 402);
  assert.equal(out.body.wallet, "W");
  assert.equal((await call("GET", "/status")).body.open, false);
  assert.equal(chain.buried.length, 0);
});

test("rejects an empty epitaph and a made-up country", async () => {
  const { call } = app();
  assert.equal((await call("POST", "/bury", { epitaph: "  " })).status, 400);
  assert.equal((await call("POST", "/bury", { epitaph: "x", country: "1!" })).status, 400);
});

test("one of each offering per address per grave", async () => {
  const { call } = app();
  await call("POST", "/offer", { grave: SIG_A, kind: "flower" });
  await call("POST", "/offer", { grave: SIG_A, kind: "flower" });
  assert.equal((await call("POST", "/offer", { grave: SIG_A, kind: "flower" }, "2.2.2.2")).body.count, 2);
  await call("POST", "/offer", { grave: SIG_B, kind: "soju" }, "2.2.2.2");
  assert.equal((await call("POST", "/offer", { grave: SIG_A, kind: "cash" })).status, 400);
  const out = await call("GET", "/offerings", {}, "2.2.2.2");
  assert.deepEqual(out.body, { counts: { [SIG_A]: { flower: 2 }, [SIG_B]: { soju: 1 } }, hot: [SIG_A, SIG_B], mine: [SIG_B + ":soju", SIG_A + ":flower"] });
});

test("an address cannot leave offerings without end", async () => {
  const dataDir = mkdtempSync(tmpdir() + "/grave-");
  const handle = createApp({ dataDir, chain: { wallet: "w", table: "t", balance: async () => 1e9, bury: async () => "x" } });
  const sigOf = (i) => "F" + String(1000 + i).replaceAll("0", "a") + "z".repeat(83);
  let last;
  for (let i = 0; i < 101; i++) for (const kind of ["flower", "incense", "soju"]) last = await handle("POST", new URL("http://x/offer"), { grave: sigOf(i), kind }, "9.9.9.9", 0);
  assert.equal(last.status, 429);
  assert.equal((await handle("POST", new URL("http://x/offer"), { grave: sigOf(0), kind: "flower" }, "8.8.8.8", 0)).status, 200);
});

test("a stone visited lately stands ahead of one visited more, long ago", async () => {
  const { call } = app();
  const day = 24 * 3600 * 1000, start = 1_700_000_000_000;
  for (const ip of ["1.1.1.1", "2.2.2.2", "3.3.3.3"]) await call("POST", "/offer", { grave: SIG_A, kind: "flower" }, ip, start);
  await call("POST", "/offer", { grave: SIG_B, kind: "flower" }, "1.1.1.1", start);
  assert.deepEqual((await call("GET", "/offerings", {}, "9.9.9.9", start)).body.hot, [SIG_A, SIG_B]);
  await call("POST", "/offer", { grave: SIG_B, kind: "soju" }, "1.1.1.1", start + 6 * day);
  assert.deepEqual((await call("GET", "/offerings", {}, "9.9.9.9", start + 6 * day)).body.hot, [SIG_B, SIG_A]);
});
