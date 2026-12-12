import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyRenames } from '@/lib/rename/apply'

// Les commandes Rust (src-tauri/src/files.rs) sont simulées : on vérifie ce que l'interface leur
// demande et ce qu'elle fait de leurs réponses. Rust a ses propres tests (cargo test).
const calls: { cmd: string; args: unknown; options: unknown }[] = []
let respond: (cmd: string, args: Record<string, unknown>) => unknown

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: Record<string, unknown>, options: unknown) => {
    calls.push({ cmd, args, options })
    return respond(cmd, args)
  },
}))

const { tauriHost, DiskFile } = await import('./tauri-files')
const { readStart } = await import('./files')

const entry = (name: string, kind: 'file' | 'directory' = 'file', size = 10) => ({ name, kind, size, lastModified: 1_700_000_000_000 })

beforeEach(() => {
  calls.length = 0
  respond = () => undefined
})

describe('dossier ouvert par l’application', () => {
  it('rend undefined quand on annule la fenêtre', async () => {
    respond = () => null
    expect(await tauriHost().folders!.pick()).toBeUndefined()
  })

  it('liste les fichiers du premier niveau et le reste pour éviter les doublons', async () => {
    const tree: Record<string, ReturnType<typeof entry>[]> = {
      '': [entry('b.jpg'), entry('.DS_Store'), entry('2026', 'directory'), entry('.git', 'directory'), entry('a.jpg', 'file', 42)],
      '2026': [entry('12', 'directory'), entry('x.jpg')],
      '2026/12': [entry('y.jpg')],
    }
    respond = (cmd, args) => (cmd === 'pick_folder' ? { id: 3, name: 'Photos' } : cmd === 'list_dir' ? tree[args.path as string] : undefined)
    const folder = (await tauriHost().folders!.pick())!

    expect(folder.name).toBe('Photos')
    expect(folder.files.map((f) => [f.name, f.size, f.lastModified])).toEqual([
      ['b.jpg', 10, 1_700_000_000_000],
      ['a.jpg', 42, 1_700_000_000_000],
    ])
    expect(folder.existing).toEqual([
      { path: '.DS_Store', kind: 'file' },
      { path: '2026', kind: 'directory' },
      { path: '2026/12', kind: 'directory' },
      { path: '2026/12/y.jpg', kind: 'file' },
      { path: '2026/x.jpg', kind: 'file' },
      { path: '.git', kind: 'directory' },
    ])
    // Le dossier caché n'est pas parcouru.
    expect(calls.filter((c) => c.cmd === 'list_dir').map((c) => (c.args as { path: string }).path)).toEqual(['', '2026', '2026/12'])
    expect(calls.every((c) => c.cmd === 'pick_folder' || (c.args as { root: number }).root === 3)).toBe(true)
  })

  it('lit un fichier seulement quand on le demande, en entier ou son début', async () => {
    respond = (cmd, args) => (cmd === 'read_file' ? new Uint8Array(args.length === null ? 10 : (args.length as number)).buffer : undefined)
    const file = new DiskFile(1, 'a.jpg', 'a.jpg', 10, 0)
    expect(calls).toHaveLength(0)
    expect((await file.arrayBuffer()).byteLength).toBe(10)
    expect((await readStart(file, 4)).byteLength).toBe(4)
    expect(calls.map((c) => c.args)).toEqual([
      { root: 1, path: 'a.jpg', length: null },
      { root: 1, path: 'a.jpg', length: 4 },
    ])
  })

  it('renomme par Rust avec le moteur en deux temps, et transforme ses erreurs en Error', async () => {
    respond = (cmd) => (cmd === 'pick_folder' ? { id: 0, name: 'D' } : cmd === 'list_dir' ? [entry('a.jpg')] : undefined)
    const folder = (await tauriHost().folders!.pick())!
    calls.length = 0

    await applyRenames(folder.target, [{ from: 'a.jpg', to: '2026/b.jpg' }], { tempPrefix: '.t' })
    expect(calls.map((c) => [c.cmd, (c.args as { from: string }).from, (c.args as { to: string }).to])).toEqual([
      ['rename_file', 'a.jpg', '.t0'],
      ['rename_file', '.t0', '2026/b.jpg'],
    ])

    respond = () => {
      throw '« b.jpg » existe déjà dans le dossier.'
    }
    await expect(folder.target.rename('a.jpg', 'b.jpg')).rejects.toThrow(new Error('« b.jpg » existe déjà dans le dossier.'))

    respond = () => undefined
    await folder.removeEmptyFolders(['2026'])
    expect(calls.at(-1)).toMatchObject({ cmd: 'remove_empty_folders', args: { root: 0, paths: ['2026'] } })
  })
})

