import { readFileSync, rmSync } from 'node:fs'

const LOG = 'test-results/csp-violations.log'

/** Avant la suite Tauri : repart d'un journal vide. Après : échoue si la CSP a bloqué quelque chose. */
export default function setup() {
  rmSync(LOG, { force: true })
  return () => {
    let log = ''
    try {
      log = readFileSync(LOG, 'utf8').trim()
    } catch {
      return
    }
    if (log) throw new Error(`La CSP de l'application a bloqué des ressources :\n${log}`)
  }
}
