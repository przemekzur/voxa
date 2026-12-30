// MiniCPM-o 5.5 provider — browser → a local llama.cpp-omni server over WebSocket.
//
// Open mic, fully local, no key. The model listens while it speaks, so barge-in
// is its own decision: we stream one second of 16 kHz audio at a time, without
// gaps (silence when muted), and it answers with text, speech and tool calls.
//
// A launcher that loads the model on demand is optional (POST /engine/start on
// launcherUrl). Without one, start llama-omni-server yourself.
//
// Limits to know about:
//   - English and Chinese speech only (other languages are written correctly but
//     spoken unintelligibly).
//   - The context is small, so a short list of tools is offered directly and all
//     others through find_tools / use_tool. voice.minicpmTools in
//     voxa-config.json changes the direct list; voice.minicpmNoConfirm lists
//     tools that may change things without asking first.
//   - The server sends no transcript of what the user said.

import { MicCapture, PcmPlayer, rms } from "./audio.js";
import { buildIndex, searchTools, describeTool, changesThings, FIND_TOOL, USE_TOOL } from "./tool-search.mjs";

const DEFAULT_URL = "ws://127.0.0.1:19095/backend";
const LAUNCHER_URL = "http://127.0.0.1:19096"; // loads the model on demand and keeps the live log
const START_TIMEOUT_MS = 60000;
const SLOW_TOOL_MS = 1500;       // after this the model gets "still running" and the result follows
const RELEASE_MS = 8000;         // the server needs a moment to let go of the last conversation
const UNIT = 16000;              // samples per step: one second at 16 kHz
const MAX_TOOL_CHARS = 6000;     // about 1,500 tokens of an 8K context
const MAX_PROMPT_CHARS = 4000;
const MAX_RESULT_CHARS = 1500;
// Read-only or harmless by default, and only what people ask for out loud. A listed
// tool that is merely close to the question gets called instead of find_tools, so a
// wrong entry here costs more than a missing one.
export const DEFAULT_TOOLS = [
  "set_timer", "list_timers", "cancel_timer", "weather_now", "list_focus_candidates",
  "vibeplay_vibe", "spotify_play", "brain_query", "memory_search", "wiki_summary",
];

// Pick the offered tools: wanted names only, in that order, within the size limit.
export function pickTools(declarations, wanted = DEFAULT_TOOLS, maxChars = MAX_TOOL_CHARS) {
  const byName = new Map();
  for (const d of declarations || []) if (d?.name && !byName.has(d.name)) byName.set(d.name, d);
  const out = [];
  let used = 0;
  for (const name of wanted) {
    const d = byName.get(name);
    if (!d) continue;
    const t = { type: "function", function: {
      name,
      description: String(d.description || "").slice(0, 200),
      parameters: d.parameters || { type: "object", properties: {} },
    } };
    const size = JSON.stringify(t).length;
    if (used + size > maxChars) continue;
    used += size;
    out.push(t);
  }
  return out;
}

// Collects int16 mic frames and hands out exact one-second float32 units.
export class UnitBuffer {
  constructor(onUnit) { this.onUnit = onUnit; this.unit = new Float32Array(UNIT); this.n = 0; }
  push(int16, muted = false) {
    for (let i = 0; i < int16.length; i++) {
      this.unit[this.n++] = muted ? 0 : int16[i] / 0x8000;
      if (this.n === UNIT) { this.onUnit(this.unit); this.unit = new Float32Array(UNIT); this.n = 0; }
    }
  }
}

// The server knows only the tools it was given. A call to any other tool, or with
// an argument it did not expect, arrives without `call` but with the raw text.
export function parseRawCall(text) {
  const name = /<function\s+name="([^"]+)"/.exec(text || "")?.[1];
  if (!name) return null;
  const args = {};
  for (const m of text.matchAll(/<param\s+name="([^"]+)"\s*(?:\/>|>([\s\S]*?)<\/param>)/g)) {
    const body = String(m[2] ?? ""), cdata = /^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/.exec(body);
    args[m[1]] = cdata ? cdata[1] : body.replace(/&(lt|gt|quot|apos|amp);/g, (_, e) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[e]);
  }
  return { name, arguments: args };
}

