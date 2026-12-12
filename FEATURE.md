# Nomina : liste des fonctionnalités

> Découpe, renomme et range tes fichiers, sans qu’ils quittent ton ordinateur.

L'application est une PWA qui tourne entièrement dans le navigateur : aucun fichier n'est envoyé sur un serveur, et elle fonctionne hors ligne une fois installée.

Statuts : ✅ fait · 🚧 en cours · 📋 prévu · 💡 idée pour plus tard

## Socle commun

### Moteur de modèles de noms ✅

Utilisé par toutes les fonctionnalités qui produisent des noms de fichiers.

- Variables : `{Nom}`, avec des noms de colonnes Excel qui peuvent contenir des espaces et des accents. La recherche tolère la casse, les accents et les espaces autour (`{prenom}` trouve la colonne « Prénom »).
- Formats : `{n:001}` (ou `{n:000}`) pour un compteur sur 3 chiffres, `{date:JJ-MM-AAAA}` pour une date (jetons `AAAA`, `AA`, `MM`, `JJ`, `HH`, `mm`, `ss`).
- Filtres : `{Nom|maj}`, `|min`, `|titre`, `|sansaccents`, `|sansespace` (espaces remplacés par `_`) ou `|sansespace:-` (par `-`), qu'on peut enchaîner. Les espaces en début et fin sont supprimés, et plusieurs espaces de suite ne donnent qu'un seul séparateur.
- `{{` et `}}` pour écrire des accolades.
- Nettoyage des noms (caractères interdits, noms réservés de Windows, longueur maximale, séparateurs orphelins quand une case est vide) et ajout de « (2) », « (3) »… en cas de doublon.
- Aperçu avant de valider.

## Fonctionnalités principales

### Découpe individuelle et nominative de fichier PDF ✅

On upload un fichier PDF de plusieurs pages à découper individuellement. Chaque page (ou une suite de pages) du fichier est relative à une ligne dans un fichier Excel à uploader également. Une ou plusieurs colonnes du fichier Excel peuvent servir de base pour nommer les fichiers individuels en utilisant les noms des colonnes comme modèle de nom.

On peut aussi découper sans Excel, voir « Découper toutes les N pages ou par signet » juste après.

Fonctionnement :

1. On ajoute le PDF et le fichier Excel (.xlsx, .xls, .ods ou .csv), par glisser-déposer ou en cliquant. Si le classeur a plusieurs feuilles, on choisit la bonne. On choisit ensuite comment répartir les pages (voir plus bas).
2. On écrit le modèle de nom. Un clic sur une colonne l'insère à l'endroit du curseur. Variables en plus : `{n:001}` (numéro de ligne), `{pages}` (ex. 4-6), `{date:AAAA-MM-JJ}`. Une colonne Excel du même nom a la priorité.
3. L'aperçu montre, ligne par ligne, les pages et le nom du fichier, avec les cases vides et les doublons renommés.
4. On télécharge un ZIP avec tous les PDF.

Deux façons de répartir les pages :

- **À parts égales, dans l'ordre** : 30 pages pour 10 lignes donnent 3 pages par fichier. Si le compte ne tombe pas juste, la découpe est bloquée avec une explication.
- **D'après le texte des pages** : on choisit une ou plusieurs colonnes (nom, prénom, matricule…). Chaque page va à la ligne dont toutes les valeurs apparaissent dans son texte, en mots entiers, sans tenir compte des majuscules ni des accents. Le PDF peut être dans le désordre, et une page en trop ou en moins ne décale plus rien.

Règles du mode texte :

- Une page où rien n'est reconnu rejoint le fichier précédent (la page 2 d'une attestation ne répète pas toujours le nom). Les pages avant la première page reconnue sont mises de côté et signalées.
- Si plusieurs lignes sont reconnues sur une page, la correspondance la plus longue gagne (« Awa Diop » plutôt que « Diop »). À égalité, la découpe est bloquée : il faut ajouter une colonne pour distinguer.
- Une ligne trouvée à deux endroits séparés du PDF bloque aussi la découpe.
- Une ligne introuvable ne bloque pas : elle est signalée dans l'aperçu et aucun fichier n'est créé pour elle.
- **Scans** : quand des pages n'ont pas de texte (PDF scanné), Nomina propose d'en reconnaître le texte (OCR, en français), sur l'ordinateur. Seules les pages sans texte passent par l'OCR, on peut arrêter en cours de route, et le moteur (environ 5 Mo) n'est téléchargé, depuis Nomina, qu'au premier scan, puis gardé pour le hors ligne. Une lettre mal lue peut empêcher de reconnaître un nom : la ligne est alors signalée comme introuvable.

