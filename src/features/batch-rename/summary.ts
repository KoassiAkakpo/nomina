import type { Cell } from '@/lib/excel/read'
import type { RenameItem } from './plan'

/** Récapitulatif d'un renommage : ancien nom, nouveau nom, dossier et remarques, dans l'ordre de la numérotation. */
export function renameSummary(items: RenameItem[]): Cell[][] {
  return [
    ['N°', 'Nom actuel', 'Nouveau nom', 'Dossier', 'Remarques'],
    ...items.map((item, i) => {
      const remarks = [
        item.notInExcel && 'Absent de l’Excel, nom gardé',
        item.blank && 'Nouveau nom vide, nom gardé',
        item.unchanged && !item.notInExcel && !item.blank && 'Inchangé',
        item.deduped && 'Nom modifié pour éviter un doublon',
        item.empty.length > 0 && `Vide : ${item.empty.join(', ')}`,
      ].filter(Boolean)
      return [i + 1, item.oldName, item.newName, item.folder, remarks.join(' ; ')]
    }),
  ]
}
