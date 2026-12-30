use std::collections::{BTreeMap, HashMap};
use std::io;
use std::path::Path;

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

fn file_name(tier: Tier) -> String {
    format!("{}.snap", tier.as_str())
}

impl Snapshot {
    pub fn load(directory: &Path, tier: Tier) -> Result<Self, String> {
        let manifest = directory.join(MANIFEST);
        let invalid = |error: &dyn std::fmt::Display| format!("{}: {error}", manifest.display());
        let text = std::fs::read_to_string(&manifest).map_err(|error| invalid(&error))?;
        let Manifest { build, mut tiers } =
            serde_json::from_str(&text).map_err(|error| invalid(&error))?;
        if build != surface::identity() {
            return Err(invalid(
                &"these snapshots belong to another build of the sandbox",
            ));
        }
        if let Some(missing) = Tier::ALL.iter().find(|tier| !tiers.contains_key(tier)) {
            return Err(invalid(&format!(
                "the {} tier is missing",
                missing.as_str()
            )));
        }
        let entry = tiers.remove(&tier).expect("every tier is present");
        let path = directory.join(file_name(tier));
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
pub fn publish(
    directory: &Path,
    snapshots: Vec<(Tier, Vec<u8>, BTreeMap<String, String>)>,
) -> io::Result<()> {
    std::fs::create_dir_all(directory)?;
    let manifest = directory.join(MANIFEST);
    match std::fs::remove_file(&manifest) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
        _ => {}
    }
    let mut tiers = HashMap::new();
    for (tier, bytes, imports) in snapshots {
        std::fs::write(directory.join(file_name(tier)), &bytes)?;
        let sha256 = sha256::hex(&bytes);
        tiers.insert(tier, ManifestEntry { sha256, imports });
    }
    let build = surface::identity();
    let temporary = directory.join(format!("{MANIFEST}.tmp"));
    std::fs::write(&temporary, serde_json::to_vec(&Manifest { build, tiers })?)?;
    std::fs::rename(temporary, manifest)
}
