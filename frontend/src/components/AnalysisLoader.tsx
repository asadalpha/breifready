import { useEffect, useState } from 'react';

const STEPS = [
  {
    title: 'Scanning vague terms & date conflicts',
    detail: 'Checking for subjective phrasing and contradictory timelines',
  },
  {
    title: 'Classifying deliverable scope',
    detail: 'Selecting scope-specific requirements (website, tool, app, or design)',
  },
  {
    title: 'Verifying verbatim quote spans',
    detail: 'Grounding every claim to exact characters in the source message',
  },
  {
    title: 'Synthesizing brief & questions',
    detail: 'Marking unstated fields "To be confirmed" and ranking blockers',
  },
];

export function AnalysisLoader() {
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    const timers = [
      setTimeout(() => setActiveStep(1), 450),
      setTimeout(() => setActiveStep(2), 1050),
      setTimeout(() => setActiveStep(3), 1750),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);

  const progressPct = ((activeStep + 1) / STEPS.length) * 100;

  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto w-full max-w-lg rounded-xl border border-white/15 bg-zinc-950 p-6"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-zinc-200">Analyzing client request</span>
        <span className="font-mono text-[11px] text-zinc-500">
          0{activeStep + 1} / 0{STEPS.length}
        </span>
      </div>

      <div className="mt-3 h-0.5 w-full overflow-hidden bg-white/10">
        <div
          className="h-full bg-white transition-all duration-500 ease-out"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <ol className="mt-6 divide-y divide-white/[0.07] border-t border-white/[0.07]">
        {STEPS.map((step, idx) => {
          const isDone = idx < activeStep;
          const isCurrent = idx === activeStep;

          return (
            <li
              key={step.title}
              className={`flex items-start justify-between gap-4 py-3.5 transition-opacity duration-300 ${
                isCurrent ? 'opacity-100' : isDone ? 'opacity-75' : 'opacity-35'
              }`}
            >
              <div>
                <div className="text-xs font-medium text-zinc-100">{step.title}</div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                  {step.detail}
                </div>
              </div>
              <span
                className={`mt-0.5 shrink-0 font-mono text-[10px] uppercase tracking-wider ${
                  isDone
                    ? 'text-emerald-400'
                    : isCurrent
                      ? 'text-orange-400'
                      : 'text-zinc-600'
                }`}
              >
                {isDone ? 'Done' : isCurrent ? 'Running' : 'Queued'}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