// Raw arguments are all text: give them the types the tool declares.
export function typeArgs(args, tool) {
  const props = tool?.parameters?.properties || {}, out = {};
  for (const [k, v] of Object.entries(args || {})) {
    const type = props[k]?.type;
    if (typeof v !== "string" || !type || type === "string") { out[k] = v; continue; }
    if (type === "number" || type === "integer") { const n = Number(v); out[k] = v.trim() && Number.isFinite(n) ? n : v; }
    else if (type === "boolean") out[k] = /^(true|yes|1)$/i.test(v.trim());
    else { try { out[k] = JSON.parse(v); } catch { out[k] = v; } }
  }
  return out;
}

const toolGuide = (n) =>
  `TOOLS: You can use all ${n} of Voxa's tools, not only the ones listed below. Use a listed tool only if it does exactly what the user asked. Otherwise call find_tools with ` +
  "what you need, then use_tool with a name it returned. If you already know a tool's name, call use_tool with it right away. " +
  "Never say that you don't have a tool or no direct control unless find_tools found nothing: just search. After a tool answers, tell the user the result. " +
  "Until it answers you know nothing: never guess or invent a result, say only that you are checking.";
// Its own past refusals would teach the model to refuse again.
const withoutRefusals = (s) => s.replace(/^[^\n:]{1,30}: [^\n]*\b(don't|do not|can't|cannot) (have|find|access)\b[^\n]*\btools?\b[^\n]*\n?/gim, "");

