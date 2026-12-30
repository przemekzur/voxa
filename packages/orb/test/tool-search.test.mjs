import test from "node:test";
import assert from "node:assert/strict";
import { buildIndex, searchTools, describeTool, changesThings } from "../src/js/tool-search.mjs";
import { MiniCpmSession } from "../src/js/minicpm.js";

const T = [
  { name: "grenton_light_on", description: "Turn on a light by name." }, { name: "grenton_light_off", description: "Turn off a light by name." },
  { name: "list_tasks", description: "List tasks." }, { name: "delete_task", description: "Delete a task." }, { name: "xcom_post", description: "Post to X (Twitter)." },
  { name: "weather_now", description: "Current weather for a place.", parameters: { type: "object", properties: { location: { type: "string" } }, required: ["location"] } },
];
test("finds tools by plain words, by synonyms and by exact name", () => {
  const i = buildIndex(T), top = (q) => searchTools(i, q)[0]?.name;
  assert.equal(top("turn on the lamp"), "grenton_light_on"); assert.equal(top("temperature outside"), "weather_now");
  assert.equal(top("post a tweet"), "xcom_post"); assert.equal(top("delete_task"), "delete_task"); assert.deepEqual(searchTools(i, "the of"), []);
  assert.deepEqual(describeTool(T[5]), { name: "weather_now", does: "Current weather for a place.", args: "location: string" });
});
test("knows which tools change things", () => {
  for (const n of ["list_tasks", "weather_now", "brain_query", "get_task", "github_prs", "spotify_now_playing"]) assert.equal(changesThings(n), false, n);
  for (const n of ["delete_task", "xcom_post", "grenton_light_on", "run_terminal_command", "vertex_bridge_run", "something_new"]) assert.equal(changesThings(n), true, n);
});
test("long lists keep every name, and questions use names instead of ids", () => {
  const s = new MiniCpmSession({}), id = (i) => `05f76828-67a9-4901-b34f-c10f3561d1${10 + i}`;
  const short = s._shorten(JSON.stringify(Array.from({ length: 20 }, (_, i) => ({ id: id(i), name: "Project " + i, description: "x".repeat(90) }))));
  assert.ok(short.length < 1500 && short.includes("Project 19"));
  const ask = s._needsYes("create_task", { projectId: id(3), title: "Test" }); assert.match(ask, /Project 3, Test\?/); assert.doesNotMatch(ask, /05f76828/);
});
test("a slow tool answers at once and its result follows", async () => {
  const sent = [], s = new MiniCpmSession({ toolBridge: { call: async () => { await new Promise((r) => setTimeout(r, 1700)); return { result: "ok" }; } } });
  s._index = buildIndex(T); s._send = (o) => sent.push(o.type + ":" + o.payload.content);
  await s._tool({ tool_call_id: "t", call: { name: "list_tasks", arguments: {} } });
  assert.match(sent[0], /^tool_result:.*still running/); assert.match(sent[1], /^standalone_event:Result of list_tasks.*: ok$/); assert.equal(sent.length, 2);
});
test("a guess made while a tool runs is not said, the real answer is", async () => {
  let done; const heard = [], s = new MiniCpmSession({ toolBridge: { call: () => new Promise((r) => { done = r; }) }, on: { assistantText: (t) => heard.push(t) } });
  s._index = buildIndex(T); s._send = () => {};
  const say = (text) => s._event({ type: "response.spoken.delta", steps: [{ text }] }), end = () => s._event({ type: "response.spoken.end", reason: "listen" });
  const run = s._tool({ tool_call_id: "t", call: { name: "list_tasks", arguments: {} } });
  say("Let me check."); end(); say("You have three"); done({ result: "none" }); await run; say(" tasks."); end(); say("You have no tasks."); end();
  assert.deepEqual(heard, ["Let me check.", "You have no tasks."]); clearTimeout(s._idle);
});
test("a change runs only after the question was asked and the user answered", async () => {
  const ran = [], sent = []; const s = new MiniCpmSession({ toolBridge: { call: async (n, a) => { ran.push(n); return { result: "ok" }; } } });
  s._index = buildIndex(T); s._send = (o) => sent.push(JSON.parse(o.payload.content.startsWith("{") ? o.payload.content : `"${o.payload.content}"`));
  const call = (name, args) => s._tool({ tool_call_id: "t", call: { name: "use_tool", arguments: { name, arguments: args } } });
  await call("list_tasks", {}); assert.deepEqual(ran, ["list_tasks"]);
  const said = (text) => { s._text = text; s._event({ type: "response.spoken.end", reason: "listen" }); };
  await call("delete_task", { id: 1 }); assert.ok(sent.at(-1).needs_confirmation);
  await call("delete_task", { id: 1 }); assert.deepEqual(ran, ["list_tasks"], "repeating the call is not a yes");
  said("Shall I?"); s._heard(); await call("delete_task", { id: 2 }); assert.equal(ran.length, 1, "other arguments need their own yes");
  said("Shall I?"); s._heard(); await call("delete_task", '{"id":2}'); assert.deepEqual(ran, ["list_tasks", "delete_task"]);
  // The model says "Got it" between the yes and the call: that must not cancel the yes.
  const n = ran.length; await call("delete_task", { id: 3 }); said("Shall I?"); s._heard(); said("Got it."); await call("delete_task", { id: 3 }); assert.equal(ran.length, n + 1);
  // Speech before the question, or Voxa hearing itself, is not a yes.
  await call("delete_task", { id: 4 }); s._heard(); said("Shall I?"); await call("delete_task", { id: 4 }); assert.equal(ran.length, n + 1);
  // "Yes" before the question approves nothing, even when the question follows.
  s.player = { playing: false, stop() {} }; await call("delete_task", { id: 5 }); said("I will do that."); s._heard(); said("Shall I?"); await call("delete_task", { id: 5 }); assert.equal(ran.length, n + 1);
  await call("delete_task", { id: 4 }); said("Shall I?"); s.player = { playing: true, stop() {} }; s._heard(); await call("delete_task", { id: 4 }); assert.equal(ran.length, n + 1);
  await call("weather_now", {}); assert.match(sent.at(-1).error, /Missing: location/);
  assert.match(s._howToFill(["taskId"]), /list_tasks/);
  await call("nope", {}); assert.match(sent.at(-1).error, /no tool called/);
  await call("weather_today", {}); assert.equal(sent.at(-1).closest[0].name, "weather_now");
});
