import { useId } from 'react'
import { Label } from '@/components/ui/label'
import type { Sheet } from '@/lib/excel/read'
import { plural } from '@/lib/format'

/** Choix de la feuille d'un classeur. N'affiche rien s'il n'y en a qu'une. */
export function SheetSelect({ sheets, value, onChange }: { sheets: Sheet[]; value: number; onChange: (index: number) => void }) {
  const id = useId()
  if (sheets.length < 2) return null
  return (
    <div className="flex items-center gap-2 text-sm">
      <Label htmlFor={id}>Feuille</Label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-8 rounded-md border border-input bg-transparent px-2"
      >
        {sheets.map((s, i) => (
          <option key={s.name} value={i}>
            {s.name} ({plural(s.rows.length, 'ligne')})
          </option>
        ))}
      </select>
    </div>
  )
}
