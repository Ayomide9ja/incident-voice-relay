const test = require("node:test");
const assert = require("node:assert/strict");
const { classifyImpact, detectSeverity, respond, customerUpdate, createIncident } = require("../src/incident-agent");

test("severity detection", () => {
  assert.equal(detectSeverity("checkout down, all customers cannot pay"), "sev1");
  assert.equal(detectSeverity("api latency, some customers degraded"), "sev2");
});

test("unknown impact is not low impact", () => {
  assert.equal(classifyImpact("I don't know how many customers"), "unknown");
  // Unknown scope floors at provisional SEV2, never SEV3/SEV4.
  assert.equal(detectSeverity("website problem, I don't know how many customers"), "sev2");
  // A service reported down is SEV1 even when scope is unconfirmed.
  assert.equal(detectSeverity("checkout is down, not sure how many customers"), "sev1");
  const inc = createIncident({ service: "website", impact: "errors, don't know how many customers", started: "now" });
  assert.equal(inc.impactCertainty, "unknown");
  assert.equal(inc.provisional, true);
  assert.match(customerUpdate(inc, "plain"), /still confirming how many customers/i);
});

test("contradictory impact asks for clarification, creates nothing", () => {
  assert.equal(classifyImpact("all customers affected, only one user though"), "contradictory");
  let s = {};
  let out = respond(s, "login"); s = out.state;
  out = respond(s, "all customers cannot log in, actually only one user"); s = out.state;
  assert.match(out.reply, /Which is it/i);
  assert.equal(s.impact, undefined);
  assert.equal(s.incident, undefined);
});

test("full triage reads back before paging, then creates on confirmation", () => {
  let s = {};
  let out = respond(s, "checkout is down"); s = out.state;
  out = respond(s, "all customers cannot pay"); s = out.state;
  out = respond(s, "started 10 minutes ago after a deploy"); s = out.state;
  // Read-back gate: nothing paged yet.
  assert.match(out.reply, /read that back/i);
  assert.match(out.reply, /checkout/);
  assert.equal(s.incident, undefined);
  out = respond(s, "yes"); s = out.state;
  assert.match(out.reply, /Created INC-/);
  assert.match(out.reply, /SEV1/);
  assert.ok(s.incident);
});

test("correction at read-back is re-read, not paged", () => {
  let s = {};
  let out = respond(s, "api"); s = out.state;
  out = respond(s, "some customers seeing errors"); s = out.state;
  out = respond(s, "started an hour ago"); s = out.state;
  out = respond(s, "actually I don't know how many customers"); s = out.state;
  assert.match(out.reply, /unknown, not low impact/i);
  assert.equal(s.incident, undefined);
  out = respond(s, "yes"); s = out.state;
  assert.equal(s.incident.severity, "SEV2");
  assert.equal(s.incident.provisional, true);
});

test("down evidence survives the dialogue, unknown impact still SEV1", () => {
  // End-to-end version of the beta trace: storing service="checkout"
  // must not lose the word "down" before severity is decided.
  let s = {};
  let out = respond(s, "checkout is down"); s = out.state;
  out = respond(s, "I don't know how many customers"); s = out.state;
  out = respond(s, "started 20 minutes ago"); s = out.state;
  assert.match(out.reply, /read that back/i);
  out = respond(s, "yes"); s = out.state;
  assert.equal(s.incident.severity, "SEV1");
  assert.equal(s.incident.provisional, true);
});

test("yes-but at read-back is a correction, not confirmation", () => {
  let s = {};
  let out = respond(s, "checkout"); s = out.state;
  out = respond(s, "all customers affected"); s = out.state;
  out = respond(s, "started an hour ago"); s = out.state;
  out = respond(s, "yes, but actually only one customer"); s = out.state;
  assert.equal(s.incident, undefined);
  assert.match(out.reply, /read that back/i);
  out = respond(s, "yes"); s = out.state;
  assert.equal(s.incident.severity, "SEV3");
});

test("time correction updates start time, not impact", () => {
  let s = {};
  let out = respond(s, "api"); s = out.state;
  out = respond(s, "some customers seeing errors"); s = out.state;
  out = respond(s, "started at 2:50"); s = out.state;
  out = respond(s, "yes, but it started at 2:15, not 2:50"); s = out.state;
  assert.equal(s.incident, undefined);
  assert.match(out.reply, /2:15/);
  assert.match(out.reply, /some customers seeing errors/);
  out = respond(s, "yes"); s = out.state;
  assert.equal(s.incident.started, "started at 2:15");
});

test("caller can reach a human at any point", () => {
  let out = respond({}, "human please");
  assert.match(out.reply, /escalating you to a human/i);
  assert.equal(out.state.escalatedToHuman, true);
  // Also mid-triage, without finishing the questions.
  let s = {};
  out = respond(s, "checkout"); s = out.state;
  out = respond(s, "get me a real person"); s = out.state;
  assert.match(out.reply, /escalating you to a human/i);
  assert.equal(s.incident, undefined);
});

test("audit: negated outage is not SEV1, correction can clear down", () => {
  let s = {}, out;
  for (const x of ["checkout is not down, just slow", "some customers", "now", "yes"]) { out = respond(s, x); s = out.state; }
  assert.equal(s.incident.severity, "SEV2");
  s = {};
  for (const x of ["checkout is down", "I don't know how many customers", "now",
    "yes but actually it is not down, only one customer", "yes"]) { out = respond(s, x); s = out.state; }
  assert.equal(s.incident.severity, "SEV3");
});

test("audit: human error does not escalate, unknown guess stays unknown", () => {
  let out = respond({}, "human error broke checkout");
  assert.equal(out.state.escalatedToHuman, undefined);
  assert.equal(classifyImpact("I don't know, maybe all customers"), "unknown");
});

test("audit: service and duration corrections update the right field", () => {
  let s = {}, out;
  for (const x of ["checkout", "some customers", "now", "yes but it is login not checkout", "yes"]) { out = respond(s, x); s = out.state; }
  assert.equal(s.incident.service, "login");
  assert.equal(s.incident.impact, "some customers");
  s = {};
  for (const x of ["api", "some customers", "an hour ago", "actually 30 minutes ago", "yes"]) { out = respond(s, x); s = out.state; }
  assert.equal(s.incident.started, "30 minutes ago");
  assert.equal(s.incident.impact, "some customers");
  s = {};
  for (const x of ["api", "some customers", "now", "no, it started at 2:15", "yes"]) { out = respond(s, x); s = out.state; }
  assert.equal(s.incident.started, "started at 2:15");
});

test("audit: empty utterance, restart variants, one-breath triage", () => {
  let out = respond({}, "");
  assert.match(out.reply, /did not catch/i);
  assert.equal(out.state.service, undefined);
  let s = {};
  for (const x of ["api", "some customers", "now", "yes", "restart please"]) { out = respond(s, x); s = out.state; }
  assert.match(out.reply, /Cleared/);
  assert.equal(s.incident, undefined);
  s = {};
  out = respond(s, "checkout is down, all customers cannot pay, started 10 minutes ago"); s = out.state;
  assert.match(out.reply, /read that back/i);
  out = respond(s, "yes"); s = out.state;
  assert.equal(s.incident.severity, "SEV1");
});

test("customer update tones", () => {
  const inc = createIncident({ service: "login", impact: "users cannot log in", started: "now" });
  assert.match(customerUpdate(inc, "plain"), /sorry/i);
  assert.match(customerUpdate(inc, "executive"), /executive update/i);
});
