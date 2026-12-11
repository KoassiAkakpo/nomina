import { proxy } from 'comlink'
import { AlertTriangle, Download, FileSpreadsheet, Sheet as SheetIcon, FileText, Loader2, ScanText, Square } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { FileDropZone } from '@/components/FileDropZone'
import { SheetSelect } from '@/components/SheetSelect'
import { Step } from '@/components/Step'
import { ChoiceRow } from '@/components/ChoiceRow'
import { FolderField } from '@/components/FolderField'
import { TemplateField, type TemplateVariable } from '@/components/TemplateField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Sheet } from '@/lib/excel/read'
import { plural } from '@/lib/format'
import { defaultBookmarkLevel, type Bookmark, type BookmarkSplit } from '@/lib/pdf/bookmarks'
import { describePdfError } from '@/lib/pdf/errors'
import { formatPageList } from '@/lib/pdf/match'
import { pagesWithoutText, withRecognizedText } from '@/lib/pdf/ocr'
import { splitExtension } from '@/lib/template'
import { saveFile, saveLabel, saveWorkbook } from '@/platform/files'
import { recognizePages } from '@/platform/ocr'
import { extractBookmarks, extractPageTexts } from '@/platform/pdfjs'
import { pdfWorker } from '@/workers/pdf'
import {
  BOOKMARK_VARIABLES,
  BUILTIN_VARIABLES,
  buildSplitPlan,
  byBookmarks,
  DEFAULT_PAGES_TEMPLATE,
  defaultBookmarkTemplate,
  defaultTemplate,
  everyNPages,
  PAGES_VARIABLES,
  suggestMatchColumns,
  type PageAssignment,
  type SplitPlan,
} from './plan'
import { PlanTable } from './PlanTable'
import { splitSummary } from './summary'
import { useJob } from './useJob'

interface LoadedPdf {
  file: File
  bytes: Uint8Array
  pageCount: number
}

interface LoadedWorkbook {
  file: File
  sheets: Sheet[]
}

/** D'où viennent les fichiers : les lignes d'un Excel, des paquets de N pages, ou les signets du PDF. */
type Source = 'excel' | 'pages' | 'signets'
/** Répartition des pages entre les lignes de l'Excel. */
type Mode = 'egal' | 'texte'

const SOURCES: [Source, string][] = [
  ['excel', 'Un fichier par ligne d’un Excel'],
  ['pages', 'Toutes les N pages'],
  ['signets', 'Un fichier par signet'],
]

const MODES: [Mode, string][] = [
  ['egal', 'À parts égales, dans l’ordre'],
  ['texte', 'D’après le texte des pages'],
]

type Generation = { status: 'idle' } | { status: 'running'; done: number; total: number } | { status: 'error'; message: string }

