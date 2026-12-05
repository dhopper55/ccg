# CCG Agent: Architecture and Design Handoff

**Prepared:** 2026-11-24
**Owner:** David, Coal Creek Guitars
**Purpose of this doc:** Full context for a fresh Claude Code session (or a person) picking up
CCG Agent work with no prior conversation history. It records decisions actually made; anything
not decided yet is under "Open questions". For day-to-day setup commands, see [README.md](README.md).

---

## 0. Status: paused on 2026-11-25. Start here when resuming

Work on the CCG Agent is **paused**. Facebook listing has gone back to the old terminal command
for now. This section records exactly where things stand.

### What's live and working
- **Phases 1–2 (the plumbing) are done and tested on the MacBook:** instance keys (one active at
  a time), heartbeat, the job queue, cancel, remote logs, the Admin > CCG Agent page, the
  launcher with self-update, and the Windows installer script.
- **Reverb and GX shipping sync on save, confirmed working.** Changing Allow Shipping or Shipping
  Price on an item updates its Reverb listing (flat-rate and free listings only; calculated
  listings are left alone) and its GX listing. This is Worker code in `inventory/crud2.ts`,
  `inventory/reverb-listing.ts` and `gx/handlers.ts`, and it **stays on**. Turning shipping
  *off* on Reverb (we send an empty rate list) was never tested, and David chose not to.

### What's paused, and the two switches
| Switch | Where | Now | What it does |
|---|---|---|---|
| `FBM_VIA_AGENT` | `admin-v2-app/src/pages/inventory-manager/InventoryItem.tsx` | `false` | **false:** "Add to FBM" shows the original `ccg-fbm-sync` terminal command (copy it, run it locally, saves a Facebook **draft**). **true:** "Add to FBM" queues an `fbm.add` job and the agent **publishes**. Rebuild admin after flipping |
| `FBM_AUTO_UPDATE_ENABLED` | `workers/listing-evaluator/src/agent/fbm.ts` | `false` | **true:** saving an item that's on FBM queues an `fbm.update` job. Deploy the Worker after flipping |

All the agent-side FBM code stays in place (`ccg_agent/modules/fbm/`, §3.7). The agent still
loads the module, but no new FBM jobs get queued while both switches are off.

### Where FBM testing stopped
- **Login works.** `python -m ccg_agent fb-login` logged the MacBook's agent profile
  (`~/.ccg-agent/fb-profile`) in to Facebook. Facebook showed a reCAPTCHA. The first version
  cut it off; fixed by having fb-login use the real window size (`fb_browser(interactive=True)`).
  An attempt to make the browser look less automated (to reduce captchas) was **declined as
  detection evasion** and must not be revisited. Solving a captcha by hand at login is the
  accepted approach.
- **`fbm.add` (publish) has never completed a live run.** One real attempt on the MacBook was
  stopped part way: the agent was running but no browser was open, so it was stuck before or
  between jobs, and the cause wasn't diagnosed. On resuming:
  1. Check Admin > CCG Agent > Jobs for any leftover `fbm.add` or `fbm.update` jobs from
     2026-11-25 and **cancel** them, so a stale job doesn't publish an item that was since
     listed by hand.
  2. Flip `FBM_VIA_AGENT` to `true` and rebuild admin, start the agent, and confirm MacBook is
     **ACTIVE / idle** (not `fb_login_needed`).
  3. Queue one item and watch both the agent's Terminal output and the job log. The
     least-proven steps are "List in more places" (finding the 3 groups by name, scrolling the
     panel; group checkboxes may not have `role=checkbox`) and capturing the new listing ID from
     the Publish response.
- **`fbm.update` (edit) has never run.** The edit-page flow in `flows.update_listing` is a best
  guess (`/marketplace/edit/?listing_id=`, then an Update/Save button). Expect to retune it from
  the first failure screenshot.
- **Fixed after the last commit:** `fb-login` no longer crashes when its window is closed (it
  re-checks the login instead) and uses the real window size. Both changes are in `browser.py`.

### Since the pause
- **2026-11-25: the `eval` module was added** (§3.8), and it's the agent's only live tool. The FBM
  module was taken out of `load_modules()` while paused, so it no longer opens a browser every 30
  minutes; add it back when resuming.
- **Admin menu:** "Settings" now has two entries, System (`/system-settings`) and Agent
  (`/ccg-agent`).
- **2026-12-05: the channel queue, phase 1** (§3.10): a separate queue of listing work for the
  offline channels (OfferUp, FBM, Craigslist) that the agent drains on its own poll timer. Phase 1
  has stub handlers only; events are added by hand in Admin.
- **The shop PC ("Shop Win11 Pro") is the active instance**, launcher-managed and self-updating
  from `main`. As of 2026-12-05 it's reachable over Windows App only on the shop network
  (`CCG-Agent.local`); Tailscale was removed, so remote access needs a replacement (§5).

