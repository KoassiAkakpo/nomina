import { CircleHelp, Download, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { savesWithDialog, saveWord } from '@/platform/files'

export const REPOSITORY_URL = 'https://github.com/KoassiAkakpo/nomina'
/** La dernière version de l'application pour ordinateur, avec ses installeurs. */
export const DOWNLOAD_URL = `${REPOSITORY_URL}/releases/latest`
/** Dans l'application installée, inutile de proposer de la télécharger. */
const inApp = Boolean(import.meta.env.TAURI_ENV_PLATFORM)

const iconButton = cn(
  'flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
)

/** Logo de GitHub (Octicons « mark-github », licence MIT) : lucide n'a plus d'icônes de marques. */
function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className={className}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="font-semibold text-primary">{title}</h3>
      <div className="space-y-2 text-sm leading-relaxed">{children}</div>
    </section>
  )
}

const code = 'rounded bg-secondary px-1 py-0.5 font-mono text-[0.85em]'

function HelpContent() {
  return (
    <div className="space-y-6">
      <p className="text-sm leading-relaxed">
        {savesWithDialog
          ? 'Tout se passe sur ton ordinateur : tes fichiers ne sont envoyés nulle part, et l’application marche hors ligne.'
          : 'Tout se passe dans ton navigateur : tes fichiers ne sont envoyés nulle part. Une fois l’application installée, elle marche aussi hors ligne.'}{' '}
        Chaque outil avance par étapes numérotées, et un aperçu montre ce qui sera produit avant de {saveWord('télécharger')}.
      </p>

      <Section title="Découper un PDF">
        <p>Transforme un gros PDF en plusieurs fichiers, chacun avec son nom. Trois façons de découper :</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Un fichier par ligne d’un Excel</strong> : par exemple une attestation par participant. Les pages sont réparties à parts égales, ou d’après
            leur texte (le nom de la personne trouvé sur la page). Les PDF scannés peuvent passer par la reconnaissance de texte.
          </li>
          <li>
            <strong>Toutes les N pages</strong>, ou <strong>un fichier par signet</strong> : pas besoin d’Excel.
          </li>
        </ul>
        <p>
          Le nom se construit avec un modèle : clique sur une colonne pour l’insérer, par exemple <code className={code}>{'{n:001} {Nom|maj} {Prénom}'}</code>.
          Tu {saveWord('télécharges')} un ZIP, et un récapitulatif Excel si tu veux.
        </p>
      </Section>

      <Section title="Fusionner et organiser">
        <p>Ajoute un ou plusieurs PDF, et aussi des images (chacune devient une page A4). Leurs pages se mettent bout à bout.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Glisse les miniatures pour changer l’ordre, fais-les pivoter ou supprime-les. Maj+clic sélectionne plusieurs pages d’un coup.</li>
          <li>Au moment d’enregistrer : numéros de page, texte, filigrane, logo ou signature, et « Alléger le PDF » pour réduire son poids.</li>
          <li>Tu peux aussi {saveWord('télécharger')} les pages en images (JPG ou PNG).</li>
        </ul>
      </Section>

      <Section title="Renommer des fichiers">
        <p>Renomme d’un coup des dizaines ou des centaines de fichiers, des photos par exemple.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            {savesWithDialog
              ? 'Choisis un dossier : les fichiers sont renommés sur place, et tu peux annuler. Tu peux aussi ajouter des fichiers et enregistrer une copie renommée en ZIP.'
              : 'Avec Chrome ou Edge sur ordinateur, choisis un dossier : les fichiers sont renommés sur place, et tu peux annuler. Sinon, ajoute les fichiers et télécharge une copie renommée en ZIP.'}
          </li>
          <li>
            Le modèle de nom peut utiliser un numéro, la date, la date de prise de vue d’une photo, ou un fichier Excel « ancien nom, nouveau nom ».
          </li>
          <li>En option : ranger dans des sous-dossiers (par année et mois, par exemple) et chercher les fichiers en double.</li>
        </ul>
      </Section>

      <Section title="Convertir des images">
        <p>
          Convertis des photos (HEIC d’iPhone compris) en JPG, WebP ou PNG, et réduis leur taille si besoin. Les informations cachées (lieu, appareil, date)
          sont effacées.
        </p>
      </Section>

      {!inApp && (
        <Section title="L’application pour ordinateur">
          <p>
            Nomina existe aussi en application à installer, pour macOS, Windows et Linux. Elle renomme directement dans un dossier sur tous les
            systèmes, enregistre là où tu veux, et marche sans connexion dès l’installation.{' '}
            <a href={DOWNLOAD_URL} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-2">
              Télécharger l’application
            </a>
          </p>
        </Section>
      )}

      <Section title="Mes modèles">
        <p>
          Sous chaque champ de modèle, « Enregistrer ce modèle » le garde pour la prochaine fois. « Exporter mes modèles » crée un petit fichier à partager
          avec tes collègues, qu’ils ajoutent avec « Importer ».
        </p>
      </Section>
    </div>
  )
}

/** Lien vers le dépôt et bouton d'aide, à côté du choix du thème. */
export function HeaderLinks({ className }: { className?: string }) {
  return (
    <div className={cn('flex rounded-full border bg-sheet p-0.5', className)}>
      <a href={REPOSITORY_URL} target="_blank" rel="noreferrer" title="Code source sur GitHub" className={iconButton}>
        <GithubMark className="size-4" />
        <span className="sr-only">Code source sur GitHub</span>
      </a>
      {!inApp && (
        <a href={DOWNLOAD_URL} target="_blank" rel="noreferrer" title="Télécharger l’application pour ordinateur" className={iconButton}>
          <Download className="size-4" aria-hidden />
          <span className="sr-only">Télécharger l’application pour ordinateur</span>
        </a>
      )}
      <Dialog.Root>
        <Dialog.Trigger title="Aide" className={iconButton}>
          <CircleHelp className="size-4" aria-hidden />
          <span className="sr-only">Aide</span>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed top-1/2 left-1/2 z-50 flex max-h-[min(90vh,46rem)] w-[calc(100%-1.5rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border bg-sheet text-foreground shadow-[0_8px_32px_-8px_var(--sheet-shadow)]"
          >
            <div className="flex items-center justify-between gap-3 border-b px-5 py-4 sm:px-6">
              <Dialog.Title className="text-lg font-bold">Comment ça marche</Dialog.Title>
              <Dialog.Close title="Fermer" className={iconButton}>
                <X className="size-4" aria-hidden />
                <span className="sr-only">Fermer</span>
              </Dialog.Close>
            </div>
            <div className="overflow-y-auto px-5 py-5 sm:px-6">
              <HelpContent />
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
