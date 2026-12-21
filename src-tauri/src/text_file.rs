use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

// Reading and writing documents byte-faithfully.
//
// The editor works on plain `\n`-separated Unicode text, but the files it opens
// come in more shapes than that: with or without a UTF-8 byte-order mark, as
// UTF-16 (common for files written by Windows tools), or in a legacy 8-bit code
// page. A file is decoded here into text plus a description of its encoding, and
// written back in that same encoding, so opening and saving a file never
// rewrites bytes the user did not touch. Line endings are handled on the
// TypeScript side (see lib/textFormat.ts) because they only concern the text.

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Encoding {
    Utf8,
    Utf16le,
    Utf16be,
    /// Windows-1252, the superset of ISO-8859-1 that "Latin-1" files almost
    /// always actually are. Used for any file that is not valid UTF-8.
    Windows1252,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct DecodedText {
    pub content: String,
    pub encoding: Encoding,
    pub bom: bool,
}

// Windows-1252 differs from ISO-8859-1 only in 0x80..=0x9F. The five bytes the
// code page leaves undefined map to the C1 control of the same value, as the
// WHATWG encoding standard does, so every byte decodes and round-trips.
const CP1252_HIGH: [u16; 32] = [
    0x20AC, 0x0081, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160, 0x2039,
    0x0152, 0x008D, 0x017D, 0x008F, 0x0090, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014,
    0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0x009D, 0x017E, 0x0178,
];

const NOT_TEXT: &str = "not a text file";

fn decode_utf16(bytes: &[u8], little_endian: bool) -> Result<String, String> {
    if !bytes.len().is_multiple_of(2) {
        return Err(format!("{NOT_TEXT}: truncated UTF-16"));
    }
    let units: Vec<u16> = bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&pair| {
            if little_endian {
                u16::from_le_bytes(pair)
            } else {
                u16::from_be_bytes(pair)
            }
        })
        .collect();
    String::from_utf16(&units).map_err(|_| format!("{NOT_TEXT}: invalid UTF-16"))
}

fn decode_cp1252(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|&b| match b {
            0x80..=0x9F => {
                char::from_u32(CP1252_HIGH[(b - 0x80) as usize] as u32).unwrap_or('\u{FFFD}')
            }
            _ => b as char,
        })
        .collect()
}

pub fn decode(bytes: &[u8]) -> Result<DecodedText, String> {
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        let content = std::str::from_utf8(rest)
            .map_err(|_| format!("{NOT_TEXT}: invalid UTF-8"))?
            .to_string();
        return Ok(DecodedText {
            content,
            encoding: Encoding::Utf8,
            bom: true,
        });
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        let content = decode_utf16(rest, true)?;
        return Ok(DecodedText {
            content,
            encoding: Encoding::Utf16le,
            bom: true,
        });
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        let content = decode_utf16(rest, false)?;
        return Ok(DecodedText {
            content,
            encoding: Encoding::Utf16be,
            bom: true,
        });
    }
    if let Ok(text) = std::str::from_utf8(bytes) {
        if text.contains('\0') {
            return Err(NOT_TEXT.to_string());
        }
        return Ok(DecodedText {
            content: text.to_string(),
            encoding: Encoding::Utf8,
            bom: false,
        });
    }
    // A NUL byte outside UTF-16 is the classic sign of a binary file; an 8-bit
    // code page would happily "decode" it into garbage.
    if bytes.contains(&0) {
        return Err(NOT_TEXT.to_string());
    }
    Ok(DecodedText {
        content: decode_cp1252(bytes),
        encoding: Encoding::Windows1252,
        bom: false,
    })
}

fn encode_cp1252(text: &str) -> Result<Vec<u8>, String> {
    text.chars()
        .map(|c| {
            let code = c as u32;
            if code < 0x80 || (0xA0..=0xFF).contains(&code) {
                return Ok(code as u8);
            }
            CP1252_HIGH
                .iter()
                .position(|&mapped| mapped as u32 == code)
                .map(|i| 0x80 + i as u8)
                .ok_or_else(|| {
                    format!(
                        "“{c}” cannot be stored in this file's Windows-1252 encoding. \
                         Switch the encoding to UTF-8 in the status bar and save again."
                    )
                })
        })
        .collect()
}

pub fn encode(text: &str, encoding: Encoding, bom: bool) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(text.len() + 3);
    match encoding {
        Encoding::Utf8 => {
            if bom {
                out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
            }
            out.extend_from_slice(text.as_bytes());
        }
        Encoding::Utf16le | Encoding::Utf16be => {
            let little = encoding == Encoding::Utf16le;
            if bom {
                out.extend_from_slice(if little { &[0xFF, 0xFE] } else { &[0xFE, 0xFF] });
            }
            for unit in text.encode_utf16() {
                out.extend_from_slice(&if little {
                    unit.to_le_bytes()
                } else {
                    unit.to_be_bytes()
                });
            }
        }
        Encoding::Windows1252 => out.extend(encode_cp1252(text)?),
    }
    Ok(out)
}