### Other loose ends
- **The Windows home PC isn't set up yet** (a Minisforum mini PC with Windows 11 Pro was
  ordered). Follow §5 and the README. The FB login must be done on that PC itself, over RDP.
- **Keep `ccg-fbm-sync`.** It's the live way to list on FBM again until the agent resumes;
  retire it only after the agent's FBM module is proven.
- **Facebook deletes** (`fbm.delete` when an item sells) aren't started.
- **The Reverb deal finder** is still an empty module.

---

## 1. What this tool is

CCG Agent is an **always-on local worker** that runs jobs queued in CCG (the Worker plus D1,
Coal Creek Guitars' system of record). It is the home for local tools that can't run in a
Cloudflare Worker because they need a real browser, a logged-in Facebook session, or the
Claude subscription on a real machine.

- **Where it runs:** normally a small Windows 11 Pro PC at home on wired internet that is never
  turned off. When David is traveling, his MacBook runs it instead.
- **How work reaches it:** admin (or Worker logic) queues jobs. The agent claims them, runs them
  and reports results back. It pulls work; nothing ever connects in to it.
- **Who controls it:** everything happens from the **Admin > CCG Agent** page: which machine is
  active, which code version runs, the job queue and logs.

### Tools (modules), in build order

Besides the modules below, the agent drains the **channel queue** (§3.10): listing work for
OfferUp, Facebook Marketplace and Craigslist, kept apart from the job queue.

| Module | Status | What it does |
|---|---|---|
| `system` | **Built** | Test jobs: `ping` (immediate echo) and `sleep` (long job for testing cancel and leases) |
| `fbm` | **Built, paused before a successful live run (see §0)** | Facebook Marketplace. `fbm.add`: "Add to FBM" on the item page queues it, and the agent **publishes** with Playwright, ticks the 3 hard-coded Colorado music groups, and the Worker links the new listing ID. `fbm.update`: queued automatically when an item on FBM is saved with a changed title, description, price, video, brand, model, year, finish, quantity or shipping setting (not photos). See §3.7. Deletes come later |
| `eval` | **Live: first real eval succeeded 2026-11-25** | Automatic evals: the agent runs Claude Code headless (`claude -p "eval"`) on the Claude **subscription**, working through the same eval queue as typing "eval" in Claude Desktop. See §3.8 |
| `scout` | **Built 2026-11-25, live test pending** | Marketplace scout: runs the saved Facebook Marketplace searches (local pickup, newest first), skips ads and listings already in CCG, and adds new ones to the evaluator, which queues them for the `eval` module. See §3.9 |
| `reverb` | **Shell only** | Future Reverb deal finder: crawl the Reverb API, filter and score against comps, then have headless Claude Code (`claude -p`, on the Claude subscription) evaluate the shortlist and write results back to CCG |

---

## 2. Decisions made

1. **The Worker is the single system of record.** Jobs, results, logs, settings and instance
   state all live in D1. The agent keeps **no local data and no log files**; every start
   rebuilds its picture from the Worker.
   - Accepted local footprint: Python, the git checkout of this folder, its `.venv`, the instance
     key (environment variable or `.env`), the Claude Code login (later, for `reverb`) and the
     Facebook login.
2. **The Facebook login stays local on each machine.** It isn't stored on the server: Facebook
   ties sessions to a device and IP, so moving a session around triggers security checkpoints.
   The agent must detect "logged out", report `fb_login_needed` to admin, and hold FBM jobs.
   That status reporting is not built yet.
3. **FBM is Playwright only, with no Claude fallback.** If Playwright fails, the job fails, with
   the error and logs in admin.
4. **"Add to FBM" publishes.** Adding an item to CCG is the approval step. Settings for Facebook
   groups and shipping rules come with the FBM module.
5. **Instance keys, with one active at a time.** Each machine gets its own key, created in admin.
   Only the **active** instance claims jobs. Switching machines means clicking Activate on the
   other one. Inactive instances keep heartbeating so admin can see them.
6. **Remote updates are pull-based.** Admin holds a "desired version" (git branch, tag or full
   commit SHA). Launcher-managed instances switch to it on their own.
7. **Remote access to the home PC is RDP over Tailscale**, never with port 3389 open to the
   internet. Windows **Pro** is required to accept RDP connections. *(2026-12-05: Tailscale was
   later removed; a replacement for remote access is still to be chosen. See §5.)*
8. **Code lives in the CCG repo** as this subfolder (`ccg-agent/`), not a separate repo. The PC
   does a sparse clone of only this folder.
9. **Language: Python.** It matches `ccg-fbm-sync` (Playwright, Python) so FBM code can be
   reused, and it behaves the same on macOS and Windows.

---

## 3. Architecture

```
 ┌──────────────── Admin (admin-v2-app) ────────────────┐
 │  CCG Agent page: instances · activate · version ·    │
 │  jobs (test ping / cancel / retry) · logs            │
 └──────────────┬───────────────────────────────────────┘
                │ /api/admin-v2/agent/*   (admin login cookie)
                ▼
 ┌──────────── Worker + D1 (listing-evaluator) ─────────┐
 │  src/agent/handlers.ts  ·  src/agent/store.ts        │
 │  agent_instances · agent_jobs · agent_logs ·         │
 │  agent_settings                                      │
 │  enqueueAgentJob() ◀── future: "Add to FBM", saves   │
 └──────────────▲───────────────────────────────────────┘
                │ /api/agent/*   (Authorization: Bearer ccga_… per instance)
                │ heartbeat · claim · complete · logs        (outbound HTTPS only)
 ┌──────────────┴──────── ccg-agent (this folder) ──────┐
 │  launcher.py  → venv + deps, runs agent, restarts    │
 │  ccg_agent/agent.py                                  │
 │    background thread: heartbeat, log shipping,       │
 │                       update check                   │
 │    main thread: claim → run module handler → report  │
 │  ccg_agent/modules/: system · reverb · (fbm next)    │
 └──────────────────────────────────────────────────────┘
```

### 3.1 Agent process (`ccg_agent/`)

| File | Role |
|---|---|
| `config.py` | Reads `CCG_AGENT_KEY` and `CCG_BASE_URL` (default `https://www.coalcreekguitars.com`) from the environment or `ccg-agent/.env`. `CCG_AGENT_MANAGED=1` (set by the launcher) turns on self-update |
| `api.py` | HTTP client. A 401 raises `InvalidKey`, a 423 raises `NotActive`, a 409 raises `NotClaimed`. One client per thread |
| `agent.py` | The loop. Its **background thread**, every 60s (every 15s while a job runs, or immediately when status changes): sends a heartbeat, which also renews the running job's lease and learns `active`, `desiredRef` and `currentJobCancelled`; ships logs every 5s; checks for updates when managed. Its **main thread**: when active, claims a job (or waits 20s when the queue is empty), runs the handler and reports the result. When inactive or the key is invalid, it just waits |
| `remote_log.py` | Logging to the console plus an in-memory buffer shipped to `/api/agent/logs`. Lines are tagged with the current job id. Transport errors log only to the console, so they can't feed back into the buffer |
| `version.py` | Git helpers: version string (short SHA, `-dirty` if `ccg-agent/` has edits), fetch a ref, check it contains `ccg-agent/launcher.py`, `checkout --force --detach` |
| `modules/base.py` | `Module` (a `name` plus `{job_type: handler}`) and `JobContext` (`payload`, `log`, `set_detail()`, `wait()`, `check_cancelled()`) |
| `modules/__init__.py` | Registry: add new modules here |
| `__main__.py` | `python -m ccg_agent`. Turns SIGTERM into the same clean shutdown as Ctrl+C |

Agent statuses sent in heartbeats: `starting`, `idle`, `working` (detail = job kind or progress
note), `inactive`, `invalid_key` (never reaches the server), `updating`, `stopped`. Planned:
`fb_login_needed`.

### 3.2 Launcher (`launcher.py`)

It uses only the standard library, so any Python 3.10+ can run it. It:
- creates `.venv` if missing and runs `pip install -r requirements.txt` on every (re)start;
- runs the agent with `CCG_AGENT_MANAGED=1`;
- on **exit 75** (the agent just checked out a new version), reinstalls dependencies and
  restarts it immediately;
- on any other exit, restarts with a backoff that starts at 15s and doubles up to 5 minutes.
  The backoff resets once the agent has run for 10 minutes;
- on Windows, is started by the Task Scheduler task "CCG Agent" at logon, in a visible console
  window.

### 3.3 Worker (`workers/listing-evaluator/src/agent/`)

The agent API is routed in `index.ts` **before** `requireAuth`, because it uses its own bearer
key. The admin API is routed **after** `requireAuth`, so it is protected by the admin login.

**Agent API** (POST; `Authorization: Bearer ccga_…`):

| Endpoint | Body → response |
|---|---|
| `/api/agent/heartbeat` | `{hostname, platform, version, managed, status, statusDetail, currentJobId, modules}` → `{instanceId, label, active, desiredRef, heartbeatSeconds, claimIntervalSeconds, currentJobCancelled, serverTime}` |
| `/api/agent/jobs/claim` | `{modules}` → `{job \| null}`. Returns **423** if this instance isn't active |
| `/api/agent/jobs/:id/complete` | `{status: 'done'\|'failed', result?, error?}`. Returns **409** if the job isn't claimed by this instance (cancelled or expired) |
| `/api/agent/logs` | `{entries: [{ts, level, message, jobId?}]}` (up to 200 per call) |

Channel queue (§3.10):

| Endpoint | Body → response |
|---|---|
| `/api/agent/channel/claim` | `{}` → `{event \| null}`: the oldest queued event, now `processing` on this instance. **423** if not active |
| `/api/agent/channel/:id/complete` | `{success: bool, message}`. **409** if the event isn't `processing` on this instance |

The heartbeat response also carries `channelPollSeconds`.

An unknown or deleted key gets **401 `invalid_key`**. Missing tables give **503 `missing_tables`**.

**Admin API** (admin login):

| Endpoint | Purpose |
|---|---|
| `GET /api/admin-v2/agent` | Instances, settings, job counts, heartbeat interval, server time |
| `POST /api/admin-v2/agent/instances` | `{label}` → `{instance, key}`. The key is returned **once** |
| `POST /api/admin-v2/agent/instances/:id/activate\|deactivate\|rename\|delete` | Manage instances. Activate deactivates all others in the same transaction. Delete revokes the key |
| `GET/POST /api/admin-v2/agent/jobs` | List jobs (`?status=&limit=`) or queue one (`{module, type, payload}`) |
| `POST /api/admin-v2/agent/jobs/:id/cancel\|retry` | Cancel a queued or running job. Retry queues a copy of a finished job |
| `GET /api/admin-v2/agent/logs` | `?instanceId=&jobId=&limit=` |
| `POST /api/admin-v2/agent/settings` | `{desiredRef}` |
| `GET /api/admin-v2/agent/channel` | Channel events (`?status=&channel=&ccg=&limit=`), counts, event types, poll interval |
| `POST /api/admin-v2/agent/channel` | `{type, ccgNumber}`: add an event by hand |
| `POST /api/admin-v2/agent/channel/:id/cancel\|requeue\|fail` | Cancel a queued event; Requeue a failed or cancelled one (a new copy); mark a stuck `processing` event failed |
| `POST /api/admin-v2/agent/channel-settings` | `{pollSeconds}` (10 to 3600) |

**For other Worker code:** call `enqueueAgentJob(env, {module, type, payload, createdBy, dedupeKey, maxAttempts})`
from `store.ts`. `dedupeKey` ensures at most one queued or running job per key (for example
`fbm:item:123`), and a duplicate enqueue returns the existing job.

### 3.4 Data model (`d1-add-ccg-agent.sql`, applied to production 2026-11-24)

- **`agent_instances`**: `id`, `label`, `key_hash` (SHA-256; the key itself is never stored),
  `key_hint` (last 4 characters), `active`, heartbeat fields (`last_seen_at`, `hostname`,
  `platform`, `version`, `managed`, `status`, `status_detail`, `current_job_id`,
  `modules_json`). A partial unique index allows **at most one row with `active = 1`**.
- **`agent_jobs`**: `module`, `type`, `payload_json`, `status`
  (`queued → claimed → done | failed | cancelled`), `dedupe_key`, `attempts`, `max_attempts`
  (default **1**), `claimed_by`, `lease_expires_at`, `result_json`, `error`, plus timestamps.
- **`agent_logs`**: `instance_id`, `job_id`, `ts`, `level`, `message`. Lines older than 14
  days are pruned now and then on insert.
- **`agent_settings`**: key/value. `desired_ref` (default `main`), `channel_poll_seconds`
  (default 60), plus the eval and scout settings.
- **`channel_queue`** (`d1-add-channel-queue.sql`, applied 2026-12-05): see §3.10.

All timestamps are Unix epoch milliseconds.

### 3.5 Key behaviors

- **Single active instance.** Only the active key can claim. A job already running when its
  instance is deactivated still **finishes and reports**: completing a job requires that this
  instance claimed it, not that it is still active. This avoids running the job twice.
- **Leases.** A claim sets a 5-minute lease, and every heartbeat renews it. Expired leases are
  swept whenever a job is claimed or the admin page loads. An expired job goes back in the queue
  if it has attempts left, otherwise it is marked **failed** with "Lease expired". The default of
  `max_attempts = 1` is deliberate: an FBM publish must never run twice by accident.
- **Cancel.** Admin marks the job `cancelled`. On its next heartbeat (within about 15s while
  working) the agent sees `currentJobCancelled` and sets the job's cancel event. Handlers stop at
  `ctx.wait()` or `ctx.check_cancelled()`, and the result isn't reported.
- **Self-update (managed instances only).** When `desiredRef` changes, and every 5 minutes, the
  agent runs `git fetch origin <ref>`. If the fetched commit differs from HEAD and contains
  `ccg-agent/launcher.py`, the agent waits until it is idle, runs `checkout --force --detach`,
  and exits 75. The launcher then reinstalls dependencies and restarts it. A ref without the
  agent folder is refused and logged. Dev runs (`python -m ccg_agent` without the launcher)
  never self-update.
- **Failure handling.** Invalid key: retry every 5 minutes. Heartbeat or claim network errors:
  retry every 30s. Reporting a result: up to 5 retries with backoff, after which the lease
  expiry marks the job failed.

### 3.6 Security notes

- Agent keys are `ccga_` followed by 32 random bytes in base64url. Only the SHA-256 hash is
  stored. Admin shows the full key once, at creation.
- A key can only heartbeat, claim and complete its own jobs, and write logs. It can't reach any
  admin endpoint.
- Nothing listens on the PC. Remote access is RDP over Tailscale only.

---

### 3.7 Facebook module (`ccg_agent/modules/fbm/`)

| File | Role |
|---|---|
| `browser.py` | Persistent Chromium profile at `~/.ccg-agent/fb-profile` (Windows: `%USERPROFILE%\.ccg-agent\fb-profile`), always headed. `check_login()` loads the create-listing form and checks for its photo input. `python -m ccg_agent fb-login` opens the profile for a person to log in; it waits for Facebook's session cookie without touching the page. Only one process can open the profile, so stop the agent first |
| `form.py` | Form helpers copied from `ccg-fbm-sync/fbm_client.py` on 2026-11-24, with the same selectors and quirks. Steps raise `FbmStepError` instead of pausing for Enter |
| `flows.py` | `publish_listing`: details → delivery → acts on whichever step shows (Allow offers is always turned off) → "List in more places" (groups found **by name**, since Facebook reorders them) → Publish, with the new ID read from Facebook's GraphQL response. `update_listing`: the edit page (`/marketplace/edit/?listing_id=`) → title, price, condition, description, delivery → Update/Save. **The edit flow hasn't been tested live yet.** |
| `__init__.py` | `FbmModule`: the login check (re-run every 30 minutes; every 5 minutes while failing), the `add` and `update` handlers, and a screenshot on any failure |

**Rules:**
- **Shipping and offers:** shipping uses "your own label" at the item's fixed cost, and is off for anything over $500 (Facebook's limit), which becomes local pickup only. Offers are always off.
- **Logged out:** if Facebook is logged out when a job starts, the job is **released** back to the queue without using an attempt. The instance then reports `fb_login_needed`, and admin shows a banner.
- **Publish never runs twice:** an `fbm.add` job has `max_attempts = 1`. If the item already has a listing ID when the job runs, the agent skips it. If Facebook published but the ID wasn't captured, the job fails with "paste the ID by hand; don't click Add to FBM again".
- **`fbm.update`:** queued by `queueFbmUpdateAfterSave` (in `src/agent/fbm.ts`) after a successful save, at most one queued per item, with 3 attempts. It is asynchronous, so a save never fails because of Facebook. A failed update shows "out of sync as of …" on the item page.
- **Missing group:** a group that can't be found is logged and listed under `groupsMissing` in the result. The listing is still published.

