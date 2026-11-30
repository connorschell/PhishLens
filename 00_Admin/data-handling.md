# What PhishLens sends, computes and stores

**WBS 3.1 decision note.** Connor Schell · CYBR 498W · PhishLens · 2026-10-28

The schema is where this stops being a question of intent and becomes a
question of columns, so the decision is recorded alongside it.

## The choice

The extension can send the server either the message, or only the 43 numbers
measured from it.

**Sending only the numbers** is the stronger privacy position: no message
content leaves the browser at all. It requires reimplementing the parser and
all 43 measurements in JavaScript and keeping that implementation in exact step
with the Python used for training. Any drift between the two produces a model
scoring inputs that are subtly not the inputs it was trained on — which is the
same class of defect the WBS 1.4 review caught, and the hardest kind to notice,
because nothing fails loudly.

**Sending the message** keeps one parser and one feature extractor, shared
between training and production, which is the arrangement WBS 1.3 was built to
guarantee. The cost is that message content crosses the network.

## What was chosen, and the bound placed on it

The message is sent, and **no message content is stored**.

Subject, body and sender exist only in memory for the duration of the request.
What the database keeps is the 43 measurements, the score, the severity tier and
the explanation text. A `message_fingerprint` — a salted SHA-256 over the
normalized subject and body — lets a re-scan of the same message be recognised
without the message being recoverable from the row.

This is enforced by the schema rather than by discipline: the `scans` table has
no column that can hold a subject, a body or a sender address, so storing one
would require a migration, and a migration is a visible act.

## What this does and does not claim

- It does **not** claim the server never sees message content. It does.
- It does **not** remove the need for transport security. Production terminates
  TLS at Nginx (WBS 5.2) and the extension refuses plaintext origins.
- It **does** mean a compromise of the database yields measurements and scores,
  not anyone's mail.
- It **does** mean the retention question has a short answer: there is nothing
  to retain that would identify a message.

## Revisiting

Client-side feature extraction stays the better end state and is the natural
follow-on work after the system is end to end. The blocker is the dual
implementation, not the design. If the project finishes ahead of schedule in the
reserve period, this is the first thing to spend it on.

## Third-party disclosure: Google Safe Browsing (WBS 3.5)

Added 2026-11-17. This is the one place where data about a user's mail leaves
PhishLens entirely, and it is recorded here rather than left for a reader to
work out.

**What leaves.** The Lookup API is sent the **full URLs** found in the message,
up to ten per scan. Not hashes — full URLs, including any path or query string
the sender put in them. A tracking link of the form
`https://example.com/click?u=alice@university.edu` would carry that address to
Google along with it.

**What is stored here.** Only `sha256(url)`, in `url_reputation`, with the
verdict and an expiry (`schema.sql`). The URL itself is never written down on
this side, so the earlier claim — a database compromise yields measurements,
not mail — still holds exactly as stated.

**Why the weaker option was taken.** The Update API avoids the disclosure: the
client keeps a local database of hashed prefixes and only queries when a prefix
matches, so Google never learns which URL was actually checked. It also means
maintaining and refreshing that database, implementing the prefix-match logic,
and handling partial-hash collisions — well beyond what this project has room
for. The Lookup API is one POST. That is the whole reason, and it is a
limitation rather than a design preference.

**What reduces the exposure.** The cache: a URL already checked and unexpired
is answered locally and is not sent again. A deployment that leaves
`SAFE_BROWSING_API_KEY` blank makes no external call at all and loses only this
one signal.

**Consequence for the user-facing claim.** A privacy claim that is true of the
database but silent about an outbound third-party call is not honest enough, so
the first-run notice names this disclosure explicitly. Closed 2026-11-30; see
the section below.

## Where this is stated to the user

A privacy claim the user cannot read is not a privacy feature. Everything on
this page that affects a user is stated in the extension's first-run notice
(WBS 4.1, `content/panel.js`), shown before any message is sent anywhere:

1. **The message is sent to the PhishLens service.** Sender, subject and body
   of the open message, over HTTPS, with quoted replies and signatures
   stripped first.
2. **It is not stored.** 43 measurements, the score and the explanation. No
   column anywhere can hold a subject, a body or an address.
3. **Links are checked against Google Safe Browsing.** Up to ten full web
   addresses per message go to Google. Google receives those addresses; only a
   hash of each is kept here.
4. **Nothing is blocked, moved or deleted.**

Point 3 is the one this document exists to make sure gets said.

**The notice is versioned, and that is the mechanism rather than bookkeeping.**
`NOTICE_VERSION` in `config.js` records what the user actually agreed to, and
the acknowledgement stores that number rather than a boolean. Editing the text
in place under people who already dismissed it would disclose nothing — they
accepted the old wording and would never see the new. Bumping the version
re-shows the notice. **Any future change that sends data somewhere new must
bump it**, and that is the rule this paragraph exists to state. Version 2 is
the first to carry point 3; version 1 predated WBS 3.5.

The gate is enforced rather than assumed:
`04_Extension/tests/first_run_notice_check.js` drives the content script
against a stubbed page and asserts that no `SCAN` message reaches the worker on
a first run until the notice is acknowledged, that an older acknowledged
version counts as not acknowledged, and that a worker which does not answer the
state query cannot deadlock the panel. The gate and the send live in different
functions, so an early return added between them later would otherwise restore
the old behaviour silently.
