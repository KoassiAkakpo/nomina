import { proxy } from 'comlink'
import { ArrowLeft, ArrowLeftToLine, ArrowRight, ArrowRightToLine, Download, FileText, Loader2, RotateCcw, RotateCw, Trash2, Undo2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { FileDropZone } from '@/components/FileDropZone'
import { Step } from '@/components/Step'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { plural } from '@/lib/format'
import { describePdfError } from '@/lib/pdf/errors'
import { splitExtension } from '@/lib/template'
import { cn } from '@/lib/utils'
import { downloadBlob } from '@/platform/download'
import { loadStampFonts } from '@/platform/fonts'
import { stampFonts, stampTexts } from '@/lib/pdf/stamp-layout'
import { renderThumbnails } from '@/platform/pdfjs'
import { pdfWorker } from '@/workers/pdf'
import {
  buildMergePlan,
  checkStamps,
  clickSelect,
  DEFAULT_STAMPS,
  defaultOutputName,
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

type Saving = { status: 'idle' } | { status: 'running'; done: number; total: number } | { status: 'error'; message: string }

export function PdfMergePage() {
  const [entries, setEntries] = useState<Entry[]>([])
  const [pages, setPages] = useState<PageItem[]>([])
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [name, setName] = useState<string>()
  const [saving, setSaving] = useState<Saving>({ status: 'idle' })
  const [stamps, setStamps] = useState<StampSettings>(DEFAULT_STAMPS)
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
    const fresh = added.map((file) => ({ id: `f${nextId.current++}`, file, status: 'loading' as const }))
    setEntries((list) => [...list, ...fresh])
    // Un fichier après l'autre, pour que les pages arrivent dans l'ordre d'ajout.
    for (const { id, file } of fresh) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const pageCount = await pdfWorker().getPageCount(bytes)
        const entry: ReadyEntry = { id, file, status: 'ready', bytes, pageCount }
        setEntries((list) => list.map((e) => (e.id === id ? entry : e)))
        setPages((list) => [...list, ...pagesOf({ id, name: file.name, pageCount })])
        startThumbnails(id, bytes)
      } catch (e) {
        setEntries((list) => list.map((x) => (x.id === id ? { id, file, status: 'error', error: describePdfError(e) } : x)))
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

  const save = async () => {
    if (!plan.ready || !stampCheck.ok) return
    setSaving({ status: 'running', done: 0, total: plan.specs.length })
    try {
      const options = checkStamps(stamps, new Date()).options
      // Arabe, cyrillique, ŋ… : la police qu'il faut est téléchargée (une seule fois) avant l'assemblage.
      const fonts = options ? await loadStampFonts(stampFonts(plan.specs.length, options)) : undefined
      const pdf = await pdfWorker().assemble(
        ready.map((e) => e.bytes),
        plan.specs,
        options,
        fonts,
        proxy((done: number, total: number) => setSaving({ status: 'running', done, total })),
      )
      downloadBlob(pdf as Uint8Array<ArrayBuffer>, plan.fileName, 'application/pdf')
      setSaving({ status: 'idle' })
    } catch (e) {
      setSaving({ status: 'error', message: describePdfError(e) })
    }
  }

  return (
    <div className="space-y-8">
      <Step n={1} title="Les fichiers">
        <FileDropZone label="Fichiers PDF" extensions={['.pdf']} icon={FileText} multiple onFiles={addFiles} />
        {entries.length > 0 && (
          <ul className="divide-y rounded-md border text-sm" aria-label="Fichiers ajoutés">
            {entries.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-3 py-2">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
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
          à réorganiser, faire pivoter ou supprimer des pages.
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
            <Button onClick={save} disabled={!plan.ready || !stampCheck.ok || saving.status === 'running' || entries.some((e) => e.status === 'loading')}>
              {saving.status === 'running' ? <Loader2 className="animate-spin" /> : <Download />}
              {saving.status === 'running' ? `Assemblage… ${saving.done}/${saving.total}` : 'Télécharger le PDF'}
            </Button>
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
    // Échap désélectionne, que le focus soit dans la grille ou sur un bouton de la barre.
    <div className="space-y-2" onKeyDown={(e) => e.key === 'Escape' && selected.size > 0 && clear()}>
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