**Worker endpoints:**
- `POST /api/admin-v2/agent/fbm/items/:id/add` and `GET …/status` for the item page.
- `POST /api/agent/fbm/item` returns item data, but only for an item whose job this instance holds.
- `POST /api/agent/jobs/:id/release` and `…/screenshot` (stored in R2 under `agent/<jobId>/`). Admin views screenshots through `GET /api/admin-v2/agent/screenshot?key=`.

---

### 3.8 Eval module (`ccg_agent/modules/eval_claude.py`, `src/agent/eval.ts`)

**Flow:**
1. "Queue for Claude" adds items to `eval_queue`, exactly as before.
2. Each time the active agent asks for work (every 20 seconds), `prepareEvalForClaim` makes sure
   one `eval.drain` job is waiting if `eval_queue` has items and no drain is queued or running.
3. The agent fetches the run config (`POST /api/agent/eval/config`: model, item limit, timeout)
   and runs:
   `claude -p "eval\n\nEvaluate at most N item(s)…" --model M --output-format stream-json --verbose --allowedTools mcp__claude_ai_CCG_Eval --disallowedTools Bash,Edit,Write,… --max-turns …`
   from an empty temp folder.
4. Claude uses the CCG Eval connector (the claude.ai connector that comes with the login) just
   as it does in Desktop. Desktop keeps working alongside, because both claim from the same queue.

