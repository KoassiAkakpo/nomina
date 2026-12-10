import { toPhotoInfo, type PhotoInfo, type RawExif } from '@/lib/photo'
import { readStart, type ReadableFile } from './files'

/** Les métadonnées d'un JPEG sont au tout début du fichier. */
const HEAD = 256 * 1024

/**
 * Lit la date de prise de vue et l'appareil d'une photo. exifr (version « lite » : JPEG et HEIC)
 * est chargé au premier appel et ne lit que le début du fichier. Renvoie null si la photo n'a
 * pas de métadonnées ou ne se lit pas.
 */
export async function readPhotoInfo(file: ReadableFile): Promise<PhotoInfo | null> {
  const { default: exifr } = await import('exifr/dist/lite.esm.mjs')
  if (file instanceof Blob) return parse(exifr, file)
  // Un fichier lu sur le disque par l'application : le début d'abord, sans charger toute la photo.
  // Dans un HEIC, les métadonnées peuvent être plus loin : on relit alors tout le fichier.
  const info = await parse(exifr, await readStart(file, HEAD))
  return info || file.size <= HEAD || !/\.hei[cf]$/i.test(file.name) ? info : parse(exifr, await file.arrayBuffer())
}

type Exifr = (typeof import('exifr/dist/lite.esm.mjs'))['default']

async function parse(exifr: Exifr, input: Blob | ArrayBuffer): Promise<PhotoInfo | null> {
  try {
    // `pick` bloc par bloc : le `pick` global plante dans la version « lite » d'exifr.
    const raw = (await exifr.parse(input, {
      ifd0: { pick: ['Make', 'Model'] },
      exif: { pick: ['DateTimeOriginal', 'CreateDate'] },
      gps: false,
    })) as RawExif | undefined
    return raw ? toPhotoInfo(raw) : null
  } catch {
    return null
  }
}
