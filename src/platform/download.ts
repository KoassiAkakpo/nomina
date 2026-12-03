/** Déclenche le téléchargement d'un fichier généré dans le navigateur. */
export function downloadBlob(data: BlobPart, fileName: string, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.append(a)
  a.click()
  a.remove()
  // Laisse au navigateur le temps de démarrer le téléchargement avant de libérer la mémoire.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Télécharge un tableau en classeur Excel. SheetJS n'est chargé qu'à ce moment-là. */
export async function downloadWorkbook(grid: import('@/lib/excel/read').Cell[][], fileName: string, sheetName = 'Récapitulatif') {
  const { writeWorkbook } = await import('@/lib/excel/write')
  downloadBlob(writeWorkbook(sheetName, grid) as Uint8Array<ArrayBuffer>, fileName, XLSX_TYPE)
}
