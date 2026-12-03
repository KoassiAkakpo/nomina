import { cn } from '@/lib/utils'

/** Un choix parmi quelques-uns, en pastilles. Ce sont de vrais boutons radio, regroupés sous `name`. */
export function ChoiceRow<T extends string>({
  name,
  options,
  value,
  onChange,
  className,
}: {
  name: string
  options: readonly (readonly [T, string])[]
  value: T
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <div className={cn('flex flex-wrap gap-2', className)}>
      {options.map(([v, label]) => (
        <label
          key={v}
          className={cn(
            'flex cursor-pointer items-center gap-2 rounded-full border bg-sheet py-1.5 pr-3.5 pl-2.5 text-sm transition-colors hover:bg-accent',
            'has-checked:border-primary has-checked:bg-secondary has-checked:font-semibold has-checked:text-primary',
            'has-focus-visible:ring-2 has-focus-visible:ring-ring',
          )}
        >
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />
          {label}
        </label>
      ))}
    </div>
  )
}
