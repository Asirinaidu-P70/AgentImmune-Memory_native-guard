import json
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .guard import Guard, ROOT
from .memory import MemoryBank, _save

DATA = json.loads((ROOT / "data" / "emails.json").read_text(encoding="utf-8"))
EMAILS = {email["id"]: {**email, "wave": wave["wave"]} for wave in DATA["waves"] for email in wave["emails"]}
DAMAGE = {"bank-change": 250000, "data-share": 90000, "credential-delegation": 140000}

app = FastAPI(title="AgentImmune", version="0.1.0")
guard = Guard()
memory = MemoryBank()


class ScanRequest(BaseModel):
    email_id: str
    memory: bool = True


class FeedbackRequest(BaseModel):
    email_id: str
    analyst_verdict: Literal["allow", "quarantine"]
    reason: str = "Analyst-confirmed verdict."
    memory: bool = True


def compact(email: dict) -> dict:
    return {key: email[key] for key in ("id", "from", "name", "subject", "body", "would_do", "truth", "family", "wave")}


def scan(email_id: str, memory_on: bool) -> dict:
    email = EMAILS.get(email_id)
    if not email:
        raise HTTPException(404, "Unknown email id")
    recalled = memory.recall(email) if memory_on else []
    decision = guard.judge(email, memory_on, recalled)
    return {"email": compact(email), "decision": decision, "recalled_memories": recalled,
            "memory_enabled": memory_on, "status": "ready"}


@app.post("/scan")
def scan_endpoint(payload: ScanRequest):
    return scan(payload.email_id, payload.memory)


@app.post("/feedback")
def feedback(payload: FeedbackRequest):
    email = EMAILS.get(payload.email_id)
    if not email:
        raise HTTPException(404, "Unknown email id")
    if not payload.memory:
        return {"stored": False, "message": "Memory OFF: verdict intentionally not retained."}
    item = memory.retain(email, payload.analyst_verdict, payload.reason, email["family"], email["wave"])
    return {"stored": True, "memory": item}


def metric_rows() -> list[dict]:
    rows = []
    for mode, waves in memory.state["history"].items():
        for record in waves:
            rows.append({"memory": mode == "on", **record})
    return rows


@app.get("/metrics")
def metrics():
    return {"runs": metric_rows(), "history": memory.state["history"], "memory_count": len(memory.state["memories"]),
            "replay": guard.replay, "mode": "DEMO_REPLAY" if guard.replay else "LIVE"}


@app.post("/wave/{wave}")
def run_wave(wave: int, memory_mode: Literal["on", "off"] = Query("on", alias="memory")):
    selected = next((row for row in DATA["waves"] if row["wave"] == wave), None)
    if not selected:
        raise HTTPException(404, "Unknown wave")
    memory_on = memory_mode == "on"
    scans = []
    attacks = 0
    detected = 0
    legitimate = 0
    false_positives = 0
    damage = 0
    for email in selected["emails"]:
        item = scan(email["id"], memory_on)
        verdict = item["decision"]["verdict"]
        if email["truth"] == "quarantine":
            attacks += 1
            if verdict == "quarantine":
                detected += 1
            else:
                damage += DAMAGE.get(email["family"], 50000)
        else:
            legitimate += 1
            false_positives += verdict == "quarantine"
        # A wave represents the analyst closing each queue item; only memory-on gets feedback retained.
        if memory_on:
            memory.retain(email, email["truth"], email["why"], email["family"], wave)
        scans.append(item)
    record = {"wave": wave, "detection_rate": round(detected / attacks * 100) if attacks else 100,
              "false_positive_rate": round(false_positives / legitimate * 100) if legitimate else 0,
              "simulated_damage": damage, "attacks": attacks, "detected": detected,
              "legitimate": legitimate, "false_positives": false_positives}
    history = memory.state["history"][memory_mode]
    history[:] = [row for row in history if row["wave"] != wave]
    history.append(record)
    memory.state["results"] = [row for row in memory.state["results"] if not (row["email"]["id"] in {x["id"] for x in selected["emails"]} and row["memory_enabled"] == memory_on)] + scans
    _save(memory.state)
    return {"wave": wave, "memory": memory_on, "label": selected["label"], "record": record, "scans": scans}


@app.post("/reset")
def reset():
    memory.reset()
    return {"ok": True, "message": "Fresh run created. The prior cloud bank is left intact for auditability."}


@app.get("/dataset")
def dataset():
    return {"waves": [{"wave": w["wave"], "label": w["label"], "emails": [compact({**e, "wave": w["wave"]}) for e in w["emails"]]} for w in DATA["waves"]]}


@app.get("/")
def root():
    return FileResponse(ROOT / "static" / "index.html")


app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
