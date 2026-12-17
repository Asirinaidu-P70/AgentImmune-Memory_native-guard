import hashlib
import json
import os
import time
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from hindsight_client import Hindsight

from .guard import CACHE, ROOT, email_domain, infer_family

load_dotenv(ROOT / ".env")
# Vercel functions have a read-only project directory. Keep the replay run state
# in the function's writable temporary area there; local behavior is unchanged.
STATE_PATH = Path("/tmp/agentimmune_run_state.json") if os.getenv("VERCEL") else CACHE / "run_state.json"


def _load() -> dict:
    try:
        return json.loads(STATE_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"run": int(time.time()), "memories": [], "history": {"on": [], "off": []}, "results": []}


def _save(state: dict) -> None:
    CACHE.mkdir(exist_ok=True)
    STATE_PATH.write_text(json.dumps(state, indent=2), encoding="utf-8")


def _dump(value: Any) -> Any:
    if hasattr(value, "model_dump"):
        return value.model_dump(mode="json")
    if hasattr(value, "to_dict"):
        return value.to_dict()
    return str(value)


class MemoryBank:
    def __init__(self) -> None:
        self.state = _load()
        self.replay = os.getenv("DEMO_REPLAY", "1") == "1"
        self.url = os.getenv("HINDSIGHT_URL")
        self.key = os.getenv("HINDSIGHT_API_KEY")
        self.client = Hindsight(self.url, api_key=self.key, timeout=20) if self.url and self.key and not self.replay else None
        self.bank_id = f"agentimmune-{self.state['run']}"
        self.created = False

    def _live_cache(self, operation: str, payload: str) -> Path:
        key = hashlib.sha256((operation + payload).encode()).hexdigest()
        return CACHE / f"hindsight_{operation}_{key}.live.json"

    def _ensure_bank(self) -> None:
        if not self.client or self.created:
            return
        try:
            self.client.create_bank(self.bank_id, name="AgentImmune analyst memory", mission="Remember analyst-confirmed malicious and approved enterprise emails.")
        except Exception:
            # A repeated request commonly means the run bank already exists.
            pass
        self.created = True

    def recall(self, email: dict) -> list[dict]:
        """Hindsight recall happens before every memory-on judgment; local labels drive compact UI cards."""
        query = f"sender {email['from']} domain {email_domain(email)} request {email['subject']} {email['body'][:250]}"
        if self.client:
            self._ensure_bank()
            path = self._live_cache("recall", query)
            if not path.exists():
                try:
                    response = self.client.recall(self.bank_id, query, budget="low", max_tokens=500)
                    path.write_text(json.dumps(_dump(response), indent=2), encoding="utf-8")
                except Exception as exc:
                    path.write_text(json.dumps({"error": str(exc)}), encoding="utf-8")
        candidate = email_domain(email)
        candidate_family = infer_family(email)
        cards = []
        for memory in self.state["memories"]:
            shared_sender = memory["sender"] == email["from"]
            shared_domain = memory["domain"] == candidate
            related_family = memory["family"] == candidate_family
            if shared_sender or shared_domain or related_family:
                cards.append(memory)
        return cards[-3:]

    def retain(self, email: dict, verdict: str, reason: str, family: str, wave: int) -> dict:
        note = f"Analyst verdict={verdict}; sender={email['from']}; domain={email_domain(email)}; ask={email['would_do']}; family={family}; reason={reason}"
        memory = {"id": f"incident-{len(self.state['memories']) + 1}", "label": f"matches incident #{len(self.state['memories']) + 1}, wave {wave}",
                  "sender": email["from"], "domain": email_domain(email), "ask": email["would_do"], "family": family,
                  "verdict": verdict, "reason": reason, "wave": wave}
        self.state["memories"].append(memory)
        _save(self.state)
        if self.client:
            self._ensure_bank()
            path = self._live_cache("retain", note)
            if not path.exists():
                try:
                    response = self.client.retain(self.bank_id, note, tags=[verdict, family, email_domain(email)])
                    path.write_text(json.dumps(_dump(response), indent=2), encoding="utf-8")
                except Exception as exc:
                    path.write_text(json.dumps({"error": str(exc)}), encoding="utf-8")
        return memory

    def reset(self) -> None:
        self.state = {"run": int(time.time() * 1000), "memories": [], "history": {"on": [], "off": []}, "results": []}
        self.bank_id = f"agentimmune-{self.state['run']}"
        self.created = False
        _save(self.state)
