# FindIt

**AI-powered lost and found for college campuses.**

A finder uploads a photo. Gemma 4 describes the item. FindIt matches it against lost reports, checks that the claimant really owns it, and only then lets the two people talk.

![Status](https://img.shields.io/badge/status-in%20development-orange)
![Frontend](https://img.shields.io/badge/frontend-Next.js-black)
![Backend](https://img.shields.io/badge/backend-FastAPI-009688)
![Database](https://img.shields.io/badge/database-Supabase-3ECF8E)
![AI](https://img.shields.io/badge/AI-Gemma%204-4285F4)

> **Project status:** in development. This README describes the target design. The [Roadmap](#roadmap) shows what is finished. Setup commands apply once Phase 1 is in place.

## Contents

- [The problem](#the-problem)
- [How it works](#how-it-works)
- [Features](#features)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [AI and matching](#ai-and-matching)
- [Ownership verification](#ownership-verification)
- [Database](#database)
- [API](#api)
- [Security](#security)
- [Testing](#testing)
- [Deployment](#deployment)
- [Roadmap](#roadmap)

## The problem

Campus lost and found usually runs on notice boards and group chats. Posts get buried, photos reveal enough for anyone to claim an item, and people have to share phone numbers with strangers.

FindIt keeps reports searchable, holds identifying details back, and protects contact information.

## How it works

```mermaid
flowchart LR
    A[Finder uploads photo] --> B[Gemma 4 extracts attributes]
    B --> C[Finder reviews and publishes]
    D[Owner reports lost item] --> E[Matching engine]
    C --> E
    E --> F[Owner submits claim]
    F --> G{Verification}
    G -- passed --> H[Secure chat]
    G -- suspicious or high value --> I[Admin review]
    I -- approved --> H
    H --> J[Item returned]
```

## Features

| Area | What it does |
|---|---|
| Accounts | Student registration, college selection, college email verification where supported |
| Found reports | Photo upload, AI-extracted attributes, finder corrections, private details |
| Lost reports | Description with an optional reference photo |
| Matching | Ranked candidates from the same college, each with reasons |
| Claims | Private verification questions, attempt limits, cooldowns, admin review |
| Messaging | In-app chat after verification, with no phone numbers or emails shared |
| Notifications | Matches, claim requests, results, messages, recovery |
| Administration | College moderation and platform-wide management |
| PWA | Installable on phones, tablets and desktops |

### Roles

| Role | Scope |
|---|---|
| Student | Report items, view matches, claim, chat after verification |
| College Administrator | Manage users, listings, claims and disputes for one college |
| Platform Super Administrator | Manage colleges and platform settings |

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, React Hook Form, Zod |
| Backend | Python, FastAPI, Pydantic, python-dotenv, Google Gen AI SDK |
| Data | Supabase PostgreSQL, Auth, private Storage, pgvector |
| AI | Gemma 4 for image understanding, SigLIP for visual similarity |
| Frontend hosting | Cloudflare Workers |

## Project structure

```
FindIt/
├── frontend/
│   ├── app/                  # Pages (App Router)
│   ├── components/
│   ├── hooks/
│   ├── lib/
│   ├── public/
│   └── .env.local.example
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── api/              # REST routes
│   │   ├── services/         # Gemma, images, matching, verification, notifications
│   │   ├── database/         # Supabase client, models, migrations
│   │   ├── schemas/          # Request and response models
│   │   ├── core/             # Config and security
│   │   └── utils/
│   ├── requirements.txt
│   └── .env.example
├── .gitignore
└── README.md
```

All database code and SQL migrations live in `backend/app/database/`.

## Getting started

### Prerequisites

- Node.js 22 or later
- Python 3.11 or later
- A [Supabase](https://supabase.com) project
- A Google API key from [Google AI Studio](https://aistudio.google.com/apikey)
- A [Cloudflare](https://www.cloudflare.com) account (for deployment)

### 1. Clone

```bash
git clone https://github.com/asthagupta0211/FindIt.git
cd FindIt
```

### 2. Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env             # Windows: copy .env.example .env
```

Fill in `backend/.env`:

```env
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_PUBLISHABLE_KEY=your-publishable-key
SUPABASE_SECRET_KEY=your-secret-key
GOOGLE_API_KEY=your-google-api-key
GEMMA_MODEL=gemma-4-31b-it
FRONTEND_ORIGIN=http://localhost:3000
```

### 3. Database

1. Create a Supabase project.
2. Open the SQL Editor.
3. Run the files in `backend/app/database/migrations/` in numerical order.
4. Confirm that item image buckets are **private**.

### 4. Frontend

```bash
cd ../frontend
npm install
cp .env.local.example .env.local   # Windows: copy .env.local.example .env.local
```

Fill in `frontend/.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
NEXT_PUBLIC_API_URL=http://localhost:8000
```

> Never put `SUPABASE_SECRET_KEY` or `GOOGLE_API_KEY` in the frontend. Anything prefixed `NEXT_PUBLIC_` is visible in the browser.

### 5. Run

In one terminal, from `backend/` with the virtual environment active:

```bash
uvicorn app.main:app --reload
```

In another, from `frontend/`:

```bash
npm run dev
```

| Service | URL |
|---|---|
| Web app | http://localhost:3000 |
| API | http://localhost:8000 |
| Swagger docs | http://localhost:8000/docs |

## AI and matching

### Gemma 4

The backend sends each photo to Gemma 4 and requests structured JSON. An illustrative result:

```json
{
  "category": "water bottle",
  "colors": ["blue", "silver"],
  "brand": "unknown",
  "material": "metal",
  "shape": "cylindrical",
  "distinctive_features": ["dent near base"],
  "visible_text": "unknown"
}
```

- The response is validated with Pydantic before it is saved.
- Uncertain values are marked `unknown`, not guessed.
- The finder can correct every attribute before publishing.
- Distinguishing marks must be reviewed so they can be kept out of the public listing.

Supported model IDs include `gemma-4-31b-it` and `gemma-4-26b-a4b-it`. Availability and rate limits depend on your API key, so check them before a demo. FindIt does not silently fall back to another model.

### Matching engine

Matching starts with attributes. Proposed starting weights, to be tuned with real reports:

| Signal | Weight |
|---|---|
| Category | 30% |
| Distinctive features | 25% |
| Color | 15% |
| Brand | 10% |
| Campus location | 10% |
| Date proximity | 10% |

Image similarity (SigLIP and pgvector) is added later. Items are only compared within the same college.

**A match score ranks candidates. It is never proof of ownership.**

## Ownership verification

1. The finder records private details such as scratches, stickers or engravings.
2. These are stored apart from the public listing, encrypted and restricted to the backend.
3. When a claim arrives, the backend prepares questions from those details.
4. Answers are checked on the server. Exact answers are compared against salted hashes after normalization.
5. Attempts are logged and limited. Proposed default: 3 attempts, then a 24-hour cooldown.
6. Suspicious and high-value claims go to a college administrator.

Gemma can help word questions, but it cannot approve a claim on its own.

## Database

| Table | Holds |
|---|---|
| `colleges` | Registered institutions |
| `user_profiles` | Role and college for each account |
| `lost_items`, `found_items` | Reports |
| `item_features`, `item_embeddings` | Extracted attributes and vectors |
| `matches` | Candidate pairs, scores and reasons |
| `claims` | Claim state and decisions |
| `verification_questions`, `verification_attempts` | Restricted verification data |
| `messages`, `notifications` | Communication |
| `audit_logs` | Administrative actions |

Every table uses UUID keys, timestamps, foreign keys, indexes and Row Level Security (RLS).

## API

Planned route groups. Swagger at `/docs` is the reference for implemented endpoints.

| Prefix | Purpose |
|---|---|
| `/auth` | Session and profile |
| `/colleges` | College management |
| `/items` | Lost and found reports, image analysis |
| `/matches` | Candidate matches |
| `/claims` | Claims and verification |
| `/messages` | Secure chat |
| `/notifications` | User alerts |
| `/admin` | Moderation |

## Security

- Secret keys stay on the server.
- RLS blocks cross-college access.
- The secret key bypasses RLS, so backend code that uses it must check role and college itself.
- Images are private and served through short-lived signed URLs.
- Uploads are checked for type and size.
- Sensitive endpoints are rate limited.
- Only one claim per found item can be approved.
- Only the finder and the verified owner can read their conversation.
- Administrative actions are recorded in audit logs.

Photos and private details are sent to Google's API for processing. Tell users this in your privacy notice.

## Testing

Tests will be added with each phase. The end-to-end check for the MVP:

1. Register two students at the same college.
2. Student A reports a found item with a photo and a private detail.
3. Student B reports the matching lost item.
4. Confirm the match appears with an explanation.
5. Student B claims it and answers the questions.
6. Confirm chat opens only after approval.
7. Mark the item as returned.
8. Confirm a student from another college cannot see any of it.

## Deployment

| Component | Suggested host |
|---|---|
| Frontend | Cloudflare Workers |
| Backend | Render, Railway or Google Cloud Run |
| Database, Auth, Storage | Supabase |

### Frontend on Cloudflare

The frontend deploys to Cloudflare Workers with [vinext](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/), which Cloudflare recommends for new Next.js apps.

Set it up once, after the Next.js app exists, and commit the generated files:

```bash
cd frontend
npx vinext check     # reports compatibility problems
npx vinext init      # choose Cloudflare Workers
```

Test and deploy:

```bash
npm run dev:vinext
npm run build:vinext
npx @vinext/cloudflare deploy
```

`NEXT_PUBLIC_*` values are read at build time. Set them before building, either in `.env.local` on your machine or as build variables in Cloudflare. Use the deployed API URL for `NEXT_PUBLIC_API_URL`, not `localhost`.

> vinext is in beta. If `vinext check` reports a blocker, use the [OpenNext adapter](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/) instead.

### Backend and database

The FastAPI backend is hosted separately from the frontend. Before going live:

- Set environment variables on the backend host.
- Set `FRONTEND_ORIGIN` to your Cloudflare URL (`*.workers.dev` or a custom domain).
- Add that URL to the allowed redirects in Supabase Auth.
- Serve the API over HTTPS, or the browser will block requests from the site.
- Check that the backend host has enough memory if it runs SigLIP.

## Roadmap

- [ ] **Phase 1:** Project setup, database schema, configuration
- [ ] **Phase 2:** Authentication and roles
- [ ] **Phase 3:** Lost and found reporting
- [ ] **Phase 4:** Gemma 4 image analysis
- [ ] **Phase 5:** Attribute-based matching
- [ ] **Phase 6:** Ownership verification
- [ ] **Phase 7:** Messaging and notifications
- [ ] **Phase 8:** Dashboards, PWA polish, end-to-end testing
- [ ] **Later:** Visual similarity, analytics, extended administration

## Contributing

1. Create a branch: `git checkout -b feature/your-feature`
2. Keep changes small and include tests.
3. Never commit `.env` files or credentials.
4. Open a pull request that says what changed and how you tested it.

## License

No license has been chosen yet.