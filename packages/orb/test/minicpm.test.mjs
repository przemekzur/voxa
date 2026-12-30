import test from "node:test";
import assert from "node:assert/strict";
import { pickTools, UnitBuffer, base64FloatToInt16, MiniCpmSession } from "../src/js/minicpm.js";

test("offers only wanted tools, in order, within the size limit", () => {
  const d = [{ name: "b", description: "B" }, { name: "x", description: "no" }, { name: "a", description: "A" }, { name: "big", description: "", parameters: { type: "object", properties: { p: { description: "y".repeat(500) } } } }];
  assert.deepEqual(pickTools(d, ["a", "big", "b", "missing"], 300).map((t) => t.function.name), ["a", "b"]);
});
test("sends exact one-second units and silence when muted", () => {
  const got = []; const u = new UnitBuffer((x) => got.push(x));
  u.push(new Int16Array(10000).fill(16384)); u.push(new Int16Array(10000).fill(16384)); u.push(new Int16Array(12000).fill(16384), true);
  assert.equal(got.length, 2); assert.ok(got.every((x) => x.length === 16000)); assert.equal(got[0][0], 0.5); assert.equal(got[1][3999], 0.5); assert.equal(got[1][4000], 0);
});
test("decodes float audio to int16 with clamping", () => {
  assert.deepEqual([...base64FloatToInt16(Buffer.from(new Float32Array([0, 1, -2]).buffer).toString("base64"))], [0, 32767, -32767]);
});
test("runs a tool call through the bridge and returns the result", async () => {
  const sent = [], seen = [];
  const s = new MiniCpmSession({ toolBridge: { call: async (n, a) => ({ result: { n, a } }) }, on: { tool: (n, a, p) => seen.push(n + ":" + p) } });
  s._send = (o) => sent.push(o);
  await s._tool({ tool_call_id: "tc1", call: { name: "weather_now", arguments: { city: "Warsaw" } } });
  assert.deepEqual(seen, ["weather_now:running", "weather_now:done"]);
  assert.deepEqual(sent, [{ type: "tool_result", payload: { tool_call_id: "tc1", content: '{"n":"weather_now","a":{"city":"Warsaw"}}' } }]);
});

test("waits for the launcher and explains why the model cannot start", async () => {
  const real = globalThis.fetch, seen = [];
  const s = new MiniCpmSession({ on: { status: (x, d) => d && seen.push(d) } }); s.active = true;
  const answer = (...list) => { globalThis.fetch = async () => { const x = list.length > 1 ? list.shift() : list[0]; if (x instanceof Error) throw x; return { json: async () => x }; }; };
  try {
    answer({ state: "starting", seconds: 2 }, { state: "ready" });
    await s._ensureModel(); assert.deepEqual(seen, ["Starting the local model, 2 s"]);
    answer({ state: "low_memory", why: "Not enough free memory: 0.8 GB free, 3.1 GB needed." });
    await assert.rejects(s._ensureModel(), /0.8 GB free/);
    answer({ state: "in_use" }); await assert.rejects(s._ensureModel(), /busy in another window/);
    answer(new Error("refused")); await s._ensureModel(); assert.equal(s._launcher, false); // no launcher: go on to the server
  } finally { globalThis.fetch = real; }
});

test("a failed start keeps its reason: stop() does not announce a second close", async () => {
  const real = globalThis.fetch, seen = [];
  globalThis.fetch = async () => ({ json: async () => ({ state: "low_memory", why: "Not enough free memory" }) });
  try {
    const s = new MiniCpmSession({ on: { status: (x) => x && seen.push(x) } });
    await assert.rejects(s.start(), /Not enough free memory/);
    s.stop();
    assert.ok(!seen.includes("offline"));
    s.active = true; s.stop(); assert.equal(seen.at(-1), "offline");
  } finally { globalThis.fetch = real; }
});

test("falls back to the default microphone when the saved one is gone", async () => {
  const { MicCapture } = await import("../src/js/audio.js");
  const asked = [], node = { connect() {}, disconnect() {} }, nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: { getUserMedia: async ({ audio }) => { asked.push(audio.deviceId?.exact ?? "default"); if (audio.deviceId) throw Object.assign(new Error(""), { name: "OverconstrainedError" }); return { getTracks: () => [] }; } } } });
  globalThis.window = { AudioContext: class { createMediaStreamSource() { return node; } createScriptProcessor() { return node; } close() {} } };
  try { const m = new MicCapture({ deviceId: "old" }); await m.start(); assert.deepEqual(asked, ["old", "default"]); assert.equal(m.usedFallback, true); m.stop(); }
  finally { Object.defineProperty(globalThis, "navigator", nav); delete globalThis.window; }
});
