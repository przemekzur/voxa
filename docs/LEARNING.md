# How Voxa learns

Voxa can now **carry context across sessions**. A local learning loop turns your
conversations into durable memory and brings the relevant pieces back at the
start of the next session — and a single dial controls how much it does.

- **Learns from your conversations** — with learning on, the orb records the
  turns of a session and hands them to the local harness
  (`POST /api/learn/session`). Transcripts are written as plain JSON under the
  harness `data/sessions/` folder and pruned on a retention window (30 days by
  default; set `LEARN_RETENTION_DAYS` to change it).
- **End-of-session debrief** — ending a long enough session first runs a short
  debrief that files the facts and preferences worth keeping into Voxa's memory
  tools.
- **Daily learning notes** — a reflector distills recent sessions into dated
  Markdown notes (`data/learnings/YYYY-MM-DD.md`). It can use your notes brain,
  a Gemini REST call, or a key-free heuristic fallback — so it runs with or
  without an API key.
- **Session-start recall** — at the start of a new session the relevant
  memories are fetched and folded into the system prompt, so Voxa picks up where
  you left off instead of starting cold.
- **A learning dial you control** — set `learning.mode` in `voxa-config.json`,
  or say it out loud:

  | Mode | What it does |
  | --- | --- |
  | `auto` | Records sessions, debriefs, distills notes, and pre-fetches recall automatically. |
  | `explicit` | No automatic capture or recall — the memory and debrief tools still work when you ask for them. |
  | `off` | No automatic learning. |

  Say **"set learning mode to explicit"** to switch modes, or **"give me a
  learning report"** for the current mode and how many sessions are on file. The
  spoken toggle writes a `voxa.learningMode` override that wins over the config
  file until you clear it.

It's **local-first**: transcripts and notes are plain files on your machine,
retention-pruned, and the whole loop answers to one dial. (Reflection runs on
its own schedule, and if you wire the reflector to a notes brain that ingests
sessions, clearing the local files won't remove what that store already kept.)
