import { useId, useState, type DragEvent, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

interface FileDropZoneProps {
  /** Nom accessible du champ fichier. */
  label: string
  /** Extensions acceptées, en minuscules, avec le point : ['.pdf']. */
  extensions: string[]
  icon: LucideIcon
  file?: File | null
  /** Ligne d'info sous le nom du fichier (nombre de pages, de lignes…). */
  detail?: ReactNode
  error?: string
  busy?: boolean
  onFile: (file: File) => void
}

export function FileDropZone({ label, extensions, icon: Icon, file, detail, error, busy, onFile }: FileDropZoneProps) {
  const id = useId()
  const [dragging, setDragging] = useState(false)
  const [typeError, setTypeError] = useState<string>()

  const accept = (f: File | undefined) => {
    if (!f) return
    if (!extensions.some((ext) => f.name.toLowerCase().endsWith(ext))) {
      setTypeError(`« ${f.name} » n’est pas un fichier ${extensions.join(', ')}.`)
      return
    }
    setTypeError(undefined)
    onFile(f)
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    accept(e.dataTransfer.files[0])
  }

  const shownError = typeError ?? error

  return (
    <div>
      <label
        htmlFor={id}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'flex cursor-pointer items-center gap-3 rounded-lg border-2 border-dashed p-4 transition-colors',
          'focus-within:ring-2 focus-within:ring-ring',
          dragging ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
          shownError && 'border-destructive/60',
        )}
      >
        <Icon className="size-8 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 text-sm">
          <div className="font-medium">{label}</div>
          {file ? (
            <>
              <div className="truncate text-muted-foreground" title={file.name}>{file.name}</div>
              <div className="text-muted-foreground">{busy ? 'Lecture…' : detail}</div>
            </>
          ) : (
            <div className="text-muted-foreground">Glisse le fichier ici ou clique pour le choisir ({extensions.join(', ')})</div>
          )}
        </div>
        <input
          id={id}
          type="file"
          aria-label={label}
          accept={extensions.join(',')}
          className="sr-only"
          onChange={(e) => {
            accept(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>
      {shownError && <p role="alert" className="mt-1 text-sm text-destructive">{shownError}</p>}
    </div>
  )
}
