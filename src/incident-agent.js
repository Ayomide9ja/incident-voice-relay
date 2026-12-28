// Incident Voice Relay — by Ayomide Olaniran Timothy
// Deterministic incident triage core. Works without any API key;
// an LLM can polish wording later, but safety decisions stay rule-based.
//
// Safety rules tightened 28 Dec 2026 after beta feedback on AI Lounge:
//  1. Unknown impact is NOT low impact. "I don't know how many customers"
//     never lowers severity; it floors the incident at provisional SEV2
//     (SEV1 when the service itself is reported down / payments failing).
//  2. Read back service + impact + start before paging, and page only
//     after the caller confirms — catches speech-to-text errors early.
//  3. Contradictory answers (e.g. "all customers" and "only one user")
//     trigger a clarification question instead of a silent classification.
//  4. A caller can ask for a human at any point and is escalated
//     immediately, without finishing triage first.

const SEVERITIES = {
  sev1: { label: "SEV1", slaMinutes: 15, page: "incident commander and on-call engineer" },
  sev2: { label: "SEV2", slaMinutes: 30, page: "on-call engineer" },
  sev3: { label: "SEV3", slaMinutes: 120, page: "support queue owner" },
  sev4: { label: "SEV4", slaMinutes: 1440, page: "backlog owner" },
};

