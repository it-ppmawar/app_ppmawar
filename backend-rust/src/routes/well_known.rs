use axum::Json;
use axum::extract::State;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde_json::json;

use crate::state::AppState;

/// Endpoint Android App Links — kompatibel 1:1 dengan `server.js`.
pub async fn assetlinks_handler(State(state): State<AppState>) -> Response {
    let package_name = state.config.android_app_id.trim();
    let fingerprints: Vec<String> = state
        .config
        .android_app_sha256_fingerprints
        .split(['\r', '\n', ',', ';'])
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .collect();

    if package_name.is_empty() || fingerprints.is_empty() {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Android App Links belum dikonfigurasi." })),
        )
            .into_response();
    }

    if !fingerprints
        .iter()
        .all(|fp| is_valid_sha256_fingerprint(fp))
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Format fingerprint sertifikat Android tidak valid." })),
        )
            .into_response();
    }

    let body = json!([
        {
            "relation": ["delegate_permission/common.handle_all_urls"],
            "target": {
                "namespace": "android_app",
                "package_name": package_name,
                "sha256_cert_fingerprints": fingerprints,
            }
        }
    ]);

    let mut resp = (StatusCode::OK, Json(body)).into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=900"),
    );
    resp
}

/// Endpoint iOS Universal Links — kompatibel 1:1 dengan `server.js`.
pub async fn apple_app_site_association_handler(State(state): State<AppState>) -> Response {
    let prefix = state.config.ios_app_id_prefix.trim();
    let bundle_id = state.config.ios_bundle_id.trim();

    if prefix.is_empty() || bundle_id.is_empty() {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "iOS Universal Links belum dikonfigurasi." })),
        )
            .into_response();
    }

    let app_id = format!("{prefix}.{bundle_id}");
    let body = json!({
        "applinks": {
            "apps": [],
            "details": [
                {
                    "appIDs": [app_id],
                    "components": [
                        { "/": "/*" }
                    ]
                }
            ]
        }
    });

    let mut resp = (StatusCode::OK, Json(body)).into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=900"),
    );
    resp
}

/// Validasi format SHA-256 hex berpemisah titik dua (`AA:BB:...:ZZ`, 32 oktet).
pub fn is_valid_sha256_fingerprint(value: &str) -> bool {
    let parts: Vec<&str> = value.split(':').collect();
    if parts.len() != 32 {
        return false;
    }
    parts
        .iter()
        .all(|octet| octet.len() == 2 && octet.bytes().all(|b| b.is_ascii_hexdigit()))
}

#[cfg(test)]
mod tests {
    use super::is_valid_sha256_fingerprint;

    #[test]
    fn validates_sha256_fingerprint_format() {
        let valid = "AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99";
        assert!(is_valid_sha256_fingerprint(valid));
        assert!(!is_valid_sha256_fingerprint("AA:BB:CC"));
        assert!(!is_valid_sha256_fingerprint(
            "GG:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99"
        ));
    }
}
