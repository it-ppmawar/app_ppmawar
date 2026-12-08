use std::io::Read;

use axum::http::HeaderMap;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use chrono::{NaiveDateTime, Utc};
use flate2::read::DeflateDecoder;
use hmac::{Hmac, Mac};
use serde_json::Value;
use sha2::Sha256;
use sqlx::{MySqlPool, Row};
use subtle::ConstantTimeEq;

use crate::error::AppError;

type HmacSha256 = Hmac<Sha256>;

const BLOCKED_ROLES: &[&str] = &["wali_murid", "wali_alumni", "alumni", "tamu"];
const SHORT_TOKEN_GRACE_SECS: i64 = 15 * 60;

#[derive(Debug, Clone)]
pub enum OperatorAuth {
    Cookie {
        #[allow(dead_code)]
        role: String,
    },
    QuickToken {
        tipe: String,
        jadwal_id: i64,
    },
}

/// Memverifikasi autentikasi operator absensi yang kompatibel 1:1 dengan Next.js:
/// 1. Cookie `token` berisi JWT HS256 (menolak role `wali_murid`, `wali_alumni`, `alumni`, `tamu`).
/// 2. Opsional: header `x-quick-token` atau query `quick_token` berisi token pintasan `quick_absen`
///    (mendukung tabel MySQL `app_short_tokens`, format compact `s_...`, dan legacy JWT `eyJ...`).
pub async fn require_attendance_operator(
    headers: &HeaderMap,
    query_quick_token: Option<&str>,
    jwt_secret: &str,
    pool: &MySqlPool,
    allow_quick_token: bool,
) -> Result<OperatorAuth, AppError> {
    let mut forbidden_cookie = false;

    if let Some(cookie_token) = extract_cookie(headers, "token")
        && let Some(payload) = verify_jwt_hs256(&cookie_token, jwt_secret)
    {
        let role = payload
            .get("role")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();

        if !role.is_empty() && !BLOCKED_ROLES.contains(&role.as_str()) {
            return Ok(OperatorAuth::Cookie { role });
        }
        forbidden_cookie = true;
    }

    if allow_quick_token {
        let raw_quick = headers
            .get("x-quick-token")
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .or_else(|| query_quick_token.map(str::trim).filter(|s| !s.is_empty()));

        if let Some(qt) = raw_quick
            && let Some(payload) = resolve_short_token(qt, jwt_secret, pool).await
        {
            let token_type = payload.get("type").and_then(Value::as_str).unwrap_or("");
            let jadwal_id = payload.get("jadwal_id").and_then(|v| {
                v.as_i64()
                    .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
            });
            let tipe = payload
                .get("tipe")
                .and_then(Value::as_str)
                .map(|s| s.trim().to_ascii_lowercase())
                .filter(|s| !s.is_empty());

            if token_type == "quick_absen"
                && let (Some(jid), Some(t)) = (jadwal_id, tipe)
            {
                return Ok(OperatorAuth::QuickToken {
                    tipe: t,
                    jadwal_id: jid,
                });
            }
        }
    }

    if forbidden_cookie {
        return Err(AppError::Forbidden(
            "Akses ditolak: akun Anda tidak memiliki izin untuk fitur absensi ini.".to_string(),
        ));
    }

    Err(AppError::Unauthorized(
        "Sesi tidak valid atau belum login. Silakan login terlebih dahulu.".to_string(),
    ))
}

fn extract_cookie(headers: &HeaderMap, name: &str) -> Option<String> {
    let prefix = format!("{name}=");
    for header_val in headers.get_all(axum::http::header::COOKIE) {
        let Ok(raw) = header_val.to_str() else {
            continue;
        };
        for pair in raw.split(';') {
            let trimmed = pair.trim();
            if let Some(val) = trimmed.strip_prefix(&prefix) {
                let v = val.trim();
                if !v.is_empty() {
                    return Some(v.to_string());
                }
            }
        }
    }
    None
}

/// Verifikasi JWT HS256 murni tanpa dependensi C, identik dengan `jsonwebtoken` di Next.js.
pub fn verify_jwt_hs256(token: &str, secret: &str) -> Option<Value> {
    let mut parts = token.trim().split('.');
    let header_b64 = parts.next()?;
    let payload_b64 = parts.next()?;
    let sig_b64 = parts.next()?;
    if parts.next().is_some() {
        return None;
    }

    let header_bytes = URL_SAFE_NO_PAD.decode(header_b64).ok()?;
    let header_json: Value = serde_json::from_slice(&header_bytes).ok()?;
    if header_json.get("alg").and_then(Value::as_str) != Some("HS256") {
        return None;
    }

    let signing_input = format!("{header_b64}.{payload_b64}");
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).ok()?;
    mac.update(signing_input.as_bytes());
    let expected_sig = mac.finalize().into_bytes();

    let provided_sig = URL_SAFE_NO_PAD.decode(sig_b64).ok()?;
    if provided_sig.len() != expected_sig.len()
        || !bool::from(provided_sig.ct_eq(expected_sig.as_slice()))
    {
        return None;
    }

    let payload_bytes = URL_SAFE_NO_PAD.decode(payload_b64).ok()?;
    let payload: Value = serde_json::from_slice(&payload_bytes).ok()?;

    if let Some(exp) = payload.get("exp").and_then(Value::as_i64)
        && Utc::now().timestamp() > exp
    {
        return None;
    }

    Some(payload)
}

