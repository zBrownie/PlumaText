mod vault_and_sanitizer;

use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::Duration;
use tauri::{Emitter, Manager};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmRequest {
  provider: String,
  system_prompt: String,
  user_prompt: String,
  api_key: Option<String>,
  model: Option<String>,
  ollama_url: Option<String>,
}

fn validate_ollama_base_url(raw: Option<&str>) -> Result<String, String> {
  let candidate = raw.unwrap_or("http://localhost:11434").trim();
  let url_str = if candidate.is_empty() {
    "http://localhost:11434"
  } else {
    candidate
  };

  let parsed = reqwest::Url::parse(url_str)
    .map_err(|_| "URL do Ollama inválida.".to_string())?;

  if parsed.scheme() != "http" && parsed.scheme() != "https" {
    return Err("A URL do Ollama deve usar http:// ou https://.".into());
  }

  if !parsed.username().is_empty() || parsed.password().is_some() {
    return Err("A URL do Ollama não pode conter credenciais.".into());
  }

  let host = parsed
    .host_str()
    .map(|h| h.to_ascii_lowercase())
    .ok_or_else(|| "URL do Ollama sem host válido.".to_string())?;

  let extra_hosts = std::env::var("ALLOWED_OLLAMA_HOSTS").unwrap_or_default();
  let is_allowed = matches!(host.as_str(), "localhost" | "127.0.0.1" | "::1" | "[::1]")
    || extra_hosts
      .split(',')
      .map(|h| h.trim().to_ascii_lowercase())
      .any(|h| !h.is_empty() && h == host);

  if !is_allowed {
    return Err(
      "Host do Ollama não permitido. Apenas localhost/127.0.0.1 são aceitos por padrão."
        .into(),
    );
  }

  let port_part = parsed.port().map(|p| format!(":{p}")).unwrap_or_default();
  let clean_path = parsed.path().trim_end_matches('/');
  Ok(format!("{}://{}{}{}", parsed.scheme(), host, port_part, clean_path))
}

fn validate_gemini_model(raw: Option<&str>) -> Result<&str, String> {
  let model = raw
    .map(str::trim)
    .filter(|m| !m.is_empty())
    .unwrap_or("gemini-2.5-flash");

  if !model
    .chars()
    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
  {
    return Err("Nome de modelo Gemini inválido.".into());
  }

  Ok(model)
}

async fn send_and_read_json(
  builder: reqwest::RequestBuilder,
  provider_label: &str,
) -> Result<Value, String> {
  let res = builder
    .send()
    .await
    .map_err(|err| format!("Erro de conexão com {provider_label}: {err}"))?;

  let status = res.status();
  let text = res
    .text()
    .await
    .map_err(|err| format!("Erro ao ler resposta de {provider_label}: {err}"))?;

  if !status.is_success() {
    let preview: String = text.chars().take(200).collect();
    return Err(format!("{provider_label} error ({status}): {preview}"));
  }

  serde_json::from_str::<Value>(&text)
    .map_err(|err| format!("Resposta JSON inválida de {provider_label}: {err}"))
}

