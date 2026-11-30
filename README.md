# PhishLens

Explainable AI-assisted phishing detection for the Gmail web client.
CNU CYBR 498W capstone, Fall 2026 — Connor Schell.

A Chrome MV3 extension reads the open Gmail message from the page DOM, sends
extracted features to a hosted API, and displays a risk score, a severity tier,
and a ranked plain-English list of the signals that produced it. Explainability
is the defining feature, not raw detection rate.

**Live system:** https://api.usephishlens.app/health — the deployed API, behind
Nginx with a Let's Encrypt certificate (WBS 5.2, live 10 November 2026).

## Repository layout

Directories are numbered to match the WBS in the approved proposal.

| Path | WBS | Contents |
|---|---|---|
| `00_Admin/` | — | Design notes, grader-item responses, purchases and accounts |
| `01_Data/` | 1 | Corpus acquisition, parser, feature extractor, splits |
| `02_Model/` | 2 | Classifier training, evaluation, contributions, explanations |
| `03_Backend/` | 3 | FastAPI service, routes, services, PostgreSQL schema and migrations |
| `04_Extension/` | 4 | MV3 extension and web dashboard |
| `05_Deployment/` | 5 | VPS provisioning, Nginx + TLS config, production Compose overlay, test plan |
| `06_Deliverables/` | — | Presentations, reports, design artifacts |
| `07_WeeklyUpdates/` | — | Weekly update submissions |
| `08_Logbook/` | — | Cumulative logbook |
| `09_Reference/` | — | Source material and reference documents |

`PhishLens_Capstone_Tracker.xlsx` is the plan of record: task register, time log,
deliverables, change log, and weekly updates.

## Stack

Python 3.11 · FastAPI · PostgreSQL 16 · scikit-learn · Docker Compose ·
Nginx + Let's Encrypt (production) · Chrome Manifest V3.

One language across the data pipeline, model, and API. FastAPI generates the
OpenAPI schema that defines the extension-to-API contract.

## Local development

```bash
cp .env.example .env          # then edit the passwords and the fingerprint salt
docker compose up --build     # API on 127.0.0.1:8000, Postgres on 127.0.0.1:5432
curl http://localhost:8000/health

# register the trained model so /scan has something to score with
docker compose exec api python 03_Backend/db/seed/seed_model_version.py --variant full --activate
docker compose exec -T db psql -U phishlens -d phishlens < 03_Backend/db/seed/seed_dev_install.sql

# every install gets its own token (WBS 3.4); /scan requires one
TOKEN=$(curl -s -X POST http://localhost:8000/register \
  -H 'content-type: application/json' \
  -d '{"extension_version":"0.2.0","client_platform":"chrome"}' \
  | python -c 'import sys,json;print(json.load(sys.stdin)["token"])')

curl -X POST http://localhost:8000/scan \
  -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"from_display":"LEDGER","subject":"Verify your account","body_text":"Confirm your password","body_html":"<a href=\"https://x.example\">https://www.ledger.com</a>"}'

# without a token, the same request is rejected
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:8000/scan \
  -H 'content-type: application/json' -d '{}'      # 401
```

The database schema is created automatically on the first start of the database
volume from `03_Backend/db/migrations/`. `03_Backend/db/schema.sql` is the
annotated reference copy.

### What the API stores

Message content is never written to the database. A scan row holds the 43
measurements, the score, the severity tier and the explanation, plus a salted
fingerprint so a repeat scan is recognisable without the message being
recoverable. The reasoning is in `00_Admin/data-handling.md`.

Without Docker:

```bash
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

## The Chrome extension

Manifest V3, in `04_Extension/`. It reads the open message from the Gmail page,
sends it to the API, and renders the score, the severity tier and the ranked
explanation in a panel above the message body.

```
chrome://extensions  ->  Developer mode  ->  Load unpacked  ->  04_Extension
```

`config.js` points at the deployed API, `https://api.usephishlens.app`.
`API_BASE_LOCAL` is kept alongside it and `manifest.json` lists both hosts, so
switching to a local stack is a one-line change in `config.js` and needs no
manifest edit. Chrome treats `http://localhost` as a trustworthy origin, so the
local option works with no certificate.

Load the extension **before** opening Gmail. Reloading it under an already-open
Gmail tab invalidates the injected content script, and the panel then hangs on
its loading state; refreshing the Gmail tab clears it. Tracked as task 4.6.

| File | Role |
|---|---|
| `manifest.json` | Permissions, content-script registration, CSP |
| `config.js` | API address, storage keys, timeouts, backoff — the only constants |
| `background/service_worker.js` | Registration, token custody, every API call |
| `content/parse.js` | Reads the message out of the Gmail DOM (the fragile file) |
| `content/panel.js` | Renders the verdict and every non-verdict state |
| `content/gmail.js` | Decides when to scan; mounts and tears down the panel |

The install token never reaches the content script. The content script posts a
message to the service worker, the worker attaches `Authorization: Bearer`, and
only the panel data comes back — so the code running inside Google's page never
holds the credential.

Endpoint reference: `03_Backend/API_CONTRACT.md` and `03_Backend/openapi.json`.

## Tests

```bash
python -m pytest 01_Data 02_Model 03_Backend      # 94 tests
```

## Deployment

The production stack runs on an Ubuntu 24.04 droplet: Docker Compose for the API
and PostgreSQL, with Nginx on the host terminating TLS and proxying to the API on
loopback. Nothing but Nginx is reachable from outside the host.

### Updating the live instance

