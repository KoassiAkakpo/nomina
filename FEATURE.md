# Liste des fonctionnalités

L'application est une PWA qui tourne entièrement dans le navigateur : aucun fichier n'est envoyé sur un serveur, et elle fonctionne hors ligne une fois installée.

Statuts : ✅ fait · 🚧 en cours · 📋 prévu · 💡 idée pour plus tard

## Socle commun

### Moteur de modèles de noms ✅

Utilisé par toutes les fonctionnalités qui produisent des noms de fichiers.

- Variables : `{Nom}`, avec des noms de colonnes Excel qui peuvent contenir des espaces et des accents. La recherche tolère la casse, les accents et les espaces autour (`{prenom}` trouve la colonne « Prénom »).
- Formats : `{n:001}` pour un compteur sur 3 chiffres, `{date:JJ-MM-AAAA}` pour une date (jetons `AAAA`, `AA`, `MM`, `JJ`, `HH`, `mm`, `ss`).
- Filtres : `{Nom|maj}`, `|min`, `|titre`, `|sansaccents`, `|sansespace` (espaces remplacés par `_`) ou `|sansespace:-` (par `-`), qu'on peut enchaîner. Les espaces en début et fin sont supprimés, et plusieurs espaces de suite ne donnent qu'un seul séparateur.
- `{{` et `}}` pour écrire des accolades.
- Nettoyage des noms (caractères interdits, noms réservés de Windows, longueur maximale, séparateurs orphelins quand une case est vide) et ajout de « (2) », « (3) »… en cas de doublon.
- Aperçu avant de valider.

## Fonctionnalités principales

### Découpe individuelle et nominative de fichier PDF ✅

On upload un fichier PDF de plusieurs pages à découper individuellement. Chaque page (ou une suite de pages) du fichier est relative à une ligne dans un fichier Excel à uploader également. Une ou plusieurs colonnes du fichier Excel peuvent servir de base pour nommer les fichiers individuels en utilisant les noms des colonnes comme modèle de nom.

Fonctionnement :

1. On ajoute le PDF et le fichier Excel (.xlsx, .xls, .ods ou .csv), par glisser-déposer ou en cliquant. Si le classeur a plusieurs feuilles, on choisit la bonne.
2. On écrit le modèle de nom. Un clic sur une colonne l'insère à l'endroit du curseur. Variables en plus : `{n:001}` (numéro de ligne), `{pages}` (ex. 4-6), `{date:AAAA-MM-JJ}`. Une colonne Excel du même nom a la priorité.
3. L'aperçu montre, ligne par ligne, les pages et le nom du fichier, avec les cases vides et les doublons renommés.
4. On télécharge un ZIP avec tous les PDF.

Règles :

- Les pages sont réparties à parts égales et dans l'ordre (30 pages pour 10 lignes donnent 3 pages par fichier). Si le compte ne tombe pas juste, la découpe est bloquée avec une explication.
- Une variable qui ne correspond à aucune colonne bloque aussi la découpe (c'est presque toujours une faute de frappe).
- Les caractères `{ } | :` dans les en-têtes Excel sont remplacés par des espaces, pour que chaque colonne reste utilisable dans un modèle.
- Les PDF protégés par mot de passe sont refusés avec un message clair.

Pour les cas où la répartition n'est pas régulière, voir « Associer automatiquement les pages au bon nom » plus bas.

### Renommage en masse de plusieurs fichiers 🚧

Renommer plusieurs fichiers d'un coup en les important ou en ajoutant un dossier contenant ces fichiers. Le modèle de nom doit proposer plusieurs patterns à suivre.

Exemple : on peut avoir les fichiers comme IMG_8921.jpg, IMG_8922.jpg, IMG_8961.jpg… qu'on veut renommer en « Nom du fichier {pattern}.jpg ».

Deux modes selon le navigateur :

- **Chrome et Edge (ordinateur)** : on choisit un dossier et les fichiers sont renommés sur place.
- **Safari, Firefox, mobile** : on importe les fichiers et on télécharge un ZIP avec les nouveaux noms.

Fait : l'aperçu d'un modèle sur des noms d'exemple. Reste : l'import des fichiers, les deux modes ci-dessus.

## Fonctionnalités proposées

### Autour du PDF

- 📋 **Associer automatiquement les pages au bon nom** : lire le texte de chaque page et retrouver la ligne Excel correspondante (par exemple le nom imprimé sur une attestation). Ça évite les décalages si une page manque ou est en trop.
- 📋 **Découper selon les signets ou toutes les N pages.**
- 📋 **Fusionner des PDF**, et réorganiser, faire pivoter ou supprimer des pages.
- 📋 **Numéroter ou tamponner les pages** : numéro, date, filigrane « Copie ».

### Autour du renommage

- 📋 **Renommer à partir d'un fichier Excel** : une colonne avec l'ancien nom, une colonne avec le nouveau.
- 📋 **Ranger dans des dossiers selon un modèle**, par exemple `{date:AAAA}/{date:MM}/` ou une colonne Excel.
- 📋 **Historique et annulation** : un journal CSV « ancien nom → nouveau nom », qui permet de revenir en arrière.
- 📋 **Détecter les doublons** : même contenu, noms différents.
- 📋 **Modèles sauvegardés** : retrouver ses modèles préférés d'une session à l'autre.
- 📋 **Variables issues des photos** : date de prise de vue, appareil (données EXIF).

### Images

- 📋 **Convertir et compresser** : HEIC vers JPG, redimensionner pour le web.

### Plus tard, avec un petit serveur

- 💡 **Envoyer chaque PDF par e-mail** à l'adresse indiquée sur sa ligne Excel. Ça demande un backend, donc c'est pour une v2.
