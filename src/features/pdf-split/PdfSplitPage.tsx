import { proxy } from 'comlink'
import { AlertTriangle, Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { FileDropZone } from '@/components/FileDropZone'
import { Step } from '@/components/Step'
import { TemplateField } from '@/components/TemplateField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import type { Sheet } from '@/lib/excel/read'
import { plural } from '@/lib/format'
import { describePdfError } from '@/lib/pdf/errors'
import { formatPageList } from '@/lib/pdf/match'
import { splitExtension } from '@/lib/template'
import { downloadBlob } from '@/platform/download'
import { extractPageTexts } from '@/platform/pdf-text'
import { pdfWorker } from '@/workers/pdf'
import { BUILTIN_VARIABLES, buildSplitPlan, defaultTemplate, suggestMatchColumns, type PageAssignment } from './plan'
import { PlanTable } from './PlanTable'

interface LoadedPdf {
  file: File
  bytes: Uint8Array
  pageCount: number
}

interface LoadedWorkbook {
  file: File
  sheets: Sheet[]
}

type Mode = PageAssignment['mode']

/** Texte des pages, extrait à la demande en mode texte. */
type PageTexts =
  | { status: 'idle' }
  | { status: 'running'; done: number; total: number }
  | { status: 'done'; texts: string[] }
  | { status: 'error'; message: string }

type Generation = { status: 'idle' } | { status: 'running'; done: number; total: number } | { status: 'error'; message: string }

export function PdfSplitPage() {
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [pdf, setPdf] = useState<LoadedPdf | null>(null)
  const [pdfError, setPdfError] = useState<string>()

  const [workbook, setWorkbook] = useState<LoadedWorkbook | null>(null)
  const [workbookError, setWorkbookError] = useState<string>()
  const [sheetIndex, setSheetIndex] = useState(0)

  const [template, setTemplate] = useState('')
  const [templateTouched, setTemplateTouched] = useState(false)
  const [generation, setGeneration] = useState<Generation>({ status: 'idle' })

  const [mode, setMode] = useState<Mode>('egal')
  const [matchColumns, setMatchColumns] = useState<string[]>([])
  const [pageTexts, setPageTexts] = useState<PageTexts>({ status: 'idle' })

  const sheet = workbook?.sheets[sheetIndex]

  // Le texte n'est extrait qu'en mode texte, une fois par PDF. Le numéro permet d'ignorer
  // une extraction devenue inutile parce qu'un autre PDF a été chargé entre-temps.
  const extraction = useRef(0)
  const extractTexts = (target: LoadedPdf) => {
    const id = ++extraction.current
    const current = () => id === extraction.current
    setPageTexts({ status: 'running', done: 0, total: target.pageCount })
    extractPageTexts(target.bytes, (done, total) => current() && setPageTexts({ status: 'running', done, total }))
      .then((texts) => current() && setPageTexts({ status: 'done', texts }))
      .catch((e) => current() && setPageTexts({ status: 'error', message: describePdfError(e) }))
  }

  const chooseMode = (value: Mode) => {
    setMode(value)
    if (value === 'texte' && pdf && (pageTexts.status === 'idle' || pageTexts.status === 'error')) extractTexts(pdf)
  }

  const loadPdf = async (file: File) => {
    setPdfFile(file)
    setPdf(null)
    setPdfError(undefined)
    extraction.current++
    setPageTexts({ status: 'idle' })
    setGeneration({ status: 'idle' })
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const pageCount = await pdfWorker().getPageCount(bytes)
      const loaded = { file, bytes, pageCount }
      setPdf(loaded)
      if (mode === 'texte') extractTexts(loaded)
    } catch (e) {
      setPdfError(describePdfError(e))
    }
  }

  const selectSheet = (sheets: Sheet[], index: number) => {
    setSheetIndex(index)
    setMatchColumns(suggestMatchColumns(sheets[index]?.columns ?? [], sheets[index]?.rows ?? []))
    if (!templateTouched) setTemplate(defaultTemplate(sheets[index]?.columns ?? []))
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

  const texts = pageTexts.status === 'done' ? pageTexts.texts : undefined
  const plan = useMemo(() => {
    if (!sheet) return undefined
    const assignment: PageAssignment = mode === 'egal' ? { mode } : { mode, columns: matchColumns, pageTexts: texts }
    return buildSplitPlan({ pageCount: pdf?.pageCount, rows: sheet.rows, template, assignment })
  }, [sheet, pdf?.pageCount, template, mode, matchColumns, texts])

  const toggleColumn = (column: string) =>
    setMatchColumns((cols) => (cols.includes(column) ? cols.filter((c) => c !== column) : [...cols, column]))

  const generate = async () => {
    if (!pdf || !plan?.ready) return
    const items = plan.items.filter((i) => i.range)
    setGeneration({ status: 'running', done: 0, total: items.length })
    try {
      const zip = await pdfWorker().splitToZip(
        pdf.bytes,
        items.map((i) => i.range!),
        items.map((i) => i.fileName),
        proxy((done: number, total: number) => setGeneration({ status: 'running', done, total })),
      )
      downloadBlob(zip as Uint8Array<ArrayBuffer>, `${splitExtension(pdf.file.name).base} - découpé.zip`, 'application/zip')
      setGeneration({ status: 'idle' })
    } catch (e) {
      setGeneration({ status: 'error', message: describePdfError(e) })
    }
  }

  return (
    <div className="space-y-8">
      <Step n={1} title="Les fichiers">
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
            {workbook && workbook.sheets.length > 1 && (
              <div className="flex items-center gap-2 text-sm">
                <Label htmlFor="sheet-select">Feuille</Label>
                <select
                  id="sheet-select"
                  value={sheetIndex}
                  onChange={(e) => selectSheet(workbook.sheets, Number(e.target.value))}
                  className="h-8 rounded-md border border-input bg-transparent px-2"
                >
                  {workbook.sheets.map((s, i) => (
                    <option key={s.name} value={i}>
                      {s.name} ({plural(s.rows.length, 'ligne')})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Répartition des pages</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {(
              [
                ['egal', 'À parts égales, dans l’ordre'],
                ['texte', 'D’après le texte des pages'],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2">
                <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => chooseMode(value)} />
                {label}
              </label>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            {mode === 'egal'
              ? 'Chaque ligne de l’Excel correspond à un fichier. Avec 30 pages et 10 lignes, la ligne 1 reçoit les pages 1 à 3, la ligne 2 les pages 4 à 6, etc.'
              : 'Chaque page va à la ligne dont les valeurs apparaissent dans son texte (le nom imprimé sur une attestation, un matricule…). Une page où rien n’est reconnu rejoint le fichier précédent. Le PDF peut être dans le désordre, et une page en trop ou en moins ne décale rien.'}
          </p>
        </fieldset>

        {mode === 'texte' && sheet && (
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

      {sheet && plan && (
        <>
          <Step n={2} title="Le nom des fichiers">
            <TemplateField
              value={template}
              onChange={(v) => {
                setTemplate(v)
                setTemplateTouched(true)
              }}
              variables={sheet.columns.map((c) => ({ insert: `{${c}}`, label: c, title: `Colonne « ${c} »` }))}
              extraVariables={BUILTIN_VARIABLES.map((v) => ({ insert: v.example, title: v.label }))}
              error={plan.templateError?.message}
            />
          </Step>

          <Step n={3} title="Aperçu">
            {plan.pagesError && (
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertTitle>Les pages ne correspondent pas aux lignes</AlertTitle>
                <AlertDescription>
                  {plan.pagesError}
                  {mode === 'egal' &&
                    ' Vérifie qu’il n’y a pas de ligne en trop dans l’Excel (total, ligne de notes…) ou de page en trop dans le PDF (page de garde…). Tu peux aussi répartir les pages d’après leur texte.'}
                </AlertDescription>
              </Alert>
            )}
            {plan.unknownVariables.length > 0 && (
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertTitle>Variable inconnue</AlertTitle>
                <AlertDescription>
                  {plan.unknownVariables.map((v) => `{${v}}`).join(', ')} ne correspond à aucune colonne de la feuille.
                </AlertDescription>
              </Alert>
            )}
            {mode === 'texte' && pageTexts.status === 'running' && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Lecture du texte des pages… {pageTexts.done}/{pageTexts.total}
              </p>
            )}
            {mode === 'texte' && pageTexts.status === 'error' && (
              <p role="alert" className="text-sm text-destructive">
                Impossible de lire le texte du PDF : {pageTexts.message}
              </p>
            )}
            {plan.match && !plan.pagesError && <MatchSummary plan={plan} />}
            {plan.pagesPerFile !== undefined && (
              <p className="text-sm">
                {plural(plan.items.length, 'fichier')} de {plural(plan.pagesPerFile, 'page')}.
              </p>
            )}
            {!plan.templateError && <PlanTable items={plan.items} />}

            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={generate} disabled={!plan.ready || generation.status === 'running'}>
                {generation.status === 'running' ? <Loader2 className="animate-spin" /> : <Download />}
                {generation.status === 'running'
                  ? `Découpe en cours… ${generation.done}/${generation.total}`
                  : `Télécharger le ZIP (${plural(plan.ready ? plan.fileCount : plan.items.length, 'fichier')})`}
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


function MatchSummary({ plan }: { plan: ReturnType<typeof buildSplitPlan> }) {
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
