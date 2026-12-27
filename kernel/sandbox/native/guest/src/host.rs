//! Everything a script can reach outside its own memory.

mod imports {
    #[link(wasm_import_module = "ryot")]
    unsafe extern "C" {
        pub fn elapsed_ms() -> f64;
        pub fn random(target: *mut u8, length: usize);
        pub fn console(level: u32, message: *const u8, length: usize);
        pub fn host_call(
            name: *const u8,
            name_length: usize,
            args: *const u8,
            args_length: usize,
        ) -> u32;
        pub fn inline_batch(args: *const u8, length: usize) -> u64;
        pub fn source_map() -> u64;
    }
}

/// How the host answered a call.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Reply {
    Success,
    Failure,
    Misuse,
}

impl Reply {
    pub fn from_code(code: u32) -> Self {
        match code {
            0 => Self::Success,
            1 => Self::Failure,
            _ => Self::Misuse,
        }
    }
}

pub fn elapsed_ms() -> f64 {
    // SAFETY: the import has no preconditions.
    unsafe { imports::elapsed_ms() }
}

pub fn random(target: &mut [u8]) {
    // SAFETY: the host fills exactly the slice.
    unsafe { imports::random(target.as_mut_ptr(), target.len()) }
}

pub fn console(level: u32, message: &str) {
    // SAFETY: the host only reads the message.
    unsafe { imports::console(level, message.as_ptr(), message.len()) }
}

/// Starts a host call; its answer arrives later through the `settle` export under this number.
pub fn call(name: &str, args: &str) -> u32 {
    // SAFETY: the host only reads the name and arguments.
    unsafe { imports::host_call(name.as_ptr(), name.len(), args.as_ptr(), args.len()) }
}

/// Settles a batch while the script waits. The first byte of the answer is its reply code.
pub fn inline_batch(args: &str) -> (Reply, Vec<u8>) {
    // SAFETY: the host only reads the arguments and returns a block it got from `allocate`.
    let mut answer = unsafe {
        let packed = imports::inline_batch(args.as_ptr(), args.len());
        take_packed(packed)
    };
    let reply = Reply::from_code(u32::from(answer.first().copied().unwrap_or(1)));
    answer.drain(..answer.len().min(1));
    (reply, answer)
}

pub fn source_map() -> Vec<u8> {
    // SAFETY: the host returns a block it got from `allocate`.
    unsafe { take_packed(imports::source_map()) }
}

pub fn pack(bytes: &[u8]) -> u64 {
    (bytes.as_ptr() as u64) << 32 | bytes.len() as u64
}

unsafe fn take_packed(packed: u64) -> Vec<u8> {
    unsafe { take((packed >> 32) as *mut u8, packed as u32 as usize) }
}

/// # Safety
///
/// `block` must be an unreleased `allocate(length)` block that the host has filled.
pub unsafe fn take(block: *mut u8, length: usize) -> Vec<u8> {
    unsafe { Vec::from_raw_parts(block, length, length.max(1)) }
}

#[unsafe(no_mangle)]
extern "C" fn allocate(length: usize) -> *mut u8 {
    let mut block = Vec::<u8>::with_capacity(length.max(1));
    let pointer = block.as_mut_ptr();
    std::mem::forget(block);
    pointer
}
