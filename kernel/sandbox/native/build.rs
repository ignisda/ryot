#[path = "src/engine.rs"]
mod engine;
#[path = "src/sha256.rs"]
mod sha256;

use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::Value;
use wasmtime::{Caller, Engine, Extern, Instance, Linker, Memory, OptLevel, Result, Store};
use wasmtime_wizer::Wizer;

const GUEST_TARGET: &str = "wasm32-unknown-unknown";
const SHADOW_STACK_BYTES: usize = 4 * 1024 * 1024;
const RUNNER: &str = "ryot-bootstrap:/runner.mjs";
const BROWSER_MODULE: &str = "youtubei";

fn read(path: &Path) -> String {
    std::fs::read_to_string(path).unwrap_or_else(|error| {
        panic!(
            "{}: {error}; run the @ryot-io/sandbox runtime build to generate the sandbox runtime payload",
            path.display()
        )
    })
}

/// The archiver of the pinned toolchain; the system one may not index Wasm objects.
fn archiver() -> PathBuf {
    let rustc = std::env::var("RUSTC").expect("rustc");
    let output = Command::new(rustc)
        .args(["--print", "target-libdir"])
        .output()
        .expect("rustc target directory");
    PathBuf::from(String::from_utf8(output.stdout).expect("path").trim())
        .with_file_name("bin")
        .join("llvm-ar")
}

fn compile_guest(directory: &Path, target_directory: &Path) -> Vec<u8> {
    let mut command = Command::new(std::env::var("CARGO").expect("cargo"));
    for (name, _) in std::env::vars_os() {
        let name = name.to_string_lossy();
        if name.starts_with("CARGO_") && name != "CARGO_HOME" || name.starts_with("CC_") {
            command.env_remove(name.as_ref());
        }
    }
    let status = command
        .current_dir(directory)
        .args(["build", "--release", "--locked", "--target", GUEST_TARGET])
        .arg("--target-dir")
        .arg(target_directory)
        .env_remove("RUSTC_WORKSPACE_WRAPPER")
        .env("CC_wasm32_unknown_unknown", "clang")
        .env("AR_wasm32_unknown_unknown", archiver())
        .env(
            "RUSTFLAGS",
            format!("-Clink-arg=-zstack-size={SHADOW_STACK_BYTES}"),
        )
        .status()
        .expect("guest build");
    assert!(status.success(), "the sandbox guest did not build");
    let file = target_directory
        .join(GUEST_TARGET)
        .join("release/ryot_sandbox_guest.wasm");
    std::fs::read(&file).unwrap_or_else(|error| panic!("{}: {error}", file.display()))
}

fn memory(caller: &mut Caller<()>) -> Memory {
    caller
        .get_export("memory")
        .and_then(Extern::into_memory)
        .expect("guest memory")
}

/// What the guest sees while the image is built: a stopped clock and no host.
fn build_host(engine: &Engine) -> Linker<()> {
    let mut linker = Linker::new(engine);
    let unavailable = || wasmtime::Error::msg("the host is unavailable while the runtime loads");
    linker
        .func_wrap("env", "__rquickjs_host_now_us", || 0_f64)
        .and_then(|linker| linker.func_wrap("ryot", "elapsed_ms", || 0_f64))
        .and_then(|linker| {
            linker.func_wrap(
                "ryot",
                "random",
                |mut caller: Caller<()>, target: u32, length: u32| {
                    let target = target as usize;
                    memory(&mut caller).data_mut(&mut caller)[target..target + length as usize]
                        .fill(0x5a);
                },
            )
        })
        .and_then(|linker| {
            linker.func_wrap(
                "ryot",
                "console",
                |mut caller: Caller<()>, _: u32, message: u32, length: u32| {
                    let message = message as usize;
                    let memory = memory(&mut caller);
                    let text = &memory.data(&caller)[message..message + length as usize];
                    println!(
                        "cargo:warning={}",
                        String::from_utf8_lossy(text).replace('\n', " | ")
                    );
                },
            )
        })
        .and_then(|linker| {
            linker.func_wrap(
                "ryot",
                "host_call",
                move |_: u32, _: u32, _: u32, _: u32| -> Result<u32> { Err(unavailable()) },
            )
        })
        .and_then(|linker| {
            linker.func_wrap(
                "ryot",
                "inline_batch",
                move |_: u32, _: u32| -> Result<u64> { Err(unavailable()) },
            )
        })
        .and_then(|linker| {
            linker.func_wrap("ryot", "source_map", move || -> Result<u64> {
                Err(unavailable())
            })
        })
        .expect("build host");
    linker
}

struct Loading<'a> {
    store: &'a mut Store<()>,
    instance: Instance,
}

