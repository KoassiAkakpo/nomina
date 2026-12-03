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
