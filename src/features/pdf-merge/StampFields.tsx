import { ImageIcon } from 'lucide-react'
import { useId, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { FileDropZone } from '@/components/FileDropZone'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { IMAGE_PAGES, POSITIONS, type ImagePages, type Position } from '@/lib/pdf/stamp-layout'
import { loadStampImage, STAMP_IMAGE_EXTENSIONS } from '@/platform/stamp-image'
import type { StampCheck, StampSettings } from './plan'

const NUMBER_PRESETS = ['{n}', '{n}/{total}', 'Page {n}', 'Page {n} sur {total}']

const OPACITIES = [
  { value: 0.12, label: 'Léger' },
  { value: 0.2, label: 'Moyen' },
  { value: 0.35, label: 'Marqué' },
]

const selectClass = 'h-9 rounded-md border border-input bg-transparent px-2 text-sm'

interface Props {
  value: StampSettings
  onChange: Dispatch<SetStateAction<StampSettings>>
  check: StampCheck
  /** Exemple de rendu sur la première page, pour chaque tampon. */
  preview: { numbering?: string; text?: string }
  /** Reçoit l'URL blob de l'aperçu de l'image, que la page libère en se fermant. */
  onImageUrl: (url: string) => void
}

export function StampFields({ value, onChange, check, preview, onImageUrl }: Props) {
  // Mise à jour fonctionnelle : l'image arrive après un chargement, pendant lequel d'autres réglages ont pu changer.
  const set = <K extends keyof StampSettings>(key: K, patch: Partial<StampSettings[K]>) =>
    onChange((v) => ({ ...v, [key]: { ...v[key], ...patch } }))
  const { numbering, text, watermark, image } = value

  return (
    <div className="space-y-4">
      <StampBlock
        title="Numéroter les pages"
        enabled={numbering.enabled}
        onToggle={(enabled) => set('numbering', { enabled })}
        error={check.errors.numbering}
        preview={preview.numbering}
      >
        <TemplateInput label="Texte du numéro" value={numbering.template} onChange={(template) => set('numbering', { template })} />
        <div className="flex flex-wrap gap-1.5">
          {NUMBER_PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => set('numbering', { template: p })}
              className="rounded-md border bg-secondary px-2 py-0.5 font-mono text-xs hover:bg-accent"
            >
              {p}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <PositionSelect value={numbering.position} onChange={(position) => set('numbering', { position })} />
          <SizeInput value={numbering.size} onChange={(size) => set('numbering', { size })} />
          <NumberField label="Premier numéro" value={numbering.start} onChange={(start) => set('numbering', { start })} />
          <label className="flex h-9 items-center gap-2 text-sm">
            <input type="checkbox" checked={numbering.skipFirst} onChange={(e) => set('numbering', { skipFirst: e.target.checked })} />
            Pas de numéro sur la première page
          </label>
        </div>
      </StampBlock>

      <StampBlock
        title="Ajouter un texte sur chaque page"
        enabled={text.enabled}
        onToggle={(enabled) => set('text', { enabled })}
        error={check.errors.text}
        preview={preview.text}
      >
        <TemplateInput label="Texte" value={text.template} onChange={(template) => set('text', { template })} />
        <div className="flex flex-wrap items-end gap-4">
          <PositionSelect value={text.position} onChange={(position) => set('text', { position })} />
          <SizeInput value={text.size} onChange={(size) => set('text', { size })} />
        </div>
      </StampBlock>

      <StampBlock
        title="Ajouter un filigrane"
        enabled={watermark.enabled}
        onToggle={(enabled) => set('watermark', { enabled })}
        error={check.errors.watermark}
      >
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Texte du filigrane">
            {(id) => <Input id={id} value={watermark.text} onChange={(e) => set('watermark', { text: e.target.value })} className="w-64" />}
          </Field>
          <Field label="Intensité">
            {(id) => (
              <select
                id={id}
                value={watermark.opacity}
                onChange={(e) => set('watermark', { opacity: Number(e.target.value) })}
                className={selectClass}
              >
                {OPACITIES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <p className="text-xs text-muted-foreground">En gris, en travers de chaque page, sous forme de texte transparent.</p>
      </StampBlock>

      <StampBlock title="Ajouter une image" enabled={image.enabled} onToggle={(enabled) => set('image', { enabled })} error={check.errors.image}>
        <ImageStampFields value={image} onChange={(patch) => set('image', patch)} onUrl={onImageUrl} />
      </StampBlock>

      <p className="text-xs text-muted-foreground">
        Variables : <code>{'{n}'}</code> numéro, <code>{'{total}'}</code> nombre de pages, <code>{'{date:JJ/MM/AAAA}'}</code> date
        du jour. Les filtres des modèles de noms marchent aussi. L’arabe, l’hébreu, le grec, le cyrillique et les lettres
        comme ŋ ou ɓ sont écrits avec une police Noto, téléchargée depuis Nomina la première fois. Les emoji et les écritures
        asiatiques sont remplacés par « ? ».
      </p>
    </div>
  )
}

function StampBlock({
  title,
  enabled,
  onToggle,
  error,
  preview,
  children,
}: {
  title: string
  enabled: boolean
  onToggle: (enabled: boolean) => void
  error?: string
  preview?: string
  children: ReactNode
}) {
  return (
    <fieldset className={cn('space-y-3 rounded-md border p-3', !enabled && 'border-transparent py-0')}>
      <legend className="px-1">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} />
          {title}
        </label>
      </legend>
      {enabled && (
        <>
          {children}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : (
            preview !== undefined && (
              <p className="text-sm text-muted-foreground">
                Sur la première page : {preview ? `« ${preview} »` : 'rien'}
              </p>
            )
          )}
        </>
      )}
    </fieldset>
  )
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
    </div>
  )
}

function TemplateInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      {(id) => <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} className="max-w-md font-mono" />}
    </Field>
  )
}

