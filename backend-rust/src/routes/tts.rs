use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Query, RawQuery, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode, header};
use axum::response::Response;
use serde::Deserialize;

use crate::error::AppError;
use crate::state::AppState;

const MAX_CHUNK_CHARS: usize = 180;
const CHROME_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
/// Gemini TTS bisa butuh beberapa detik; beri ruang cukup sebelum fallback.
const NEXT_TTS_TIMEOUT_SECS: u64 = 55;
const FORWARDED_TTS_HEADERS: [&str; 6] = [
    "content-type",
    "cache-control",
    "x-tts-provider",
    "x-tts-voice-native",
    "x-tts-cache",
    "access-control-expose-headers",
];

#[derive(Debug, Deserialize)]
pub struct TtsQuery {
    pub text: Option<String>,
    pub q: Option<String>,
    pub lang: Option<String>,
    pub tl: Option<String>,
}

pub async fn tts_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    RawQuery(raw_query): RawQuery,
    Query(query): Query<TtsQuery>,
) -> Result<Response, AppError> {
    // 1. Utamakan mesin TTS Next.js (Gemini / Google Cloud / Azure + filter ucapan).
    //    Jika Next.js tidak merespons, baru jatuh ke proxy Google Translate di bawah.
    if let Some(resp) = proxy_to_next_tts(&state, &headers, raw_query.as_deref()).await {
        return Ok(resp);
    }

    let raw_text = query.text.or(query.q).unwrap_or_default();
    let normalized = normalize_whitespace(&raw_text);
    if normalized.is_empty() {
        return Err(AppError::BadRequest("Text is required".to_string()));
    }

    let lang = query
        .lang
        .or(query.tl)
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "id".to_string());

    let cache_key = format!("{lang}:{normalized}");

    if let Some(cached_audio) = state.tts_cache.get(&cache_key).await {
        return build_audio_response(cached_audio.as_ref().clone(), "HIT");
    }

    let chunks = split_text_into_chunks(&normalized, MAX_CHUNK_CHARS);
    let mut merged: Vec<u8> = Vec::new();

    for chunk in &chunks {
        let url = format!(
            "https://translate.google.com/translate_tts?ie=UTF-8&q={}&tl={}&client=tw-ob",
            urlencoding::encode(chunk),
            urlencoding::encode(&lang)
        );

        let resp = state
            .http_client
            .get(&url)
            .header(header::USER_AGENT, CHROME_UA)
            .header(header::ACCEPT, "audio/mpeg, audio/*")
            .send()
            .await;

        match resp {
            Ok(r) if r.status().is_success() => {
                if let Ok(bytes) = r.bytes().await {
                    merged.extend_from_slice(&bytes);
                }
            }
            Ok(r) => {
                tracing::warn!(status = %r.status(), "Google TTS chunk fetch returned non-200");
            }
            Err(err) => {
                tracing::warn!(error = %err, "Google TTS chunk fetch failed");
            }
        }
    }

    if merged.is_empty() {
        return Err(AppError::Internal(
            "Failed to generate audio chunks".to_string(),
        ));
    }

    let shared_audio = Arc::new(merged.clone());
    state.tts_cache.insert(cache_key, shared_audio).await;

    build_audio_response(merged, "MISS")
}

async fn proxy_to_next_tts(
    state: &AppState,
    headers: &HeaderMap,
    raw_query: Option<&str>,
) -> Option<Response> {
    let base = state.config.next_internal_url.trim_end_matches('/');
    let url = match raw_query {
        Some(q) if !q.is_empty() => format!("{base}/api/tts?{q}"),
        _ => format!("{base}/api/tts"),
    };

    let mut req = state
        .http_client
        .get(&url)
        .timeout(Duration::from_secs(NEXT_TTS_TIMEOUT_SECS));
    if let Some(cookie) = headers.get(header::COOKIE) {
        req = req.header(header::COOKIE, cookie.clone());
    }

    let resp = match req.send().await {
        Ok(r) => r,
        Err(err) => {
            tracing::warn!(error = %err, "Proxy TTS ke Next.js gagal, memakai fallback translate");
            return None;
        }
    };

    let status = resp.status();
    // 400 = teks kosong / diblokir filter ucapan -> teruskan apa adanya ke klien
    if !(status.is_success() || status == StatusCode::BAD_REQUEST) {
        tracing::warn!(status = %status, "Next.js TTS non-200, memakai fallback translate");
        return None;
    }

    let mut builder = Response::builder().status(status.as_u16());
    for name in FORWARDED_TTS_HEADERS {
        if let Some(value) = resp.headers().get(name) {
            builder = builder.header(name, value.clone());
        }
    }
    builder = builder.header(
        header::ACCESS_CONTROL_ALLOW_ORIGIN,
        HeaderValue::from_static("*"),
    );

    let bytes = match resp.bytes().await {
        Ok(b) => b,
        Err(err) => {
            tracing::warn!(error = %err, "Gagal membaca audio dari Next.js TTS");
            return None;
        }
    };

    builder.body(Body::from(bytes)).ok()
}

