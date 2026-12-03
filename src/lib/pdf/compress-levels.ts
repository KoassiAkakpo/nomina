// Niveaux de compression, à part de compress.ts : la page les importe sans tirer pdf-lib dans le bundle principal.

export type CompressionLevel = 'legere' | 'moyenne' | 'forte'

export const COMPRESSION_LEVELS: { value: CompressionLevel; label: string; maxSide: number; quality: number }[] = [
  { value: 'legere', label: 'Légère (bonne pour l’impression)', maxSide: 2500, quality: 0.85 },
  { value: 'moyenne', label: 'Moyenne', maxSide: 1700, quality: 0.75 },
  { value: 'forte', label: 'Forte (écran, e-mail)', maxSide: 1200, quality: 0.6 },
]
