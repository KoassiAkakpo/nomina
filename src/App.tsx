import { useState } from 'react'
import { BatchRenamePage } from '@/features/batch-rename/BatchRenamePage'
import { ImageConvertPage } from '@/features/image-convert/ImageConvertPage'
import { PdfMergePage } from '@/features/pdf-merge/PdfMergePage'
import { PdfSplitPage } from '@/features/pdf-split/PdfSplitPage'
import { HeaderLinks } from '@/components/HeaderLinks'
import { ThemePicker } from '@/components/ThemePicker'
import { UpdateBanner } from '@/components/UpdateBanner'
import { cn } from '@/lib/utils'

const TOOLS = [
  { id: 'pdf-split', label: 'Découper un PDF', Page: PdfSplitPage },
  { id: 'pdf-merge', label: 'Fusionner et organiser', Page: PdfMergePage },
  { id: 'batch-rename', label: 'Renommer des fichiers', Page: BatchRenamePage },
  { id: 'image-convert', label: 'Convertir des images', Page: ImageConvertPage },
] as const

type ToolId = (typeof TOOLS)[number]['id']

export default function App() {
  const [active, setActive] = useState<ToolId>('pdf-split')
  const tool = TOOLS.find((t) => t.id === active)!

  return (
    <div className="mx-auto min-h-screen max-w-5xl px-3 py-6 text-foreground sm:px-6 sm:py-10">
      <header className="mb-7 flex items-center gap-3 px-1">
        <img src="/favicon.svg" alt="" className="size-10 shrink-0" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl leading-tight font-bold tracking-tight">Nomina</h1>
          <p className="text-sm text-muted-foreground">Découpe, renomme et range tes fichiers, sans qu’ils quittent ton ordinateur.</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2 self-start sm:flex-row">
          <HeaderLinks />
          <ThemePicker />
        </div>
      </header>

      <UpdateBanner />

      {/* Onglets d'intercalaire : l'onglet actif se raccorde à la feuille en dessous. */}
      <div role="tablist" className="relative z-10 -mb-px flex gap-1 overflow-x-auto px-2 sm:px-4">
        {TOOLS.map((t) => {
          const selected = t.id === active
          return (
            <button
              key={t.id}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`panel-${t.id}`}
              onClick={() => setActive(t.id)}
              className={cn(
                'relative shrink-0 rounded-t-lg border border-b-0 px-3.5 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors sm:px-5',
                'focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-ring',
                selected
                  ? 'border-border bg-sheet text-primary after:absolute after:inset-x-0 after:-bottom-px after:h-px after:bg-sheet'
                  : 'border-transparent text-muted-foreground hover:bg-sheet/60 hover:text-foreground',
              )}
            >
              {selected && <span aria-hidden className="absolute inset-x-3 top-0 h-[3px] rounded-b-sm bg-label" />}
              {t.label}
            </button>
          )
        })}
      </div>

      <main
        role="tabpanel"
        id={`panel-${tool.id}`}
        aria-labelledby={`tab-${tool.id}`}
        className="rounded-xl border bg-sheet px-4 py-6 shadow-[0_1px_2px_var(--sheet-shadow),0_8px_24px_-12px_var(--sheet-shadow)] sm:px-8 sm:py-8"
      >
        <tool.Page />
      </main>

      <footer className="mt-6 px-1 text-center text-xs text-muted-foreground">
        Conçu par{' '}
        <a href="mailto:akakpo.koassi@gmail.com" className="underline underline-offset-2 hover:text-foreground">
          Koassi Akakpo
        </a>{' '}
        avec{' '}
        <a href="https://claude.com/claude-code" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
          Claude Code
        </a>
        .
      </footer>
    </div>
  )
}
