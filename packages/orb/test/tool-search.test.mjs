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
test("a change runs only after the question was asked and the user answered", async () => {
  const ran = [], sent = []; const s = new MiniCpmSession({ toolBridge: { call: async (n, a) => { ran.push(n); return { result: "ok" }; } } });
  s._index = buildIndex(T); s._send = (o) => sent.push(JSON.parse(o.payload.content.startsWith("{") ? o.payload.content : `"${o.payload.content}"`));
  const call = (name, args) => s._tool({ tool_call_id: "t", call: { name: "use_tool", arguments: { name, arguments: args } } });
  await call("list_tasks", {}); assert.deepEqual(ran, ["list_tasks"]);
  await call("delete_task", { id: 1 }); assert.ok(sent.at(-1).needs_confirmation);
  await call("delete_task", { id: 1 }); assert.deepEqual(ran, ["list_tasks"], "repeating the call is not a yes");
  s._saidAt = Date.now() + 5; s._heardAt = Date.now() + 10; await call("delete_task", { id: 2 }); assert.equal(ran.length, 1, "other arguments need their own yes");
  s._saidAt = Date.now() + 5; s._heardAt = Date.now() + 10; await call("delete_task", '{"id":2}'); assert.deepEqual(ran, ["list_tasks", "delete_task"]);
  await call("nope", {}); assert.match(sent.at(-1).error, /no tool called/);
  await call("weather_today", {}); assert.equal(sent.at(-1).closest[0].name, "weather_now");
});