/// Replace `path` with `bytes` so that a crash, a full disk or a power cut leaves
/// either the old file or the new one — never a truncated mix. The bytes go to a
/// temporary file beside the target, are flushed, and are then renamed over it.
///
/// A symlink is resolved first so the link itself survives and its target gets
/// the new content. The original's permissions are carried over. If the folder
/// does not let us create the temporary file (a writable file in a read-only
/// folder), the write falls back to rewriting the file in place.
pub fn write_atomically(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let target: PathBuf = match fs::canonicalize(path) {
        Ok(real) => real,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => path.to_path_buf(),
        Err(err) => return Err(err),
    };
    let dir = target.parent().unwrap_or_else(|| Path::new("."));
    let name = target
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "document".to_string());
    let tmp = dir.join(format!(".{name}.markpad-{}.tmp", std::process::id()));

    let mut file = match OpenOptions::new().write(true).create_new(true).open(&tmp) {
        Ok(file) => file,
        Err(err) if err.kind() == std::io::ErrorKind::PermissionDenied => {
            return fs::write(&target, bytes);
        }
        Err(err) => return Err(err),
    };
    let result = (|| {
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        if let Ok(meta) = fs::metadata(&target) {
            fs::set_permissions(&tmp, meta.permissions())?;
        }
        fs::rename(&tmp, &target)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

#[tauri::command]
pub async fn read_text_file_by_path(path: String) -> Result<DecodedText, String> {
    let bytes = fs::read(&path).map_err(|err| err.to_string())?;
    decode(&bytes)
}

#[tauri::command]
pub async fn write_text_file_by_path(
    path: String,
    content: String,
    encoding: Option<Encoding>,
    bom: Option<bool>,
) -> Result<(), String> {
    let bytes = encode(
        &content,
        encoding.unwrap_or(Encoding::Utf8),
        bom.unwrap_or(false),
    )?;
    write_atomically(Path::new(&path), &bytes).map_err(|err| err.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn round_trip(bytes: &[u8]) {
        let decoded = decode(bytes).expect("decodes");
        let encoded = encode(&decoded.content, decoded.encoding, decoded.bom).expect("encodes");
        assert_eq!(encoded, bytes);
    }

    #[test]
    fn plain_utf8() {
        let d = decode("héllo\n".as_bytes()).unwrap();
        assert_eq!(
            d,
            DecodedText {
                content: "héllo\n".into(),
                encoding: Encoding::Utf8,
                bom: false
            }
        );
        round_trip("héllo\r\n".as_bytes());
    }

    #[test]
    fn utf8_bom_is_kept_out_of_the_text_and_written_back() {
        let bytes = b"\xEF\xBB\xBF# Title\n";
        let d = decode(bytes).unwrap();
        assert_eq!(d.content, "# Title\n");
        assert!(d.bom);
        round_trip(bytes);
    }

    #[test]
    fn utf16_both_byte_orders() {
        let mut le = vec![0xFF, 0xFE];
        for u in "a€".encode_utf16() {
            le.extend_from_slice(&u.to_le_bytes());
        }
        assert_eq!(decode(&le).unwrap().content, "a€");
        round_trip(&le);

        let mut be = vec![0xFE, 0xFF];
        for u in "a€".encode_utf16() {
            be.extend_from_slice(&u.to_be_bytes());
        }
        assert_eq!(decode(&be).unwrap().encoding, Encoding::Utf16be);
        round_trip(&be);
    }

    #[test]
    fn invalid_utf8_reads_as_windows_1252() {
        let bytes = b"caf\xE9 \x80 \x93quoted\x94";
        let d = decode(bytes).unwrap();
        assert_eq!(d.content, "café € “quoted”");
        assert_eq!(d.encoding, Encoding::Windows1252);
        round_trip(bytes);
    }

    #[test]
    fn binary_is_refused() {
        assert!(decode(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR").is_err());
        assert!(decode(b"abc\0def").is_err());
    }

    #[test]
    fn unencodable_character_is_an_error_not_a_question_mark() {
        assert!(encode("日本", Encoding::Windows1252, false).is_err());
    }

    #[test]
    fn atomic_write_replaces_content_and_keeps_symlinks() {
        let dir = std::env::temp_dir().join(format!("markpad-atomic-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("doc.md");
        fs::write(&file, "old").unwrap();
        write_atomically(&file, b"new").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "new");

        #[cfg(unix)]
        {
            let link = dir.join("link.md");
            std::os::unix::fs::symlink(&file, &link).unwrap();
            write_atomically(&link, b"via link").unwrap();
            assert!(fs::symlink_metadata(&link)
                .unwrap()
                .file_type()
                .is_symlink());
            assert_eq!(fs::read_to_string(&file).unwrap(), "via link");
        }

        // No temporary files are left behind.
        let leftovers: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn atomic_write_creates_a_new_file() {
        let dir = std::env::temp_dir().join(format!("markpad-new-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("fresh.md");
        write_atomically(&file, b"hello").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "hello");
        fs::remove_dir_all(&dir).unwrap();
    }
}