Règles communes :

- Une variable qui ne correspond à aucune colonne bloque aussi la découpe (c'est presque toujours une faute de frappe).
- Les caractères `{ } | :` dans les en-têtes Excel sont remplacés par des espaces, pour que chaque colonne reste utilisable dans un modèle.
- Les PDF protégés par mot de passe sont refusés avec un message clair.

### Découper toutes les N pages ou par signet ✅

Dans le même outil, on choisit d'abord comment découper : « Un fichier par ligne d'un Excel » (ci-dessus), « Toutes les N pages » ou « Un fichier par signet ». Les deux derniers n'ont pas besoin d'Excel.

- **Toutes les N pages** : on indique le nombre de pages par fichier. Le dernier fichier peut en avoir moins (5 pages par 2 donnent 2, 2 et 1).
- **Par signet** : chaque signet du PDF (le sommaire cliquable) donne un fichier, de sa page jusqu'au signet suivant. Si le sommaire a plusieurs niveaux, on choisit jusqu'où descendre (signets principaux, chapitres, sections…). Le niveau proposé est le premier qui donne au moins deux fichiers, pour qu'un PDF dont le seul signet principal est le titre soit découpé par chapitres.
- Variables du modèle : `{nom}` (nom du PDF sans extension), `{n:01}`, `{pages}`, `{date:AAAA-MM-JJ}`, et `{signet}` (titre du signet) pour la découpe par signet. Modèles proposés : `{nom} p{pages}` et `{n:00} {signet}`.
- Les pages avant le premier signet sont mises de côté et signalées. Deux signets sur la même page ne donnent qu'un fichier, celui du premier, et l'autre est signalé.
- Un PDF sans signets est refusé dans ce mode, avec un message qui propose la découpe toutes les N pages.

### Fusionner et organiser des PDF ✅

Un onglet à part. On ajoute un ou plusieurs PDF (glisser-déposer ou clic, plusieurs d'un coup) : leurs pages sont mises bout à bout, dans l'ordre d'ajout. Avec un seul fichier, l'outil sert à réorganiser, faire pivoter ou supprimer des pages.

- Chaque page s'affiche en miniature, avec sa position et son origine (fichier, numéro de page).
- On déplace une page en la glissant, ou avec les flèches (utilisables au clavier).
- On fait pivoter une page d'un quart de tour à gauche ou à droite, ou toutes les pages d'un coup.
- Une page supprimée reste affichée, barrée, pour pouvoir la remettre. « Tout remettre comme au départ » annule tout.
- **Sélection de plusieurs pages** : une case sur chaque miniature (ou un clic sur la miniature), Maj+clic pour prendre toutes les pages entre deux, « Tout sélectionner », Échap pour désélectionner. Une barre permet alors de mettre la sélection au début ou à la fin, de la faire pivoter, de la supprimer ou de la remettre. Glisser une page sélectionnée déplace toute la sélection, dans son ordre.
- On peut retirer un fichier de la liste : ses pages disparaissent.
- Un fichier illisible ou protégé est signalé dans la liste sans bloquer les autres.
- Nom proposé : « <premier fichier> - fusionné » (ou « - modifié » avec un seul fichier), modifiable. On télécharge un seul PDF.

Numéros et tampons, ajoutés au moment d'enregistrer :

- **Numéroter les pages** : texte du numéro au choix (`{n}`, `{n}/{total}`, `Page {n} sur {total}`…), position (coins ou centre, en haut ou en bas), taille, premier numéro, et option « pas de numéro sur la première page » pour une couverture.
- **Texte sur chaque page** : par exemple `Copie du {date:JJ/MM/AAAA}` ou « Confidentiel », avec position et taille.
- **Filigrane** : un texte en gris, en travers de chaque page (« COPIE » par défaut), plus ou moins marqué.
- Les textes utilisent le moteur de modèles : variables `{n}`, `{total}`, `{date}`, et tous les filtres. Une erreur dans un modèle bloque l'enregistrement, avec un message clair.
- L'aperçu montre le texte de chaque tampon sur la première page.
- Les tampons suivent l'orientation visible de chaque page : sur une page pivotée, « en bas au centre » reste en bas au centre de ce qu'on voit.
- **Autres alphabets** : l'arabe, l'hébreu, le grec, le cyrillique et les lettres africaines comme ŋ, ɓ, ɗ ou ƴ s'écrivent avec une police Noto. Les lettres arabes sont liées, voyelles et points compris, et un texte qui mêle les deux sens (« نسخة 2026 », un mot arabe dans une phrase française) s'affiche dans le bon ordre. Seules les lettres utilisées sont mises dans le PDF, qui reste léger. La police n'est téléchargée (depuis Nomina) qu'au premier tampon qui en a besoin, puis gardée pour le hors ligne. Un texte en alphabet latin simple n'en a pas besoin. Les emoji et les écritures asiatiques sont encore remplacés par « ? ».

### Renommage en masse de plusieurs fichiers ✅

Renommer plusieurs fichiers d'un coup en les important ou en ajoutant un dossier contenant ces fichiers. Le modèle de nom doit proposer plusieurs patterns à suivre.

Exemple : on peut avoir les fichiers comme IMG_8921.jpg, IMG_8922.jpg, IMG_8961.jpg… qu'on veut renommer en « Nom du fichier {pattern}.jpg ».

Deux modes :

- **Renommer directement dans un dossier** (Chrome et Edge sur ordinateur) : on choisit un dossier, les fichiers sont renommés sur place. Juste après, on peut annuler le renommage et télécharger un journal CSV « ancien nom ; nouveau nom » (lisible dans Excel).
- **Importer des fichiers** (tous les navigateurs) : on ajoute des fichiers ou un dossier entier, ou on les glisse dans la zone. On télécharge un ZIP avec une copie renommée, les originaux ne changent pas.

Le nom :

- Modèles prêts à l'emploi : « Texte + numéro », « Date + numéro », « Nom d'origine + date », « Nettoyer le nom » (sans accents, minuscules, tirets à la place des espaces).
- Variables : `{nom}` (nom d'origine sans extension), `{n:001}` (numéro), `{date:AAAA-MM-JJ}` (date du jour), `{datefichier:AAAA-MM-JJ}` (date de modification du fichier), `{ext}`, et pour les photos `{dateprise:AAAA-MM-JJ}` et `{appareil}`. Tous les filtres du moteur de modèles marchent.
- Options : ordre de numérotation (nom, date de modification ou ordre d'ajout), premier numéro, « remplacer tel texte par tel texte » dans `{nom}`, extension en minuscules.
- L'aperçu montre l'ancien et le nouveau nom de chaque fichier, avec les fichiers inchangés et les doublons renommés.

Renommer d'après un fichier Excel (à l'étape « Le nouveau nom », option « D'après un fichier Excel ») :

- Une ligne par fichier : une colonne avec le nom actuel, avec ou sans l'extension, sans tenir compte des majuscules. La colonne est devinée (celle qui retrouve le plus de fichiers) et peut être changée.
- Le nouveau nom est un modèle qui utilise les colonnes de la ligne : `{Nouveau nom}` pour le cas simple « ancien nom ; nouveau nom » (proposé d'office si une colonne s'appelle ainsi), ou `{n:01} {Nom|maj} {Prénom}` pour le construire. Les variables `{nom}`, `{n}`, `{date}`… restent disponibles, mais une colonne du même nom a la priorité.
- Si le nouveau nom contient déjà l'extension (« Awa Ba.jpg »), elle n'est pas doublée.
- Les fichiers absents de l'Excel, ou dont le nouveau nom est vide, gardent leur nom. Aucun autre fichier ne peut le leur prendre.
- Les lignes de l'Excel sans fichier sont listées dans l'aperçu.
- Un fichier visé par plusieurs lignes (le même nom deux fois, ou « rapport.pdf » et « rapport ») bloque le renommage.
- Ça marche dans les deux modes : directement dans un dossier, ou en ZIP.

Règles :

- Le tri par nom tient compte des nombres : IMG_10 passe avant IMG_8921.
- L'extension d'origine est toujours gardée.
- Les fichiers cachés et système (.DS_Store, Thumbs.db, desktop.ini) sont laissés de côté.
- En mode dossier, seuls les fichiers du premier niveau sont renommés. Les sous-dossiers et fichiers ignorés gardent leur nom, et aucun fichier ne peut prendre leur nom (on ajoute « (2) »).
- Le renommage se fait en deux temps (nom temporaire, puis nom final). Échanger deux noms ou ne changer que la casse marche donc sans souci. Si une étape échoue, tout est remis comme avant.
- Avec « Ajouter un dossier », les fichiers des sous-dossiers sont tous mis à plat dans le ZIP.

### Variables des photos ✅

Dans l'outil de renommage, pour les photos JPEG et HEIC (appareils photo et téléphones) :

- `{dateprise:AAAA-MM-JJ}` : date de prise de vue, avec tous les formats de date. `{appareil}` : marque et modèle, sans répéter la marque (« Apple iPhone 13 », « NIKON D750 »).
- Nouvel ordre de numérotation « Date de prise de vue », pour numéroter dans l'ordre chronologique des photos venues de plusieurs appareils. Un fichier sans cette date est classé à sa date de modification.
- Modèles proposés : « Prise de vue + numéro » pour le nom, « Prise de vue : année / mois » pour les dossiers.
- Les informations sont lues dès l'ajout des fichiers, seulement au début de chaque photo, sans rien envoyer. L'aperçu attend la fin de la lecture si le modèle en a besoin.
- Un fichier sans date de prise de vue (capture d'écran, photo envoyée par une messagerie, retouchée) est signalé : la date est vide dans son nom, et l'aperçu propose `{datefichier}` à la place.

### Mes modèles ✅

Sous chaque champ de modèle (nom, nom d'après Excel, dossier, et nom de la découpe pour chaque façon de découper) : bouton « Enregistrer ce modèle ».

- Les modèles enregistrés s'affichent dans « Mes modèles ». Un clic remet le modèle dans le champ, la croix l'oublie.
- Chaque champ a sa propre liste, car les variables ne sont pas les mêmes (`{datefichier}` dans le renommage, les colonnes Excel dans la découpe…).
- Les modèles restent dans le navigateur, sur cet ordinateur, et sont retrouvés à la visite suivante, même hors ligne. Les 12 derniers sont gardés.
- Un modèle qui contient une erreur ne peut pas être enregistré.

### Chercher les doublons ✅

Dans l'outil de renommage, dès qu'il y a au moins deux fichiers : bouton « Chercher les doublons ». Il trouve les fichiers au contenu identique, quel que soit leur nom.

- Seuls les fichiers qui ont la même taille qu'un autre sont lus, un à la fois. Leur contenu est comparé par une empreinte (SHA-256) calculée dans le navigateur : rien n'est envoyé. Les fichiers vides sont ignorés.
- Chaque groupe de fichiers identiques s'affiche avec la date de modification de chaque fichier. Le plus ancien est gardé par défaut, on peut en choisir un autre.
- Le résumé donne le nombre de doublons et la place qu'ils prennent.
- **Dans un dossier** (Chrome et Edge) : les doublons sont déplacés dans un sous-dossier « Doublons », rien n'est supprimé. Un dossier « Doublons » existant est réutilisé, sans écraser ce qu'il contient. On peut annuler juste après (le dossier est supprimé s'il est vide) ou télécharger le journal CSV, qui sert aussi à « Annuler un renommage précédent ».
- **Fichiers importés** : les doublons sont retirés de la liste, ils ne seront pas dans le ZIP. Les fichiers d'origine ne changent pas.

### Annuler un renommage précédent ✅

Dans le mode « Renommer directement dans un dossier », après avoir choisi le dossier : bouton « Annuler un renommage précédent ». On ajoute le journal CSV téléchargé après le renommage, et chaque fichier reprend son ancien nom.

- Le journal peut avoir été ouvert et réenregistré dans Excel : séparateur `;`, `,` ou tabulation, avec ou sans en-tête, lignes vides ignorées.
- L'aperçu montre l'état de chaque ligne : « À remettre », « Déjà à son ancien nom » (annulation déjà faite), « Introuvable dans le dossier », « Ancien nom déjà pris » (un autre fichier, qui ne bouge pas, porte ce nom) ou « Plusieurs lignes » (le même nom cité deux fois dans le journal).
- Seuls les fichiers « À remettre » sont renommés, les autres sont laissés tels quels. Les échanges de noms et les changements de casse marchent, comme pour le renommage.
- Les fichiers rangés dans des sous-dossiers reviennent à la racine, et les dossiers vidés sont supprimés.
- Si une étape échoue, tout est remis comme avant. On peut télécharger le journal de l'annulation.

### Ranger dans des dossiers ✅

Une option « Ranger dans des dossiers » dans le renommage et dans la découpe de PDF, avec son propre modèle, à côté du modèle de nom.

- Le modèle utilise les mêmes variables et filtres que le nom. Un `/` crée un sous-dossier : `{datefichier:AAAA}/{datefichier:MM}` range par année puis par mois, `{Service}` crée un dossier par valeur d'une colonne Excel.
- Exemples en un clic dans le renommage : « Année / mois », « Année », « Type de fichier » (`{ext|maj}`). Dans la découpe, le modèle proposé est la première colonne de l'Excel (ou `{nom}` sans Excel).
- L'aperçu montre le dossier devant chaque nom, et le nombre de dossiers à créer.
- Les doublons sont évités dossier par dossier : deux « Diop.pdf » dans deux dossiers différents gardent leur nom.
- Comme sur macOS et Windows, « Dakar » et « dakar » sont le même dossier : la première orthographe gagne, ou celle du dossier qui existe déjà.
- Si le modèle ne donne rien pour un fichier (case Excel vide), il reste à la racine. Les niveaux « . » et « .. » sont ignorés : on ne sort jamais du dossier choisi.
- En ZIP, les dossiers sont dans le ZIP. Directement dans un dossier (Chrome et Edge), les sous-dossiers sont créés, et le contenu des sous-dossiers existants est pris en compte pour éviter d'écraser un fichier. Un fichier qui porte déjà le nom d'un dossier à créer bloque, avec une explication.
- L'annulation remet les fichiers à la racine et supprime les dossiers créés, s'ils sont vides.

### Convertir et compresser des images ✅

Un onglet à part, « Convertir des images ». On ajoute des images (glisser-déposer ou clic, plusieurs d'un coup) : JPG, PNG, WebP, GIF, BMP, AVIF et HEIC (photos d'iPhone).

- Chaque image s'affiche en miniature dans l'aperçu, HEIC compris, pour vérifier qu'on a pris les bonnes. Une image illisible montre une icône à la place.

- Format de sortie : JPG, WebP ou PNG (sans perte). Qualité au choix pour JPG et WebP : haute, équilibrée ou légère.
- Taille : d'origine, ou réduite pour que le plus grand côté fasse 2560, 1920, 1280 ou 800 pixels. Une image n'est jamais agrandie ni déformée.
- La rotation indiquée par l'appareil est appliquée. Les informations de la photo (date, appareil, lieu) ne sont pas gardées, ce qui évite de dévoiler où une photo a été prise.
- En JPG, la transparence devient un fond blanc.
- Si une image est déjà plus légère dans le même format et à la même taille, elle est gardée telle quelle.
- Le nom est gardé, seule l'extension change. Deux images au même nom (« IMG_1.HEIC » et « IMG_1.jpg ») donnent « IMG_1.jpg » et « IMG_1 (2).jpg ».
- Une seule image se télécharge directement, plusieurs dans un ZIP. Après la conversion, le tableau montre la taille avant et après, et les dimensions de chaque image, avec le gain total.
- Une image illisible est signalée dans le tableau et laissée hors du ZIP, sans bloquer les autres. Les fichiers qui ne sont pas des images sont refusés à l'ajout.
- Le HEIC passe par libheif (licence LGPL-3.0, mentionnée dans l'outil), car seul Safari sait le lire. Ce décodeur (environ 3 Mo) n'est téléchargé qu'au premier fichier HEIC, puis gardé pour le hors ligne.

## v2 : application installable (Tauri) 📋

Nomina devient aussi une application à installer sur Windows, macOS et Linux, construite avec Tauri (Rust). La web app reste en ligne et continue de marcher comme aujourd'hui : les deux partagent la même interface et la même logique (React et TypeScript), Tauri ne fait qu'envelopper l'interface dans une fenêtre et ajouter une couche Rust pour ce que le navigateur ne permet pas.

Ce que l'application installée apporte :

- **Renommer directement dans un dossier sur tous les systèmes**, pas seulement avec Chrome et Edge. Les fichiers sont renommés par Rust, avec le même moteur en deux temps et la même annulation.
- **Enregistrer où on veut** : une vraie fenêtre « Enregistrer sous », et la possibilité d'écrire les PDF découpés directement dans un dossier au lieu d'un ZIP.
- **Glisser un dossier** dans la fenêtre, avec ses sous-dossiers.
- **Tout est inclus à l'installation** (reconnaissance de texte, décodeur HEIC, polices) : rien à télécharger au premier usage, hors ligne dès le départ.
- **Une garantie de plus pour la confidentialité** : l'application peut interdire toute connexion réseau, sauf la vérification des mises à jour.
- **Mises à jour** proposées dans l'application, publiées sur GitHub (pas de serveur à nous).

Étapes prévues :

1. ✅ **Préparer la web app** (fait) : lancer aussi les tests e2e dans WebKit, le moteur que Tauri utilise sur macOS et Linux, et corriger ce qui diffère. Par exemple, WebKit ne sait pas encoder le WebP. Regrouper ce qui touche aux fichiers (téléchargement, accès à un dossier) derrière une interface commune, pour pouvoir brancher la version Tauri à côté de la version navigateur. Fait : tous les tests passent aussi dans WebKit. Dans Safari, le WebP est grisé avec une explication au lieu d'échouer après coup, Échap désélectionne bien les pages de la fusion, et les JPEG produits n'emportent plus le petit bloc EXIF qu'y ajoute WebKit.
2. ✅ **La fenêtre Tauri** (fait) : un dossier `src-tauri/` qui reprend la même construction Vite. Pas de service worker dans l'application installée (tout est déjà dans le programme), icônes générées depuis le logo. Fait : l'application macOS pèse 10 Mo, avec la reconnaissance de texte, le décodeur HEIC et les polices. Elle interdit toute connexion vers l'extérieur, les liens s'ouvrent dans le navigateur, et ce qu'elle produit va dans le dossier Téléchargements en attendant l'étape 3. Le HEIC est lu directement par macOS, sans télécharger libheif.
3. ✅ **Les fichiers en natif** (fait) : choix de dossier, renommage sur place et « Enregistrer sous », par des commandes Rust. La web app garde sa version actuelle. Fait : dans l'application, « Choisir un dossier » marche sur tous les systèmes, avec le même moteur en deux temps, l'annulation, le journal et la recherche de doublons. Les fichiers du dossier sont lus sur le disque à la demande (le début seulement pour la date de prise de vue), jamais chargés d'un coup. Tout ce que Nomina produit passe par une fenêtre « Enregistrer sous », qui s'ouvre la fois suivante dans le dernier dossier choisi. L'application ne touche qu'aux dossiers que l'utilisateur a choisis : un chemin qui en sortirait est refusé. Reste pour plus tard : glisser un dossier dans la fenêtre (il faut que Tauri gère le dépôt de fichiers, ce qui casserait le glisser-déposer des pages de la fusion sous Windows), et écrire les PDF découpés directement dans un dossier au lieu d'un ZIP.
4. ✅ **Rust là où il aide** (fait) : encodage WebP sur macOS et Linux, empreintes des doublons plus rapides sur de gros dossiers. La logique de Nomina (modèles de noms, découpe, plans) reste en TypeScript, partagée avec la web app, et n'est pas réécrite. Fait : dans l'application, « Convertir des images » propose le WebP sur tous les systèmes. Le moteur décode et redimensionne comme avant, puis libwebp (par Rust) encode quand le moteur ne sait pas le faire. Pour chercher les doublons d'un dossier, Rust calcule les empreintes directement sur le disque : les fichiers ne traversent plus l'interface, ce qui compte sur un dossier de plusieurs gigaoctets. L'application passe de 10,1 à 10,5 Mo.
5. 🚧 **Distribution** : construction automatique pour les trois systèmes sur GitHub, installeurs (.msi, .dmg, .AppImage ou .deb), mises à jour, et liens de téléchargement sur le site. Pour éviter les avertissements de sécurité à l'installation, il faudra signer l'application : un compte développeur Apple (99 $ par an) pour macOS, un certificat de signature pour Windows. Fait : le workflow « Publier une version » construit macOS (une seule application pour les Mac Intel et Apple), Windows et Linux, et prépare une version en brouillon sur GitHub avec les installeurs (en français sous Windows). Au lancement, l'application regarde s'il existe une version plus récente et propose « Installer et redémarrer ». Rust vérifie la signature de la mise à jour avant de l'installer, la page n'a toujours droit à aucune connexion. La version 0.1.0 est publiée sur GitHub, et le site propose de télécharger l'application (une icône dans l'en-tête, et une rubrique dans l'aide). Reste : signer avec le compte développeur Apple (prévu avant la fin de l'année : le workflow s'en sert dès que ses secrets sont ajoutés) et un certificat pour Windows.

## Fonctionnalités proposées

### Autour du PDF

- ✅ **Associer automatiquement les pages au bon nom** : fait, c'est le mode « D'après le texte des pages » de la découpe.
- ✅ **Reconnaître le texte des PDF scannés** (OCR) : fait, dans le mode « D'après le texte des pages ».
- ✅ **Découper selon les signets ou toutes les N pages** : fait, voir plus haut.
- ✅ **Fusionner des PDF**, et réorganiser, faire pivoter ou supprimer des pages : fait, voir plus haut.
- ✅ **Sélection de plusieurs pages** dans l'outil de fusion : fait, voir plus haut.
- ✅ **Numéroter ou tamponner les pages** : fait, dans l'outil de fusion.
- ✅ **Tampons avec d'autres alphabets** : fait, dans l'outil de fusion (arabe, hébreu, grec, cyrillique, lettres africaines).
- ✅ **Images vers PDF et PDF vers images** : l'outil de fusion accepte des images (JPG, PNG, WebP, HEIC) à côté des PDF. Chacune devient une page A4 dans le sens de la photo (portrait ou paysage), redressée, sans ses métadonnées. À l'étape « Enregistrer », « Ou les pages en images » rend chaque page finale (pivotée, numérotée, tamponnée) en JPG ou PNG, à 150 ou 300 dpi, dans un ZIP (ou une seule image pour une page).
- ✅ **Tampon image** : dans l'outil de fusion, « Ajouter une image » pose un logo ou une signature (PNG, JPG ou WebP) sur toutes les pages, la première ou la dernière, dans un coin ou au centre d'un bord, à la largeur voulue en cm. La transparence d'un PNG est gardée, la rotation d'une photo prise au téléphone aussi, et l'image n'est embarquée qu'une fois dans le PDF.
- ✅ **Compresser un PDF** : dans l'outil de fusion, « Alléger le PDF » (légère, moyenne ou forte) réduit les photos et les scans en couleur ou en gris et les réenregistre en JPEG. Le texte, les dessins et la mise en page ne bougent pas, la transparence est gardée, et une image n'est remplacée que si elle y gagne au moins 10 %. Les images CMJN, 1 bit ou masquées restent telles quelles. Un message dit combien d'images ont été allégées et le gain.

- 📋 **Plusieurs pages par feuille** (N-up) : dans l'outil de fusion, 2, 4, 6 ou 9 pages par feuille A4, dans l'ordre de lecture (lignes, ou colonnes au choix), avec une marge et un trait de séparation en option. L'orientation de la feuille est choisie pour que les pages soient le plus grandes possible. Le texte reste net et sélectionnable : chaque page est posée telle quelle, réduite, pas transformée en image. Les liens et les champs de formulaire des pages d'origine ne suivent pas.
- 📋 **Changer la taille des pages** : dans l'outil de fusion, A4, A5, A3 ou Lettre US. Le contenu est agrandi ou réduit pour remplir la nouvelle taille sans être déformé, et centré si les proportions diffèrent (A4 vers Lettre). A4 et A5 ont les mêmes proportions : rien n'est perdu ni rogné. Le sens de chaque page (portrait ou paysage) est gardé. Ça partage son calcul avec « Plusieurs pages par feuille ».
- 📋 **Aplatir un PDF** : dans l'outil de fusion, les champs de formulaire remplis et les annotations (commentaires, surlignages, tampons, signatures dessinées) deviennent une partie de la page. Personne ne peut plus les modifier, et ils s'affichent pareil dans tous les lecteurs. Une seconde option, « Aplatir en images », transforme chaque page en image, comme un scan : plus rien n'est modifiable ni copiable, mais le fichier est plus lourd et le texte n'est plus sélectionnable. À noter : aujourd'hui, la fusion recopie les pages sans le formulaire qui les accompagne, donc un formulaire fusionné peut perdre ses champs. Aplatir avant de copier règle ce cas.
- 📋 **Convertir en niveaux de gris** : dans l'outil de fusion, pour imprimer sans encre de couleur ou envoyer une version sobre. Le texte et les dessins passent en gris sans devenir des images (ils restent nets et sélectionnables), et les photos sont réenregistrées en gris, comme dans « Alléger le PDF ». Le plus délicat : les dégradés, les couleurs d'impression spéciales et certaines images ne peuvent pas toujours être relus sans risque. Pour ceux-là, deux pistes à trancher au moment de le faire : un calque qui retire la couleur à l'affichage (fiable dans les lecteurs récents, mais la couleur reste dans le fichier), ou un rendu en image de la page concernée seulement.

### Autour du renommage

- ✅ **Renommer à partir d'un fichier Excel** : fait, dans l'outil de renommage.
- ✅ **Ranger dans des dossiers selon un modèle** : fait, dans le renommage et dans la découpe, voir « Ranger dans des dossiers » plus haut.
- ✅ **Historique et annulation** : fait, juste après le renommage ou plus tard avec le journal CSV, voir « Annuler un renommage précédent » plus haut.
- ✅ **Détecter les doublons** : fait, voir « Chercher les doublons » plus haut.
- ✅ **Modèles sauvegardés** : fait, voir « Mes modèles » plus haut.
- ✅ **Variables issues des photos** : fait, voir « Variables des photos » plus haut.

### Images

- ✅ **Convertir et compresser** : fait, voir « Convertir et compresser des images » plus haut.

### Tableaux

- 💡 **Convertir des tableaux** : un onglet qui ferait la paire avec « Convertir des images ». On ajoute des fichiers xlsx, xls, ods ou csv (plusieurs d'un coup) et on récupère du xlsx ou du csv. Options : séparateur (`;` pour Excel en français, `,` ailleurs), encodage (UTF-8 lisible par Excel, pour que les accents ne deviennent pas « Ã© »), une feuille ou toutes (un CSV par feuille, dans un ZIP). Tout reste sur l'ordinateur, contrairement aux convertisseurs en ligne. À faire si le besoin se confirme. Attention au nombre d'onglets sur mobile : peut-être regrouper les deux conversions sous un seul onglet « Convertir ».

### Confidentialité

- ✅ **Effacer les métadonnées**, toujours, sans option à cocher. Photos converties : position GPS, appareil, date de prise de vue, logiciel et commentaires disparaissent, y compris quand l'original plus léger est gardé (il est nettoyé sans perte, profil de couleur conservé ; une photo à faire pivoter est réencodée pour rester debout). PDF découpés et fusionnés : ni auteur, ni titre, ni logiciel, ni dates, ni les métadonnées accrochées aux pages (XMP, données d'Illustrator ou Photoshop).

### Travail en équipe

- ✅ **Exporter et importer « Mes modèles »** : à côté de « Mes modèles », « Exporter mes modèles » télécharge un petit fichier (`nomina-modeles-AAAA-MM-JJ.json`) avec les modèles de tous les outils. « Importer » les ajoute après ceux déjà enregistrés, sans doublon ni dépasser 12 par liste, et dit combien ont été ajoutés.
- ✅ **Récapitulatif Excel** : le bouton « Récapitulatif (Excel) », à côté du téléchargement, donne un classeur avec une ligne par fichier. Pour la découpe : fichier, dossier, pages, nombre de pages, les colonnes de l'Excel (ou le signet) et les remarques (ligne introuvable, doublon renommé, case vide). Pour le renommage : ancien nom, nouveau nom, dossier et remarques. Les en-têtes ont un filtre, prêt à trier.

### Interface

- ✅ **Thème clair, sombre ou système** : trois boutons en haut à droite (soleil, lune, écran). Le choix est gardé d'une visite à l'autre, « Comme l'ordinateur » (par défaut) suit le réglage du système et change avec lui. Le thème sombre est appliqué avant le premier affichage, sans éclair blanc.
- ✅ **Lien GitHub et aide** : à côté du thème, un bouton mène au code source sur GitHub, et le point d'interrogation ouvre « Comment ça marche », qui explique en quelques lignes chaque outil et « Mes modèles ».

### Plus tard, avec un petit serveur

- 💡 **Envoyer chaque PDF par e-mail** à l'adresse indiquée sur sa ligne Excel. Ça demande un backend, donc c'est pour une v2.
