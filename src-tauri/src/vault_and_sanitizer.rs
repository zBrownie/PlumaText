use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

fn is_emoji_codepoint(cp: u32) -> bool {
  (0x1f300..=0x1faff).contains(&cp)
    || (0x2600..=0x27bf).contains(&cp)
    || (0x1f1e6..=0x1f1ff).contains(&cp)
}

/// Strips zero-width watermarks, bidi controls, variation/tag characters,
/// special whitespace, and common typographic AI punctuation (—/–/curly quotes/…).
/// Returns `(cleaned_text, total_marks_fixed)`.
pub fn sanitize_invisible_marks(text: &str) -> (String, usize) {
  let chars: Vec<char> = text.chars().collect();
  let mut out = String::with_capacity(text.len());
  let mut count = 0usize;

  for (i, &ch) in chars.iter().enumerate() {
    let cp = ch as u32;
    let prev_cp = if i > 0 { chars[i - 1] as u32 } else { 0 };
    let next_cp = if i + 1 < chars.len() { chars[i + 1] as u32 } else { 0 };

    if cp == 0x200d && (is_emoji_codepoint(prev_cp) || is_emoji_codepoint(next_cp)) {
      out.push(ch);
      continue;
    }
    if cp == 0xfe0f && is_emoji_codepoint(prev_cp) {
      out.push(ch);
      continue;
    }

    match cp {
      // Zero-width & invisible characters + bidi controls + variation/tag selectors
      0x200b | 0x200c | 0x200d | 0xfeff | 0x2060 | 0x00ad | 0x034f | 0x180e
      | 0x061c | 0x2061..=0x2064 | 0x200e | 0x200f | 0x202a..=0x202e
      | 0x2066..=0x2069 | 0xfe00..=0xfe0f | 0xe0100..=0xe01ef
      | 0xe0000..=0xe007f => {
        count += 1;
      }
      // Special whitespace -> ASCII space
      0x202f | 0x00a0 | 0x2009 | 0x200a | 0x205f | 0x3000 | 0x2000..=0x2008 => {
        out.push(' ');
        count += 1;
      }
      // Typographic AI punctuation
      0x2014 | 0x2013 => {
        out.push('-');
        count += 1;
      }
      0x201c | 0x201d => {
        out.push('"');
        count += 1;
      }
      0x2018 | 0x2019 => {
        out.push('\'');
        count += 1;
      }
      0x2026 => {
        out.push_str("...");
        count += 1;
      }
      _ => out.push(ch),
    }
  }

  (out, count)
}

fn read_vault_map(path: &Path) -> Result<BTreeMap<String, String>, String> {
  if !path.exists() {
    return Ok(BTreeMap::new());
  }
  let raw = fs::read_to_string(path)
    .map_err(|e| format!("Erro ao ler cofre de chaves: {e}"))?;
  let mut map = BTreeMap::new();
  for line in raw.lines() {
    if let Some((k, v)) = line.split_once('\t') {
      if !k.trim().is_empty() && !v.is_empty() {
        map.insert(k.trim().to_string(), v.to_string());
      }
    }
  }
  Ok(map)
}

fn write_vault_map(path: &Path, map: &BTreeMap<String, String>) -> Result<(), String> {
  if let Some(parent) = path.parent() {
    fs::create_dir_all(parent)
      .map_err(|e| format!("Erro ao criar diretório do cofre: {e}"))?;
  }
  let mut body = String::new();
  for (k, v) in map {
    let clean_k = k.replace(['\t', '\n', '\r'], "");
    let clean_v = v.replace(['\t', '\n', '\r'], "");
    if !clean_k.is_empty() && !clean_v.is_empty() {
      body.push_str(&format!("{clean_k}\t{clean_v}\n"));
    }
  }
  fs::write(path, body).map_err(|e| format!("Erro ao salvar cofre de chaves: {e}"))?;

  #[cfg(unix)]
  {
    use std::os::unix::fs::PermissionsExt;
    let perms = fs::Permissions::from_mode(0o600);
    fs::set_permissions(path, perms)
      .map_err(|e| format!("Erro ao definir permissões do cofre: {e}"))?;
  }

  Ok(())
}

pub fn save_vault_key_to_path(
  path: &Path,
  provider: &str,
  api_key: &str,
) -> Result<(), String> {
  let trimmed_provider = provider.trim();
  if trimmed_provider.is_empty() {
    return Err("Provedor inválido.".into());
  }
  let trimmed_key = api_key.trim();
  let mut map = read_vault_map(path)?;
  if trimmed_key.is_empty() {
    map.remove(trimmed_provider);
  } else {
    map.insert(trimmed_provider.to_string(), trimmed_key.to_string());
  }
  write_vault_map(path, &map)
}

pub fn load_vault_key_from_path(
  path: &Path,
  provider: &str,
) -> Result<Option<String>, String> {
  let map = read_vault_map(path)?;
  Ok(map.get(provider.trim()).cloned())
}

pub fn delete_vault_key_from_path(
  path: &Path,
  provider: &str,
) -> Result<(), String> {
  let mut map = read_vault_map(path)?;
  map.remove(provider.trim());
  write_vault_map(path, &map)
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::time::{SystemTime, UNIX_EPOCH};

  fn temp_vault_path(name: &str) -> std::path::PathBuf {
    let nanos = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .unwrap()
      .as_nanos();
    std::env::temp_dir().join(format!("pluma_vault_test_{name}_{nanos}.vault"))
  }

  #[test]
  fn vault_roundtrip_save_load_delete_and_empty_key() {
    let path = temp_vault_path("roundtrip");
    assert_eq!(load_vault_key_from_path(&path, "openai").unwrap(), None);

    save_vault_key_to_path(&path, "openai", "  sk-test-123  ").unwrap();
    assert_eq!(
      load_vault_key_from_path(&path, "openai").unwrap(),
      Some("sk-test-123".to_string())
    );

    // Empty key removes the entry cleanly
    save_vault_key_to_path(&path, "openai", "   ").unwrap();
    assert_eq!(load_vault_key_from_path(&path, "openai").unwrap(), None);

    save_vault_key_to_path(&path, "gemini", "gem-456").unwrap();
    delete_vault_key_from_path(&path, "gemini").unwrap();
    assert_eq!(load_vault_key_from_path(&path, "gemini").unwrap(), None);

    let _ = fs::remove_file(&path);
  }

  #[test]
  fn sanitize_invisible_marks_cleans_watermarks_and_preserves_emoji_zwj() {
    let dirty = "Texto\u{200B} com\u{202F}marcas\u{2014}e \u{201C}aspas\u{201D}\u{2026}";
    let (cleaned, count) = sanitize_invisible_marks(dirty);
    assert_eq!(cleaned, "Texto com marcas-e \"aspas\"...");
    assert_eq!(count, 6);

    let emoji = "Família 👨‍👩‍👧‍👦 reunida";
    let (cleaned_emoji, emoji_count) = sanitize_invisible_marks(emoji);
    assert_eq!(cleaned_emoji, emoji);
    assert_eq!(emoji_count, 0);
  }
}