**Running on the subscription, not API credits:** the agent removes `ANTHROPIC_API_KEY`,
`ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` and the Bedrock/Vertex/Foundry switches from Claude
Code's environment (`subscription_env()`), because with any of those set Claude Code bills
elsewhere. One-time setup per machine: install Claude Code, then run `claude` once and log in
with the subscription account.

**Availability:** `claude mcp list` must show the CCG Eval connector. Otherwise the instance
reports `claude_login_needed` and eval jobs wait.

**Settings** (Admin > Settings > System > Claude eval, stored in `agent_settings`):
- Regular and deep model, from a **hard-coded list** in `src/agent/eval.ts` (`EVAL_MODELS`:
  Latest Opus = the `opus` alias, Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.2). Update that list
  when new models ship. The default is Latest Opus.
- Max items per run (default 10) and per rolling 24 hours (default 40). The 24-hour count is the
  sum of `result.evaluated` across finished `eval` jobs.
- 30 minutes per run (`EVAL_RUN_TIMEOUT_MINUTES`).

**Limits:**
- **Items per run:** the agent counts successful `save_*_evaluation` results in the stream and
  stops Claude Code right after the Nth, before it claims another item. Leftovers get a new run.
- **Daily limit reached:** eval jobs aren't handed out, and the Agent page shows the count.
- **Deep items:** if the oldest queued item is deep, the run uses the deep model with a limit of 1.
- **Interrupted item:** an item Claude was in the middle of when a run was stopped goes back to the
  queue after 15 minutes (`STALE_IN_PROGRESS_MS`).

