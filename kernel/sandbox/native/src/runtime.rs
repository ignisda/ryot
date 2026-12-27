use std::cell::RefCell;
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::rc::Rc;
use std::sync::Arc;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use wasmtime::error::Context;
use wasmtime::{
    Caller, Engine, Error, Instance, InstanceAllocationStrategy, InstancePre, Linker, Memory,
    Module, PoolingAllocationConfig, ResourceLimiter, Result, Store, TypedFunc, UpdateDeadline,
};

use crate::console::{ConsoleCollector, MESSAGE_BYTES};
use crate::execute::{HostLink, Reply};
use crate::images::Image;
use crate::protocol::{Level, LimitKind};
use crate::registry::Entry;
use crate::sha256;

const DIGEST: &str = env!("RYOT_RUNTIME_SHA256");
const PAGE: usize = 4096;
const WASM_PAGE: usize = 64 * 1024;
const LARGEST_RUN_BYTES: usize = 1024 * 1024 * 1024;

/// What one run owns on the host side of its instance.
pub(crate) struct RunState {
    pub(crate) entry: Arc<Entry>,
    pub(crate) host: Rc<HostLink>,
    pub(crate) console: Rc<RefCell<ConsoleCollector>>,
    pub(crate) started: Instant,
    /// The script's inline source map, still encoded.
    pub(crate) source_map: String,
    /// While a script loads for later runs too, it may not touch anything that belongs to one run.
    pub(crate) preloading: bool,
    growth: Growth,
}

impl RunState {
    pub(crate) fn new(
        entry: Arc<Entry>,
        host: Rc<HostLink>,
        console: Rc<RefCell<ConsoleCollector>>,
        source_map: String,
    ) -> Self {
        Self {
            growth: Growth {
                entry: entry.clone(),
                runtime_bytes: 0,
            },
            entry,
            host,
            console,
            source_map,
            preloading: false,
            started: Instant::now(),
        }
    }

    fn check_run_only(&self) -> Result<()> {
        if self.preloading {
            return Err(Error::msg("loading the script depends on its run"));
        }
        Ok(())
    }
}

/// Refuses memory beyond the run's limit.
pub(crate) struct Growth {
    entry: Arc<Entry>,
    runtime_bytes: usize,
}

impl ResourceLimiter for Growth {
    fn memory_growing(
        &mut self,
        _current: usize,
        desired: usize,
        _maximum: Option<usize>,
    ) -> Result<bool> {
        let limit = self.entry.limits.memory_bytes;
        if self.runtime_bytes == 0 || desired.saturating_sub(self.runtime_bytes) as u64 <= limit {
            return Ok(true);
        }
        let message = format!("memory limit of {limit} bytes exceeded");
        self.entry.exceed(LimitKind::Memory, message.clone());
        Err(Error::msg(message))
    }

    fn table_growing(
        &mut self,
        current: usize,
        _desired: usize,
        _maximum: Option<usize>,
    ) -> Result<bool> {
        Ok(current == 0)
    }
}

fn memory(caller: &mut Caller<RunState>) -> Result<Memory> {
    caller
        .get_export("memory")
        .and_then(wasmtime::Extern::into_memory)
        .ok_or_else(|| Error::msg("the runtime has no memory"))
}

fn slice(bytes: &[u8], start: u32, length: usize) -> Result<&[u8]> {
    bytes
        .get(start as usize..)
        .and_then(|bytes| bytes.get(..length))
        .ok_or_else(|| Error::msg("the runtime passed an invalid address"))
}

/// Copies guest text, or nothing when it is longer than `limit`.
fn guest_text(
    caller: &mut Caller<RunState>,
    start: u32,
    length: u32,
    limit: usize,
) -> Result<Option<String>> {
    if length as usize > limit {
        return Ok(None);
    }
    let memory = memory(caller)?;
    let bytes = slice(memory.data(&caller), start, length as usize)?;
    Ok(Some(String::from_utf8_lossy(bytes).into_owned()))
}

