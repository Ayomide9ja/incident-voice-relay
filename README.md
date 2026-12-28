# Incident Voice Relay

**By Ayomide Olaniran Timothy** — AWS Cloud & DevOps Engineer, Customer Success & Technical Support roots, Lagos, Nigeria (UTC+1).

A real-time voice AI agent for the **Twilio Voice AI Hackathon (Track 1: The Voice AI Agent)**. Call the number, say what is broken, and the agent triages the incident, pages the right owner, and drafts the customer update — the exact work I have done across customer support (up to 300 tickets/day, supervising Africa and Asia) and cloud incident response.

## What it does

1. Answers via **Twilio Conversation Relay** (speech-to-text + text-to-speech handled by Twilio).
2. Asks three triage questions: affected service, customer impact, start time / recent change.
3. Classifies severity (SEV1–SEV4) with deterministic safety rules — no invented facts. **Unknown impact is not low impact:** "I don't know how many customers" floors the incident at provisional SEV2 (SEV1 if the service is reported down), and contradictory answers trigger a clarification question instead of a silent downgrade.
4. **Reads back service + impact + start time and pages only after the caller confirms** — catching speech-to-text errors before anyone is woken up.
5. Creates an incident reference, names who gets paged, and sets the next-update time.
6. Reads a plain-English customer update; say **“status”** for the latest update, **“human”** at any point to escalate to a person immediately, or **“restart”** for a new incident.

## Architecture

```
Caller → Twilio number → POST /voice (TwiML <Connect><ConversationRelay>)
       → WSS /relay → incident triage core (src/incident-agent.js) → spoken reply
Optional: POST /call triggers an outbound call to a judge's number.
```

## Run locally

```bash
npm install
cp .env.example .env   # set PUBLIC_HOST to your ngrok host
npm start              # :8080
ngrok http 8080
npm test               # triage core tests, no keys needed
```

Then in Twilio Console: buy/choose a voice number → Voice webhook `POST https://<PUBLIC_HOST>/voice`.

## Submission checklist (official rules)

- [ ] Join hackathon on Devpost + agree rules/privacy
- [ ] Twilio account; request **$25 promo code by 22 Jan 2027 12:00 PT** (Conversation Relay is not on trial accounts)
- [ ] Public GitHub repo with MIT license visible
- [ ] Phone number judges can call (or outbound trigger), kept live through judging (4–16 Feb 2027)
- [ ] Public YouTube demo video < 3 minutes
- [ ] Submit by **25 Jan 2027 17:00 PT** (26 Jan 02:00 WAT)

License: MIT.