/// Verifikasi compact stateless token `s_<base64url_deflate_json>_<base64url_hmac_12bytes>`.
pub fn verify_compact_stateless_token(token: &str, secret: &str) -> Option<Value> {
    if !token.starts_with("s_") || token.len() < 20 {
        return None;
    }
    // Signature is 12-byte HMAC encoded with URL_SAFE_NO_PAD (always 16 ASCII chars).
    // Slice at exact offset `len - 17` instead of `rfind('_')` because base64url itself uses `_`.
    let sep_idx = token.len().checked_sub(17)?;
    if sep_idx <= 2 || token.as_bytes().get(sep_idx) != Some(&b'_') {
        return None;
    }

    let payload_b64 = &token[2..sep_idx];
    let sig_b64 = &token[sep_idx + 1..];

    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).ok()?;
    mac.update(format!("s_{payload_b64}").as_bytes());
    let digest = mac.finalize().into_bytes();
    let expected_12 = &digest[..12];

    let provided_sig = URL_SAFE_NO_PAD.decode(sig_b64).ok()?;
    if provided_sig.len() != expected_12.len() || !bool::from(provided_sig.ct_eq(expected_12)) {
        return None;
    }

    let compressed = URL_SAFE_NO_PAD.decode(payload_b64).ok()?;
    let mut decoder = DeflateDecoder::new(compressed.as_slice());
    let mut json_str = String::new();
    decoder.read_to_string(&mut json_str).ok()?;
    let parsed: Value = serde_json::from_str(&json_str).ok()?;

    if let Some(exp) = parsed.get("exp").and_then(Value::as_i64)
        && Utc::now().timestamp() > exp
    {
        return None;
    }

    Some(parsed)
}

async fn resolve_short_token(token: &str, jwt_secret: &str, pool: &MySqlPool) -> Option<Value> {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return None;
    }

    if trimmed.starts_with("s_") {
        return verify_compact_stateless_token(trimmed, jwt_secret);
    }

    if trimmed.starts_with("eyJ") || trimmed.matches('.').count() == 2 {
        return verify_jwt_hs256(trimmed, jwt_secret);
    }

    let row =
        sqlx::query("SELECT payload, expires_at FROM app_short_tokens WHERE token = ? LIMIT 1")
            .bind(trimmed)
            .fetch_optional(pool)
            .await
            .ok()
            .flatten()?;

    let payload_str: String = row.try_get("payload").ok()?;
    let parsed: Value = serde_json::from_str(&payload_str).ok()?;

    let now_secs = Utc::now().timestamp();
    if let Some(exp) = parsed.get("exp").and_then(Value::as_i64) {
        if exp > 0 && exp + SHORT_TOKEN_GRACE_SECS < now_secs {
            return None;
        }
    } else if let Ok(Some(exp_dt)) = row.try_get::<Option<NaiveDateTime>, _>("expires_at") {
        // Toleransi interpretasi WIB (+7) vs UTC sesuai shortToken.ts
        let as_utc = exp_dt.and_utc().timestamp();
        let as_wib_in_utc = as_utc - 7 * 3600;
        let effective_exp = as_utc.max(as_wib_in_utc);
        if effective_exp + SHORT_TOKEN_GRACE_SECS < now_secs {
            return None;
        }
    }

    Some(parsed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::Compression;
    use flate2::write::DeflateEncoder;
    use std::io::Write;

    #[test]
    fn verifies_valid_and_rejects_tampered_jwt() {
        let secret = "unit_test_secret";
        let header = URL_SAFE_NO_PAD.encode(r#"{"alg":"HS256","typ":"JWT"}"#);
        let exp = Utc::now().timestamp() + 3600;
        let payload = URL_SAFE_NO_PAD.encode(format!(r#"{{"role":"admin","exp":{exp}}}"#));
        let signing_input = format!("{header}.{payload}");

        let mut mac = match HmacSha256::new_from_slice(secret.as_bytes()) {
            Ok(m) => m,
            Err(_) => panic!("hmac init failed"),
        };
        mac.update(signing_input.as_bytes());
        let sig = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
        let jwt = format!("{signing_input}.{sig}");

        let verified = verify_jwt_hs256(&jwt, secret);
        assert!(verified.is_some());
        assert!(verify_jwt_hs256(&jwt, "wrong_secret").is_none());
    }

    #[test]
    fn verifies_compact_stateless_short_token() {
        let secret = "unit_test_secret";
        let exp = Utc::now().timestamp() + 3600;
        let json = format!(r#"{{"type":"quick_absen","tipe":"madin","jadwal_id":42,"exp":{exp}}}"#);

        let mut encoder = DeflateEncoder::new(Vec::new(), Compression::default());
        assert!(encoder.write_all(json.as_bytes()).is_ok());
        let compressed = match encoder.finish() {
            Ok(v) => v,
            Err(_) => panic!("deflate finish failed"),
        };
        let payload_b64 = URL_SAFE_NO_PAD.encode(compressed);

        let mut mac = match HmacSha256::new_from_slice(secret.as_bytes()) {
            Ok(m) => m,
            Err(_) => panic!("hmac init failed"),
        };
        mac.update(format!("s_{payload_b64}").as_bytes());
        let sig = URL_SAFE_NO_PAD.encode(&mac.finalize().into_bytes()[..12]);
        let token = format!("s_{payload_b64}_{sig}");

        let parsed = verify_compact_stateless_token(&token, secret);
        assert!(parsed.is_some());
        assert!(verify_compact_stateless_token(&token, "other").is_none());
    }
}
