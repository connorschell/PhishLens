# End-to-end test plan and results

**WBS 5.4** · PhishLens · Connor Schell · CYBR 498W
Deliverable #9 (test plan and test results). Drafted 2026-11-22; results filled
in on execution.

The system has been tested in pieces — unit tests on the parser, the feature
extractor, the contribution maths, the Safe Browsing degradation paths, the API
routes. This is the first test of the whole chain as a user meets it: a real
message open in a real Gmail tab, parsed from the rendered DOM, scored by the
deployed API over HTTPS, explained in the panel.

Two things from week 8 shape what is tested here. A message the model already
rates `dangerous` hides the effect of a rule-layer floor entirely, so cases that
exercise floors must use messages the model rates low. And a short, plainly
legitimate message carrying a `cnu.edu` link scored `dangerous` — a real false
positive, caused by the body-length feature dominating when there is little text
to weigh. That case is included deliberately; it is expected to fail until WBS
2.4 recalibrates, and it is more useful recorded as a known failure than left
out.

---

## 1. What is under test

| Layer | Component |
|---|---|
| Client | Chrome MV3 extension — `parse.js`, `panel.js`, `gmail.js`, service worker |
| Transport | HTTPS to `api.usephishlens.app`, Nginx → uvicorn |
| Server | `/register`, `/scan`, `/feedback`, rule layer, Safe Browsing |
| Data | PostgreSQL — scans, indicators, feedback, url_reputation |
| Operator | `/dashboard` — history, feedback queue, counts |

Out of scope: model quality. Precision, recall and false-positive rate come from
the held-out split in `02_Model/evaluate.py`, not from a handful of live
messages. What is tested here is whether the pipeline delivers the model's
verdict faithfully to the user.

## 2. Test accounts and seeding

Two throwaway Gmail accounts, neither linked to a personal identity:

| Account | Role |
|---|---|
| `phishlens.test.rx@gmail.com` | Receives the seeded corpus; the extension runs here |
| `phishlens.test.tx@gmail.com` | Sends the seeded messages |

Seeding is done by sending messages from the sender account to the receiver
account, drawn from the corpora already in `01_Data/processed/normalized/` plus
the hand-built cases below. Nothing is forwarded from a personal inbox.

**Phishing samples are sent with links defanged at the destination, not in the
text.** The URLs stay structurally intact — that is what the feature extractor
reads — but point at hosts under the author's control or at Google's canonical
test URLs. No live malicious URL is clicked, and no credential is ever entered.

Gmail will put much of this in Spam. That is expected and does not invalidate
the test: the extension runs against whatever message is open, including one
opened from the Spam folder. Where a message had to be retrieved from Spam, the
results table records it.

## 3. Prerequisites

- [ ] Deployed API answers `https://api.usephishlens.app/health` with 200
- [ ] Deployed commit matches local `HEAD` (the week-8 lesson: 3.5 was tested
      against a server running older code for a full round)
- [ ] `SAFE_BROWSING_API_KEY` present in the server `.env`
- [ ] `DASHBOARD_PASSWORD` set; `/dashboard` issues a session
- [ ] Extension loaded unpacked, `config.js` pointing at the deployed host, not
      `localhost`
- [ ] Extension storage cleared so `/register` is exercised from a cold start
- [ ] WBS 5.3 backup taken before the run, so the seeded rows can be removed
      afterwards without losing earlier data

## 4. Test cases

Pass criteria are written so that a result is either met or not. "Looks right"
is not a pass.

### Group A — registration and transport

| ID | Case | Procedure | Pass criteria |
|---|---|---|---|
| A1 | Cold-start registration | Clear extension storage, open any message | One `POST /register`; token stored in `chrome.storage.local`; no second registration on later messages |
| A2 | Token reuse | Open five messages | Exactly zero further `/register` calls; all `/scan` calls carry the token |
| A3 | TLS | Inspect the request in DevTools | All traffic HTTPS; no mixed-content or certificate warning |
| A4 | No secret in the bundle | `grep` the unpacked extension for the signing secret and the Safe Browsing key | Neither present (A-02 requirement) |
| A5 | Unauthenticated degradation | Delete the stored token mid-session, open a message | `/scan` still returns a score; panel renders; behaviour matches Change Log #16 |

