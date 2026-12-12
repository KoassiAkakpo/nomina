import { Download, Loader2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { dismissUpdate, installUpdate, useUpdateState } from '@/platform/updates'

/** Dans l'application installée : propose la nouvelle version quand il y en a une. */
export function UpdateBanner() {
  const update = useUpdateState()
  if (update.status === 'aucune') return null

  return (
    <Alert className="mb-5" role="status">
      {update.status === 'installation' ? <Loader2 className="animate-spin" /> : <Download />}
      <AlertTitle>
        {update.status === 'disponible' && `Nomina ${update.version} est disponible`}
        {update.status === 'installation' && `Installation de la mise à jour${update.percent === undefined ? '…' : ` : ${update.percent} %`}`}
        {update.status === 'erreur' && 'La mise à jour n’a pas pu s’installer'}
      </AlertTitle>
      <AlertDescription>
        {update.status === 'disponible' && (
          <>
            <p>Le redémarrage ferme ce qui est en cours dans Nomina : termine d’abord ce que tu fais.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" onClick={installUpdate}>
                Installer et redémarrer
              </Button>
              <Button size="sm" variant="ghost" onClick={dismissUpdate}>
                Plus tard
              </Button>
            </div>
          </>
        )}
        {update.status === 'installation' && <p>Nomina redémarre tout seul à la fin.</p>}
        {update.status === 'erreur' && (
          <>
            <p>{update.message}</p>
            <Button size="sm" variant="ghost" className="mt-2" onClick={dismissUpdate}>
              Fermer
            </Button>
          </>
        )}
      </AlertDescription>
    </Alert>
  )
}
