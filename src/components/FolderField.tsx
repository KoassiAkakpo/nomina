import { TemplateField, type TemplateVariable } from '@/components/TemplateField'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface FolderPreset {
  label: string
  template: string
}

interface FolderFieldProps {
  enabled: boolean
  onToggle: (enabled: boolean) => void
  value: string
  onChange: (value: string) => void
  presets?: readonly FolderPreset[]
  variables: TemplateVariable[]
  extraVariables?: TemplateVariable[]
  error?: string
  storageKey?: string
}

/** Option « Ranger dans des dossiers », avec son modèle (« {date:AAAA}/{date:MM} »). */
export function FolderField({ enabled, onToggle, value, onChange, presets = [], variables, extraVariables, error, storageKey }: FolderFieldProps) {
  return (
    <fieldset className={cn('space-y-3 rounded-md border p-3', !enabled && 'border-transparent py-0')}>
      <legend className="px-1">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} />
          Ranger dans des dossiers
        </label>
      </legend>
      {enabled && (
        <>
          {presets.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Exemples :</span>
            {presets.map((p) => (
              <Button key={p.label} variant={value === p.template ? 'secondary' : 'outline'} size="sm" onClick={() => onChange(p.template)}>
                {p.label}
              </Button>
            ))}
          </div>
          )}
          <TemplateField
            label="Modèle de dossier"
            value={value}
            onChange={onChange}
            variables={variables}
            extraVariables={extraVariables}
            error={error}
            storageKey={storageKey}
            hint={
              <>
                Un <code>/</code> crée un sous-dossier : <code>{'{date:AAAA}/{date:MM}'}</code> range par année, puis par mois. Si le
                modèle ne donne rien pour un fichier (case Excel vide), il reste à la racine. Les filtres des modèles de noms
                marchent aussi.
              </>
            }
          />
        </>
      )}
    </fieldset>
  )
}
