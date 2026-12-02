import { proxy } from 'comlink'
import { AlertTriangle, Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { FileDropZone } from '@/components/FileDropZone'
import { TemplateField } from '@/components/TemplateField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import type { Sheet } from '@/lib/excel/read'
import { describePdfError } from '@/lib/pdf/errors'
import { splitExtension } from '@/lib/template'
import { downloadBlob } from '@/platform/download'
import { pdfWorker } from '@/workers/pdf'
import { BUILTIN_VARIABLES, buildSplitPlan, defaultTemplate } from './plan'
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

type Generation = { status: 'idle' } | { status: 'running'; done: number; total: number } | { status: 'error'; message: string }

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`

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

  const sheet = workbook?.sheets[sheetIndex]

  const loadPdf = async (file: File) => {
    setPdfFile(file)
    setPdf(null)
    setPdfError(undefined)
    setGeneration({ status: 'idle' })
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const pageCount = await pdfWorker().getPageCount(bytes)
      setPdf({ file, bytes, pageCount })
    } catch (e) {
      setPdfError(describePdfError(e))
    }
  }

  const selectSheet = (sheets: Sheet[], index: number) => {
    setSheetIndex(index)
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

  const plan = useMemo(
    () => (sheet ? buildSplitPlan({ pageCount: pdf?.pageCount, rows: sheet.rows, template }) : undefined),
    [sheet, pdf?.pageCount, template],
  )

  const generate = async () => {
    if (!pdf || !plan?.ready) return
    const items = plan.items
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
        <p className="text-sm text-muted-foreground">
          Chaque ligne de l’Excel correspond à un fichier. Les pages sont réparties à parts égales, dans l’ordre : avec 30 pages et
          10 lignes, la ligne 1 reçoit les pages 1 à 3, la ligne 2 les pages 4 à 6, etc.
        </p>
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
                  {plan.pagesError} Vérifie qu’il n’y a pas de ligne en trop dans l’Excel (total, ligne de notes…) ou de page en
                  trop dans le PDF (page de garde…).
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
                  : `Télécharger le ZIP (${plural(plan.items.length, 'fichier')})`}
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

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="space-y-4" aria-labelledby={`step-${n}`}>
      <h2 id={`step-${n}`} className="flex items-center gap-2 text-lg font-medium">
        <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  )
}
