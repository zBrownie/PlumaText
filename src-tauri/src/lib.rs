use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;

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
  let url = if candidate.is_empty() {
    "http://localhost:11434"
  } else {
    candidate
  };

  if !url.starts_with("http://") && !url.starts_with("https://") {
    return Err("A URL do Ollama deve começar com http:// ou https://.".into());
  }

  Ok(url.trim_end_matches('/').to_string())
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
      let model = request
        .model
        .as_deref()
        .map(str::trim)
        .filter(|m| !m.is_empty())
        .unwrap_or("gemini-2.5-flash");

      let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
        model
      );

      let data = send_and_read_json(
        client
          .post(&url)
          .query(&[("key", api_key)])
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
    .invoke_handler(tauri::generate_handler![call_llm])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
