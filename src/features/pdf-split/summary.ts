import type { Cell } from '@/lib/excel/read'
import type { PlanItem } from './plan'

/**
 * Récapitulatif d'une découpe, une ligne par ligne de l'Excel (ou par signet, par groupe de pages) :
 * le fichier produit, ses pages, et les colonnes d'origine pour vérifier d'un coup d'œil.
 */
export function splitSummary(items: PlanItem[], rows: Record<string, Cell>[], columns: string[], numberLabel = 'Ligne'): Cell[][] {
  const header = [numberLabel, 'Fichier', 'Dossier', 'Pages', 'Nombre de pages', ...columns, 'Remarques']
  return [
    header,
    ...items.map((item) => {
      const { range } = item
      const pages = range ? (range.start === range.end ? String(range.start) : `${range.start}-${range.end}`) : ''
      const remarks = [
        item.notFound && 'Introuvable dans le PDF, aucun fichier',
        item.deduped && 'Nom modifié pour éviter un doublon',
        item.empty.length > 0 && `Vide : ${item.empty.join(', ')}`,
      ].filter(Boolean)
      const row = rows[item.n - 1] ?? {}
      return [
        item.n,
        item.notFound ? '' : item.fileName,
        item.folder,
        pages,
        range ? range.end - range.start + 1 : 0,
        ...columns.map((c) => row[c] ?? null),
        remarks.join(' ; '),
      ]
    }),
  ]
}
