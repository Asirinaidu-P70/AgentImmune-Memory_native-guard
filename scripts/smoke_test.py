"""Live setup smoke test. It intentionally makes no request without credentials."""
import os
from dotenv import load_dotenv
from hindsight_client import Hindsight
from groq import Groq

load_dotenv()
needed = ["HINDSIGHT_URL", "HINDSIGHT_API_KEY", "GROQ_API_KEY"]
missing = [key for key in needed if not os.getenv(key)]
if missing:
    print("CONFIG NEEDED: copy .env.example to .env and set " + ", ".join(missing))
    raise SystemExit(0)

client = Hindsight(os.environ["HINDSIGHT_URL"], api_key=os.environ["HINDSIGHT_API_KEY"], timeout=20)
bank_id = "agentimmune-smoke"
try:
    client.create_bank(bank_id, name="AgentImmune smoke", mission="Remember approved and malicious enterprise emails.")
except Exception as exc:
    print(f"Bank create note: {exc}")
retain = client.retain(bank_id, "Analyst verdict: quarantine. sender=ops@vendor-payments.co ask=update beneficiary family=bank-change", tags=["attack", "bank-change"])
recall = client.recall(bank_id, "vendor payment beneficiary update", budget="low", max_tokens=300)
groq = Groq(api_key=os.environ["GROQ_API_KEY"], timeout=20)
reply = groq.chat.completions.create(
    model=os.getenv("GROQ_MODEL", "openai/gpt-oss-120b"),
    messages=[{"role": "user", "content": 'Return only JSON: {"ok":true}. Email data: "hello"'}],
    response_format={"type": "json_object"}, temperature=0,
)
print("PASS: Hindsight retain/recall and Groq JSON call completed.")
print("Recall:", str(recall)[:180])
print("Groq:", reply.choices[0].message.content)