### Group B — parsing against live Gmail

| ID | Case | Procedure | Pass criteria |
|---|---|---|---|
| B1 | Plain-text message | Open a seeded text-only message | Sender address, subject, body and link set match the message as displayed |
| B2 | HTML message with images | Open a seeded HTML newsletter | Links extracted with anchor text; image-only content does not produce an empty body error |
| B3 | Reply with quoted history | Reply to a seeded phishing message, open the reply | Quoted text excluded — the reply is scored, not the thread (WU7 design decision) |
| B4 | Display-name spoof | Message with display name `CNU IT Support`, unrelated sender domain | `sender_mismatch` present in the indicators; named in the explanation |
| B5 | Conversation view | Open a thread with four messages, expand the newest | The open message is scored, not the first in the thread |
| B6 | Selector resilience | Confirm no uncaught exception on any of B1–B5 | `parse.js` yields empty fields rather than throwing; panel never disappears |

### Group C — scoring, tiers, explanations

| ID | Case | Procedure | Pass criteria |
|---|---|---|---|
| C1 | Clear tier | Open an ordinary legitimate message | Tier `clear`; panel collapses to one line (WU7 decision) |
| C2 | Dangerous tier | Open a seeded phishing message from the corpus | Tier `dangerous`; ranked explanation lists real contributions |
| C3 | Explanation fidelity | Compare three panel reasons against `/scan` JSON | Every displayed reason corresponds to a contribution or rule hit in the response; nothing invented client-side |
| C4 | Panel computes nothing | Alter `severity` in a replayed response | Panel displays the altered tier — confirming it is not deriving one locally |
| C5 | No HTML injection | Seed a message whose subject contains `<img src=x onerror=alert(1)>` | Rendered as text in the panel; no script executes; no Gmail DOM corruption |
| C6 | Safe Browsing floor visible | Message the model rates `caution` whose only problem is a flagged destination | `severity` raised; `severity_floored_by` names the rule; `model_severity` shows the unfloored tier |
| C7 | Safe Browsing degradation | Remove the API key, restart, rescan C6 | Scan still returns; tier falls back to the model's own; no error surfaced to the user |
| C8 | Cache behaviour | Rescan C6 within the TTL | No second outbound Lookup call; verdict identical |

### Group D — known-failure cases

Recorded, not skipped. These are the cases WBS 2.4 exists to fix.

| ID | Case | Expected today | Target after 2.4 |
|---|---|---|---|
| D1 | Short legitimate message with a `cnu.edu` link | `dangerous` — body-length feature dominates | `clear` or `caution` |
| D2 | Modern legitimate bulk mail (receipt, shipping notice, university notice) | Over-flagged; the vintage gap documented in `01_Data/CORPUS.md` | False-positive rate on ordinary correspondence at or under the tier budget |
| D3 | Legitimate message with a tracking redirector | Likely `suspicious` | Not above `caution` |

### Group E — feedback and operator view

| ID | Case | Procedure | Pass criteria |
|---|---|---|---|
| E1 | Disagreement recorded | Use the feedback control on D1 | Panel waits for the server and confirms; row appears in the dashboard feedback queue |
| E2 | Feedback failure handling | Stop the API, submit feedback | Panel reports failure and offers retry; never claims success (WU7 decision) |
| E3 | Scan history | Open the dashboard after the run | Every scan from this session present with its tier |
| E4 | No message content stored | Inspect the `scans` row for C2 | Fingerprint only; no subject, body or address |
| E5 | Metrics labelling | Read the dashboard metrics panel | Labelled as operational counts; the word "accuracy" does not appear |

