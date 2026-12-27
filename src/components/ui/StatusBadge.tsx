'use client';

import type { ReactNode } from 'react';

type Tone = 'emerald' | 'crimson' | 'amber' | 'brass' | 'neutral';

const TONE_CLASSES: Record<Tone, string> = {
  emerald: 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]',
  crimson: 'bg-[var(--accent-crimson-soft)] text-[var(--accent-crimson)]',
  amber: 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]',
  brass: 'bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]',
  neutral: 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]',
};

export function StatusBadge({
  tone = 'neutral',
  children,
}: {
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}
