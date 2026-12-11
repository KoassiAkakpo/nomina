import { FileDown, FileUp, Star, X } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { countTemplates, exportTemplates, MAX_SAVED_TEMPLATES, parseTemplateExport } from '@/lib/saved-templates'
import { saveFile, saveLabel } from '@/platform/files'
import { allSavedTemplates, importSavedTemplates, useSavedTemplates } from '@/platform/saved-templates'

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
      <ShareTemplates />
    </div>
  )
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`

/** Exporter ou importer les modèles de tous les outils, dans un petit fichier à passer aux collègues. */
function ShareTemplates() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()

  const exportAll = () => {
    const lists = allSavedTemplates()
    const count = countTemplates(lists)
    if (count === 0) {
      setMessage({ text: 'Aucun modèle enregistré pour l’instant, dans aucun outil.' })
      return
    }
    const day = new Date().toLocaleDateString('sv-SE') // AAAA-MM-JJ, à l'heure locale
    void saveFile(exportTemplates(lists), `nomina-modeles-${day}.json`, 'application/json')
    setMessage({ text: `${plural(count, 'modèle')} exporté${count > 1 ? 's' : ''}, tous outils confondus.` })
  }

  const importFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const { added, skipped } = importSavedTemplates(parseTemplateExport(await file.text()))
      const parts = [added === 0 ? 'Aucun nouveau modèle : tu les avais déjà tous.' : `${plural(added, 'modèle')} ajouté${added > 1 ? 's' : ''}.`]
      if (skipped > 0) parts.push(`${plural(skipped, 'modèle')} laissé${skipped > 1 ? 's' : ''} de côté : une liste en garde ${MAX_SAVED_TEMPLATES} au plus.`)
      setMessage({ text: parts.join(' ') })
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : String(e), error: true })
    }
  }

  return (
    <>
      <span className="ml-auto flex gap-1">
        <Button type="button" variant="ghost" size="sm" onClick={exportAll} title="Enregistre dans un fichier les modèles de tous les outils, pour les passer à un collègue">
          <FileDown />
          {saveLabel('Exporter mes modèles')}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => fileRef.current?.click()} title="Ajoute les modèles d’un fichier exporté depuis Nomina">
          <FileUp />
          Importer
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          aria-label="Importer des modèles"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            void importFile(e.target.files?.[0])
            e.target.value = '' // pour pouvoir réimporter le même fichier
          }}
        />
      </span>
      <p role="status" className={cn('w-full text-xs', message?.error ? 'text-destructive' : 'text-muted-foreground', !message && 'sr-only')}>
        {message?.text}
      </p>
    </>
  )
}
