import { useSyncExternalStore } from 'react'

// Le thème choisi reste dans le navigateur (localStorage). Un petit script dans index.html
// l'applique avant le premier affichage, pour éviter un éclair de blanc en mode sombre :
// garde la même clé et les mêmes valeurs des deux côtés.

export type ThemeChoice = 'clair' | 'sombre' | 'systeme'

const KEY = 'nomina:theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'
/** Couleur de la barre du navigateur (PWA installée), celle du fond de chaque thème. */
const BAR_COLORS = { light: '#f5f6fa', dark: '#0f1226' }

const listeners = new Set<() => void>()
/** Choix de cette visite quand le stockage est bloqué. */
let fallback: ThemeChoice = 'systeme'

function read(): ThemeChoice {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'clair' || value === 'sombre' ? value : 'systeme'
  } catch {
    return fallback // stockage bloqué
  }
}

function systemIsDark(): boolean {
  return window.matchMedia(DARK_QUERY).matches
}

/** Met la classe `dark` sur <html> et accorde la couleur de la barre du navigateur. */
function apply(choice: ThemeChoice) {
  const dark = choice === 'sombre' || (choice === 'systeme' && systemIsDark())
  const root = document.documentElement
  if (root.classList.contains('dark') === dark) return
  // Sans ça, chaque bouton change de couleur à sa vitesse et la page passe par un mélange des deux thèmes.
  root.setAttribute('data-theme-switching', '')
  root.classList.toggle('dark', dark)
  root.style.colorScheme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? BAR_COLORS.dark : BAR_COLORS.light)
  void getComputedStyle(root).color // applique les nouvelles couleurs tout de suite, sans transition
  requestAnimationFrame(() => root.removeAttribute('data-theme-switching'))
}

function notify() {
  apply(read())
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    // Un autre onglet change le thème, ou l'ordinateur passe en sombre le soir.
    window.addEventListener('storage', notify)
    window.matchMedia(DARK_QUERY).addEventListener('change', notify)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      window.removeEventListener('storage', notify)
      window.matchMedia(DARK_QUERY).removeEventListener('change', notify)
    }
  }
}

export function useTheme() {
  const choice = useSyncExternalStore(subscribe, read, () => 'systeme' as const)
  return {
    choice,
    setChoice: (next: ThemeChoice) => {
      try {
        if (next === 'systeme') localStorage.removeItem(KEY)
        else localStorage.setItem(KEY, next)
      } catch {
        fallback = next // stockage bloqué : le thème vaut pour cette visite seulement
      }
      notify()
    },
  }
}
