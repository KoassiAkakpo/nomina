import { withoutMetadata } from '@/lib/image/metadata'
import { proxy } from 'comlink'
import { ArrowLeft, ArrowLeftToLine, ArrowRight, ArrowRightToLine, Download, FileText, ImageIcon, Images, Loader2, RotateCcw, RotateCw, Trash2, Undo2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { FileDropZone } from '@/components/FileDropZone'
import { Step } from '@/components/Step'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatSize, plural } from '@/lib/format'
import { describePdfError } from '@/lib/pdf/errors'
import { COMPRESSION_LEVELS, type CompressionLevel } from '@/lib/pdf/compress-levels'
import { isPageImageName, PAGE_IMAGE_EXTENSIONS } from '@/lib/pdf/image-page'
import { zipFiles, type OutputFile } from '@/lib/zip'
import { splitExtension } from '@/lib/template'
import { cn } from '@/lib/utils'
import { saveFile, saveLabel } from '@/platform/files'
import { loadStampFonts } from '@/platform/fonts'
import { stampFonts, stampTexts } from '@/lib/pdf/stamp-layout'
import { renderPages, renderThumbnails } from '@/platform/pdfjs'
import { imageWorker } from '@/workers/image'
import { pdfWorker } from '@/workers/pdf'
import {
  buildMergePlan,
  checkStamps,
  clickSelect,
  DEFAULT_STAMPS,
  defaultOutputName,
  IMAGE_EXPORT_FORMATS,
  IMAGE_EXPORT_RESOLUTIONS,
  pageImageNames,
  renderScale,
  type ImageExportFormat,
  movePage,
  movePages,
  movePagesToEdge,
  pagesOf,
  resetPages,
  rotatePages,
  setDeleted,
  toggleDeleted,
  type PageItem,
  type SourceFile,
  type StampSettings,
} from './plan'
import { StampFields } from './StampFields'

type Entry =
  | { id: string; file: File; status: 'loading' }
  | { id: string; file: File; status: 'ready'; bytes: Uint8Array; pageCount: number }
  | { id: string; file: File; status: 'error'; error: string }

type ReadyEntry = Extract<Entry, { status: 'ready' }>

/** Type des données glissées d'une page à l'autre dans la grille. */
const PAGE_MIME = 'application/x-nomina-page'

type Saving = { status: 'idle' } | { status: 'running'; label?: string; done: number; total: number } | { status: 'error'; message: string }

/** Assez pour un A4 à 300 dpi : une photo plus grande est réduite avant d'entrer dans le PDF. */
const IMAGE_PAGE_MAX_SIDE = 3508

/**
 * Une photo (reçu, document pris au téléphone) devient un PDF d'une page A4. Le worker des images la
 * décode (HEIC compris, rotation appliquée), la réduit et efface ses métadonnées ; celui des PDF la pose sur la page.
 */
async function imageAsPdf(file: File): Promise<Uint8Array> {
  const png = /\.png$/i.test(file.name)
  const image = await imageWorker().convert(file, /\.(heic|heif)$/i.test(file.name), {
    mime: png ? 'image/png' : 'image/jpeg',
    quality: 0.85,
    maxSize: IMAGE_PAGE_MAX_SIDE,
  })
  return pdfWorker().imageToPdf(image.data, png ? 'png' : 'jpeg')
}

