import { ArrowRight, CheckCircle2, FileDown, FileText, Loader2, Undo2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { FileDropZone } from '@/components/FileDropZone'
import { Step } from '@/components/Step'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { plural } from '@/lib/format'
import { applyRenames, RenameError, type RenameOp } from '@/lib/rename/apply'
import { parseRenameLog, renameLogCsv, type ParsedLog } from '@/lib/rename/log'
import { cn } from '@/lib/utils'
import { downloadBlob } from '@/platform/download'
import { directoryTarget, removeEmptyFolders, type DirectoryListing } from '@/platform/fs-access'
import { buildUndoPlan, type UndoStatus } from './undo'

const STATUS: Record<UndoStatus, { label: string; className?: string; variant: 'outline' | 'secondary' | 'destructive' }> = {
  ok: { label: 'À remettre', variant: 'secondary' },
  deja: { label: 'Déjà à son ancien nom', variant: 'outline' },
  introuvable: { label: 'Introuvable dans le dossier', variant: 'outline', className: 'border-warning-border text-warning' },
  pris: { label: 'Ancien nom déjà pris', variant: 'destructive' },
  doublon: { label: 'Plusieurs lignes', variant: 'destructive' },
}

type Run =
  | { status: 'idle' }
  | { status: 'running'; done: number; total: number }
  | { status: 'done'; ops: RenameOp[] }
  | { status: 'error'; message: string; stranded?: { original: string; current: string }[] }

interface Props {
  listing: DirectoryListing
  /** Relit le dossier après l'annulation. */
  onChanged: () => Promise<void>
  onBusy: (busy: boolean) => void
}

/** Annuler un ancien renommage : on réimporte son journal CSV, chaque fichier reprend son ancien nom. */
export function UndoFromLog({ listing, onChanged, onBusy }: Props) {
  const [logFile, setLogFile] = useState<File>()
  const [log, setLog] = useState<ParsedLog>()
  const [logError, setLogError] = useState<string>()
  const [run, setRun] = useState<Run>({ status: 'idle' })

  const plan = useMemo(
    () => log && buildUndoPlan({ log, files: listing.files.map((f) => f.name), existing: listing.existing }),
    [log, listing],
  )
  const busy = run.status === 'running'

  const loadLog = async (file: File) => {
    setLogFile(file)
    setLog(undefined)
    setLogError(undefined)
    setRun({ status: 'idle' })
    try {
      setLog(parseRenameLog(await file.text()))
    } catch (e) {
      setLogError((e as Error).message)
    }
  }

  const undo = async () => {
    if (!plan?.ready) return
    const { ops, folders } = plan
    setRun({ status: 'running', done: 0, total: ops.length * 2 })
    onBusy(true)
    try {
      const applied = await applyRenames(directoryTarget(listing.handle), ops, {
        onProgress: (done, total) => setRun({ status: 'running', done, total }),
      })
      await removeEmptyFolders(listing.handle, folders)
      setRun({ status: 'done', ops: applied })
    } catch (e) {
      setRun(
        e instanceof RenameError
          ? { status: 'error', message: e.message, stranded: e.stranded }
          : { status: 'error', message: (e as Error).message },
      )
    }
    await onChanged()
    onBusy(false)
  }

  const counts: Partial<Record<UndoStatus, number>> = {}
  for (const item of plan?.items ?? []) counts[item.status] = (counts[item.status] ?? 0) + 1
  const blocked = (counts.pris ?? 0) + (counts.doublon ?? 0)

  return (
    <Step n={2} title="Annuler un renommage précédent">
      <p className="text-sm text-muted-foreground">
        Ajoute le journal CSV téléchargé après le renommage. Chaque fichier encore présent dans ce dossier sous son nouveau nom reprend
        son ancien nom, et les dossiers vidés sont supprimés.
      </p>
      <div className="max-w-md">
        <FileDropZone
          label="Journal du renommage"
          extensions={['.csv', '.txt']}
          icon={FileText}
          file={logFile}
          detail={log && `${plural(log.ops.length, 'ligne')}`}
          error={logError}
          busy={busy}
          onFile={loadLog}
        />
      </div>

      {plan && log && (
        <>
          {log.invalidLines.length > 0 && (
            <Alert>
              <AlertTitle>Lignes ignorées</AlertTitle>
              <AlertDescription>
                {log.invalidLines.length > 1 ? 'Les lignes' : 'La ligne'} {log.invalidLines.join(', ')} du journal{' '}
                {log.invalidLines.length > 1 ? 'n’ont' : 'n’a'} pas deux noms.
              </AlertDescription>
            </Alert>
          )}
          {blocked > 0 && (
            <Alert variant="destructive">
              <AlertTitle>{plural(blocked, 'fichier')} ne peu{blocked > 1 ? 'vent' : 't'} pas reprendre {blocked > 1 ? 'leur' : 'son'} nom</AlertTitle>
              <AlertDescription>
                {counts.pris && <p>Un autre fichier porte déjà l’ancien nom : renomme-le ou déplace-le d’abord.</p>}
                {counts.doublon && <p>Le même nom apparaît sur plusieurs lignes du journal : impossible de savoir laquelle suivre.</p>}
                <p>Les autres fichiers peuvent quand même être remis.</p>
              </AlertDescription>
            </Alert>
          )}
          <p className="text-sm">
            {plural(plan.ops.length, 'fichier')} à remettre à {plan.ops.length > 1 ? 'leur' : 'son'} ancien nom
            {counts.deja && `, ${counts.deja} déjà remis`}
            {counts.introuvable && `, ${counts.introuvable} introuvable${counts.introuvable > 1 ? 's' : ''}`}.
          </p>

          <div className="max-h-[28rem] overflow-auto rounded-md border">
            <Table>
              <TableHeader className="sticky top-0 bg-background">
                <TableRow>
                  <TableHead className="w-14">Ligne</TableHead>
                  <TableHead>Nom actuel</TableHead>
                  <TableHead className="w-6" aria-label="redevient" />
                  <TableHead>Ancien nom</TableHead>
                  <TableHead className="w-48">État</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {plan.items.map((item) => (
                  <TableRow key={item.line} className={cn(item.status !== 'ok' && 'text-muted-foreground')}>
                    <TableCell className="text-muted-foreground">{item.line}</TableCell>
                    <TableCell className="font-mono text-xs">{item.current}</TableCell>
                    <TableCell>
                      <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
                    </TableCell>
                    <TableCell className="font-mono text-xs">{item.original}</TableCell>
                    <TableCell>
                      <Badge variant={STATUS[item.status].variant} className={STATUS[item.status].className}>
                        {STATUS[item.status].label}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <Button onClick={undo} disabled={!plan.ready || busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Undo2 />}
            {run.status === 'running'
              ? `Annulation… ${run.done}/${run.total}`
              : `Remettre ${plural(plan.ops.length, 'fichier')} à ${plan.ops.length > 1 ? 'leur' : 'son'} ancien nom`}
          </Button>
        </>
      )}

      {run.status === 'done' && (
        <Alert>
          <CheckCircle2 />
          <AlertTitle>
            {plural(run.ops.length, 'fichier')} remis à {run.ops.length > 1 ? 'leur' : 'son'} ancien nom
          </AlertTitle>
          <AlertDescription>
            <Button
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => downloadBlob(renameLogCsv(run.ops), 'journal-annulation.csv', 'text/csv;charset=utf-8')}
            >
              <FileDown /> Télécharger le journal de l’annulation (CSV)
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {run.status === 'error' && (
        <Alert variant="destructive">
          <AlertTitle>Ça n’a pas marché</AlertTitle>
          <AlertDescription>
            <p>{run.message}</p>
            {run.stranded && run.stranded.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {run.stranded.map((s) => (
                  <li key={s.original}>
                    « {s.current} » devrait s’appeler « {s.original} »
                  </li>
                ))}
              </ul>
            )}
          </AlertDescription>
        </Alert>
      )}
    </Step>
  )
}