export function PdfSplitPage() {
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [pdf, setPdf] = useState<LoadedPdf | null>(null)
  const [pdfError, setPdfError] = useState<string>()

  const [workbook, setWorkbook] = useState<LoadedWorkbook | null>(null)
  const [workbookError, setWorkbookError] = useState<string>()
  const [sheetIndex, setSheetIndex] = useState(0)

  const [source, setSource] = useState<Source>('excel')
  const [mode, setMode] = useState<Mode>('egal')
  const [matchColumns, setMatchColumns] = useState<string[]>([])
  const [pagesPerFile, setPagesPerFile] = useState('1')
  const [bookmarkLevel, setBookmarkLevel] = useState<number>()

  // Un modèle par source. Tant qu'on n'y a pas touché, c'est le modèle proposé qui s'applique.
  const [templates, setTemplates] = useState<Partial<Record<Source, string>>>({})
  const [generation, setGeneration] = useState<Generation>({ status: 'idle' })
  const [foldersOn, setFoldersOn] = useState(false)
  // Modèle de dossier : tant qu'on n'y a pas touché, la première colonne (ou le nom du PDF sans Excel).
  const [folderTemplateEdited, setFolderTemplate] = useState<string>()

  // Lectures faites par pdf.js, seulement quand le mode choisi en a besoin, et une fois par PDF.
  const texts = useJob<string[]>()
  const outline = useJob<Bookmark[]>()
  // Reconnaissance du texte des pages scannées (OCR), seulement quand on la demande : c'est lent.
  const ocr = useJob<Map<number, string>>()

  const sheet = workbook?.sheets[sheetIndex]

  const analyse = (target: LoadedPdf, src: Source, m: Mode, force = false) => {
    if (src === 'excel' && m === 'texte' && (force || texts.needed)) {
      texts.start((progress) => extractPageTexts(target.bytes, progress))
    }
    if (src === 'signets' && (force || outline.needed)) outline.start(() => extractBookmarks(target.bytes))
  }

  // Le PDF chargé et le choix courant, toujours à jour. Les états React ne le sont qu'au rendu suivant :
  // un clic juste après la fin du chargement verrait encore « pas de PDF » et ne lancerait rien,
  // et la fin du chargement ne verrait pas un mode choisi pendant ce temps.
  const latest = useRef<{ source: Source; mode: Mode; pdf: LoadedPdf | null }>({ source, mode, pdf: null })

  const chooseSource = (value: Source) => {
    latest.current.source = value
    setSource(value)
    setGeneration({ status: 'idle' })
    if (latest.current.pdf) analyse(latest.current.pdf, value, latest.current.mode)
  }

  const chooseMode = (value: Mode) => {
    latest.current.mode = value
    setMode(value)
    if (latest.current.pdf) analyse(latest.current.pdf, latest.current.source, value)
  }

  const loadPdf = async (file: File) => {
    setPdfFile(file)
    setPdf(null)
    latest.current.pdf = null
    setPdfError(undefined)
    texts.reset()
    ocr.reset()
    outline.reset()
    setBookmarkLevel(undefined)
    setGeneration({ status: 'idle' })
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const pageCount = await pdfWorker().getPageCount(bytes)
      const loaded = { file, bytes, pageCount }
      setPdf(loaded)
      latest.current.pdf = loaded
      analyse(loaded, latest.current.source, latest.current.mode, true)
    } catch (e) {
      setPdfError(describePdfError(e))
    }
  }

  const selectSheet = (sheets: Sheet[], index: number) => {
    setSheetIndex(index)
    setMatchColumns(suggestMatchColumns(sheets[index]?.columns ?? [], sheets[index]?.rows ?? []))
  }

  const loadWorkbook = async (file: File) => {
    setWorkbook(null)
    setWorkbookError(undefined)
    setGeneration({ status: 'idle' })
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

  const pdfName = pdf ? splitExtension(pdf.file.name).base : ''
  const bookmarks = outline.value
  const level = bookmarkLevel ?? (bookmarks ? defaultBookmarkLevel(bookmarks) : 1)

  const fixed = useMemo(() => {
    if (!pdf) return undefined
    if (source === 'pages') return everyNPages(pdfName, pdf.pageCount, Number(pagesPerFile))
    if (source === 'signets' && bookmarks) return byBookmarks(pdfName, pdf.pageCount, bookmarks, level)
    return undefined
  }, [pdf, pdfName, source, pagesPerFile, bookmarks, level])

  const defaults: Record<Source, string> = {
    excel: defaultTemplate(sheet?.columns ?? []),
    pages: DEFAULT_PAGES_TEMPLATE,
    signets: defaultBookmarkTemplate(fixed?.rows.length ?? 0),
  }
  const template = templates[source] ?? defaults[source]
  const folderTemplate = folderTemplateEdited ?? (source === 'excel' && sheet?.columns[0] ? `{${sheet.columns[0]}}` : '{nom}')
  const activeFolder = foldersOn ? folderTemplate : undefined

  const extracted = texts.value
  const recognized = ocr.value
  const pageTexts = useMemo(() => (extracted && recognized ? withRecognizedText(extracted, recognized) : extracted), [extracted, recognized])
  const scannedPages = useMemo(() => (extracted ? pagesWithoutText(extracted) : []), [extracted])

  const recognize = () => {
    const target = latest.current.pdf
    if (!target || scannedPages.length === 0) return
    ocr.start((progress, signal) => recognizePages(target.bytes, scannedPages, progress, signal))
  }
  const plan = useMemo(() => {
    if (source === 'excel') {
      if (!sheet) return undefined
      const assignment: PageAssignment = mode === 'egal' ? { mode } : { mode, columns: matchColumns, pageTexts }
      return buildSplitPlan({ pageCount: pdf?.pageCount, rows: sheet.rows, template, assignment, folderTemplate: activeFolder })
    }
    return fixed && buildSplitPlan({ rows: fixed.rows, template, assignment: fixed.assignment, folderTemplate: activeFolder })
  }, [source, sheet, mode, matchColumns, pageTexts, pdf?.pageCount, template, fixed, activeFolder])

  const toggleColumn = (column: string) =>
    setMatchColumns((cols) => (cols.includes(column) ? cols.filter((c) => c !== column) : [...cols, column]))

  const downloadSummary = async () => {
    if (!plan?.ready) return
    const { rows, columns } = source === 'excel' ? { rows: sheet?.rows ?? [], columns: sheet?.columns ?? [] } : { rows: fixed?.rows ?? [], columns: source === 'signets' ? ['signet'] : [] }
    await saveWorkbook(splitSummary(plan.items, rows, columns, source === 'excel' ? 'Ligne' : 'N°'), `${pdfName} - récapitulatif.xlsx`)
  }

  const generate = async () => {
    if (!pdf || !plan?.ready) return
    const items = plan.items.filter((i) => i.range)
    setGeneration({ status: 'running', done: 0, total: items.length })
    try {
      const zip = await pdfWorker().splitToZip(
        pdf.bytes,
        items.map((i) => i.range!),
        items.map((i) => i.path),
        // Le dernier message du worker peut arriver après la fin : il ne doit pas relancer l'indicateur.
        proxy((done: number, total: number) => setGeneration((g) => (g.status === 'running' ? { status: 'running', done, total } : g))),
      )
      await saveFile(zip as Uint8Array<ArrayBuffer>, `${pdfName} - découpé.zip`, 'application/zip')
      setGeneration({ status: 'idle' })
    } catch (e) {
      setGeneration({ status: 'error', message: describePdfError(e) })
    }
  }

  const variables: { main: TemplateVariable[]; extra: TemplateVariable[] } =
    source === 'excel'
      ? {
          main: (sheet?.columns ?? []).map((c) => ({ insert: `{${c}}`, label: c, title: `Colonne « ${c} »` })),
          extra: BUILTIN_VARIABLES.map((v) => ({ insert: v.example, title: v.label })),
        }
      : {
          main: (source === 'signets' ? BOOKMARK_VARIABLES : PAGES_VARIABLES).map((v) => ({ insert: v.example, title: v.label })),
          extra: [],
        }

  return (
    <div className="space-y-8">
      <Step n={1} title="Les fichiers">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Découper</legend>
          <ChoiceRow name="source" options={SOURCES} value={source} onChange={chooseSource} />
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <FileDropZone
            label="Fichier PDF"
            extensions={['.pdf']}
            icon={FileText}
            file={pdfFile}
            busy={Boolean(pdfFile && !pdf && !pdfError)}
            detail={pdf && plural(pdf.pageCount, 'page')}
            error={pdfError}
            onFile={loadPdf}
          />
          {source === 'excel' && (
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
          )}
          {source === 'pages' && (
            <div className="space-y-2">
              <Label htmlFor="pages-per-file">Pages par fichier</Label>
              <Input
                id="pages-per-file"
                type="number"
                min={1}
                step={1}
                value={pagesPerFile}
                onChange={(e) => setPagesPerFile(e.target.value)}
                className="w-28"
              />
              <p className="text-sm text-muted-foreground">
                Avec 2, les pages 1-2 vont dans le premier fichier, 3-4 dans le deuxième, etc. Le dernier fichier peut en avoir moins.
              </p>
            </div>
          )}
          {source === 'signets' && (
            <BookmarkOptions job={outline.state} bookmarks={bookmarks} level={level} onLevel={setBookmarkLevel} />
          )}
        </div>

        {source === 'excel' && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Répartition des pages</legend>
            <ChoiceRow name="mode" options={MODES} value={mode} onChange={chooseMode} />
            <p className="text-sm text-muted-foreground">
              {mode === 'egal'
                ? 'Chaque ligne de l’Excel correspond à un fichier. Avec 30 pages et 10 lignes, la ligne 1 reçoit les pages 1 à 3, la ligne 2 les pages 4 à 6, etc.'
                : 'Chaque page va à la ligne dont les valeurs apparaissent dans son texte (le nom imprimé sur une attestation, un matricule…). Une page où rien n’est reconnu rejoint le fichier précédent. Le PDF peut être dans le désordre, et une page en trop ou en moins ne décale rien.'}
            </p>
          </fieldset>
        )}

        {source === 'excel' && mode === 'texte' && sheet && (
          <div className="space-y-2">
            <p className="text-sm font-medium" id="match-columns">
              Colonnes à chercher dans les pages
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby="match-columns">
              {sheet.columns.map((c) => (
                <Button
                  key={c}
                  type="button"
                  size="sm"
                  variant={matchColumns.includes(c) ? 'default' : 'outline'}
                  aria-pressed={matchColumns.includes(c)}
                  onClick={() => toggleColumn(c)}
                >
                  {c}
                </Button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              Une page est reconnue quand toutes les valeurs choisies y figurent, en mots entiers, sans tenir compte des majuscules
              ni des accents. Si deux personnes ont le même nom, ajoute le prénom ou un matricule.
            </p>
          </div>
        )}
      </Step>

      {plan && (
        <>
          <Step n={2} title="Le nom des fichiers">
            <TemplateField
              value={template}
              onChange={(v) => setTemplates((t) => ({ ...t, [source]: v }))}
              storageKey={`decoupe-${source}`}
              variables={variables.main}
              extraVariables={variables.extra}
              error={plan.templateError?.message}
            />
            <FolderField
              enabled={foldersOn}
              onToggle={setFoldersOn}
              value={folderTemplate}
              onChange={setFolderTemplate}
              storageKey="dossiers-decoupe"
              variables={variables.main}
              extraVariables={variables.extra}
              error={plan.folderError?.message}
            />
          </Step>

          <Step n={3} title="Aperçu">
            {source === 'excel' && mode === 'texte' && scannedPages.length > 0 && (
              <OcrPanel
                job={ocr.state}
                pages={scannedPages}
                allPages={scannedPages.length === extracted?.length}
                onStart={recognize}
                onStop={ocr.reset}
              />
            )}
            {plan.pagesError && (
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertTitle>{source === 'excel' ? 'Les pages ne correspondent pas aux lignes' : 'Découpe impossible'}</AlertTitle>
                <AlertDescription>
                  {plan.pagesError}
                  {source === 'excel' &&
                    mode === 'egal' &&
                    ' Vérifie qu’il n’y a pas de ligne en trop dans l’Excel (total, ligne de notes…) ou de page en trop dans le PDF (page de garde…). Tu peux aussi répartir les pages d’après leur texte.'}
                </AlertDescription>
              </Alert>
            )}
            {plan.unknownVariables.length > 0 && (
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertTitle>Variable inconnue</AlertTitle>
                <AlertDescription>
                  {plan.unknownVariables.map((v) => `{${v}}`).join(', ')}{' '}
                  {source === 'excel' ? 'ne correspond à aucune colonne de la feuille.' : 'n’est pas une variable de ce mode de découpe.'}
                </AlertDescription>
              </Alert>
            )}
            {source === 'excel' && mode === 'texte' && texts.state.status === 'running' && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Lecture du texte des pages… {texts.state.done}/{texts.state.total}
              </p>
            )}
            {source === 'excel' && mode === 'texte' && texts.state.status === 'error' && (
              <p role="alert" className="text-sm text-destructive">
                Impossible de lire le texte du PDF : {texts.state.message}
              </p>
            )}
            {source === 'excel' && plan.match && !plan.pagesError && <MatchSummary plan={plan} />}
            {source === 'excel' && plan.pagesPerFile !== undefined && (
              <p className="text-sm">
                {plural(plan.items.length, 'fichier')} de {plural(plan.pagesPerFile, 'page')}.
              </p>
            )}
            {source === 'pages' && !plan.pagesError && <ChunkSummary plan={plan} />}
            {source === 'signets' && fixed?.split && !plan.pagesError && <BookmarkSummary plan={plan} split={fixed.split} />}
            {!plan.templateError && <PlanTable items={plan.items} numberLabel={source === 'excel' ? 'Ligne' : 'N°'} />}

            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={generate} disabled={!plan.ready || !pdf || generation.status === 'running'}>
                {generation.status === 'running' ? <Loader2 className="animate-spin" /> : <Download />}
                {generation.status === 'running'
                  ? `Découpe en cours… ${generation.done}/${generation.total}`
                  : saveLabel(`Télécharger le ZIP (${plural(plan.ready ? plan.fileCount : plan.items.length, 'fichier')})`)}
              </Button>
              <Button variant="outline" onClick={() => void downloadSummary()} disabled={!plan.ready} title="La liste des fichiers produits, avec leurs pages et les colonnes de l’Excel, pour vérifier ou garder une trace">
                <SheetIcon />
                {saveLabel('Récapitulatif (Excel)')}
              </Button>
              {!pdf && <span className="text-sm text-muted-foreground">Ajoute le PDF pour lancer la découpe.</span>}
            </div>
            {generation.status === 'error' && (
              <p role="alert" className="text-sm text-destructive">La découpe a échoué : {generation.message}</p>
            )}
          </Step>
        </>
      )}
    </div>
  )
}

function BookmarkOptions({
  job,
  bookmarks,
  level,
  onLevel,
}: {
  job: ReturnType<typeof useJob<Bookmark[]>>['state']
  bookmarks?: Bookmark[]
  level: number
  onLevel: (level: number) => void
}) {
  if (job.status === 'running') {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Lecture des signets…
      </p>
    )
  }
  if (job.status === 'error') {
    return <p role="alert" className="text-sm text-destructive">Impossible de lire les signets : {job.message}</p>
  }
  if (!bookmarks) {
    return (
      <p className="text-sm text-muted-foreground">
        Chaque signet du PDF (le sommaire cliquable) donne un fichier, de sa page jusqu’au signet suivant.
      </p>
    )
  }
  const deepest = Math.max(1, ...bookmarks.map((b) => b.level))
  return (
    <div className="space-y-2 text-sm">
      <p>{plural(bookmarks.length, 'signet')} dans ce PDF.</p>
      {deepest > 1 && (
        <div className="flex items-center gap-2">
          <Label htmlFor="bookmark-level">Signets pris en compte</Label>
          <select
            id="bookmark-level"
            value={level}
            onChange={(e) => onLevel(Number(e.target.value))}
            className="h-8 rounded-md border border-input bg-transparent px-2"
          >
            {Array.from({ length: deepest }, (_, i) => i + 1).map((l) => (
              <option key={l} value={l}>
                {l === 1 ? 'Principaux seulement' : `Jusqu’au niveau ${l}`} ({bookmarks.filter((b) => b.level <= l).length})
              </option>
            ))}
          </select>
        </div>
      )}
      <p className="text-muted-foreground">Chaque signet donne un fichier, de sa page jusqu’au signet suivant.</p>
    </div>
  )
}

