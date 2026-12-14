import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { buildDraftBrief, buildRankedQuestions, mergePrescanFindings } from './briefBuilder';
import { parseWithRulesFallback } from './fallbackParser';
import { extractWithOpenRouter } from './llmExtractor';
import { verifyExtractedItems } from './quoteVerifier';
import { scanClientMessage } from './scanner';
import { classifyScope } from './scopeClassifier';
import type { AnalysisResult, ClientQuestion, DraftBrief, Env, FindingItem } from './types';

const SAMPLES = [
  {
    id: 'vague_website',
    title: '5-Word Vague WhatsApp Request',
    channel: 'WhatsApp',
    text: 'Build a modern website quickly.',
    description:
      'Minimal client message with vague style and urgency, missing scope, pages, assets, and budget.',
  },
  {
    id: 'agency_saas_handoff',
    title: 'Founder SaaS Landing Page DM',
    channel: 'LinkedIn DM',
    text: 'Hey! We need a clean landing page for our B2B analytics tool before May 15. Must include a pricing table, demo booking form, and Stripe checkout for the starter plan ($49/mo). We have our logo and brand colors ready, will share copy next week. Keep it simple and fast.',
    description:
      "Mixes confirmed features and partial assets with vague terms ('clean', 'simple', 'fast') and missing hosting/revisions.",
  },
  {
    id: 'messy_email_thread',
    title: 'Messy Email Thread with Conflicting Dates',
    channel: 'Email',
    text: 'From: maya@oakridgeclinic.com\nSubject: Clinic redesign\n\nHi team,\nWe want to redesign our 6-page clinic website (Home, Services, Doctors, Insurance, Blog, Contact). Patients need an online appointment request form. Budget is around $3,500.\nIdeally we launch by June 1 before the summer campaign—actually wait, our director asked if May 20 is doable instead? Also make it look modern and trustworthy. Let us know what you need from us!',
    description:
      'Realistic email with confirmed page count and budget, conflicting launch dates, and missing hosting/done criteria.',
  },
];

let cachedJwksUrl = '';
let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomSlug(byteLen = 10): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLen));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
    .slice(0, 14);
}

function randomToken(byteLen = 24): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLen));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function verifyBearerUser(
  request: Request,
  env: Env,
): Promise<{ user_id: string; email?: string } | null> {
  const auth = request.headers.get('Authorization');
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;

  const jwksUrl =
    env.NEON_AUTH_JWKS_URL?.trim() ||
    (env.NEON_AUTH_BASE_URL ? `${env.NEON_AUTH_BASE_URL.replace(/\/$/, '')}/.well-known/jwks.json` : '');
  if (!jwksUrl) return null;

  if (!cachedJwks || cachedJwksUrl !== jwksUrl) {
    cachedJwks = createRemoteJWKSet(new URL(jwksUrl));
    cachedJwksUrl = jwksUrl;
  }

  const verifyOpts: { issuer?: string; audience?: string } = {};
  if (env.NEON_AUTH_ISSUER) verifyOpts.issuer = env.NEON_AUTH_ISSUER;
  if (env.NEON_AUTH_AUDIENCE) verifyOpts.audience = env.NEON_AUTH_AUDIENCE;

  const { payload } = await jwtVerify(token, cachedJwks, verifyOpts);
  const userId = payload.sub || (payload.id as string | undefined);
  if (!userId) return null;
  return { user_id: String(userId), email: typeof payload.email === 'string' ? payload.email : undefined };
}

function getSql(env: Env) {
  const url = env.DATABASE_URL?.trim();
  if (!url) return null;
  return neon(url);
}