**Results:** `evaluated`, `skipped`, `stoppedBecause`, model, turns, duration, and Claude Code's
`total_cost_usd` estimate plus token usage. Nothing is billed on a subscription; this is only to
measure usage.

**Failures:**
- **Subscription usage limit:** the job goes back to the queue and the module pauses for 5 minutes.
- **Unknown model, timeout or Claude Code error:** the job fails, with the message in Admin.

**Confirmed live on 2026-11-25 on the MacBook:** a real queued listing was evaluated and saved
on its own in about 45 seconds (Opus 5.5, subscription). What the run showed:
- **The connector usually isn't ready at startup.** Claude Code's init event often lists claude.ai
  connectors as `pending`, or doesn't list them at all. Claude loads the CCG Eval tools on demand
  with **ToolSearch**, which must stay allowed. So the connector is judged *after* the run: if no
  CCG Eval tool was called and nothing was evaluated, the job goes back to the queue as
  `claude_login_needed`.
- **Usage limits** show up in the stream as `rate_limit_event` with
  `rate_limit_info.status = "rejected"`, plus `resetsAt` (Unix seconds) and `rateLimitType`
  (for example `five_hour`). The agent stops the run when it sees one.
- **Read-only built-in tools** (Glob and so on) are blocked as well as the write and shell tools.

