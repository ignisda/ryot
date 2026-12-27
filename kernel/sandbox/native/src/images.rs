use std::collections::HashMap;
use std::sync::{Arc, Mutex};

pub const IMAGE_CACHE_BYTES: usize = 64 * 1024 * 1024;

/// The memory a loaded script added to the runtime image, so that later runs skip loading it.
pub struct Image {
    /// Length of the whole linear memory.
    pub memory_bytes: usize,
    /// Start offset and length of each stretch of changed pages, in the order `data` holds them.
    pub ranges: Vec<(usize, usize)>,
    pub data: Vec<u8>,
}

#[derive(Clone)]
pub enum Loaded {
    Image(Arc<Image>),
    /// Loading the script did something that belongs to one run, so every run loads it again.
    EachRun,
}

impl Loaded {
    fn bytes(&self) -> usize {
        match self {
            Self::Image(image) => image.data.len(),
            Self::EachRun => 0,
        }
    }
}

/// Loaded scripts by verified source SHA-256, shared by every worker of a sidecar.
pub struct ImageCache {
    capacity: usize,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    entries: HashMap<String, Cached>,
    bytes: usize,
    clock: u64,
}

struct Cached {
    loaded: Loaded,
    used: u64,
}

const ENTRY_BYTES: usize = 256;

impl ImageCache {
    pub fn new(capacity: usize) -> Self {
        Self {
            capacity,
            state: Mutex::default(),
        }
    }

    pub fn get(&self, sha256: &str) -> Option<Loaded> {
        let mut state = self.state.lock().expect("image cache");
        state.clock += 1;
        let clock = state.clock;
        let cached = state.entries.get_mut(sha256)?;
        cached.used = clock;
        Some(cached.loaded.clone())
    }

    pub fn insert(&self, sha256: &str, loaded: Loaded) {
        let size = ENTRY_BYTES + loaded.bytes();
        let mut state = self.state.lock().expect("image cache");
        if let Some(stale) = state.entries.remove(sha256) {
            state.bytes -= ENTRY_BYTES + stale.loaded.bytes();
        }
        if size > self.capacity {
            return;
        }
        while state.bytes + size > self.capacity {
            let oldest = state
                .entries
                .iter()
                .min_by_key(|(_, cached)| cached.used)
                .map(|(key, _)| key.clone())
                .expect("cached entries cover the used bytes");
            let evicted = state.entries.remove(&oldest).expect("oldest entry");
            state.bytes -= ENTRY_BYTES + evicted.loaded.bytes();
        }
        state.clock += 1;
        let used = state.clock;
        state.bytes += size;
        state
            .entries
            .insert(sha256.to_owned(), Cached { loaded, used });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn image(kibibytes: usize) -> Loaded {
        Loaded::Image(Arc::new(Image {
            memory_bytes: 0,
            ranges: Vec::new(),
            data: vec![0; kibibytes * 1024],
        }))
    }

    #[test]
    fn eviction_removes_least_recently_used_entries_within_the_byte_bound() {
        let cache = ImageCache::new(11 * 1024);
        cache.insert("a", image(4));
        cache.insert("b", image(4));
        assert!(cache.get("a").is_some());
        cache.insert("c", image(4));
        assert!(cache.get("b").is_none());
        assert!(cache.get("a").is_some());
        assert!(cache.get("c").is_some());

        cache.insert("d", image(10));
        assert!(cache.get("a").is_none());
        assert!(cache.get("c").is_none());
        assert!(cache.get("d").is_some());
    }

    #[test]
    fn replacing_an_entry_releases_its_bytes() {
        let cache = ImageCache::new(11 * 1024);
        cache.insert("a", image(6));
        cache.insert("a", image(6));
        cache.insert("b", image(4));
        assert!(cache.get("a").is_some());

        cache.insert("a", image(11));
        assert!(cache.get("a").is_none());
        assert!(cache.get("b").is_some());
    }
}