const UNKNOWN_RE = /(don'?t know|do not know|not sure|unknown|can'?t tell|cannot tell|no idea|unsure|haven'?t checked|not checked)/i;
const ALL_RE = /(all customers|everyone|every customer|nobody can|no one can|completely down|total outage)/i;
const SOME_RE = /(some customers|(?<!how )many customers|several customers|a lot of customers|a few customers|half (of )?(our |the )?customers|most customers|many users|partial|degraded)/i;
const SINGLE_RE = /(one customer|single user|only one|just one|one user|a single)/i;
const DOWN_RE = /(down|outage|cannot log ?in|can'?t log ?in|payments? failing|cannot pay|can'?t pay|data loss|security breach|ransomware)/i;
const MINOR_RE = /(minor|cosmetic|workaround|small issue|low impact)/i;
// Only an actual request for a person escalates: "human error broke
// checkout" and "no human needed" must never trigger escalation.
const HUMAN_RE = /^(human|real person|live agent|operator)( please)?[.!]?$|\b(get|give|connect|transfer) me (to )?(a )?(human|real person|live agent|operator|someone|somebody)\b|\b(talk|speak) to (a )?(human|real person|live agent|operator|someone|somebody)\b|\bescalate (me|this|it)\b|\bi (want|need) (a )?(human|real person|live agent)\b/i;
const NEGATED_DOWN_RE = /\b(not|isn'?t|is not|aren'?t|never|no longer)\s+(completely\s+|totally\s+)?(down|an outage)\b|\bno outage\b|\bpayments? (are )?not failing\b|\bcan pay\b/i;
function hasDownEvidence(text = "") {
  const t = String(text);
  if (!DOWN_RE.test(t)) return false;
  // Strip negated clauses first: "not down, just slow" is not an outage.
  const cleaned = t.replace(/[^,.]*\b(not|isn'?t|is not|aren'?t|never|no longer|no)\b[^,.]*/gi, (clause) =>
    NEGATED_DOWN_RE.test(clause) ? "" : clause);
  return DOWN_RE.test(cleaned);
}

// Classify what the caller actually knows about impact.
// Returns "unknown" | "all" | "some" | "single" | "contradictory" | "stated".
function classifyImpact(text = "") {
  const t = String(text);
  const scopes = [ALL_RE.test(t), SOME_RE.test(t), SINGLE_RE.test(t)].filter(Boolean).length;
  if (scopes > 1) return "contradictory";
  if (hasDownEvidence(t) && MINOR_RE.test(t)) return "contradictory";
  if (UNKNOWN_RE.test(t) && scopes === 0) return "unknown";
  // "I don't know, maybe all customers" is unknown scope with a guess,
  // not confirmed all-customer impact.
  if (UNKNOWN_RE.test(t) && /\b(maybe|might|could be|possibly|perhaps)\b/i.test(t)) return "unknown";
  if (ALL_RE.test(t)) return "all";
  if (SOME_RE.test(t)) return "some";
  if (SINGLE_RE.test(t)) return "single";
  if (UNKNOWN_RE.test(t)) return "unknown";
  return "stated";
}

function detectSeverity(text = "", impactCertainty) {
  const t = String(text).toLowerCase();
  const certainty = impactCertainty || classifyImpact(t);
  // A service reported down / payments failing / data loss is SEV1
  // regardless of how many customers the caller can confirm.
  if (hasDownEvidence(t)) return "sev1";
  // Unknown scope must never quietly become low severity.
  if (certainty === "unknown") return "sev2";
  if (/(slow|latency|error rate|degraded|failing for many|database)/.test(t) || certainty === "some" || certainty === "all") return "sev2";
  if (certainty === "single" || MINOR_RE.test(t)) return "sev3";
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
  if (!state.impact) return "What is the customer impact right now? Are all customers affected, only some, or do you not know yet? Saying you do not know is fine — I will treat it as unknown, not low impact.";
  if (!state.started) return "When did this start, and did anything change just before it — a deploy, config change, or traffic surge?";
  return null;
}

function readBack(state) {
  const certainty = state.impactCertainty || classifyImpact(state.impact || "");
  const impactLine = certainty === "unknown"
    ? `customer impact is not confirmed yet — you said: "${state.impact}" — so I am treating scope as unknown, not low impact`
    : `customer impact: "${state.impact}"`;
  return `Before I page anyone, let me read that back. Service: ${state.service}. ${impactLine}. Started: ${state.started}. Is that correct? Say yes to page the team, or tell me what to fix. You can also say "human" at any time.`;
}

function createIncident(state, now = new Date()) {
  const certainty = state.impactCertainty || classifyImpact(state.impact || "");
  // Severity uses every utterance the caller made, not only the final
  // fields: "checkout is down" must not lose the word "down" when the
  // service is stored as just "checkout" (beta feedback, 28 Dec 2026).
  const downFlag = state.serviceDown ? " service down" : "";
  const severity = state.severity || detectSeverity(`${state.service} ${state.impact}${downFlag}`, certainty);
  const meta = SEVERITIES[severity];
  const id = `INC-${now.toISOString().slice(0, 10).replaceAll("-", "")}-${String(now.getUTCHours()).padStart(2, "0")}${String(now.getUTCMinutes()).padStart(2, "0")}`;
  return {
    id,
    service: state.service || "platform",
    impact: state.impact || "under investigation",
    impactCertainty: certainty,
    // Provisional = severity may rise once scope is confirmed; it never
    // starts low just because the caller could not confirm scope.
    provisional: certainty === "unknown",
    started: state.started || "just reported",
    severity: meta.label,
    page: meta.page,
    nextUpdateMinutes: meta.slaMinutes,
    status: "investigating",
    createdAt: now.toISOString(),
  };
}

function customerUpdate(incident, tone = "plain") {
  const scope = incident.impactCertainty === "unknown"
    ? " We are still confirming how many customers are affected, and we are treating this with urgency until we know."
    : "";
  if (tone === "executive") {
    return `${incident.id}: ${incident.severity}${incident.provisional ? " (provisional — impact scope unconfirmed)" : ""} on ${incident.service}. Impact: ${incident.impact}.${scope} We have paged the ${incident.page}. Next executive update in ${incident.nextUpdateMinutes} minutes.`;
  }
  if (tone === "technical") {
    return `${incident.id} ${incident.severity} ${incident.service}: ${incident.impact}. Impact certainty: ${incident.impactCertainty || "stated"}. Started: ${incident.started}. Status: investigating. Owner paged: ${incident.page}. Next update in ${incident.nextUpdateMinutes} minutes.`;
  }
  return `We are sorry — ${incident.service} is having a problem: ${incident.impact}.${scope} Our engineers are investigating now, and we will update you again within ${incident.nextUpdateMinutes} minutes. Reference: ${incident.id}.`;
}

function respond(state, utterance) {
  const text = String(utterance || "").trim();
  const lower = text.toLowerCase();
  const next = { ...state };
  if (!text) {
    return { state, reply: "Sorry, I did not catch that. Could you say it again?" };
  }
  if (/^(restart|start over|new incident)( please)?[.!]?$/.test(lower)) {
    return { state: {}, reply: "Cleared. Which service is affected?" };
  }
  // Track outage evidence as a flag, not raw history: a later correction
  // ("not down, just slow") must be able to clear it.
  if (hasDownEvidence(text)) next.serviceDown = true;
  else if (NEGATED_DOWN_RE.test(lower)) next.serviceDown = false;

  // 4. Human escalation wins over every other step, at any point.
  if (HUMAN_RE.test(lower)) {
    next.escalatedToHuman = true;
    const ref = next.incident ? ` Your reference is ${next.incident.id}.` : "";
    return {
      state: next,
      reply: `Of course — I am escalating you to a human now and passing over everything you have told me so far, so you do not have to repeat yourself.${ref} Please stay on the line.`,
    };
  }

  if (/^(hi|hello|hey)( there)?[.!]?$/.test(lower) && !next.service) {
    return { state: next, reply: "Hello, this is Incident Voice Relay. Tell me what is broken, and I will triage it and draft the customer update. Which service is affected? You can say \"human\" at any time to reach a person." };
  }

  if (next.incident) {
    if (/^(status|update|any update|what'?s the status)( please)?[.!?]?$/.test(lower) || /\b(status|update)\b.*\b(executive|boss|management)\b/.test(lower)) {
      return { state: next, reply: customerUpdate(next.incident, /executive|boss|management/.test(lower) ? "executive" : "plain") };
    }
    return { state: next, reply: `${next.incident.id} is already created and the ${next.incident.page} has been paged. Say "status" for the latest update, "human" for a person, or "restart" for a new incident.` };
  }

  // 2. Confirmation gate: nothing is paged until the caller confirms
  //    the read-back, or corrects it.
  if (next.awaitingConfirmation && !next.incident) {
    // "Yes, but ..." is a correction, never a confirmation: the whole
    // sentence must be heard before anyone is paged (beta feedback).
    const isCorrection = /\b(but|actually|wait|not quite|instead)\b/.test(lower);
    if (!isCorrection && /^(yes|yeah|yep|correct|that'?s right|confirm|go ahead)\b/.test(lower)) {
      next.awaitingConfirmation = false;
      next.incident = createIncident(next);
      const provisional = next.incident.provisional
        ? " Severity is provisional because impact scope is unconfirmed — it will only move up if confirmation shows wider impact, never down for lack of information."
        : "";
      return {
        state: next,
        reply: `Created ${next.incident.id}, ${next.incident.severity} for ${next.incident.service}. I have paged the ${next.incident.page}.${provisional} Customer update: ${customerUpdate(next.incident)} Say “status” any time for the latest update, “human” for a person, or “restart” for a new incident.`,
      };
    }
    if (/^(no|nope|wrong|not right)[.!]?$/.test(lower)) {
      return { state: next, reply: "No problem — what should I fix: the service, the customer impact, or when it started? Tell me the correct version and I will read it back again before paging anyone." };
    }
    // A correction updates only the field(s) it is about, then reads
    // back again for fresh confirmation.
    const cleaned = text.replace(/^(yes|yeah|yep|no|nope|correct|wrong)[, ]+(but |actually )?/i, "").replace(/^actually[, ]+/i, "").trim();
    const cleanedLower = cleaned.toLowerCase();
    const hasImpactScope = /\b(customer|customers|user|users|everyone|all|some|one|unknown|not sure)\b|don'?t know/.test(cleanedLower);
    const timeMatch = cleanedLower.match(/\b(?:started|start|began|since|at)\s+(?:at\s+)?(\d{1,2}:\d{2}(?:\s?[ap]m)?)/);
    const durationMatch = cleanedLower.match(/\b(\d+\s*(?:minutes?|mins?|hours?|hrs?)\s+ago|an hour ago|yesterday|this morning|this afternoon|just now)\b/);
    // "it is login, not checkout": ignore the negated service name.
    const serviceCorrection = detectService(cleaned.replace(/\bnot (the )?[a-z]+/gi, ""));
    if (serviceCorrection !== "platform" && serviceCorrection !== next.service &&
        /(it'?s|it is|service is|not the|not)\b/.test(cleanedLower) && !hasImpactScope && !timeMatch && !durationMatch) {
      next.service = serviceCorrection;
      return { state: next, reply: readBack(next) };
    }
    if ((timeMatch || durationMatch) && !hasImpactScope) {
      next.started = timeMatch ? `started at ${timeMatch[1]}` : durationMatch[1];
      return { state: next, reply: readBack(next) };
    }
    if (timeMatch) next.started = `started at ${timeMatch[1]}`;
    else if (durationMatch && /\b(started|start|began|since)\b/.test(cleanedLower)) next.started = durationMatch[1];
    next.impact = cleaned.slice(0, 180);
    next.impactCertainty = classifyImpact(next.impact);
    if (next.impactCertainty === "contradictory") {
      next.impact = null;
      next.impactCertainty = null;
      next.awaitingConfirmation = false;
      return { state: next, reply: "I want to get this right: that sounded like both wide impact and a single user. Which is it — all customers, some customers, one customer, or do you not know yet?" };
    }
    return { state: next, reply: readBack(next) };
  }

  if (!next.service) {
    next.service = detectService(text) === "platform" && text.length > 2 ? text.slice(0, 60) : detectService(text);
    // Caller may give everything in one breath: "checkout is down, all
    // customers cannot pay, started 10 minutes ago." Keep all of it.
    const certainty = classifyImpact(text);
    if (certainty !== "stated" && certainty !== "contradictory") {
      next.impact = text.slice(0, 180);
      next.impactCertainty = certainty;
    }
    const startedMatch = lower.match(/\b(started|began|since)\b[^,.]*/);
    if (startedMatch) next.started = startedMatch[0].slice(0, 120);
  }
  else if (!next.impact) {
    const certainty = classifyImpact(text);
    // 3. Contradiction: clarify, never silently pick the lower reading.
    if (certainty === "contradictory") {
      return { state: next, reply: "I want to get this right: that sounded like both wide impact and a single user. Which is it — all customers, some customers, one customer, or do you not know yet? Unknown is a safe answer; I will not treat it as low impact." };
    }
    next.impact = text.slice(0, 180);
    next.impactCertainty = certainty;
  }
  else if (!next.started) next.started = text.slice(0, 120);

  const q = nextQuestion(next);
  if (q) return { state: next, reply: q };

  // All three answers collected: read back and wait for confirmation.
  next.awaitingConfirmation = true;
  return { state: next, reply: readBack(next) };
}

module.exports = { SEVERITIES, classifyImpact, detectSeverity, detectService, createIncident, customerUpdate, readBack, respond };