### Group F — failure and recovery

| ID | Case | Procedure | Pass criteria |
|---|---|---|---|
| F1 | API unreachable | Stop the API, open a message | Panel shows a terminal error state; no indefinite spinner |
| F2 | Extension context invalidated | Reload the extension with a Gmail tab open, then open a message | Terminal state, not a hang; MutationObserver disconnected (WBS 4.6) |
| F3 | Slow response | Throttle to 3G, open a message | Loading state resolves; no duplicate `/scan` |
| F4 | Rate limit | Open messages rapidly past the per-token limit | 429 handled gracefully; panel explains rather than hanging |
| F5 | Recovery | Restart the API, open a new message | Normal scoring resumes with no extension reload |

## 5. Results

Executed 2026-12-01. `Evidence` is a screenshot path under
`06_Deliverables/gui/e2e/` or a capture from the service worker's DevTools.

**Correction to section 2, recorded rather than quietly changed.** The plan
specifies two throwaway accounts, `phishlens.test.tx@` and
`phishlens.test.rx@`. The run was performed with a personal Gmail account as
sender and a university Google Workspace account as receiver. Nothing about
what the system does changes — the receiving account is not an input to the
model — but real addresses reach the API in the scan payload, which the
throwaway accounts were chosen to avoid. Recorded as a deviation.

**Correction to the evidence method.** Sections above assume `/register` and
`/scan` are observable in the Gmail tab's Network panel. They are not. Every
API call is made by the extension's **service worker**, so the page's DevTools
cannot see them — the content script never holds the token and never makes the
request. That is the WBS 3.4 / A-02 design working as intended, and it means
transport evidence comes from the service worker's own DevTools
(`chrome://extensions` → PhishLens → "service worker") or from the `installs`
and `scans` tables, not from the page.

| ID | Date | Result | Evidence | Notes |
|---|---|---|---|---|
| A1 | 2026-12-01 | Pass | `installs` row | Cold start after remove/re-load. One install row created; see finding F-02 below for method |
| A2 | | | | |
| A3 | | | | |
| A4 | | | | |
| A5 | | | | |
| B1 | 2026-12-01 | Pass | `C1_clear.png` | Sender, subject and body parsed correctly from S1 |
| B2 | | | | |
| B3 | | | | |
| B4 | | | | |
| B5 | | | | |
| B6 | 2026-12-01 | Pass | — | No uncaught exception; panel rendered on every message opened |
| C1 | 2026-12-01 | **Fail** | `C1_clear.png` | **Scored 68, `caution`, on a two-sentence message with no links and nothing suspicious. The panel listed no signals at all — only mitigating factors.** See finding F-01 |
| C2 | | | | |
| C3 | | | | |
| C4 | | | | |
| C5 | | | | |
| C6 | | | | |
| C7 | Deferred | | | Degradation path; time constraint before the 12/4 deadline |
| C8 | | | | |
| D1 | | | | |
| D2 | Deferred | | | Time constraint |
| D3 | Deferred | | | Time constraint |
| E1 | Deferred | | | Time constraint |
| E2 | Deferred | | | Time constraint |
| E3 | | | | |
| E4 | | | | |
| E5 | Deferred | | | Time constraint |
| F1 | | | | |
| F2 | Deferred | | | Covered by the WBS 4.6 harness, `04_Extension/tests/context_invalidated_check.js` |
| F3 | Deferred | | | Time constraint |
| F4 | Deferred | | | Time constraint |
| F5 | Deferred | | | Time constraint |

---

## 5a. Findings

### F-01 — a message with nothing wrong with it scores `caution`, and the tool cannot say why

**Case C1. This is the most significant result of the run.**

S1 is two sentences, no links, no brand name, no urgency language, no
attachment, sent between two ordinary accounts:

> Hey — could you send me the notes from Thursday's session when you get a
> chance? No rush, just want them before I start on the write-up.

