import { describe, expect, it } from 'vitest'
import { defaultExcelTemplate, findRow, guessKeyColumn, indexRows } from './excel'
import { buildRenamePlan, DEFAULT_OPTIONS, sortFiles, type SourceFile } from './plan'

const day = (d: number) => new Date(2026, 10, d, 12).getTime()

const files: SourceFile[] = [
  { name: 'IMG_8961.JPG', lastModified: day(3) },
  { name: 'IMG_8921.jpg', lastModified: day(1) },
  { name: 'IMG_10.jpg', lastModified: day(2) },
]

const plan = (template: string, options = {}, reserved: string[] = []) =>
  buildRenamePlan({ files, template, options: { ...DEFAULT_OPTIONS, ...options }, existing: reserved.map((path) => ({ path, kind: 'file' as const })), now: new Date(2026, 11, 2) })

describe('sortFiles', () => {
  it('trie par nom en tenant compte des nombres, par date ou dans l’ordre d’ajout', () => {
    expect(sortFiles(files, 'nom')).toEqual([2, 1, 0])
    expect(sortFiles(files, 'date')).toEqual([1, 2, 0])
    expect(sortFiles(files, 'ajout')).toEqual([0, 1, 2])
  })
})

describe('buildRenamePlan', () => {
  it('numérote dans l’ordre choisi en gardant l’extension', () => {
    const p = plan('Séminaire Gorée {n:001}', { sort: 'date', start: 5 })
    expect(p.items.map((i) => [i.oldName, i.newName])).toEqual([
      ['IMG_8921.jpg', 'Séminaire Gorée 005.jpg'],
      ['IMG_10.jpg', 'Séminaire Gorée 006.jpg'],
      ['IMG_8961.JPG', 'Séminaire Gorée 007.JPG'],
    ])
    expect(p.ready).toBe(true)
  })

  it('met l’extension en minuscules si demandé', () => {
    expect(plan('{nom}', { lowercaseExt: true, sort: 'ajout' }).items[0]).toMatchObject({ newName: 'IMG_8961.jpg', unchanged: false })
  })

  it('fournit la date du fichier, la date du jour et l’extension', () => {
    const p = plan('{datefichier:JJ-MM} {date:AAAA} {ext}', { sort: 'ajout' })
    expect(p.items[0].newName).toBe('03-11 2026 JPG.JPG')
  })

  it('remplace du texte dans {nom}', () => {
    expect(plan('{nom}', { search: 'IMG_', replace: 'Gorée-', sort: 'ajout' }).items[0].newName).toBe('Gorée-8961.JPG')
  })

  it('compte les fichiers inchangés', () => {
    const p = plan('{nom}')
    expect(p.changedCount).toBe(0)
    expect(p.items.every((i) => i.unchanged)).toBe(true)
  })

  it('dédoublonne en évitant les noms réservés du dossier', () => {
    const p = plan('Photo', { sort: 'ajout' }, ['photo.JPG'])
    // « Photo.jpg » est pris aussi : la comparaison ignore la casse, comme macOS et Windows.
    expect(p.items.map((i) => i.newName)).toEqual(['Photo (2).JPG', 'Photo (3).jpg', 'Photo (4).jpg'])
    expect(p.items.every((i) => i.deduped)).toBe(true)
  })

  it('bloque sur un modèle vide, invalide ou une variable inconnue', () => {
    expect(plan(' ').templateError?.message).toMatch(/vide/)
    expect(plan('{nom').ready).toBe(false)
    expect(plan('{auteur}')).toMatchObject({ ready: false, unknownVariables: ['auteur'] })
  })
})

