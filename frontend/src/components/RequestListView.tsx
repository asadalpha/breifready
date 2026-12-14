import type { BriefListItem } from '../types/brief';

interface RequestListViewProps {
  briefs: BriefListItem[];
  loading: boolean;
  onOpen: (slug: string) => void;
  onDelete: (slug: string) => void;
}

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export function RequestListView({
  briefs,
  loading,
  onOpen,
  onDelete,
}: RequestListViewProps) {
  return (
    <section aria-label="Your saved requests" className="w-full">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.18em] text-zinc-400">
          <span className="h-1.5 w-1.5 bg-orange-500" aria-hidden="true" />
          Recent Requests ({briefs.length})
        </div>
        <span className="text-[11px] text-zinc-600">Saved to your workspace</span>
      </div>

      <div className="divide-y divide-white/[0.07] rounded-xl border border-white/10 bg-zinc-950/60">
        {loading ? (
          <p className="px-5 py-6 text-xs text-zinc-500">Loading your saved requests...</p>
        ) : briefs.length === 0 ? (
          <p className="px-5 py-6 text-xs text-zinc-500">
            No requests saved yet. Analyze a client message above and it will appear here.
          </p>
        ) : (
          briefs.map((item) => (
            <div
              key={item.id}
              className="group flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-white/[0.02]"
            >
              <button
                type="button"
                onClick={() => onOpen(item.slug)}
                className="flex min-w-0 flex-1 flex-col text-left sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-zinc-100 group-hover:text-white">
                    {item.title}
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-500">
                    {item.scope_label || 'General Scope'} · {formatShortDate(item.updated_at)}
                  </div>
                </div>

                <div className="mt-2 flex shrink-0 items-center gap-3 font-mono text-[11px] sm:mt-0">
                  <span className="text-emerald-300/90">{item.confirmed_count} confirmed</span>
                  <span className="text-amber-300/90">{item.unclear_count} unclear</span>
                  <span className="text-zinc-500">{item.missing_count} missing</span>
                </div>
              </button>

              <button
                type="button"
                aria-label={`Delete ${item.title}`}
                onClick={() => onDelete(item.slug)}
                className="shrink-0 text-xs text-zinc-600 opacity-70 transition hover:text-rose-400 group-hover:opacity-100"
              >
                Delete
              </button>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