function PositionSelect({ value, onChange }: { value: Position; onChange: (v: Position) => void }) {
  return (
    <Field label="Position">
      {(id) => (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value as Position)} className={selectClass}>
          {POSITIONS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  )
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <Field label={label}>
      {(id) => (
        <Input
          id={id}
          type="number"
          value={Number.isNaN(value) ? '' : value}
          onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))}
          className="w-24"
        />
      )}
    </Field>
  )
}

function SizeInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return <NumberField label="Taille" value={value} onChange={onChange} />
}

/** Le logo ou la signature : l'image, son aperçu, sa place et sa largeur. */
function ImageStampFields({
  value,
  onChange,
  onUrl,
}: {
  value: StampSettings['image']
  onChange: (patch: Partial<StampSettings['image']>) => void
  onUrl: (url: string) => void
}) {
  // Le fichier et son aperçu sont dans les réglages : décocher puis recocher le bloc les retrouve.
  const [loading, setLoading] = useState<{ file: File; error?: string }>()

  const choose = async (file: File) => {
    setLoading({ file })
    try {
      const loaded = await loadStampImage(file)
      onUrl(loaded.url)
      if (value.source?.url) URL.revokeObjectURL(value.source.url)
      onChange({ source: loaded })
      setLoading(undefined)
    } catch (e) {
      setLoading({ file, error: (e as Error).message })
    }
  }

  const source = value.source
  return (
    <>
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-64 flex-1">
          <FileDropZone
            label="Image"
            extensions={STAMP_IMAGE_EXTENSIONS}
            icon={ImageIcon}
            file={loading?.file ?? value.source?.file}
            busy={loading !== undefined && !loading.error}
            error={loading?.error}
            detail={source && `${source.pixelWidth} × ${source.pixelHeight} px`}
            onFile={(file) => void choose(file)}
          />
        </div>
        {source?.url && (
          // Damier sous l'image : on voit si son fond est transparent ou blanc.
          <img
            src={source.url}
            alt={`Aperçu de ${source.file?.name ?? 'l’image'}`}
            className="h-20 max-w-48 rounded border object-contain [background:repeating-conic-gradient(var(--muted)_0_25%,var(--sheet)_0_50%)_0_0/12px_12px]"
          />
        )}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <PositionSelect value={value.position} onChange={(position) => onChange({ position })} />
        <Field label="Largeur (cm)">
          {(id) => (
            <Input
              id={id}
              type="number"
              min={0.5}
              max={25}
              step={0.5}
              value={Number.isNaN(value.widthCm) ? '' : value.widthCm}
              onChange={(e) => onChange({ widthCm: e.target.value === '' ? NaN : Number(e.target.value) })}
              className="w-24"
            />
          )}
        </Field>
        <Field label="Sur">
          {(id) => (
            <select id={id} value={value.pages} onChange={(e) => onChange({ pages: e.target.value as ImagePages })} className={selectClass}>
              {IMAGE_PAGES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <p className="text-xs text-muted-foreground">
        PNG, JPG ou WebP. Pour une signature, un PNG au fond transparent se pose le mieux sur le texte. L’image garde ses
        proportions, et rétrécit si elle ne tient pas dans la page.
      </p>
    </>
  )
}