---

### 3.9 Marketplace scout (`ccg_agent/modules/scout.py`, `src/agent/scout.ts`)

This is the front end of the eval pipeline: it does what David does by hand on Facebook
Marketplace and hands the results to the existing intake.

**Searches:** hard-coded in `SCOUT_SEARCHES` in `src/agent/scout.ts`: guitar, gibson guitar,
fender guitar, kramer guitar, squier guitar, squire guitar, bc rich guitar, b.c. rich guitar,
schecter guitar, shecter guitar. The misspellings are common seller spellings. **This may become
a D1 table** (editable in Admin) later.

**A scan (`scout.scan`):**
1. The agent opens each search at
   `/marketplace/search/?query=…&sortBy=creation_time_descend&deliveryMethod=local_pick_up` with
   Facebook's default area for the account, then scrolls 4 times.
2. It collects cards that link to `/marketplace/item/<id>`. Ads are skipped: they don't link to an
   item, and show "Ad" where the city would be.
3. It asks the Worker which IDs are already in `listings`.
4. It picks new ones round-robin across searches, up to the limit, so "guitar" doesn't crowd out
   the brand searches.
5. It submits them through `submitListingUrls`, the same intake as the evaluator's URL box
   (Apify scrape, then `autoQueueListings`), so they reach the `eval` module.

It's **blind on purpose:** no price or keyword filter yet.

**Listings from Reverb and other sources** should be excluded by the local-pickup filter. If any
still get through, add a specific skip.

**Triggers:**
- **"Run scout now"** on Admin > Settings > Agent, with an **"Ignore limits"** option that allows
  up to 200 new listings.
- **Automatic scans** every N hours. This is **off by default**: turn it on in Admin > Settings >
  System > Marketplace scout. The scheduled job is created in `prepareScoutForClaim`.

**Limits:** new listings per scan (10) and per rolling 24 hours (30). The 24-hour count is the sum
of `result.added` across finished scout jobs. Every added listing also costs an Apify scrape and
counts against the eval limits.

**Login:** it uses the agent's Facebook browser profile and login, the same as the paused FBM
module. If Facebook is logged out, the job goes back to the queue with `fb_login_needed`.

**Not yet confirmed live:** the search-URL filters, card parsing on real pages, and scroll loading.

---

### 3.10 Channel queue (`ccg_agent/channels.py`, `src/agent/channel.ts`)

**Why it exists.** CCG's sales channels come in three kinds:

