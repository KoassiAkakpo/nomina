import { dedupeFileNames, splitExtension } from '@/lib/template'

export type OutputFormat = 'jpeg' | 'webp' | 'png'

export const FORMATS: Record<OutputFormat, { label: string; mime: string; ext: string; lossy: boolean }> = {
  jpeg: { label: 'JPG', mime: 'image/jpeg', ext: '.jpg', lossy: true },
  webp: { label: 'WebP', mime: 'image/webp', ext: '.webp', lossy: true },
  png: { label: 'PNG (sans perte)', mime: 'image/png', ext: '.png', lossy: false },
}

/** Plus grand côté, en pixels. 0 : taille d'origine. */
export const SIZES = [
  { value: 0, label: 'Taille d’origine' },
  { value: 2560, label: '2560 px (grand écran)' },
  { value: 1920, label: '1920 px (web, diaporama)' },
  { value: 1280, label: '1280 px (e-mail, réseaux sociaux)' },
  { value: 800, label: '800 px (vignette)' },
] as const

export interface ConvertOptions {
  format: OutputFormat
  /** Qualité de 0 à 1, pour JPG et WebP. */
  quality: number
  maxSize: number
}

export const DEFAULT_CONVERT_OPTIONS: ConvertOptions = { format: 'jpeg', quality: 0.82, maxSize: 1920 }

/** Images que l'outil sait lire. HEIC et HEIF passent par libheif, les autres par le navigateur. */
export const INPUT_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif', '.heic', '.heif']

export function isHeicName(name: string): boolean {
  return /\.(heic|heif)$/i.test(name)
}

export interface ConvertItem {
  index: number
  name: string
  outputName: string
  deduped: boolean
}

export interface ConvertPlan {
  items: ConvertItem[]
  /** Fichiers qui ne sont pas des images lisibles : ils sont laissés de côté. */
  skipped: string[]
  heicCount: number
  ready: boolean
}

export function buildConvertPlan(files: { name: string }[], options: ConvertOptions): ConvertPlan {
  const accepted: number[] = []
  const skipped: string[] = []
  files.forEach((f, i) => {
    const ext = splitExtension(f.name).ext.toLowerCase()
    if (INPUT_EXTENSIONS.includes(ext)) accepted.push(i)
    else skipped.push(f.name)
  })
  const ext = FORMATS[options.format].ext
  const wanted = accepted.map((i) => splitExtension(files[i].name).base + ext)
  const names = dedupeFileNames(wanted)
  const items = accepted.map((index, k) => ({ index, name: files[index].name, outputName: names[k], deduped: names[k] !== wanted[k] }))
  return { items, skipped, heicCount: items.filter((i) => isHeicName(i.name)).length, ready: items.length > 0 }
}
