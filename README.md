# BriefReady

**Quote-grounded project scoping for freelancers and small agencies.**

BriefReady converts unstructured client requests (WhatsApp, Slack, Upwork, LinkedIn DMs, or email) into a traceable requirements review, a synchronized draft brief, and prioritized plain-English client questions—without turning assumptions into settled facts.

## Core Grounding Guarantees

1. **Strict Grounding Separation:** Every extracted item is typed `Confirmed`, `Unclear`, or `Missing`.
2. **Quote-Span Verifier with Auto-Downgrade:** Every `Confirmed` and `Unclear` finding is checked against the pasted message (exact match, then whitespace/smart-quote normalized match with character-index backmapping). Ungrounded claims are stripped of fabricated quotes and downgraded to `Missing`.
3. **Scope-Aware Checklists:** Requests are classified by deliverable type (`website`, `app_or_tool`, `automation`, `brand_design`, `general`) so a logo, poster, icon set, or CLI tool never triggers irrelevant website questions like page count or domain hosting.
4. **Offline Rules Fallback:** If inference times out, fails schema validation, or is unconfigured, a deterministic parser completes the workflow while preserving verbatim quote guarantees.
5. **Explicit `"To be confirmed"` Defaults:** Unresolved brief fields default to `"To be confirmed"` in code—never guessed by an LLM.

## Architecture & Stack

- **Frontend (`frontend/`):** React 19, TypeScript, Vite, Tailwind CSS v4, Vitest + React Testing Library.
- **Backend (`backend/`):** Python 3.12, FastAPI, Pydantic v2, `uv`, `httpx`, SQLAlchemy 2.0 (async `asyncpg`), Alembic (`psycopg`), PyJWT (`EdDSA` / `RS256`), `pytest`.
- **LLM Inference:** OpenRouter OpenAI-compatible structured extraction with `<untrusted_client_message>` prompt-injection isolation, wall-clock timeouts, and single schema-repair retry.
- **Database & Auth:** NeonDB Serverless PostgreSQL + Neon Auth (Managed Better Auth).
  - *Round 1 → Round 2 Plan Delta:* `POST /api/v1/analyze` remains stateless and excludes raw message bodies from server logs. NeonDB was added for opt-in **Save & Share** snapshots (`brief_snapshots`, `brief_items`, `brief_questions`, `brief_revisions`), optional Neon Auth ownership, and non-PII latency/grounding telemetry (`analysis_runs`).

## Local Setup

### 1. Backend
```bash
cd backend
cp .env.example .env
# Fill in LLM_API_KEY (OpenRouter), DATABASE_URL / DIRECT_DATABASE_URL (NeonDB), and NEON_AUTH_* if using auth
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload --port 8000
```

Run backend tests:
```bash
cd backend
uv run pytest -v
```

### 2. Frontend
```bash
cd frontend
cp .env.example .env
# Set VITE_NEON_AUTH_URL (and VITE_API_BASE_URL for production builds)
npm install
npm run dev
```

Run frontend tests and build:
```bash
cd frontend
npm run test
npm run build
```

## Tool & AI Disclosures

- Built with Python, FastAPI, Pydantic v2, SQLAlchemy, Alembic, `uv`, React, TypeScript, Vite, Tailwind CSS, Vitest, OpenRouter (open-weight model extraction), NeonDB Postgres, and Neon Auth (Better Auth).
- AI coding assistance was used for architecture planning, scaffolding, UI refinement, and test generation; all grounding invariants and tests were verified locally (`pytest` and `vitest`).