```bash
git pull
docker compose -f docker-compose.yml -f 05_Deployment/docker-compose.prod.yml build
docker compose -f docker-compose.yml -f 05_Deployment/docker-compose.prod.yml up -d
curl -sS https://api.usephishlens.app/health          # check the reported version
```

Always rebuild rather than restart, and check the version `/health` reports: the
deployed code is only as current as the last pushed commit that was built. The
production overlay runs uvicorn with `--proxy-headers` so the application sees
the real caller behind Nginx — without it the per-IP limit on `/register` applies
to every caller at once. Provisioning is recorded in `05_Deployment/provision.md`.

### Installing on a fresh host

Ten steps, in order. Each one is verifiable before the next is attempted.

1. **Provision and harden.** Ubuntu 24.04. Follow `05_Deployment/provision.md`:
   non-root sudo user, SSH key authentication only, root login and password
   authentication disabled, UFW allowing 22/80/443 and nothing else. Postgres
   port 5432 is deliberately not opened — the database is reachable only inside
   the Docker network.
2. **Install Docker Engine and the Compose plugin**, then add the deploy user to
   the `docker` group and re-login.
3. **Point DNS at the host.** An A record for the API hostname. Let's Encrypt
   will not issue for a bare IP address, so this must resolve before step 6.
4. **Clone the repository** and check out the commit you intend to run. Record
   the hash; `/health` reports the version so the two can be compared later.
5. **Create `.env` from `.env.example`.** Required: `POSTGRES_PASSWORD`,
   `FINGERPRINT_SALT`, `TOKEN_SIGNING_SECRET`, `DASHBOARD_PASSWORD`,
   `SAFE_BROWSING_API_KEY`. The dashboard **fails closed** — if the signing
   secret or the dashboard password is unset, or the signing secret is still the
   template placeholder, every dashboard route returns 503. That is intentional:
   a deployment that forgot the password gets a dashboard that visibly does not
   work rather than one quietly serving scan history to the internet.
6. **Bring up Nginx with the bootstrap config** (`05_Deployment/nginx/bootstrap.conf`),
   issue the certificate with certbot, then swap to
   `05_Deployment/nginx/api.usephishlens.app.conf` — edited for your hostname —
   and reload.
7. **Start the stack.**
   ```bash
   docker compose -f docker-compose.yml -f 05_Deployment/docker-compose.prod.yml up -d --build
   curl -sS https://<your-host>/health
   ```
   `/health` reports model and database separately. A single `ok` would let one
   failure hide behind the other.
8. **Seed a model version.** `/scan` has nothing to score with until one is
   active, and exactly one may be active at a time:
   ```bash
   docker compose exec api python 03_Backend/db/seed/seed_model_version.py --variant full --activate
   ```
   The trained bundle is not in the repository (see **Data** below) and must be
   copied to the host first.
9. **Install the backup timers.** `05_Deployment/backup/README.md`. Nightly
   `pg_dump` at 03:12 UTC with `Persistent=true`, plus a weekly restore test into
   a throwaway database that checks tables, foreign keys, row counts and the
   `scans × indicators` join. Run `restore_test.sh` once by hand and confirm
   `RESTORE TEST PASSED` before relying on it.
10. **Point the extension at the host.** One line in `04_Extension/config.js`;
    `manifest.json` already lists both the deployed and local hosts, so no
    manifest edit is needed.

### Operating it

| Task | How |
|---|---|
| Check health | `curl -sS https://<host>/health` — model and database reported separately |
| Operator dashboard | `https://<host>/dashboard` — password gate, then an HMAC-signed session token that expires on its own |
| Scan history / feedback queue | Dashboard, or the read endpoints in `03_Backend/app/routes/dashboard.py` |
| Revoke one install | Set `revoked_at` on its `installs` row; every request from it then returns 401. No other install is affected |
| Rate limits | 60 scans/min per install, 20 feedback/hour per install, 10 registrations/hour per source IP |
| Restore a backup | `05_Deployment/backup/README.md`. `pg_restore --exit-on-error` throughout — a restore that logs errors and continues leaves a database that is partly right |
| Rotate the Safe Browsing key | Server `.env` only. The extension never contacts Google and never holds the key |

Known operational limits, recorded rather than implied: backups live on the
droplet they protect, so they cover a bad migration or a dropped table, not loss
of the host; the dumps are not encrypted at rest and do hold per-install tokens,
with file permissions as the actual control; and nightly dumps mean up to 24
hours of loss.

## Data

Corpora are not committed. `01_Data/src/acquire_corpus.py` downloads them and
`01_Data/src/normalize.py` converts them to a common record schema.
See `01_Data/CORPUS.md` for sources, licences, and counts.

The legitimate half of the corpus was rebuilt in WBS 1.6 from the author's own
Gmail export and cannot be redistributed, so the final evaluation is not
independently reproducible. Held-out results, the corpus-vintage counterfactual
that motivated the rebuild, and the full ablation comparison are reported in
`06_Deliverables/final_metrics.md`.

## Constraints carried from the approved proposal

- Chrome MV3 extension parsing the Gmail web DOM. No Gmail API, no OAuth.
- Explanations derive from real per-feature model contributions plus a
  deterministic rule layer. No LLM in the scoring path.
- Google Safe Browsing is one weighted, cached input with graceful degradation.
- Evaluation reports precision, recall, and false-positive rate — never accuracy.
- Verdicts are severity tiers, not binary.
- No client-side secret. Per-install tokens issued by `/register`
  (see `00_Admin/auth-design-revision.md`).
