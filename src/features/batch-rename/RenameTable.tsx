import { ArrowRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import type { RenameItem } from './plan'

export function RenameTable({ items }: { items: RenameItem[] }) {
  return (
    <div className="max-h-[28rem] overflow-auto rounded-md border">
      <Table>
        <TableHeader className="sticky top-0 bg-background">
          <TableRow>
            <TableHead className="w-12">N°</TableHead>
            <TableHead>Nom actuel</TableHead>
            <TableHead className="w-6" aria-label="devient" />
            <TableHead>Nouveau nom</TableHead>
            <TableHead className="w-40">Remarques</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item, i) => (
            <TableRow key={item.index}>
              <TableCell className="text-muted-foreground">{i + 1}</TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">{item.oldName}</TableCell>
              <TableCell>
                <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
              </TableCell>
              <TableCell className={cn('font-mono text-xs', item.unchanged && 'text-muted-foreground')}>
                {item.folder && <span className="text-muted-foreground">{item.folder}/</span>}
                {item.unchanged ? item.newName : <mark className="rounded-[3px] bg-label-soft px-1 text-foreground">{item.newName}</mark>}
              </TableCell>
              <TableCell className="space-x-1 whitespace-normal">
                {item.notInExcel && <Badge variant="outline">Absent de l’Excel</Badge>}
                {item.blank && <Badge variant="outline" className="border-warning-border text-warning">Nouveau nom vide</Badge>}
                {item.unchanged && !item.notInExcel && !item.blank && <Badge variant="outline">Inchangé</Badge>}
                {item.deduped && <Badge variant="secondary">Doublon renommé</Badge>}
                {item.empty.length > 0 && (
                  <Badge variant="outline" className="border-warning-border text-warning">
                    Vide : {item.empty.join(', ')}
                  </Badge>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
