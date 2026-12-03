// Polices Noto des tampons hors de l'alphabet latin, servies par Nomina sous `polices/` (voir
// vite.config.ts), téléchargées au premier besoin puis gardées par le service worker.

import type { StampFonts } from '@/lib/pdf/stamp'
import type { FontFile } from '@/lib/pdf/text-runs'

const SCRIPT_NAMES: Record<string, string> = { latin: 'les alphabets latin, grec et cyrillique', arabic: 'l’arabe', hebrew: 'l’hébreu' }

export async function loadStampFonts(files: FontFile[]): Promise<StampFonts> {
  const fonts: StampFonts = {}
  await Promise.all(
    files.map(async (file) => {
      const response = await fetch(`${import.meta.env.BASE_URL}polices/${file}.ttf`).catch(() => undefined)
      if (!response?.ok) {
        throw new Error(
          `Impossible de charger la police pour ${SCRIPT_NAMES[file.split('-')[0]]}. Elle est téléchargée une seule fois : vérifie la connexion et réessaie.`,
        )
      }
      fonts[file] = new Uint8Array(await response.arrayBuffer())
    }),
  )
  return fonts
}