/// Puts pieces of an answer into one new guest block and packs its address and length.
fn give(caller: &mut Caller<RunState>, pieces: &[&[u8]]) -> Result<u64> {
    let length: usize = pieces.iter().map(|piece| piece.len()).sum();
    let allocate = caller
        .get_export("allocate")
        .and_then(wasmtime::Extern::into_func)
        .ok_or_else(|| Error::msg("the runtime has no allocator"))?
        .typed::<u32, u32>(&caller)?;
    let block = allocate.call(&mut *caller, u32::try_from(length)?)?;
    let memory = memory(caller)?;
    let mut offset = block as usize;
    for piece in pieces {
        memory.write(&mut *caller, offset, piece)?;
        offset += piece.len();
    }
    Ok(u64::from(block) << 32 | length as u64)
}

/// Every function a script's sandbox can call. Instantiation fails if the runtime needs any other.
fn link(engine: &Engine) -> Result<Linker<RunState>> {
    let mut linker = Linker::new(engine);
    linker.func_wrap(
        "env",
        "__rquickjs_host_now_us",
        |caller: Caller<RunState>| -> Result<f64> {
            caller.data().check_run_only()?;
            let now = SystemTime::now().duration_since(UNIX_EPOCH)?;
            Ok(now.as_micros() as f64)
        },
    )?;
    linker.func_wrap(
        "ryot",
        "elapsed_ms",
        |caller: Caller<RunState>| -> Result<f64> {
            caller.data().check_run_only()?;
            Ok(caller.data().started.elapsed().as_secs_f64() * 1e3)
        },
    )?;
    linker.func_wrap(
        "ryot",
        "random",
        |mut caller: Caller<RunState>, target: u32, length: u32| -> Result<()> {
            caller.data().check_run_only()?;
            let memory = memory(&mut caller)?;
            let target = memory
                .data_mut(&mut caller)
                .get_mut(target as usize..)
                .and_then(|bytes| bytes.get_mut(..length as usize))
                .ok_or_else(|| Error::msg("the runtime passed an invalid address"))?;
            getrandom::fill(target).map_err(|error| Error::msg(error.to_string()))
        },
    )?;
    linker.func_wrap(
        "ryot",
        "console",
        |mut caller: Caller<RunState>, level: u32, start: u32, length: u32| -> Result<()> {
            caller.data().check_run_only()?;
            // A longer message is cut to its limit, and one more byte marks it as cut.
            let kept = length.min(MESSAGE_BYTES as u32 + 4);
            let message = guest_text(&mut caller, start, kept, usize::MAX)?.unwrap_or_default();
            let level = match level {
                0 => Level::Debug,
                1 => Level::Info,
                3 => Level::Warn,
                4 => Level::Error,
                _ => Level::Log,
            };
            caller.data().console.borrow_mut().push(level, message);
            Ok(())
        },
    )?;
    linker.func_wrap(
        "ryot",
        "host_call",
        |mut caller: Caller<RunState>,
         name: u32,
         name_length: u32,
         args: u32,
         args_length: u32|
         -> Result<u32> {
            caller.data().check_run_only()?;
            let host = caller.data().host.clone();
            let name = guest_text(&mut caller, name, name_length, HostLink::NAME_BYTES)?;
            let args = guest_text(&mut caller, args, args_length, HostLink::ARGS_BYTES)?;
            Ok(host.call(name, args))
        },
    )?;
    linker.func_wrap(
        "ryot",
        "inline_batch",
        |mut caller: Caller<RunState>, args: u32, length: u32| -> Result<u64> {
            caller.data().check_run_only()?;
            let host = caller.data().host.clone();
            let args = guest_text(&mut caller, args, length, HostLink::ARGS_BYTES)?;
            let answer = host.inline_batch(args);
            give(
                &mut caller,
                &[&[answer.reply as u8], answer.text.as_bytes()],
            )
        },
    )?;
    linker.func_wrap(
        "ryot",
        "source_map",
        |mut caller: Caller<RunState>| -> Result<u64> {
            caller.data().check_run_only()?;
            let map = BASE64.decode(&caller.data().source_map).unwrap_or_default();
            give(&mut caller, &[&map])
        },
    )?;
    Ok(linker)
}

