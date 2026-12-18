use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const MAX_FONT_FILE_BYTES: u64 = 10 * 1024 * 1024;
const MAX_SCAN_DEPTH: usize = 6;
const MAX_SCAN_FILES: usize = 4000;
const MAX_NAME_TABLE_BYTES: usize = 65_536;
const MAX_SFNT_TABLES: usize = 64;

#[derive(serde::Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SystemFontRecord {
    pub id: String,
    pub family: String,
    pub file_name: String,
    pub weight: u16,
    pub style: String,
}

#[derive(Default)]
pub struct SystemFontsState(pub Mutex<HashMap<String, PathBuf>>);

#[derive(Clone, Debug)]
struct ParsedFontMeta {
    family: String,
    raw_weight: u16,
    weight_bucket: u16,
    style: String,
    is_variable: bool,
}

fn fnv1a_hex(text: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in text.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("sys_{hash:016x}")
}

fn read_u16_be(bytes: &[u8], offset: usize) -> Option<u16> {
    let slice = bytes.get(offset..offset + 2)?;
    Some(u16::from_be_bytes([slice[0], slice[1]]))
}

fn read_u32_be(bytes: &[u8], offset: usize) -> Option<u32> {
    let slice = bytes.get(offset..offset + 4)?;
    Some(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn decode_name_bytes(platform_id: u16, bytes: &[u8]) -> Option<String> {
    if bytes.is_empty() {
        return None;
    }
    let decoded = if platform_id == 3 || platform_id == 0 {
        if bytes.len() % 2 != 0 {
            return None;
        }
        let units: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|chunk| u16::from_be_bytes([chunk[0], chunk[1]]))
            .collect();
        String::from_utf16(&units).ok()?
    } else if platform_id == 1 {
        bytes
            .iter()
            .map(|&b| b as char)
            .collect::<String>()
    } else {
        return None;
    };

    let cleaned = decoded.trim().replace('\0', "");
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

fn is_valid_family_name(name: &str) -> bool {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed.starts_with('.') {
        return false;
    }
    !trimmed.chars().any(|ch| ch.is_control())
}

fn parse_name_table(buf: &[u8]) -> (Option<String>, Option<String>) {
    let Some(count) = read_u16_be(buf, 2).map(|v| v as usize) else {
        return (None, None);
    };
    let Some(string_offset) = read_u16_be(buf, 4).map(|v| v as usize) else {
        return (None, None);
    };

    let mut best_typo_family: Option<(u8, String)> = None;
    let mut best_family: Option<(u8, String)> = None;
    let mut best_typo_sub: Option<(u8, String)> = None;
    let mut best_sub: Option<(u8, String)> = None;

    for idx in 0..count {
        let rec_off = 6 + idx * 12;
        if rec_off + 12 > buf.len() {
            break;
        }
        let Some(platform_id) = read_u16_be(buf, rec_off) else {
            continue;
        };
        let Some(language_id) = read_u16_be(buf, rec_off + 4) else {
            continue;
        };
        let Some(name_id) = read_u16_be(buf, rec_off + 6) else {
            continue;
        };
        let Some(length) = read_u16_be(buf, rec_off + 8).map(|v| v as usize) else {
            continue;
        };
        let Some(offset) = read_u16_be(buf, rec_off + 10).map(|v| v as usize) else {
            continue;
        };

        if !matches!(name_id, 1 | 2 | 16 | 17) || length == 0 {
            continue;
        }
        let start = string_offset.saturating_add(offset);
        let end = start.saturating_add(length);
        let Some(raw_slice) = buf.get(start..end) else {
            continue;
        };
        let Some(value) = decode_name_bytes(platform_id, raw_slice) else {
            continue;
        };

        let priority: u8 = match (platform_id, language_id) {
            (3, 0x0409) => 4,
            (3, _) => 3,
            (0, _) => 2,
            (1, 0) => 2,
            (1, _) => 1,
            _ => 0,
        };
        if priority == 0 {
            continue;
        }

        let target = match name_id {
            16 => &mut best_typo_family,
            1 => &mut best_family,
            17 => &mut best_typo_sub,
            2 => &mut best_sub,
            _ => continue,
        };
        let replace = match target {
            Some((cur_prio, _)) => priority > *cur_prio,
            None => true,
        };
        if replace {
            *target = Some((priority, value));
        }
    }

    let family = best_typo_family
        .or(best_family)
        .map(|(_, v)| v)
        .filter(|v| is_valid_family_name(v));
    let subfamily = best_typo_sub.or(best_sub).map(|(_, v)| v);
    (family, subfamily)
}

fn parse_sfnt_from_reader<R: Read + Seek>(
    reader: &mut R,
    file_name: &str,
) -> Option<ParsedFontMeta> {
    let mut header = [0u8; 12];
    reader.seek(SeekFrom::Start(0)).ok()?;
    reader.read_exact(&mut header).ok()?;

    let magic = &header[0..4];
    let valid_magic =
        magic == [0x00, 0x01, 0x00, 0x00] || magic == b"OTTO" || magic == b"true";
    if !valid_magic {
        return None;
    }

    let num_tables = read_u16_be(&header, 4)? as usize;
    if num_tables == 0 || num_tables > MAX_SFNT_TABLES {
        return None;
    }

    let mut dir = vec![0u8; num_tables * 16];
    reader.read_exact(&mut dir).ok()?;

    let mut name_table_loc: Option<(u32, u32)> = None;
    let mut os2_table_loc: Option<(u32, u32)> = None;
    let mut has_fvar = false;

    for i in 0..num_tables {
        let base = i * 16;
        let tag = &dir[base..base + 4];
        let offset = read_u32_be(&dir, base + 8)?;
        let length = read_u32_be(&dir, base + 12)?;
        if tag == b"name" {
            name_table_loc = Some((offset, length));
        } else if tag == b"OS/2" {
            os2_table_loc = Some((offset, length));
        } else if tag == b"fvar" && length >= 16 {
            has_fvar = true;
        }
    }

    let (name_offset, name_length) = name_table_loc?;
    let name_len = (name_length as usize).min(MAX_NAME_TABLE_BYTES);
    if name_len < 6 {
        return None;
    }
    reader.seek(SeekFrom::Start(name_offset as u64)).ok()?;
    let mut name_buf = vec![0u8; name_len];
    reader.read_exact(&mut name_buf).ok()?;

    let (parsed_family, parsed_subfamily) = parse_name_table(&name_buf);
    let family = parsed_family?;

    let mut raw_weight: u16 = 0;
    let mut fs_selection: u16 = 0;

    if let Some((os2_offset, os2_length)) = os2_table_loc {
        if os2_length >= 64 && reader.seek(SeekFrom::Start(os2_offset as u64)).is_ok() {
            let mut os2_buf = [0u8; 64];
            if reader.read_exact(&mut os2_buf).is_ok() {
                raw_weight = read_u16_be(&os2_buf, 4).unwrap_or(400);
                fs_selection = read_u16_be(&os2_buf, 62).unwrap_or(0);
            }
        }
    }

    let hint_lower = format!(
        "{} {}",
        parsed_subfamily.as_deref().unwrap_or(""),
        file_name
    )
    .to_ascii_lowercase();

    if raw_weight == 0 {
        raw_weight = if hint_lower.contains("bold")
            || hint_lower.contains("semibold")
            || hint_lower.contains("demibold")
            || hint_lower.contains("black")
            || hint_lower.contains("heavy")
            || hint_lower.contains("700")
            || hint_lower.contains("800")
            || hint_lower.contains("900")
        {
            700
        } else {
            400
        };
    }

    let is_italic = (fs_selection & 0x0001) != 0
        || (fs_selection & 0x0200) != 0
        || hint_lower.contains("italic")
        || hint_lower.contains("oblique");

    let weight_bucket = if raw_weight >= 600 { 700 } else { 400 };
    let style = if is_italic {
        "italic".to_string()
    } else {
        "normal".to_string()
    };

    Some(ParsedFontMeta {
        family,
        raw_weight,
        weight_bucket,
        style,
        is_variable: has_fvar,
    })
}

fn push_if_dir(dirs: &mut Vec<PathBuf>, seen: &mut HashSet<PathBuf>, path: PathBuf) {
    if !path.is_dir() {
        return;
    }
    let canon = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
    if seen.insert(canon.clone()) {
        dirs.push(canon);
    }
}

pub fn collect_font_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let mut seen = HashSet::new();

    #[cfg(target_os = "windows")]
    {
        let windir = std::env::var_os("WINDIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("C:\\Windows"));
        push_if_dir(&mut dirs, &mut seen, windir.join("Fonts"));
        if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
            push_if_dir(
                &mut dirs,
                &mut seen,
                PathBuf::from(local_app_data)
                    .join("Microsoft")
                    .join("Windows")
                    .join("Fonts"),
            );
        }
    }

    #[cfg(target_os = "linux")]
    {
        push_if_dir(&mut dirs, &mut seen, PathBuf::from("/usr/share/fonts"));
        push_if_dir(&mut dirs, &mut seen, PathBuf::from("/usr/local/share/fonts"));
        push_if_dir(&mut dirs, &mut seen, PathBuf::from("/usr/local/fonts"));

        if let Some(xdg_data) = std::env::var_os("XDG_DATA_HOME") {
            push_if_dir(&mut dirs, &mut seen, PathBuf::from(xdg_data).join("fonts"));
        } else if let Some(home) = std::env::var_os("HOME") {
            push_if_dir(
                &mut dirs,
                &mut seen,
                PathBuf::from(&home).join(".local").join("share").join("fonts"),
            );
        }
        if let Some(home) = std::env::var_os("HOME") {
            push_if_dir(&mut dirs, &mut seen, PathBuf::from(home).join(".fonts"));
        }
    }

    #[cfg(target_os = "macos")]
    {
        push_if_dir(&mut dirs, &mut seen, PathBuf::from("/System/Library/Fonts"));
        push_if_dir(&mut dirs, &mut seen, PathBuf::from("/Library/Fonts"));
        if let Some(home) = std::env::var_os("HOME") {
            push_if_dir(
                &mut dirs,
                &mut seen,
                PathBuf::from(home).join("Library").join("Fonts"),
            );
        }
    }

    dirs
}

pub fn scan_system_fonts() -> (Vec<SystemFontRecord>, HashMap<String, PathBuf>) {
    let root_dirs = collect_font_dirs();
    let mut visited_dirs = HashSet::new();
    let mut stack: Vec<(PathBuf, usize)> = root_dirs.into_iter().map(|d| (d, 0)).collect();
    let mut scanned_files = 0usize;

    // Key: (family_lower, weight_bucket, style) -> (distance_from_bucket, record, path)
    let mut best_by_variant: HashMap<(String, u16, String), (i32, SystemFontRecord, PathBuf)> =
        HashMap::new();

    while let Some((dir, depth)) = stack.pop() {
        if depth > MAX_SCAN_DEPTH || scanned_files >= MAX_SCAN_FILES {
            continue;
        }
        let Ok(canon_dir) = fs::canonicalize(&dir) else {
            continue;
        };
        if !visited_dirs.insert(canon_dir) {
            continue;
        }

        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };

        for entry in entries.flatten() {
            if scanned_files >= MAX_SCAN_FILES {
                break;
            }
            let path = entry.path();
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if meta.is_dir() {
                if depth < MAX_SCAN_DEPTH {
                    stack.push((path, depth + 1));
                }
                continue;
            }
            if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_FONT_FILE_BYTES {
                continue;
            }
            let Some(ext) = path.extension().and_then(|s| s.to_str()) else {
                continue;
            };
            if !matches!(ext.to_ascii_lowercase().as_str(), "ttf" | "otf") {
                continue;
            }

            scanned_files += 1;
            let file_name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| "font.ttf".to_string());

            let Ok(mut file) = File::open(&path) else {
                continue;
            };
            let Some(parsed) = parse_sfnt_from_reader(&mut file, &file_name) else {
                continue;
            };

            let id = fnv1a_hex(&path.to_string_lossy());
            let buckets: &[(u16, i32)] = if parsed.is_variable {
                &[(400, 10), (700, 10)]
            } else {
                &[(
                    parsed.weight_bucket,
                    (parsed.raw_weight as i32 - parsed.weight_bucket as i32).abs(),
                )]
            };

            for &(bucket, dist) in buckets {
                let key = (
                    parsed.family.to_lowercase(),
                    bucket,
                    parsed.style.clone(),
                );
                let record = SystemFontRecord {
                    id: id.clone(),
                    family: parsed.family.clone(),
                    file_name: file_name.clone(),
                    weight: bucket,
                    style: parsed.style.clone(),
                };

                let replace = match best_by_variant.get(&key) {
                    Some((best_dist, _, _)) => dist < *best_dist,
                    None => true,
                };
                if replace {
                    best_by_variant.insert(key, (dist, record, path.clone()));
                }
            }
        }
    }

    let mut records = Vec::with_capacity(best_by_variant.len());
    let mut allowlist = HashMap::with_capacity(best_by_variant.len());
    for (_, (_, record, path)) in best_by_variant {
        allowlist.insert(record.id.clone(), path);
        records.push(record);
    }

    records.sort_by(|a, b| {
        a.family
            .to_lowercase()
            .cmp(&b.family.to_lowercase())
            .then_with(|| a.weight.cmp(&b.weight))
            .then_with(|| a.style.cmp(&b.style))
    });

    (records, allowlist)
}

