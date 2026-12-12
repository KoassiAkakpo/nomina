//! Les fichiers en natif : choisir un dossier, le lire, y renommer, et « Enregistrer sous ».
//!
//! L'interface ne donne jamais de chemin absolu. Elle reçoit un numéro de dossier quand
//! l'utilisateur en choisit un dans la fenêtre du système, puis parle en chemins relatifs à ce
//! dossier (« 2026/12/photo.jpg »). `resolve()` refuse tout chemin qui en sortirait : même une
//! page compromise ne pourrait pas toucher au reste du disque.

use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

/// Les dossiers que l'utilisateur a ouverts, et le dernier dossier d'enregistrement.
#[derive(Default)]
pub struct Granted {
    roots: Mutex<Vec<PathBuf>>,
    last_save_dir: Mutex<Option<PathBuf>>,
}

impl Granted {
    fn root(&self, id: usize) -> Result<PathBuf, String> {
        self.roots
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or_else(|| "Ce dossier n’est plus ouvert. Choisis-le à nouveau.".into())
    }
}

/// Le chemin réel de `rel` dans `root`. Refuse les chemins absolus, « .. », « . » et les niveaux vides.
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let mut path = root.to_path_buf();
    if rel.is_empty() {
        return Ok(path);
    }
    for part in rel.split('/') {
        let mut components = Path::new(part).components();
        match (components.next(), components.next()) {
            (Some(Component::Normal(name)), None) if !part.contains('\\') => path.push(name),
            _ => return Err(format!("Chemin refusé : « {rel} ».")),
        }
    }
    Ok(path)
}

#[derive(Serialize)]
pub struct PickedFolder {
    id: usize,
    name: String,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    name: String,
    kind: &'static str,
    size: u64,
    /// Date de modification, en millisecondes.
    last_modified: f64,
}

/// Le contenu direct d'un dossier, sans suivre les liens symboliques.
pub fn list(dir: &Path) -> Result<Vec<Entry>, String> {
    let mut entries = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| describe(&e))? {
        let entry = entry.map_err(|e| describe(&e))?;
        let Ok(meta) = entry.metadata() else { continue };
        let last_modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0.0, |d| d.as_millis() as f64);
        entries.push(Entry {
            name: entry.file_name().to_string_lossy().into_owned(),
            kind: if meta.is_dir() { "directory" } else { "file" },
            size: if meta.is_dir() { 0 } else { meta.len() },
            last_modified,
        });
    }
    Ok(entries)
}

/// Renomme ou déplace `from` vers `to` (chemins dans `root`), en créant les dossiers d'arrivée.
/// N'écrase jamais rien : seul un changement de casse sur le même fichier est accepté.
pub fn rename(root: &Path, from: &str, to: &str) -> Result<(), String> {
    let source = resolve(root, from)?;
    let target = resolve(root, to)?;
    if !source.is_file() {
        return Err(format!("« {from} » n’est plus dans le dossier."));
    }
    if fs::symlink_metadata(&target).is_ok() && !same_file(&source, &target) {
        return Err(format!("« {to} » existe déjà dans le dossier."));
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| describe(&e))?;
    }
    fs::rename(&source, &target).map_err(|e| describe(&e))
}

/// Deux chemins désignent-ils le même fichier ? (« Photo.jpg » et « photo.jpg » sur un disque insensible à la casse)
#[cfg(unix)]
fn same_file(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (fs::metadata(a), fs::metadata(b)) {
        (Ok(a), Ok(b)) => a.dev() == b.dev() && a.ino() == b.ino(),
        _ => false,
    }
}

#[cfg(not(unix))]
fn same_file(a: &Path, b: &Path) -> bool {
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase(),
        _ => false,
    }
}

/// Supprime ces dossiers s'ils sont vides, les plus profonds d'abord. Un dossier non vide reste.
pub fn remove_empty(root: &Path, paths: &[String]) {
    let mut paths: Vec<&String> = paths.iter().collect();
    paths.sort_by_key(|p| std::cmp::Reverse(p.split('/').count()));
    for path in paths {
        if let Ok(dir) = resolve(root, path)
            && dir != root
        {
            let _ = fs::remove_dir(dir);
        }
    }
}

