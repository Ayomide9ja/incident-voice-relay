// Incident Voice Relay — by Ayomide Olaniran Timothy
// Deterministic incident triage core. Works without any API key;
// an LLM can polish wording later, but safety decisions stay rule-based.

const SEVERITIES = {
  sev1: { label: "SEV1", slaMinutes: 15, page: "incident commander and on-call engineer" },
  sev2: { label: "SEV2", slaMinutes: 30, page: "on-call engineer" },
  sev3: { label: "SEV3", slaMinutes: 120, page: "support queue owner" },
  sev4: { label: "SEV4", slaMinutes: 1440, page: "backlog owner" },
};

function detectSeverity(text = "") {
  const t = text.toLowerCase();
  if (/(down|outage|all customers|cannot log ?in|payments? failing|data loss|security breach|ransomware)/.test(t)) return "sev1";
  if (/(slow|latency|error rate|some customers|degraded|failing for many|database)/.test(t)) return "sev2";
  if (/(one customer|single user|workaround|minor|cosmetic)/.test(t)) return "sev3";
  return "sev3";
}

function detectService(text = "") {
  const t = text.toLowerCase();
  const map = [
    ["checkout", /checkout|payment|billing/],
    ["login", /login|log in|sign in|auth/],
    ["database", /database|rds|postgres|mysql|db\b/],
    ["api", /api|endpoint|502|503|504/],
    ["website", /website|homepage|site/],
  ];
  for (const [name, re] of map) if (re.test(t)) return name;
  return "platform";
}

function nextQuestion(state) {
  if (!state.service) return "Which service is affected — for example checkout, login, database, API, or the website?";
  if (!state.impact) return "What is the customer impact right now? Are all customers affected, or only some?";
  if (!state.started) return "When did this start, and did anything change just before it — a deploy, config change, or traffic surge?";
  return null;
}

function createIncident(state, now = new Date()) {
  const severity = state.severity || detectSeverity(`${state.service} ${state.impact}`);
  const meta = SEVERITIES[severity];
  const id = `INC-${now.toISOString().slice(0, 10).replaceAll("-", "")}-${String(now.getUTCHours()).padStart(2, "0")}${String(now.getUTCMinutes()).padStart(2, "0")}`;
  return {
    id,
    service: state.service || "platform",
    impact: state.impact || "under investigation",
    started: state.started || "just reported",
    severity: meta.label,
    page: meta.page,
    nextUpdateMinutes: meta.slaMinutes,
    status: "investigating",
    createdAt: now.toISOString(),
  };
}

function customerUpdate(incident, tone = "plain") {
  if (tone === "executive") {
    return `${incident.id}: ${incident.severity} on ${incident.service}. Impact: ${incident.impact}. We have paged the ${incident.page}. Next executive update in ${incident.nextUpdateMinutes} minutes.`;
  }
  if (tone === "technical") {
    return `${incident.id} ${incident.severity} ${incident.service}: ${incident.impact}. Started: ${incident.started}. Status: investigating. Owner paged: ${incident.page}. Next update in ${incident.nextUpdateMinutes} minutes.`;
  }
  return `We are sorry — ${incident.service} is having a problem: ${incident.impact}. Our engineers are investigating now, and we will update you again within ${incident.nextUpdateMinutes} minutes. Reference: ${incident.id}.`;
}

function respond(state, utterance) {
  const text = String(utterance || "").trim();
  const lower = text.toLowerCase();
  const next = { ...state };

  if (/^(hi|hello|hey)\b/.test(lower) && !next.service) {
    return { state: next, reply: "Hello, this is Incident Voice Relay. Tell me what is broken, and I will triage it and draft the customer update. Which service is affected?" };
  }
  if (!next.service) next.service = detectService(text) === "platform" && text.length > 2 ? text.slice(0, 60) : detectService(text);
  else if (!next.impact) next.impact = text.slice(0, 180);
  else if (!next.started) next.started = text.slice(0, 120);

  if (/status|update/.test(lower) && next.incident) {
    return { state: next, reply: customerUpdate(next.incident, /executive|boss|management/.test(lower) ? "executive" : "plain") };
  }

  const q = nextQuestion(next);
  if (q) return { state: next, reply: q };

  if (!next.incident) next.incident = createIncident(next);
  return {
    state: next,
    reply: `Created ${next.incident.id}, ${next.incident.severity} for ${next.incident.service}. I have paged the ${next.incident.page}. Customer update: ${customerUpdate(next.incident)} Say “status” any time for the latest update, or “restart” for a new incident.`,
  };
}

module.exports = { SEVERITIES, detectSeverity, detectService, createIncident, customerUpdate, respond };
