import { CheckCircle2, Download, FileDown, FolderOpen, FolderUp, Loader2, PenLine, Trash2, Undo2, Upload } from 'lucide-react'
import { useMemo, useState, type DragEvent, type ReactNode } from 'react'
import { Step } from '@/components/Step'
import { TemplateField } from '@/components/TemplateField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { plural } from '@/lib/format'
import { applyRenames, RenameError, renameLogCsv, type RenameOp } from '@/lib/rename/apply'
import { isIgnoredFile } from '@/lib/template'
import { cn } from '@/lib/utils'
import { zipLazy } from '@/lib/zip'
import { downloadBlob } from '@/platform/download'
import { directoryTarget, listDirectory, pickDirectory, supportsDirectoryAccess, type DirectoryListing } from '@/platform/fs-access'
import { BUILTIN_VARIABLES, buildRenamePlan, DEFAULT_OPTIONS, PRESETS, type RenameOptions, type SortOrder } from './plan'
import { RenameTable } from './RenameTable'

type Source = { kind: 'directory'; listing: DirectoryListing } | { kind: 'files'; files: File[] }

type Run =
  | { status: 'idle' }
  | { status: 'running'; label: string; done: number; total: number }
  | { status: 'renamed'; ops: RenameOp[]; undone: boolean }
  | { status: 'error'; message: string; stranded?: { original: string; current: string }[] }

// Références stables, pour ne pas recalculer l'aperçu à chaque rendu.
const NO_FILES: File[] = []
const NO_NAMES: string[] = []

const SORT_LABELS: Record<SortOrder, string> = { nom: 'Nom', date: 'Date de modification', ajout: 'Ordre d’ajout' }

