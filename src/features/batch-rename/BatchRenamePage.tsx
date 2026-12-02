import { useMemo, useState } from 'react'
import { dedupeFileNames, renderTemplate, sanitizeBaseName, splitExtension, TemplateSyntaxError } from '@/lib/template'

const SAMPLE_FILES = ['IMG_8921.jpg', 'IMG_8922.jpg', 'IMG_8961.jpg']

export function BatchRenamePage() {
  const [template, setTemplate] = useState('Séminaire Gorée {n:001}')

  const preview = useMemo(() => {
    try {
      const names = SAMPLE_FILES.map((file, i) => {
        const { base, ext } = splitExtension(file)
        const { output } = renderTemplate(template, { nom: base, ext: ext.slice(1), n: i + 1, date: new Date() })
        return sanitizeBaseName(output) + ext
      })
      return { names: dedupeFileNames(names) }
    } catch (e) {
      if (e instanceof TemplateSyntaxError) return { error: e.message }
      throw e
    }
  }, [template])

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-medium">Renommer des fichiers en masse</h2>
      <p className="text-slate-600">L’import de fichiers arrive bientôt. En attendant, tu peux tester un modèle de nom :</p>

      <label className="block">
        <span className="text-sm font-medium">Modèle</span>
        <input
          value={template}
          onChange={(e) => setTemplate(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm"
        />
      </label>
      <p className="text-xs text-slate-500">
        Variables : {'{nom}'} {'{ext}'} {'{n:001}'} {'{date:AAAA-MM-JJ}'}. Filtres : |maj |min |titre |sansaccents |sansespace |sansespace:-.
      </p>

      {'error' in preview ? (
        <p role="alert" className="text-sm text-red-600">{preview.error}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 text-sm">
          {SAMPLE_FILES.map((file, i) => (
            <li key={file} className="flex justify-between gap-4 px-3 py-2 font-mono">
              <span className="text-slate-500">{file}</span>
              <span>{preview.names[i]}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
