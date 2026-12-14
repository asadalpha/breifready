import { useEffect } from 'react';
import type { BriefListItem } from '../types/brief';

interface MyBriefsModalProps {
  briefs: BriefListItem[];
  loading: boolean;
  onClose: () => void;
  onOpenBrief: (slug: string) => void;
  onDeleteBrief: (slug: string) => void;
}

export function MyBriefsModal({
  briefs,
  loading,
  onClose,
  onOpenBrief,
  onDeleteBrief,
}: MyBriefsModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="My saved briefs"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-xl border border-white/15 bg-zinc-950 shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 bg-orange-500" aria-hidden="true" />
            <h2 className="text-sm font-medium text-white">Saved Briefs in NeonDB</h2>
          </div>
          <button
            type="button"
            aria-label="Close saved briefs"
            onClick={onClose}
            className="text-xs text-zinc-500 hover:text-zinc-200"
          >
            Close
          </button>
        </header>

        <div className="flex-1 divide-y divide-white/[0.07] overflow-y-auto px-5 py-2">
          {loading ? (
            <p className="py-10 text-center text-xs text-zinc-500">Loading your briefs...</p>
          ) : briefs.length === 0 ? (
            <p className="py-10 text-center text-xs text-zinc-500">
              No saved briefs yet. Analyze a message and click Save & Share.
            </p>
          ) : (
            briefs.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 py-3.5">
                <button
                  type="button"
                  onClick={() => onOpenBrief(item.slug)}
                  className="flex-1 text-left hover:opacity-90"
                >
                  <div className="text-sm font-medium text-zinc-100">{item.title}</div>
                  <div className="mt-1 flex items-center gap-3 text-[11px] text-zinc-500">
                    <span>{item.confirmed_count} confirmed</span>
                    <span>{item.unclear_count} unclear</span>
                    <span>{item.missing_count} missing</span>
                  </div>
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${item.title}`}
                  onClick={() => onDeleteBrief(item.slug)}
                  className="text-xs text-zinc-500 hover:text-rose-400"
                >
                  Delete
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