fn describe(e: &std::io::Error) -> String {
    match e.kind() {
        std::io::ErrorKind::PermissionDenied => "accès refusé par le système".into(),
        std::io::ErrorKind::NotFound => "fichier introuvable".into(),
        _ => e.to_string(),
    }
}

#[tauri::command]
pub async fn pick_folder(
    app: AppHandle,
    granted: State<'_, Granted>,
) -> Result<Option<PickedFolder>, String> {
    let Some(picked) = app
        .dialog()
        .file()
        .set_title("Dossier à renommer")
        .blocking_pick_folder()
    else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let name = path.file_name().map_or_else(
        || path.to_string_lossy().into_owned(),
        |n| n.to_string_lossy().into_owned(),
    );
    let mut roots = granted.roots.lock().unwrap();
    roots.push(path);
    Ok(Some(PickedFolder {
        id: roots.len() - 1,
        name,
    }))
}

#[tauri::command]
pub async fn list_dir(
    granted: State<'_, Granted>,
    root: usize,
    path: String,
) -> Result<Vec<Entry>, String> {
    list(&resolve(&granted.root(root)?, &path)?)
}

/// Lit un fichier, ou seulement ses `length` premiers octets (pour les métadonnées des photos).
#[tauri::command]
pub async fn read_file(
    granted: State<'_, Granted>,
    root: usize,
    path: String,
    length: Option<u64>,
) -> Result<Response, String> {
    let mut file =
        fs::File::open(resolve(&granted.root(root)?, &path)?).map_err(|e| describe(&e))?;
    let mut bytes = Vec::new();
    match length {
        Some(n) => file
            .seek(SeekFrom::Start(0))
            .and_then(|_| file.take(n).read_to_end(&mut bytes)),
        None => file.read_to_end(&mut bytes),
    }
    .map_err(|e| describe(&e))?;
    Ok(Response::new(bytes))
}

/// Empreinte SHA-256 du contenu, en hexadécimal (comme `sha256()` côté interface), lue par blocs.
pub fn sha256(path: &Path) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let mut file = fs::File::open(path).map_err(|e| describe(&e))?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0; 1 << 20];
    loop {
        let n = file.read(&mut buffer).map_err(|e| describe(&e))?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}

/// Pour la recherche de doublons : le fichier n'a pas à traverser l'interface.
#[tauri::command]
pub async fn hash_file(
    granted: State<'_, Granted>,
    root: usize,
    path: String,
) -> Result<String, String> {
    let file = resolve(&granted.root(root)?, &path)?;
    tauri::async_runtime::spawn_blocking(move || sha256(&file))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn rename_file(
    granted: State<'_, Granted>,
    root: usize,
    from: String,
    to: String,
) -> Result<(), String> {
    rename(&granted.root(root)?, &from, &to)
}

#[tauri::command]
pub async fn remove_empty_folders(
    granted: State<'_, Granted>,
    root: usize,
    paths: Vec<String>,
) -> Result<(), String> {
    remove_empty(&granted.root(root)?, &paths);
    Ok(())
}

/// « Enregistrer sous » : le contenu arrive brut, le nom proposé dans l'en-tête `x-nom` (encodé
/// en URI). Renvoie false si l'utilisateur annule.
#[tauri::command]
pub async fn save_file(
    app: AppHandle,
    granted: State<'_, Granted>,
    request: Request<'_>,
) -> Result<bool, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Contenu du fichier manquant.".into());
    };
    let name = request
        .headers()
        .get("x-nom")
        .and_then(|v| v.to_str().ok())
        .and_then(percent_decode)
        .unwrap_or_else(|| "fichier".into());
    let start = granted
        .last_save_dir
        .lock()
        .unwrap()
        .clone()
        .or_else(|| app.path().download_dir().ok());
    let mut dialog = app.dialog().file().set_file_name(&name);
    if let Some(dir) = start {
        dialog = dialog.set_directory(dir);
    }
    let Some(picked) = dialog.blocking_save_file() else {
        return Ok(false);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    fs::write(&path, bytes)
        .map_err(|e| format!("Impossible d’enregistrer le fichier : {}.", describe(&e)))?;
    *granted.last_save_dir.lock().unwrap() = path.parent().map(Path::to_path_buf);
    Ok(true)
}

