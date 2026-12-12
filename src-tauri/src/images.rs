//! Encodage WebP par libwebp. WebKit (le moteur de l'application sur macOS et Linux) ne sait pas
//! l'écrire : le worker d'images décode et redimensionne comme d'habitude, puis passe ses pixels ici.

use tauri::ipc::{InvokeBody, Request, Response};

/// Pixels RGBA (non prémultipliés, comme `getImageData`) vers un WebP avec perte. `quality` entre 0 et 1.
pub fn encode(rgba: &[u8], width: u32, height: u32, quality: f32) -> Result<Vec<u8>, String> {
    let expected = width as usize * height as usize * 4;
    if width == 0 || height == 0 || rgba.len() != expected {
        return Err(format!(
            "image de {width} × {height} pixels incohérente ({} octets reçus)",
            rgba.len()
        ));
    }
    // libwebp ne dépasse pas 16 383 pixels de côté.
    if width > 16_383 || height > 16_383 {
        return Err("image trop grande pour le WebP (16 383 pixels de côté au plus)".into());
    }
    let encoded =
        webp::Encoder::from_rgba(rgba, width, height).encode((quality * 100.0).clamp(0.0, 100.0));
    Ok(encoded.to_vec())
}

fn header(request: &Request<'_>, name: &str) -> Option<String> {
    request
        .headers()
        .get(name)?
        .to_str()
        .ok()
        .map(str::to_owned)
}

/// Les pixels arrivent bruts, la taille et la qualité dans les en-têtes `x-largeur`, `x-hauteur`, `x-qualite`.
#[tauri::command]
pub async fn encode_webp(request: Request<'_>) -> Result<Response, String> {
    let InvokeBody::Raw(rgba) = request.body() else {
        return Err("pixels manquants".into());
    };
    let number = |name: &str| header(&request, name).and_then(|v| v.parse::<f64>().ok());
    let (Some(width), Some(height)) = (number("x-largeur"), number("x-hauteur")) else {
        return Err("taille de l’image manquante".into());
    };
    let quality = number("x-qualite").unwrap_or(0.85) as f32;
    encode(rgba, width as u32, height as u32, quality).map(Response::new)
}

#[cfg(test)]
mod tests {
    use super::encode;

    #[test]
    fn encode_un_webp_avec_perte() {
        let (w, h) = (64, 48);
        let rgba: Vec<u8> = (0..w * h)
            .flat_map(|i| [(i % 256) as u8, 120, 200, 255])
            .collect();
        let webp = encode(&rgba, w, h, 0.8).unwrap();
        assert_eq!(&webp[0..4], b"RIFF");
        assert_eq!(&webp[8..12], b"WEBP");
        // VP8 : avec perte (VP8L serait sans perte). La transparence ajouterait VP8X + ALPH.
        assert!(webp.windows(4).any(|c| c == b"VP8 "));
        // Une qualité plus basse donne un fichier plus léger.
        assert!(encode(&rgba, w, h, 0.2).unwrap().len() < encode(&rgba, w, h, 1.0).unwrap().len());
    }

    #[test]
    fn garde_la_transparence() {
        let rgba: Vec<u8> = (0..16 * 16)
            .flat_map(|i| [255, 0, 0, if i % 2 == 0 { 0 } else { 255 }])
            .collect();
        let webp = encode(&rgba, 16, 16, 0.8).unwrap();
        assert!(webp.windows(4).any(|c| c == b"ALPH"));
    }

    #[test]
    fn refuse_des_pixels_incoherents() {
        assert!(encode(&[0; 10], 2, 2, 0.8).is_err());
        assert!(encode(&[], 0, 0, 0.8).is_err());
    }
}
