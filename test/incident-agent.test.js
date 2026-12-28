const test = require("node:test");
const assert = require("node:assert/strict");
const { detectSeverity, respond, customerUpdate, createIncident } = require("../src/incident-agent");

test("severity detection", () => {
  assert.equal(detectSeverity("checkout down, all customers cannot pay"), "sev1");
  assert.equal(detectSeverity("api latency, some customers degraded"), "sev2");
});

test("full triage conversation creates incident", () => {
  let s = {};
  let out = respond(s, "checkout is down"); s = out.state;
  out = respond(s, "all customers cannot pay"); s = out.state;
  out = respond(s, "started 10 minutes ago after a deploy"); s = out.state;
  assert.match(out.reply, /Created INC-/);
  assert.match(out.reply, /SEV1/);
  assert.ok(s.incident);
});

test("customer update tones", () => {
  const inc = createIncident({ service: "login", impact: "users cannot log in", started: "now" });
  assert.match(customerUpdate(inc, "plain"), /sorry/i);
  assert.match(customerUpdate(inc, "executive"), /executive update/i);
});
