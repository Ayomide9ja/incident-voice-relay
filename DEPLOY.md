# Deploy pack — Incident Voice Relay
By Ayomide Olaniran Timothy. Go live once Twilio promo credit lands (requested, review after 4 Jan 2027; Conversation Relay is not available on trial accounts).

## Hosting (free tier, pick one)
- Render free web service (recommended): connect GitHub repo Ayomide9ja/incident-voice-relay, build `npm install`, start `npm start`, health check `/`.
- Railway / Fly.io free allowances also work; any public HTTPS host with WebSocket support is fine.
Note free tiers sleep when idle — wake the URL before judging calls, and keep it live through judging 4–16 Feb 2027.

## Environment variables (host dashboard, never commit)
- PORT (host-provided)
- PUBLIC_HOST = your deployed host, no scheme (e.g. incident-voice-relay.onrender.com)
- TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN (from Twilio Console; store only in host env / secure vault)
- TWILIO_PHONE_NUMBER = +1... (number bought with promo credit)

## Twilio Console steps (once credit lands)
1. Buy/choose a voice-capable number.
2. Number → Voice configuration → "A call comes in": Webhook, POST https://<PUBLIC_HOST>/voice
3. Confirm Conversation Relay is enabled on the account (promo credit applied).
4. Call the number: expect greeting, then triage questions. Say "status" and "restart" to verify commands.
5. Optional outbound: POST https://<PUBLIC_HOST>/call with judge number for demo trigger.

## Verify before submission
- npm test green in CI
- Live call end-to-end recorded for demo video
- Number + repo URL + demo video URL in Devpost submission by 25 Jan 2027 17:00 PT (26 Jan 02:00 WAT)
