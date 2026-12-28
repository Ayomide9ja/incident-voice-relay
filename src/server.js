// Incident Voice Relay — by Ayomide Olaniran Timothy
// Twilio Conversation Relay server (Track 1: The Voice AI Agent).
// No keys are stored in code. Copy .env.example to .env locally.
require("dotenv").config();
const express = require("express");
const expressWs = require("express-ws");
const { respond } = require("./incident-agent");

const app = express();
expressWs(app);
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

const sessions = new Map();
const PORT = process.env.PORT || 8080;
const PUBLIC_HOST = process.env.PUBLIC_HOST; // e.g. your-ngrok-host.ngrok.app (no scheme)

app.get("/", (_req, res) => {
  res.type("text/plain").send(
    "Incident Voice Relay by Ayomide Olaniran Timothy\n" +
    "POST /voice  -> TwiML for Twilio Conversation Relay\n" +
    "WS   /relay  -> Conversation Relay websocket\n" +
    "GET  /health -> ok\n"
  );
});
app.get("/health", (_req, res) => res.json({ ok: true, sessions: sessions.size }));

function escapeXml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

app.post("/voice", (req, res) => {
  const host = PUBLIC_HOST || req.headers.host;
  const greeting = "Hello, this is Incident Voice Relay, built by Ayomide in Lagos. Tell me what is broken, and I will triage it and draft the customer update.";
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <ConversationRelay url="wss://${escapeXml(host)}/relay" welcomeGreeting="${escapeXml(greeting)}" language="en-US" interruptible="true" dtmfDetection="true" />
  </Connect>
</Response>`;
  res.type("application/xml").send(twiml);
});

// Optional outbound trigger for judges: POST /call { "to": "+234..." }
// Requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER in .env.
// ADMIN_TOKEN is mandatory: an open /call endpoint would let anyone
// place calls on the owner's Twilio balance.
app.post("/call", async (req, res) => {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER, ADMIN_TOKEN } = process.env;
  if (!ADMIN_TOKEN || req.headers["x-admin-token"] !== ADMIN_TOKEN) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_PHONE_NUMBER) {
    return res.status(501).json({ error: "Twilio credentials not configured in .env" });
  }
  const to = req.body && req.body.to;
  if (!to) return res.status(400).json({ error: "Provide { to: '+countrycode...' }" });
  const host = PUBLIC_HOST || req.headers.host;
  const auth = Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64");
  const body = new URLSearchParams({ To: to, From: TWILIO_PHONE_NUMBER, Url: `https://${host}/voice` });
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Calls.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await r.json().catch(() => ({}));
  res.status(r.ok ? 201 : 502).json(r.ok ? { sid: data.sid, status: data.status } : { error: data.message || "Twilio call failed" });
});

app.ws("/relay", (ws) => {
  let callSid = "unknown";
  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === "setup") {
      callSid = msg.callSid || callSid;
      sessions.set(callSid, {});
      return;
    }
    if (msg.type === "prompt") {
      const state = sessions.get(callSid) || {};
      const text = msg.voicePrompt || "";
      const out = respond(state, text);
      sessions.set(callSid, out.state);
      ws.send(JSON.stringify({ type: "text", token: out.reply, last: true }));
      return;
    }
    if (msg.type === "dtmf") {
      ws.send(JSON.stringify({ type: "text", token: `You pressed ${msg.digit}. Please tell me the service and customer impact.`, last: true }));
    }
  });
  ws.on("close", () => sessions.delete(callSid));
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`Incident Voice Relay listening on :${PORT}`));
}
module.exports = app;
