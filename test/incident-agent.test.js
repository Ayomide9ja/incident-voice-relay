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

test("customer update tones", () => {
  const inc = createIncident({ service: "login", impact: "users cannot log in", started: "now" });
  assert.match(customerUpdate(inc, "plain"), /sorry/i);
  assert.match(customerUpdate(inc, "executive"), /executive update/i);
});
