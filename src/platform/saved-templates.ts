import { useSyncExternalStore } from 'react'
import { parseSavedTemplates, withoutTemplate, withTemplate } from '@/lib/saved-templates'

// Les modèles restent dans le navigateur (localStorage), sur cet ordinateur. Ils sont relus
// quand un autre onglet les modifie.

const PREFIX = 'nomina:modeles:'
const NONE: string[] = []

/** Dernière liste lue pour chaque clé : useSyncExternalStore veut la même référence tant que rien ne change. */
const cache = new Map<string, { raw: string | null; list: string[] }>()
const listeners = new Set<() => void>()

function read(key: string): string[] {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(PREFIX + key)
  } catch {
    return NONE // stockage bloqué (navigation privée stricte, réglages du navigateur)
  }
  const cached = cache.get(key)
  if (cached && cached.raw === raw) return cached.list
  const list = parseSavedTemplates(raw)
  cache.set(key, { raw, list })
  return list
}

function write(key: string, list: string[]) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(list))
  } catch {
    // Stockage plein ou bloqué : le modèle ne sera pas retrouvé, mais rien ne casse.
  }
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

/** Modèles enregistrés sous `key` (un par champ : renommage, dossiers, découpe…). */
export function useSavedTemplates(key: string) {
  const list = useSyncExternalStore(subscribe, () => read(key), () => NONE)
  return {
    list,
    save: (template: string) => write(key, withTemplate(read(key), template)),
    remove: (template: string) => write(key, withoutTemplate(read(key), template)),
  }
}