async function handleAnalyze(request: Request, env: Env): Promise<Response> {
  let body: { text?: unknown };
  try {
    body = (await request.json()) as { text?: unknown };
  } catch {
    return jsonResponse({ detail: 'Invalid JSON request body.' }, 422);
  }

  if (typeof body?.text !== 'string') {
    return jsonResponse({ detail: 'Field "text" must be a string.' }, 422);
  }
  const rawText = body.text;
  if (rawText.includes('\x00')) {
    return jsonResponse({ detail: 'Input must not contain NUL characters.' }, 422);
  }
  if (!rawText.trim()) {
    return jsonResponse({ detail: 'Client message must contain non-whitespace text.' }, 422);
  }
  if (rawText.length > 10000) {
    return jsonResponse({ detail: 'Client message exceeds 10,000 characters.' }, 422);
  }

  const started = Date.now();
  const prescan = scanClientMessage(rawText);

  let usedFallback = false;
  let schemaRetryCount = 0;
  let modelId = env.LLM_MODEL || 'openrouter/free';
  let sourceTag: 'model' | 'rule_fallback' = 'model';
  let rawExtraction;

  try {
    const out = await extractWithOpenRouter(rawText, env);
    rawExtraction = out.extraction;
    schemaRetryCount = out.retryCount;
  } catch {
    usedFallback = true;
    modelId = 'offline-rules-fallback';
    sourceTag = 'rule_fallback';
    rawExtraction = parseWithRulesFallback(rawText, prescan);
  }

  const [scopeType, scopeLabel] = classifyScope(rawText, rawExtraction.scope_type);
  const { findings: verified, verifiedCount, downgradedCount } = verifyExtractedItems(
    rawText,
    rawExtraction.items,
    sourceTag,
  );
  const allFindings = mergePrescanFindings(rawText, verified, prescan, scopeType);
  const draftBrief = buildDraftBrief(allFindings, scopeType, scopeLabel);
  const questions = buildRankedQuestions(
    allFindings,
    rawExtraction.suggested_questions,
    scopeType,
  );
  const analysisMs = Math.max(1, Date.now() - started);

  const result: AnalysisResult = {
    schema_version: '1.0',
    raw_text: rawText,
    findings: allFindings,
    draft_brief: draftBrief,
    questions,
    meta: {
      analysis_ms: analysisMs,
      model_id: modelId,
      used_fallback: usedFallback,
      schema_retry_count: schemaRetryCount,
      total_findings: allFindings.length,
      confirmed_count: allFindings.filter((f) => f.status === 'confirmed').length,
      unclear_count: allFindings.filter((f) => f.status === 'unclear').length,
      missing_count: allFindings.filter((f) => f.status === 'missing').length,
      quotes_verified_count: verifiedCount,
      quotes_downgraded_count: downgradedCount,
    },
  };

  // Best-effort non-PII run telemetry to NeonDB
  const sql = getSql(env);
  if (sql) {
    try {
      const wordCount = Math.max(1, rawText.trim().split(/\s+/).length);
      await sql`
        INSERT INTO analysis_runs (
          id, source_char_count, source_word_count, model_id, used_fallback,
          schema_retry_count, analysis_ms, confirmed_count, unclear_count,
          missing_count, quotes_verified_count, quotes_downgraded_count
        ) VALUES (
          ${crypto.randomUUID()}, ${rawText.length}, ${wordCount}, ${modelId}, ${usedFallback},
          ${schemaRetryCount}, ${analysisMs}, ${result.meta.confirmed_count}, ${result.meta.unclear_count},
          ${result.meta.missing_count}, ${verifiedCount}, ${downgradedCount}
        )
      `;
    } catch {
      // Never fail user analysis if telemetry fails
    }
  }

  return jsonResponse(result);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    if (!path.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    try {
      if (method === 'GET' && path === '/api/v1/health') {
        let dbStatus = 'unconfigured';
        const sql = getSql(env);
        if (sql) {
          try {
            await sql`SELECT 1`;
            dbStatus = 'connected';
          } catch {
            dbStatus = 'unreachable';
          }
        }
        return jsonResponse({
          status: 'ok',
          llm_mode: env.LLM_API_KEY?.trim() ? 'openrouter' : 'fallback_only',
          llm_model: env.LLM_MODEL || 'openrouter/free',
          database: dbStatus,
          neon_auth: env.NEON_AUTH_BASE_URL || env.NEON_AUTH_JWKS_URL ? 'configured' : 'unconfigured',
        });
      }

      if (method === 'GET' && path === '/api/v1/samples') {
        return jsonResponse(SAMPLES);
      }

      if (method === 'POST' && path === '/api/v1/analyze') {
        return await handleAnalyze(request, env);
      }

      if (method === 'GET' && path === '/api/v1/metrics/summary') {
        const sql = getSql(env);
        if (!sql) return jsonResponse({ database: 'unconfigured', total_runs: 0 });
        const rows = await sql`
          SELECT
            COUNT(*)::int AS total_runs,
            COALESCE(AVG(analysis_ms), 0)::float AS avg_ms,
            COALESCE(SUM(quotes_verified_count), 0)::int AS verified_total,
            COALESCE(SUM(quotes_downgraded_count), 0)::int AS downgraded_total
          FROM analysis_runs
        `;
        const row = rows[0] ?? {};
        return jsonResponse({
          database: 'connected',
          total_runs: Number(row.total_runs ?? 0),
          avg_analysis_ms: Math.round(Number(row.avg_ms ?? 0) * 10) / 10,
          quotes_verified_total: Number(row.verified_total ?? 0),
          quotes_downgraded_total: Number(row.downgraded_total ?? 0),
        });
      }

      if (method === 'GET' && path === '/api/v1/briefs/mine') {
        let user: { user_id: string } | null = null;
        try {
          user = await verifyBearerUser(request, env);
        } catch {
          return jsonResponse({ detail: 'Invalid or expired authentication token.' }, 401);
        }
        if (!user) return jsonResponse({ detail: 'Authentication required.' }, 401);

        const sql = getSql(env);
        if (!sql) return jsonResponse({ detail: 'NeonDB is not configured.' }, 503);

        const rows = await sql`
          SELECT
            s.id::text, s.slug, s.title, s.draft_brief, s.created_at, s.updated_at,
            COALESCE(SUM(CASE WHEN i.status = 'confirmed' THEN 1 ELSE 0 END), 0)::int AS confirmed_count,
            COALESCE(SUM(CASE WHEN i.status = 'unclear' THEN 1 ELSE 0 END), 0)::int AS unclear_count,
            COALESCE(SUM(CASE WHEN i.status = 'missing' THEN 1 ELSE 0 END), 0)::int AS missing_count
          FROM brief_snapshots s
          LEFT JOIN brief_items i ON i.brief_id = s.id
          WHERE s.owner_user_id = ${user.user_id}
          GROUP BY s.id
          ORDER BY s.updated_at DESC
          LIMIT 50
        `;
        return jsonResponse(
          rows.map((r) => ({
            id: r.id,
            slug: r.slug,
            title: r.title,
            scope_label:
              (r.draft_brief as { scope_label?: string })?.scope_label || 'General Scope',
            core_deliverable:
              (r.draft_brief as { core_deliverable?: string })?.core_deliverable || 'To be confirmed',
            confirmed_count: Number(r.confirmed_count ?? 0),
            unclear_count: Number(r.unclear_count ?? 0),
            missing_count: Number(r.missing_count ?? 0),
            created_at: r.created_at,
            updated_at: r.updated_at,
          })),
        );
      }

      if (method === 'POST' && path === '/api/v1/briefs') {
        const sql = getSql(env);
        if (!sql) return jsonResponse({ detail: 'NeonDB is not configured.' }, 503);

        let user: { user_id: string } | null = null;
        try {
          user = await verifyBearerUser(request, env);
        } catch {
          return jsonResponse({ detail: 'Invalid authentication token.' }, 401);
        }

        const payload = (await request.json()) as {
          title?: string;
          raw_text?: string;
          findings?: FindingItem[];
          draft_brief?: DraftBrief;
          questions?: ClientQuestion[];
          expires_in_days?: number;
        };
        if (!payload.raw_text || payload.raw_text.length > 10000) {
          return jsonResponse({ detail: 'Invalid brief payload.' }, 422);
        }

        const briefId = crypto.randomUUID();
        const slug = randomSlug();
        const editToken = randomToken();
        const tokenHash = await sha256Hex(editToken);
        const expiresDays = payload.expires_in_days ?? 30;
        const expiresAt = new Date(Date.now() + expiresDays * 86400 * 1000).toISOString();
        const title = (payload.title || 'Untitled Brief Review').slice(0, 160);

        await sql`
          INSERT INTO brief_snapshots (
            id, slug, edit_token_hash, owner_user_id, title, raw_text,
            draft_brief, schema_version, source_meta, expires_at
          ) VALUES (
            ${briefId}, ${slug}, ${tokenHash}, ${user?.user_id ?? null}, ${title},
            ${payload.raw_text}, ${JSON.stringify(payload.draft_brief ?? {})}::jsonb,
            '1.0', '{}'::jsonb, ${expiresAt}
          )
        `;

        const findings = payload.findings ?? [];
        for (let idx = 0; idx < findings.length; idx++) {
          const f = findings[idx];
          await sql`
            INSERT INTO brief_items (
              id, brief_id, client_item_id, dimension, field_key, label, value, status,
              reason, quote_text, start_char, end_char, match_type, source,
              downgraded_from, downgrade_note, user_note, sort_order
            ) VALUES (
              ${crypto.randomUUID()}, ${briefId}, ${f.id}, ${f.dimension}, ${f.field_key ?? null},
              ${f.label.slice(0, 120)}, ${f.value}, ${f.status}, ${f.reason ?? null},
              ${f.quote_span?.quote ?? null}, ${f.quote_span?.start_char ?? null},
              ${f.quote_span?.end_char ?? null}, ${f.quote_span?.match_type ?? null},
              ${f.source}, ${f.downgraded_from ?? null}, ${f.downgrade_note ?? null},
              ${f.user_note ?? null}, ${idx}
            )
          `;
        }

        for (const q of payload.questions ?? []) {
          await sql`
            INSERT INTO brief_questions (
              id, brief_id, client_q_id, priority, rank, question_text, linked_item_ids, resolved
            ) VALUES (
              ${crypto.randomUUID()}, ${briefId}, ${q.id}, ${q.priority}, ${q.rank},
              ${q.question}, ${JSON.stringify(q.linked_item_ids ?? [])}::jsonb, ${Boolean(q.resolved)}
            )
          `;
        }

        await sql`
          INSERT INTO brief_revisions (id, brief_id, revision_num, change_summary, snapshot_patch)
          VALUES (${crypto.randomUUID()}, ${briefId}, 1, 'Initial saved brief snapshot', ${JSON.stringify({ title })}::jsonb)
        `;

        return jsonResponse(
          {
            id: briefId,
            slug,
            share_url: `/brief/${slug}`,
            edit_token: editToken,
            expires_at: expiresAt,
          },
          201,
        );
      }

      const briefMatch = path.match(/^\/api\/v1\/briefs\/([A-Za-z0-9_-]+)$/);
      if (briefMatch) {
        const slug = briefMatch[1];
        const sql = getSql(env);
        if (!sql) return jsonResponse({ detail: 'NeonDB is not configured.' }, 503);

        let user: { user_id: string } | null = null;
        try {
          user = await verifyBearerUser(request, env);
        } catch {
          user = null;
        }
        const editToken = request.headers.get('X-Edit-Token');
        const tokenHash = editToken ? await sha256Hex(editToken) : null;

        const snaps = await sql`SELECT * FROM brief_snapshots WHERE slug = ${slug} LIMIT 1`;
        const snap = snaps[0];
        if (!snap) return jsonResponse({ detail: 'Brief snapshot not found.' }, 404);
        if (snap.expires_at && new Date(snap.expires_at as string) < new Date()) {
          return jsonResponse({ detail: 'Brief snapshot has expired.' }, 410);
        }

        const canEdit = Boolean(
          (user && snap.owner_user_id && snap.owner_user_id === user.user_id) ||
            (tokenHash && tokenHash === snap.edit_token_hash),
        );

        if (method === 'GET') {
          const itemRows = await sql`
            SELECT * FROM brief_items WHERE brief_id = ${snap.id} ORDER BY sort_order ASC
          `;
          const qRows = await sql`
            SELECT * FROM brief_questions WHERE brief_id = ${snap.id} ORDER BY rank ASC
          `;
          return jsonResponse({
            id: snap.id,
            slug: snap.slug,
            title: snap.title,
            raw_text: snap.raw_text,
            findings: itemRows.map((row) => ({
              id: row.client_item_id,
              dimension: row.dimension,
              field_key: row.field_key,
              label: row.label,
              value: row.value,
              status: row.status,
              reason: row.reason,
              quote_span:
                row.quote_text != null && row.start_char != null && row.end_char != null
                  ? {
                      quote: row.quote_text,
                      start_char: row.start_char,
                      end_char: row.end_char,
                      match_type: row.match_type || 'exact',
                    }
                  : null,
              source: row.source,
              downgraded_from: row.downgraded_from,
              downgrade_note: row.downgrade_note,
              user_note: row.user_note,
            })),
            draft_brief: snap.draft_brief,
            questions: qRows.map((q) => ({
              id: q.client_q_id,
              priority: q.priority,
              rank: q.rank,
              question: q.question_text,
              linked_item_ids: q.linked_item_ids ?? [],
              resolved: q.resolved,
            })),
            can_edit: canEdit,
            owner_user_id: snap.owner_user_id,
            expires_at: snap.expires_at,
            created_at: snap.created_at,
            updated_at: snap.updated_at,
          });
        }

        if (method === 'PATCH') {
          if (!canEdit) return jsonResponse({ detail: 'Edit permission required.' }, 403);
          const patch = (await request.json()) as {
            title?: string;
            findings?: FindingItem[];
            draft_brief?: DraftBrief;
            questions?: ClientQuestion[];
            change_summary?: string;
          };
          const nextTitle = patch.title ? patch.title.slice(0, 160) : (snap.title as string);
          const nextDraft = patch.draft_brief ?? snap.draft_brief;

          await sql`
            UPDATE brief_snapshots
            SET title = ${nextTitle}, draft_brief = ${JSON.stringify(nextDraft)}::jsonb, updated_at = NOW()
            WHERE id = ${snap.id}
          `;

          if (patch.findings) {
            await sql`DELETE FROM brief_items WHERE brief_id = ${snap.id}`;
            for (let idx = 0; idx < patch.findings.length; idx++) {
              const f = patch.findings[idx];
              await sql`
                INSERT INTO brief_items (
                  id, brief_id, client_item_id, dimension, field_key, label, value, status,
                  reason, quote_text, start_char, end_char, match_type, source,
                  downgraded_from, downgrade_note, user_note, sort_order
                ) VALUES (
                  ${crypto.randomUUID()}, ${snap.id}, ${f.id}, ${f.dimension}, ${f.field_key ?? null},
                  ${f.label.slice(0, 120)}, ${f.value}, ${f.status}, ${f.reason ?? null},
                  ${f.quote_span?.quote ?? null}, ${f.quote_span?.start_char ?? null},
                  ${f.quote_span?.end_char ?? null}, ${f.quote_span?.match_type ?? null},
                  ${f.source}, ${f.downgraded_from ?? null}, ${f.downgrade_note ?? null},
                  ${f.user_note ?? null}, ${idx}
                )
              `;
            }
          }

          if (patch.questions) {
            await sql`DELETE FROM brief_questions WHERE brief_id = ${snap.id}`;
            for (const q of patch.questions) {
              await sql`
                INSERT INTO brief_questions (
                  id, brief_id, client_q_id, priority, rank, question_text, linked_item_ids, resolved
                ) VALUES (
                  ${crypto.randomUUID()}, ${snap.id}, ${q.id}, ${q.priority}, ${q.rank},
                  ${q.question}, ${JSON.stringify(q.linked_item_ids ?? [])}::jsonb, ${Boolean(q.resolved)}
                )
              `;
            }
          }

          return jsonResponse({
            id: snap.id,
            slug: snap.slug,
            title: nextTitle,
            raw_text: snap.raw_text,
            findings: patch.findings ?? [],
            draft_brief: nextDraft,
            questions: patch.questions ?? [],
            can_edit: true,
            owner_user_id: snap.owner_user_id,
            expires_at: snap.expires_at,
            created_at: snap.created_at,
            updated_at: new Date().toISOString(),
          });
        }

        if (method === 'DELETE') {
          if (!canEdit) return jsonResponse({ detail: 'Delete permission required.' }, 403);
          await sql`DELETE FROM brief_snapshots WHERE id = ${snap.id}`;
          return new Response(null, { status: 204 });
        }
      }

      return jsonResponse({ detail: 'Endpoint not found.' }, 404);
    } catch (err) {
      console.error('Worker API error:', err instanceof Error ? err.name : 'unknown');
      return jsonResponse({ detail: 'An unexpected server error occurred.' }, 500);
    }
  },
};
