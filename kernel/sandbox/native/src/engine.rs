use wasmtime::{Config, WasmFeatures};

/// Wasm frames a script may stack. QuickJS throws a RangeError long before; this only backs it up.
pub const WASM_STACK_BYTES: usize = 6 * 1024 * 1024;

/// The settings a compiled runtime image depends on. The build and the sidecar must agree on them.
pub fn config() -> Config {
    let mut config = Config::new();
    config
        .epoch_interruption(true)
        .memory_init_cow(true)
        .max_wasm_stack(WASM_STACK_BYTES)
        .async_stack_size(WASM_STACK_BYTES)
        .gc_support(false)
        .wasm_features(
            WasmFeatures::THREADS
                | WasmFeatures::COMPONENT_MODEL
                | WasmFeatures::GC_TYPES
                | WasmFeatures::EXCEPTIONS
                | WasmFeatures::FUNCTION_REFERENCES
                | WasmFeatures::GC
                | WasmFeatures::STACK_SWITCHING
                | WasmFeatures::SHARED_EVERYTHING_THREADS,
            false,
        )
        .generate_address_map(false)
        .wasm_backtrace_max_frames(None);
    config
}
