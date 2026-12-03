import { Monitor, Moon, Sun } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useTheme, type ThemeChoice } from '@/platform/theme'

const OPTIONS = [
  { value: 'clair', label: 'Clair', Icon: Sun },
  { value: 'sombre', label: 'Sombre', Icon: Moon },
  { value: 'systeme', label: 'Comme l’ordinateur', Icon: Monitor },
] as const satisfies readonly { value: ThemeChoice; label: string; Icon: typeof Sun }[]

/** Thème clair, sombre ou celui du système. De vrais boutons radio, transparents, posés sur leur icône. */
export function ThemePicker({ className }: { className?: string }) {
  const { choice, setChoice } = useTheme()
  return (
    <fieldset className={cn('flex rounded-full border bg-sheet p-0.5', className)}>
      <legend className="sr-only">Thème</legend>
      {OPTIONS.map(({ value, label, Icon }) => (
        <label
          key={value}
          title={label}
          className={cn(
            'relative flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground',
            'has-checked:bg-secondary has-checked:text-primary',
            'has-focus-visible:ring-2 has-focus-visible:ring-ring',
          )}
        >
          <input type="radio" name="theme" value={value} checked={choice === value} onChange={() => setChoice(value)} className="absolute inset-0 size-full rounded-full opacity-0" />
          <Icon className="size-4" aria-hidden />
          <span className="sr-only">{label}</span>
        </label>
      ))}
    </fieldset>
  )
}
