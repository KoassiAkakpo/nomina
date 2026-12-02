import { useRef, useState } from 'react'
import { describePdfError } from '@/lib/pdf/errors'

export type Job<T> =
  | { status: 'idle' }
  | { status: 'running'; done: number; total: number }
  | { status: 'done'; value: T }
  | { status: 'error'; message: string }

/**
 * Un traitement asynchrone lancé à la demande (lecture du texte, des signets…), avec sa progression.
 * `reset()` rend caduc un traitement en cours : son résultat sera ignoré, par exemple quand
 * un autre PDF a été chargé entre-temps.
 */
export function useJob<T>() {
  const [state, setState] = useState<Job<T>>({ status: 'idle' })
  const id = useRef(0)

  const start = (run: (progress: (done: number, total: number) => void) => Promise<T>) => {
    const mine = ++id.current
    const live = () => mine === id.current
    setState({ status: 'running', done: 0, total: 0 })
    run((done, total) => live() && setState({ status: 'running', done, total }))
      .then((value) => live() && setState({ status: 'done', value }))
      .catch((e) => live() && setState({ status: 'error', message: describePdfError(e) }))
  }

  const reset = () => {
    id.current++
    setState({ status: 'idle' })
  }

  /** Vrai s'il faut (re)lancer le traitement : jamais lancé, ou échoué. */
  const needed = state.status === 'idle' || state.status === 'error'

  return { state, start, reset, needed, value: state.status === 'done' ? state.value : undefined }
}
