import { CheckCircle2, CopyX, FileDown, Loader2, Search, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { Step } from '@/components/Step'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { findDuplicates, sha256, type DuplicateSearch } from '@/lib/duplicates'
import { formatSize, plural } from '@/lib/format'
import { applyRenames, RenameError, type RenameOp } from '@/lib/rename/apply'
import { renameLogCsv } from '@/lib/rename/log'
import { downloadBlob } from '@/platform/download'
import { directoryTarget, removeEmptyFolders, type DirectoryListing } from '@/platform/fs-access'
import { filesToSetAside, setAsidePlan } from './duplicates'

type Search =
  | { status: 'idle' }
  | { status: 'running'; done: number; total: number }
  /** `files` : la liste analysée. Si elle a changé depuis, le résultat ne vaut plus. */
  | { status: 'done'; files: File[]; result: DuplicateSearch }
  | { status: 'error'; message: string }

type Run =
  | { status: 'idle' }
  | { status: 'running'; label: string; done: number; total: number }
  | { status: 'moved'; ops: RenameOp[]; folder: string; newFolder: boolean; undone: boolean }
  | { status: 'removed'; count: number }
  | { status: 'error'; message: string; stranded?: { original: string; current: string }[] }

interface Props {
  files: File[]
  /** Mode dossier : les doublons sont déplacés dans un sous-dossier. Sinon, ils sont retirés de la liste. */
  listing?: DirectoryListing
  onRemove: (indices: number[]) => void
  onChanged: () => Promise<void>
  onBusy: (busy: boolean) => void
}

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' })

/** Trouver les fichiers au contenu identique et n'en garder qu'un par groupe. */
export function DuplicatesPanel({ files, listing, onRemove, onChanged, onBusy }: Props) {
  const [search, setSearch] = useState<Search>({ status: 'idle' })
  const [keep, setKeep] = useState<Record<number, number>>({})
  const [run, setRun] = useState<Run>({ status: 'idle' })

  const current = search.status === 'done' && search.files === files ? search.result : undefined
  const aside = current ? filesToSetAside(current.groups, keep) : []
  const plan = listing && current ? setAsidePlan(files.map((f) => f.name), aside, listing.existing) : undefined
  const wasted = aside.reduce((sum, i) => sum + files[i].size, 0)
  const busy = search.status === 'running' || run.status === 'running'

  const start = async () => {
    const analysed = files
    setKeep({})
    setRun({ status: 'idle' })
    setSearch({ status: 'running', done: 0, total: 0 })
    onBusy(true)
    try {
      // Un fichier à la fois en mémoire. L'empreinte est calculée dans le navigateur, rien n'est envoyé.
      const result = await findDuplicates(
        analysed,
        async (i) => sha256(await analysed[i].arrayBuffer()),
        (done, total) => setSearch({ status: 'running', done, total }),
      )
      setSearch({ status: 'done', files: analysed, result })
    } catch (e) {
      setSearch({ status: 'error', message: `Impossible de lire les fichiers : ${(e as Error).message}` })
    }
    onBusy(false)
  }

  const move = async (ops: RenameOp[], label: string, undo: boolean, folder: string, newFolder: boolean) => {
    if (!listing) return
    setRun({ status: 'running', label, done: 0, total: ops.length * 2 })
    onBusy(true)
    try {
      const applied = await applyRenames(directoryTarget(listing.handle), ops, {
        onProgress: (done, total) => setRun({ status: 'running', label, done, total }),
      })
      if (undo && newFolder) await removeEmptyFolders(listing.handle, [folder])
      setRun({ status: 'moved', ops: undo ? ops.map(({ from, to }) => ({ from: to, to: from })) : applied, folder, newFolder, undone: undo })
    } catch (e) {
      if (newFolder) await removeEmptyFolders(listing.handle, [folder])
      setRun(
        e instanceof RenameError
          ? { status: 'error', message: e.message, stranded: e.stranded }
          : { status: 'error', message: (e as Error).message },
      )
    }
    await onChanged()
    onBusy(false)
  }

  const remove = () => {
    setRun({ status: 'removed', count: aside.length })
    onRemove(aside)
  }

  return (
    <Step n={2} title="Chercher les doublons">
      <p className="text-sm text-muted-foreground">
        Compare le contenu des fichiers, quel que soit leur nom. Seuls les fichiers de même taille sont lus, et tout se passe sur cet
        ordinateur.{' '}
        {listing
          ? 'Tu choisis lequel garder dans chaque groupe : les autres sont déplacés dans un dossier « Doublons », rien n’est supprimé.'
          : 'Tu choisis lequel garder dans chaque groupe : les autres sont retirés de la liste, tes fichiers ne changent pas.'}
      </p>

      {!current && (
        <Button onClick={start} disabled={busy}>
          {search.status === 'running' ? <Loader2 className="animate-spin" /> : <Search />}
          {search.status === 'running'
            ? `Comparaison… ${search.done}/${search.total}`
            : search.status === 'done'
              ? 'La liste a changé : chercher à nouveau'
              : `Chercher parmi ${plural(files.length, 'fichier')}`}
        </Button>
      )}
      {search.status === 'error' && (
        <Alert variant="destructive">
          <AlertTitle>Ça n’a pas marché</AlertTitle>
          <AlertDescription>{search.message}</AlertDescription>
        </Alert>
      )}

      {current && current.groups.length === 0 && (
        <Alert>
          <CheckCircle2 />
          <AlertTitle>Aucun doublon</AlertTitle>
          <AlertDescription>Les {plural(files.length, 'fichier')} ont tous un contenu différent.</AlertDescription>
        </Alert>
      )}

      {current && current.groups.length > 0 && (
        <>
          <p className="text-sm">
            {current.groups.length > 1 ? `${current.groups.length} groupes` : '1 groupe'} de fichiers identiques :{' '}
            {plural(aside.length, 'doublon')} à écarter ({formatSize(wasted)}).
          </p>
          <div className="max-h-[28rem] space-y-3 overflow-auto">
            {current.groups.map((group, g) => {
              const kept = group.find((i) => !aside.includes(i))
              return (
                <fieldset key={group.join('-')} className="rounded-md border p-3">
                  <legend className="px-1 text-sm text-muted-foreground">
                    {plural(group.length, 'fichier')} identiques, {formatSize(files[group[0]].size)} chacun
                  </legend>
                  <ul className="space-y-1">
                    {group.map((i) => (
                      <li key={i}>
                        <label className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
                          <input type="radio" name={`garder-${g}`} checked={kept === i} onChange={() => setKeep((k) => ({ ...k, [g]: i }))} />
                          <span className="font-mono text-xs">{files[i].name}</span>
                          <span className="text-xs text-muted-foreground">modifié le {dateFormat.format(files[i].lastModified)}</span>
                          <span className={kept === i ? 'text-xs font-medium text-primary' : 'text-xs text-muted-foreground'}>
                            {kept === i ? 'gardé' : listing ? `vers ${plan?.folder ?? 'Doublons'}` : 'retiré'}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )
            })}
          </div>

          {plan?.conflict && (
            <Alert variant="destructive">
              <AlertTitle>Un fichier s’appelle déjà « {plan.conflict} »</AlertTitle>
              <AlertDescription>Impossible de créer le dossier des doublons à côté. Renomme ce fichier d’abord.</AlertDescription>
            </Alert>
          )}

          {listing ? (
            <Button onClick={() => plan && move(plan.ops, 'Déplacement…', false, plan.folder, plan.newFolder)} disabled={busy || !plan || Boolean(plan.conflict)}>
              {run.status === 'running' ? <Loader2 className="animate-spin" /> : <CopyX />}
              {run.status === 'running'
                ? `${run.label} ${run.done}/${run.total}`
                : `Mettre ${plural(aside.length, 'doublon')} de côté dans « ${plan?.folder ?? 'Doublons'} »`}
            </Button>
          ) : (
            <Button onClick={remove} disabled={busy}>
              <CopyX /> Retirer {plural(aside.length, 'doublon')} de la liste
            </Button>
          )}
        </>
      )}

      {run.status === 'removed' && (
        <Alert>
          <CheckCircle2 />
          <AlertTitle>{plural(run.count, 'doublon')} retiré{run.count > 1 ? 's' : ''} de la liste</AlertTitle>
          <AlertDescription>Ils ne seront pas dans le ZIP. Tu peux revenir au renommage.</AlertDescription>
        </Alert>
      )}
      {run.status === 'moved' && (
        <Alert>
          <CheckCircle2 />
          <AlertTitle>
            {run.undone
              ? 'Doublons remis à leur place'
              : `${plural(run.ops.length, 'doublon')} déplacé${run.ops.length > 1 ? 's' : ''} dans « ${run.folder} »`}
          </AlertTitle>
          <AlertDescription>
            <div className="mt-2 flex flex-wrap gap-2">
              {!run.undone && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => move(run.ops.map(({ from, to }) => ({ from: to, to: from })), 'Annulation…', true, run.folder, run.newFolder)}
                >
                  <Undo2 /> Annuler
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => downloadBlob(renameLogCsv(run.ops), 'journal-doublons.csv', 'text/csv;charset=utf-8')}
              >
                <FileDown /> Télécharger le journal (CSV)
              </Button>
            </div>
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
