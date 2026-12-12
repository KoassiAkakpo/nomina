import { useSyncExternalStore } from 'react'

// L'état des mises à jour de l'application installée, pour l'interface. La vérification elle-même
// est dans tauri.ts (application seulement) : dans la web app, rien ne change jamais cet état.

export type UpdateState =
  | { status: 'aucune' }
  | { status: 'disponible'; version: string }
  | { status: 'installation'; percent?: number }
  | { status: 'erreur'; message: string }

let state: UpdateState = { status: 'aucune' }
let installer: (() => Promise<void>) | undefined
const listeners = new Set<() => void>()

export function setUpdateState(next: UpdateState, install?: () => Promise<void>) {
  state = next
  if (install) installer = install
  listeners.forEach((l) => l())
}

/** Télécharge, installe et redémarre. */
export function installUpdate() {
  void installer?.()
}

/** « Plus tard » : on n'en reparle pas avant le prochain lancement. */
export function dismissUpdate() {
  setUpdateState({ status: 'aucune' })
}

export function useUpdateState(): UpdateState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state,
  )
}
