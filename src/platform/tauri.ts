import { openUrl } from '@tauri-apps/plugin-opener'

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

export function setupTauri() {
  openExternalLinks()
}