#[tauri::command]
async fn call_llm(request: LlmRequest) -> Result<String, String> {
  let timeout = if request.provider == "ollama" {
    Duration::from_secs(45)
  } else {
    Duration::from_secs(30)
  };

  let client = Client::builder()
    .timeout(timeout)
    .build()
    .map_err(|err| format!("Falha ao inicializar cliente HTTP: {err}"))?;

  match request.provider.as_str() {
    "openai" => {
      let api_key = request
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .ok_or_else(|| "Chave da API OpenAI não informada.".to_string())?;
      let model = request
        .model
        .as_deref()
        .map(str::trim)
        .filter(|m| !m.is_empty())
        .unwrap_or("gpt-4o-mini");

      let data = send_and_read_json(
        client
          .post("https://api.openai.com/v1/chat/completions")
          .bearer_auth(api_key)
          .json(&json!({
            "model": model,
            "temperature": 0.85,
            "messages": [
              { "role": "system", "content": request.system_prompt },
              { "role": "user", "content": request.user_prompt }
            ]
          })),
        "OpenAI API",
      )
      .await?;

      Ok(
        data["choices"][0]["message"]["content"]
          .as_str()
          .unwrap_or("")
          .trim()
          .to_string(),
      )
    }
    "anthropic" => {
      let api_key = request
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .ok_or_else(|| "Chave da API Anthropic não informada.".to_string())?;
      let model = request
        .model
        .as_deref()
        .map(str::trim)
        .filter(|m| !m.is_empty())
        .unwrap_or("claude-3-5-haiku-latest");

      let data = send_and_read_json(
        client
          .post("https://api.anthropic.com/v1/messages")
          .header("x-api-key", api_key)
          .header("anthropic-version", "2023-06-01")
          .json(&json!({
            "model": model,
            "max_tokens": 4096,
            "temperature": 0.85,
            "system": request.system_prompt,
            "messages": [{ "role": "user", "content": request.user_prompt }]
          })),
        "Anthropic API",
      )
      .await?;

      let text = data["content"]
        .as_array()
        .and_then(|blocks| {
          blocks
            .iter()
            .find(|b| b["type"].as_str() == Some("text"))
            .and_then(|b| b["text"].as_str())
        })
        .unwrap_or("")
        .trim()
        .to_string();

      Ok(text)
    }
    "gemini" => {
      let api_key = request
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .ok_or_else(|| "Chave da API Gemini não informada.".to_string())?;
      let model = validate_gemini_model(request.model.as_deref())?;

      let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
        model
      );

      let data = send_and_read_json(
        client
          .post(&url)
          .header("x-goog-api-key", api_key)
          .json(&json!({
            "systemInstruction": { "parts": [{ "text": request.system_prompt }] },
            "contents": [{ "role": "user", "parts": [{ "text": request.user_prompt }] }],
            "generationConfig": { "temperature": 0.85 }
          })),
        "Gemini API",
      )
      .await?;

      Ok(
        data["candidates"][0]["content"]["parts"][0]["text"]
          .as_str()
          .unwrap_or("")
          .trim()
          .to_string(),
      )
    }
    "ollama" => {
      let base_url = validate_ollama_base_url(request.ollama_url.as_deref())?;
      let model = request
        .model
        .as_deref()
        .map(str::trim)
        .filter(|m| !m.is_empty())
        .unwrap_or("llama3.2");

      let data = send_and_read_json(
        client
          .post(format!("{base_url}/api/chat"))
          .json(&json!({
            "model": model,
            "stream": false,
            "options": { "temperature": 0.85 },
            "messages": [
              { "role": "system", "content": request.system_prompt },
              { "role": "user", "content": request.user_prompt }
            ]
          })),
        "Ollama",
      )
      .await?;

      Ok(
        data["message"]["content"]
          .as_str()
          .unwrap_or("")
          .trim()
          .to_string(),
      )
    }
    other => Err(format!("Provedor desconhecido: {other}")),
  }
}

fn resolve_vault_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let dir = app
    .path()
    .app_data_dir()
    .map_err(|e| format!("Não foi possível localizar app_data_dir: {e}"))?;
  Ok(dir.join("pluma_keys.vault"))
}

#[tauri::command]
fn save_api_key(
  app: tauri::AppHandle,
  provider: String,
  api_key: String,
) -> Result<(), String> {
  let path = resolve_vault_path(&app)?;
  vault_and_sanitizer::save_vault_key_to_path(&path, &provider, &api_key)
}

#[tauri::command]
fn load_api_key(
  app: tauri::AppHandle,
  provider: String,
) -> Result<Option<String>, String> {
  let path = resolve_vault_path(&app)?;
  vault_and_sanitizer::load_vault_key_from_path(&path, &provider)
}

#[tauri::command]
fn delete_api_key(app: tauri::AppHandle, provider: String) -> Result<(), String> {
  let path = resolve_vault_path(&app)?;
  vault_and_sanitizer::delete_vault_key_from_path(&path, &provider)
}

#[tauri::command]
fn sanitize_clipboard_text(
  app: tauri::AppHandle,
  text: String,
) -> Result<(String, usize), String> {
  let (cleaned, count) = vault_and_sanitizer::sanitize_invisible_marks(&text);
  let _ = app.emit("pluma://clipboard-cleaned", count);
  Ok((cleaned, count))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      call_llm,
      save_api_key,
      load_api_key,
      delete_api_key,
      sanitize_clipboard_text
    ])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn ollama_url_allows_localhost_and_strips_trailing_slash() {
    assert_eq!(
      validate_ollama_base_url(None).unwrap(),
      "http://localhost:11434"
    );
    assert_eq!(
      validate_ollama_base_url(Some("http://127.0.0.1:11434/")).unwrap(),
      "http://127.0.0.1:11434"
    );
  }

  #[test]
  fn ollama_url_blocks_remote_hosts_and_credentials() {
    assert!(validate_ollama_base_url(Some("http://169.254.169.254/latest")).is_err());
    assert!(validate_ollama_base_url(Some("https://evil.example.com")).is_err());
    assert!(validate_ollama_base_url(Some("http://user:pass@localhost:11434")).is_err());
    assert!(validate_ollama_base_url(Some("file:///etc/passwd")).is_err());
  }

  #[test]
  fn gemini_model_validation_blocks_path_injection() {
    assert_eq!(validate_gemini_model(None).unwrap(), "gemini-2.5-flash");
    assert_eq!(
      validate_gemini_model(Some("gemini-2.5-pro")).unwrap(),
      "gemini-2.5-pro"
    );
    assert!(validate_gemini_model(Some("gemini-2.5-flash?key=leak")).is_err());
    assert!(validate_gemini_model(Some("../other")).is_err());
  }
}
