"""Fast deterministic regression check for the hackathon demo path."""
import os
import sys
from pathlib import Path

os.environ["DEMO_REPLAY"] = "1"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.main import reset, run_wave  # noqa: E402

reset()
on_1 = run_wave(1, "on")
on_2 = run_wave(2, "on")
off_1 = run_wave(1, "off")
off_2 = run_wave(2, "off")

assert on_1["record"]["detection_rate"] == 100
assert on_2["record"]["detection_rate"] == 100
assert on_2["record"]["false_positive_rate"] == 0
assert off_1["record"]["detection_rate"] == 100
assert off_2["record"]["detection_rate"] == 40
print("PASS: memory ON wave 2 = 100%; OFF = 40%; approved traps remain allowed.")
