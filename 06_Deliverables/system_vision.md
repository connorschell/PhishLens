# System vision

**Task A-20 · Deliverable #2 and #7** · PhishLens · Connor Schell · CYBR 498W
Written 2026-11-30, against the delivered system.

---

## 1. The problem

Phishing defence in a webmail client is binary and silent. A message is either
filtered into Spam or it is not, and when it reaches the inbox the user is given
no reason to doubt it. The decision has been made for them by a system that does
not explain itself, and the only signal they have left is their own judgement —
exercised on a message that has already passed a filter, which makes it look
safer, not less safe.

That is the gap. A spam filter's job is to remove mail. It is not to teach, and
it cannot: a verdict with no reasoning behind it transfers no skill to the
person reading it. The messages that reach an inbox are, by construction, the
ones a filter could not confidently classify, and those are exactly the ones
where a human needs help deciding.

## 2. What PhishLens is

A Chrome extension that reads the message currently open in the Gmail web
client, scores it, and shows the person **why**.

The panel appears above the message body with four things: a score, a severity
tier, a one-sentence headline naming the strongest signal, and a ranked list of
the specific signals that produced the score — each as a plain sentence, each
with its share of the evidence. It also names the signals pointing the other
way, because a tool that only lists what is wrong is an accusation rather than
an explanation.

It never blocks, never deletes, never moves a message. The user decides. The
tool's job is to make the decision an informed one.

## 3. Who it is for

| Stakeholder | What they get |
|---|---|
| The person reading mail | A reason, not a verdict. Over time, a transferable sense of what to look at — sender domain, link destination, urgency framing |
| A security-aware student or professional | A second opinion on a message that already passed Gmail's filter |
| An operator running an install | A dashboard of scan history and disagreements, with no access to message content |
| A grader or reviewer | An exact, checkable chain from the number on screen back to the model that produced it |

Full treatment in `06_Deliverables/stakeholders.md` and `user_stories.md`.

## 4. The defining constraint

**Every reason shown to the user is derived from the model's own arithmetic.**

The score comes from an L2-regularised logistic regression over 43 named
features. Because the model is linear in standardised feature space, the score
decomposes exactly into per-feature contributions — no approximation, no
surrogate model, no post-hoc narrator. The reconstruction is asserted over the
entire held-out split to a worst error of 1.6e-14.

Three things follow from that, and they are the shape of the whole system:

1. **No LLM anywhere in the scoring path.** Not as the scorer, not as the
   explainer. An LLM explanation has no provable relationship to the verdict,
   and would put message content in front of a third party in a system whose
   database was deliberately built so it cannot hold message content.
2. **Every feature is a sentence.** No bag-of-words, no embeddings. A
   contribution from either is unexplainable, and explanation is the product.
3. **The better classifier was measured and rejected.** A gradient-boosted
   ensemble on the same features reaches 0.9886 PR AUC against the shipped
   model's 0.8854. Ten points of PR AUC is the measured price of being able to
   prove why, and it is a price this project pays on purpose.

Alongside the model sits a **deterministic rule layer** for facts that should
fire regardless of model probability — link text disagreeing with link
destination, a Google Safe Browsing hit on a destination. A rule can raise the
severity tier but never lower one, and when it raises one, `severity_floored_by`
names the rule and `model_severity` still shows what the model alone said.

## 5. How it fits together

```
Gmail page (DOM)
  → content script: parse.js reads sender, subject, body, links
  → service worker: holds the per-install token, makes every API call
  → HTTPS → Nginx (TLS) → FastAPI
      → parse → 43 features → logistic model → exact contributions
      → rule layer (incl. cached Safe Browsing lookup)
      → PostgreSQL: measurements, score, tier, explanation — never content
  → panel.js renders the response. It computes nothing.
```

Two rules govern the client. The panel derives no verdict of its own — score,
tier, headline and bar widths all arrive from the server, because a panel that
computed a tier could disagree with the model and show a verdict nothing
produced. And every server string is inserted as text, never markup: the server
is trusted, a message body is not, and nothing originating in an email may
become live HTML inside Google's page.

The install token lives in the service worker, never in the content script. The
content script runs inside Gmail's page alongside a great deal of code not under
this project's control.

## 6. What it does not claim

- **It is not a filter.** It does not stop anything reaching the inbox.
- **It is not a verdict.** Four severity tiers, not a binary flag, and a
  `clear` tier that collapses to a single line rather than announcing itself.
- **The token is not identity.** It identifies an installation, not a person,
  and anyone can call `/register` and get one. What it buys is isolation and
  revocability, not unforgeability (`00_Admin/auth-design-revision.md`).
- **It does not catch everything.** 16.1% of held-out phishing is scored
  `clear`. That miss rate is stated rather than buried.
- **It cannot see sender authentication.** SPF, DKIM and DMARC are not exposed
  in the Gmail rendered DOM, so the single largest remaining class of false
  positive — legitimate mail sent on a sender's behalf by a third party — cannot
  be resolved by this architecture.

## 7. Success criteria, and where they landed

| Criterion | Result |
|---|---|
| Precision, recall, FP rate reported; accuracy never | Met. 75.5% / 83.9% / 12.2% on ordinary correspondence |
| Explanations traceable to model contributions | Met. Exact decomposition, error 1.6e-14 |
| Severity tiers justified by a false-positive budget | Met, with the 2× out-of-sample overshoot reported rather than tuned away |
| No client-side secret | Met. Per-install tokens, hashed at rest |
| No message content stored | Met. Enforced by the absence of columns, not by discipline |
| Deployed over HTTPS with a valid certificate | Met. `https://api.usephishlens.app` |