impl Loading<'_> {
    fn give(&mut self, text: &str) -> (u32, u32) {
        let allocate = self
            .instance
            .get_typed_func::<u32, u32>(&mut *self.store, "allocate")
            .expect("allocate");
        let block = allocate
            .call(&mut *self.store, text.len() as u32)
            .expect("guest memory");
        self.instance
            .get_memory(&mut *self.store, "memory")
            .expect("guest memory")
            .write(&mut *self.store, block as usize, text.as_bytes())
            .expect("guest memory");
        (block, text.len() as u32)
    }

    fn call(&mut self, name: &str) {
        self.instance
            .get_typed_func::<(), ()>(&mut *self.store, name)
            .and_then(|function| function.call(&mut *self.store, ()))
            .unwrap_or_else(|error| panic!("{name}: {error:?}"));
    }

    fn call_with(&mut self, name: &str, text: &str) {
        let text = self.give(text);
        self.instance
            .get_typed_func::<(u32, u32), ()>(&mut *self.store, name)
            .and_then(|function| function.call(&mut *self.store, text))
            .unwrap_or_else(|error| panic!("{name}: {error:?}"));
    }

    fn call_with_pair(&mut self, name: &str, first: &str, second: &str) {
        let (first, first_length) = self.give(first);
        let (second, second_length) = self.give(second);
        self.instance
            .get_typed_func::<(u32, u32, u32, u32), ()>(&mut *self.store, name)
            .and_then(|function| {
                function.call(
                    &mut *self.store,
                    (first, first_length, second, second_length),
                )
            })
            .unwrap_or_else(|error| panic!("{name}: {error:?}"));
    }
}

fn load_runtime(loading: &mut Loading, native: &Path) {
    let payload = native.join("payload");
    loading.call("start");
    for script in ["intl.js", "bootstrap.js", "browser.js"] {
        loading.call_with("add_script", &read(&native.join("js").join(script)));
    }
    let metadata: Value = serde_json::from_str(&read(&payload.join("runtime-metadata.json")))
        .expect("runtime metadata");
    let mut modules = Vec::new();
    for dependency in metadata["dependencies"].as_array().expect("dependencies") {
        let file = dependency["runtimeFile"].as_str().expect("runtime file");
        let target = format!("ryot-runtime:/{file}");
        loading.call_with_pair("add_source", &target, &read(&payload.join(file)));
        for specifier in std::iter::once(&dependency["sdkImport"])
            .chain(dependency["aliases"].as_array().expect("aliases"))
        {
            loading.call_with_pair(
                "add_import",
                specifier.as_str().expect("specifier"),
                &target,
            );
        }
        if dependency["name"] == BROWSER_MODULE {
            loading.call_with("set_browser_module", &target);
        }
        modules.push(target);
    }
    loading.call_with_pair("add_source", RUNNER, &read(&payload.join("runner.mjs")));
    for module in modules.iter().map(String::as_str).chain([RUNNER]) {
        loading.call_with("evaluate_module", module);
    }
}

fn block_on<T>(future: impl Future<Output = T>) -> T {
    let mut future = std::pin::pin!(future);
    let mut context = std::task::Context::from_waker(std::task::Waker::noop());
    loop {
        if let std::task::Poll::Ready(value) = future.as_mut().poll(&mut context) {
            return value;
        }
    }
}

/// Runs the guest until its runtime modules are loaded and keeps that state as the new module.
fn preload(guest: &[u8], native: &Path) -> Vec<u8> {
    let mut config = engine::config();
    config.epoch_interruption(false);
    let engine = Engine::new(&config).expect("build engine");
    let linker = build_host(&engine);
    let mut store = Store::new(&engine, ());
    let mut wizer = Wizer::new();
    wizer.init_func("seal");
    block_on(wizer.run(&mut store, guest, async |store, module| {
        let instance = linker.instantiate(&mut *store, module)?;
        load_runtime(&mut Loading { store, instance }, native);
        Ok(instance)
    }))
    .unwrap_or_else(|error| panic!("runtime image: {error:?}"))
}

/// Compiles for the oldest processors Ryot supports, not for the machine that builds the image.
fn compile(runtime: &[u8]) -> Vec<u8> {
    let target = std::env::var("TARGET").expect("target");
    let mut config = engine::config();
    config
        .cranelift_opt_level(OptLevel::Speed)
        .target(&target)
        .expect("compilation target");
    if target.starts_with("x86_64") {
        for feature in [
            "has_sse3",
            "has_ssse3",
            "has_sse41",
            "has_sse42",
            "has_popcnt",
        ] {
            // SAFETY: these are x86-64-v2 features, and the sidecar checks them before loading.
            unsafe { config.cranelift_flag_enable(feature) };
        }
    }
    Engine::new(&config)
        .and_then(|engine| engine.precompile_module(runtime))
        .unwrap_or_else(|error| panic!("runtime compilation: {error:?}"))
}

fn main() {
    let native = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("manifest directory"));
    let out = PathBuf::from(std::env::var("OUT_DIR").expect("output directory"));
    for input in [
        "js",
        "payload",
        "guest/src",
        "guest/Cargo.toml",
        "guest/Cargo.lock",
        "src/engine.rs",
        "src/sha256.rs",
    ] {
        println!("cargo:rerun-if-changed={}", native.join(input).display());
    }
    let guest = compile_guest(&native.join("guest"), &out.join("guest"));
    let image = compile(&preload(&guest, &native));
    println!(
        "cargo:rustc-env=RYOT_RUNTIME_SHA256={}",
        sha256::hex(&image)
    );
    std::fs::write(out.join("runtime.cwasm"), image).expect("write runtime image");
}
