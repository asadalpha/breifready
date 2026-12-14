import type { ItemStatus } from '../types/brief';

interface StatusBadgeProps {
  status: ItemStatus;
  interactive?: boolean;
}

const CONFIG: Record<
  ItemStatus,
  { label: string; glyph: string; glyphCls: string; pillCls: string }
> = {
  confirmed: {
    label: 'Confirmed',
    glyph: '✓',
    glyphCls: 'text-emerald-400',
    pillCls: 'border-emerald-500/20 bg-emerald-500/[0.06] text-emerald-200/90',
  },
  unclear: {
    label: 'Unclear',
    glyph: '!',
    glyphCls: 'text-amber-400',
    pillCls: 'border-amber-500/20 bg-amber-500/[0.06] text-amber-200/90',
  },
  missing: {
    label: 'Missing',
    glyph: '?',
    glyphCls: 'text-zinc-400',
    pillCls: 'border-white/10 bg-white/[0.03] text-zinc-300',
  },
};

export function StatusBadge({ status, interactive = false }: StatusBadgeProps) {
  const { label, glyph, glyphCls, pillCls } = CONFIG[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium tracking-tight transition-colors ${pillCls} ${
        interactive ? 'hover:border-white/25' : ''
      }`}
    >
      <span className={`font-mono text-[10px] leading-none ${glyphCls}`} aria-hidden="true">
        {glyph}
      </span>
      <span>{label}</span>
      {interactive && (
        <span className="text-[10px] leading-none text-zinc-500" aria-hidden="true">
          ▾
        </span>
      )}
    </span>
  );
}
