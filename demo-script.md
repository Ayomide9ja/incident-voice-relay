# Demo video script (< 3 minutes) — Incident Voice Relay
By Ayomide Olaniran Timothy

**0:00–0:20 Hook (on camera):** “I am Ayomide, a DevOps engineer in Lagos. I started in customer support — 300 tickets a day. When production breaks, the hardest part is not only fixing it. It is telling customers the truth, fast. So I built a voice agent that does triage by phone.”

**0:20–0:40 Problem:** Show a messy incident chat. “Engineers are debugging, support has no update, customers are angry. Incident Voice Relay turns one phone call into a triaged incident and a customer-ready update.”

**0:40–1:50 Live call (screen + audio):** Dial the Twilio number.
- Agent greets. You: “Checkout is down.”
- Agent asks impact. You: “All customers cannot pay.”
- Agent asks start/change. You: “Started ten minutes ago, right after a deploy.”
- Agent creates SEV1 incident, pages incident commander, reads customer update.
- You: “Status.” Agent reads the latest update.

**1:50–2:30 How it works:** Diagram: Twilio Conversation Relay → websocket → deterministic triage core → severity, owner, next-update time, three update tones. “Safety decisions are rule-based, so the agent never invents facts during an outage.”

**2:30–2:55 Close:** “Incident Voice Relay: scale, roll back, fail over — and communicate. Built in Lagos, for every on-call engineer who has faced the status page at 2:47am. Call the number in the submission and try it.”

Recording notes: public YouTube, no copyrighted music, show the phone call working end to end, captions on.