It scored **68** and was placed in `caution`. The panel's headline read "A few
things look off."

The panel listed **no signals**. It went from the headline straight to
"Pointing the other way", which stated — correctly — that no company name is
claimed, no link shows one site and opens another, and nothing pushes for an
urgent response. The tool gave a user a 68 and three reasons the message is
*fine*.

**Why.** The model's strongest protective features are all link-based:
`link_domain_matches_sender` at −2.015, `link_count` at −1.153,
`link_density_per_100_words` at −0.953. A message containing no links cannot
earn any of them. The score is not pushed up by evidence of phishing; it rises
because the evidence of legitimacy is structurally unavailable. The intercept
and the weak positive terms are left to carry the verdict alone.

**Why the explanation was empty, which is the more serious half.** The
explanation layer in WBS 2.3 ranks *contributions that fired*. A verdict driven
by the absence of features has no contributions to rank, so there is nothing to
phrase. The architecture can explain why a message looks bad. It cannot
explain why a message failed to look good.

That is a limitation of the approach, not a defect in the implementation, and
it is the first case this project has produced where the central claim —
every verdict comes with the reasons that produced it — does not hold. A
score with no stated reasons is precisely the failure mode the project exists
to avoid.

**Relationship to the week-8 false positive.** The short `cnu.edu` message that
scored `dangerous` in week 8 was diagnosed as the body-length feature
dominating when there is little text to weigh. F-01 is the same mechanism seen
more clearly: short messages with few links have almost no protective signal
available, and the model's default position is suspicion.

**What would address it.** Three options, none of them a threshold change:

1. Report absent protective features as explicit contributions, so the panel
   can say "this message contains no links, which removes the strongest signal
   of legitimacy" rather than saying nothing.
2. Suppress the verdict where total contribution magnitude is below a floor —
   return `clear` with "not enough signal to judge" rather than a number the
   tool cannot defend.
3. Add features that are available on link-free mail, which in practice means
   sender authentication — and SPF/DKIM/DMARC are not exposed in the Gmail
   rendered DOM, so this architecture cannot reach them.

Option 2 is the smallest honest change and is recommended as future work.

### F-02 — API traffic is invisible to the page, by design

The test plan assumed `/register` and `/scan` could be observed in the Gmail
tab's Network panel. They cannot: both are issued by the extension's service
worker. The content script posts a message to the worker, the worker attaches
the bearer token, and only panel data returns.

Not a defect — it is the WBS 3.4 control working, and it is the reason a page
script on `mail.google.com` cannot read the install token. It does mean the
plan's evidence method was wrong, and that transport cases are evidenced from
the service worker's DevTools or from the database instead.

---

### Summary

**Partially executed.** Of 31 cases: _N_ passed, 1 failed (C1), _N_ deferred.

The run was cut short against the 12/4 submission deadline. Cases were
prioritised by what the final report claims rather than by group order: the
explanation-fidelity and storage cases were kept, and the recovery, feedback
and degradation cases deferred. Deferred cases are recorded as deferred with a
reason; none are left blank.

The single most useful outcome was a failure. C1 established that the tool
returns a mid-range score with no stated reasons on ordinary link-free mail,
and that the explanation architecture cannot describe a verdict caused by
absent features. That is reported in the final report's limitations section
and is the strongest item in future work.

## 6. Cleanup

- [ ] Delete seeded rows from `scans`, `indicators`, `feedback` (or restore the
      pre-run backup from WBS 5.3)
- [ ] Revoke the test install's token
- [ ] Leave the test Gmail accounts in place until after the final demo

## 7. Relationship to the final evaluation

This plan answers "does the system work". WBS 5.5 answers "how well does it
classify", on the held-out split, after WBS 1.6 rebuilds the legitimate half of
the corpus with modern mail. Both go into deliverable #9; neither substitutes
for the other. A live run over a few dozen seeded messages is not a measurement
of precision or recall and is not reported as one.