function OcrPanel({
  job,
  pages,
  allPages,
  onStart,
  onStop,
}: {
  job: ReturnType<typeof useJob<Map<number, string>>>['state']
  pages: number[]
  allPages: boolean
  onStart: () => void
  onStop: () => void
}) {
  if (job.status === 'running') {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        {job.total === 0
          ? 'Chargement de la reconnaissance de texte…'
          : `Reconnaissance du texte… ${job.done}/${plural(job.total, 'page')}`}
        <Button variant="outline" size="sm" onClick={onStop}>
          <Square /> Arrêter
        </Button>
      </div>
    )
  }
  if (job.status === 'done') {
    const found = [...job.value.values()].filter((t) => t.trim()).length
    return (
      <p className="text-sm text-muted-foreground">
        {found === 0
          ? 'La reconnaissance n’a trouvé aucun texte dans les pages scannées.'
          : `Texte reconnu sur ${plural(found, 'page')} scannée${found > 1 ? 's' : ''}. Une lettre mal lue peut empêcher de trouver un nom : vérifie l’aperçu.`}
      </p>
    )
  }
  return (
    <Alert>
      <ScanText />
      <AlertTitle>{allPages ? 'Ce PDF est un scan' : `${plural(pages.length, 'page')} sans texte`}</AlertTitle>
      <AlertDescription>
        <p>
          {allPages
            ? 'Ses pages sont des images : il faut d’abord reconnaître le texte qu’elles contiennent.'
            : pages.length === 1
              ? `La page ${pages[0]} est une image (un scan ?) ou une page blanche. Son texte peut être reconnu.`
              : `Les pages ${formatPageList(pages)} sont des images (des scans ?) ou des pages blanches. Leur texte peut être reconnu.`}{' '}
          Tout se passe sur cet ordinateur, compte quelques secondes par page. La première fois, le moteur de
          reconnaissance (environ 5 Mo) est téléchargé depuis Nomina, puis gardé pour le hors ligne.
        </p>
        {job.status === 'error' && <p className="text-destructive">La reconnaissance a échoué : {job.message}</p>}
        <Button size="sm" className="mt-2" onClick={onStart}>
          <ScanText /> Reconnaître le texte ({plural(pages.length, 'page')})
        </Button>
      </AlertDescription>
    </Alert>
  )
}

