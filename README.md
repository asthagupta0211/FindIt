# FindIt — AI-Powered Campus Lost & Found Platform

FindIt is a multi-college campus lost-and-found platform powered by **Google Gemma 4**, **FastAPI**, **Next.js (App Router)**, and **Supabase PostgreSQL + pgvector**.

## Current Status: All 7 Phases Implemented (Ready for Local End-to-End Testing)

Implemented across Phases 1–7:
- Exact modular project structure (`frontend/` + `backend/`).
- Complete Supabase PostgreSQL migration ([001_initial_schema.sql](backend/app/database/migrations/001_initial_schema.sql)) covering all 14 tables, `pgvector` embeddings, separate `item_private_details`, salted-hash `verification_questions`, Row Level Security (RLS), and private `item-images` storage policies.
- FastAPI backend with auth, private image uploads, Google Gemma 4 analysis, college-scoped matching, scrypt ownership verification with cooldowns, gated in-app messaging, notifications, and admin/super-admin dashboards with audit logs.
- Next.js App Router + TypeScript + Tailwind CSS + PWA manifest frontend covering every workflow page.

## Environment Setup

### 1. Supabase Setup
1. Create a new project at https://supabase.com.
2. Open **SQL Editor** in Supabase and execute `backend/app/database/migrations/001_initial_schema.sql`.
3. Copy your `Project URL`, `anon public` key, and `service_role` key from **Project Settings → API**.

### 2. Backend Setup
```powershell
cd d:\FindIt\backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Fill in SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, GOOGLE_API_KEY
uvicorn app.main:app --reload --port 8000
```
API docs: `http://localhost:8000/docs`  
Health check: `http://localhost:8000/health`

### 3. Frontend Setup
```powershell
cd d:\FindIt\frontend
npm install
Copy-Item .env.local.example .env.local
# Ensure NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1
npm run dev
```
Open: `http://localhost:3000`

## Security Notes
- Never commit `backend/.env` or `frontend/.env.local`.
- Never place `SUPABASE_SERVICE_ROLE_KEY` or `GOOGLE_API_KEY` in frontend code or `NEXT_PUBLIC_*` variables.
- Gemma 4 integration is strictly configured for an official Gemma 4 model ID (no silent Gemini substitution).

## Roadmap
- **Phase 1**: Project structure, SQL migration, RLS, Auth & Frontend shell *(done)*
- **Phase 2**: Lost & Found item reporting + private image upload *(done)*
- **Phase 3**: Google Gemma 4 image understanding & structured attribute extraction *(done)*
- **Phase 4**: AI matching engine (attribute + location/date + pgvector visual similarity) *(done)*
- **Phase 5**: Ownership verification questions, cooldowns & claim workflow *(done)*
- **Phase 6**: Gated in-app messaging & notifications *(done)*
- **Phase 7**: College Admin & Platform Super Admin dashboards + audit logs *(done)*