fn build_audio_response(bytes: Vec<u8>, cache_status: &'static str) -> Result<Response, AppError> {
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, HeaderValue::from_static("audio/mpeg"))
        .header(
            header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=86400, s-maxage=86400"),
        )
        .header(
            header::ACCESS_CONTROL_ALLOW_ORIGIN,
            HeaderValue::from_static("*"),
        )
        .header(
            HeaderName::from_static("x-tts-cache"),
            HeaderValue::from_static(cache_status),
        )
        .body(Body::from(bytes))
        .map_err(|e| AppError::Internal(format!("Failed to build audio response: {e}")))
}

fn normalize_whitespace(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Memecah teks menjadi potongan <= `max_chars` (basis karakter Unicode, aman untuk teks Arab & Latin).
pub fn split_text_into_chunks(text: &str, max_chars: usize) -> Vec<String> {
    let clean = normalize_whitespace(text);
    if clean.is_empty() {
        return Vec::new();
    }
    if clean.chars().count() <= max_chars {
        return vec![clean];
    }

    // Pecah per kalimat berdasarkan tanda baca (., !, ?, ,, Arab '۔', '،') diikuti spasi.
    let mut sentences: Vec<String> = Vec::new();
    let mut buf = String::new();
    let chars: Vec<char> = clean.chars().collect();
    let mut i = 0;

    while i < chars.len() {
        let c = chars[i];
        buf.push(c);

        let is_punct = matches!(c, '.' | '!' | '?' | ',' | '\u{06D4}' | '\u{060C}');
        if is_punct && i + 1 < chars.len() && chars[i + 1].is_whitespace() {
            let trimmed = buf.trim().to_string();
            if !trimmed.is_empty() {
                sentences.push(trimmed);
            }
            buf.clear();
            while i + 1 < chars.len() && chars[i + 1].is_whitespace() {
                i += 1;
            }
        }
        i += 1;
    }
    let tail = buf.trim().to_string();
    if !tail.is_empty() {
        sentences.push(tail);
    }

    let mut chunks: Vec<String> = Vec::new();
    let mut current = String::new();

    for sentence in sentences {
        let candidate_len = if current.is_empty() {
            sentence.chars().count()
        } else {
            current.chars().count() + 1 + sentence.chars().count()
        };

        if candidate_len <= max_chars {
            if !current.is_empty() {
                current.push(' ');
            }
            current.push_str(&sentence);
        } else {
            if !current.is_empty() {
                chunks.push(std::mem::take(&mut current));
            }
            if sentence.chars().count() > max_chars {
                let mut word_chunk = String::new();
                for word in sentence.split_whitespace() {
                    let w_len = word.chars().count();
                    let next_len = if word_chunk.is_empty() {
                        w_len
                    } else {
                        word_chunk.chars().count() + 1 + w_len
                    };
                    if next_len <= max_chars {
                        if !word_chunk.is_empty() {
                            word_chunk.push(' ');
                        }
                        word_chunk.push_str(word);
                    } else {
                        if !word_chunk.is_empty() {
                            chunks.push(std::mem::take(&mut word_chunk));
                        }
                        // Fallback ekstrem: jika 1 kata tunggal > max_chars, potong aman per char boundary
                        if w_len > max_chars {
                            chunks.extend(split_hard_chars(word, max_chars));
                        } else {
                            word_chunk.push_str(word);
                        }
                    }
                }
                current = word_chunk;
            } else {
                current = sentence;
            }
        }
    }

    if !current.is_empty() {
        chunks.push(current);
    }

    chunks
}

fn split_hard_chars(word: &str, max_chars: usize) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    let mut count = 0;
    for ch in word.chars() {
        if count == max_chars {
            out.push(std::mem::take(&mut current));
            count = 0;
        }
        current.push(ch);
        count += 1;
    }
    if !current.is_empty() {
        out.push(current);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::split_text_into_chunks;

    #[test]
    fn splits_long_indonesian_and_arabic_safely() {
        let id_text = "Assalamualaikum warahmatullahi wabarakatuh. Diberitahukan kepada seluruh santri, bahwa santri atas nama Ahmad Fauzi dari kamar Al-Ghazali 1, dimohon untuk segera menuju Kantor Keamanan Pesantren. Sekali lagi, Ahmad Fauzi harap segera menuju Kantor Keamanan. Terima kasih.";
        let chunks = split_text_into_chunks(id_text, 180);
        assert!(chunks.len() >= 2);
        assert!(chunks.iter().all(|c| c.chars().count() <= 180));

        let ar_text = "السلام عليكم ورحمة الله وبركاته. يُرجى من الطالب الكريم أحمد فوزي من غرفة الغزالي، التوجه فوراً إلى مكتب الأمن. نكرر، الطالب أحمد فوزي، يُرجى الحضور فوراً إلى مكتب الأمن. شكراً لتعاونكم، والسلام عليكم.";
        let ar_chunks = split_text_into_chunks(ar_text, 120);
        assert!(ar_chunks.len() >= 2);
        assert!(ar_chunks.iter().all(|c| c.chars().count() <= 120));
    }
}
