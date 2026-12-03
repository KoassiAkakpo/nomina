import { toPhotoInfo, type PhotoInfo, type RawExif } from '@/lib/photo'

/**
 * Lit la date de prise de vue et l'appareil d'une photo. exifr (version « lite » : JPEG et HEIC)
 * est chargé au premier appel et ne lit que le début du fichier. Renvoie null si la photo n'a
 * pas de métadonnées ou ne se lit pas.
 */
export async function readPhotoInfo(file: File): Promise<PhotoInfo | null> {
  const { default: exifr } = await import('exifr/dist/lite.esm.mjs')
  try {
    // `pick` bloc par bloc : le `pick` global plante dans la version « lite » d'exifr.
    const raw = (await exifr.parse(file, {
      ifd0: { pick: ['Make', 'Model'] },
      exif: { pick: ['DateTimeOriginal', 'CreateDate'] },
      gps: false,
    })) as RawExif | undefined
    return raw ? toPhotoInfo(raw) : null
  } catch {
    return null
  }
}