Full figures: `06_Deliverables/final_metrics.md`.

---

# Interface: mockups against what was built

**Deliverable #7.** The mockups are `06_Deliverables/gui/mockups/panel_and_dashboard_mockups.html`
(task A-19, drawn 2026-11-02 against API contract v0.3.0, before WBS 4.3). They
were explicitly drawn "for review, not implemented". This section records where
the delivered interface differs and why.

### Resolved as drawn

The mockups closed with three questions deliberately left open. All three were
settled during the build, and all three landed where the mockup leaned.

| Open question | Decision | Where |
|---|---|---|
| Panel above the message body, or floating right? | Above the body, in a shadow root. It survives Gmail markup changes better | WBS 4.3 |
| `clear` tier: collapsed one-liner, or nothing? | Collapsed one-liner. A panel that announces itself on every message is one users stop seeing — including on the message that matters | WBS 4.3, WU7 |
| Dashboard authentication | **Diverged** — see below | WBS 4.5, WU8 |

### Divergences

**1. Dashboard authentication is an operator password, not the install token.**
The mockup proposed "a read-only view scoped to the install, using the token the
extension already holds". That is wrong, and building it made the reason plain:
the per-install token is deliberately scoped to one install's own rows and lives
in `chrome.storage.local` on an ordinary user's machine. Giving it authority
over anyone else's history would undo exactly the isolation the A-02 design was
built to provide. The dashboard has its own password, exchanged once for an
HMAC-signed session token that carries its own expiry — stateless, so no session
table, and self-expiring, so a dashboard left open on a lab machine stops
working rather than remaining a standing grant. It fails closed: with the
password or signing secret unset, every route under it returns 503.
*Change Log #41.*

**2. The dashboard metrics panel is labelled as operational counts.** The mockup
drew "Precision 0.94 · Recall 0.89 · False positive rate 0.021 — held-out
split". The delivered panel does not show model evaluation figures at all. Two
reasons. Those placeholder numbers were never real, and the actual held-out
figures are 0.755 / 0.839 / 0.122. And a live dashboard is the wrong place for
them: evaluation belongs to a sealed held-out split in `02_Model/evaluate.py`,
not to whatever happens to have been scanned today. What the panel shows instead
is operational counts, labelled as such, with the disagreement figure labelled
as user-reported. The word "accuracy" appears nowhere in the interface — the
label is in the product, not only in the report.

**3. The dashboard lives in the backend, not under `04_Extension/dashboard/`.**
The WBS placed it in the extension directory. It is a server-rendered page plus
four API routes — not code Gmail loads — so it was built at
`03_Backend/app/static/dashboard/` with routes in `03_Backend/app/routes/dashboard.py`.
*Change Log #41.*

**4. A fifth non-verdict state exists that the mockups do not show.** The
mockups drew four of the six contract statuses: scoring, scored-but-not-recorded,
rate-limited, unreachable. WBS 4.6 added a terminal state for *extension context
invalidated* — when the extension is reloaded under an open Gmail tab, the
content script keeps running but its connection to the extension is severed and
`chrome.runtime.sendMessage` throws synchronously, so the callback never fires
and the panel sits on its loading state forever. A spinner reads as "still
checking" on a message that was never checked, which is worse than an error.
Every call to the worker now routes through one guarded helper, and the terminal
state also disconnects the MutationObserver.

**5. Floor advice follows the tier it produced.** The mockups and the first
implementation used a fixed closing string, "treat links and attachments here as
untrusted", written when every rule floor was `suspicious`. WBS 3.5 introduced
the first `dangerous` floor — a confirmed Safe Browsing hit on a destination —
and telling someone a confirmed malware link is merely untrusted understates it.
The advice is now selected by the tier that resulted. *Within Change Log #15 /
WBS 3.5.*

**6. `model_severity` is shown beside `severity`.** Not in the mockups, because
the Safe Browsing floor postdates them. It exists because a message the model
already rates `dangerous` hides a floor's effect entirely — found while verifying
3.5 live, where a null `severity_floored_by` looked like a defect and was in fact
the floor correctly declining to report a raise it did not perform.

**7. The feedback confirmation is not optimistic.** The mockup shows the
post-submission state without specifying its timing. The delivered control waits
for the server's answer and reports which happened, rather than showing a
thank-you immediately. Telling someone their report was recorded and then
dropping it breaks the only promise the control makes. A 409 on a repeat
submission is treated as success, as drawn.

### Screenshots

| File | Shows | Status |
|---|---|---|
| `06_Deliverables/gui/panel_states_rendered.png` | Panel at each tier, rendered at real size | Present |
| `06_Deliverables/IM1_demo/screenshots/panel_caught.png` | Dangerous verdict on a held-out phishing message | Present |
| `06_Deliverables/IM1_demo/screenshots/panel_cleared.png` | Clear tier, collapsed | Present |
| `06_Deliverables/IM1_demo/screenshots/panel_near_miss.png` | Caution tier | Present |
| `06_Deliverables/IM1_demo/screenshots/panel_false_positive.png` | A legitimate message flagged — kept deliberately | Present |
| `06_Deliverables/gui/e2e/` | Live-Gmail captures from the WBS 5.4 run | **To capture during 5.4 execution** |

The 5.4 run should produce, at minimum: the panel on a live phishing message in
Gmail (case C2), the collapsed `clear` panel on an ordinary message (C1), a Safe
Browsing floor with `severity_floored_by` populated and `model_severity` lower
(C6), the unreachable-API terminal state (F1), the rate-limited state (F4), and
the dashboard with the session's scans (E3). Those six cover every state the
mockups drew plus the one they did not.
