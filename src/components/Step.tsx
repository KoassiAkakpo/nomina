import type { ReactNode } from 'react'

/** Étape numérotée d'un outil (1. Les fichiers, 2. Le nom…). Le numéro est une étiquette, comme sur un dossier. */
export function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 border-t pt-7 first:border-t-0 first:pt-0" aria-labelledby={`step-${n}`}>
      <h2 id={`step-${n}`} className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
        <span className="flex h-6 min-w-6 items-center justify-center rounded-[5px] bg-label px-1.5 font-mono text-sm font-bold text-label-foreground">
          {n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  )
}