| Kind | Channels | What happens when an item is saved in CCG |
|---|---|---|
| Feed (pull) | Google Merchant feed | Nothing; Google pulls the feed |
| API | Reverb, Gear Exchange, eBay | The Worker updates them during the save |
| Offline (no usable API) | Facebook Marketplace, Craigslist, OfferUp (more to come) | Nothing automatic; adds are kicked off by hand, edits and deletes done by hand |

The channel queue is for the offline kind: the work is queued, and the agent does it with a
browser. Feed and API channels are unchanged.

**Why a separate table, not `agent_jobs`** (decided 2026-12-05): it's a per-item history of
channel work (filterable by CCG number), and later phases add channel rules that don't belong in
the generic job queue: per-channel pacing (OfferUp about one post every 2 minutes), merging
repeated updates for an item, a delete cancelling a pending add.

**Event types:** `offerup_item_add|update|delete`, `fbm_item_add|update|delete`,
`cl_item_add|update|delete`. The `channel` column is the prefix (`offerup`, `fbm`, `cl`).

**Table `channel_queue`:** `id`, `type`, `channel`, `inventory_item_id`, `ccg_number`, `status`,
`result_message`, `created_at`, `created_by`, `claimed_by` (instance), `claimed_at`,
`finished_at`, `requeued_from`. Statuses:

```
queued ──claim──▶ processing ──▶ success | failed
   └──Cancel (Admin)──▶ cancelled
failed / cancelled ──Requeue (Admin)──▶ a NEW queued row (requeued_from = the original)
processing, stuck ──Mark failed (Admin)──▶ failed
```

"Processed" means success, failed or cancelled; the result is success or not; the message is
`success` or the error.

**How the agent works it:** the main loop drains the queue every `channel_poll_seconds` (Admin,
default 60s; the agent learns it from the heartbeat). A drain claims the oldest queued event,
runs its handler (the `HANDLERS` table in `channels.py`, one entry per type), reports the result,
and repeats until the queue is empty. Only the active instance can claim. Events run one at a
time on the main thread, between ordinary jobs, so a long job (an eval run) delays them; that's
accepted for now. Log lines are tagged with the event id, so the event's dialog in Admin shows
them.

**No automatic retry, ever.** An event left `processing` (the agent stopped mid-event) is *not*
re-run, because a half-finished listing must not be posted twice. After 10 minutes Admin offers
**Mark failed**; check the channel, then **Requeue** if needed. Requeue is the only retry.

**Duplicates:** queuing an event that's already queued for the same item returns the existing
one (`enqueueChannelEvent`).

**Admin:** Settings › Agent › **Channel queue**: counts, the poll interval, an **Add event** form
(type + CCG number), filters (status, channel, CCG number), and the events table with Cancel,
Requeue and Mark failed. Clicking a row shows its details and agent log.

**Phases:**

| Phase | Scope | Status |
|---|---|---|
| 1 | Table, agent drain loop, Admin section; events added by hand; **stub handlers** (all succeed except `cl_item_update`, which fails on purpose so Requeue can be tried) | **Built 2026-12-05** |
| 2 | Queue events automatically: list/add actions, saves that change listed fields, sales (delete on the other channels). Call `enqueueChannelEvent()` from the Worker | Planned |
| 3+ | Real handlers per channel: OfferUp from `ccg-offerup-sync`, Craigslist from `ccg-cl-sync`, FBM from `modules/fbm` (the paused `fbm.add`/`fbm.update` jobs are retired then). Per-channel pacing and logins | Planned |

---

## 4. Testing on the MacBook (before the PC exists)

Prerequisites: the worker is deployed and the migration has run (both done 2026-11-24).

**1. Create a key in admin**
- Open **Admin → CCG Agent**. If the page shows an error, the worker deploy hasn't finished.
- Click **Add instance**, name it `MacBook`, and click **Copy**. The key is only shown once.

**2. Set up and start the agent in Terminal**
```bash
cd ~/Documents/Code/ccg/ccg-agent
cp .env.example .env
open -e .env          # replace the placeholder with your key, save, close
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m ccg_agent
```
You should see `CCG Agent … starting on …` and then `Instance 'MacBook' is not active —
standing by.` Leave that Terminal window open.

**3. Check it in admin** (the page refreshes every 10 seconds)

| Test | What to do | What should happen |
|---|---|---|
| Heartbeat | Just wait | MacBook shows **inactive**, "seen Xs ago", your Mac's name, and "dev run" |
| Activate | Click **Activate** | It gets the green **ACTIVE** chip, and Terminal prints "ACTIVE — will take jobs" |
| Ping | Click **Send test ping** | The job goes to **done** within about 20 seconds. Click the row to see the result and logs |
| Cancel | Click **Send 2-min job**, then **Cancel** while it shows **running** | Status shows "working" with a progress note, and the job stops within about 15 seconds |
| Switching keys | Add a second instance ("Home PC") and **Activate** it | MacBook drops to **inactive** and stops taking jobs. Switch back afterwards |
| Shutdown | Press **Ctrl+C** in Terminal | MacBook shows **offline** |
| Logs | Scroll down | Everything Terminal printed is also in the **Logs** box |