function ChunkSummary({ plan }: { plan: SplitPlan }) {
  const sizes = plan.items.map((i) => (i.range ? i.range.end - i.range.start + 1 : 0))
  if (sizes.length === 0) return null
  const last = sizes[sizes.length - 1]
  return (
    <p className="text-sm">
      {plural(plan.items.length, 'fichier')} de {plural(sizes[0], 'page')}
      {sizes.length > 1 && last !== sizes[0] ? `, le dernier en a ${last}.` : '.'}
    </p>
  )
}

function BookmarkSummary({ plan, split }: { plan: SplitPlan; split: BookmarkSplit }) {
  const lead = split.leadingPages
  return (
    <div className="space-y-2">
      <p className="text-sm">{plural(plan.fileCount, 'fichier')}.</p>
      {(lead || split.skipped.length > 0) && (
        <Alert>
          <AlertTriangle />
          <AlertTitle>À vérifier</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {lead && (
                <li>
                  {lead.start === lead.end ? `La page ${lead.start} est mise de côté` : `Les pages ${lead.start} à ${lead.end} sont mises de côté`}{' '}
                  : elles viennent avant le premier signet.
                </li>
              )}
              {split.skipped.length > 0 && (
                <li>
                  Sur la même page qu’un autre signet, donc sans fichier à eux :{' '}
                  {split.skipped.map((b) => `« ${b.title} » (page ${b.page})`).join(', ')}.
                </li>
              )}
            </ul>
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
}

function MatchSummary({ plan }: { plan: SplitPlan }) {
  const match = plan.match!
  const missing = plan.items.filter((i) => i.notFound).map((i) => i.n)
  const blank = new Set(match.blankRows)
  const notSearched = missing.filter((n) => blank.has(n))
  const notFound = missing.filter((n) => !blank.has(n))
  return (
    <div className="space-y-2">
      <p className="text-sm">
        {plural(plan.fileCount, 'fichier')} sur {plural(plan.items.length, 'ligne')}.
      </p>
      {(notFound.length > 0 || notSearched.length > 0 || match.leadingPages) && (
        <Alert>
          <AlertTriangle />
          <AlertTitle>À vérifier</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {notFound.length > 0 && (
                <li>
                  {notFound.length === 1 ? 'Ligne introuvable' : 'Lignes introuvables'} dans le PDF : {formatPageList(notFound)}. Aucun
                  fichier ne sera créé pour {notFound.length === 1 ? 'elle' : 'elles'}.
                </li>
              )}
              {notSearched.length > 0 && (
                <li>
                  {notSearched.length === 1 ? 'Ligne' : 'Lignes'} sans valeur dans les colonnes cherchées : {formatPageList(notSearched)}.
                </li>
              )}
              {match.leadingPages && (
                <li>
                  {match.leadingPages.start === match.leadingPages.end
                    ? `La page ${match.leadingPages.start} est mise de côté`
                    : `Les pages ${match.leadingPages.start} à ${match.leadingPages.end} sont mises de côté`}{' '}
                  : elles viennent avant la première page reconnue.
                </li>
              )}
            </ul>
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
}
