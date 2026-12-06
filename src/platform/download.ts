/** Déclenche le téléchargement d'un fichier généré dans le navigateur. Passer par `saveFile()` de files.ts. */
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
