import { Star, X } from 'lucide-react'
import { useId, useRef, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { useSavedTemplates } from '@/platform/saved-templates'

export interface TemplateVariable {
  /** Texte inséré dans le modèle, ex. « {Nom} » ou « {n:001} ». */
  insert: string
  /** Texte du bouton. Par défaut, insert. */
  label?: string
  title?: string
}

interface TemplateFieldProps {
  value: string
  onChange: (value: string) => void
  variables: TemplateVariable[]
  extraVariables?: TemplateVariable[]
  error?: string
  /** Par défaut « Modèle de nom ». */
  label?: string
  /** Texte d'aide sous les variables. Par défaut, les filtres et l'extension ajoutée. */
  hint?: ReactNode
  /** Permet d'enregistrer ses modèles et de les retrouver plus tard, rangés sous cette clé. */
  storageKey?: string
}

/** Champ de modèle de nom, avec des boutons qui insèrent une variable à l'endroit du curseur. */
export function TemplateField({ value, onChange, variables, extraVariables = [], error, label = 'Modèle de nom', hint, storageKey }: TemplateFieldProps) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)

  const insert = (text: string) => {
    const input = inputRef.current
    const start = input?.selectionStart ?? value.length
    const end = input?.selectionEnd ?? value.length
    onChange(value.slice(0, start) + text + value.slice(end))
    requestAnimationFrame(() => {
      input?.focus()
      input?.setSelectionRange(start + text.length, start + text.length)
    })
  }

  const chip = (v: TemplateVariable, muted = false) => (
    <button
      key={v.insert}
      type="button"
      title={v.title}
      onClick={() => insert(v.insert)}
      className={cn(
        'rounded-md border px-2 py-0.5 font-mono text-xs transition-colors hover:bg-accent',
        muted ? 'border-dashed text-muted-foreground' : 'bg-secondary',
      )}
    >
      {v.label ?? v.insert}
    </button>
  )

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        spellCheck={false}
        className="font-mono"
      />
      {error && <p id={`${id}-error`} role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-1.5" aria-label="Insérer une variable">
        {variables.map((v) => chip(v))}
        {extraVariables.map((v) => chip(v, true))}
      </div>
      {storageKey && <SavedTemplates storageKey={storageKey} value={value} onChange={onChange} canSave={!error} />}
      <p className="text-xs text-muted-foreground">
        {hint ?? (
          <>
        Filtres : <code>{'{Nom|maj}'}</code> majuscules, <code>|min</code>, <code>|titre</code>, <code>|sansaccents</code>, <code>|sansespace</code> (espaces en _) ou{' '}
        <code>|sansespace:-</code> (espaces en -). L’extension
        est ajoutée automatiquement.
          </>
        )}
      </p>
    </div>
  )
}

/** « Mes modèles » : les modèles enregistrés, à remettre en un clic, et le bouton pour enregistrer celui en cours. */
function SavedTemplates({ storageKey, value, onChange, canSave }: { storageKey: string; value: string; onChange: (v: string) => void; canSave: boolean }) {
  const { list, save, remove } = useSavedTemplates(storageKey)
  const saved = list.includes(value.trim())
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-sm" role="group" aria-label="Mes modèles">
      {list.length > 0 && <span className="text-muted-foreground">Mes modèles :</span>}
      {list.map((t) => (
        <span key={t} className={cn('inline-flex items-center rounded-md border', t === value.trim() && 'border-primary')}>
          <button type="button" onClick={() => onChange(t)} className="px-2 py-0.5 font-mono text-xs hover:bg-accent" title="Utiliser ce modèle">
            {t}
          </button>
          <button
            type="button"
            onClick={() => remove(t)}
            className="border-l px-1 py-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label={`Oublier le modèle « ${t} »`}
            title="Oublier ce modèle"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <Button type="button" variant="ghost" size="sm" onClick={() => save(value)} disabled={saved || !value.trim() || !canSave}>
        <Star className={cn(saved && 'fill-current')} />
        {saved ? 'Modèle enregistré' : 'Enregistrer ce modèle'}
      </Button>
    </div>
  )
}
