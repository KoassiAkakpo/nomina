import { proxy } from 'comlink'
import { ArrowRight, CheckCircle2, Download, ImageIcon, Loader2, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FileDropZone } from '@/components/FileDropZone'
import { Step } from '@/components/Step'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatSize, plural } from '@/lib/format'
import { zipLazy } from '@/lib/zip'
import { saveFile, saveLabel, saveWord } from '@/platform/files'
import { canEncodeImage, nativeEncoder } from '@/platform/image-support'
import { imageWorker, thumbnailWorker } from '@/workers/image'
import {
  buildConvertPlan,
  DEFAULT_CONVERT_OPTIONS,
  FORMATS,
  INPUT_EXTENSIONS,
  isHeicName,
  SIZES,
  type ConvertOptions,
  type OutputFormat,
} from './plan'

const QUALITIES = [
  { value: 0.92, label: 'Haute' },
  { value: 0.82, label: 'Équilibrée' },
  { value: 0.7, label: 'Légère' },
]

/** Plus grand côté des miniatures, en pixels : le double de leur taille affichée (48 px), pour les écrans haute densité. */
const THUMBNAIL_PIXELS = 96

const selectClass = 'h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm'

/** Ce qu'a donné chaque image, par position dans la liste. */
type Outcome = { size: number; width: number; height: number; keptOriginal: boolean } | { error: string }

type Run =
  | { status: 'idle' }
  | { status: 'running'; done: number; total: number }
  | { status: 'done'; outcomes: Map<number, Outcome>; files: File[] }
  | { status: 'error'; message: string }

