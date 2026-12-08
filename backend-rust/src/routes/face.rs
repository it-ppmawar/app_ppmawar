use axum::Json;
use axum::extract::{Query, State};
use axum::http::HeaderMap;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::auth::{OperatorAuth, require_attendance_operator};
use crate::error::AppError;
use crate::routes::panggilan_stream::verify_internal_secret;
use crate::services::face_index::{
    DEFAULT_THRESHOLD, DESCRIPTOR_DIM, FaceScopeFilter, parse_descriptor_slice,
    resolve_quick_token_murid_ids,
};
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct FaceStatusQuery {
    pub quick_token: Option<String>,
    pub jenis_kelamin: Option<String>,
    pub kelas_madin_id: Option<i64>,
    pub kelas_quran_id: Option<i64>,
    pub kamar_id: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct FaceMatchBody {
    pub descriptor: Vec<f32>,
    pub threshold: Option<f32>,
    pub quick_token: Option<String>,
    pub jenis_kelamin: Option<String>,
    pub kelas_madin_id: Option<i64>,
    pub kelas_quran_id: Option<i64>,
    pub kamar_id: Option<i64>,
}

/// GET /api/face/status — status ringan (~150 byte) jumlah santri ter-enroll tanpa mengunduh 1,8 MB vektor.
pub async fn face_status_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<FaceStatusQuery>,
) -> Result<Json<Value>, AppError> {
    let auth = require_attendance_operator(
        &headers,
        query.quick_token.as_deref(),
        &state.config.jwt_secret,
        &state.db,
        true,
    )
    .await?;

    // Lazy load jika startup reload belum sempat selesai
    if state.face_index.snapshot().await.loaded_at.is_none() {
        let _ = state.face_index.reload_from_db(&state.db).await;
    }

    let filter = build_scope_filter(
        &auth,
        &state,
        query.jenis_kelamin,
        query.kelas_madin_id,
        query.kelas_quran_id,
        query.kamar_id,
    )
    .await?;

    let (total, scope_count, loaded_at) = state.face_index.count_in_scope(&filter).await;

    Ok(Json(json!({
        "success": true,
        "ready": true,
        "engine": "rust-in-memory",
        "count": scope_count,
        "total_enrolled": total,
        "loaded_at": loaded_at,
    })))
}

/// POST /api/face/match — cocokkan 128-d vektor dari kamera HP langsung di RAM Rust (< 1 ms).
pub async fn face_match_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<FaceMatchBody>,
) -> Result<Json<Value>, AppError> {
    let auth = require_attendance_operator(
        &headers,
        body.quick_token.as_deref(),
        &state.config.jwt_secret,
        &state.db,
        true,
    )
    .await?;

    let Some(probe) = parse_descriptor_slice(&body.descriptor) else {
        return Err(AppError::BadRequest(format!(
            "Parameter descriptor harus berupa tepat {DESCRIPTOR_DIM} angka valid."
        )));
    };

    if state.face_index.snapshot().await.loaded_at.is_none() {
        let _ = state.face_index.reload_from_db(&state.db).await;
    }

    let threshold = body
        .threshold
        .filter(|t| t.is_finite())
        .unwrap_or(DEFAULT_THRESHOLD)
        .clamp(0.20, 0.60);

    let filter = build_scope_filter(
        &auth,
        &state,
        body.jenis_kelamin,
        body.kelas_madin_id,
        body.kelas_quran_id,
        body.kamar_id,
    )
    .await?;

    let outcome = state
        .face_index
        .match_descriptor(&probe, threshold, &filter)
        .await;

    Ok(Json(json!({
        "success": true,
        "matched": outcome.matched,
        "match": outcome.hit,
        "best_distance": outcome.best_distance,
        "candidates": outcome.candidates,
        "elapsed_us": outcome.elapsed_us,
    })))
}

/// POST /api/internal/face/reload — dipanggil Next.js begitu admin menyimpan enrollment wajah baru.
pub async fn internal_face_reload_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, AppError> {
    verify_internal_secret(&state, &headers)?;
    let count = state.face_index.reload_from_db(&state.db).await?;
    Ok(Json(json!({
        "success": true,
        "reloaded": true,
        "entries": count,
    })))
}

async fn build_scope_filter(
    auth: &OperatorAuth,
    state: &AppState,
    jenis_kelamin: Option<String>,
    kelas_madin_id: Option<i64>,
    kelas_quran_id: Option<i64>,
    kamar_id: Option<i64>,
) -> Result<FaceScopeFilter, AppError> {
    match auth {
        OperatorAuth::QuickToken { tipe, jadwal_id } => {
            let allowed = resolve_quick_token_murid_ids(&state.db, tipe, *jadwal_id).await?;
            Ok(FaceScopeFilter {
                allowed_murid_ids: Some(allowed),
                jenis_kelamin: None,
                kelas_madin_id: None,
                kelas_quran_id: None,
                kamar_id: None,
            })
        }
        OperatorAuth::Cookie { .. } => Ok(FaceScopeFilter {
            allowed_murid_ids: None,
            jenis_kelamin: jenis_kelamin
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            kelas_madin_id,
            kelas_quran_id,
            kamar_id,
        }),
    }
}
