# PRISM roadmap

PRISM is growing from an internal IT help desk into a full PSA (professional
services automation) platform with a built-in RMM (remote monitoring and
management), while staying a first-class tool for internal IT departments.

**Start here when picking the work up anywhere.** This file is the index:
what is being built, in what order, how far along each piece is, and where
its design and plan live. The reasoning behind the shape of the roadmap is in
[the roadmap design](superpowers/specs/2026-10-03-prism-psa-roadmap-design.md);
read that before designing any sub-project.

## Where things stand (updated 2026-11-25)

- **Now: Phase 3, Money** — design approved 2026-11-25
  ([spec](superpowers/specs/2026-11-25-phase3-money-design.md)). Step 1, the
  money core, shipped to `dev` 2026-11-25
  ([plan](superpowers/plans/2026-11-25-phase3-step1-money-core.md)); step 2,
  bills, purchasing, stock, materials and expenses, shipped to `dev`
  2026-11-25 ([plan](superpowers/plans/2026-11-25-phase3-step2-bills-purchasing.md));
  step 3, agreements, invoicing, payments and timesheets, shipped to `dev`
  2026-11-26 ([plan](superpowers/plans/2026-11-26-phase3-step3-agreements-invoicing.md));
  next, step 4: sales (website form, quotes, signed agreements).
- **9b is finished** (2026-11-24): each company's software list, "which
  app?" category steps, the portal's step-by-step picker, copying a tree, and
  the setup checklist.
- **Phase 2 is released as `v0.5.0`** (2026-11-15): the PRISM agent (8a–8d)
  for Windows, macOS and Linux, plus PB, PB2, 9, CS and CN. The owner has
  tested the agent on macOS and Arch; Windows 11 and 10, Ubuntu 24.04 and
  Fedora are still to test. Fixes ship as `v0.5.x`.
- **On `dev` since `v0.5.0`, not yet released** (notes under
  `## Unreleased` in `UPGRADING.md`):
  - The ticket conversation as a text thread, newest first, with the reply
    bar pinned under it and the description on Details (2026-11-16).
  - An MCP server, then Claude connections (MCP-O): Claude signs in to PRISM
    with OAuth and works with tickets through `/mcp`; off until an Owner turns
    it on in Settings › Claude (2026-11-21–22).
  - API keys checked by SHA-256 instead of bcrypt; every ticket route takes
    the company ticket number; a smaller first download (2026-11-21).
  - The agent's window became the **Help desk app** (Start menu,
    Applications, the app list), with Past tickets behind a portal sign-in,
    and a PRISM app icon (2026-11-22–23).
  - A security pass (2026-11-23): every known CVE in dependencies and images
    fixed, a Content-Security-Policy, HSTS, `TRUSTED_PROXIES` for a
    Cloudflare Tunnel, a stronger SSRF guard on calendar feeds, a non-root
    backend container.
- **Phase 1 is released as `v0.4.0`** (2026-11-03): sub-projects 1–7.
- **Open items:**
  - Five browser smoke tests (`projectTemplates`, `companies.projects`,
    `virusscan`) still use the New project form's old labels and the old
    attachment button; they failed before the security pass too.
  - Security follow-ups: an image scan in CI (Trivy), and running
    `frontend/scripts/check-nginx.sh` on a machine with Docker.

## How to resume

1. Find the first sub-project below that is not **Shipped**. The status
   column is the source of truth.
2. Open its spec (the design) and its plan (the step-by-step build). For a
   sub-project that is **Building**, the plan's checkboxes show which steps
   are done. Older shipped plans (before the SLA engine) were not ticked
   as they went, and say so at the top.
3. If it has no spec yet, it is next to be designed: start a brainstorm for
   it, write the spec to `docs/superpowers/specs/`, then the plan to
   `docs/superpowers/plans/`, and link both here.
4. Keep the status column below current as work moves, and update "Where
   things stand" above.

## Working on the code

