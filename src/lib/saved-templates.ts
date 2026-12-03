// Modèles enregistrés par l'utilisateur, pour les retrouver d'une session à l'autre.

/** Au-delà, les plus anciens sont oubliés. */
export const MAX_SAVED_TEMPLATES = 12

/** Ajoute un modèle en tête de liste. S'il y était déjà, il remonte en tête. */
export function withTemplate(list: readonly string[], template: string, max = MAX_SAVED_TEMPLATES): string[] {
  const value = template.trim()
  if (!value) return [...list]
  return [value, ...list.filter((t) => t !== value)].slice(0, max)
}

export function withoutTemplate(list: readonly string[], template: string): string[] {
  return list.filter((t) => t !== template)
}

/** Relit ce qui a été stocké. Une valeur abîmée ou d'un autre format donne une liste vide, sans erreur. */
export function parseSavedTemplates(raw: string | null): string[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((t): t is string => typeof t === 'string' && t.trim() !== '').slice(0, MAX_SAVED_TEMPLATES) : []
  } catch {
    return []
  }
}

// Export et import : un petit fichier JSON avec les modèles de tous les outils, pour les partager entre collègues.

/** Les listes de modèles, par champ (`renommage`, `dossiers-decoupe`…). */
export type TemplateLists = Record<string, string[]>

const EXPORT_KIND = 'nomina-modeles'
const KEY_PATTERN = /^[a-z0-9-]+$/

/** Le contenu du fichier exporté. Les listes vides sont omises. */
export function exportTemplates(lists: TemplateLists): string {
  const modeles = Object.fromEntries(
    Object.entries(lists)
      .filter(([, list]) => list.length > 0)
      .sort(([a], [b]) => a.localeCompare(b)),
  )
  return JSON.stringify({ type: EXPORT_KIND, version: 1, modeles }, null, 2) + '\n'
}

export function countTemplates(lists: TemplateLists): number {
  return Object.values(lists).reduce((n, list) => n + list.length, 0)
}

/** Relit un fichier exporté. Lève une erreur au message lisible si ce n'en est pas un. */
export function parseTemplateExport(text: string): TemplateLists {
  let value: unknown
  try {
    value = JSON.parse(text.replace(/^﻿/, ''))
  } catch {
    throw new Error('Ce fichier n’est pas un export de modèles Nomina.')
  }
  if (typeof value !== 'object' || value === null || (value as { type?: unknown }).type !== EXPORT_KIND) {
    throw new Error('Ce fichier n’est pas un export de modèles Nomina.')
  }
  const { version, modeles } = value as { version?: unknown; modeles?: unknown }
  if (typeof version === 'number' && version > 1) {
    throw new Error('Ce fichier vient d’une version plus récente de Nomina. Recharge la page pour la mettre à jour.')
  }
  if (typeof modeles !== 'object' || modeles === null || Array.isArray(modeles)) return {}
  const lists: TemplateLists = {}
  for (const [key, list] of Object.entries(modeles)) {
    if (!KEY_PATTERN.test(key)) continue
    const parsed = parseSavedTemplates(JSON.stringify(list))
    if (parsed.length > 0) lists[key] = parsed
  }
  return lists
}

/**
 * Ajoute les modèles importés après ceux déjà là, sans doublon. La liste reste limitée à `max` :
 * les modèles de l'utilisateur passent avant ceux qu'il importe.
 */
export function mergeTemplates(current: TemplateLists, incoming: TemplateLists, max = MAX_SAVED_TEMPLATES) {
  const lists: TemplateLists = {}
  let added = 0
  let skipped = 0
  for (const [key, list] of Object.entries(incoming)) {
    const merged = [...(current[key] ?? [])]
    for (const template of list) {
      if (merged.includes(template)) continue
      if (merged.length >= max) skipped++
      else {
        merged.push(template)
        added++
      }
    }
    lists[key] = merged
  }
  return { lists, added, skipped }
}
