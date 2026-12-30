# Local voice with MiniCPM-o 5.5 (experimental)

Voxa can talk through [MiniCPM-o 5.5](https://huggingface.co/openbmb/MiniCPM-o-5_5-gguf), an open model that runs on your own PC. It listens while it speaks, so you can interrupt it, and it can use Voxa's tools. Your voice stays on your machine. A tool that goes online, such as web search, still does.

## What to expect

- **English only.** It writes some other languages correctly but can't speak them. Chinese is supported by the model but untested here.
- **Tested on one PC:** Windows 11, RTX 5070 Ti 16 GB, 32 GB RAM, NVMe SSD. It used 13 to 15 GB of graphics memory, Windows included. Smaller cards, AMD, Linux and macOS are untested here.
- **It needs a quiet PC.** Keep at least 3 GB of RAM free. With tools on a busy PC, some seconds ran late and the voice can stutter.
- **It forgets the oldest part.** In a 17-minute listening test it stayed silent, dropped old parts twice and carried on. It keeps what it said itself, but can lose what you said without getting an answer.
- **Check important answers.** It is a small, compressed model. Tasks with several steps can take it a few tries.
- Voxa gets no transcript of your words from this model.

## Set it up

You build the engine once. On Windows you need Git, CMake, Ninja, Visual Studio 2022 Build Tools (C++) and the NVIDIA CUDA toolkit.

**1. Build the engine.** Run this in an "x64 Native Tools" prompt, from the folder that contains your Voxa checkout.

```
git clone https://github.com/tc-mb/llama.cpp-omni
cd llama.cpp-omni
git checkout 93d0246
git apply ../voxa/docs/local-voice/windows-fixes.patch
git apply ../voxa/docs/local-voice/tool-mode-memory.patch
cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DGGML_CUDA=ON
cmake --build build --target llama-omni-server
```

**2. Download the model** into one folder, keeping the subfolders. About 19 GB.

```
hf download openbmb/MiniCPM-o-5_5-gguf --include "LCO-MiniCPM-o-5_5-mix_q3gud_im.gguf" --include "audio/*" --include "vision/*" --include "tts/*" --include "token2wav-gguf/*" --local-dir models
```

**3. Fix the Q3 file.** It has 24 blank names where the tool-calling tokens should be, so tools don't start without this. The script copies the names from the first part of the Q4 file into a new file.

```
curl -L -r 0-39999999 -o q4-head.gguf https://huggingface.co/openbmb/MiniCPM-o-5_5-gguf/resolve/main/LCO-MiniCPM-o-5_5-Q4_K_M.gguf
python ../voxa/docs/local-voice/fix_tool_tokens.py models/LCO-MiniCPM-o-5_5-mix_q3gud_im.gguf q4-head.gguf models/LCO-MiniCPM-o-5_5-q3-toolfix.gguf
```

**4. Start it.** In PowerShell, from the engine folder:

```powershell
$env:LLAMA_MOE_KEEP_DECODE = "1"
$env:OMNI_TTS_RETRY_FIRST = "1"
$env:OMNI_O5_WINDOW_MODE = "kv_surgery"
$env:OMNI_O5_CONTEXT_MAX_TOKENS = "13000"
$env:OMNI_O5_CONTEXT_LOW_TOKENS = "9000"
.\build\bin\llama-omni-server.exe -m models/LCO-MiniCPM-o-5_5-q3-toolfix.gguf -ngl 99 -c 16384 -b 2048 -ub 512 --moe-slot-bank 256 --moe-decode-window 48 --moe-prefill-resident 16 --host 127.0.0.1 --port 19095
```

**5. Choose it in Voxa.** Click the name under **VOXA** on the orb, or open the gear, then **Model**, and pick **MiniCPM-o 5.5**. The first tap loads the model, which takes about 10 seconds.

Without the second patch and the three `OMNI_O5` lines, the engine ends the conversation when its memory is full. With tools that took under 3 minutes at 8,192 tokens.

Keep the server on `127.0.0.1`. It has no password.

## Tools

The model's memory is small, so Voxa gives it a short list of everyday tools and a search for all the others. Tools that change, send or delete something need your spoken yes first. Music, timers and adding to a list run at once.

Voxa checks two things itself, because the model can't be trusted with them: a "yes" counts only after the question was asked out loud, and nothing new the model says is played while a tool is still running.

Optional settings under `voice` in `voxa-config.json`:

| Setting | What it does |
|---|---|
| `minicpmUrl` | Address of the server. Default `ws://127.0.0.1:19095/backend` |
| `minicpmTools` | Tool names to offer directly |
| `minicpmNoConfirm` | Tool names that may change things without asking |

## If it doesn't work

| Voxa says | Try |
|---|---|
| The local model is not running | Start the server (step 4) |
| Local model refused the session | Use the fixed file from step 3 |
| The local model stopped | The PC ran out of memory. Close some apps and start the server again |
