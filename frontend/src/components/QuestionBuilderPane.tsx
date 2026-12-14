import { useState } from 'react';
import type { ClientQuestion, QuestionPriority } from '../types/brief';
import { formatClientMessage } from '../utils/formatExport';

interface QuestionBuilderPaneProps {
  questions: ClientQuestion[];
  onChangeQuestions: (next: ClientQuestion[]) => void;
}

const PRIORITY_BADGE: Record<QuestionPriority, string> = {
  blocker: 'text-orange-400',
  scope: 'text-amber-300',
  logistics: 'text-zinc-500',
};

export function QuestionBuilderPane({ questions, onChangeQuestions }: QuestionBuilderPaneProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [newQ, setNewQ] = useState('');

  const active = questions.filter((q) => !q.resolved);
  const resolved = questions.filter((q) => q.resolved);

  const moveQuestion = (id: string, delta: -1 | 1) => {
    const idx = questions.findIndex((q) => q.id === id);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= questions.length) return;
    const copy = [...questions];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    onChangeQuestions(copy.map((q, i) => ({ ...q, rank: i + 1 })));
  };

  const updateText = (id: string, text: string) => {
    onChangeQuestions(questions.map((q) => (q.id === id ? { ...q, question: text } : q)));
  };

  const removeQuestion = (id: string) => {
    onChangeQuestions(
      questions.filter((q) => q.id !== id).map((q, i) => ({ ...q, rank: i + 1 })),
    );
  };

  const addCustomQuestion = () => {
    const trimmed = newQ.trim();
    if (!trimmed) return;
    onChangeQuestions([
      ...questions,
      {
        id: `custom_${Date.now()}`,
        priority: 'scope',
        rank: questions.length + 1,
        question: trimmed,
        linked_item_ids: [],
        resolved: false,
      },
    ]);
    setNewQ('');
  };

  const copyMessage = async () => {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(formatClientMessage(questions, 'plain'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopyError('Clipboard access blocked by browser.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-medium uppercase tracking-[0.18em] text-zinc-500">
          Client Questions ({active.length})
        </h3>
        <button
          type="button"
          onClick={copyMessage}
          className="rounded-md bg-white px-2.5 py-1 text-xs font-medium text-zinc-950 transition hover:bg-zinc-200"
        >
          {copied ? 'Copied Message' : 'Copy Client Message'}
        </button>
      </div>

      {copyError && <p className="text-xs text-rose-400">{copyError}</p>}

      <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
        {active.map((q, idx) => (
          <div key={q.id} className="group py-3">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-[10px] font-medium uppercase tracking-[0.16em] ${PRIORITY_BADGE[q.priority]}`}
              >
                {idx + 1}. {q.priority}
              </span>
              <div className="flex items-center gap-2 font-mono text-[11px] opacity-60 transition-opacity group-hover:opacity-100">
                <button
                  type="button"
                  aria-label="Move question up"
                  disabled={idx === 0}
                  onClick={() => moveQuestion(q.id, -1)}
                  className="px-1 text-zinc-400 hover:text-white disabled:opacity-25"
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label="Move question down"
                  disabled={idx === active.length - 1}
                  onClick={() => moveQuestion(q.id, 1)}
                  className="px-1 text-zinc-400 hover:text-white disabled:opacity-25"
                >
                  ↓
                </button>
                <button
                  type="button"
                  aria-label="Delete question"
                  onClick={() => removeQuestion(q.id)}
                  className="px-1 font-sans text-zinc-500 hover:text-rose-400"
                >
                  Remove
                </button>
              </div>
            </div>
            <textarea
              rows={2}
              aria-label={`Edit question ${idx + 1}`}
              value={q.question}
              onChange={(e) => updateText(q.id, e.target.value)}
              className="mt-1.5 w-full resize-none rounded bg-transparent text-[13px] leading-[1.6] text-zinc-200 focus:bg-white/[0.03] focus:p-1.5 focus:outline-none"
            />
          </div>
        ))}
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={newQ}
          onChange={(e) => setNewQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addCustomQuestion();
          }}
          placeholder="Add custom question..."
          className="flex-1 rounded-md border border-white/10 bg-transparent px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-white/25 focus:outline-none"
        />
        <button
          type="button"
          onClick={addCustomQuestion}
          className="rounded-md border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/[0.05] hover:text-white"
        >
          + Add
        </button>
      </div>

      {resolved.length > 0 && (
        <details className="pt-2 text-xs text-zinc-500">
          <summary className="cursor-pointer font-medium text-zinc-400">
            Resolved questions ({resolved.length})
          </summary>
          <ul className="mt-2 space-y-1 pl-4 line-through">
            {resolved.map((q) => (
              <li key={q.id}>{q.question}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
