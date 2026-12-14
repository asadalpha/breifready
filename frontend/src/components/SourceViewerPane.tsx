import { useEffect, useMemo, useRef } from 'react';
import type { FindingItem } from '../types/brief';
import { buildTextSegments } from '../utils/spanSegments';

interface SourceViewerPaneProps {
  rawText: string;
  findings: FindingItem[];
  activeFindingId: string | null;
  onSelectFinding: (findingId: string) => void;
}

export function SourceViewerPane({
  rawText,
  findings,
  activeFindingId,
  onSelectFinding,
}: SourceViewerPaneProps) {
  const segments = useMemo(() => buildTextSegments(rawText, findings), [rawText, findings]);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activeFindingId || !containerRef.current) return;
    const el = containerRef.current.querySelector<HTMLElement>(
      `[data-finding-ids~="${activeFindingId}"]`,
    );
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeFindingId]);

  return (
    <section
      aria-label="Original client message"
      className="flex h-full flex-col rounded-xl border border-white/10 bg-zinc-950/60"
    >
      <header className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 bg-orange-500" aria-hidden="true" />
          <h2 className="text-[11px] font-medium uppercase tracking-[0.18em] text-zinc-400">
            Original Message
          </h2>
        </div>
        <span className="font-mono text-[11px] text-zinc-600">{rawText.length} chars</span>
      </header>

      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto whitespace-pre-wrap p-6 text-[15px] leading-[1.85] text-zinc-300"
      >
        {segments.map((seg, idx) => {
          if (seg.findingIds.length === 0 || seg.primaryStatus === null) {
            return <span key={idx}>{seg.text}</span>;
          }

          const isActive = activeFindingId !== null && seg.findingIds.includes(activeFindingId);
          const styleCls =
            seg.primaryStatus === 'confirmed'
              ? isActive
                ? 'bg-emerald-500/20 text-white border-b-2 border-emerald-400'
                : 'border-b border-emerald-400/45 text-zinc-100 hover:bg-emerald-500/10'
              : isActive
                ? 'bg-amber-500/20 text-white border-b-2 border-amber-400'
                : 'border-b border-amber-400/50 text-zinc-100 hover:bg-amber-500/10';

          return (
            <button
              key={idx}
              type="button"
              aria-pressed={isActive}
              data-finding-ids={seg.findingIds.join(' ')}
              onClick={() => onSelectFinding(seg.findingIds[0])}
              className={`inline cursor-pointer rounded-xs px-0.5 text-left transition-colors ${styleCls}`}
              title="Click to highlight linked finding"
            >
              {seg.text}
            </button>
          );
        })}
      </div>
    </section>
  );
}
