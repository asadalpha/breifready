import { useEffect, useState } from 'react';
import {
  analyzeClientMessage,
  deleteBriefSnapshot,
  fetchSamples,
  listMyBriefs,
  loadBriefSnapshot,
  saveBriefSnapshot,
  updateBriefSnapshot,
} from './api/client';
import { AnalysisLoader } from './components/AnalysisLoader';
import { AuthModal } from './components/AuthModal';
import { BriefChecklistPane } from './components/BriefChecklistPane';
import { FindingsPane } from './components/FindingsPane';
import { MyBriefsModal } from './components/MyBriefsModal';
import { QuestionBuilderPane } from './components/QuestionBuilderPane';
import { RequestListView } from './components/RequestListView';
import { SourceViewerPane } from './components/SourceViewerPane';
import {
  type AuthSessionState,
  fetchJwtToken,
  getAuthSession,
  isNeonAuthConfigured,
  signOutFromNeon,
} from './lib/neonAuth';
import type {
  AnalysisResult,
  BriefListItem,
  DraftBrief,
  FindingItem,
  SampleRequest,
} from './types/brief';
import { recomputeDraftBrief, syncQuestionsWithFindings } from './utils/briefSync';
import { exportClientBriefPdf } from './utils/exportPdf';
import { clearLocalDraft, loadLocalDraft, saveLocalDraft } from './utils/storage';

const FALLBACK_SAMPLES: SampleRequest[] = [
  {
    id: 'vague_website',
    title: '5-Word WhatsApp',
    channel: 'WhatsApp',
    text: 'Build a modern website quickly.',
    description: 'Minimal request',
  },
];

const EDIT_TOKENS_KEY = 'briefready:edit_tokens:v1';

