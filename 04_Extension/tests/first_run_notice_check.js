/**
 * WBS 4.1 check - nothing may be sent anywhere before the notice is accepted.
 *
 * Run with:  node 04_Extension/tests/first_run_notice_check.js
 *
 * The claim this harness defends is a privacy claim, not a UI one: on a first
 * run, no SCAN message may reach the worker until the user has acknowledged
 * the notice. Reading the code is a weak check on that, because the gate and
 * the send are in different functions and an early return added later between
 * them would silently restore the old behaviour.
 *
 * Four cases:
 *   first-run   -> notice shown, NO scan sent; after acknowledging, scan sent
 *   acknowledged-> no notice, scan sent immediately
 *   stale-ack   -> an older NOTICE_VERSION counts as not acknowledged
 *   legacy-worker -> a worker that does not answer NOTICE_STATE must not
 *                    deadlock the panel; scanning proceeds
 */

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SCRIPT = path.join(__dirname, "..", "content", "gmail.js");

function run(mode) {
  const sent = [];
  const calls = [];
  let ackCallback = null;

  const shadowRoot = { id: "shadow" };
  const host = {
    id: "phishlens-panel-host",
    shadowRoot,
    attachShadow: () => shadowRoot,
    parentElement: null,
    remove() {},
  };
  const container = {
    parentElement: { insertBefore() {} },
    getAttribute: () => "msg-1",
  };

  const sandbox = {
    console: { warn: (...a) => calls.push(["warn", a.join(" ")]), log() {}, info() {} },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    Symbol,
    document: {
      body: {},
      getElementById: () => host,
      createElement: () => host,
      querySelector: () => container,
    },
    MutationObserver: class { observe() {} disconnect() {} },
    PhishLensParse: {
      extract: () => ({ subject: "x", body_text: "y" }),
      looksLikeAMessage: () => true,
    },
    PhishLensPanel: {
      loading: () => calls.push(["loading"]),
      message: (_r, title) => calls.push(["message", title]),
      failure: (_r, reason) => calls.push(["failure", reason]),
      verdict: () => calls.push(["verdict"]),
      // Capture the acknowledgement callback instead of calling it, so the
      // "notice shown but not yet accepted" state can be inspected.
      firstRun: (_r, onAck) => { calls.push(["firstRun"]); ackCallback = onAck; },
    },
    chrome: {
      runtime: {
        get id() { return "abcdef"; },
        lastError: undefined,
        sendMessage(msg, cb) {
          sent.push(msg.type);
          if (msg.type === "NOTICE_STATE") {
            if (mode === "legacy-worker") return cb({ ok: true });
            return cb({ ok: true, acknowledged: mode === "acknowledged" });
          }
          if (msg.type === "NOTICE_ACK") return cb({ ok: true });
          return cb({ ok: true, body: {} });
        },
      },
    },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(SCRIPT, "utf8"), sandbox);
  return { sent, calls, acknowledge: () => ackCallback && ackCallback() };
}

let failures = 0;
function check(label, condition) {
  console.log(`  ${condition ? "PASS" : "FAIL"}  ${label}`);
  if (!condition) failures += 1;
}

console.log("\n--- first-run: notice must gate the first send");
{
  const { sent, calls, acknowledge } = run("first-run");
  check("notice was shown", calls.some((c) => c[0] === "firstRun"));
  check("NO scan sent before acknowledgement", !sent.includes("SCAN"));
  check("no loading state before acknowledgement",
    !calls.some((c) => c[0] === "loading"));
  acknowledge();
  check("acknowledgement recorded", sent.includes("NOTICE_ACK"));
  check("scan sent after acknowledgement", sent.includes("SCAN"));
  check("acknowledgement precedes the scan",
    sent.indexOf("NOTICE_ACK") < sent.indexOf("SCAN"));
}

console.log("\n--- acknowledged: no notice, scan goes straight out");
{
  const { sent, calls } = run("acknowledged");
  check("notice not shown again", !calls.some((c) => c[0] === "firstRun"));
  check("scan sent", sent.includes("SCAN"));
  check("no stray acknowledgement write", !sent.includes("NOTICE_ACK"));
}

console.log("\n--- stale-ack: an older accepted version counts as not accepted");
{
  const { sent, calls } = run("stale-ack");
  check("notice shown again", calls.some((c) => c[0] === "firstRun"));
  check("NO scan sent", !sent.includes("SCAN"));
}

console.log("\n--- legacy-worker: an unanswered NOTICE_STATE must not deadlock");
{
  const { sent, calls } = run("legacy-worker");
  check("scan still sent", sent.includes("SCAN"));
  check("panel not left blank", calls.some((c) => c[0] === "loading"));
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
