// Tool search for models with a small context. All tools together are about 30,000
// tokens, so a local model gets a short direct list plus two tools: find_tools
// (search by what you need) and use_tool (run what it found).

const STOP = new Set("a an and any are at by can do for from get give i in is it me my of on or please show tell that the this to use what when which with you".split(" "));
const SAME = { lights: "light", lamp: "light", song: "music", songs: "music", track: "music", tune: "music", todo: "task", todos: "task", notes: "note", twitter: "xcom", tweet: "xcom", temperature: "weather", rain: "weather", dollar: "currency", euro: "currency", exchange: "currency", screenshot: "screen", computer: "system", pc: "system", cpu: "system", memory: "memory", remember: "remember", internet: "web", running: "run", codex: "agent", claude: "agent", copilot: "agent", google: "web", online: "web", blinds: "blind", shutters: "blind" };
const stem = (w) => SAME[w] || w.replace(/(ies)$/, "y").replace(/([^s])s$/, "$1");
const words = (s) => String(s || "").toLowerCase().replace(/[_\-./]/g, " ").replace(/[^a-z0-9ąćęłńóśźż ]/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w)).map(stem);

// Rare words say more than common ones, and a word in the name says most.
export function buildIndex(tools) {
  const docs = (tools || []).filter((t) => t?.name).map((t) => ({ tool: t, name: new Set(words(t.name)), text: new Set(words(t.description)) }));
  const seen = new Map();
  for (const d of docs) for (const w of new Set([...d.name, ...d.text])) seen.set(w, (seen.get(w) || 0) + 1);
  return { docs, weight: (w) => Math.log(1 + docs.length / (seen.get(w) || docs.length)) };
}

export function searchTools(index, query, limit = 4) {
  const q = [...new Set(words(query))], raw = String(query || "").trim().toLowerCase().replace(/\s+/g, "_");
  return index.docs
    .map((d) => {
      let score = d.tool.name.toLowerCase() === raw ? 100 : 0;
      for (const w of q) {
        if (d.name.has(w)) score += 3 * index.weight(w);
        else if ([...d.name].some((n) => n.length > 3 && w.length > 3 && (n.startsWith(w) || w.startsWith(n)))) score += 2 * index.weight(w);
        if (d.text.has(w)) score += index.weight(w);
      }
      const extra = [...d.name].filter((n) => !q.includes(n)).length;
      return { tool: d.tool, score: score - extra * 0.15 };
    })
    .filter((x) => x.score > 0.5)
    .sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name))
    .slice(0, limit)
    .map((x) => x.tool);
}

// Short form for the model: what it does and which arguments it takes.
export function describeTool(t) {
  const p = t.parameters?.properties || {}, req = new Set(t.parameters?.required || []);
  const args = Object.entries(p).slice(0, 8).map(([k, v]) => `${k}${req.has(k) ? "" : "?"}: ${v?.enum ? v.enum.slice(0, 8).join("|") : v?.type || "any"}`);
  return { name: t.name, does: String(t.description || "").split(/(?<=\w{3}\.)\s/)[0].slice(0, 140), args: args.join(", ") };
}

const READS = /(^|_)(list|get|read|search|query|recall|status|now|forecast|today|summary|snapshot|top|recent|find|report|rate|price|whoami|my|dashboard|show|info|check|entity|topic|daily|display|displays|devices|sessions|projects|logs|stats|joke|advice|inspire|convert|gold|table|day|playing|vibes|album|albums|track|tracks|playlists|me|repos|repo|prs|issues|commits|ci|notifications|foreground|metrics|briefing|verify|images|news|all|focus|candidates)($|_)/;
const WRITES = /(^|_)(create|update|delete|remove|clear|add|set|send|post|start|stop|run|cancel|enable|disable|login|logout|store|write|claim|complete|answer|play|pause|resume|next|previous|toggle|open|close|on|off|tilt|forge|reload|resolve|prune|link|unlink|wake|trigger|dispatch|take|seed|record|mark|ingest|checkpoint|note|remember|goals|protocol|propose|capture|queue|transfer|save|batch|ask|generate|upsert|bridge)($|_)/;
const READ_EDGE = new Set(["get", "list", "read", "search", "query", "recall", "status", "whoami", "find"]);
// Playback, timers and adding to a list are easy to undo, so they run at once.
const HARMLESS = /^(spotify_(play|pause|next|previous|set_volume|queue)|vibeplay_\w+|vibeengine_playlist|timers_(set|cancel)|lists_add|goals_status_get|forge_list|wiki_on_this_day|brain_session_start)$/;
// Unknown names count as changes: asking once too often beats acting unasked.
export function changesThings(name) {
  const n = String(name || "").toLowerCase(), w = n.split("_"), read = (x) => READ_EDGE.has(x);
  if (HARMLESS.test(n)) return false;
  // A clear reading verb at the start or end decides (goals_status_get, get_task).
  if (read(w[0]) || (read(w[w.length - 1]) && !WRITES.test(w[0]))) return false;
  return WRITES.test(n) || !READS.test(n);
}

export const FIND_TOOL = { name: "find_tools", description: "Search all of Voxa's tools (tasks, brain, lights, music, GitHub, lists, web, screen and more). Use it when no direct tool fits. Then call use_tool.", parameters: { type: "object", properties: { query: { type: "string", description: "What you need, in a few words" } }, required: ["query"] } };
export const USE_TOOL = { name: "use_tool", description: "Run a tool that find_tools returned.", parameters: { type: "object", properties: { name: { type: "string" }, arguments: { type: "object", description: "Arguments for that tool" } }, required: ["name"] } };
