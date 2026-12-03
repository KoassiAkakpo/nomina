import { useId, useRef, type ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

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
}

/** Champ de modèle de nom, avec des boutons qui insèrent une variable à l'endroit du curseur. */
export function TemplateField({ value, onChange, variables, extraVariables = [], error, label = 'Modèle de nom', hint }: TemplateFieldProps) {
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
