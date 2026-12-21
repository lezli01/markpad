use std::fs;
use std::path::{Path, PathBuf};

// File operations beyond reading and writing a document: renaming it, moving
// it to the trash, and storing an image pasted into it.

/// Rename (or move) `from` to `to`. Never overwrites: an existing `to` is an
/// error, so a rename cannot silently destroy another file.
#[tauri::command]
pub async fn rename_path(from: String, to: String) -> Result<(), String> {
    let target = Path::new(&to);
    // `exists` follows symlinks; a dangling link at the target still counts.
    if target.exists() || fs::symlink_metadata(target).is_ok() {
        return Err(format!(
            "A file named “{}” already exists.",
            target
                .file_name()
                .map(|n| n.to_string_lossy())
                .unwrap_or_default()
        ));
    }
    fs::rename(&from, target).map_err(|err| err.to_string())
}

/// Move a file to the operating system's trash / recycle bin, from where the
/// user can restore it.
#[tauri::command]
pub async fn trash_path(path: String) -> Result<(), String> {
    trash::delete(&path).map_err(|err| err.to_string())
}

const IMAGE_EXTENSIONS: [&str; 5] = ["png", "jpg", "gif", "webp", "bmp"];

/// Decode a `%XX`-escaped header value (headers carry ASCII only, and document
/// paths are not).
fn percent_decode(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = value.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// The first free `<stem>-<n>.<ext>` in `dir`.
fn unique_image_path(dir: &Path, stem: &str, ext: &str) -> PathBuf {
    (1..)
        .map(|n| dir.join(format!("{stem}-{n}.{ext}")))
        .find(|candidate| fs::symlink_metadata(candidate).is_err())
        .expect("an unbounded range always yields a free name")
}

/// Store an image pasted into a document in an `assets` folder beside it and
/// return the path to link it by, relative to the document (always with `/`).
///
/// The image bytes arrive as the raw request body; the document path and the
/// image extension come as percent-encoded headers.
#[tauri::command]
pub async fn save_pasted_image(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .and_then(percent_decode)
            .ok_or_else(|| format!("missing {name}"))
    };
    let document = PathBuf::from(header("x-document-path")?);
    let ext = header("x-image-extension")?.to_ascii_lowercase();
    if !IMAGE_EXTENSIONS.contains(&ext.as_str()) {
        return Err(format!("unsupported image type: {ext}"));
    }
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected the image as a raw body".into());
    };

    let folder = document.parent().ok_or("the document has no folder")?;
    let assets = folder.join("assets");
    fs::create_dir_all(&assets).map_err(|err| err.to_string())?;
    let stem = document
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "image".into());
    let target = unique_image_path(&assets, &stem, &ext);
    crate::text_file::write_atomically(&target, bytes).map_err(|err| err.to_string())?;
    let name = target
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    Ok(format!("assets/{name}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_decoding() {
        assert_eq!(percent_decode("a%20b%C3%A9").as_deref(), Some("a bé"));
        assert_eq!(
            percent_decode("/plain/path.md").as_deref(),
            Some("/plain/path.md")
        );
        assert_eq!(percent_decode("%zz"), None);
        assert_eq!(percent_decode("%2"), None);
    }

    #[test]
    fn image_names_do_not_collide() {
        let dir = std::env::temp_dir().join(format!("markpad-img-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let first = unique_image_path(&dir, "notes", "png");
        assert_eq!(first.file_name().unwrap(), "notes-1.png");
        fs::write(&first, b"x").unwrap();
        assert_eq!(
            unique_image_path(&dir, "notes", "png").file_name().unwrap(),
            "notes-2.png"
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rename_refuses_to_overwrite() {
        let dir = std::env::temp_dir().join(format!("markpad-rename-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let a = dir.join("a.md");
        let b = dir.join("b.md");
        fs::write(&a, "a").unwrap();
        fs::write(&b, "b").unwrap();
        let run = |from: &Path, to: &Path| {
            tauri::async_runtime::block_on(rename_path(
                from.to_string_lossy().into(),
                to.to_string_lossy().into(),
            ))
        };
        assert!(run(&a, &b).is_err());
        assert_eq!(fs::read_to_string(&b).unwrap(), "b");
        let c = dir.join("c.md");
        run(&a, &c).unwrap();
        assert!(!a.exists());
        assert_eq!(fs::read_to_string(&c).unwrap(), "a");
        fs::remove_dir_all(&dir).unwrap();
    }
}
