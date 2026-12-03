import {
  AlertTriangle,
  Sheet as SheetIcon,
  CheckCircle2,
  CopyX,
  Download,
  FileDown,
  FileSpreadsheet,
  FolderOpen,
  FolderUp,
  History,
  Loader2,
  PenLine,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react'
import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { ChoiceRow } from '@/components/ChoiceRow'
import { FileDropZone } from '@/components/FileDropZone'
import { FolderField } from '@/components/FolderField'
import { SheetSelect } from '@/components/SheetSelect'
import { Step } from '@/components/Step'
import { TemplateField } from '@/components/TemplateField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Sheet } from '@/lib/excel/read'
import { plural } from '@/lib/format'
import { isPhotoFile, type PhotoInfo } from '@/lib/photo'
import { applyRenames, RenameError, type RenameOp } from '@/lib/rename/apply'
import { renameLogCsv } from '@/lib/rename/log'
import { isIgnoredFile, type ExistingEntry } from '@/lib/template'
import { cn } from '@/lib/utils'
import { zipLazy } from '@/lib/zip'
import { downloadBlob, downloadWorkbook } from '@/platform/download'
import {
  directoryTarget,
  listDirectory,
  pickDirectory,
  removeEmptyFolders,
  supportsDirectoryAccess,
  type DirectoryListing,
} from '@/platform/fs-access'
import { BUILTIN_VARIABLES, buildRenamePlan, DEFAULT_OPTIONS, FOLDER_PRESETS, PRESETS, type RenameOptions, type SortOrder } from './plan'
import { defaultExcelTemplate, guessKeyColumn } from './excel'
import { renameSummary } from './summary'
import { RenameTable } from './RenameTable'
import { DuplicatesPanel } from './DuplicatesPanel'
import { UndoFromLog } from './UndoFromLog'

type Source = { kind: 'directory'; listing: DirectoryListing } | { kind: 'files'; files: File[] }

type Run =
  | { status: 'idle' }
  | { status: 'running'; label: string; done: number; total: number }
  | { status: 'renamed'; ops: RenameOp[]; undone: boolean; newFolders: string[] }
  | { status: 'error'; message: string; stranded?: { original: string; current: string }[] }

// Références stables, pour ne pas recalculer l'aperçu à chaque rendu.
const NO_FILES: File[] = []
const NO_ENTRIES: ExistingEntry[] = []
const NO_PHOTOS: (PhotoInfo | null | undefined)[] = []
/** Nombre de photos lues avant de mettre à jour l'aperçu. */
const PHOTO_BATCH = 25

const SORT_LABELS: Record<SortOrder, string> = { nom: 'Nom', date: 'Date de modification', prise: 'Date de prise de vue', ajout: 'Ordre d’ajout' }

/** Comment on choisit les nouveaux noms : un modèle commun, ou une ligne d'Excel par fichier. */
type Naming = 'modele' | 'excel'

interface LoadedWorkbook {
  file: File
  sheets: Sheet[]
}

/** Lignes de l'Excel listées dans l'aperçu avant de résumer par « et N autres ». */
const LIST_LIMIT = 5

export function BatchRenamePage() {
  const canUseDirectory = supportsDirectoryAccess()
  const [source, setSource] = useState<Source | null>(null)
  const [template, setTemplate] = useState<string>(PRESETS[0].template)
  const [options, setOptions] = useState<RenameOptions>(DEFAULT_OPTIONS)
  const [run, setRun] = useState<Run>({ status: 'idle' })
  const [dragging, setDragging] = useState(false)
  // Un outil à la place des étapes du renommage : annuler un ancien renommage, ou chercher les doublons.
  const [panel, setPanel] = useState<'annuler' | 'doublons' | null>(null)
  const [panelBusy, setPanelBusy] = useState(false)
  // Métadonnées des photos (date de prise de vue, appareil), lues dès l'ajout des fichiers.
  const [photoInfos, setPhotoInfos] = useState<Map<File, PhotoInfo | null>>(() => new Map())
  const photoRequested = useRef(new WeakSet<File>())

  const [naming, setNaming] = useState<Naming>('modele')
  const [workbook, setWorkbook] = useState<LoadedWorkbook | null>(null)
  const [workbookError, setWorkbookError] = useState<string>()
  const [sheetIndex, setSheetIndex] = useState(0)
  const [keyColumn, setKeyColumn] = useState<string>()
  const [excelTemplate, setExcelTemplate] = useState('')
  const [excelTemplateTouched, setExcelTemplateTouched] = useState(false)
  const [foldersOn, setFoldersOn] = useState(false)
  const [folderTemplate, setFolderTemplate] = useState<string>(FOLDER_PRESETS[0].template)

  const files = source?.kind === 'directory' ? source.listing.files : (source?.files ?? NO_FILES)
  const photos = useMemo(
    () => (files.some((f) => isPhotoFile(f.name)) ? files.map((f) => (isPhotoFile(f.name) ? photoInfos.get(f) : null)) : NO_PHOTOS),
    [files, photoInfos],
  )
  const photoCount = files.filter((f) => isPhotoFile(f.name)).length
  const photosPending = photos.filter((p) => p === undefined).length
  const existing = source?.kind === 'directory' ? source.listing.existing : NO_ENTRIES
  const sheet = workbook?.sheets[sheetIndex]
  const excel = useMemo(
    () => (naming === 'excel' && sheet && keyColumn ? { rows: sheet.rows, keyColumn } : undefined),
    [naming, sheet, keyColumn],
  )
  const activeTemplate = naming === 'excel' ? excelTemplate : template
  const plan = useMemo(
    () => buildRenamePlan({ files, template: activeTemplate, options, existing, excel, photos, folderTemplate: foldersOn ? folderTemplate : undefined }),
    [files, activeTemplate, options, existing, excel, photos, foldersOn, folderTemplate],
  )
  // Fichiers dont le nom ou le dossier voulait la date de prise de vue, mais qui n'en ont pas.
  const withoutShotDate = plan.items.filter((i) => i.empty.some((e) => e.toLowerCase() === 'dateprise')).length
  // En mode Excel, l'aperçu attend le fichier Excel.
  const showPlan = naming === 'modele' || Boolean(excel)
  const busy = run.status === 'running' || panelBusy

  const setOption = <K extends keyof RenameOptions>(key: K, value: RenameOptions[K]) => setOptions((o) => ({ ...o, [key]: value }))

  /** Lit les métadonnées des nouvelles photos, une à la fois (exifr n'en lit que le début). */
  const readPhotos = async (list: File[]) => {
    const todo = list.filter((f) => isPhotoFile(f.name) && !photoRequested.current.has(f))
    if (todo.length === 0) return
    todo.forEach((f) => photoRequested.current.add(f))
    const { readPhotoInfo } = await import('@/platform/exif')
    let batch = new Map<File, PhotoInfo | null>()
    const flush = () => {
      const done = batch
      batch = new Map()
      setPhotoInfos((m) => new Map([...m, ...done]))
    }
    for (const file of todo) {
      batch.set(file, await readPhotoInfo(file))
      if (batch.size >= PHOTO_BATCH) flush()
    }
    flush()
  }

  const chooseDirectory = async () => {
    try {
      const listing = await pickDirectory()
      if (!listing) return
      setSource({ kind: 'directory', listing })
      void readPhotos(listing.files)
      setPanel(null)
      setRun({ status: 'idle' })
    } catch (e) {
      setRun({ status: 'error', message: `Impossible d’ouvrir le dossier : ${(e as Error).message}` })
    }
  }

  const addFiles = (list: FileList | null) => {
    const added = Array.from(list ?? []).filter((f) => !isIgnoredFile(f.name))
    if (added.length === 0) return
    setSource((s) => ({ kind: 'files', files: [...(s?.kind === 'files' ? s.files : []), ...added] }))
    void readPhotos(added)
    setPanel(null)
    setRun({ status: 'idle' })
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    addFiles(e.dataTransfer.files)
  }

  const selectSheet = (sheets: Sheet[], index: number) => {
    const chosen = sheets[index]
    setSheetIndex(index)
    const key = guessKeyColumn(chosen?.columns ?? [], chosen?.rows ?? [], files.map((f) => f.name))
    setKeyColumn(key)
    if (!excelTemplateTouched) setExcelTemplate(defaultExcelTemplate(chosen?.columns ?? [], key))
  }

  const loadWorkbook = async (file: File) => {
    setWorkbook(null)
    setWorkbookError(undefined)
    setRun({ status: 'idle' })
    try {
      // SheetJS pèse ~400 ko : on ne le charge qu'au premier fichier Excel.
      const { readWorkbook } = await import('@/lib/excel/read')
      const sheets = readWorkbook(await file.arrayBuffer())
      const firstWithRows = Math.max(0, sheets.findIndex((s) => s.rows.length > 0))
      if (!sheets[firstWithRows]?.rows.length) throw new Error('Ce fichier ne contient aucune ligne de données.')
      setWorkbook({ file, sheets })
      selectSheet(sheets, firstWithRows)
    } catch (e) {
      setWorkbook({ file, sheets: [] })
      setWorkbookError(e instanceof Error ? e.message : String(e))
    }
  }

  const ops = (): RenameOp[] => plan.items.map((i) => ({ from: i.oldName, to: i.newPath }))

  /**
   * `newFolders` : dossiers créés par ce renommage (ou par celui qu'on annule). Ils sont supprimés
   * s'ils restent vides, après une annulation ou un échec.
   */
  const renameInPlace = async (batch: RenameOp[], label: string, undo: boolean, newFolders: string[]) => {
    if (source?.kind !== 'directory') return
    const { handle } = source.listing
    setRun({ status: 'running', label, done: 0, total: batch.length * 2 })
    try {
      const applied = await applyRenames(directoryTarget(handle), batch, {
        onProgress: (done, total) => setRun({ status: 'running', label, done, total }),
      })
      if (undo) await removeEmptyFolders(handle, newFolders)
      setRun({ status: 'renamed', ops: undo ? batch.map(({ from, to }) => ({ from: to, to: from })) : applied, undone: undo, newFolders })
    } catch (e) {
      await removeEmptyFolders(handle, newFolders)
      setRun(
        e instanceof RenameError
          ? { status: 'error', message: e.message, stranded: e.stranded }
          : { status: 'error', message: (e as Error).message },
      )
    }
    // Relit le dossier dans tous les cas, pour que la liste reflète l'état réel.
    await reload(handle)
  }

  const reload = async (handle: FileSystemDirectoryHandle) => {
    try {
      const listing = await listDirectory(handle)
      setSource({ kind: 'directory', listing })
      void readPhotos(listing.files)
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
        plan.items.map((item) => ({ name: item.newPath, read: async () => new Uint8Array(await files[item.index].arrayBuffer()) })),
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
                <p className="text-sm text-muted-foreground">
                  Les fichiers sont renommés sur place. Tu pourras annuler juste après, ou plus tard avec le journal CSV.
                </p>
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
                  {source.listing.existing.length > 0 && (
                    <span className="text-muted-foreground"> (sous-dossiers et fichiers cachés laissés de côté)</span>
                  )}
                </>
              ) : (
                <>{plural(files.length, 'fichier')} importé{files.length > 1 ? 's' : ''}</>
              )}
            </span>
            <Button variant="ghost" size="sm" onClick={() => (setSource(null), setRun({ status: 'idle' }), setPanel(null))} disabled={busy}>
              <Trash2 /> Vider la liste
            </Button>
            {panel ? (
              <Button variant="outline" size="sm" onClick={() => setPanel(null)} disabled={busy}>
                <PenLine /> Revenir au renommage
              </Button>
            ) : (
              <>
                {files.length > 1 && (
                  <Button variant="outline" size="sm" onClick={() => (setPanel('doublons'), setRun({ status: 'idle' }))} disabled={busy}>
                    <CopyX /> Chercher les doublons
                  </Button>
                )}
                {source.kind === 'directory' && (
                  <Button variant="outline" size="sm" onClick={() => (setPanel('annuler'), setRun({ status: 'idle' }))} disabled={busy}>
                    <History /> Annuler un renommage précédent
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </Step>

      {source?.kind === 'directory' && panel === 'annuler' && (
        <UndoFromLog listing={source.listing} onChanged={() => reload(source.listing.handle)} onBusy={setPanelBusy} />
      )}
      {source && panel === 'doublons' && (
        <DuplicatesPanel
          files={files}
          listing={source.kind === 'directory' ? source.listing : undefined}
          onRemove={(indices) => {
            const removed = new Set(indices)
            setSource((s) => (s?.kind === 'files' ? { kind: 'files', files: s.files.filter((_, i) => !removed.has(i)) } : s))
          }}
          onChanged={async () => {
            if (source.kind === 'directory') await reload(source.listing.handle)
          }}
          onBusy={setPanelBusy}
        />
      )}

      {source && files.length > 0 && !panel && (
        <>
          <Step n={2} title="Le nouveau nom">
            <fieldset className="space-y-2">
              <legend className="sr-only">Comment choisir les nouveaux noms</legend>
              <ChoiceRow
                name="naming"
                options={[
                  ['modele', 'Avec un modèle'],
                  ['excel', 'D’après un fichier Excel'],
                ]}
                value={naming}
                onChange={setNaming}
              />
            </fieldset>

            {naming === 'modele' ? (
              <>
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
                  storageKey="renommage"
                  variables={BUILTIN_VARIABLES.map((v) => ({ insert: v.insert, title: v.title }))}
                  error={plan.templateError?.message}
                />
              </>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  Une ligne par fichier : une colonne avec le nom actuel (avec ou sans l’extension), et une ou plusieurs colonnes pour
                  construire le nouveau nom. Les fichiers absents de l’Excel gardent leur nom.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <FileDropZone
                      label="Fichier Excel"
                      extensions={['.xlsx', '.xls', '.ods', '.csv']}
                      icon={FileSpreadsheet}
                      file={workbook?.file}
                      detail={sheet && `${plural(sheet.rows.length, 'ligne')}, ${plural(sheet.columns.length, 'colonne')}`}
                      error={workbookError}
                      onFile={loadWorkbook}
                    />
                    {workbook && <SheetSelect sheets={workbook.sheets} value={sheetIndex} onChange={(i) => selectSheet(workbook.sheets, i)} />}
                  </div>
                  {sheet && (
                    <div className="space-y-1.5">
                      <Label htmlFor="rename-key">Colonne qui contient le nom actuel</Label>
                      <select
                        id="rename-key"
                        value={keyColumn ?? ''}
                        onChange={(e) => setKeyColumn(e.target.value)}
                        className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm"
                      >
                        {sheet.columns.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
                {sheet && (
                  <TemplateField
                    value={excelTemplate}
                    onChange={(v) => {
                      setExcelTemplate(v)
                      setExcelTemplateTouched(true)
                    }}
                    storageKey="renommage-excel"
                    variables={sheet.columns.map((c) => ({ insert: `{${c}}`, label: c, title: `Colonne « ${c} »` }))}
                    extraVariables={BUILTIN_VARIABLES.map((v) => ({ insert: v.insert, title: v.title }))}
                    error={plan.templateError?.message}
                  />
                )}
              </>
            )}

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

            <FolderField
              enabled={foldersOn}
              onToggle={setFoldersOn}
              value={folderTemplate}
              onChange={setFolderTemplate}
              presets={FOLDER_PRESETS}
              storageKey="dossiers-renommage"
              variables={
                naming === 'excel' && sheet
                  ? sheet.columns.map((c) => ({ insert: `{${c}}`, label: c, title: `Colonne « ${c} »` }))
                  : BUILTIN_VARIABLES.map((v) => ({ insert: v.insert, title: v.title }))
              }
              extraVariables={naming === 'excel' && sheet ? BUILTIN_VARIABLES.map((v) => ({ insert: v.insert, title: v.title })) : undefined}
              error={plan.folderError?.message}
            />
          </Step>

          {showPlan && (
          <Step n={3} title="Aperçu">
            {plan.unknownVariables.length > 0 && (
              <Alert variant="destructive">
                <AlertTitle>Variable inconnue</AlertTitle>
                <AlertDescription>
                  {plan.unknownVariables.map((v) => `{${v}}`).join(', ')} n’existe pas.{' '}
                  {naming === 'excel' ? 'Ce n’est ni une colonne de la feuille ni une variable intégrée' : 'Variables possibles'} :{' '}
                  {BUILTIN_VARIABLES.map((v) => v.insert.replace(/:.*\}/, '}')).join(', ')}.
                </AlertDescription>
              </Alert>
            )}
            {plan.excel && <ExcelSummary excel={plan.excel} total={plan.items.length} />}
            {plan.waitingForPhotos && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Lecture des photos… {photoCount - photosPending}/{photoCount}
              </p>
            )}
            {!plan.waitingForPhotos && withoutShotDate > 0 && (
              <Alert>
                <AlertTriangle />
                <AlertTitle>
                  {plural(withoutShotDate, 'fichier')} sans date de prise de vue
                </AlertTitle>
                <AlertDescription>
                  Ce ne sont pas des photos, ou leurs informations ont été effacées (capture d’écran, photo envoyée par une messagerie,
                  retouchée…). La date est vide dans leur nom. Tu peux utiliser <code>{'{datefichier}'}</code> à la place.
                </AlertDescription>
              </Alert>
            )}
            {plan.folderConflicts.length > 0 && (
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertTitle>Un fichier porte déjà le nom d’un dossier</AlertTitle>
                <AlertDescription>
                  {plan.folderConflicts.map((c) => `« ${c} »`).join(', ')} : impossible de créer un dossier de ce nom au même endroit.
                  Change le modèle de dossier, ou renomme ce fichier.
                </AlertDescription>
              </Alert>
            )}
            {!plan.templateError && (
              <>
                <p className="text-sm">
                  {plural(plan.changedCount, 'fichier')} à renommer
                  {plan.items.length > plan.changedCount && `, ${plan.items.length - plan.changedCount} inchangé${plan.items.length - plan.changedCount > 1 ? 's' : ''}`}
                  {plan.newFolders.length > 0 && `, ${plural(plan.newFolders.length, 'dossier')} à créer`}.
                </p>
                <RenameTable items={plan.items} />
              </>
            )}

            <div className="flex flex-wrap items-center gap-3">
              {source.kind === 'directory' ? (
                <Button onClick={() => renameInPlace(ops(), 'Renommage en cours…', false, plan.newFolders)} disabled={!plan.ready || plan.changedCount === 0 || busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <PenLine />}
                  {run.status === 'running' ? `${run.label} ${run.done}/${run.total}` : `Renommer ${plural(plan.changedCount, 'fichier')}`}
                </Button>
              ) : (
                <Button onClick={downloadZip} disabled={!plan.ready || busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <Download />}
                  {run.status === 'running' ? `${run.label} ${run.done}/${run.total}` : `Télécharger le ZIP (${plural(plan.items.length, 'fichier')})`}
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => void downloadWorkbook(renameSummary(plan.items), 'récapitulatif du renommage.xlsx')}
                disabled={!plan.ready}
                title="Anciens et nouveaux noms dans un fichier Excel, pour vérifier ou garder une trace"
              >
                <SheetIcon />
                Récapitulatif (Excel)
              </Button>
            </div>

          </Step>
          )}
        </>
      )}

      {/* Hors des étapes : quand tous les fichiers ont été rangés dans des sous-dossiers, la liste est vide mais on doit pouvoir annuler. */}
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
                  onClick={() => renameInPlace(run.ops.map(({ from, to }) => ({ from: to, to: from })), 'Annulation…', true, run.newFolders)}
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
    </div>
  )
}

function ExcelSummary({ excel, total }: { excel: NonNullable<ReturnType<typeof buildRenamePlan>['excel']>; total: number }) {
  const missing = total - excel.matchedCount
  const unused = excel.unusedRows
  return (
    <>
      {excel.duplicates.length > 0 && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>Un même nom sur plusieurs lignes</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {excel.duplicates.map((d) => (
                <li key={d.name}>
                  « {d.name} » : lignes {d.rows.join(', ')}
                </li>
              ))}
            </ul>
            Impossible de savoir quel nouveau nom donner. Garde une seule ligne par fichier.
          </AlertDescription>
        </Alert>
      )}
      {excel.matchedCount === 0 && excel.duplicates.length === 0 && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>Aucun fichier trouvé dans l’Excel</AlertTitle>
          <AlertDescription>Vérifie la colonne qui contient le nom actuel.</AlertDescription>
        </Alert>
      )}
      {excel.matchedCount > 0 && (missing > 0 || unused.length > 0) && (
        <Alert>
          <AlertTriangle />
          <AlertTitle>À vérifier</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {missing > 0 && (
                <li>
                  {plural(missing, 'fichier')} absent{missing > 1 ? 's' : ''} de l’Excel : {missing > 1 ? 'ils gardent leur nom' : 'il garde son nom'}.
                </li>
              )}
              {unused.length > 0 && (
                <li>
                  {unused.length > 1 ? `${unused.length} lignes de l’Excel ne correspondent` : 'Une ligne de l’Excel ne correspond'} à
                  aucun fichier : {unused.slice(0, LIST_LIMIT).map((u) => `« ${u.name} » (ligne ${u.row})`).join(', ')}
                  {unused.length > LIST_LIMIT && ` et ${unused.length - LIST_LIMIT} autres`}.
                </li>
              )}
            </ul>
          </AlertDescription>
        </Alert>
      )}
    </>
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
