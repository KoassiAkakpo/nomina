import { useSyncExternalStore } from 'react'
import { mergeTemplates, parseSavedTemplates, withoutTemplate, withTemplate, type TemplateLists } from '@/lib/saved-templates'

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

/** Vrai si c'est enregistré. Stockage plein ou bloqué : le modèle ne sera pas retrouvé, mais rien ne casse. */
function write(key: string, list: string[]): boolean {
  let ok = true
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(list))
  } catch {
    ok = false
  }
  listeners.forEach((l) => l())
  return ok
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

/** Les modèles de tous les outils, pour l'export. */
export function allSavedTemplates(): TemplateLists {
  const lists: TemplateLists = {}
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i)
      if (name?.startsWith(PREFIX)) lists[name.slice(PREFIX.length)] = read(name.slice(PREFIX.length))
    }
  } catch {
    // stockage bloqué : rien à exporter
  }
  return lists
}

/** Ajoute des modèles importés à ceux déjà enregistrés. */
export function importSavedTemplates(incoming: TemplateLists) {
  const result = mergeTemplates(allSavedTemplates(), incoming)
  const written = Object.entries(result.lists).map(([key, list]) => write(key, list))
  if (written.includes(false)) throw new Error('Le navigateur refuse d’enregistrer les modèles (stockage plein ou bloqué).')
  return result
}