/// The JavaScript engine with every runtime module loaded, ready to start a run from.
pub struct Runtime {
    engine: Engine,
    instance: InstancePre<RunState>,
    bytes: usize,
}

impl Runtime {
    /// Maps the runtime image and checks that it belongs to this executable.
    pub fn load(path: &Path, workers: usize) -> std::result::Result<Self, String> {
        let describe = |error: String| format!("{}: {error}", path.display());
        let mut file = File::open(path).map_err(|error| describe(error.to_string()))?;
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)
            .map_err(|error| describe(error.to_string()))?;
        let digest = sha256::hex(&bytes);
        drop(bytes);
        if digest != DIGEST {
            return Err(describe(format!(
                "digest {digest} does not match the expected digest {DIGEST}"
            )));
        }
        Self::map(file, workers).map_err(|error| describe(format!("{error:#}")))
    }

    fn map(file: File, workers: usize) -> Result<Self> {
        // A worker holds its run's instance and, while it prepares an image, an untouched one.
        let instances = u32::try_from(workers * 2 + 1)?;
        let mut pool = PoolingAllocationConfig::default();
        pool.total_core_instances(instances)
            .total_memories(instances)
            .total_tables(instances)
            .max_unused_warm_slots(0)
            .linear_memory_keep_resident(0)
            .max_memory_size(LARGEST_RUN_BYTES * 2);
        let mut config = crate::engine::config();
        config.allocation_strategy(InstanceAllocationStrategy::Pooling(pool));
        let engine = Engine::new(&config)?;
        // SAFETY: the digest above ties the image to the build that produced this executable.
        let module = unsafe { Module::deserialize_open_file(&engine, file)? };
        let instance = link(&engine)?.instantiate_pre(&module)?;
        let bytes = module
            .exports()
            .find_map(|export| match export.ty() {
                wasmtime::ExternType::Memory(memory) => Some(memory.minimum() as usize * WASM_PAGE),
                _ => None,
            })
            .context("the runtime has no memory")?;
        Ok(Self {
            engine,
            instance,
            bytes,
        })
    }

    /// Memory every run starts with and may rewrite, on top of its own limit.
    pub fn bytes(&self) -> usize {
        self.bytes
    }

    pub fn engine(&self) -> &Engine {
        &self.engine
    }

    pub(crate) fn start(&self, state: RunState) -> Result<Guest> {
        let mut store = Store::new(&self.engine, state);
        store.limiter(|state| &mut state.growth);
        store.set_epoch_deadline(1);
        store.epoch_deadline_callback(|caller| {
            if caller.data().entry.stopped() {
                return Err(Error::msg("the run was stopped"));
            }
            Ok(UpdateDeadline::Continue(1))
        });
        let instance = self.instance.instantiate(&mut store)?;
        store.data_mut().growth.runtime_bytes = self.bytes;
        let memory = instance
            .get_memory(&mut store, "memory")
            .context("the runtime has no memory")?;
        Ok(Guest {
            allocate: instance.get_typed_func(&mut store, "allocate")?,
            settle: instance.get_typed_func(&mut store, "settle")?,
            turn: instance.get_typed_func(&mut store, "turn")?,
            instance,
            memory,
            store,
        })
    }

    pub(crate) fn start_from(&self, image: &Image, state: RunState) -> Result<Guest> {
        let mut guest = self.start(state)?;
        let missing = image.memory_bytes - guest.memory.data_size(&guest.store);
        guest
            .memory
            .grow(&mut guest.store, (missing / WASM_PAGE) as u64)?;
        let memory = guest.memory.data_mut(&mut guest.store);
        let mut data = image.data.as_slice();
        for &(start, length) in &image.ranges {
            let (range, rest) = data.split_at(length);
            memory[start..start + length].copy_from_slice(range);
            data = rest;
        }
        Ok(guest)
    }

    /// Keeps what a guest's memory holds beyond the runtime image.
    pub(crate) fn capture(&self, guest: &Guest, state: RunState) -> Result<Image> {
        let untouched = self.start(state)?;
        let base = untouched.memory.data(&untouched.store);
        let memory = guest.memory.data(&guest.store);
        let zeros = [0; PAGE];
        let mut ranges: Vec<(usize, usize)> = Vec::new();
        let mut data = Vec::new();
        for (index, page) in memory.chunks_exact(PAGE).enumerate() {
            let start = index * PAGE;
            if page == base.get(start..start + PAGE).unwrap_or(&zeros) {
                continue;
            }
            data.extend_from_slice(page);
            match ranges.last_mut() {
                Some((last, length)) if *last + *length == start => *length += PAGE,
                _ => ranges.push((start, PAGE)),
            }
        }
        data.shrink_to_fit();
        Ok(Image {
            memory_bytes: memory.len(),
            ranges,
            data,
        })
    }
}