describe('« Enregistrer sous »', () => {
  it('envoie le contenu brut et le nom proposé dans un en-tête', async () => {
    await tauriHost().saveFile('abc', 'Gorée Institute / découpé.zip', 'application/zip')
    const [call] = calls
    expect(call.cmd).toBe('save_file')
    expect(call.args).toEqual(new Uint8Array([97, 98, 99]))
    expect(call.options).toEqual({ headers: { 'x-nom': 'Gor%C3%A9e%20Institute%20%2F%20d%C3%A9coup%C3%A9.zip' } })
  })
})

describe('readStart', () => {
  it('découpe un File du navigateur sans le lire en entier', async () => {
    expect(new Uint8Array(await readStart(new File(['abcdef'], 'a.txt'), 3))).toEqual(new Uint8Array([97, 98, 99]))
  })
})

describe('libellés des boutons qui enregistrent', () => {
  it('« Télécharger » dans le navigateur', async () => {
    const { saveLabel, saveWord, savesWithDialog } = await import('./files')
    expect(savesWithDialog).toBe(false)
    expect(saveLabel('Télécharger le ZIP (3 fichiers)')).toBe('Télécharger le ZIP (3 fichiers)')
    expect(saveWord('téléchargé')).toBe('téléchargé')
  })

  it('« Enregistrer… » dans l’application, avec les points de suspension de la fenêtre', async () => {
    vi.resetModules()
    vi.stubEnv('TAURI_ENV_PLATFORM', 'darwin')
    try {
      const { saveLabel, saveWord, savesWithDialog } = await import('./files')
      expect(savesWithDialog).toBe(true)
      expect(saveLabel('Télécharger le ZIP (3 fichiers)')).toBe('Enregistrer le ZIP (3 fichiers)…')
      expect(saveLabel('Convertir et télécharger le ZIP (2 images)')).toBe('Convertir et enregistrer le ZIP (2 images)…')
      expect(saveLabel('Récapitulatif (Excel)')).toBe('Récapitulatif (Excel)…')
      expect(saveWord('téléchargé')).toBe('enregistré')
      expect(saveWord('Télécharger')).toBe('Enregistrer')
      expect(saveWord('télécharges')).toBe('enregistres')
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('Rust là où il aide', () => {
  it('l’empreinte d’un fichier du dossier est calculée par Rust, sans lire son contenu', async () => {
    respond = (cmd) => (cmd === 'hash_file' ? 'abc123' : undefined)
    const { fileDigest } = await import('./files')
    expect(await fileDigest(new DiskFile(2, 'sous/a.jpg', 'a.jpg', 10, 0))).toBe('abc123')
    expect(calls.map((c) => [c.cmd, c.args])).toEqual([['hash_file', { root: 2, path: 'sous/a.jpg' }]])
    // Un File du navigateur garde le calcul côté interface.
    expect(await fileDigest(new File(['abc'], 'a.txt'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('envoie les pixels bruts à encode_webp, la taille et la qualité en en-têtes', async () => {
    respond = () => new Uint8Array([1, 2, 3]).buffer
    const { encodeWebp } = await import('./tauri-images')
    const pixels = new Uint8ClampedArray(2 * 1 * 4).fill(9)
    expect(await encodeWebp(pixels, 2, 1, 0.82)).toEqual(new Uint8Array([1, 2, 3]))
    expect(calls[0]).toEqual({
      cmd: 'encode_webp',
      args: new Uint8Array(8).fill(9),
      options: { headers: { 'x-largeur': '2', 'x-hauteur': '1', 'x-qualite': '0.82' } },
    })
  })
})
