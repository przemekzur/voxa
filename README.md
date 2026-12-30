<p align="center">
  <img src="docs/assets/hero.webp" alt="Voxa: a voice assistant that lives on your desktop. It can now run on your own graphics card." width="100%" />
</p>

<p align="center">
  <a href="https://github.com/przemekzur/voxa/releases/latest"><img src="https://img.shields.io/github/v/release/przemekzur/voxa?label=download&color=ff8a2b" alt="Latest release" /></a>
  <a href="https://github.com/przemekzur/voxa/actions/workflows/build.yml"><img src="https://github.com/przemekzur/voxa/actions/workflows/build.yml/badge.svg?branch=main" alt="Build status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-ff8a2b" alt="MIT license" /></a>
</p>

<p align="center">
  <b><a href="https://github.com/przemekzur/voxa/releases/latest">Download</a></b> ·
  <a href="#run-it-on-your-own-graphics-card">Local model</a> ·
  <a href="#what-you-can-say">What you can say</a> ·
  <a href="#connectors">Connectors</a> ·
  <a href="https://askvoxa.dev">Website</a>
</p>

Voxa is a small glowing orb that floats on your desktop. Tap it and talk. It answers out loud, you can interrupt it, and it can do things: search your notes, set timers, check the weather, look at your screen, play music.

It's free, open source, and has no server of its own. Your notes, keys and settings stay on your computer. You choose which voice model it uses, including one that runs entirely on your PC.

<p align="center">
  <img src="docs/assets/dock.png" alt="The Voxa orb and panel while listening and while speaking, using the local MiniCPM-o model" width="560" />
</p>

## Run it on your own graphics card

**New in 1.6, experimental.** Voxa can talk through [MiniCPM-o 5.5](https://huggingface.co/openbmb/MiniCPM-o-5_5-gguf), an open voice model running on your PC. Your voice doesn't leave your computer, and it needs no API key.

<p align="center">
  <img src="docs/assets/local-voice.webp" alt="Animation of the parts of the model that are active while it speaks" width="100%" />
  <br/><sub>The model telling a story on a 16 GB card, recorded live. Blue parts were already on the graphics card. Orange parts were loaded from the SSD first.</sub>
</p>

| | |
|---|---|
| **Needs** | An NVIDIA card with 16 GB, about 3 GB of free RAM and 19 GB of disk space. Tested on one Windows 11 PC with an RTX 5070 Ti |
| **Can do** | Speak English, be interrupted mid-sentence, and use Voxa's tools. It asks before it changes, sends or deletes something |
| **Can't do yet** | Speak most other languages. With tools on, the voice sometimes pauses. It's a small model, so check important answers |
| **Setup** | You build its engine once. **[Step-by-step guide →](docs/LOCAL-VOICE.md)** |

A tool that goes online, such as web search, still does.

## Choose your voice model

| | Runs | You need | Good for |
|---|---|---|---|
| **MiniCPM-o 5.5** | On your PC | A 16 GB NVIDIA card | Privacy, English |
| **Gemini Live** | Google's cloud | A [Gemini API key](https://aistudio.google.com/apikey), with a free tier | The easiest start, many languages |
| **OpenAI Realtime** | OpenAI's cloud | An OpenAI API key | If you already use OpenAI |
| **Your own** | Wherever you run it | A server that speaks Voxa's daemon protocol | Experiments |

Click the name under **VOXA** on the orb to switch between Gemini and MiniCPM-o. The others are in Settings. The orb always shows which model is answering, and whether it's local or in the cloud.

## Get started

1. **Install [Node 18 or newer](https://nodejs.org).** Voxa's tools run on it.
2. **[Download Voxa](https://github.com/przemekzur/voxa/releases/latest)**: `-setup.exe` or `.msi` for Windows, `.dmg` for macOS, `.AppImage`, `.deb` or `.rpm` for Linux. The installers aren't signed, so your system may show a warning.
3. **Tap the orb**, paste a [Gemini API key](https://aistudio.google.com/apikey), allow the microphone, and talk.

To use the local model instead, follow the [local voice guide](docs/LOCAL-VOICE.md) and pick **MiniCPM-o 5.5** on the orb.

<details>
<summary><b>Build it from source</b></summary>

You need [Rust](https://rustup.rs) and Node 18+. On Linux also `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`.

```bash
git clone https://github.com/przemekzur/voxa.git
cd voxa/packages/orb
npm install
npm run tauri dev         # or: npm run tauri build
```

The orb starts the connector server by itself and stops it when you quit. More in the [platform notes](docs/PLATFORMS.md).
</details>

## What you can say

| Say | What happens |
|---|---|
| "Remember that the standup moved to 10am." | Saves a note in your brain folder |
| "What time is the standup?" | Finds it again |
| "Set a pasta timer for 9 minutes." | Starts a timer |
| "How hot is my graphics card?" | Reads your PC's sensors |
| "What's on the front page of Hacker News?" | Looks it up |
| "Did the build pass?" | Checks GitHub Actions |
| "Use the ice palette." | Changes its own colors |
| "Build me a connector for the OpenWeather API." | Adds a new tool to itself |

Temperatures on Windows need a small sensor program such as LibreHardwareMonitor running.

## How it works

<p align="center">
  <img src="docs/assets/how-it-works.png" alt="Diagram. You talk to the Voxa orb on your computer. The orb uses a local voice model, or a cloud model if you choose one, and calls 22 local connectors. Only some connectors go online." width="100%" />
</p>

The orb talks to a small connector server on your computer (`localhost:3010`). It uses two calls, `GET` and `POST /api/voice/tools`, so you can point Voxa at your own server too.

## Connectors

Voxa comes with 22 connectors and 103 tools. All are on by default, and you can turn each one off.

| | |
|---|---|
| **Memory** | Notes as Markdown files, lists, observations. Works with an Obsidian vault |
| **Everyday** | Timers, weather, currency, crypto prices, jokes and quotes |
| **The web** | Web search, Wikipedia, Hacker News, X |
| **Your computer** | Screen, system stats, Claude Code and other coding agents |
| **Work** | GitHub, read-only |
| **Music** | Spotify, VibeEngine |
| **Make your own** | Forge builds new ones by voice, from a data-only description. It never runs code the model wrote |

Some need a login or a key. **[Write your own connector →](docs/CONNECTORS.md)**

## It can remember you

With learning on, Voxa keeps short notes about your conversations and uses them next time. They're plain files on your computer. You can switch it to `auto`, `explicit` or `off`, also by voice. **[How learning works →](docs/LEARNING.md)**

## Make it yours

<p align="center">
  <img src="docs/assets/skins.png" alt="Ten built-in Voxa orb skins in different colors" width="100%" />
  <br/><sub>Ten skins and eight color palettes. Switch them in the panel or by voice.</sub>
</p>

There are also seven personas, from a calm assistant to a gremlin, and you can edit each one. **[Skins and palettes →](docs/SKINS.md)**

<details>
<summary><b>See the settings</b></summary>
<br/>
<p align="center">
  <img src="docs/assets/settings.png" alt="Voxa settings with MiniCPM-o 5.5 selected as the voice provider" width="620" />
</p>

Open them from the gear on the orb. They're saved in `voxa-config.json`. API keys are kept in the app's own storage, not in that file.
</details>

## Status

Voxa is early, but real. Voice, notes, connectors, personas, skins and the installers for all three systems work. The local model is experimental. Issues and pull requests are welcome.

[MIT license](LICENSE)