/// Décode « %C3%A9 » et compagnie (encodeURIComponent côté interface).
fn percent_decode(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = s.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok().filter(|n| !n.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(label: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("nomina-{label}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            TempDir(dir)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn refuse_les_chemins_qui_sortent_du_dossier() {
        let root = Path::new("/racine");
        assert_eq!(
            resolve(root, "2026/12/a.jpg").unwrap(),
            root.join("2026").join("12").join("a.jpg")
        );
        assert_eq!(resolve(root, "").unwrap(), root);
        for bad in [
            "../a",
            "a/../../b",
            "/etc/passwd",
            "a//b",
            "./a",
            "a/.",
            "a\\..\\b",
            "C:\\x",
        ] {
            assert!(resolve(root, bad).is_err(), "{bad} devrait être refusé");
        }
    }

    #[test]
    fn renomme_et_range_dans_des_sous_dossiers() {
        let dir = TempDir::new("renomme");
        fs::write(dir.0.join("a.jpg"), b"a").unwrap();
        rename(&dir.0, "a.jpg", "2026/12/b.jpg").unwrap();
        assert_eq!(fs::read(dir.0.join("2026/12/b.jpg")).unwrap(), b"a");
        assert!(!dir.0.join("a.jpg").exists());
    }

    #[test]
    fn n_ecrase_jamais_un_autre_fichier() {
        let dir = TempDir::new("ecrase");
        fs::write(dir.0.join("a.jpg"), b"a").unwrap();
        fs::write(dir.0.join("b.jpg"), b"b").unwrap();
        assert!(
            rename(&dir.0, "a.jpg", "b.jpg")
                .unwrap_err()
                .contains("existe déjà")
        );
        assert_eq!(fs::read(dir.0.join("b.jpg")).unwrap(), b"b");
        assert!(
            rename(&dir.0, "absent.jpg", "c.jpg")
                .unwrap_err()
                .contains("n’est plus")
        );
    }

    #[test]
    fn change_seulement_la_casse() {
        let dir = TempDir::new("casse");
        fs::write(dir.0.join("photo.jpg"), b"p").unwrap();
        rename(&dir.0, "photo.jpg", "Photo.JPG").unwrap();
        let names: Vec<String> = list(&dir.0).unwrap().into_iter().map(|e| e.name).collect();
        assert_eq!(names, ["Photo.JPG"]);
    }

    #[test]
    fn liste_fichiers_et_dossiers() {
        let dir = TempDir::new("liste");
        fs::write(dir.0.join("a.txt"), b"abc").unwrap();
        fs::create_dir(dir.0.join("sous")).unwrap();
        let mut entries = list(&dir.0).unwrap();
        entries.sort_by(|a, b| a.name.cmp(&b.name));
        assert_eq!(
            (entries[0].name.as_str(), entries[0].kind, entries[0].size),
            ("a.txt", "file", 3)
        );
        assert!(entries[0].last_modified > 0.0);
        assert_eq!(
            (entries[1].name.as_str(), entries[1].kind),
            ("sous", "directory")
        );
    }

    #[test]
    fn supprime_seulement_les_dossiers_vides() {
        let dir = TempDir::new("vides");
        fs::create_dir_all(dir.0.join("2026/12")).unwrap();
        fs::create_dir_all(dir.0.join("garde")).unwrap();
        fs::write(dir.0.join("garde/x.txt"), b"x").unwrap();
        remove_empty(
            &dir.0,
            &[
                "2026".into(),
                "2026/12".into(),
                "garde".into(),
                "".into(),
                "..".into(),
            ],
        );
        assert!(!dir.0.join("2026").exists());
        assert!(dir.0.join("garde/x.txt").exists());
        assert!(dir.0.exists());
    }

    #[test]
    fn empreinte_comme_l_interface() {
        let dir = TempDir::new("empreinte");
        fs::write(dir.0.join("a.txt"), b"abc").unwrap();
        // SHA-256 de « abc », la valeur de référence de la norme.
        assert_eq!(
            sha256(&dir.0.join("a.txt")).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let big: Vec<u8> = (0..3_000_000u32).map(|i| i as u8).collect();
        fs::write(dir.0.join("gros.bin"), &big).unwrap();
        assert_eq!(sha256(&dir.0.join("gros.bin")).unwrap(), {
            use sha2::{Digest, Sha256};
            Sha256::digest(&big)
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect::<String>()
        });
    }

    #[test]
    fn decode_le_nom_propose() {
        assert_eq!(
            percent_decode("d%C3%A9coup%C3%A9.zip").as_deref(),
            Some("découpé.zip")
        );
        assert_eq!(percent_decode("a%2Fb").as_deref(), Some("a/b"));
        assert_eq!(percent_decode("%ZZ"), None);
        assert_eq!(percent_decode(""), None);
    }

    /// Les commandes telles que l'interface les appelle (noms, arguments, réponses brutes).
    #[test]
    fn commandes_appelees_par_l_interface() {
        use tauri::ipc::{CallbackFn, InvokeResponseBody};
        use tauri::test::{INVOKE_KEY, get_ipc_response, mock_builder, mock_context, noop_assets};
        use tauri::webview::InvokeRequest;

        let dir = TempDir::new("ipc");
        fs::write(dir.0.join("a.jpg"), b"abcdef").unwrap();
        let granted = Granted::default();
        granted.roots.lock().unwrap().push(dir.0.clone());
        let app = mock_builder()
            .manage(granted)
            .invoke_handler(tauri::generate_handler![
                list_dir,
                read_file,
                rename_file,
                remove_empty_folders
            ])
            .build(mock_context(noop_assets()))
            .unwrap();
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        let call = |cmd: &str, body: serde_json::Value| {
            get_ipc_response(
                &webview,
                InvokeRequest {
                    cmd: cmd.into(),
                    callback: CallbackFn(0),
                    error: CallbackFn(1),
                    url: "tauri://localhost".parse().unwrap(),
                    body: InvokeBody::Json(body),
                    headers: Default::default(),
                    invoke_key: INVOKE_KEY.into(),
                },
            )
        };
        let json = |r: Result<InvokeResponseBody, serde_json::Value>| {
            r.unwrap().deserialize::<serde_json::Value>().unwrap()
        };

        let listed = json(call(
            "list_dir",
            serde_json::json!({ "root": 0, "path": "" }),
        ));
        assert_eq!(listed[0]["name"], "a.jpg");
        assert_eq!(listed[0]["kind"], "file");
        assert_eq!(listed[0]["size"], 6);
        assert!(listed[0]["lastModified"].as_f64().unwrap() > 0.0);

        let head = call(
            "read_file",
            serde_json::json!({ "root": 0, "path": "a.jpg", "length": 3 }),
        )
        .unwrap();
        assert!(matches!(head, InvokeResponseBody::Raw(ref b) if b == b"abc"));
        let all = call(
            "read_file",
            serde_json::json!({ "root": 0, "path": "a.jpg", "length": null }),
        )
        .unwrap();
        assert!(matches!(all, InvokeResponseBody::Raw(ref b) if b == b"abcdef"));

        json(call(
            "rename_file",
            serde_json::json!({ "root": 0, "from": "a.jpg", "to": "2026/b.jpg" }),
        ));
        assert!(dir.0.join("2026/b.jpg").exists());
        json(call(
            "rename_file",
            serde_json::json!({ "root": 0, "from": "2026/b.jpg", "to": "a.jpg" }),
        ));
        json(call(
            "remove_empty_folders",
            serde_json::json!({ "root": 0, "paths": ["2026"] }),
        ));
        assert!(!dir.0.join("2026").exists());

        let refused = call(
            "read_file",
            serde_json::json!({ "root": 0, "path": "../secret", "length": null }),
        )
        .unwrap_err();
        assert!(refused.as_str().unwrap().contains("Chemin refusé"));
        let closed = call("list_dir", serde_json::json!({ "root": 7, "path": "" })).unwrap_err();
        assert!(closed.as_str().unwrap().contains("plus ouvert"));
    }
}
