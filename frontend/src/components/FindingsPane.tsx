import { useEffect, useRef, useState } from 'react';
import type { Dimension, FindingItem, ItemStatus } from '../types/brief';
import { StatusBadge } from './StatusBadge';

interface FindingsPaneProps {
  findings: FindingItem[];
  activeFindingId: string | null;
  onSelectFinding: (findingId: string) => void;
  onUpdateFinding: (findingId: string, patch: Partial<FindingItem>) => void;
}

const STATUS_FILTERS: Array<{ key: 'all' | ItemStatus; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'unclear', label: 'Unclear' },
  { key: 'missing', label: 'Missing' },
];

const DIMENSION_LABELS: Record<Dimension, string> = {
  deliverables: 'Deliverables',
  features: 'Features',
  constraints: 'Constraints',
  dates: 'Dates',
  responsibilities: 'Responsibilities',
};

export function FindingsPane({
  findings,
  activeFindingId,
  onSelectFinding,
  onUpdateFinding,
}: FindingsPaneProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | ItemStatus>('all');
  const [dimensionFilter, setDimensionFilter] = useState<'all' | Dimension>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftValue, setDraftValue] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activeFindingId || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-card-id="${activeFindingId}"]`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeFindingId]);

  const visible = findings.filter((f) => {
    if (statusFilter !== 'all' && f.status !== statusFilter) return false;
    if (dimensionFilter !== 'all' && f.dimension !== dimensionFilter) return false;
    return true;
  });

  const startEdit = (item: FindingItem) => {
    setEditingId(item.id);
    setDraftValue(item.value);
  };

  const commitEdit = (id: string) => {
    const trimmed = draftValue.trim();
    if (trimmed) {
      onUpdateFinding(id, { value: trimmed });
    }
    setEditingId(null);
  };

  return (
    <section
      aria-label="Extracted findings"
      className="flex h-full flex-col rounded-xl border border-white/10 bg-zinc-950/60"
    >
      <header className="space-y-3 border-b border-white/[0.08] px-5 py-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 bg-orange-500" aria-hidden="true" />
            <h2 className="text-[11px] font-medium uppercase tracking-[0.18em] text-zinc-400">
              Findings ({visible.length})
            </h2>
          </div>
          <select
            aria-label="Filter by dimension"
            value={dimensionFilter}
            onChange={(e) => setDimensionFilter(e.target.value as 'all' | Dimension)}
            className="rounded-md bg-transparent px-1.5 py-0.5 text-xs text-zinc-400 hover:text-zinc-200 focus:outline-none"
          >
            <option value="all" className="bg-zinc-900">
              All dimensions
            </option>
            {Object.entries(DIMENSION_LABELS).map(([k, label]) => (
              <option key={k} value={k} className="bg-zinc-900">
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                statusFilter === tab.key
                  ? 'bg-white text-zinc-950'
                  : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      <div ref={listRef} className="flex-1 divide-y divide-white/[0.07] overflow-y-auto">
        {visible.length === 0 ? (
          <p className="py-10 text-center text-xs text-zinc-500">
            No findings match the current filter.
          </p>
        ) : (
          visible.map((item) => {
            const isActive = activeFindingId === item.id;
            const isEditing = editingId === item.id;

            return (
              <div
                key={item.id}
                data-card-id={item.id}
                tabIndex={0}
                onClick={() => onSelectFinding(item.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectFinding(item.id);
                  }
                }}
                className={`group cursor-pointer px-5 py-4 transition-colors focus:outline-none ${
                  isActive ? 'bg-white/[0.04]' : 'hover:bg-white/[0.02]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {/* Interactive minimal status pill */}
                    <div
                      className="relative inline-flex items-center rounded-md focus-within:ring-1 focus-within:ring-white/30"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <StatusBadge status={item.status} interactive />
                      <select
                        aria-label={`Change status for ${item.label}`}
                        value={item.status}
                        onChange={(e) =>
                          onUpdateFinding(item.id, { status: e.target.value as ItemStatus })
                        }
                        className="absolute inset-0 cursor-pointer opacity-0"
                      >
                        <option value="confirmed">Confirmed</option>
                        <option value="unclear">Unclear</option>
                        <option value="missing">Missing</option>
                      </select>
                    </div>

                    <span className="text-[11px] text-zinc-500">
                      {DIMENSION_LABELS[item.dimension]}
                    </span>
                  </div>

                  {!isEditing && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        startEdit(item);
                      }}
                      className="text-[11px] text-zinc-500 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 hover:text-zinc-200"
                    >
                      Edit
                    </button>
                  )}
                </div>

                <div className="mt-2.5">
                  {isEditing ? (
                    <div
                      className="flex gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        value={draftValue}
                        onChange={(e) => setDraftValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitEdit(item.id);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        className="flex-1 rounded-md border border-white/20 bg-zinc-900 px-2.5 py-1 text-sm text-white focus:border-white/40 focus:outline-none"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => commitEdit(item.id)}
                        className="rounded-md bg-white px-2.5 py-1 text-xs font-medium text-zinc-950"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-[14px] font-medium leading-snug text-zinc-100">
                        {item.value}
                      </p>
                      <span className="shrink-0 text-[11px] text-zinc-600">{item.label}</span>
                    </div>
                  )}
                </div>

                {item.quote_span ? (
                  <p
                    className={`mt-2.5 border-l-2 pl-3 font-mono text-xs leading-relaxed text-zinc-400 ${
                      item.status === 'confirmed' ? 'border-emerald-500/40' : 'border-amber-500/45'
                    }`}
                  >
                    “{item.quote_span.quote}”
                  </p>
                ) : (
                  <p className="mt-2 text-xs text-zinc-600">Not stated in source</p>
                )}

                {item.reason && (
                  <p className="mt-2 text-xs leading-relaxed text-zinc-500">{item.reason}</p>
                )}

                {item.downgrade_note && (
                  <p className="mt-2 text-[11px] text-amber-300/90">{item.downgrade_note}</p>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