/// What a guest wants next.
pub(crate) enum Turn {
    Done,
    /// Nothing to do until a host call is settled.
    Idle,
    /// The next timer is due after this many milliseconds.
    Timer(f64),
}

/// One run's instance.
pub(crate) struct Guest {
    store: Store<RunState>,
    instance: Instance,
    memory: Memory,
    allocate: TypedFunc<u32, u32>,
    settle: TypedFunc<(u32, u32, u32, u32), ()>,
    turn: TypedFunc<(), f64>,
}

impl Guest {
    pub(crate) fn state_mut(&mut self) -> &mut RunState {
        self.store.data_mut()
    }

    /// Memory the run holds beyond the runtime image.
    pub(crate) fn grown_bytes(&self) -> u64 {
        (self.memory.data_size(&self.store) - self.store.data().growth.runtime_bytes) as u64
    }

    fn give(&mut self, bytes: &[u8]) -> Result<(u32, u32)> {
        let length = u32::try_from(bytes.len())?;
        let block = self.allocate.call(&mut self.store, length)?;
        self.memory.write(&mut self.store, block as usize, bytes)?;
        Ok((block, length))
    }

    pub(crate) fn set_script(&mut self, specifier: &str, source: &str) -> Result<()> {
        let (name, name_length) = self.give(specifier.as_bytes())?;
        let (source, source_length) = self.give(source.as_bytes())?;
        self.instance
            .get_typed_func::<(u32, u32, u32, u32), ()>(&mut self.store, "set_script")?
            .call(&mut self.store, (name, name_length, source, source_length))
    }

    /// Loads the script and says whether later runs may start from the result.
    pub(crate) fn preload(&mut self) -> Result<bool> {
        self.store.data_mut().preloading = true;
        let loaded = self
            .instance
            .get_typed_func::<(), u32>(&mut self.store, "preload")?
            .call(&mut self.store, ())?;
        self.store.data_mut().preloading = false;
        Ok(loaded != 0)
    }

    pub(crate) fn begin(&mut self, user_trust: bool, input: &str) -> Result<()> {
        let (input, length) = self.give(input.as_bytes())?;
        self.instance
            .get_typed_func::<(u32, u32, u32), ()>(&mut self.store, "begin")?
            .call(&mut self.store, (u32::from(user_trust), input, length))
    }

    pub(crate) fn settle(&mut self, id: u32, reply: Reply, answer: &str) -> Result<()> {
        let (answer, length) = self.give(answer.as_bytes())?;
        self.settle
            .call(&mut self.store, (id, reply as u32, answer, length))
    }

    pub(crate) fn turn(&mut self) -> Result<Turn> {
        let next = self.turn.call(&mut self.store, ())?;
        Ok(match next {
            -1.0 => Turn::Done,
            -2.0 => Turn::Idle,
            delay => Turn::Timer(delay),
        })
    }

    /// The finished run's result text, or its length when it exceeds `limit`.
    pub(crate) fn finish(&mut self, limit: usize) -> Result<std::result::Result<String, usize>> {
        let packed = self
            .instance
            .get_typed_func::<(), u64>(&mut self.store, "finish")?
            .call(&mut self.store, ())?;
        let length = packed as u32 as usize;
        if length > limit {
            return Ok(Err(length));
        }
        let bytes = slice(self.memory.data(&self.store), (packed >> 32) as u32, length)?;
        Ok(Ok(String::from_utf8(bytes.to_vec())?))
    }
}