export function ImageConvertPage() {
  const [files, setFiles] = useState<File[]>([])
  const [options, setOptions] = useState<ConvertOptions>(DEFAULT_CONVERT_OPTIONS)
  const [run, setRun] = useState<Run>({ status: 'idle' })
  // Miniature de chaque image : URL blob, ou null si l'image n'a pas pu être lue.
  const [thumbs, setThumbs] = useState<Map<File, string | null>>(new Map())
  // Les miniatures se font une à la fois, dans l'ordre d'ajout. « Vider la liste » arrête la file.
  const thumbQueue = useRef<{ controller: AbortController; chain: Promise<void> }>(undefined)
  const thumbUrls = useRef(new Set<string>())

  useEffect(() => {
    const urls = thumbUrls.current
    return () => {
      thumbQueue.current?.controller.abort()
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [])

  const plan = useMemo(() => buildConvertPlan(files, options), [files, options])
  const busy = run.status === 'running'
  const format = FORMATS[options.format]
  // Résultats de la dernière conversion, tant que la liste n'a pas changé.
  const outcomes = run.status === 'done' && run.files === files ? run.outcomes : undefined

  const set = <K extends keyof ConvertOptions>(key: K, value: ConvertOptions[K]) => {
    setOptions((o) => ({ ...o, [key]: value }))
    setRun({ status: 'idle' })
  }

  const thumbnailOf = async (file: File, signal: AbortSignal) => {
    let url: string | null = null
    try {
      const blob = await thumbnailWorker().thumbnail(file, isHeicName(file.name), THUMBNAIL_PIXELS)
      url = URL.createObjectURL(blob)
    } catch {
      // Illisible : la conversion le dira aussi. On montre une icône à la place.
    }
    if (signal.aborted) {
      if (url) URL.revokeObjectURL(url)
      return
    }
    if (url) thumbUrls.current.add(url)
    setThumbs((t) => new Map(t).set(file, url))
  }

  const makeThumbnails = (added: File[]) => {
    thumbQueue.current ??= { controller: new AbortController(), chain: Promise.resolve() }
    const queue = thumbQueue.current
    const { signal } = queue.controller
    const images = added.filter((f) => INPUT_EXTENSIONS.some((ext) => f.name.toLowerCase().endsWith(ext)))
    queue.chain = queue.chain.then(async () => {
      for (const file of images) {
        if (signal.aborted) return
        await thumbnailOf(file, signal)
      }
    })
  }

  const addFiles = (added: File[]) => {
    setFiles((f) => [...f, ...added])
    setRun({ status: 'idle' })
    makeThumbnails(added)
  }

  const clearFiles = () => {
    thumbQueue.current?.controller.abort()
    thumbQueue.current = undefined
    thumbUrls.current.forEach((u) => URL.revokeObjectURL(u))
    thumbUrls.current.clear()
    setThumbs(new Map())
    setFiles([])
    setRun({ status: 'idle' })
  }

  const convert = async () => {
    const converted = files
    const outcomes = new Map<number, Outcome>()
    const total = plan.items.length
    setRun({ status: 'running', done: 0, total })
    const encode = async (index: number) => {
      const file = converted[index]
      try {
        const encoder = nativeEncoder(format.mime)
        const out = await imageWorker().convert(
          file,
          isHeicName(file.name),
          { mime: format.mime, quality: options.quality, maxSize: options.maxSize },
          encoder && proxy(encoder),
        )
        outcomes.set(index, { size: out.data.byteLength, width: out.width, height: out.height, keptOriginal: out.keptOriginal })
        return out.data
      } catch (e) {
        outcomes.set(index, { error: (e as Error).message })
        return null
      } finally {
        setRun({ status: 'running', done: outcomes.size, total })
      }
    }
    try {
      if (plan.items.length === 1) {
        const [item] = plan.items
        const data = await encode(item.index)
        if (data) await saveFile(new Blob([data as Uint8Array<ArrayBuffer>], { type: format.mime }), item.outputName, format.mime)
      } else {
        const chunks = await zipLazy(plan.items.map((item) => ({ name: item.outputName, read: () => encode(item.index) })))
        if ([...outcomes.values()].some((o) => !('error' in o))) {
          await saveFile(new Blob(chunks as Uint8Array<ArrayBuffer>[]), 'images converties.zip', 'application/zip')
        }
      }
      setRun({ status: 'done', outcomes, files: converted })
    } catch (e) {
      setRun({ status: 'error', message: `La conversion a échoué : ${(e as Error).message}` })
    }
  }

  const results = outcomes ? [...outcomes.values()] : []
  const failed = results.filter((o) => 'error' in o).length
  const after = results.reduce((n, o) => n + ('size' in o ? o.size : 0), 0)
  const beforeOk = outcomes ? plan.items.filter((i) => outcomes.get(i.index) && !('error' in outcomes.get(i.index)!)).reduce((n, i) => n + files[i.index].size, 0) : 0

  return (
    <div className="space-y-8">
      <Step n={1} title="Les images">
        <FileDropZone
          label="Images"
          extensions={INPUT_EXTENSIONS}
          icon={ImageIcon}
          multiple
          onFiles={addFiles}
          busy={busy}
          detail={files.length > 0 && `${plural(files.length, 'fichier')}, ${formatSize(files.reduce((n, f) => n + f.size, 0))}`}
        />
        <p className="text-sm text-muted-foreground">
          JPG, PNG, WebP, GIF, BMP, AVIF, et HEIC (photos d’iPhone). Le HEIC est lu grâce à{' '}
          <a href="https://github.com/strukturag/libheif" target="_blank" rel="noreferrer" className="underline">
            libheif
          </a>{' '}
          (licence LGPL-3.0).
        </p>
        {files.length > 0 && (
          <Button variant="ghost" size="sm" onClick={clearFiles} disabled={busy}>
            <Trash2 /> Vider la liste
          </Button>
        )}
      </Step>

      {files.length > 0 && (
        <>
          <Step n={2} title="Le résultat">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="image-format">Format</Label>
                <select id="image-format" value={options.format} onChange={(e) => set('format', e.target.value as OutputFormat)} className={selectClass}>
                  {Object.entries(FORMATS).map(([value, f]) => {
                    const available = canEncodeImage(f.mime)
                    return (
                      <option key={value} value={value} disabled={!available}>
                        {available ? f.label : `${f.label} (pas dans ce navigateur)`}
                      </option>
                    )
                  })}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="image-size">Taille</Label>
                <select id="image-size" value={options.maxSize} onChange={(e) => set('maxSize', Number(e.target.value))} className={selectClass}>
                  {SIZES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              {format.lossy && (
                <div className="space-y-1.5">
                  <Label htmlFor="image-quality">Qualité</Label>
                  <select id="image-quality" value={options.quality} onChange={(e) => set('quality', Number(e.target.value))} className={selectClass}>
                    {QUALITIES.map((q) => (
                      <option key={q.value} value={q.value}>
                        {q.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              Les images ne sont jamais agrandies. Les informations de la photo (position GPS, appareil, date de prise de vue, logiciel,
              commentaires) sont toujours effacées : pratique pour partager une photo sans dévoiler où elle a été prise. Si une image est
              déjà plus légère dans le même format et à la même taille, l’original est gardé, mais nettoyé lui aussi.
            </p>
            {!canEncodeImage(FORMATS.webp.mime) && (
              <p className="text-sm text-muted-foreground">Ce navigateur ne sait pas enregistrer en WebP. Pour ce format, ouvre Nomina dans Chrome, Edge ou Firefox.</p>
            )}
          </Step>

          <Step n={3} title="Aperçu">
            {plan.skipped.length > 0 && (
              <Alert>
                <AlertTitle>Laissé{plan.skipped.length > 1 ? 's' : ''} de côté</AlertTitle>
                <AlertDescription>
                  {plan.skipped.map((s) => `« ${s} »`).join(', ')} : ce n’est pas une image que l’outil sait lire.
                </AlertDescription>
              </Alert>
            )}
            {plan.heicCount > 0 && !outcomes && (
              <p className="text-sm text-muted-foreground">
                {plural(plan.heicCount, 'photo')} HEIC : le décodeur (environ 3 Mo) est téléchargé la première fois, puis gardé pour le hors ligne.
              </p>
            )}

            <div className="max-h-[28rem] overflow-auto rounded-md border">
              <Table>
                <TableHeader className="sticky top-0 bg-background">
                  <TableRow>
                    <TableHead>Image</TableHead>
                    <TableHead className="w-6" aria-label="devient" />
                    <TableHead>Résultat</TableHead>
                    <TableHead className="w-56">Taille</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {plan.items.map((item) => {
                    const outcome = outcomes?.get(item.index)
                    return (
                      <TableRow key={item.index}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Thumbnail url={thumbs.get(files[item.index])} />
                            <span className="font-mono text-xs text-muted-foreground">{item.name}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
                        </TableCell>
                        <TableCell className="space-x-2 font-mono text-xs">
                          <span>{item.outputName}</span>
                          {item.deduped && <Badge variant="secondary">Doublon renommé</Badge>}
                        </TableCell>
                        <TableCell className="text-xs">
                          {!outcome ? (
                            <span className="text-muted-foreground">{formatSize(files[item.index].size)}</span>
                          ) : 'error' in outcome ? (
                            <Badge variant="destructive">Échec : {outcome.error}</Badge>
                          ) : (
                            <span>
                              {formatSize(files[item.index].size)} → {formatSize(outcome.size)}{' '}
                              <span className="text-muted-foreground">
                                ({outcome.width}×{outcome.height}
                                {outcome.keptOriginal && ', original gardé'})
                              </span>
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>

            <Button onClick={convert} disabled={!plan.ready || busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Download />}
              {run.status === 'running'
                ? `Conversion… ${run.done}/${run.total}`
                : plan.items.length === 1
                  ? saveLabel(`Convertir et télécharger ${plan.items[0].outputName}`)
                  : saveLabel(`Convertir et télécharger le ZIP (${plural(plan.items.length, 'image')})`)}
            </Button>

            {outcomes && failed < results.length && (
              <Alert>
                <CheckCircle2 />
                <AlertTitle>
                  {plural(results.length - failed, 'image')} convertie{results.length - failed > 1 ? 's' : ''} : {formatSize(beforeOk)} →{' '}
                  {formatSize(after)}
                </AlertTitle>
                <AlertDescription>
                  {after < beforeOk ? `${Math.round((1 - after / beforeOk) * 100)} % plus léger.` : 'Pas plus léger : essaie une taille plus petite ou une qualité plus légère.'}
                </AlertDescription>
              </Alert>
            )}
            {outcomes && failed > 0 && (
              <Alert variant="destructive">
                <AlertTitle>
                  {failed > 1 ? `${failed} images n’ont pas pu être converties` : 'Une image n’a pas pu être convertie'}
                </AlertTitle>
                <AlertDescription>
                  {failed < results.length ? 'Elles ne sont pas dans le ZIP.' : `Rien n’a été ${saveWord('téléchargé')}.`} Le détail est dans le tableau.
                </AlertDescription>
              </Alert>
            )}
            {run.status === 'error' && (
              <Alert variant="destructive">
                <AlertTitle>Ça n’a pas marché</AlertTitle>
                <AlertDescription>{run.message}</AlertDescription>
              </Alert>
            )}
          </Step>
        </>
      )}
    </div>
  )
}

/** Miniature d'une image : un emplacement vide le temps qu'elle arrive, une icône si l'image est illisible. */
function Thumbnail({ url }: { url: string | null | undefined }) {
  return (
    <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded bg-muted">
      {url ? (
        <img src={url} alt="" className="max-h-full max-w-full object-contain" />
      ) : url === null ? (
        <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
      ) : (
        <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />
      )}
    </div>
  )
}
