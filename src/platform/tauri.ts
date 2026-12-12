import { isTauri } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { relaunch } from '@tauri-apps/plugin-process'
import { check } from '@tauri-apps/plugin-updater'
import { setUpdateState } from './updates'

// Ce qui ne sert que dans l'application installée (Tauri). Chargé par main.tsx seulement quand
// TAURI_ENV_PLATFORM est défini : la web app ne l'embarque pas.

/** Liens vers l'extérieur (GitHub, e-mail…) : ouverts dans le navigateur ou la messagerie, pas dans la fenêtre de Nomina. */
function openExternalLinks() {
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0) return
    const link = e.target instanceof Element ? e.target.closest('a[href]') : null
    if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download')) return
    const url = new URL(link.href, location.href)
    if (!['http:', 'https:', 'mailto:'].includes(url.protocol) || url.origin === location.origin) return
    e.preventDefault()
    void openUrl(url.href)
  })
}

/**
 * Une nouvelle version publiée sur GitHub ? Rust la demande (la page, elle, n'a droit à aucune
 * connexion) et vérifie sa signature avant de l'installer. Une vérification qui échoue (hors
 * ligne, GitHub injoignable) ne dit rien : on réessaiera au prochain lancement.
 */
async function checkForUpdate() {
  let update
  try {
    update = await check()
  } catch {
    return
  }
  if (!update) return
  setUpdateState({ status: 'disponible', version: update.version }, async () => {
    setUpdateState({ status: 'installation' })
    try {
      let total = 0
      let received = 0
      await update.downloadAndInstall((event) => {
        if (event.event === 'Started') total = event.data.contentLength ?? 0
        if (event.event === 'Progress' && total > 0) {
          received += event.data.chunkLength
          setUpdateState({ status: 'installation', percent: Math.min(100, Math.round((received / total) * 100)) })
        }
      })
      await relaunch()
    } catch (e) {
      setUpdateState({ status: 'erreur', message: e instanceof Error ? e.message : String(e) })
    }
  })
}

export function setupTauri() {
  openExternalLinks()
  // Les tests e2e de la construction Tauri tournent dans un navigateur ordinaire, sans Rust.
  if (isTauri()) void checkForUpdate()
}
