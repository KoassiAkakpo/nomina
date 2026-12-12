mod files;
mod images;

use std::path::{Path, PathBuf};

use tauri::webview::DownloadEvent;
use tauri::{Manager, WebviewWindowBuilder};

/// Un chemin libre dans `dir` pour `name` : « rapport.pdf », sinon « rapport (2).pdf », « rapport (3).pdf »…
/// Comme Nomina dans ses ZIP, et comme les navigateurs : un fichier existant n'est jamais écrasé.
fn free_path(dir: &Path, name: &str) -> PathBuf {
    let candidate = dir.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(dot) if dot > 0 => (&name[..dot], &name[dot..]),
        _ => (name, ""),
    };
    (2..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|path| !path.exists())
        .expect("un nom libre finit toujours par se trouver")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(files::Granted::default())
        .invoke_handler(tauri::generate_handler![
            files::pick_folder,
            files::list_dir,
            files::read_file,
            files::rename_file,
            files::remove_empty_folders,
            files::save_file,
            files::hash_file,
            images::encode_webp,
        ])
        .setup(|app| {
            let config = app
                .config()
                .app
                .windows
                .first()
                .expect("fenêtre « main » dans tauri.conf.json")
                .clone();
            let downloads = app.path().download_dir().ok();
            WebviewWindowBuilder::from_config(app.handle(), &config)?
                // L'interface enregistre par `save_file` (fenêtre « Enregistrer sous »). Un téléchargement
                // qui passerait quand même par le moteur web est rangé dans Téléchargements, sous un nom libre.
                .on_download(move |_webview, event| {
                    if let DownloadEvent::Requested { destination, .. } = event {
                        let Some(dir) = downloads.as_deref() else {
                            return false;
                        };
                        let name = destination
                            .file_name()
                            .map(|n| n.to_string_lossy().into_owned())
                            .filter(|n| !n.is_empty())
                            .unwrap_or_else(|| "fichier".into());
                        *destination = free_path(dir, &name);
                    }
                    true
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Nomina n'a pas pu démarrer");
}

#[cfg(test)]
mod tests {
    use super::free_path;
    use std::fs;

    #[test]
    fn ne_remplace_jamais_un_fichier_existant() {
        let dir = std::env::temp_dir().join(format!("nomina-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        assert_eq!(free_path(&dir, "rapport.pdf"), dir.join("rapport.pdf"));
        fs::write(dir.join("rapport.pdf"), b"").unwrap();
        assert_eq!(free_path(&dir, "rapport.pdf"), dir.join("rapport (2).pdf"));
        fs::write(dir.join("rapport (2).pdf"), b"").unwrap();
        assert_eq!(free_path(&dir, "rapport.pdf"), dir.join("rapport (3).pdf"));
        fs::write(dir.join(".profil"), b"").unwrap();
        assert_eq!(free_path(&dir, ".profil"), dir.join(".profil (2)"));
        fs::remove_dir_all(&dir).unwrap();
    }
}