- **Node:** the test suite needs Node 24 (`>=24.9`).
- **Test database:** the backend tests use the MariaDB on `127.0.0.1:3307`
  (`backend/.env.test`). Apply new migrations to it with
  `cd backend && set -a && . ./.env.test && set +a && npx sequelize-cli db:migrate --env test`
  (`npm run test:migrate` alone doesn't load `.env.test`).
- **Running tests:** while building, run only the affected tests
  (`npx cross-env NODE_OPTIONS=--experimental-vm-modules jest <files>`). Run
  the full backend suite (`npm test`, about 25 minutes) and the browser smoke
  suite (`npm run test:smoke`, which builds the frontend first) once before
  each push. Don't run two suites at once: they share one test database.
- **Migration round-trip tests:** a test that runs an older migration's
  `down`/`up` can drop a table and re-create it without the columns that
  later migrations add, which breaks every later test file. Re-apply the
  later migrations in that test's `afterAll`; see the `later` list in
  `test/integration/desktools.migration.test.js`.
- **Seeded tables:** `resetData` puts seeded lists (tax categories, work
  types) back to their migrated rows. A test that adds to another seeded
  table must clean up after itself, or the next file sees its rows.
- **`domutils` override:** `backend/package.json` forces a patched `domutils`
  under `mailparser`, whose own dependencies still ask for an older one.
  `test/unit/emailHtmlToText.test.js` checks HTML email still converts to
  text. Drop the override once `mailparser` moves on.
- **CI:** a push to `dev` or `main` runs "Build and Publish Docker Images".
  That run calls the test workflow first (the backend suite, not the smoke
  suite) and only builds and publishes the images (`:dev` from `dev`) if it
  passes. A green run means the backend suite passed too.
- **Docs per sub-project:** one spec, one plan (tasks, interfaces and test
  names, not full code), release notes in `UPGRADING.md` under
  `## Unreleased`, and its status row here.

## Decisions so far

| Decision | Choice |
|---|---|
| Audience | One codebase serving both internal IT and MSPs. Client companies always exist; an internal IT install is the one-company case and does not see MSP-only screens unless they are turned on. |
| Build order | Option B: foundation first (desk and projects built sturdy), then RMM core, then money, then the rest of RMM, then docs/reporting. |
| RMM | Built in, not integrated. A PRISM agent covering inventory and monitoring, scripting and automation, patch management, and remote access. |
| Agent platforms | Windows first, written cross-platform (Go) so macOS and Linux follow. |
| Agent signing | Free: PRISM signs the agent with its own certificate, and admins push trust for it (and the agent) via GPO/Intune. A paid code-signing certificate stays a drop-in option, not a requirement. |
| Remote access | Built in, no third-party app: remote shell and file transfer first, then full remote desktop in the browser over WebRTC. |
| End-user tray app | A system-tray helper installed with the agent gives end users a one-click way to submit tickets, pre-filled with who they are and which computer they're on. No separate install or login. |
| Billing | Full billing inside PRISM, including online payments in the client portal. Accounting sync is a connector, not a replacement. |
| Administration | **Owners** (decided 2026-10-11): ownership is a mark on a System Administrator's account, not a role. Exactly one owner (a local account, ideally a service account) marks any number of secondary owners. Owners alone make administrators, change an administrator's account, or change sign-in, mail and integration settings; only the owner marks owners and hands ownership on. A server command recovers a lost owner. |
| Docs | Everything lives in this repo: this roadmap, one spec and one plan per sub-project, release notes in `UPGRADING.md`. |

## Releases

Each phase ships as a minor version; fixes and changes from testing that
phase ship as patch versions of it.

| Phase | Version | Then |
|---|---|---|
| 1. Foundation | `v0.4.0` | `v0.4.1`, `v0.4.2`, … until signed off |
| 2. RMM core | `v0.5.0` | patches as needed |
| 3. Money | `v0.6.0` | patches as needed |
| 4. RMM, the rest | `v0.7.0` | patches as needed |
| 5. Docs and reporting | `v0.8.0` | patches as needed |

- Each finished sub-project is pushed to `dev` untagged.
- When a phase's last sub-project is done, the phase is released the usual way
  (see `RELEASING.md`): its `UPGRADING.md` section is written, `main` is
  fast-forwarded to `dev`, and the version is tagged on `main`.
- The phase is then tested by hand. Bugs, additions and changes found go in
  that phase's **Testing feedback** list below and ship as patch releases.
- The next phase does not start until the current one is signed off.

## Status

Status values: **Not started** → **Designing** → **Planned** → **Building** →
**Shipped** (pushed to `dev`). A phase is **Released** once its version is
tagged.

### Phase 1 — Foundation (`v0.4.0`, Released 2026-11-03)

The ticket desk and project management, built to be relied on: full-featured,
consistent between tickets and projects, and covered by tests.

| # | Sub-project | Status | Spec | Plan |
|---|---|---|---|---|
| 1 | Test baseline — tests that pin down how tickets, projects and time behave today | Shipped | [spec](superpowers/specs/2026-10-03-test-baseline-design.md) | [plan](superpowers/plans/2026-10-04-test-baseline.md) |
| 2 | Client companies — companies, sites, contacts under companies; company on every record; vendors as companies | Shipped | [spec](superpowers/specs/2026-10-04-client-companies-design.md) | [plan 2a](superpowers/plans/2026-10-04-client-companies-core.md) (backend core); [plan 2b](superpowers/plans/2026-10-05-client-companies-screens.md) (screens, vendors, merge, import) |
| 3 | One work model — tasks and subtasks on tickets and projects alike; one time ledger with time per task and subtask. Must resolve the [baseline's known quirks](superpowers/specs/2026-10-03-test-baseline-design.md#known-quirks-pinned-not-fixed) | Shipped | [spec](superpowers/specs/2026-10-05-one-work-model-design.md) | [plan 3a](superpowers/plans/2026-10-06-work-model-split.md) (split and guard); [plan 3b-1](superpowers/plans/2026-10-06-work-model-ledger.md) (tasks and the ledger); [plan 3b-2](superpowers/plans/2026-10-06-work-model-access.md) (access and remaining fixes); [plan 3c](superpowers/plans/2026-10-11-work-model-screens.md) (the screens) |
| 4 | SLA engine — assignment, response and resolution clocks, business hours, pause, breach warnings, escalation | Shipped | [spec](superpowers/specs/2026-10-13-sla-engine-design.md); [due-date change](superpowers/specs/2026-10-13-sla-due-dates-design.md) | [plan](superpowers/plans/2026-10-13-sla-engine.md); [due-date plan](superpowers/plans/2026-10-13-sla-due-dates.md) |
| 5 | Service desk, full feature — queues, canned responses, merge/split, bulk actions, recurring tickets, CC/BCC, signatures, email templates, technician email notifications, capturing tech replies sent from their own mailbox, dependent ticket categories. (Dispatch board moved to 6; approvals dropped — see spec) | Shipped | [spec](superpowers/specs/2026-10-14-service-desk-design.md) | [plan 5a](superpowers/plans/2026-10-14-service-desk-email.md) (email + status rework, 2026-10-15); waiting-on-customer time report (2026-10-15, no plan); [plan 5b](superpowers/plans/2026-10-15-service-desk-tools.md) (desk tools: queues + Take it, canned responses, bulk, merge/split, recurring tickets, 2026-10-16); [plan 5c](superpowers/plans/2026-10-24-ticket-categories.md) (ticket categories, 2026-10-24) |
| 5d | Attachment virus scanning (security) — every uploaded file is scanned with ClamAV before it is stored: staff uploads on tickets, projects, assets, contracts, licenses and the KB, plus inbound email attachments. Decided 2026-10-15: runs as a `clamd` container in docker-compose with freshclam signature updates; PRISM streams files to it over TCP (INSTREAM), no new npm dependency; **fails closed** — if the scanner is unreachable, uploads are refused with a clear error and inbound attachments are not saved (the note lists them as not scanned). Built after 5b | Shipped (2026-10-20) | [spec](superpowers/specs/2026-10-16-attachment-virus-scanning-design.md) | [plan](superpowers/plans/2026-10-16-attachment-virus-scanning.md) |
| 6 | Project management, full feature — phases and milestones, dependencies, timeline view, templates, hour budgets, workload view (one screen over tickets and project tasks; absorbs the dispatch board moved from 5). Also lays the look A foundation and builds every project and workload screen in it ([mockups](https://claude.ai/artifact/NXd5ZYb4P98kk8VjxHwx3H)) | Shipped (to dev, 2026-10-26) | [spec](superpowers/specs/2026-10-25-project-management-design.md) | [plan](superpowers/plans/2026-10-25-project-management.md) |
| 6b | Restyle the rest of PRISM in look A — tickets, dashboard, assets, contacts, companies, knowledge, reports, settings and login, on the foundation 6 builds ([mockups](https://claude.ai/artifact/8New39PfVsHf1Hsjdnk6oM); copies in `docs/mockups/look-a-6b/`). Added 2026-10-25 | Shipped (to dev, 2026-10-26) | [spec](superpowers/specs/2026-10-26-look-a-restyle-design.md) | [plan](superpowers/plans/2026-10-26-look-a-restyle.md) |
| 7 | Client portal (desk) — contact logins (Microsoft 365 sign-in, invite links), submit and track tickets, department/company admins and contact watchers, portal-only KB with per-company/department audiences, Microsoft 365 directory sync for every company | Shipped (to dev, 2026-11-03) — 7a (portal core) 2026-10-27; 7b (Microsoft 365) 2026-11-03 | [spec](superpowers/specs/2026-10-27-client-portal-design.md) | [plan 7a](superpowers/plans/2026-10-27-client-portal-7a-core.md) (portal core); [plan 7b](superpowers/plans/2026-10-27-client-portal-7b-microsoft365.md) (Microsoft 365) |
| PB | Playbooks — forms and checklists on tickets (sections, steps, fields, secure fields, steps shown only when they apply), playbooks applied with a button (rules suggest), per-device forms by device type and MDM, devices created inside the ticket, form steps that check devices out and in, no closing with unfinished forms, MDM list and managed/MDM on devices, export/import. Added 2026-11-06 as a Phase 1 addition; builds on the agent (8), so it ships with the release that carries 8 (`v0.5.0`) | Shipped (to dev, 2026-11-06) | [spec](superpowers/specs/2026-11-06-playbooks-design.md); [mockups](mockups/playbooks-pb/) (approved 2026-11-06) | [plan](superpowers/plans/2026-11-06-playbooks.md) |
| PB2 | Playbooks, simpler — checklists and bundles: one thing to build (a checklist, from two plain questions), paste a document to build it, a list you type into, "Only for" MDM/device-type chips and indenting under yes/no questions instead of "Show when", Try it, a checklist added to a ticket on its own, bundles written as a sentence with category suggestions. Screens and words change; tables and API keep their names. Builds on PB | Shipped (to dev, 2026-11-07) | [spec](superpowers/specs/2026-11-06-checklists-simpler-design.md); [mockups](mockups/checklists-simpler/) (approved 2026-11-06) | [plan](superpowers/plans/2026-11-06-checklists-simpler.md) |
| CS | Company settings — one place for each setting: your company's page in Settings, customers in Companies; each company's own SLA targets, support hours, holidays, portal link, surveys and categories on its one-stop Setup tab, where a new company opens; "What applies here" (bundles, rules, recurring tickets, custom fields); one place each for the timer, notification switches, survey switches and time zones. Four parts | Shipped (to dev, 2026-11-15) | [spec](superpowers/specs/2026-11-14-company-settings-design.md); [mockups](mockups/company-settings-cs/) (approved 2026-11-14) | [plan](superpowers/plans/2026-11-14-company-settings.md) |
| CN | Company numbers — a code per company (WC) and per department (HR); tickets numbered per company (WC-T0042) and projects per company and department (WC-HR-P0007), existing ones renumbered with old numbers still found; projects for a whole company or one department; projects (status and progress) in each company's portal; reports by company with an all-companies total | Built, on the branch | [spec](superpowers/specs/2026-11-15-company-numbers-design.md); [mockups](mockups/company-numbers-cn/) | — |

**Testing feedback (Phase 1):**
- Accounts (2026-10-11): choose the role and permission overrides when creating an account; usernames can be changed.
- Owners (2026-10-11): the Owner role became a mark on a System Administrator's account (one owner, secondary owners set by the owner, a server command to recover a lost owner).
- Parked fixes (2026-10-12): time-entry controls follow the server, no shared local email addresses, upload area only with edit permission, owner recovery seen at once.
- Timers (2026-10-12): several timers at once, a "My timers" list, reminders for timers left running, and a longest-entry limit (12 hours by default).
- Settings (2026-10-12): one menu with search, regrouped pages, one page layout ([spec](superpowers/specs/2026-10-12-settings-redesign-design.md), [plan](superpowers/plans/2026-10-12-settings-redesign.md)).
- Settings cleanup (2026-10-12): unused settings removed, one organization name, assignment rules folded into workflow rules, Modules & tabs removed.

### Phase 2 — The PRISM agent (`v0.5.0`, Released 2026-11-15)

Reshaped 2026-11-03 (owner): the agent, inventory and tray app on Windows,
macOS and Linux, without the rest of RMM. Built as 8a (server and Windows),
8b (macOS), 8c (Linux); released when all three are done.

| # | Sub-project | Status | Spec | Plan |
|---|---|---|---|---|
| 8 | PRISM agent: inventory and the tray app — for Windows, macOS and Linux (owner, 2026-11-03): a system service and per-user tray app (Go; MSI, .pkg, .deb/.rpm), enrollment per company straight to PRISM over HTTPS (no gateway yet, decided 2026-11-03), signed updates; every computer an Asset with hardware, OS, network, installed software, logged-in user and last seen; tray **Submit a ticket** form with a health snapshot. Absorbs the inventory half of 9, the first version of 9b, and 19 (macOS and Linux) | Released in v0.5.0 (2026-11-15) — 8a (server and Windows), 8b (macOS), 8c (Linux: Ubuntu, Fedora, Arch) and 8d (install keys you can copy again, install links, push scripts for PDQ/GPO/Intune/RMMs). Owner tested macOS and Arch; Windows 11 and 10, Ubuntu 24.04 and Fedora still being tested (fixes ship as v0.5.x) | [spec](superpowers/specs/2026-11-03-agent-inventory-tray-design.md); [mockups](mockups/agent-8/) ([canvas](https://claude.ai/artifact/3yKJ5XAMj7giMFSS2XuxCe)) | [plan 8a](superpowers/plans/2026-11-03-agent-8a-server-windows.md) (server and Windows); [plan 8b](superpowers/plans/2026-11-04-agent-8b-macos.md) (macOS); [plan 8c](superpowers/plans/2026-11-04-agent-8c-linux.md) (Linux); [plan 8d](superpowers/plans/2026-11-09-agent-8d-install-links.md) (install links) |
| 9 | Inventory → into 8. Monitoring (heartbeats are in 8; checks and alerts that open tickets) → moved to Phase 4 as 16a (2026-11-03) | Moved | — | — |
| 9b | Per-company ticket categories and software lists: each company its own category tree (never shared), top-level categories for incidents, requests or both, a required choice with Other / I'm not sure on the agent and the portal, the agent's form with the ticket type, categories and attachments; then each company's software list, "which app?" steps, the step-by-step picker on staff and portal forms, copying a tree, a company setup checklist (owner, 2026-11-05 and 2026-11-10) | Shipped (2026-11-24) — categories per company and per type, not sure, the Categories tab and the agent's form (2026-11-11); software lists, which-app steps, the portal stepper, copying a tree and the setup checklist (2026-11-24) | — | [plan](superpowers/plans/2026-11-05-company-ticket-categories-9.md) |
| 9b | Tray app → its first version (Submit a ticket, health snapshot) is in 8; the screenshot button and a "My tickets" list come later (2026-11-03) | Moved into 8 | — | — |
| HD | Help desk app — the agent's window as an app people open (Start menu, Applications, app list): new tickets, their open tickets beside the one they read, Capture my screen, reply pop-ups, Past tickets from the portal behind one sign-in, the PRISM icon | Shipped (2026-11-22–23) | — | — |
| MCP-O | Claude connections — an MCP server for PRISM's tools; Claude signs in with OAuth (discovery, DCR and client ID metadata documents, PKCE, refresh rotation), Settings › Claude, a consent page; off until an Owner turns it on | Shipped (2026-11-21–22) | — | — |
| SEC | Security pass — dependency and image CVEs, CSP/HSTS/Permissions-Policy, real client IP behind a Cloudflare Tunnel, SSRF guard, non-root backend, read-only workflow tokens | Shipped (2026-11-23) | — | — |

**Testing feedback (Phase 2):** _none yet_

### Phase 3 — Money (`v0.6.0`)

To be built as a full feature set (owner, 2026-11-24), designed as one:
[spec](superpowers/specs/2026-11-25-phase3-money-design.md) (approved
2026-11-25). Built in seven steps: 1 money core, 2 bills and purchasing,
3 agreements, invoicing and payments, 4 sales, 5 project billing, 6 books
reports, 7 a security check. Each step gets its own plan. Step 1 shipped
2026-11-25 ([plan](superpowers/plans/2026-11-25-phase3-step1-money-core.md)),
step 2 the same day ([plan](superpowers/plans/2026-11-25-phase3-step2-bills-purchasing.md)),
step 3 on 2026-11-26 ([plan](superpowers/plans/2026-11-26-phase3-step3-agreements-invoicing.md)).

| # | Sub-project | Status | Spec | Plan |
|---|---|---|---|---|
| 10 | Rates and timesheets — work types, roles, rate cards, weekly timesheets with approval | Done (`dev`, steps 1 and 3) | [spec](superpowers/specs/2026-11-25-phase3-money-design.md) | [plan](superpowers/plans/2026-11-26-phase3-step3-agreements-invoicing.md) |
| 11 | Product catalog and procurement — products and services, purchase orders, receiving, stock, assets from receipts | Done (`dev`, step 2) | [spec](superpowers/specs/2026-11-25-phase3-money-design.md) | [plan](superpowers/plans/2026-11-25-phase3-step2-bills-purchasing.md) |
| 12 | Service agreements — managed services, block hours, retainers, T&M, fixed fee, coverage rules | Done (`dev`, step 3) | [spec](superpowers/specs/2026-11-25-phase3-money-design.md) | [plan](superpowers/plans/2026-11-26-phase3-step3-agreements-invoicing.md) |
| 13 | Billing and invoicing — billing review, invoices, tax, receivables, online payments, autopay, reminders, accounting sync | Done (`dev`, step 3; accounting sync later) | [spec](superpowers/specs/2026-11-25-phase3-money-design.md) | [plan](superpowers/plans/2026-11-26-phase3-step3-agreements-invoicing.md) |
| 14 | Sales — opportunities, quotes, e-signature in the portal, convert to project/agreement/order | Not started | — | — |
| 15 | Project billing — fixed fee, T&M, milestones, money budgets | Not started | — | — |

**Testing feedback (Phase 3):** _none yet_

### Phase 4 — RMM, the rest (`v0.7.0`)

| # | Sub-project | Status | Spec | Plan |
|---|---|---|---|---|
| 16a | Monitoring and alerts — checks (disk, services, events, uptime) and alerts that open tickets, on the agent from 8. Moved from Phase 2 row 9 (2026-11-03) | Not started | — | — |
| 16 | Scripting and automation — script library, run on device or group, schedules, results | Not started | — | — |
| 17 | Patch management — approval policies, maintenance windows, compliance | Not started | — | — |
| 18a | Remote shell and file transfer — live PowerShell/command prompt and file browse/upload/download from PRISM | Not started | — | — |
| 18b | Remote desktop — screen and input in the browser over WebRTC, user-session helper, login/UAC screens, multi-monitor, clipboard, consent prompt, relay through the gateway | Not started | — | — |
| 19 | macOS and Linux agents → in 8 from the start (owner, 2026-11-03); here only what Phase 4's features need on them | Moved into 8 | — | — |

**Testing feedback (Phase 4):** _none yet_

### Phase 5 — Docs and reporting (`v0.8.0`)

| # | Sub-project | Status | Spec | Plan |
|---|---|---|---|---|
| 20 | Client IT documentation and credential vault | Not started | — | — |
| 21 | MSP reporting — profitability, utilization, MRR, receivables aging, quarterly business reviews | Not started | — | — |
| 22 | Integrations — outgoing webhooks, published API docs, Teams/Slack | Not started | — | — |

**Testing feedback (Phase 5):** _none yet_

### Wishlist (from the Gorelo review, 2026-11-26)

Features the owner wants after reviewing Gorelo (an all-in-one PSA + RMM).
Not yet placed in a phase; each needs a spec before it is planned. The RMM
items from the same review belong to Phase 4 and are kept in the Claude Code
memory note `project_rmm_scope_from_gorelo.md`, to read before designing it.

| Item | Status | Spec | Plan |
|---|---|---|---|
| Vendor email thread inside a ticket — a separate conversation with a vendor's support, kept on the ticket, never copied to the client | Not started | — | — |
| Shipment tracking on tickets — a tracking number shows the delivery status | Not started | — | — |
| "Who else is viewing / replying" on a ticket, so two technicians don't answer at once | Not started | — | — |
| Portal branding per portal — logo, colours, favicon, sign-in background, custom domain | Not started | — | — |
| Two-way calendar sync (Outlook / Microsoft 365) — put a ticket or task on a technician's calendar | Not started | — | — |
| Password manager sync (e.g. Bitwarden) — goes with 20, client documentation and credential vault | Not started | — | — |
| Native iOS and Android apps — eventually | Not started | — | — |
| Approvals by a client contact — **the owner reversed the 2026-10-14 decision to drop approvals** ([service desk design](superpowers/specs/2026-10-14-service-desk-design.md)) on 2026-11-26; it can come back as a workflow-rule action | Not started | — | — |
| Maybe later: Pax8 subscription counts as a quantity source on agreement lines (beside per user, per device and Microsoft 365 license counts) | Not started | — | — |
