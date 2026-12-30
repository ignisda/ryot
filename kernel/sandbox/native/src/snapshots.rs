use std::collections::{BTreeMap, HashMap};
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::protocol::Tier;
use crate::{sha256, surface};

const MANIFEST: &str = "snapshots.json";

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    build: String,
    tiers: HashMap<Tier, ManifestEntry>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct ManifestEntry {
    sha256: String,
    imports: BTreeMap<String, String>,
}

pub struct Snapshot {
    pub bytes: &'static [u8],
    pub imports: BTreeMap<String, String>,
}

pub struct BuiltSnapshot {
    pub tier: Tier,
    pub bytes: Vec<u8>,
    pub imports: BTreeMap<String, String>,
}

fn snapshot_path(directory: &Path, tier: Tier) -> PathBuf {
    directory.join(format!("{}.snap", tier.as_str()))
}

fn read_manifest(path: &Path) -> Result<Manifest, String> {
    let text = std::fs::read_to_string(path).map_err(|error| error.to_string())?;
    let manifest: Manifest = serde_json::from_str(&text).map_err(|error| error.to_string())?;
    if manifest.build != surface::identity() {
        return Err("these snapshots belong to another build of the sandbox".to_owned());
    }
    for tier in Tier::ALL {
        if !manifest.tiers.contains_key(&tier) {
            return Err(format!("the {} tier is missing", tier.as_str()));
        }
    }
    Ok(manifest)
}

impl Snapshot {
    pub fn load(directory: &Path, tier: Tier) -> Result<Self, String> {
        let manifest_path = directory.join(MANIFEST);
        let mut manifest = read_manifest(&manifest_path)
            .map_err(|error| format!("{}: {error}", manifest_path.display()))?;
        let entry = manifest.tiers.remove(&tier).expect("every tier is present");

        let path = snapshot_path(directory, tier);
        let bytes = std::fs::read(&path).map_err(|error| format!("{}: {error}", path.display()))?;
        let digest = sha256::hex(&bytes);
        if digest != entry.sha256 {
            return Err(format!(
                "{} digest {digest} does not match the manifest digest {}",
                path.display(),
                entry.sha256
            ));
        }
        Ok(Self {
            bytes: Box::leak(bytes.into_boxed_slice()),
            imports: entry.imports,
        })
    }
}

/// Replaces the snapshots in a directory. The manifest is absent until all of them are written, so a
/// sidecar never starts from a partly written set.
pub fn publish(directory: &Path, snapshots: Vec<BuiltSnapshot>) -> io::Result<()> {
    std::fs::create_dir_all(directory)?;
    let manifest_path = directory.join(MANIFEST);
    if manifest_path.exists() {
        std::fs::remove_file(&manifest_path)?;
    }

    let mut manifest = Manifest {
        build: surface::identity(),
        tiers: HashMap::new(),
    };
    for snapshot in snapshots {
        std::fs::write(snapshot_path(directory, snapshot.tier), &snapshot.bytes)?;
        let entry = ManifestEntry {
            sha256: sha256::hex(&snapshot.bytes),
            imports: snapshot.imports,
        };
        manifest.tiers.insert(snapshot.tier, entry);
    }

    let temporary = directory.join("snapshots.json.tmp");
    std::fs::write(&temporary, serde_json::to_vec(&manifest)?)?;
    std::fs::rename(temporary, manifest_path)
}