function toBase64(f32) {
  const b = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function base64FloatToInt16(b64) {
  const bin = atob(b64), n = bin.length >> 2, b = new Uint8Array(n * 4);
  for (let i = 0; i < b.length; i++) b[i] = bin.charCodeAt(i);
  const f = new Float32Array(b.buffer), out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.max(-1, Math.min(1, f[i])) * 0x7fff;
  return out;
}

export class MiniCpmSession {
  constructor({ url, launcherUrl, tools, noConfirm, systemInstruction, toolBridge, localTools, muted, micDeviceId, audio, on } = {}) {
    this.on = Object.assign(
      { status: () => {}, userText: () => {}, assistantText: () => {}, error: () => {}, tool: () => {}, play: () => {} },
      on || {}
    );
    this.url = url || DEFAULT_URL;
    this.launcherUrl = launcherUrl || LAUNCHER_URL;
    this.noConfirm = new Set(Array.isArray(noConfirm) ? noConfirm : []);
    this.wanted = Array.isArray(tools) && tools.length ? tools : DEFAULT_TOOLS;
    this.systemInstruction = String(systemInstruction || "You are Voxa, a concise desktop voice assistant.");
    this.toolBridge = toolBridge || null;
    this.localTools = (Array.isArray(localTools) ? localTools : []).filter((t) => t && t.name && typeof t.handler === "function");
    this._local = new Map(this.localTools.map((t) => [t.name, t]));
    this.muted = !!muted;            // text-only replies
    this.micDeviceId = micDeviceId || null;
    this.audio = audio || {};
    this.provider = "minicpm"; this.mode = "open-mic";
    this.ws = null; this.mic = null; this.active = false; this.ready = false;
    this.player = new PcmPlayer(24000);
    this._micMuted = false; this._pending = null; this._names = new Map(); this._running = 0; this._spoke = false; this._fresh = true; this._hold = false; this._text = ""; this._id = 0; this._idle = null;
    this._units = new UnitBuffer((u) => this._sendUnit(u));
  }

  async start() {
    if (this.active) return;
    this.active = true;
    this.on.status("connecting", "Checking the local model");
    try { await this._ensureModel(); }
    catch (e) { this.active = false; this._log("failed: " + e.message); throw e; }
    if (!this.active) return; // tapped again while it was loading
    this.on.status("connecting", "Loading the model, about 10 s");
    let decls = this.localTools;
    if (this.toolBridge) {
      try { decls = [...decls, ...(await this.toolBridge.load())]; }
      catch (e) { this.on.error("Tool bridge unavailable: " + (e?.message || e)); }
    }
    this._index = buildIndex(decls);
    const tools = [...pickTools(decls, this.wanted), ...[FIND_TOOL, USE_TOOL].map((t) => ({ type: "function", function: t }))];
    await new Promise((resolve, reject) => {
      let settled = false; // once connected, a later close is not a failed start
      const fail = (m) => { if (settled) return; settled = true; this.active = false; this._log("failed: " + m); reject(new Error(m)); };
      try { this.ws = new WebSocket(this.url); } catch (e) { return fail("Local model: " + (e?.message || e)); }
      this.ws.onopen = () => this._send({ type: "session.init", payload: {
        mode: "full_duplex", fc_duplex: true, input_mode: "audio", generate_audio: true,
        // A tool call is written silently. Spreading it over a few seconds keeps the voice smooth.
        config: { unit_policy: { non_spoken_budgets_while_listening: [8], non_spoken_budgets_while_speaking: [4] } },
        system: { segments: [{ kind: "text", type: "text", text: toolGuide(decls.length) + "\n\n" + withoutRefusals(this.systemInstruction).slice(0, MAX_PROMPT_CHARS) }], tools },
      } });
      this.ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch { return; }
        if (m.type === "session.created") { this.ready = true; settled = true; this._log(`connected, ${tools.length} direct tools, ${decls.length} searchable`); resolve(); }
        else if (m.type === "session.closed" && !this.ready) fail("Local model refused the session: " + (m.reason || "unknown"));
        else this._event(m);
      };
      this.ws.onclose = () => {
        if (!settled) return fail("The local model is not running. Start it, then tap again.");
        if (this.active) { this._log("the model stopped during the conversation"); this.stop(false); this.on.status("offline", "the local model stopped. The PC may be out of memory"); }
      };
    });
    this.mic = new MicCapture({
      ...this.audio, deviceId: this.micDeviceId,
      onFrame: (pcm) => { if (!this._micMuted && rms(pcm) > 600) this._heard(); this._units.push(pcm, this._micMuted); },
      onLevel: (l) => this.on.status(undefined, undefined, this._micMuted ? 0 : l),
    });
    try { await this.mic.start(); } catch (e) { this._log("microphone failed: " + (e?.name || "") + " " + (e?.message || "")); this.stop(false); throw new Error("Microphone problem: " + (e?.name === "NotAllowedError" ? "Voxa is not allowed to use it. Check Windows privacy settings." : e?.message || e?.name || e)); }
    this._log("listening" + (this.mic.usedFallback ? " on the default microphone (the saved one is gone)" : ""));
    this.on.status("listening");
  }

  // Ask the launcher to load the model, and wait until it answers. Every reason
  // for not starting (no memory, in use, launcher off) becomes a plain message.
  async _ensureModel() {
    const until = Date.now() + START_TIMEOUT_MS, freeBy = Date.now() + RELEASE_MS;
    while (this.active) {
      let s;
      try { s = await (await fetch(this.launcherUrl + "/engine/start", { method: "POST", body: "{}" })).json(); }
      catch { this._launcher = false; return; } // the launcher is optional: try the server itself
      this._launcher = true;
      if (s.state === "ready") return;
      if (s.state === "in_use" && Date.now() < freeBy) { await new Promise((r) => setTimeout(r, 500)); continue; }
      if (s.state === "in_use") throw new Error("The local model is busy in another window. Stop that conversation first.");
      if (s.state !== "starting") throw new Error(s.why || "The local model did not start.");
      if (Date.now() > until) throw new Error("The local model took too long to start.");
      this.on.status("connecting", `Starting the local model, ${s.seconds || 0} s`);
      await new Promise((r) => setTimeout(r, 700));
    }
  }

  // Technical events only, never what was said.
  _log(m) { if (this._launcher === false) return; try { fetch(this.launcherUrl + "/log", { method: "POST", body: JSON.stringify({ m }) }).catch(() => {}); } catch {} }

  _send(o) { if (this.ws?.readyState !== WebSocket.OPEN) return false; this.ws.send(JSON.stringify(o)); return true; }
  _sendUnit(u) { if (this.ready) this._send({ type: "input.append", input: { input_id: "u" + this._id++, audio: toBase64(u) } }); }

  _event(m) {
    switch (m.type) {
      case "response.spoken.delta": {
        const t = (m.steps || []).map((s) => s.text || "").join("");
        // "Let me check" may be said while a tool runs. A second sentence before the
        // result is a guess, so it is not played.
        if (this._fresh && (t || m.audio)) { this._fresh = false; this._hold = this._running > 0 && this._spoke; if (this._hold) this._log("held back a guess"); }
        if (this._hold) break;
        if (t) { this._text += t; this.on.assistantText(this._text.trim()); }
        if (typeof m.audio === "string" && !this.muted) {
          this.player.enqueue(base64FloatToInt16(m.audio));
          clearTimeout(this._idle); this._idle = null;
          this.on.status("speaking");
        }
        break;
      }
      case "response.spoken.end":
        if (m.reason === "listen" || m.reason === "turn_eos") { if (!this._fresh && this._running) this._spoke = true; this._fresh = true; this._hold = false; this._asked(this._text); this._text = ""; this._whenQuiet(); }
        break;
      case "response.tool_call.done": this._tool(m); break;
      case "session.closed":
        if (this.active) { this.stop(false); this.on.status("offline", m.reason || ""); }
        break;
    }
  }

  // The last second of speech is still playing when the model goes back to listening.
  _whenQuiet() {
    if (this._idle) return;
    const check = () => {
      this._idle = null;
      if (!this.active) return;
      if (this.player.playing) { this._idle = setTimeout(check, 100); return; }
      this.player.firstFrame = true;
      this.on.status("listening");
    };
    this._idle = setTimeout(check, 50);
  }

  async _tool(m) {
    let { name, arguments: args = {} } = m.call || parseRawCall(m.full_text) || {};
    let out;
    if (!name) { this._log("unreadable tool call: " + (m.error || "")); return this._reply(m, { error: "That tool call could not be read. Try again with find_tools." }); }
    if (name === "find_tools") {
      const found = searchTools(this._index, args.query).map(describeTool);
      this._log(`find_tools -> ${found.map((t) => t.name).join(", ") || "nothing"}`);
      return this._reply(m, found.length ? { tools: found } : { error: "No tool fits. Say that you cannot do it." });
    }
    if (name === "use_tool") {
      const { name: wanted, arguments: inner = {}, ...loose } = args; // some calls put the arguments beside the name
      name = String(wanted || ""); args = inner;
      if (typeof args === "string") { try { args = JSON.parse(args || "{}"); } catch { return this._reply(m, { error: "arguments must be a JSON object" }); } }
      args = { ...loose, ...args };
    }
    const known = this._index?.docs.find((d) => d.tool.name === name)?.tool;
    if (!known) {
      const near = searchTools(this._index || { docs: [] }, name).map(describeTool);
      this._log(`no tool ${name}, offered ${near.map((t) => t.name).join(", ") || "nothing"}`);
      return this._reply(m, { error: `There is no tool called ${name}.`, ...(near.length ? { closest: near, next: "Call use_tool with one of these if it fits." } : {}) });
    }
    args = typeArgs(args, known);
    // Say what is missing before the operator is asked to approve a call that would fail.
    const missing = (known.parameters?.required || []).filter((k) => args[k] === undefined || args[k] === "");
    if (missing.length) {
      this._log(`tool ${name}: missing ${missing.join(", ")}`);
      return this._reply(m, { error: `Not run. Missing: ${missing.join(", ")}.`, next: this._howToFill(missing) });
    }
    const local = this._local.get(name);
    const ask = this._needsYes(name, args, !!local);
    if (ask) { this.on.tool(name, args, "running"); this.on.tool(name, args, "error", "waiting for your yes"); return this._reply(m, { needs_confirmation: ask }); }
    this.on.tool(name, args, "running");
    if (local) { try { out = { result: await local.handler(args) }; } catch (e) { out = { error: String(e?.message || e) }; } }
    else if (this.toolBridge) {
      // Left without a reply, the model invents one. So a slow tool answers "still
      // running" at once, and its result follows as an event.
      const slow = setTimeout(() => { this._reply(m, { status: "still running", note: "There is no result yet. Say only that you are waiting for it. It arrives by itself: do not call the tool again." }); m = { ...m, late: name }; }, SLOW_TOOL_MS);
      if (!this._running++) this._spoke = false;
      try { out = await this.toolBridge.call(name, args); } finally { clearTimeout(slow); this._running--; }
    }
    else out = { error: "no tool bridge" };
    if (!out.error && typeof out.result === "string") {
      let d; try { d = JSON.parse(out.result); } catch {}
      if (d?.play) { try { this.on.play(d.play); } catch (e) { this.on.error("play: " + (e?.message || e)); } out = { result: d.speak || "Done." }; }
    }
    if (out.image) out = { result: "This model cannot view pictures in a voice session." };
    this.on.tool(name, args, out.error ? "error" : "done", out.error || out.result);
    this._log(`tool ${name}: ${out.error ? "error" : "done"}`);
    if (!out.error) out = { ...out, result: this._shorten(out.result) };
    this._reply(m, out.error ? { error: out.error } : out.result);
  }

  // People know names, not ids: point the model at the tool that lists them.
  _howToFill(missing) {
    const has = (n) => this._index?.docs.some((d) => d.tool.name === n);
    return missing.map((k) => {
      if (!/id$/i.test(k)) return `${k}: write it yourself from what the user said.`;
      const list = `list_${k.replace(/_?id$/i, "").replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase()}s`;
      return `${k}: never ask the user for an id. Call ${has(list) ? `use_tool with ${list}` : "find_tools for a list"} now, then ask which one by name if it is not clear.`;
    }).join(" ");
  }

  // Only a spoken question counts as asking, and each new question needs a new answer:
  // a "yes" said before the question must not approve what it turns out to be.
  _asked(text) { if (this._pending && /\?/.test(text || "")) { this._pending.asked = true; this._pending.answered = false; } }

  // The operator spoke. It answers a waiting question only if that question was
  // already said and Voxa's own voice is not what the microphone picks up.
  _heard() { if (this._pending?.asked && !this.player.playing) this._pending.answered = true; }

  // Remote tools that change something run only after the operator was asked and
  // then said something. The same call twice in a row is not a yes. The model may
  // speak again ("Got it") between the answer and the call.
  _needsYes(name, args, isLocal) {
    if (isLocal || this.noConfirm.has(name) || !changesThings(name)) return "";
    const key = name + JSON.stringify(args), p = this._pending;
    if (p?.key === key && p.answered && Date.now() - p.at < 60000) { this._pending = null; return ""; }
    if (p?.key !== key || Date.now() - p.at >= 60000) this._pending = { key, at: Date.now() };
    // Say names, never ids: a wrong project must be audible before the yes.
    const what = Object.values(args || {}).filter((v) => ["string", "number"].includes(typeof v)).map((v) => this._names.get(String(v)) || v)
      .filter((v) => !/^[0-9a-f-]{20,}$/i.test(v)).join(", ").slice(0, 100);
    return `Not done yet. Ask the user out loud: "Shall I run ${name.replace(/_/g, " ")}${what ? `, ${what}` : ""}?" Wait for the answer. Only after a clear yes, make the same call again.`;
  }

  // Long lists of records are cut to names and ids, so the last one fits too.
  _shorten(result) {
    let rows = result;
    if (typeof rows === "string") { try { rows = JSON.parse(rows); } catch { return result; } }
    if (!Array.isArray(rows) || !rows.length || !rows.every((r) => r && typeof r === "object" && (r.name || r.title))) return result;
    for (const r of rows) if (r.id) this._names.set(String(r.id), String(r.name || r.title));
    const text = typeof result === "string" ? result : JSON.stringify(result);
    return text.length <= MAX_RESULT_CHARS ? result : rows.map((r) => [r.name || r.title, r.status, r.id && `id ${r.id}`].filter(Boolean).join(", ")).join("\n");
  }

  _reply(m, body) {
    const content = (typeof body === "string" ? body : JSON.stringify(body ?? "Done.")).slice(0, MAX_RESULT_CHARS);
    if (m.late) return this.sendEvent(`Result of ${m.late}, tell the user now: ${content}`);
    this._send({ type: "tool_result", payload: { tool_call_id: m.tool_call_id, content } });
  }

  stop(announce = true) {
    const was = this.active; // a start that failed has already given its reason
    this.active = false; this.ready = false;
    clearTimeout(this._idle); this._idle = null;
    try { this.mic?.stop(); } catch {}
    try { this.player.stop(); } catch {}
    this._send({ type: "session.close" });
    try { this.ws?.close(); } catch {}
    this.ws = null; this.mic = null;
    if (announce && was) this.on.status("offline");
  }

  // Text and proactive events reach the model as an event, not as speech.
  sendText(text) { if (!text) return; this.on.userText(text); this.sendEvent(text); }
  sendEvent(text) { if (text) this._send({ type: "standalone_event", payload: { event_id: "e" + this._id, content: String(text).slice(0, MAX_RESULT_CHARS) } }); }

  // ── orb-compat shims (GeminiSession parity) ───────────────────────────────
  get isLive() { return this.active && this.ready; }
  getOutputLevel() { try { return this.player.getLevel(); } catch { return 0; } }
  setMicMuted(b) { this._micMuted = !!b; }
  setMuted(b) { this.muted = !!b; if (b) this.player.stop(); }
  setAudioParams(p) { if (Number.isFinite(p?.gain)) this.mic?.setGain(p.gain); }
  setMicDevice(id) { this.micDeviceId = id || null; }
}
