// Ce qu'on retient des métadonnées d'une photo (EXIF) pour les modèles de noms.

export interface PhotoInfo {
  /** Date de prise de vue, à l'heure de l'appareil (l'EXIF ne précise pas le fuseau). */
  dateprise: Date | null
  /** Marque et modèle, sans répéter la marque : « Apple iPhone 13 », « Canon EOS 80D ». */
  appareil: string | null
}

/** Fichiers dont on lit les métadonnées : JPEG et HEIC (photos d'appareils et de téléphones). */
export function isPhotoFile(name: string): boolean {
  return /\.(jpe?g|heic|heif)$/i.test(name)
}

/** Champs EXIF utiles, tels que les donne exifr. */
export interface RawExif {
  DateTimeOriginal?: unknown
  CreateDate?: unknown
  Make?: unknown
  Model?: unknown
}

export function toPhotoInfo(raw: RawExif | null | undefined): PhotoInfo {
  return {
    dateprise: validDate(raw?.DateTimeOriginal) ?? validDate(raw?.CreateDate),
    appareil: cameraName(text(raw?.Make), text(raw?.Model)),
  }
}

function validDate(value: unknown): Date | null {
  // Un appareil jamais réglé écrit souvent « 0000:00:00 » ou une date de 1970.
  return value instanceof Date && !Number.isNaN(value.getTime()) && value.getFullYear() > 1970 ? value : null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\0/g, '').replace(/\s+/g, ' ').trim() : ''
}

/** « NIKON CORPORATION » + « NIKON D750 » donne « NIKON D750 », « Apple » + « iPhone 13 » donne « Apple iPhone 13 ». */
function cameraName(make: string, model: string): string | null {
  if (!model) return make || null
  const brand = make.split(' ')[0]
  if (!brand || model.toLowerCase().startsWith(brand.toLowerCase())) return model
  return `${make} ${model}`
}