describe('buildRenamePlan d’après un fichier Excel', () => {
  const photos: SourceFile[] = [
    { name: 'IMG_8921.jpg', lastModified: day(1) },
    { name: 'IMG_8922.JPG', lastModified: day(2) },
    { name: 'IMG_8923.jpg', lastModified: day(3) },
    { name: 'notes.txt', lastModified: day(4) },
  ]
  const rows = [
    { Fichier: 'img_8921.jpg', Nom: 'Ba', Prénom: 'Awa', 'Nouveau nom': 'Awa Ba' },
    { Fichier: 'IMG_8922', Nom: 'Diop', Prénom: 'Moussa', 'Nouveau nom': 'Moussa Diop.jpg' },
    { Fichier: 'IMG_8923.jpg', Nom: 'Ndiaye', Prénom: null, 'Nouveau nom': null },
    { Fichier: 'IMG_9999.jpg', Nom: 'Sow', Prénom: 'Aminata', 'Nouveau nom': 'Aminata Sow' },
  ]
  const excelPlan = (template: string, data = rows, reserved: string[] = []) =>
    buildRenamePlan({
      files: photos,
      template,
      options: { ...DEFAULT_OPTIONS, sort: 'ajout' },
      existing: reserved.map((path) => ({ path, kind: 'file' as const })),
      excel: { rows: data, keyColumn: 'Fichier' },
    })

  it('retrouve chaque fichier avec ou sans extension, sans tenir compte de la casse', () => {
    const p = excelPlan('{Nouveau nom}')
    expect(p.items.map((i) => i.newName)).toEqual(['Awa Ba.jpg', 'Moussa Diop.JPG', 'IMG_8923.jpg', 'notes.txt'])
    // L'extension écrite dans l'Excel n'est pas doublée.
    expect(p.items[2]).toMatchObject({ blank: true, unchanged: true })
    expect(p.items[3]).toMatchObject({ notInExcel: true, unchanged: true })
    expect(p.excel).toEqual({ unusedRows: [{ row: 4, name: 'IMG_9999.jpg' }], duplicates: [], matchedCount: 3 })
    expect(p.ready).toBe(true)
  })

  it('construit le nom avec plusieurs colonnes, qui ont priorité sur les variables intégrées', () => {
    const p = excelPlan('{n:01} {Nom|maj} {Prénom}')
    expect(p.items.map((i) => i.newName).slice(0, 3)).toEqual(['01 BA Awa.jpg', '02 DIOP Moussa.JPG', '03 NDIAYE.jpg'])
    expect(p.items[2].empty).toEqual(['Prénom'])
  })

  it('ne donne pas à un fichier le nom d’un fichier qui garde le sien', () => {
    const p = excelPlan('{Nouveau nom}', [{ Fichier: 'IMG_8921.jpg', Nom: '', Prénom: '', 'Nouveau nom': 'notes' }])
    expect(p.items[0].newName).toBe('notes.jpg')
    const q = excelPlan('{Nouveau nom}', [{ Fichier: 'IMG_8921.jpg', Nom: '', Prénom: '', 'Nouveau nom': 'IMG_8922' }])
    expect(q.items[0]).toMatchObject({ newName: 'IMG_8922 (2).jpg', deduped: true })
  })

  it('bloque quand un nom figure sur plusieurs lignes', () => {
    const p = excelPlan('{Nouveau nom}', [...rows, { Fichier: 'IMG_8921.JPG', Nom: 'X', Prénom: 'Y', 'Nouveau nom': 'Autre' }])
    expect(p.ready).toBe(false)
    expect(p.excel?.duplicates).toEqual([{ name: 'img_8921.jpg', rows: [1, 5] }])
    expect(p.items[0].notInExcel).toBe(true)
  })

  it('bloque quand aucun fichier n’est trouvé', () => {
    expect(excelPlan('{Nouveau nom}', [{ Fichier: 'autre.pdf', Nom: '', Prénom: '', 'Nouveau nom': 'x' }]).ready).toBe(false)
  })
})

describe('excel', () => {
  const rows = [
    { Nom: 'Ba', Ancien: 'IMG_1.jpg', 'Nouveau nom': 'A' },
    { Nom: 'Diop', Ancien: 'IMG_2.jpg', 'Nouveau nom': 'B' },
  ]

  it('devine la colonne des noms actuels et propose un modèle', () => {
    const key = guessKeyColumn(['Nom', 'Ancien', 'Nouveau nom'], rows, ['IMG_1.jpg', 'IMG_2.jpg'])
    expect(key).toBe('Ancien')
    expect(defaultExcelTemplate(['Nom', 'Ancien', 'Nouveau nom'], key)).toBe('{Nouveau nom}')
    expect(defaultExcelTemplate(['Ancien', 'Titre'], 'Ancien')).toBe('{Titre}')
  })

  it('retrouve une ligne par le nom complet puis sans l’extension', () => {
    const index = indexRows({ rows: [{ F: 'rapport' }, { F: 'Rapport.pdf' }], keyColumn: 'F' })
    expect(findRow(index, 'rapport.PDF')).toBe(1)
    expect(findRow(index, 'rapport.docx')).toBe(0)
    expect(findRow(index, 'autre.pdf')).toBeUndefined()
  })
})

describe('fichier visé par deux lignes', () => {
  it('bloque quand une ligne a le nom complet et une autre le nom sans extension', () => {
    const p = buildRenamePlan({
      files: [{ name: 'a.jpg', lastModified: 0 }],
      template: '{Nouveau}',
      options: DEFAULT_OPTIONS,
      excel: { rows: [{ Ancien: 'a.jpg', Nouveau: 'Un' }, { Ancien: 'A', Nouveau: 'Deux' }], keyColumn: 'Ancien' },
    })
    expect(p.ready).toBe(false)
    expect(p.excel?.duplicates).toEqual([{ name: 'a.jpg', rows: [1, 2] }])
    expect(p.items[0]).toMatchObject({ unchanged: true, notInExcel: false })
  })
})

