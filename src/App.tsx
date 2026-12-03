import { useState } from 'react'
import { BatchRenamePage } from '@/features/batch-rename/BatchRenamePage'
import { ImageConvertPage } from '@/features/image-convert/ImageConvertPage'
import { PdfMergePage } from '@/features/pdf-merge/PdfMergePage'
import { PdfSplitPage } from '@/features/pdf-split/PdfSplitPage'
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
    <div className="mx-auto min-h-screen max-w-5xl px-4 py-8 text-foreground">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold">Nomina</h1>
        <p className="text-sm text-muted-foreground">Découpe, renomme et range tes fichiers, sans qu’ils quittent ton ordinateur.</p>
      </header>

      <div role="tablist" className="mb-6 flex gap-2 border-b">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={t.id === active}
            aria-controls={`panel-${t.id}`}
            onClick={() => setActive(t.id)}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
              t.id === active ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <main role="tabpanel" id={`panel-${tool.id}`} aria-labelledby={`tab-${tool.id}`}>
        <tool.Page />
      </main>
    </div>
  )
}
