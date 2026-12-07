use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use moka::future::Cache;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct TtsCacheStats {
    pub entries: u64,
    pub approx_bytes: u64,
    pub max_bytes: u64,
    pub ttl_secs: u64,
    pub hits: u64,
    pub misses: u64,
}

/// Bounded in-memory cache untuk audio MP3 TTS memakai Moka (eviction berbasis ukuran byte + TTL).
/// Dirancang ketat agar tidak pernah tumbuh tanpa batas / bocor memori.
#[derive(Clone)]
pub struct TtsCache {
    cache: Cache<String, Arc<Vec<u8>>>,
    max_bytes: u64,
    ttl_secs: u64,
    hits: Arc<AtomicU64>,
    misses: Arc<AtomicU64>,
}

impl TtsCache {
    pub fn new(max_bytes: u64, ttl_secs: u64) -> Self {
        let cache = Cache::builder()
            .weigher(|_k: &String, v: &Arc<Vec<u8>>| -> u32 {
                u32::try_from(v.len()).unwrap_or(u32::MAX)
            })
            .max_capacity(max_bytes)
            .time_to_live(Duration::from_secs(ttl_secs))
            .build();

        Self {
            cache,
            max_bytes,
            ttl_secs,
            hits: Arc::new(AtomicU64::new(0)),
            misses: Arc::new(AtomicU64::new(0)),
        }
    }

    pub async fn get(&self, key: &str) -> Option<Arc<Vec<u8>>> {
        match self.cache.get(key).await {
            Some(bytes) => {
                self.hits.fetch_add(1, Ordering::Relaxed);
                Some(bytes)
            }
            None => {
                self.misses.fetch_add(1, Ordering::Relaxed);
                None
            }
        }
    }

    pub async fn insert(&self, key: String, bytes: Arc<Vec<u8>>) {
        // Jangan simpan satu item jika melebihi 25% kapasitas cache total
        if (bytes.len() as u64) <= self.max_bytes / 4 {
            self.cache.insert(key, bytes).await;
        }
    }

    pub fn stats(&self) -> TtsCacheStats {
        TtsCacheStats {
            entries: self.cache.entry_count(),
            approx_bytes: self.cache.weighted_size(),
            max_bytes: self.max_bytes,
            ttl_secs: self.ttl_secs,
            hits: self.hits.load(Ordering::Relaxed),
            misses: self.misses.load(Ordering::Relaxed),
        }
    }
}