pub fn read_font_bytes_by_path(path: &Path) -> Result<Vec<u8>, String> {
    let meta = fs::metadata(path).map_err(|e| format!("Не удалось открыть шрифт: {e}"))?;
    if !meta.is_file() || meta.len() > MAX_FONT_FILE_BYTES {
        return Err("Системный шрифт недоступен или превышает 10 МБ".into());
    }
    fs::read(path).map_err(|e| format!("Не удалось прочитать шрифт: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn encode_utf16be(text: &str) -> Vec<u8> {
        text.encode_utf16()
            .flat_map(|u| u.to_be_bytes())
            .collect()
    }

    fn build_synthetic_sfnt(family: &str, subfamily: &str, weight: u16, italic: bool) -> Vec<u8> {
        let fam_bytes = encode_utf16be(family);
        let sub_bytes = encode_utf16be(subfamily);

        let name_header_len = 6 + 2 * 12;
        let mut name_table = Vec::new();
        name_table.extend_from_slice(&0u16.to_be_bytes());
        name_table.extend_from_slice(&2u16.to_be_bytes());
        name_table.extend_from_slice(&(name_header_len as u16).to_be_bytes());

        // Record 1: family (nameID = 1)
        name_table.extend_from_slice(&3u16.to_be_bytes());
        name_table.extend_from_slice(&1u16.to_be_bytes());
        name_table.extend_from_slice(&0x0409u16.to_be_bytes());
        name_table.extend_from_slice(&1u16.to_be_bytes());
        name_table.extend_from_slice(&(fam_bytes.len() as u16).to_be_bytes());
        name_table.extend_from_slice(&0u16.to_be_bytes());

        // Record 2: subfamily (nameID = 2)
        name_table.extend_from_slice(&3u16.to_be_bytes());
        name_table.extend_from_slice(&1u16.to_be_bytes());
        name_table.extend_from_slice(&0x0409u16.to_be_bytes());
        name_table.extend_from_slice(&2u16.to_be_bytes());
        name_table.extend_from_slice(&(sub_bytes.len() as u16).to_be_bytes());
        name_table.extend_from_slice(&(fam_bytes.len() as u16).to_be_bytes());

        name_table.extend_from_slice(&fam_bytes);
        name_table.extend_from_slice(&sub_bytes);

        let mut os2_table = vec![0u8; 64];
        os2_table[4..6].copy_from_slice(&weight.to_be_bytes());
        let fs_sel: u16 = if italic { 0x0001 } else { 0x0040 };
        os2_table[62..64].copy_from_slice(&fs_sel.to_be_bytes());

        let header_size = 12 + 2 * 16;
        let name_offset = header_size as u32;
        let os2_offset = name_offset + name_table.len() as u32;

        let mut out = Vec::new();
        out.extend_from_slice(&[0x00, 0x01, 0x00, 0x00]);
        out.extend_from_slice(&2u16.to_be_bytes());
        out.extend_from_slice(&32u16.to_be_bytes());
        out.extend_from_slice(&1u16.to_be_bytes());
        out.extend_from_slice(&0u16.to_be_bytes());

        // OS/2 entry
        out.extend_from_slice(b"OS/2");
        out.extend_from_slice(&0u32.to_be_bytes());
        out.extend_from_slice(&os2_offset.to_be_bytes());
        out.extend_from_slice(&(os2_table.len() as u32).to_be_bytes());

        // name entry
        out.extend_from_slice(b"name");
        out.extend_from_slice(&0u32.to_be_bytes());
        out.extend_from_slice(&name_offset.to_be_bytes());
        out.extend_from_slice(&(name_table.len() as u32).to_be_bytes());

        out.extend_from_slice(&name_table);
        out.extend_from_slice(&os2_table);
        out
    }

    #[test]
    fn parses_synthetic_sfnt_family_weight_and_italic() {
        let bytes = build_synthetic_sfnt("Roboto Flex", "Bold Italic", 700, true);
        let mut cursor = Cursor::new(bytes);
        let parsed = parse_sfnt_from_reader(&mut cursor, "RobotoFlex-BoldItalic.ttf")
            .expect("should parse valid SFNT");
        assert_eq!(parsed.family, "Roboto Flex");
        assert_eq!(parsed.weight_bucket, 700);
        assert_eq!(parsed.style, "italic");
    }

    #[test]
    fn rejects_invalid_magic_header() {
        let mut cursor = Cursor::new(b"NOT_A_FONT_HEADER_123456".to_vec());
        assert!(parse_sfnt_from_reader(&mut cursor, "bad.ttf").is_none());
    }
}
