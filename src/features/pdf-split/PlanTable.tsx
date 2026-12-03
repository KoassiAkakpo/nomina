import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { PlanItem } from './plan'

export function PlanTable({ items, numberLabel = 'Ligne' }: { items: PlanItem[]; numberLabel?: string }) {
  return (
    <div className="max-h-[28rem] overflow-auto rounded-md border">
      <Table>
        <TableHeader className="sticky top-0 bg-background">
          <TableRow>
            <TableHead className="w-12">{numberLabel}</TableHead>
            <TableHead className="w-20">Pages</TableHead>
            <TableHead>Nom du fichier</TableHead>
            <TableHead className="w-48">Remarques</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.n} className={item.notFound ? 'text-muted-foreground' : undefined}>
              <TableCell className="text-muted-foreground">{item.n}</TableCell>
              <TableCell className="text-muted-foreground">
                {item.range ? (item.range.start === item.range.end ? item.range.start : `${item.range.start}–${item.range.end}`) : item.notFound ? 'aucune' : '?'}
              </TableCell>
              <TableCell className="font-mono text-xs">
                {item.folder && <span className="text-muted-foreground">{item.folder}/</span>}
                {item.notFound ? item.fileName : <mark className="rounded-[3px] bg-label-soft px-1 text-foreground">{item.fileName}</mark>}
              </TableCell>
              <TableCell className="space-x-1 whitespace-normal">
                {item.empty.length > 0 && (
                  <Badge variant="outline" className="border-warning-border text-warning">
                    Vide : {item.empty.join(', ')}
                  </Badge>
                )}
                {item.notFound && <Badge variant="destructive">Introuvable dans le PDF</Badge>}
                {item.deduped && <Badge variant="secondary">Doublon renommé</Badge>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