**Later:** to start the agent again, run
`cd ~/Documents/Code/ccg/ccg-agent && .venv/bin/python -m ccg_agent`.

**Testing the Worker locally** (no production data involved): run `wrangler dev --local
--persist-to <tmp dir>` with `--var AUTH_USER:test --var AUTH_SECRET:<x>`, apply
`d1-add-ccg-agent.sql` with `wrangler d1 execute listing_evaluator --local --persist-to <same dir>`,
insert an instance row whose `key_hash` is the SHA-256 of a test key, and point the agent at it
with `CCG_BASE_URL=http://localhost:8799`. Sign the admin cookie as `auth=test.<base64url HMAC-SHA256("test", secret)>`.

---

## 5. Setting up the home Windows PC

The full steps are in [README.md](README.md#set-up-the-windows-pc). In short:

- **Hardware/OS:** Windows 11 **Pro**, wired Ethernet, 16 GB RAM (Ryzen 5 / Core i5 class
  preferred for Playwright plus Claude Code).
- **BIOS:** restore on AC power loss = Power On.
- **Windows:** sleep set to Never, Windows Update active hours set, auto-login via `netplwiz`
  (browser automation needs a logged-in desktop).
- **Install:** `winget install Git.Git` and `Python.Python.3.13`, then run
  `scripts/install-windows.ps1 -Key ccga_…`. It sparse-clones to `%USERPROFILE%\ccg`, sets
  user environment variables, registers and starts the "CCG Agent" scheduled task.
- **Remote access:** *(2026-12-05: Tailscale has been removed, so Windows App reaches the PC as
  `CCG-Agent.local` on the shop network only. A remote option is still to be chosen: Chrome Remote
  Desktop, Tailscale again, or a VPN on the shop router.)* Originally: Tailscale plus RDP. End a session with `scripts/rdp-disconnect.cmd` (run
  as administrator), not by closing the window, so the desktop stays unlocked for Playwright.

---

## 6. Adding a module

1. Create `ccg_agent/modules/<name>.py`: subclass `Module`, set `name` (lowercase; it must match
   `agent_jobs.module`), and return `{job_type: handler}`. A handler takes a `JobContext` and
   returns a JSON-serializable dict, or raises an exception to fail the job (the message becomes
   the job error in admin). Long handlers should call `ctx.wait()` or `ctx.check_cancelled()`
   between steps and `ctx.set_detail()` for progress.
2. Register it in `ccg_agent/modules/__init__.py`. Add any dependencies to `requirements.txt`;
   the launcher installs them on the next restart.
3. Queue jobs from the Worker with `enqueueAgentJob(...)`, or by hand from admin. Use
   `dedupeKey` for per-item jobs. Leave `maxAttempts` at 1 unless the job is safe to run twice.

An instance only claims modules that have at least one handler, so an empty shell like `reverb`
never takes jobs.

---

## 7. Roadmap

| Phase | Scope | Status |
|---|---|---|
| 1 | Worker: instances and keys, heartbeat, job queue, logs, admin page | **Done** |
| 2 | Agent: launcher, loop, key check, remote logging, self-update, Windows installer, `system` and `reverb` shell | **Done** |
| 3 | FBM: `fbm.add` (publish + 3 groups) and automatic `fbm.update`, Add to FBM button and out-of-sync warning, `fb-login`, screenshots | **Built, not proven live, PAUSED (see §0)** |
| 4 | `fbm.delete` when an item sells on any channel; shipping changes also synced to Reverb (GX done) | Planned |
| 5 | Harden the home PC: Tailscale, RDP, alerts | Planned |
| 6 | `reverb` deal finder: API crawl, comps, headless Claude Code evaluation, results stored in CCG | Planned |
| C1 | Channel queue: table, drain loop, Admin section, stub handlers (§3.10) | **Built 2026-12-05** |
| C2 | Channel queue: automatic queuing on list / save / sale | Planned |
| C3 | Channel queue: real OfferUp, Craigslist and FBM handlers | Planned |

## 8. Open questions

- **Facebook groups and shipping rules:** global defaults only, or a per-item override when
  clicking "Add to FBM"?
- **Pacing:** the maximum number of Facebook publishes per hour before it looks bot-like.
- **Alerts:** how to be notified of "FB login needed" or "agent offline". Admin banner only, or
  also email or text?
- **Failure screenshots:** upload a screenshot on job failure (the R2 `CUSTOM_ITEMS_BUCKET`
  under an `agent/` prefix)? Not built yet; useful once FBM runs.