function getStoredEditToken(slug: string): string | null {
  try {
    const raw = localStorage.getItem(EDIT_TOKENS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed[slug] ?? null;
  } catch {
    return null;
  }
}

function storeEditToken(slug: string, token: string): void {
  try {
    const raw = localStorage.getItem(EDIT_TOKENS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    parsed[slug] = token;
    localStorage.setItem(EDIT_TOKENS_KEY, JSON.stringify(parsed));
  } catch {
    // ignore storage failures
  }
}

export default function App() {
  const [samples, setSamples] = useState<SampleRequest[]>(FALLBACK_SAMPLES);
  const [inputText, setInputText] = useState(() => loadLocalDraft()?.inputText ?? '');
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(
    () => loadLocalDraft()?.analysis ?? null,
  );
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const [activeFindingId, setActiveFindingId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'brief' | 'questions'>('brief');
  const [mobilePane, setMobilePane] = useState<'source' | 'findings' | 'output'>('findings');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pdfExported, setPdfExported] = useState(false);

  const [auth, setAuth] = useState<AuthSessionState>({ user: null, jwt: null });
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showMyBriefs, setShowMyBriefs] = useState(false);
  const [myBriefs, setMyBriefs] = useState<BriefListItem[]>([]);
  const [loadingBriefs, setLoadingBriefs] = useState(false);

  const applySnapshot = (
    snap: {
      slug?: string;
      raw_text: string;
      findings: FindingItem[];
      draft_brief: DraftBrief;
      questions: AnalysisResult['questions'];
    },
  ) => {
    setInputText(snap.raw_text);
    setActiveSlug(snap.slug ?? null);
    setAnalysis({
      schema_version: '1.0',
      raw_text: snap.raw_text,
      findings: snap.findings,
      draft_brief: snap.draft_brief,
      questions: snap.questions,
      meta: {
        analysis_ms: 0,
        model_id: 'saved-snapshot',
        used_fallback: false,
        schema_retry_count: 0,
        total_findings: snap.findings.length,
        confirmed_count: snap.findings.filter((f) => f.status === 'confirmed').length,
        unclear_count: snap.findings.filter((f) => f.status === 'unclear').length,
        missing_count: snap.findings.filter((f) => f.status === 'missing').length,
        quotes_verified_count: snap.findings.filter((f) => f.quote_span != null).length,
        quotes_downgraded_count: 0,
      },
    });
    setActiveFindingId(snap.findings[0]?.id ?? null);
  };

  const refreshMyBriefs = async (jwtOverride?: string | null) => {
    const token = jwtOverride ?? auth.jwt ?? (auth.user ? await fetchJwtToken() : null);
    if (!token) return;
    setLoadingBriefs(true);
    try {
      const list = await listMyBriefs(token);
      setMyBriefs(list);
    } catch {
      // keep existing list if background refresh fails
    } finally {
      setLoadingBriefs(false);
    }
  };

  useEffect(() => {
    fetchSamples()
      .then((list) => {
        if (list.length > 0) setSamples(list);
      })
      .catch(() => {
        // offline fallback sample already set
      });

    if (isNeonAuthConfigured) {
      getAuthSession()
        .then((session) => {
          setAuth(session);
          if (session.user && session.jwt) {
            void refreshMyBriefs(session.jwt);
          }
        })
        .catch(() => {});
    }

    const match = window.location.pathname.match(/^\/brief\/([A-Za-z0-9_-]+)\/?$/);
    if (match) {
      const slug = match[1];
      const token = getStoredEditToken(slug);
      loadBriefSnapshot(slug, token)
        .then((snap) => applySnapshot(snap))
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Unable to load shared brief.');
        });
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      saveLocalDraft({ inputText, analysis, savedAt: new Date().toISOString() });
    }, 300);
    return () => clearTimeout(timer);
  }, [inputText, analysis]);

  // Debounced cloud sync when editing an already-saved brief
  useEffect(() => {
    if (!analysis || !activeSlug) return;
    const editToken = getStoredEditToken(activeSlug);
    if (!editToken && !auth.jwt) return;

    const timer = setTimeout(() => {
      void updateBriefSnapshot(
        activeSlug,
        {
          findings: analysis.findings,
          draft_brief: analysis.draft_brief,
          questions: analysis.questions,
          change_summary: 'Updated review findings',
        },
        editToken,
        auth.jwt,
      ).catch(() => {});
    }, 900);
    return () => clearTimeout(timer);
  }, [analysis, activeSlug, auth.jwt]);

  const ensureFreshJwt = async (): Promise<string | null> => {
    if (!auth.user) return null;
    if (auth.jwt) return auth.jwt;
    try {
      const token = await fetchJwtToken();
      if (token) setAuth((prev) => ({ ...prev, jwt: token }));
      return token;
    } catch {
      return null;
    }
  };

  const handleAnalyze = async (overrideText?: string) => {
    const target = overrideText ?? inputText;
    if (!target.trim()) {
      setError('Paste a client message first.');
      return;
    }
    setLoading(true);
    setError(null);
    setShareUrl(null);
    setActiveSlug(null);
    try {
      const result = await analyzeClientMessage(target);
      setAnalysis(result);
      setActiveFindingId(result.findings[0]?.id ?? null);

      // Automatically persist to user's NeonDB history when signed in
      const jwt = await ensureFreshJwt();
      if (jwt) {
        try {
          const title =
            result.draft_brief.core_deliverable !== 'To be confirmed'
              ? result.draft_brief.core_deliverable
              : target.trim().slice(0, 48);
          const saved = await saveBriefSnapshot(
            {
              title,
              raw_text: result.raw_text,
              findings: result.findings,
              draft_brief: result.draft_brief,
              questions: result.questions,
            },
            jwt,
          );
          storeEditToken(saved.slug, saved.edit_token);
          setActiveSlug(saved.slug);
          void refreshMyBriefs(jwt);
        } catch {
          // do not block user review if background history write fails
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectSample = (sample: SampleRequest) => {
    setInputText(sample.text);
    void handleAnalyze(sample.text);
  };

  const handleUpdateFinding = (findingId: string, patch: Partial<FindingItem>) => {
    if (!analysis) return;
    const nextFindings = analysis.findings.map((f) =>
      f.id === findingId ? { ...f, ...patch } : f,
    );
    const nextBrief = recomputeDraftBrief(nextFindings, analysis.draft_brief);
    const nextQuestions = syncQuestionsWithFindings(analysis.questions, nextFindings);
    setAnalysis({
      ...analysis,
      findings: nextFindings,
      draft_brief: nextBrief,
      questions: nextQuestions,
    });
  };

  const handleToggleChecklist = (checklistId: string) => {
    if (!analysis) return;
    setAnalysis({
      ...analysis,
      draft_brief: {
        ...analysis.draft_brief,
        deliverables_checklist: analysis.draft_brief.deliverables_checklist.map((item) =>
          item.id === checklistId ? { ...item, checked: !item.checked } : item,
        ),
      },
    });
  };

  const handleUpdateScopedField = (fieldKey: string, value: string) => {
    if (!analysis) return;
    const keyMap: Record<string, keyof DraftBrief> = {
      core_deliverable: 'core_deliverable',
      page_count: 'pages',
      timeline: 'timeline',
      budget: 'budget',
      content_owner: 'content_owner',
      hosting_domain: 'hosting_owner',
      definition_of_done: 'definition_of_done',
    };
    const nextBrief: DraftBrief = {
      ...analysis.draft_brief,
      scoped_fields: (analysis.draft_brief.scoped_fields ?? []).map((sf) =>
        sf.key === fieldKey ? { ...sf, value } : sf,
      ),
    };
    const directField = keyMap[fieldKey] ?? (fieldKey as keyof DraftBrief);
    if (directField in nextBrief && typeof nextBrief[directField] === 'string') {
      (nextBrief as unknown as Record<string, unknown>)[directField] = value;
    }
    setAnalysis({
      ...analysis,
      draft_brief: nextBrief,
    });
  };

  const handleSaveShare = async () => {
    if (!analysis) return;
    if (activeSlug) {
      setShareUrl(`${window.location.origin}/brief/${activeSlug}`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const jwt = await ensureFreshJwt();
      const saved = await saveBriefSnapshot(
        {
          title:
            analysis.draft_brief.core_deliverable !== 'To be confirmed'
              ? analysis.draft_brief.core_deliverable
              : 'Brief Review',
          raw_text: analysis.raw_text,
          findings: analysis.findings,
          draft_brief: analysis.draft_brief,
          questions: analysis.questions,
        },
        jwt,
      );
      storeEditToken(saved.slug, saved.edit_token);
      setActiveSlug(saved.slug);
      setShareUrl(`${window.location.origin}${saved.share_url}`);
      if (jwt) void refreshMyBriefs(jwt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save snapshot.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportPdf = () => {
    if (!analysis) return;
    setError(null);
    try {
      exportClientBriefPdf(analysis.draft_brief, analysis.questions);
      setPdfExported(true);
      setTimeout(() => setPdfExported(false), 1800);
    } catch {
      setError('Could not generate PDF.');
    }
  };

  const handleCopyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 1600);
    } catch {
      setError('Clipboard access blocked by browser.');
    }
  };

  const handleOpenMyBriefs = async () => {
    setShowMyBriefs(true);
    await refreshMyBriefs();
  };

  const handleLoadSavedBrief = async (slug: string) => {
    try {
      const jwt = await ensureFreshJwt();
      const snap = await loadBriefSnapshot(slug, getStoredEditToken(slug), jwt);
      applySnapshot(snap);
      setShowMyBriefs(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load brief.');
    }
  };

  const handleDeleteSavedBrief = async (slug: string) => {
    try {
      const jwt = await ensureFreshJwt();
      if (!jwt) return;
      await deleteBriefSnapshot(slug, jwt);
      setMyBriefs((prev) => prev.filter((b) => b.slug !== slug));
      if (activeSlug === slug) setActiveSlug(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete brief.');
    }
  };

  const handleAuthSuccess = (session: AuthSessionState) => {
    setAuth(session);
    if (session.user && session.jwt) {
      void refreshMyBriefs(session.jwt);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutFromNeon();
    } finally {
      setAuth({ user: null, jwt: null });
      setMyBriefs([]);
      setShowMyBriefs(false);
    }
  };

  const handleBackToInput = () => {
    setAnalysis(null);
    setActiveSlug(null);
    setActiveFindingId(null);
    setError(null);
    setShareUrl(null);
    if (window.location.pathname.startsWith('/brief/')) {
      window.history.replaceState({}, '', '/');
    }
  };

  const handleClearAll = () => {
    setInputText('');
    handleBackToInput();
    clearLocalDraft();
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#0a0a0a] text-zinc-100">
      {/* Minimal Architectural Header */}
      <header className="border-b border-white/[0.08]">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3.5">
          <button
            type="button"
            onClick={handleBackToInput}
            className="flex items-center gap-2.5 text-xs font-medium uppercase tracking-[0.2em] text-zinc-300 hover:text-white"
          >
            <span className="h-1.5 w-1.5 bg-orange-500" aria-hidden="true" />
            BriefReady
          </button>

          <div className="flex items-center gap-2">
            {analysis && !loading && (
              <>
                <button
                  type="button"
                  onClick={handleBackToInput}
                  className="rounded-md border border-white/10 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-white/25 hover:text-white"
                >
                  New Request
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  className="rounded-md border border-white/15 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/30 hover:text-white"
                >
                  {pdfExported ? 'PDF Saved' : 'Save PDF'}
                </button>
                <button
                  type="button"
                  onClick={handleSaveShare}
                  disabled={saving}
                  className="rounded-md bg-white px-3 py-1.5 text-xs font-medium text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : shareUrl ? 'Link Ready' : 'Save & Share'}
                </button>
              </>
            )}

            {isNeonAuthConfigured &&
              (auth.user ? (
                <div className="flex items-center gap-2 pl-1">
                  <button
                    type="button"
                    onClick={handleOpenMyBriefs}
                    className="rounded-md border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-white/25 hover:text-white"
                  >
                    My Briefs
                  </button>
                  <span className="hidden text-xs text-zinc-500 sm:inline">{auth.user.email}</span>
                  <button
                    type="button"
                    aria-label="Sign out"
                    onClick={handleSignOut}
                    className="text-xs text-zinc-500 hover:text-zinc-200"
                  >
                    Sign out
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowAuthModal(true)}
                  className="rounded-md border border-white/10 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-white/25 hover:text-white"
                >
                  Sign in
                </button>
              ))}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-6 py-8">
        {loading ? (
          <div className="flex flex-1 items-center justify-center py-12">
            <AnalysisLoader />
          </div>
        ) : !analysis ? (
          <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center space-y-12 py-4">
            {/* Editorial Hero + Single Focused Textbox */}
            <div className="space-y-7">
              <div className="space-y-3.5">
                <div className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.22em] text-zinc-500">
                  <span className="h-1.5 w-1.5 bg-orange-500" aria-hidden="true" />
                  Client Request Review
                </div>
                <h1 className="text-3xl font-normal tracking-[-0.025em] leading-[1.16] text-zinc-500 sm:text-[42px]">
                  Client Request,{' '}
                  <span className="font-medium text-white">Verified Before You Quote.</span>
                </h1>
                <p className="max-w-xl text-[15px] leading-[1.7] text-zinc-400">
                  Paste any message from WhatsApp, Slack, or email—whether it is a website, app,
                  tool, or logo. BriefReady verifies every quote verbatim, locks open gaps as{' '}
                  <span className="text-amber-300/90">To be confirmed</span>, and builds a
                  client-ready PDF &amp; reply.
                </p>
              </div>

              <div className="rounded-xl border border-white/15 bg-zinc-950 p-5">
                <textarea
                  aria-label="Paste client message"
                  rows={5}
                  maxLength={10000}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      void handleAnalyze();
                    }
                  }}
                  placeholder='Paste a WhatsApp, Slack, or email message (e.g. "Design a modern logo in SVG quickly.")...'
                  className="w-full resize-none rounded-lg border border-white/10 bg-[#0a0a0a] p-4 text-[14px] leading-[1.65] text-white placeholder:text-zinc-600 focus:border-white/30 focus:outline-none"
                />

                {error && (
                  <div
                    role="alert"
                    className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
                  >
                    {error}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-[11px] text-zinc-500">Samples:</span>
                    {samples.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => handleSelectSample(s)}
                        className="rounded-md border border-white/10 px-2.5 py-1 text-[11px] text-zinc-400 transition hover:border-white/25 hover:text-zinc-100"
                      >
                        {s.channel}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[11px] text-zinc-500">
                      {inputText.length} / 10,000
                    </span>
                    {inputText && (
                      <button
                        type="button"
                        onClick={handleClearAll}
                        className="text-xs text-zinc-500 hover:text-zinc-200"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!inputText.trim()}
                      onClick={() => handleAnalyze()}
                      className="rounded-md bg-white px-4 py-2 text-xs font-medium text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-40"
                    >
                      Analyze Request
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Logged-in Request History List View */}
            {auth.user && (
              <RequestListView
                briefs={myBriefs}
                loading={loadingBriefs}
                onOpen={handleLoadSavedBrief}
                onDelete={handleDeleteSavedBrief}
              />
            )}

            {/* What Happens After You Paste — Architectural 3-Column Impact Grid */}
            <section
              aria-label="What you get after analysis"
              className="grid grid-cols-1 gap-6 border-t border-white/[0.08] pt-8 sm:grid-cols-3"
            >
              <div className="space-y-2">
                <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                  01 · Lock Confirmed Scope
                </div>
                <p className="text-xs leading-[1.7] text-zinc-400">
                  Every stated requirement cites exact client wording. Unsettled decisions stay
                  marked <span className="text-amber-300/90">To be confirmed</span> so nothing
                  becomes a silent assumption.
                </p>
              </div>
              <div className="space-y-2 sm:border-l sm:border-white/[0.08] sm:pl-6">
                <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                  02 · Send Client Questions
                </div>
                <p className="text-xs leading-[1.7] text-zinc-400">
                  Blockers and vague terms turn into 3–6 plain-English questions ready to paste back
                  into WhatsApp, Slack, or email in one reply.
                </p>
              </div>
              <div className="space-y-2 sm:border-l sm:border-white/[0.08] sm:pl-6">
                <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                  03 · Export PDF for Sign-Off
                </div>
                <p className="text-xs leading-[1.7] text-zinc-400">
                  Download a clean client-ready PDF scope sheet with deliverables checklist and open
                  confirmations to attach directly to your quote.
                </p>
              </div>
            </section>
          </div>
        ) : (
          /* Uncluttered Split Review Workspace */
          <div className="flex flex-1 flex-col gap-4">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-300"
              >
                {error}
              </div>
            )}

            {shareUrl && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-3.5 py-2 text-xs text-emerald-200">
                <span className="truncate font-mono">Saved: {shareUrl}</span>
                <button
                  type="button"
                  onClick={handleCopyShareUrl}
                  className="shrink-0 rounded border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-medium hover:bg-emerald-500/15"
                >
                  {copiedShare ? 'Copied' : 'Copy link'}
                </button>
              </div>
            )}

            <div className="flex rounded-lg border border-white/10 bg-zinc-950 p-1 lg:hidden">
              {(['source', 'findings', 'output'] as const).map((pane) => (
                <button
                  key={pane}
                  type="button"
                  onClick={() => setMobilePane(pane)}
                  className={`flex-1 rounded-md py-1.5 text-xs font-medium capitalize ${
                    mobilePane === pane ? 'bg-white text-zinc-950' : 'text-zinc-400'
                  }`}
                >
                  {pane === 'output' ? 'Brief & Questions' : pane}
                </button>
              ))}
            </div>

            <div className="grid flex-1 grid-cols-1 gap-5 lg:grid-cols-12">
              <div
                className={`lg:col-span-4 lg:block ${
                  mobilePane === 'source' ? 'block' : 'hidden'
                }`}
              >
                <SourceViewerPane
                  rawText={analysis.raw_text}
                  findings={analysis.findings}
                  activeFindingId={activeFindingId}
                  onSelectFinding={(id) => {
                    setActiveFindingId(id);
                    setMobilePane('findings');
                  }}
                />
              </div>

              <div
                className={`lg:col-span-4 lg:block ${
                  mobilePane === 'findings' ? 'block' : 'hidden'
                }`}
              >
                <FindingsPane
                  findings={analysis.findings}
                  activeFindingId={activeFindingId}
                  onSelectFinding={setActiveFindingId}
                  onUpdateFinding={handleUpdateFinding}
                />
              </div>

              <section
                aria-label="Draft brief and client questions"
                className={`flex flex-col rounded-xl border border-white/10 bg-zinc-950/60 lg:col-span-4 lg:flex ${
                  mobilePane === 'output' ? 'flex' : 'hidden'
                }`}
              >
                <header className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3">
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setRightTab('brief')}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                        rightTab === 'brief'
                          ? 'bg-white text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Draft Brief
                    </button>
                    <button
                      type="button"
                      onClick={() => setRightTab('questions')}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                        rightTab === 'questions'
                          ? 'bg-white text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Questions ({analysis.questions.filter((q) => !q.resolved).length})
                    </button>
                  </div>
                  <span className="font-mono text-[11px] text-zinc-600">
                    {analysis.meta.analysis_ms}ms
                  </span>
                </header>

                <div className="flex-1 overflow-y-auto p-5">
                  {rightTab === 'brief' ? (
                    <BriefChecklistPane
                      brief={analysis.draft_brief}
                      questions={analysis.questions}
                      onToggleChecklist={handleToggleChecklist}
                      onUpdateScopedField={handleUpdateScopedField}
                      onJumpToQuestions={() => setRightTab('questions')}
                    />
                  ) : (
                    <QuestionBuilderPane
                      questions={analysis.questions}
                      onChangeQuestions={(next) => setAnalysis({ ...analysis, questions: next })}
                    />
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </main>

      {showAuthModal && (
        <AuthModal onClose={() => setShowAuthModal(false)} onSuccess={handleAuthSuccess} />
      )}

      {showMyBriefs && (
        <MyBriefsModal
          briefs={myBriefs}
          loading={loadingBriefs}
          onClose={() => setShowMyBriefs(false)}
          onOpenBrief={handleLoadSavedBrief}
          onDeleteBrief={handleDeleteSavedBrief}
        />
      )}
    </div>
  );
}
