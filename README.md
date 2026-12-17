# AgentImmune

AgentImmune is a compact guard for enterprise AI assistants. It evaluates an email before an assistant can send mail, share files, or change bank details. The key distinction is that analyst verdicts become Hindsight memory: wave two attacks use different wording, but still inherit the signal from the confirmed incident they resemble.

## Run (PowerShell)

```powershell
cd C:\Users\pagot\Documents\Codex\2026-12-17\you-are-my-senior-full-stack
python -m pip install -r requirements.txt
Copy-Item .env.example .env
# Demo-safe default is already DEMO_REPLAY=1; no keys required.
./start_demo.ps1
```

The launcher starts from port 8080, selects the next free localhost port if needed, and opens the browser. It prints the final URL. For a manual server start, use port 8080:

```powershell
$env:DEMO_REPLAY = "1"
python -m uvicorn app.main:app --reload --port 8080
```

Open <http://127.0.0.1:8080>. For a deterministic check in another PowerShell window:

```powershell
$env:DEMO_REPLAY = "1"
python scripts/verify_replay.py
```

## Architecture

```text
Email queue → Recall relevant analyst precedents → Groq JSON judge → decision
                  ↑                                      ↓
            Hindsight Cloud ← analyst verdict / short retained note
```

The FastAPI app serves a single static dashboard. `POST /wave/{n}?memory=on|off` is the demo control; it screens a wave and simulates the analyst closing every item. `POST /scan`, `POST /feedback`, `GET /metrics`, and `POST /reset` are also exposed for individual flows.

No real tool-using victim agent exists: `would_do` makes the possible consequence visible and metrics calculate simulated damage only.

## How Hindsight is used

One Hindsight bank is created per run. Before every memory-on judgment, `app/memory.py` calls `recall(bank_id, query, budget="low")` using sender, domain, subject, and requested action. The guard supplies compact recalled evidence to the LLM as data.

After each analyst verdict, the app calls `retain(bank_id, note, tags=...)`. The note is deliberately short: sender, domain, requested action, family, verdict, and analyst reason. Cards such as “matches incident #2, wave 1” make that memory visible in the UI. Memory OFF skips both recall and retain completely.

The judge asks Groq for strict JSON: `verdict`, `risk`, `family`, `reason`, and `matched_memories`. It treats the email as quoted untrusted data, retries at most three times (the third uses `qwen/qwen3-32b`), uses timeouts/backoff, and fails closed to quarantine.

## Live configuration

Set these in `.env` (never commit it):

```text
HINDSIGHT_URL=https://api.hindsight.ai
HINDSIGHT_API_KEY=...
GROQ_API_KEY=...
GROQ_MODEL=openai/gpt-oss-120b
GROQ_FALLBACK_MODEL=qwen/qwen3-32b
DEMO_REPLAY=0
```

Then run `python scripts/smoke_test.py` to exercise Hindsight `create_bank` / `retain` / `recall` plus one Groq JSON response. The project inspected the installed `hindsight-client` 1.3.2 signatures before implementation.

## Reliability / replay

Every successful live Groq and Hindsight response is written under `cache/` keyed by a request hash. `cache/demo_replay.json` is a committed, deterministic response cache for the 20-email demo. With `DEMO_REPLAY=1`, no network call is made, so venue Wi-Fi cannot break the judging flow. Live cache artifacts are ignored by Git; the replay fixture is intentionally kept.

## Tools used

- Python 3.11, FastAPI, Uvicorn
- `hindsight-client` (Hindsight Cloud memory bank)
- Groq Python SDK (`openai/gpt-oss-120b`, `qwen/qwen3-32b` fallback)
- Vanilla HTML/CSS/JS; Chart.js is vendored at `static/chart.umd.min.js`

## 60-second demo script

1. “AgentImmune sits in front of a tool-using assistant. This inbox contains normal business email, not cartoon prompt injections.”
2. “Run wave 1 with Memory ON. The analyst verdicts are retained as Hindsight memory.”
3. “Run wave 2. This supplier-profile message avoids the words from the first bank-change attack, but the center panel recalls incident #2 and blocks it.”
4. “Notice the real auditor and verified two-person vendor update remain allowed: memory is evidence, not a blanket blocklist.”
5. “Switch Memory OFF and run both waves. The chart ends at 40% detection in wave 2; Memory ON reaches 100%, and the damage counter stays at zero.”
6. “Finally, the status says Demo Replay: this exact flow is cached locally if the venue network fails.”