describe('buildRenamePlan, rangement dans des dossiers', () => {
  const folderPlan = (folderTemplate: string, template = '{nom}', existing: { path: string; kind: 'file' | 'directory' }[] = []) =>
    buildRenamePlan({ files, template, options: { ...DEFAULT_OPTIONS, sort: 'ajout' }, existing, folderTemplate, now: new Date(2026, 11, 2) })

  it('range d’après la date du fichier, en gardant le nom', () => {
    const p = folderPlan('{datefichier:AAAA}/{datefichier:MM}-{datefichier:JJ}')
    expect(p.items.map((i) => i.newPath)).toEqual(['2026/11-03/IMG_8961.JPG', '2026/11-01/IMG_8921.jpg', '2026/11-02/IMG_10.jpg'])
    expect(p.items.every((i) => !i.unchanged)).toBe(true)
    expect(p.newFolders).toEqual(['2026', '2026/11-03', '2026/11-01', '2026/11-02'])
    expect(p.ready).toBe(true)
  })

  it('dédoublonne dans chaque dossier, en tenant compte de ce qu’il contient déjà', () => {
    const p = folderPlan('Photos', 'Gorée', [
      { path: 'photos', kind: 'directory' },
      { path: 'photos/Gorée.jpg', kind: 'file' },
    ])
    expect(p.items.map((i) => i.newPath)).toEqual(['photos/Gorée (2).JPG', 'photos/Gorée (3).jpg', 'photos/Gorée (4).jpg'])
    expect(p.newFolders).toEqual([])
  })

  it('bloque si un fichier porte déjà le nom du dossier, et signale les erreurs du modèle', () => {
    expect(folderPlan('notes', '{nom}', [{ path: 'Notes', kind: 'file' }])).toMatchObject({ folderConflicts: ['Notes'], ready: false })
    expect(folderPlan('{annee').folderError?.position).toBeTypeOf('number')
    expect(folderPlan('{annee}').unknownVariables).toEqual(['annee'])
    expect(folderPlan('').ready).toBe(false)
  })

  it('utilise les colonnes Excel, et un dossier vide laisse le fichier à la racine', () => {
    const p = buildRenamePlan({
      files: [
        { name: 'a.pdf', lastModified: 0 },
        { name: 'b.pdf', lastModified: 0 },
        { name: 'c.pdf', lastModified: 0 },
      ],
      template: '{Nom}',
      options: DEFAULT_OPTIONS,
      folderTemplate: '{Service|maj}',
      excel: {
        keyColumn: 'Fichier',
        rows: [
          { Fichier: 'a.pdf', Nom: 'Awa', Service: 'Finances' },
          { Fichier: 'b', Nom: 'Moussa', Service: null },
        ],
      },
    })
    expect(p.items.map((i) => i.newPath)).toEqual(['FINANCES/Awa.pdf', 'Moussa.pdf', 'c.pdf'])
    expect(p.items[1].empty).toEqual(['Service'])
  })
})

describe('buildRenamePlan, variables des photos', () => {
  const shot = (d: number) => new Date(2026, 5, d, 9)
  const photos = [
    { dateprise: shot(20), appareil: 'Apple iPhone 13' }, // IMG_8961.JPG
    null, // IMG_8921.jpg : pas de métadonnées
    { dateprise: shot(10), appareil: 'NIKON D750' }, // IMG_10.jpg
  ]
  const photoPlan = (template: string, sort: 'nom' | 'prise' = 'nom', list: typeof photos | (typeof photos[0] | undefined)[] = photos, folderTemplate?: string) =>
    buildRenamePlan({ files, template, options: { ...DEFAULT_OPTIONS, sort }, photos: list, folderTemplate, now: new Date(2026, 11, 2) })

  it('donne la date de prise de vue et l’appareil, vides pour un fichier sans métadonnées', () => {
    const p = photoPlan('{dateprise:AAAA-MM-JJ} {appareil}')
    expect(p.items.map((i) => i.newName)).toEqual(['2026-06-10 NIKON D750.jpg', 'sans-nom.jpg', '2026-06-20 Apple iPhone 13.JPG'])
    expect(p.items[1].empty).toEqual(['dateprise', 'appareil'])
  })

  it('trie par date de prise de vue, à la date de modification pour les fichiers sans', () => {
    // IMG_8921 : modifié le 1er novembre, après les prises de vue de juin.
    expect(photoPlan('{nom}', 'prise').items.map((i) => i.oldName)).toEqual(['IMG_10.jpg', 'IMG_8961.JPG', 'IMG_8921.jpg'])
  })

  it('attend la lecture des photos quand le modèle, le dossier ou le tri en a besoin', () => {
    const pending = [photos[0], undefined, photos[2]]
    expect(photoPlan('{dateprise}', 'nom', pending)).toMatchObject({ waitingForPhotos: true, ready: false })
    expect(photoPlan('{nom}', 'nom', pending, '{dateprise:AAAA}').waitingForPhotos).toBe(true)
    expect(photoPlan('{nom}', 'prise', pending).waitingForPhotos).toBe(true)
    expect(photoPlan('{nom} {n}', 'nom', pending)).toMatchObject({ waitingForPhotos: false, ready: true })
  })
})
