import { useState } from 'react';
import type { ClientQuestion, DraftBrief } from '../types/brief';
import { exportClientBriefPdf } from '../utils/exportPdf';
import { type CopyFormat, formatBriefText, formatChecklistText } from '../utils/formatExport';

interface BriefChecklistPaneProps {
  brief: DraftBrief;
  questions: ClientQuestion[];
  onToggleChecklist: (checklistId: string) => void;
  onUpdateScopedField: (fieldKey: string, value: string) => void;
  onJumpToQuestions: () => void;
}

const LEGACY_FIELDS: Array<{ key: keyof DraftBrief; label: string }> = [
  { key: 'core_deliverable', label: 'Deliverable' },
  { key: 'pages', label: 'Pages' },
  { key: 'timeline', label: 'Timeline' },
  { key: 'budget', label: 'Budget' },
  { key: 'content_owner', label: 'Content & Assets' },
  { key: 'hosting_owner', label: 'Hosting & Domain' },
  { key: 'definition_of_done', label: 'Definition of Done' },
];

export function BriefChecklistPane({
  brief,
  questions,
  onToggleChecklist,
  onUpdateScopedField,
  onJumpToQuestions,
}: BriefChecklistPaneProps) {
  const [format, setFormat] = useState<CopyFormat>('markdown');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const copyText = async (key: string, content: string) => {
    setActionError(null);
    try {
      await navigator.clipboard.writeText(content);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setActionError('Clipboard access blocked by browser.');
    }
  };

  const handleDownloadPdf = () => {
    setActionError(null);
    try {
      const filename = exportClientBriefPdf(brief, questions);
      setPdfNotice(`Saved ${filename}`);
      setTimeout(() => setPdfNotice(null), 2200);
    } catch {
      setActionError('Could not generate PDF.');
    }
  };

  const fields =
    brief.scoped_fields && brief.scoped_fields.length > 0
      ? brief.scoped_fields
      : LEGACY_FIELDS.map((f) => ({
          key: String(f.key),
          label: f.label,
          value: String(brief[f.key] ?? 'To be confirmed'),
        }));

  const openCount = questions.filter((q) => !q.resolved).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border border-white/10 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setFormat('markdown')}
            className={`rounded px-2 py-0.5 font-medium transition ${
              format === 'markdown' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Markdown
          </button>
          <button
            type="button"
            onClick={() => setFormat('plain')}
            className={`rounded px-2 py-0.5 font-medium transition ${
              format === 'plain' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Plain Text
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="rounded-md border border-white/15 px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:border-white/30 hover:text-white"
          >
            {pdfNotice ? 'PDF Saved' : 'Save PDF'}
          </button>
          <button
            type="button"
            onClick={() => copyText('brief', formatBriefText(brief, format))}
            className="rounded-md bg-white px-2.5 py-1 text-xs font-medium text-zinc-950 transition hover:bg-zinc-200"
          >
            {copiedKey === 'brief' ? 'Copied Brief' : 'Copy Brief'}
          </button>
        </div>
      </div>

      {actionError && <p className="text-xs text-rose-400">{actionError}</p>}

      <div className="space-y-2">
        {brief.scope_label && (
          <div className="inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.18em] text-zinc-400">
            <span className="h-1.5 w-1.5 bg-orange-500" aria-hidden="true" />
            {brief.scope_label}
          </div>
        )}
        <p className="text-[13px] leading-[1.65] text-zinc-400">{brief.summary}</p>
      </div>

      <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
        {fields.map(({ key, label, value }) => {
          const isTbc = value === 'To be confirmed';
          return (
            <div key={key} className="flex items-center justify-between gap-3 py-2.5">
              <span className="text-xs text-zinc-500">{label}</span>
              <input
                type="text"
                aria-label={label}
                value={value}
                onChange={(e) => onUpdateScopedField(key, e.target.value)}
                className={`w-48 rounded bg-transparent px-2 py-0.5 text-right text-xs focus:bg-white/[0.04] focus:outline-none ${
                  isTbc ? 'font-medium text-amber-300/90' : 'font-medium text-zinc-100'
                }`}
              />
            </div>
          );
        })}
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-medium uppercase tracking-[0.18em] text-zinc-500">
            Deliverables Checklist
          </h3>
          <button
            type="button"
            onClick={() => copyText('checklist', formatChecklistText(brief, format))}
            className="text-[11px] font-medium text-zinc-400 hover:text-zinc-100"
          >
            {copiedKey === 'checklist' ? 'Copied' : 'Copy Checklist'}
          </button>
        </div>

        {brief.deliverables_checklist.length === 0 ? (
          <p className="py-3 text-xs text-zinc-600">
            No confirmed deliverables yet. Confirm items in Findings to populate.
          </p>
        ) : (
          <ul className="divide-y divide-white/[0.07] border-t border-white/[0.07]">
            {brief.deliverables_checklist.map((item) => (
              <li key={item.id}>
                <label className="flex cursor-pointer items-center gap-2.5 py-2.5 text-xs hover:text-white">
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={() => onToggleChecklist(item.id)}
                    className="h-3.5 w-3.5 rounded border-white/20 accent-orange-500"
                  />
                  <span className={item.checked ? 'text-zinc-500 line-through' : 'text-zinc-200'}>
                    {item.title}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Clear Next-Step Client Handoff Callout */}
      <div className="border-t border-white/[0.08] pt-4">
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-zinc-500">
            Next: send PDF summary or {openCount} open question{openCount === 1 ? '' : 's'}
          </span>
          {openCount > 0 && (
            <button
              type="button"
              onClick={onJumpToQuestions}
              className="shrink-0 font-medium text-zinc-200 hover:text-white"
            >
              Review Questions →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