export function BatchRenamePage() {
  const canUseDirectory = supportsDirectoryAccess()
  const [source, setSource] = useState<Source | null>(null)
  const [template, setTemplate] = useState<string>(PRESETS[0].template)
  const [options, setOptions] = useState<RenameOptions>(DEFAULT_OPTIONS)
  const [run, setRun] = useState<Run>({ status: 'idle' })
  const [dragging, setDragging] = useState(false)

  const files = source?.kind === 'directory' ? source.listing.files : (source?.files ?? NO_FILES)
  const reserved = source?.kind === 'directory' ? source.listing.reserved : NO_NAMES
  const plan = useMemo(() => buildRenamePlan({ files, template, options, reserved }), [files, template, options, reserved])
  const busy = run.status === 'running'

  const setOption = <K extends keyof RenameOptions>(key: K, value: RenameOptions[K]) => setOptions((o) => ({ ...o, [key]: value }))

  const chooseDirectory = async () => {
    try {
      const listing = await pickDirectory()
      if (!listing) return
      setSource({ kind: 'directory', listing })
      setRun({ status: 'idle' })
    } catch (e) {
      setRun({ status: 'error', message: `Impossible d’ouvrir le dossier : ${(e as Error).message}` })
    }
  }

  const addFiles = (list: FileList | null) => {
    const added = Array.from(list ?? []).filter((f) => !isIgnoredFile(f.name))
    if (added.length === 0) return
    setSource((s) => ({ kind: 'files', files: [...(s?.kind === 'files' ? s.files : []), ...added] }))
    setRun({ status: 'idle' })
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    addFiles(e.dataTransfer.files)
  }

  const ops = (): RenameOp[] => plan.items.map((i) => ({ from: i.oldName, to: i.newName }))

  const renameInPlace = async (batch: RenameOp[], label: string, undo: boolean) => {
    if (source?.kind !== 'directory') return
    const { handle } = source.listing
    setRun({ status: 'running', label, done: 0, total: batch.length * 2 })
    try {
      const applied = await applyRenames(directoryTarget(handle), batch, {
        onProgress: (done, total) => setRun({ status: 'running', label, done, total }),
      })
      setRun({ status: 'renamed', ops: undo ? batch.map(({ from, to }) => ({ from: to, to: from })) : applied, undone: undo })
    } catch (e) {
      setRun(
        e instanceof RenameError
          ? { status: 'error', message: e.message, stranded: e.stranded }
          : { status: 'error', message: (e as Error).message },
      )
    }
    // Relit le dossier dans tous les cas, pour que la liste reflète l'état réel.
    try {
      setSource({ kind: 'directory', listing: await listDirectory(handle) })
    } catch {
      // Le dossier n'est plus accessible : on garde l'ancienne liste.
    }
  }

  const downloadZip = async () => {
    if (source?.kind !== 'files') return
    const label = 'Préparation du ZIP…'
    setRun({ status: 'running', label, done: 0, total: plan.items.length })
    try {
      const chunks = await zipLazy(
        plan.items.map((item) => ({ name: item.newName, read: async () => new Uint8Array(await files[item.index].arrayBuffer()) })),
        (done, total) => setRun({ status: 'running', label, done, total }),
      )
      downloadBlob(new Blob(chunks as Uint8Array<ArrayBuffer>[]), 'fichiers renommés.zip', 'application/zip')
      setRun({ status: 'idle' })
    } catch (e) {
      setRun({ status: 'error', message: `Le ZIP n’a pas pu être créé : ${(e as Error).message}` })
    }
  }

  const downloadLog = (batch: RenameOp[]) => downloadBlob(renameLogCsv(batch), 'journal-renommage.csv', 'text/csv;charset=utf-8')

  return (
    <div className="space-y-8">
      <Step n={1} title="Les fichiers">
        <div className={cn('grid gap-4', canUseDirectory && 'sm:grid-cols-2')}>
          {canUseDirectory && (
            <div className="space-y-3 rounded-lg border p-4">
              <div>
                <h3 className="font-medium">Renommer directement dans un dossier</h3>
                <p className="text-sm text-muted-foreground">Les fichiers sont renommés sur place. Tu pourras annuler juste après.</p>
              </div>
              <Button variant="outline" onClick={chooseDirectory} disabled={busy}>
                <FolderOpen /> Choisir un dossier
              </Button>
            </div>
          )}
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn('space-y-3 rounded-lg border p-4 transition-colors', dragging && 'border-primary bg-primary/5')}
          >
            <div>
              <h3 className="font-medium">Importer des fichiers</h3>
              <p className="text-sm text-muted-foreground">
                Tu récupères une copie renommée dans un ZIP, les originaux ne changent pas. Tu peux aussi glisser les fichiers ici.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <FilePickerButton label="Ajouter des fichiers" icon={<Upload />} onFiles={addFiles} disabled={busy} />
              <FilePickerButton label="Ajouter un dossier" icon={<FolderUp />} onFiles={addFiles} disabled={busy} directory />
            </div>
          </div>
        </div>
        {!canUseDirectory && (
          <p className="text-sm text-muted-foreground">
            Pour renommer les fichiers directement dans un dossier, ouvre cette page dans Chrome ou Edge sur ordinateur.
          </p>
        )}

        {source && (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>
              {source.kind === 'directory' ? (
                <>
                  Dossier <strong>{source.listing.handle.name}</strong> : {plural(files.length, 'fichier')}
                  {source.listing.reserved.length > 0 && (
                    <span className="text-muted-foreground"> (sous-dossiers et fichiers cachés laissés de côté)</span>
                  )}
                </>
              ) : (
                <>{plural(files.length, 'fichier')} importé{files.length > 1 ? 's' : ''}</>
              )}
            </span>
            <Button variant="ghost" size="sm" onClick={() => (setSource(null), setRun({ status: 'idle' }))} disabled={busy}>
              <Trash2 /> Vider la liste
            </Button>
          </div>
        )}
      </Step>

      {source && files.length > 0 && (
        <>
          <Step n={2} title="Le nouveau nom">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Modèles prêts à l’emploi :</span>
              {PRESETS.map((p) => (
                <Button key={p.label} variant={template === p.template ? 'secondary' : 'outline'} size="sm" onClick={() => setTemplate(p.template)}>
                  {p.label}
                </Button>
              ))}
            </div>

            <TemplateField
              value={template}
              onChange={setTemplate}
              variables={BUILTIN_VARIABLES.map((v) => ({ insert: v.insert, title: v.title }))}
              error={plan.templateError?.message}
            />

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="rename-sort">Ordre de numérotation</Label>
                <select
                  id="rename-sort"
                  value={options.sort}
                  onChange={(e) => setOption('sort', e.target.value as SortOrder)}
                  className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm"
                >
                  {Object.entries(SORT_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rename-start">Premier numéro</Label>
                <Input
                  id="rename-start"
                  type="number"
                  min={0}
                  value={options.start}
                  onChange={(e) => setOption('start', Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rename-search">Dans {'{nom}'}, remplacer</Label>
                <Input id="rename-search" value={options.search} onChange={(e) => setOption('search', e.target.value)} placeholder="ex. IMG_" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rename-replace">par</Label>
                <Input id="rename-replace" value={options.replace} onChange={(e) => setOption('replace', e.target.value)} placeholder="(rien)" />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={options.lowercaseExt} onChange={(e) => setOption('lowercaseExt', e.target.checked)} />
              Mettre l’extension en minuscules (.JPG devient .jpg)
            </label>
          </Step>

          <Step n={3} title="Aperçu">
            {plan.unknownVariables.length > 0 && (
              <Alert variant="destructive">
                <AlertTitle>Variable inconnue</AlertTitle>
                <AlertDescription>
                  {plan.unknownVariables.map((v) => `{${v}}`).join(', ')} n’existe pas. Variables possibles :{' '}
                  {BUILTIN_VARIABLES.map((v) => v.insert.replace(/:.*\}/, '}')).join(', ')}.
                </AlertDescription>
              </Alert>
            )}
            {!plan.templateError && (
              <>
                <p className="text-sm">
                  {plural(plan.changedCount, 'fichier')} à renommer
                  {plan.items.length > plan.changedCount && `, ${plan.items.length - plan.changedCount} inchangé${plan.items.length - plan.changedCount > 1 ? 's' : ''}`}.
                </p>
                <RenameTable items={plan.items} />
              </>
            )}

            <div className="flex flex-wrap items-center gap-3">
              {source.kind === 'directory' ? (
                <Button onClick={() => renameInPlace(ops(), 'Renommage en cours…', false)} disabled={!plan.ready || plan.changedCount === 0 || busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <PenLine />}
                  {busy ? `${run.label} ${run.done}/${run.total}` : `Renommer ${plural(plan.changedCount, 'fichier')}`}
                </Button>
              ) : (
                <Button onClick={downloadZip} disabled={!plan.ready || busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <Download />}
                  {busy ? `${run.label} ${run.done}/${run.total}` : `Télécharger le ZIP (${plural(plan.items.length, 'fichier')})`}
                </Button>
              )}
            </div>

            {run.status === 'renamed' && (
              <Alert>
                <CheckCircle2 />
                <AlertTitle>
                  {run.undone ? 'Renommage annulé' : `${plural(run.ops.length, 'fichier')} renommé${run.ops.length > 1 ? 's' : ''}`}
                </AlertTitle>
                <AlertDescription>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {!run.undone && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => renameInPlace(run.ops.map(({ from, to }) => ({ from: to, to: from })), 'Annulation…', true)}
                      >
                        <Undo2 /> Annuler le renommage
                      </Button>
                    )}
                    <Button variant="outline" size="sm" onClick={() => downloadLog(run.ops)}>
                      <FileDown /> Télécharger le journal (CSV)
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            )}
            {run.status === 'error' && (
              <Alert variant="destructive">
                <AlertTitle>Ça n’a pas marché</AlertTitle>
                <AlertDescription>
                  <p>{run.message}</p>
                  {run.stranded && run.stranded.length > 0 && (
                    <ul className="mt-1 list-disc pl-5">
                      {run.stranded.map((s) => (
                        <li key={s.original}>
                          « {s.current} » devrait s’appeler « {s.original} »
                        </li>
                      ))}
                    </ul>
                  )}
                </AlertDescription>
              </Alert>
            )}
          </Step>
        </>
      )}
    </div>
  )
}

interface FilePickerButtonProps {
  label: string
  icon: ReactNode
  onFiles: (files: FileList | null) => void
  disabled?: boolean
  /** Choisir un dossier entier (sous-dossiers compris). Fonctionne dans tous les navigateurs, mais en lecture seule. */
  directory?: boolean
}

function FilePickerButton({ label, icon, onFiles, disabled, directory }: FilePickerButtonProps) {
  return (
    <Button variant="outline" asChild disabled={disabled}>
      <label className={cn('cursor-pointer', disabled && 'pointer-events-none opacity-50')}>
        {icon}
        {label}
        <input
          type="file"
          multiple
          aria-label={label}
          className="sr-only"
          disabled={disabled}
          // webkitdirectory n'est pas dans les types React, mais tous les navigateurs le comprennent.
          {...(directory ? ({ webkitdirectory: '' } as object) : {})}
          onChange={(e) => {
            onFiles(e.target.files)
            e.target.value = ''
          }}
        />
      </label>
    </Button>
  )
}
