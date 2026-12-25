# Open Project Manager 🚀

A lightweight, fast, and self-hosted project management web application inspired by Vikunja. Built with **Next.js 15+ (App Router)**, **TypeScript**, **Tailwind CSS**, and **SQLite / PostgreSQL + Prisma ORM (v7)**.

[![CI](https://github.com/jciccio/open-project-manager/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jciccio/open-project-manager/actions/workflows/ci.yml)
[![Tests](https://img.shields.io/badge/tests-162%20passed-emerald?logo=vitest)](https://github.com/jciccio/open-project-manager)
[![Downloads](https://img.shields.io/github/downloads/jciccio/open-project-manager/total?logo=github&label=downloads)](https://github.com/jciccio/open-project-manager/releases)
[![Docker](https://img.shields.io/badge/docker-ready-2496ED?logo=docker&logoColor=white)](https://github.com/jciccio/open-project-manager)
[![MCP Native](https://img.shields.io/badge/MCP-native-7C3AED)](https://github.com/jciccio/open-project-manager)
[![Stack](https://img.shields.io/badge/Stack-Next.js%2015%20%7C%20TypeScript%20%7C%20SQLite%20%26%20Postgres%20%7C%20Prisma%207-indigo)](https://github.com/jciccio/open-project-manager)

---
<img width="1512" height="731" alt="Screenshot 2026-08-09 at 12 28 28 PM" src="https://github.com/user-attachments/assets/bbf583f6-7c34-419c-82c6-4e44a71c7361" />
<img width="1512" height="657" alt="Screenshot 2026-08-09 at 12 32 36 PM" src="https://github.com/user-attachments/assets/ea71ba27-8c15-4263-bcad-0b8c46313f5c" />

<img width="794" height="696" alt="Screenshot 2026-08-09 at 12 32 23 PM" src="https://github.com/user-attachments/assets/9c81cd08-8fe2-486b-8a17-da6df13bbc31" />
<img width="1511" height="700" alt="Screenshot 2026-08-09 at 12 35 04 PM" src="https://github.com/user-attachments/assets/33e3e52b-d7b5-4c37-8066-a3c245ee2a2d" />
<img width="1507" height="717" alt="Screenshot 2026-08-09 at 12 34 24 PM" src="https://github.com/user-attachments/assets/32dc835d-e0ee-427c-beff-f3735a12a733" />


---

## ✨ Features

- 🔒 **User Authentication & API Token Management**: Password login, profile settings, and revocable machine/API tokens for external scripts and LLMs.
- 🌐 **Multi-Language Support (i18n)**: Switch between English (`EN`) and Spanish (`ES`) locales with persistent preference.
- 🔌 **Programmatic REST API (`/api/v1/*`)**: Comprehensive REST API with Bearer token authentication for full card, project, column, comment, and attachment automation.
- 🤖 **Model Context Protocol (MCP)**: Built-in stdio transport and REST JSON-RPC endpoint for AI agents (Claude, Cursor, Antigravity) to query and manage cards.
- 🎨 **Dark & Light Mode Switcher**: Seamless theme switcher with persistent user preference.
- 📊 **Multiple Project Views**: Switch between Kanban Board, Structured List View, Analytics & Graphs (Recharts), and Monthly Calendar View.
- 🏷️ **Human-Friendly Card Identifiers**: Stable per-project human keys (`PROJ-123`) with instant lookup API (`GET /api/v1/cards/by-identifier/:id`).
- 📁 **Project & Card Archiving**: Archive completed projects or individual cards (`isArchived: true`) to maintain clean active views.
- 📋 **Customizable & Reorganizable Board Columns**: Create custom columns and reorder columns left/right with instant SQLite persistence. Each column belongs to a state group (Backlog, Unstarted, Started, Completed, Cancelled) and can carry a color and a description. Cards in Completed columns get a completion timestamp; Cancelled columns close cards without completing them.
- 🎯 **Rich Task Card Metadata**:
  - **Story Points**: Track task estimation points.
  - **Priority Levels**: Explicit `NONE`, `LOW`, `MEDIUM`, `HIGH`, or `URGENT` priorities.
  - **Assignees & Owners**: Assign team members to cards.
  - **Labels**: Tag cards with project-scoped or global color-coded labels (e.g. Frontend, Backend, Bug).
  - **Due Dates & Completion Timestamps**: Set deadlines and automatically track completion timestamps when cards reach done columns.
- ✅ **Subtasks & Hierarchical Task Management**:
  - Break larger cards down into actionable subtasks directly within the Card Detail Modal.
  - Quick-add subtasks inline and toggle status with interactive completion checkboxes.
  - Visual progress tracking with completion ratios and progress bars on both the detail modal and Kanban cards.
  - Parent card breadcrumbs and click-through navigation to jump between parent and child tasks, with instant detachment.
  - Kanban board filter toggle to show or hide subtasks from column lanes to prevent board clutter.
- 🔗 **Card Dependencies & Relations**: Connect cards with `BLOCKS`, `BLOCKED_BY`, and `RELATES_TO` relationship links.
- 📎 **File Attachments**: Upload, stream, list, and delete card attachments (documents, images, logs) via UI, REST API, and base64 MCP tools.
- 📄 **Card Cursoring & Pagination**: Cursor-based pagination (`limit` & `cursor`) for large project card listings. Archived cards are left out unless you pass `isArchived=true`.
- 💬 **In-Place Comment Editing & Feeds**: Discuss tasks and edit comments in-place across UI, REST API (`PATCH /api/v1/comments/:id`), and MCP tools.
- 🐳 **Official Docker Image & Compose**: Multi-stage `Dockerfile` standalone build and single-command `docker-compose.yml` (SQLite) & `docker-compose.postgres.yml` (PostgreSQL) orchestration with automated migration bootstrapping.
- 🪶 **Flexible Database Engine**: Single `.sqlite` file database stored locally (`dev.db`) by default, with opt-in PostgreSQL support via connection string (`DATABASE_URL=postgresql://...`).
- 🛡️ **Privacy-First Anonymous Telemetry**: Anonymized, non-PII deployment heartbeat to track software usage and versions. Completely opt-out anytime via UI, API, or `OPM_TELEMETRY_DISABLED=1`. See [docs/TELEMETRY.md](docs/TELEMETRY.md).

---

## ⚡ Quick Start & Installation Guide

Get Open Project Manager up and running in under 2 minutes. You can run it effortlessly with **Docker Compose** (recommended for testing or self-hosting) or set up **Local Development** to contribute and customize code.

---

### 📦 Prerequisites & Required Downloads

Make sure you have the necessary tools installed for your preferred setup method:

| Tool | Required For | Recommended Version | Download / Installation Link |
|---|---|---|---|
| **[Docker Desktop](https://www.docker.com/products/docker-desktop/)** or Docker Engine + Compose | Docker Setup | v24+ / Compose v2+ | [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/) |
| **[Node.js](https://nodejs.org/)** | Local Development | v22.x LTS (22.22.2 or newer) | [nodejs.org](https://nodejs.org/) |
| **[Yarn](https://yarnpkg.com/)** or **npm** | Local Development | `yarn` v1.22+ or `npm` v9+ | `npm install -g yarn` |
| **[Git](https://git-scm.com/)** | Both | Any modern version | [git-scm.com](https://git-scm.com/) |
| **OpenSSL** | Both (Token Generation) | Preinstalled on macOS/Linux | Windows: Included with Git Bash |

---

### 🐳 Option 1: Docker Compose (Fastest & Recommended)

Docker Compose provides a fully isolated, zero-dependency environment with automatic SQLite database migrations and persistent volume storage.

#### Step 1: Clone the Repository
```bash
git clone https://github.com/jciccio/open-project-manager.git
cd open-project-manager
```

#### Step 2: Configure Environment Secret
Create a `.env` file containing a secure random secret for JWT authentication. **The application refuses to start without this**:
```bash
# macOS / Linux / Git Bash:
echo "JWT_SECRET=$(openssl rand -base64 32)" > .env
```
*(On Windows PowerShell without OpenSSL, generate any 32+ character random string and put `JWT_SECRET=your-random-32-char-secret-string` into `.env`)*

#### Step 3: Launch Containers
```bash
docker compose up -d
```
> **How it works**: Docker Compose automatically runs the `migrate` service first (`prisma migrate deploy` against the `opm_data` volume) to initialize the SQLite database schema, then starts the web server.

#### Step 4: Seed Sample Data & Demo Accounts
Run the seed script inside the migrator container to populate initial demo accounts, columns, cards, and labels:
```bash
docker compose run --rm migrate npx tsx prisma/seed.ts
```

#### Step 5: Access the Application
Open **[http://localhost:3000](http://localhost:3000)** in your browser!

```bash
# View live container logs:
docker compose logs -f

# Stop containers:
docker compose down
```

> 💡 **Prefer PostgreSQL?** Add `POSTGRES_PASSWORD=$(openssl rand -hex 24)` to `.env`, run `docker compose -f docker-compose.postgres.yml up -d` and seed with `docker compose -f docker-compose.postgres.yml run --rm migrate npx tsx prisma/seed.ts`. See the [Docker Deployment](#-docker-deployment) section below for details.

---

### 💻 Option 2: Local Development (Node.js & Yarn)

Follow these steps if you want to run the code locally, contribute features, or modify components.

#### Step 1: Clone Repository & Install Dependencies
```bash
git clone https://github.com/jciccio/open-project-manager.git
cd open-project-manager
yarn install
# (or: npm install)
```

#### Step 2: Configure Environment Secret
Create your `.env.local` configuration file with a generated JWT secret:
```bash
echo "JWT_SECRET=$(openssl rand -base64 32)" > .env.local
```
*(Optional: see `.env.example` to configure OIDC / Single Sign-On or PostgreSQL)*

#### Step 3: Initialize the SQLite Database
Apply Prisma database migrations to create your local SQLite file (`dev.db`):
```bash
npx prisma migrate deploy
```
> [!NOTE]
> `npx prisma db push` can also be used for quick local prototyping without migrations. However, databases initialized with `db push` must be baselined with `npx prisma migrate resolve --applied <migration>` prior to running `prisma migrate deploy` to ensure SQLite table redefine operations preserve existing columns (such as `oidcSubject`).

#### Step 4: Seed Demo Accounts & Sample Projects
Populate the database with sample boards, cards, labels, and default credentials:
```bash
yarn db:seed
# (or: npx tsx prisma/seed.ts)
```

#### Step 5: Start the Development Server
```bash
yarn dev
```
Open **[http://localhost:3000](http://localhost:3000)** in your browser with hot reloading enabled!

---

### 🔑 Demo Login Credentials

Once seeded (via either Docker or Local development), you can log in with the following pre-configured accounts:

| Account | Email | Password | Isolated Project / Role |
|---|---|---|---|
| **Admin Account** | `admin@example.com` | `password123` | Open Project Manager MVP |
| **Jose Account** | `jose@example.com` | `password123` | Jose's Autonomous Systems |

> ℹ️ On a fresh instance, the first person to open `/register` creates the first account. After that, registration is closed and an administrator with access to the server creates accounts:
> ```bash
> yarn user:create --email jose@example.com --name "Jose"
> ```
> It prints a temporary password to share privately, which the new user changes under Profile Settings. Project owners can then add them from the members modal. On an instance with SSO, people sign in through the identity provider instead.

---

## 📊 System Benchmarks & Memory Load Testing

Open Project Manager is profiled using Node process memory inspecting APIs (`process.memoryUsage()`) and real-time stress testing.

### 1. Idle & Baseline Memory Metrics
| Resource / Metric | Benchmark Value | Description |
|---|---|---|
| **Process RAM (RSS)** | **~78 MB** | Total Node.js Resident Set Size in idle state |
| **Heap Memory Used** | **~12 MB** | Active V8 JavaScript engine heap memory |
| **Heap Memory Total** | **~18 MB** | Allocated V8 JavaScript heap memory |
| **SQLite Storage Size** | **~76 KB** | Initial SQLite database file size (`dev.db`) |
| **Test Suite Execution** | **1.19s** | Time to execute 8 integration tests |

### 2. High-Concurrency Stress & Load Test Metrics
Simulates **1,500 database mutations & card operations** (creating 500 cards, updating metadata, moving across columns, adding comment feeds) in concurrent batches:

| Stress Test Metric | Value | Description |
|---|---|---|
| **Throughput / Speed** | **1,604 ops/sec** | 1,500 operations completed in **935ms** |
| **Peak RAM Usage (RSS)** | **166.52 MB** | Peak Resident Set Size memory under heavy burst load |
| **Peak Heap Memory Used** | **39.95 MB** | Peak V8 JavaScript heap during batch processing |
| **RAM Delta (Load vs Idle)** | **+88.25 MB** | Net RAM increase during 1,500 item concurrent burst |

### 🧪 How to Run Tests & Load Benchmarks Yourself

You can execute the automated tests, baseline benchmarks, or stress load tests locally at any time:

```bash
# 1. Run automated integration test suite (CRUD, JWT, Hashing)
yarn test

# 2. Profile baseline Node.js process RAM & SQLite database size
yarn benchmark

# 3. Execute high-concurrency memory load & throughput stress test (1,500 ops)
yarn load-test
```

---

## 🔌 Programmatic REST API Guide

Open Project Manager exposes a REST API under `/api/v1/` for automation and script integration.

### 1. Authenticate & Obtain JWT Token
```bash
curl -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "admin@example.com", "password": "password123"}'
```
*Returns:* `{ "success": true, "token": "YOUR_JWT_TOKEN", ... }`

### 2. List Active Projects
```bash
curl -X GET http://localhost:3000/api/v1/projects \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

### 3. Create a New Project
```bash
curl -X POST http://localhost:3000/api/v1/projects \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name": "Automated Pipeline", "description": "CI/CD automated tasks", "color": "#6366f1"}'
```

### 4. Create a Task Card
```bash
curl -X POST http://localhost:3000/api/v1/cards \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "projectId": "PROJECT_ID",
    "columnId": "COLUMN_ID",
    "title": "Deploy v1.2 release",
    "priority": "HIGH",
    "points": 5,
    "owner": "Sarah"
  }'
```

### 5. Move a Card to Another Column
```bash
curl -X POST http://localhost:3000/api/v1/cards/CARD_ID/move \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "targetColumnId": "DONE_COLUMN_ID",
    "newOrder": 0
  }'
```

### 6. Query Card by Human Identifier (e.g. OPM-1)
```bash
curl -X GET http://localhost:3000/api/v1/cards/by-identifier/OPM-1 \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

### 7. Paginated Card Listing
Pass the `nextCursor` value from the previous response as `cursor` to fetch the next page. `nextCursor` is `null` on the last page. Cursor pagination is only supported with `orderBy=order` (the default); non-`order` sorts (`priority`, `dueDate`, `createdAt`, `updatedAt`) return up to `limit` (max 100) matching cards with `nextCursor: null`. Note that card listings return `_count.comments` and cap the included inline comments at the 10 most recent comments per card; use `GET /api/v1/cards/:id/comments` to retrieve full comment history.
```bash
curl -X GET "http://localhost:3000/api/v1/cards?projectId=PROJECT_ID&limit=10&cursor=NEXT_CURSOR" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

### 8. Upload & List File Attachments
```bash
# Upload attachment via JSON base64
curl -X POST http://localhost:3000/api/v1/cards/CARD_ID/attachments \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"filename": "log.txt", "contentBase64": "SGVsbG8gV29ybGQ=", "mimeType": "text/plain"}'

# List card attachments
curl -X GET http://localhost:3000/api/v1/cards/CARD_ID/attachments \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

### 9. Discord Bot Integration
Open Project Manager supports Discord Interactions (`/opm` slash commands and the `"Unfurl OPM Cards"` message context menu) as well as Discord channel event notifications via webhooks (`#171`). For app creation and portal setup details, see the official [Discord Developer Documentation](https://docs.discord.com/developers/quick-start/getting-started).

1. **Environment Configuration**:
   Set `DISCORD_PUBLIC_KEY` and `APP_URL` on the server (plus `DISCORD_APPLICATION_ID` and `DISCORD_BOT_TOKEN` to register slash commands with Discord):
   ```bash
   DISCORD_PUBLIC_KEY=your_discord_application_public_key_hex
   APP_URL=https://your-domain.com

   # Used by `npm run discord:register` to register `/opm` and `Unfurl OPM Cards`:
   DISCORD_APPLICATION_ID=your_discord_application_id
   DISCORD_BOT_TOKEN=your_discord_bot_token
   # Optional: register instantaneously to one guild during testing
   # DISCORD_GUILD_ID=your_test_server_id
   ```
2. **Discord Interactions Endpoint & Command Registration**:
   - Point your Discord Application's **Interactions Endpoint URL** to:
     ```text
     https://your-domain.com/api/v1/integrations/discord/interactions
     ```
     When Discord provides `application_id` and `token`, the endpoint responds immediately within Discord's 3-second limit using an ephemeral Deferred Response (`type: 5`) and patches the final reply via Next.js `after()`.
     - Note: Interaction ID deduplication (`seenInteractionIds`, 5-minute TTL) is kept in single-process memory, which fits single-container deployments; multi-instance deployments would need a shared store for cross-instance replay protection.
   - Register the `/opm` command (`help`, `link [token]`, `whoami`, `unlink`, `list [key]`, `columns [key]`, `get [identifier]`, `unfurl [url]`, `move [identifier] [column]`, `create [key] [title]`, `new [title]`) and `"Unfurl OPM Cards"` message context menu command using:
     ```bash
     npm run discord:register
     ```
     *(Accepted option name aliases in the handler also include `code` for `link`, `project` for `key`, `card` for `identifier`, `link`/`text` for `unfurl`, and `destination`/`to` for `column`.)*
3. **Account Linking (Short-Lived Single-Use Code)**:
   - Open your **User Profile** modal in Open Project Manager, scroll to **Discord Bot**, and click **New Link Code** (calls `POST /api/v1/integrations/discord/link-code` with your interactive browser session; Bearer API tokens are rejected with `403`).
   - Run the generated `/opm link <code_here>` command in Discord within 10 minutes.
   - You can view and revoke linked Discord accounts at any time from the same **Discord Bot** section in your User Profile (`GET`/`DELETE /api/v1/integrations/discord/links`), or run `/opm unlink` in Discord.
4. **Channel Event Notifications (Discord Webhooks)**:
   - To stream card and project events (`card_created`, `moved`, `project_changed`, `comment_added`, `archived`, etc.) to a Discord channel, create a Discord Incoming Webhook in your channel settings and paste its `https://discord.com/api/webhooks/...` URL into **Project Settings → Webhooks**.
   - OPM automatically detects Discord webhook URLs and formats rich embeds with card deep links (`/projects/<projectId>?card=<KEY-NNN>`) and `allowed_mentions: { parse: [] }` while continuing to send standard OPM JSON payloads to non-Discord webhook URLs.
5. **Commands & Link Unfurling**:
   - `/opm whoami`: Check which OPM user is linked to your Discord account.
   - `/opm unlink`: Unlink your Discord account.
   - `/opm list <key>` or `/opm list <owner/key>`: List open cards in a project grouped by column (ephemeral, bounded to Discord's 2000-character limit).
   - `/opm columns <key>` or `/opm columns <owner/key>`: List available columns in a project (ephemeral).
   - `/opm get <KEY-123>` / `/opm get <owner/KEY-123>` / `/opm get <card-url>`: Inspect a card's status, priority, points, and assignees in an ephemeral embed linking directly to `/projects/<projectId>?card=<KEY-123>`.
   - `/opm unfurl <url>`: Unfurl one or more OPM card deep-link URLs into ephemeral embeds (up to 5 cards, `VIEWER`-access checked).
   - **Message Context Menu (`Unfurl OPM Cards`)**: Right-click any message in Discord (`Apps → Unfurl OPM Cards`) to privately unfurl OPM card URLs contained in that message without requiring a separate persistent Gateway bot process.
   - `/opm move <KEY-123> <column>`: Move a card to a designated column (ephemeral response).
   - `/opm create <key> <title>` or `/opm create <owner/key> <title>`: Create a card in the specified project (ephemeral response).
   - `/opm new <title>`: Quick-create a card in your default active writable project (ephemeral response).

### 10. Inbound Email Webhook (Card Creation)
Create cards automatically from inbound email services (e.g. SendGrid Inbound Parse, Mailgun, Postmark, AWS SES via an HTTP relay or webhook adapter):
```bash
curl -X POST http://localhost:3000/api/v1/inbound-email \
  -H "X-Inbound-Token: YOUR_INBOUND_EMAIL_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "opm+PROJ@inbound.example.com",
    "from": "user@example.com",
    "cc": "team@example.com",
    "subject": "Task Title",
    "text": "Detailed task description",
    "spf": "pass",
    "dkim": "{@example.com : pass}",
    "dmarc": "pass",
    "messageId": "<message-id-123@example.com>"
  }'
```

- **Authentication**: Set `INBOUND_EMAIL_TOKEN` on the server and pass it via `X-Inbound-Token` or `Authorization: Bearer`. User API Bearer tokens are also accepted (in which case the caller's authenticated email overrides `from`).
- **Inbound Domain Configuration**: Set `INBOUND_EMAIL_DOMAIN` (e.g. `inbound.example.com`) so inbound routing matches your mail domain. When unset, routing is restricted exclusively to local domains (`opm.local` and `localhost`) so unrelated addresses (such as `task+tag@gmail.com`) are ignored.
- **Relay, Payload Format & Spoofing Protection**: Inbound mail relays must shape payloads into JSON with `to`, `from`, optional `cc`, optional `subject`, `text` / `html`, optional `messageId` (or `message_id`), and DMARC/DKIM/SPF verdicts. Oversized bodies (>1 MB per field / >3 MB raw JSON) or headers (>64 KB `to`/`cc`) are rejected with HTTP 200 (`accepted: false`) so relays do not retry indefinitely. Webhook requests require `dmarc: "pass"` or a domain-aligned DKIM pass matching the `from` domain (rejecting `fail`, `softfail`, `none`, `neutral`, `permerror`, `temperror`, cross-domain passes, or missing verdicts); relays should also drop DMARC-failing mail before forwarding.
- **Deduplication & Privacy**: Retried deliveries sharing the same `messageId` are deduplicated per project; when `messageId` is omitted, a 1-hour sliding content-hash window prevents immediate retries from duplicating cards without swallowing recurring emails. Remote images in inbound HTML/Markdown email bodies are stripped on ingest to prevent tracking pixels from firing on card view.
- **Recipient Routing**: Specify the project key via plus-addressing (e.g. `opm+KEY@inbound.domain`, `task+KEY@inbound.domain`) or direct address (`KEY@inbound.domain` / `KEY+subtag@inbound.domain`) across `to` and `cc` headers.
- **Sender Authorization**: The sender (`from`) must correspond to a registered OPM user with `OWNER`, `ADMIN`, or `MEMBER` permissions on the target project. Unregistered, non-member, `VIEWER`, or unauthenticated emails are safely rejected without creating cards.
- **Scope**: Email-to-card attachment ingestion is planned for a follow-up PR (part of #169).

### 11. Slack App Integration
Open Project Manager provides a Slack app integration (Part 1 of `#170`) supporting `/opm` slash commands and Slack Event Subscriptions URL verification.

1. **Environment Configuration**:
   Set `SLACK_SIGNING_SECRET` and `APP_URL` on the server:
   ```bash
   SLACK_SIGNING_SECRET=your_slack_signing_secret_here
   APP_URL=https://your-domain.com
   ```
2. **Slack App Settings**:
   - **Slash Commands**: Configure the `/opm` command pointing Request URL to `https://your-domain.com/api/v1/integrations/slack/commands`. When Slack provides `response_url`, the route acknowledges immediately (within Slack's 3-second timeout) and posts the command result asynchronously via `response_url`.
   - **Event Subscriptions (Verification)**: Point Request URL to `https://your-domain.com/api/v1/integrations/slack/events` to complete Slack's `url_verification` handshake and receive signed (`X-Slack-Signature`) event acknowledgments. Note: automatic `link_shared` unfurling (`chat.unfurl`) and channel activity broadcasts (`chat.postMessage`) via a Slack Bot Token are not wired in this release; use `/opm get <KEY-123>` for inline Block Kit card unfurls.
3. **Usage**:
   - `/opm link <api-token>`: Link your Slack user to your OPM account (scoped by Slack workspace `team_id`) using an API token generated in User Profile. The link is authenticated and checked against active API tokens and `tokenVersion`.
   - `/opm whoami`: Check which OPM user account is linked to your Slack user.
   - `/opm unlink`: Unlink your Slack account.
   - `/opm get <KEY-123>` or `/opm get <owner/KEY-123>`: Inspect a card's status, priority, points, assignee, and project (ephemeral response).
   - `/opm create <KEY> <title>` or `/opm create <owner/KEY> <title>`: Create a card in the specified project.
   - `/opm new <title>`: Create a card in your default active writable project (ephemeral response).

---

## 📥 Importing an Existing Board (Vikunja)

Open Project Manager can pull a whole board — projects, kanban buckets, cards,
labels, priorities, due dates and comment history — out of another tool through
the import framework in `src/lib/import/`. A **Vikunja** adapter ships in the box.

Configure the source on the **server** (never in the request, so an API token
holder cannot point the importer at an arbitrary host):

```bash
VIKUNJA_URL=http://localhost:3456/api/v1  # Or http://<your-vikunja-host>:3456/api/v1
VIKUNJA_API_TOKEN=your-vikunja-read-token
VIKUNJA_IMPORT_USER_EMAIL=you@example.com  # the only OPM account allowed to import over the API
```

The Vikunja token is server-wide, so the API route only accepts imports from the
account named in `VIKUNJA_IMPORT_USER_EMAIL`; without it, use the command line below.

Then trigger it. Always dry-run first. It writes nothing and reports what would be
created, skipped, or fail (`would_fail`, for example a card whose bucket has no
matching column):

```bash
# Dry run
curl -X POST http://localhost:3000/api/v1/import \
  -H "Authorization: Bearer YOUR_OPM_TOKEN" -H "Content-Type: application/json" \
  -d '{"source": "vikunja", "projectIds": [2], "dryRun": true}'

# Live import (omit projectIds to import every project the source token can see)
curl -X POST http://localhost:3000/api/v1/import \
  -H "Authorization: Bearer YOUR_OPM_TOKEN" -H "Content-Type: application/json" \
  -d '{"source": "vikunja", "projectIds": [2]}'
```

The import runs in the background. Both calls answer `202` with a `jobId` right
away; poll the job until its `status` is `DONE` (the `summary` holds the per-record
results) or `FAILED`:

```bash
curl http://localhost:3000/api/v1/import/JOB_ID -H "Authorization: Bearer YOUR_OPM_TOKEN"
```

One import runs per account at a time. Starting another while one is running
answers `409` with the running job's id, and the command line below refuses to
start until it finishes.

On the machine that owns the database you can skip the API token entirely and run
the same import from the command line:

```bash
VIKUNJA_URL=http://localhost:3456/api/v1 VIKUNJA_API_TOKEN=… \
  npx tsx scripts/import-vikunja.ts --user you@example.com --project 2 --dry-run
```

Every imported entity is recorded in `ImportRecord`, so **the import is safe to
re-run**: previously imported rows come back `skipped` instead of duplicating. A run
that stopped partway (a crash, a restart, a closed terminal) or read only part of a
project's cards finishes the job when you run it again: cards it already wrote get the
parent links and relations the earlier run didn't reach. Records that failed for a
lasting reason, such as an invalid link URL, fail again.

How Vikunja concepts land in OPM:

| Vikunja | Open Project Manager |
|---|---|
| Project | Project |
| Kanban bucket | Column (the view's `done_bucket_id` becomes the Completed group; other buckets are Unstarted) |
| Task | Card (done tasks are forced into the done column when the view has one, keeping `done_at` as `completedAt`) |
| Priority `0…5` | `NONE, LOW, MEDIUM, HIGH, URGENT, URGENT` |
| Label (instance-wide) | Project label — only labels the imported tasks actually use |
| Comment | Comment, keeping the original author and timestamp |
| HTML description | Markdown (OPM renders descriptions with `react-markdown`); checklists keep their checked state |
| Assignees | The card's owner field, listing every assignee's name |
| (no card types in Vikunja) | The default Task, Bug and Feature types, as for a project created in OPM |

Not imported: related tasks, attachments, start and end dates, reminders, repeating
tasks, percent done, task colour, created and updated timestamps (imported cards are
dated at import time), task order within a bucket, archived projects, and the project
hierarchy (sub-projects arrive as top-level projects). Images embedded in a description
still point at the Vikunja instance, so they may not display in OPM (Vikunja attachment
URLs usually need a Vikunja login).

### Plane

A **Plane** adapter reads Plane Cloud or a self-hosted instance through Plane's public
REST API, and runs from the command line only. `POST /api/v1/import` does not accept
Plane as a source, so the API key stays out of the server's configuration.

```bash
# See what would happen. Nothing is written.
PLANE_API_KEY=… npx tsx scripts/import-plane.ts \
  --workspace my-team --project ABC --user you@example.com --dry-run

# Back up the database first, then import.
PLANE_API_KEY=… npx tsx scripts/import-plane.ts \
  --workspace my-team --project ABC --user you@example.com
```

Set `PLANE_URL` for a self-hosted instance (the default is `https://api.plane.so`).
Omit `--project` to include every project the key can see.

Pass `--map-email plane@example.com=opm@example.com` (repeatable) when someone's email
differs between the two, for example when OPM signs them in through SSO.

#### Docker Compose

The app container has no `scripts/` or `tsx`, so run the import through the `migrate`
service, which has both and uses the same database. Run these from the directory that
holds `docker-compose.yml` and its `.env`: Compose reads `JWT_SECRET` from there even
for `migrate`.

```bash
# Back up the data volume (database and attachments) first.
docker compose run --rm -T migrate tar -czf - -C /app data > opm-data-$(date +%Y%m%d).tar.gz

export PLANE_API_KEY=…
export PLANE_URL=https://plane.example.com  # leave out for Plane Cloud

# See what would happen. Nothing is written.
docker compose run --rm -e PLANE_API_KEY -e PLANE_URL migrate \
  npx tsx scripts/import-plane.ts --workspace my-team --project ABC --user you@example.com --dry-run
```

Drop `--dry-run` for the live import. `PLANE_URL` must be reachable from inside the
container, so `localhost` there means the container itself, not the Docker host.

A large import takes hours, and closing the terminal stops it. Start it inside `tmux` or
`screen`, or detach it with `nohup` and `-T` (no terminal), then follow the log:

```bash
nohup docker compose run --rm -T -e PLANE_API_KEY -e PLANE_URL migrate \
  npx tsx scripts/import-plane.ts --workspace my-team --user you@example.com \
  > plane-import.log 2>&1 &
tail -f plane-import.log
```

On `docker-compose.postgres.yml`, add `-f docker-compose.postgres.yml` to each command.
The `tar` step there only covers attachments, so also back up the database with
`pg_dump`, as described in the installation guide.

| Plane | OPM |
|---|---|
| Project identifier | Project key, so `ABC-123` references keep working |
| Work item `sequence_id` | Card number |
| State, with group, color and description | Column |
| Label, with color and description | Label |
| Description and comments (HTML) | Markdown |
| Parent | Parent card |
| Links | Card links |
| `blocking`, `blocked_by` | `BLOCKS` relation |
| `relates_to`, `duplicate` | `RELATES_TO` relation |
| `created_at`, `completed_at`, `target_date` | Same dates on the card |
| Integer estimates | Points |
| Attachments | Card attachments, up to `MAX_ATTACHMENT_BYTES` each |
| Assignees | Card assignees, matched by email |

**Assignees:** an assignee is matched only to the project's owner or an existing member.
The import doesn't add anyone to a project, so anyone else's name goes in the card owner
text. A re-run doesn't update cards that are already imported.

**Project members:** the account that runs the import becomes each imported project's
owner member, so it shows up in the members list and the card owner and assignee
selects. Projects imported by an earlier version, from Plane or Vikunja, have no member
row. Add the missing owner rows once with `npx tsx scripts/backfill-project-members.ts`,
which skips projects that already have one.

**Not imported:** start dates, cycles, modules, label parents, non-integer estimates and
the `start_before`, `start_after`, `finish_before` and `finish_after` relations. Dry and
live runs both list what they found of these, with counts, under "Not carried over".

**Project keys:** OPM keys hold up to 12 letters A-Z and digits, the same length as Plane
identifiers, and a key that's taken gets a suffix. Either change would break references,
so a live run refuses to start if any new project's key is longer, has other characters
(Plane allows a few, such as `_` or a space), or is one this account already uses. A dry
run lists the same problems.

**Nesting:** OPM allows one level of subtasks. Deeper Plane hierarchies report a failure
on the parent link, and the card itself still imports.

**Time:** Plane allows 60 requests per minute per key, and each work item takes about
five requests (links, relations, comments, attachments, and the page it's listed on), plus
two for each attachment file on a live run. A few thousand
items takes several hours, and a dry run about the same. Cards are read before any of
them are written, so a large project writes nothing for a while. The adapter waits for
the rate limit window to reset and retries 429 and 5xx responses.

**Re-running:** a re-run skips what's already imported and adds new comments and
attachments. It reads every work item's comments and attachments from Plane again, but
not the links and relations of cards it already finished, so it takes about half as long.
Use `--project` to limit it.
The first re-run after upgrading from a version that didn't track finished parent and
relation steps goes over the cards imported before once, setting any parent that's
missing (never replacing one) and adding missing relations. That can bring back a parent
link or relation someone removed by hand since that import.

**Relations across projects:** projects import one at a time, and a relation is created
when the second of its two projects runs. That holds across separate `--project` runs too:
importing `ABC` and later `XYZ` creates the relations between them on the second run. A
relation into a project you never import isn't created. A dry run doesn't check these
relations, and prints how many it left out.

If Plane fails to return a work item's links or relations, the import carries on and the
summary counts the work items affected. A re-run doesn't apply them to cards that are
already imported, so those links and relations don't come back. A relation still
arrives from the other card's side when Plane returns it there, since Plane lists a
relation on both work items.

Plane's public API does not return archived work items, drafts or intake items, so an
import does not include them. Unarchive anything you need in Plane first.

Adding another source is one adapter implementing `Importer` (`src/lib/import/types.ts`)
plus one line in the `SOURCES` registry in `src/app/api/v1/import/route.ts`.

---

## ⚡ AI Assistant Skills (`/opm` for Claude Code & Antigravity)

Open Project Manager provides a standardized skill bundle and `/opm` slash commands for **Claude Code** and **Antigravity**. You can manage tasks, transition cards across Kanban columns, and drive feature development directly from your coding assistant:

```bash
# Install skills into your project
yarn install-skills
```

- `/opm list`: View project columns and tasks.
- `/opm move <card> <column>`: Move cards between columns (e.g. Backlog -> To Do -> In Progress -> Done).
- `/opm develop <card>`: Automatically assign task, move to In Progress, load requirements, and guide code implementation.
- `/opm comment <card> <message>`: Add comments and status notes directly from the assistant.

See the comprehensive [AI Assistant Skills Guide](docs/skills.md) for full setup instructions and connection modes.

---

## 🤖 Model Context Protocol (MCP) Integration

Open Project Manager natively supports **Model Context Protocol (MCP)**, allowing external AI models (Claude, GPT-4, Cursor, Antigravity, custom agents) to inspect and manage workspace elements over **Stdio transport** or **REST API endpoints**.

### 1. Local Stdio Integration (Claude Desktop, Cursor, Antigravity)
Run the built-in MCP server via command line or add it to your local AI tool configuration:

```bash
yarn mcp
```

**Example `mcpServers` Configuration (Claude Desktop / Cursor / Antigravity):**
```json
{
  "mcpServers": {
    "open-project-manager": {
      "command": "npx",
      "args": ["-y", "tsx", "scripts/mcp-server.ts"],
      "cwd": "/path/to/open-project-manager",
      "env": { "OPM_MCP_USER": "you@example.com" }
    }
  }
}
```

Stdio connections have no login, so set `OPM_MCP_USER` (an email or user id) to pin the server to one account: every tool call then acts as that user, and a `userId` argument from the client is ignored. The server refuses to start if the value matches no user. Without `OPM_MCP_USER`, each call acts as the `userId` argument the client sends, and the server logs a warning. Anyone who can start this process can already read the database directly, so pinning is about which identity the AI client acts as, not about access control.

The server reads `DATABASE_URL` from its environment (it does not load `.env`). Without it, it uses `dev.db` in its working directory, so set `cwd` as above or add `DATABASE_URL` to `env`.

### 2. Remote REST API for LLM Models (`/api/v1/mcp/*`)

Remote LLMs and HTTP clients can call MCP tools over REST API endpoints:

#### List Available MCP Tools
```bash
curl -X GET http://localhost:3000/api/v1/mcp/tools
```

#### Execute an MCP Tool over REST
```bash
curl -X POST http://localhost:3000/api/v1/mcp/tools \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "tool": "create_card",
    "arguments": {
      "projectId": "PROJECT_ID",
      "columnId": "COLUMN_ID",
      "title": "Build AI feature",
      "priority": "HIGH",
      "points": 5,
      "owner": "AI Agent"
    }
  }'
```

#### Read MCP Resource over REST
```bash
curl -X GET "http://localhost:3000/api/v1/mcp/resources?uri=opm://projects"
```

#### JSON-RPC 2.0 Endpoint over HTTP
```bash
curl -X POST http://localhost:3000/api/v1/mcp/jsonrpc \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "list_projects",
      "arguments": { "isArchived": false }
    }
  }'
```

---

## 🐳 Docker Deployment

Open Project Manager provides an official multi-stage `Dockerfile` and `docker-compose.yml` for containerized deployments with standalone Next.js builds and SQLite data persistence.

### 1. Using Docker Compose (Recommended)

#### Option A: SQLite (Zero-Config Default)
Run the application in the background with persistent SQLite storage. `docker-compose.yml` requires a `JWT_SECRET` in a `.env` file next to it:

```bash
# Create a .env with a real secret
echo "JWT_SECRET=$(openssl rand -base64 32)" > .env

# Build and launch container
docker compose up -d

# (Optional) Seed demo user accounts and sample project boards
docker compose run --rm migrate npx tsx prisma/seed.ts

# View logs
docker compose logs -f

# Stop container
docker compose down
```

`docker compose up -d` first runs a one-shot `migrate` service (`prisma migrate deploy` against the
`opm_data` volume) before starting the app, so the database schema is always in sync on a fresh
deployment.

#### Option B: PostgreSQL (Opt-In)
For production setups with an integrated or centralized PostgreSQL database:

```bash
# Create a .env with a real secret and a database password
echo "JWT_SECRET=$(openssl rand -base64 32)" > .env
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" >> .env

# Build and launch application alongside Postgres 16
docker compose -f docker-compose.postgres.yml up -d

# (Optional) Seed demo user accounts and sample project boards
docker compose -f docker-compose.postgres.yml run --rm migrate npx tsx prisma/seed.ts

# View logs
docker compose -f docker-compose.postgres.yml logs -f

# Stop containers
docker compose -f docker-compose.postgres.yml down
```

The app will be accessible at [http://localhost:3000](http://localhost:3000).

### 2. Standalone Docker Build & Run
```bash
# Build Docker image
docker build -t open-project-manager .

# Apply the database schema to the volume (one-time, and after any migration)
docker build --target migrator -t open-project-manager:migrator .
docker run --rm \
  -v opm_data:/app/data \
  -e DATABASE_URL="file:/app/data/dev.db" \
  open-project-manager:migrator

# Run container with volume mount for persistent SQLite database
docker run -d \
  --name open-project-manager \
  -p 3000:3000 \
  -v opm_data:/app/data \
  -e DATABASE_URL="file:/app/data/dev.db" \
  -e JWT_SECRET="$(openssl rand -base64 32)" \
  open-project-manager
```

### Changing the schema
Schema changes go through Prisma migrations, not `db push`. After editing `prisma/schema.prisma`:

```bash
npx prisma migrate dev --name <describe-the-change>
```

Commit the generated `prisma/migrations/` folder — `migrate deploy` (run automatically by the
`migrate` service above) only applies migrations that are already committed.

---

## 🚀 Installation & Deployment Guide

Open Project Manager supports two primary production deployment methods as well as a local development workflow.

- **⚡ Quick Start**: If you are setting up Open Project Manager for the first time, follow the [⚡ Quick Start & Installation Guide](#-quick-start--installation-guide) at the beginning of this document for Docker and local instructions.
- **🍓 Dedicated Raspberry Pi & Linux Guide**: For an exhaustive, step-by-step tutorial covering **Raspberry Pi** (ARM64/ARMv7), home servers, and Linux VPS environments (including swap configuration, Systemd units, PM2, Caddy/Nginx reverse proxy with SSL, and SQLite hot backups), see the dedicated [🍓 Raspberry Pi & Linux Installation Guide](docs/installation-guide.md).

### Deployment Modes at a Glance

| Mode | Best For | Persistent Storage | Process Management | Memory Footprint |
|---|---|---|---|---|
| **🐳 Docker Compose** | Isolated container setups, homelabs, easy updates | Named volume (`opm_data`) or Postgres | Docker Daemon (`restart: unless-stopped`) | ~100–120 MB |
| **⚙️ Bare-Metal / Standalone** | Minimum overhead on Raspberry Pi / Linux, maximum speed | Local `dev.db` file or Postgres | Systemd (`open-project-manager.service`) or PM2 | **~78 MB** |
| **💻 Local Development** | Hacking, contributing, extending features | Local `dev.db` file | Next.js dev server (`yarn dev`) | ~150–200 MB |

> 📖 **Full Installation Tutorial**: Follow the complete [Installation Guide (docs/installation-guide.md)](docs/installation-guide.md) for detailed swap setup, Systemd units, PM2 configs, Caddy/Nginx reverse proxy with automatic SSL, and SQLite hot backups.

---

## 💻 Available Scripts

| Command | Description |
|---|---|
| `yarn dev` | Generates Prisma client and starts the Next.js development server on port 3000 |
| `yarn mcp` | Runs the Model Context Protocol (MCP) server on stdio |
| `yarn test` | Executes automated integration test suite |
| `yarn benchmark` | Profiles baseline Node.js process RAM and SQLite DB metrics |
| `yarn load-test` | Runs high-concurrency stress test (1,500 operations) & measures RAM spikes |
| `yarn build` | Generates Prisma client and compiles the production build |
| `yarn start` | Starts the production server |
| `yarn update` | Runs the automated update utility (`deploy/update.sh`) to fetch tags, backup SQLite, and upgrade |
| `yarn install-skills` | Installs Open Project Manager skills and `/opm` commands for Claude Code and Antigravity |
| `yarn db:seed` | Seeds sample user accounts and project boards into the database |
| `npx prisma generate` | Generates the Prisma Client into `node_modules/@prisma/client` |
| `npx prisma db push` | Prototypes a schema change against SQLite without a migration — for quick local experiments only; commit an actual migration (see "Changing the schema") for anything real |
| `npx prisma studio` | Opens Prisma GUI to inspect and edit SQLite records visually |

---

## 🔄 Upgrading & Updating Open Project Manager

Open Project Manager includes an automated update utility in `deploy/update.sh` (or `yarn update`) designed for zero-downtime and zero data loss on Linux servers, Raspberry Pis, and homelabs.

### 1. View Available Tags & Releases
```bash
./deploy/update.sh --list
```
This fetches upstream git tags and displays your currently running version alongside newer releases.

### 2. Update to a Specific Tag or Latest Main
```bash
# Update to a specific release tag (e.g. 0.2.0):
./deploy/update.sh 0.2.0

# Or update to latest commits on main:
./deploy/update.sh main
```

### What the Update Script Does:
1. **Zero Data-Loss Snapshot**: Creates an atomic SQLite hot backup (`dev.db.<timestamp>.bak`) and archives `.env` into `backups/` before touching any code.
2. **Tag Checkout**: Fetches and checks out the requested git tag or branch.
3. **Dependency Sync**: Runs `yarn install --frozen-lockfile` with network timeout resilience.
4. **Database Migrations**: Deploys pending Prisma schema migrations to `dev.db`.
5. **Memory-Safe Standalone Build**: Enforces swap availability and passes `NODE_OPTIONS="--max-old-space-size=2048"` to compile safely on 1GB RAM hardware without memory exhaustion.
6. **Asset Sync & Service Restart**: Synchronizes standalone public/static assets and automatically restarts the systemd service (`open-project-manager.service`).
7. **Health Verification & Auto-Rollback**: Verifies local HTTP response; automatically reverts git state and database backup if any build or migration error occurs.

---

## 📂 Project Structure

```
open-project-manager/
├── prisma/
│   ├── migrations/         # SQLite database migrations
│   ├── migrations-postgres/# PostgreSQL database migrations
│   ├── schema.prisma       # Prisma database models (User, Project, Column, Card, Label, Comment)
│   └── seed.ts             # Sample user accounts & project seed script
├── scripts/
│   ├── benchmark-memory.ts # Baseline Node process memory & DB profiler
│   └── load-test.ts        # High-concurrency stress & RAM load tester
├── src/
│   ├── actions/            # Server Actions (Auth, Projects, Columns, Cards, Labels, Comments)
│   ├── app/
│   │   ├── api/v1/         # REST API endpoints (Auth, Projects, Columns, Cards, Move)
│   │   ├── projects/[id]/  # Project Kanban, List, Analytics, & Calendar views
│   │   └── page.tsx        # Dashboard page
│   ├── components/         # React UI components (KanbanBoard, TaskCard, Modals, Views, Header)
│   ├── lib/                # Core libraries, auth, database client, and utils
│   │   ├── import/         # Import framework (Vikunja, Plane)
│   │   └── services/       # Domain business logic (Projects, Cards, Columns, Labels)
│   ├── mcp/                # Model Context Protocol (MCP) server & tool handlers
│   └── proxy.ts            # Route protection & Bearer token check (Next.js proxy)
├── prisma.config.ts        # Prisma v7 configuration
└── dev.db                  # Local SQLite database file
```

To run the automated test suite, use `yarn test` (or `npm test`).

---

## 🔒 Privacy & Anonymous Telemetry

Open Project Manager sends a privacy-first, anonymous diagnostic heartbeat (version, database engine, and aggregate counts) to help us understand software adoption and prioritize feature development.

* **100% Non-PII**: Zero personal data, no project or task content, no IP addresses.
* **Full Transparency**: View your instance's exact payload at `GET /api/v1/system/telemetry` or in the user Profile Modal.
* **Easy Opt-Out**: Set `OPM_TELEMETRY_DISABLED=1` (or `DO_NOT_TRACK=1`) in your `.env` file, or toggle it directly in the Profile Settings modal.

For complete details on what is collected and how to opt out, see [docs/TELEMETRY.md](docs/TELEMETRY.md).

---

## 💖 Donations

Open Project Manager is an independent open-source project. If you find it useful and would like to support its ongoing development, maintenance, and future features, contributions are deeply appreciated!

[![](https://www.paypalobjects.com/en_US/i/btn/btn_donateCC_LG.gif)](https://www.paypal.com/cgi-bin/webscr?cmd=_s-xclick&hosted_button_id=2MSMEVFF9P33N)

You can also follow me on Patreon:
https://patreon.com/Jacware

---

## 📄 License

MIT License. Free and open source for personal and commercial use.