export function PdfMergePage() {
  const [entries, setEntries] = useState<Entry[]>([])
  const [pages, setPages] = useState<PageItem[]>([])
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [name, setName] = useState<string>()
  const [saving, setSaving] = useState<Saving>({ status: 'idle' })
  const [stamps, setStamps] = useState<StampSettings>(DEFAULT_STAMPS)
  const [compression, setCompression] = useState<CompressionLevel>()
  const [saved, setSaved] = useState<{ size: number; before: number; compressed: number }>()
  const [imageExport, setImageExport] = useState<{ format: ImageExportFormat; dpi: number }>({ format: 'jpeg', dpi: 150 })
  // Date des aperçus. Au moment d'enregistrer, on reprend la date du jour.
  const [today] = useState(() => new Date())

  const nextId = useRef(0)
  // Rendu des miniatures en cours, par fichier, pour pouvoir l'arrêter quand on retire le fichier.
  const renders = useRef(new Map<string, AbortController>())
  const urls = useRef(new Set<string>())

  useEffect(() => {
    const all = urls.current
    const running = renders.current
    return () => {
      running.forEach((c) => c.abort())
      all.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [])

  const ready = useMemo(() => entries.filter((e): e is ReadyEntry => e.status === 'ready'), [entries])
  const files = useMemo<SourceFile[]>(() => ready.map((e) => ({ id: e.id, name: e.file.name, pageCount: e.pageCount })), [ready])
  const fileNames = useMemo(() => new Map(ready.map((e) => [e.id, splitExtension(e.file.name).base])), [ready])

  const addFiles = async (added: File[]) => {
    setSaving({ status: 'idle' })
    setSaved(undefined)
    const fresh = added.map((file) => ({ id: `f${nextId.current++}`, file, status: 'loading' as const }))
    setEntries((list) => [...list, ...fresh])
    // Un fichier après l'autre, pour que les pages arrivent dans l'ordre d'ajout.
    for (const { id, file } of fresh) {
      try {
        const bytes = isPageImageName(file.name) ? await imageAsPdf(file) : new Uint8Array(await file.arrayBuffer())
        const pageCount = await pdfWorker().getPageCount(bytes)
        const entry: ReadyEntry = { id, file, status: 'ready', bytes, pageCount }
        setEntries((list) => list.map((e) => (e.id === id ? entry : e)))
        setPages((list) => [...list, ...pagesOf({ id, name: file.name, pageCount })])
        startThumbnails(id, bytes)
      } catch (e) {
        const error = isPageImageName(file.name) ? `Image illisible : ${(e as Error).message}` : describePdfError(e)
        setEntries((list) => list.map((x) => (x.id === id ? { id, file, status: 'error', error } : x)))
      }
    }
  }

  const startThumbnails = (fileId: string, bytes: Uint8Array) => {
    const controller = new AbortController()
    renders.current.set(fileId, controller)
    renderThumbnails(
      bytes,
      (index, url) => {
        urls.current.add(url)
        setThumbs((t) => ({ ...t, [`${fileId}:${index}`]: url }))
      },
      { signal: controller.signal },
    )
      // Sans miniature, l'outil reste utilisable : on affiche le numéro de page à la place.
      .catch(() => undefined)
      .finally(() => renders.current.delete(fileId))
  }

  const removeFile = (id: string) => {
    setSaved(undefined)
    renders.current.get(id)?.abort()
    setEntries((list) => list.filter((e) => e.id !== id))
    setPages((list) => list.filter((p) => p.fileId !== id))
    setThumbs((t) => {
      const kept: Record<string, string> = {}
      for (const [key, url] of Object.entries(t)) {
        if (key.startsWith(`${id}:`)) {
          URL.revokeObjectURL(url)
          urls.current.delete(url)
        } else kept[key] = url
      }
      return kept
    })
  }

  const outputName = name ?? defaultOutputName(files)
  const plan = useMemo(() => buildMergePlan(files, pages, outputName), [files, pages, outputName])
  const stampCheck = useMemo(() => checkStamps(stamps, today), [stamps, today])
  // Texte de chaque tampon sur la première page ; chaîne vide si un tampon actif n'y écrit rien.
  const stampPreview = useMemo(() => {
    const options = stampCheck.options
    if (!options) return {}
    const first = stampTexts(Math.max(1, plan.specs.length), options)[0]
    return {
      numbering: options.numbering ? (first.numbering ?? '') : undefined,
      text: options.text ? (first.text ?? '') : undefined,
    }
  }, [stampCheck, plan.specs.length])

  /** Le PDF final, avec ses tampons : à télécharger, ou à rendre en images. */
  const finalPdf = async (compression?: CompressionLevel) => {
    const options = checkStamps(stamps, new Date()).options
    // Arabe, cyrillique, ŋ… : la police qu'il faut est téléchargée (une seule fois) avant l'assemblage.
    const fonts = options ? await loadStampFonts(stampFonts(plan.specs.length, options)) : undefined
    return pdfWorker().assemble(
      ready.map((e) => e.bytes),
      plan.specs,
      { stamps: options, fonts, compression },
      // Le dernier message du worker peut arriver après la fin : il ne doit pas relancer l'indicateur.
      proxy((done: number, total: number) => setSaving((s) => (s.status === 'running' && !s.label ? { status: 'running', done, total } : s))),
    )
  }

  const exportImages = async () => {
    if (!plan.ready || !stampCheck.ok) return
    const format = IMAGE_EXPORT_FORMATS.find((f) => f.value === imageExport.format)!
    setSaving({ status: 'running', done: 0, total: plan.specs.length })
    try {
      const { pdf } = await finalPdf()
      const count = plan.specs.length
      const names = pageImageNames(outputName, count, format.ext)
      const images: OutputFile[] = []
      setSaving({ status: 'running', label: 'Pages en images…', done: 0, total: count })
      await renderPages(
        pdf,
        Array.from({ length: count }, (_, i) => i + 1),
        (width, height) => renderScale(width, height, imageExport.dpi),
        async (n, canvas) => {
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, format.mime, 0.9))
          if (!blob) throw new Error('le navigateur n’a pas pu enregistrer l’image (page trop grande ?)')
          images.push({ name: names[n - 1], data: withoutMetadata(new Uint8Array(await blob.arrayBuffer()), format.mime) })
          setSaving({ status: 'running', label: 'Pages en images…', done: n, total: count })
        },
      )
      if (images.length === 1) await saveFile(images[0].data as Uint8Array<ArrayBuffer>, images[0].name, format.mime)
      else await saveFile(zipFiles(images) as Uint8Array<ArrayBuffer>, `${outputName} - pages.zip`, 'application/zip')
      setSaving({ status: 'idle' })
    } catch (e) {
      setSaving({ status: 'error', message: describePdfError(e) })
    }
  }

  const canSave = plan.ready && stampCheck.ok && saving.status !== 'running' && !entries.some((e) => e.status === 'loading')

  const save = async () => {
    if (!plan.ready || !stampCheck.ok) return
    setSaving({ status: 'running', done: 0, total: plan.specs.length })
    setSaved(undefined)
    try {
      const { pdf, compression: report } = await finalPdf(compression)
      await saveFile(pdf as Uint8Array<ArrayBuffer>, plan.fileName, 'application/pdf')
      setSaving({ status: 'idle' })
      // Ce qu'on a gagné, par rapport aux fichiers ajoutés (le PDF d'origine, s'il n'y en a qu'un).
      if (report) setSaved({ size: pdf.byteLength, before: ready.reduce((n, e) => n + e.bytes.byteLength, 0), compressed: report.compressed })
    } catch (e) {
      setSaving({ status: 'error', message: describePdfError(e) })
    }
  }

  return (
    <div className="space-y-8">
      <Step n={1} title="Les fichiers">
        <FileDropZone label="Fichiers PDF ou images" extensions={['.pdf', ...PAGE_IMAGE_EXTENSIONS]} icon={FileText} multiple onFiles={addFiles} />
        {entries.length > 0 && (
          <ul className="divide-y rounded-md border text-sm" aria-label="Fichiers ajoutés">
            {entries.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-3 py-2">
                {isPageImageName(e.file.name) ? (
                  <ImageIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                ) : (
                  <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <span className="min-w-0 flex-1 truncate" title={e.file.name}>
                  {e.file.name}
                </span>
                {e.status === 'loading' && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Lecture…" />}
                {e.status === 'ready' && <span className="text-muted-foreground">{plural(e.pageCount, 'page')}</span>}
                {e.status === 'error' && <span className="text-destructive">{e.error}</span>}
                <Button variant="ghost" size="icon" className="size-7" aria-label={`Retirer ${e.file.name}`} onClick={() => removeFile(e.id)}>
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-muted-foreground">
          Ajoute un ou plusieurs PDF : leurs pages sont mises bout à bout, dans l’ordre d’ajout. Avec un seul fichier, l’outil sert
          à réorganiser, faire pivoter ou supprimer des pages. Une image (JPG, PNG, WebP, HEIC : un reçu, un document pris au
          téléphone) devient une page A4, dans le sens de la photo.
        </p>
      </Step>

      {pages.length > 0 && (
        <>
          <Step n={2} title="Les pages">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setPages((p) => rotatePages(p, -90))}>
                <RotateCcw /> Tout pivoter à gauche
              </Button>
              <Button variant="outline" size="sm" onClick={() => setPages((p) => rotatePages(p, 90))}>
                <RotateCw /> Tout pivoter à droite
              </Button>
              <Button variant="outline" size="sm" onClick={() => setPages(resetPages(files))}>
                <Undo2 /> Tout remettre comme au départ
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              Glisse une page pour la déplacer, ou utilise les flèches. Clique sur des miniatures pour les sélectionner (Maj+clic
              prend toutes les pages entre deux) : tu peux alors les déplacer, les pivoter ou les supprimer ensemble. Une page
              supprimée reste affichée, barrée, pour pouvoir la remettre.
            </p>
            <PageGrid pages={pages} thumbs={thumbs} fileNames={fileNames} showFile={files.length > 1} onChange={setPages} />
          </Step>

          <Step n={3} title="Numéros et tampons">
            <StampFields value={stamps} onChange={setStamps} check={stampCheck} preview={stampPreview} onImageUrl={(u) => urls.current.add(u)} />
          </Step>

          <Step n={4} title="Enregistrer">
            <div className="max-w-md space-y-2">
              <Label htmlFor="output-name">Nom du fichier</Label>
              <div className="flex items-center gap-2">
                <Input id="output-name" value={outputName} onChange={(e) => setName(e.target.value)} />
                <span className="text-sm text-muted-foreground">.pdf</span>
              </div>
            </div>
            {plan.error && (
              <Alert variant="destructive">
                <AlertDescription>{plan.error}</AlertDescription>
              </Alert>
            )}
            <p className="text-sm">
              {plural(plan.specs.length, 'page')}
              {plan.deletedCount > 0 && ` (${plan.deletedCount} ${plan.deletedCount > 1 ? 'pages supprimées' : 'page supprimée'})`}.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={compression !== undefined} onChange={(e) => setCompression(e.target.checked ? 'moyenne' : undefined)} />
                Alléger le PDF
              </label>
              {compression && (
                <select
                  aria-label="Compression"
                  value={compression}
                  onChange={(e) => setCompression(e.target.value as CompressionLevel)}
                  className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
                >
                  {COMPRESSION_LEVELS.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {compression && (
              <p className="text-xs text-muted-foreground">
                Les photos et les scans en couleur sont réduits et réenregistrés en JPEG. Le texte, les dessins et la mise en page ne
                changent pas, et la transparence est gardée. Les images en noir et blanc ou en CMJN restent telles quelles.
              </p>
            )}
            <Button onClick={save} disabled={!canSave}>
              {saving.status === 'running' && !saving.label ? <Loader2 className="animate-spin" /> : <Download />}
              {saving.status === 'running' && !saving.label ? `Assemblage… ${saving.done}/${saving.total}` : saveLabel('Télécharger le PDF')}
            </Button>
            {saved && (
              <p role="status" className="text-sm">
                {saved.compressed === 0
                  ? `Aucune image à alléger : ce PDF n’a pas d’image lourde que Nomina sait réduire. Il fait ${formatSize(saved.size)}.`
                  : `${plural(saved.compressed, 'image')} allégée${saved.compressed > 1 ? 's' : ''} : le PDF fait ${formatSize(saved.size)} (${formatSize(saved.before)} avant, ${Math.max(0, Math.round((1 - saved.size / saved.before) * 100))} % de moins).`}
              </p>
            )}
            <fieldset className="space-y-3 border-t pt-4">
              <legend className="sr-only">Les pages en images</legend>
              <p className="text-sm font-medium" aria-hidden>
                Ou les pages en images
              </p>
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label htmlFor="export-format">Format</Label>
                  <select
                    id="export-format"
                    value={imageExport.format}
                    onChange={(e) => setImageExport((x) => ({ ...x, format: e.target.value as ImageExportFormat }))}
                    className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
                  >
                    {IMAGE_EXPORT_FORMATS.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="export-dpi">Résolution</Label>
                  <select
                    id="export-dpi"
                    value={imageExport.dpi}
                    onChange={(e) => setImageExport((x) => ({ ...x, dpi: Number(e.target.value) }))}
                    className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
                  >
                    {IMAGE_EXPORT_RESOLUTIONS.map((r) => (
                      <option key={r.dpi} value={r.dpi}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <Button variant="outline" onClick={exportImages} disabled={!canSave}>
                  {saving.status === 'running' && saving.label ? <Loader2 className="animate-spin" /> : <Images />}
                  {saving.status === 'running' && saving.label
                    ? `${saving.label} ${saving.done}/${saving.total}`
                    : plan.specs.length === 1
                      ? saveLabel('Télécharger l’image')
                      : saveLabel('Télécharger les pages en images (ZIP)')}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">Une image par page, telle qu’elle sera dans le PDF : pivotée, numérotée et tamponnée.</p>
            </fieldset>
            {saving.status === 'error' && (
              <p role="alert" className="text-sm text-destructive">
                L’enregistrement a échoué : {saving.message}
              </p>
            )}
          </Step>
        </>
      )}
    </div>
  )
}

function PageGrid({
  pages,
  thumbs,
  fileNames,
  showFile,
  onChange,
}: {
  pages: PageItem[]
  thumbs: Record<string, string>
  fileNames: Map<string, string>
  showFile: boolean
  onChange: (update: (pages: PageItem[]) => PageItem[]) => void
}) {
  const [dragging, setDragging] = useState<ReadonlySet<string>>(new Set())
  const [dragOver, setDragOver] = useState<number>()
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set())
  const [anchor, setAnchor] = useState<string>()

  // Seules comptent les pages encore là (un fichier retiré emporte ses pages sélectionnées).
  const selected = useMemo(() => new Set(pages.filter((p) => selection.has(p.id)).map((p) => p.id)), [pages, selection])
  const allDeleted = pages.every((p) => !selected.has(p.id) || p.deleted)

  // Échap désélectionne, où que soit le focus. Écouté sur tout le document : Safari ne donne pas le
  // focus à un bouton cliqué, la touche n'arriverait donc pas jusqu'à la grille.
  const hasSelection = selected.size > 0
  useEffect(() => {
    if (!hasSelection) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target instanceof Element && e.target.closest('[role="dialog"]'))) return
      setSelection(new Set())
      setAnchor(undefined)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [hasSelection])

  const select = (id: string, shift: boolean) => {
    setSelection(clickSelect(pages, selected, id, { shift, anchor }))
    setAnchor(id)
  }
  const clear = () => {
    setSelection(new Set())
    setAnchor(undefined)
  }

  // Les pages déplacées voyagent dans le glisser-déposer lui-même : l'état React (dragging) ne sert
  // qu'à l'affichage, et pourrait ne pas être à jour si le dépôt suit de très près le départ.
  const onDrop = (e: DragEvent, to: number) => {
    e.preventDefault()
    const raw = e.dataTransfer.getData(PAGE_MIME)
    if (raw) {
      const ids = new Set<string>(JSON.parse(raw))
      onChange((p) => (ids.size === 1 ? movePage(p, p.findIndex((x) => ids.has(x.id)), to) : movePages(p, ids, to)))
    }
    setDragging(new Set())
    setDragOver(undefined)
  }

  return (
    <div className="space-y-2">
      <div
        role="toolbar"
        aria-label="Sélection"
        className={cn('flex min-h-9 flex-wrap items-center gap-2 rounded-md px-2 py-1 text-sm', selected.size > 0 && 'bg-label-soft')}
      >
        {selected.size === 0 ? (
          <Button variant="ghost" size="sm" onClick={() => setSelection(new Set(pages.map((p) => p.id)))}>
            Tout sélectionner
          </Button>
        ) : (
          <>
            <span className="mr-1 font-medium">
              {plural(selected.size, 'page')} sélectionnée{selected.size > 1 ? 's' : ''}
            </span>
            <Button variant="outline" size="sm" onClick={() => onChange((p) => movePagesToEdge(p, selected, 'debut'))}>
              <ArrowLeftToLine /> Au début
            </Button>
            <Button variant="outline" size="sm" onClick={() => onChange((p) => movePagesToEdge(p, selected, 'fin'))}>
              <ArrowRightToLine /> À la fin
            </Button>
            <Button variant="outline" size="sm" onClick={() => onChange((p) => rotatePages(p, -90, selected))}>
              <RotateCcw /> Pivoter à gauche
            </Button>
            <Button variant="outline" size="sm" onClick={() => onChange((p) => rotatePages(p, 90, selected))}>
              <RotateCw /> Pivoter à droite
            </Button>
            <Button variant="outline" size="sm" onClick={() => onChange((p) => setDeleted(p, selected, !allDeleted))}>
              {allDeleted ? <Undo2 /> : <Trash2 />} {allDeleted ? 'Remettre' : 'Supprimer'}
            </Button>
            <Button variant="ghost" size="sm" onClick={clear}>
              <X /> Désélectionner
            </Button>
          </>
        )}
      </div>
      <ol
        className="grid max-h-[40rem] grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3 overflow-auto rounded-md border p-3"
        aria-label="Pages"
        >
        {pages.map((page, pos) => {
          const source = `${showFile ? `${fileNames.get(page.fileId)}, ` : ''}page ${page.index + 1}`
          const label = `Position ${pos + 1} : ${source}`
          return (
            <li
              key={page.id}
              aria-label={label}
              draggable
              onDragStart={(e) => {
                // Glisser une page sélectionnée emporte toute la sélection.
                const ids = selected.has(page.id) ? [...selected] : [page.id]
                setDragging(new Set(ids))
                e.dataTransfer.setData(PAGE_MIME, JSON.stringify(ids))
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(pos)
              }}
              onDragLeave={() => setDragOver((o) => (o === pos ? undefined : o))}
              onDrop={(e) => onDrop(e, pos)}
              onDragEnd={() => {
                setDragging(new Set())
                setDragOver(undefined)
              }}
              className={cn(
                'flex cursor-grab flex-col gap-2 rounded-md border bg-card p-2 text-xs select-none',
                selected.has(page.id) && 'border-primary bg-label-soft',
                dragOver === pos && !dragging.has(page.id) && 'ring-2 ring-primary',
                dragging.has(page.id) && 'opacity-50',
              )}
            >
              {/* Un clic sur la miniature fait comme un clic sur la case (la case reste la commande accessible). */}
              <div
                className="relative flex aspect-square items-center justify-center overflow-hidden rounded bg-muted"
                onClick={(e) => select(page.id, e.shiftKey)}
              >
                <input
                  type="checkbox"
                  aria-label={`Sélectionner (${label})`}
                  className="absolute top-1.5 left-1.5 z-10"
                  checked={selected.has(page.id)}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => select(page.id, (e.nativeEvent as MouseEvent).shiftKey)}
                />
                {/* Le numéro reste en place sous la miniature : retirer l'élément cliqué au moment où la miniature
                    arrive ferait abandonner un glisser-déposer en cours. */}
                <span className="text-muted-foreground">{page.index + 1}</span>
                {thumbs[page.id] && (
                  <img
                    src={thumbs[page.id]}
                    alt=""
                    draggable={false}
                    className={cn(
                      'absolute inset-0 m-auto max-h-full max-w-full shadow-sm transition-transform',
                      page.deleted && 'opacity-30',
                    )}
                    style={{ transform: `rotate(${page.rotation}deg)` }}
                  />
                )}
                {page.deleted && (
                  <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 bg-destructive/90 py-0.5 text-center font-medium text-white">
                    Supprimée
                  </span>
                )}
              </div>
              <div className="flex items-baseline justify-between gap-1">
                <span className="font-medium">{pos + 1}</span>
                <span className={cn('truncate text-muted-foreground', page.deleted && 'line-through')} title={source}>
                  {source}
                </span>
              </div>
              <div className="flex justify-between">
                <PageButton label={`Déplacer avant (${label})`} disabled={pos === 0} onClick={() => onChange((p) => movePage(p, pos, pos - 1))}>
                  <ArrowLeft />
                </PageButton>
                <PageButton label={`Pivoter à gauche (${label})`} onClick={() => onChange((p) => rotatePages(p, -90, page.id))}>
                  <RotateCcw />
                </PageButton>
                <PageButton label={`Pivoter à droite (${label})`} onClick={() => onChange((p) => rotatePages(p, 90, page.id))}>
                  <RotateCw />
                </PageButton>
                <PageButton
                  label={`${page.deleted ? 'Remettre' : 'Supprimer'} (${label})`}
                  pressed={page.deleted}
                  onClick={() => onChange((p) => toggleDeleted(p, page.id))}
                >
                  {page.deleted ? <Undo2 /> : <Trash2 />}
                </PageButton>
                <PageButton
                  label={`Déplacer après (${label})`}
                  disabled={pos === pages.length - 1}
                  onClick={() => onChange((p) => movePage(p, pos, pos + 1))}
                >
                  <ArrowRight />
                </PageButton>
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function PageButton({
  label,
  onClick,
  disabled,
  pressed,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  pressed?: boolean
  children: ReactNode
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-7"
      title={label.replace(/ \(.*\)$/, '')}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}
