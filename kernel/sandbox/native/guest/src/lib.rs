mod events;
mod heap;
mod host;
mod modules;
mod stack;
mod surface;

use std::cell::RefCell;

use rquickjs::{CatchResultExt, Context, Ctx, Module, Runtime, promise::PromiseState, qjs};

use heap::ScriptHeap;
use host::{Reply, pack, take};

const SCRIPT_STACK: usize = 1024 * 1024;
/// QuickJS frees memory as soon as nothing refers to it, except cycles. Looking for those writes to
/// every live object, so it waits until a script has allocated this much.
const COLLECTION_BYTES: usize = 32 * 1024 * 1024;
const LARGEST_SMALL_BLOCK: usize = 512;

thread_local! {
    static ENGINE: RefCell<Option<(Context, Runtime)>> = const { RefCell::new(None) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn enter<T>(run: impl FnOnce(&Ctx) -> T) -> T {
    ENGINE.with_borrow(|engine| {
        let (context, _) = engine.as_ref().expect("the engine is started");
        context.with(|ctx| {
            // SAFETY: the runtime is live.
            unsafe { qjs::JS_UpdateStackTop(qjs::JS_GetRuntime(ctx.as_raw().as_ptr())) };
            run(&ctx)
        })
    })
}

/// # Safety
///
/// The arguments must describe a filled `allocate` block, which this call takes over.
unsafe fn text(block: *mut u8, length: usize) -> String {
    unsafe { String::from_utf8_unchecked(take(block, length)) }
}

/// Ends the instance with a message on the console, for failures no script can cause.
fn fail(what: &str, error: impl std::fmt::Display) -> ! {
    host::console(4, &format!("{what}: {error}"));
    core::arch::wasm32::unreachable()
}

/// The functions below build the runtime image; a sealed image never sees them called.
#[unsafe(no_mangle)]
extern "C" fn start() {
    let runtime =
        Runtime::new_with_alloc(ScriptHeap).unwrap_or_else(|error| fail("runtime", error));
    runtime.set_max_stack_size(SCRIPT_STACK);
    runtime.set_gc_threshold(usize::MAX);
    runtime.set_loader(modules::Modulator, modules::Modulator);
    runtime.set_host_promise_rejection_tracker(Some(Box::new(events::track_rejection)));
    let context = Context::full(&runtime).unwrap_or_else(|error| fail("context", error));
    context.with(|ctx| surface::install(&ctx).unwrap_or_else(|error| fail("surface", error)));
    ENGINE.set(Some((context, runtime)));
}

#[unsafe(no_mangle)]
unsafe extern "C" fn add_script(source: *mut u8, length: usize) {
    let source = unsafe { text(source, length) };
    enter(|ctx| {
        ctx.eval::<(), _>(source)
            .catch(ctx)
            .unwrap_or_else(|error| fail("script", error))
    });
}

#[unsafe(no_mangle)]
unsafe extern "C" fn add_source(
    name: *mut u8,
    name_length: usize,
    source: *mut u8,
    source_length: usize,
) {
    unsafe { modules::add_source(text(name, name_length), text(source, source_length)) }
}

#[unsafe(no_mangle)]
unsafe extern "C" fn add_import(
    specifier: *mut u8,
    specifier_length: usize,
    target: *mut u8,
    target_length: usize,
) {
    unsafe {
        modules::add_import(
            text(specifier, specifier_length),
            text(target, target_length),
        )
    }
}

#[unsafe(no_mangle)]
unsafe extern "C" fn set_browser_module(name: *mut u8, length: usize) {
    unsafe { modules::set_browser_module(text(name, length)) }
}

fn evaluate(ctx: &Ctx, name: &str) -> rquickjs::Result<PromiseState> {
    let promise = Module::import(ctx, name)?;
    events::drain(ctx)?;
    if promise.state() == PromiseState::Rejected {
        promise.finish::<()>()?;
    }
    Ok(promise.state())
}

#[unsafe(no_mangle)]
unsafe extern "C" fn evaluate_module(name: *mut u8, length: usize) {
    let name = unsafe { text(name, length) };
    enter(|ctx| match evaluate(ctx, &name).catch(ctx) {
        Ok(PromiseState::Resolved) => {}
        Ok(_) => fail(&name, "did not finish loading"),
        Err(error) => fail(&name, error),
    });
}

/// Removes the build-time hooks and moves every later allocation onto fresh pages.
#[unsafe(no_mangle)]
extern "C" fn seal() {
    enter(|ctx| {
        events::seal(ctx)
            .catch(ctx)
            .unwrap_or_else(|error| fail("lockdown", error))
    });
    modules::seal();
    ENGINE.with_borrow(|engine| {
        let (_, runtime) = engine.as_ref().expect("the engine is started");
        runtime.run_gc();
    });
    enter(|ctx| {
        // SAFETY: the blocks are abandoned on purpose; the runtime is live.
        unsafe {
            let runtime = qjs::JS_GetRuntime(ctx.as_raw().as_ptr());
            heap::close();
            for size in (8..=LARGEST_SMALL_BLOCK).step_by(8) {
                while !qjs::js_malloc_rt(runtime, size as _).is_null() {}
            }
            heap::renew();
        }
    });
    ENGINE.with_borrow(|engine| {
        let (_, runtime) = engine.as_ref().expect("the engine is started");
        let live = runtime.memory_usage().malloc_size as usize;
        runtime.set_gc_threshold(live + COLLECTION_BYTES);
    });
}

/// Hands over the script without running it.
#[unsafe(no_mangle)]
unsafe extern "C" fn set_script(
    specifier: *mut u8,
    specifier_length: usize,
    source: *mut u8,
    source_length: usize,
) {
    unsafe {
        modules::set_script(
            text(specifier, specifier_length),
            text(source, source_length),
        )
    }
}

/// Loads the script ahead of its run, and says whether other runs may start from the result.
#[unsafe(no_mangle)]
extern "C" fn preload() -> u32 {
    let specifier = modules::script_specifier().expect("the script is set");
    enter(|ctx| {
        let loaded = evaluate(ctx, &specifier).catch(ctx);
        u32::from(matches!(loaded, Ok(PromiseState::Resolved)) && events::is_quiet())
    })
}

#[unsafe(no_mangle)]
unsafe extern "C" fn begin(user_trust: u32, input: *mut u8, length: usize) {
    let input = unsafe { text(input, length) };
    let specifier = modules::script_specifier().expect("the script is set");
    enter(|ctx| {
        events::begin(ctx, user_trust != 0, &specifier, &input)
            .catch(ctx)
            .unwrap_or_else(|error| fail("begin", error))
    });
}

#[unsafe(no_mangle)]
unsafe extern "C" fn settle(id: u32, reply: u32, answer: *mut u8, length: usize) {
    let answer = unsafe { take(answer, length) };
    enter(|ctx| {
        events::settle(ctx, id, Reply::from_code(reply), answer)
            .catch(ctx)
            .unwrap_or_else(|error| fail("settle", error))
    });
}

#[unsafe(no_mangle)]
extern "C" fn turn() -> f64 {
    enter(|ctx| {
        events::turn(ctx)
            .catch(ctx)
            .unwrap_or_else(|error| fail("turn", error))
    })
}

#[unsafe(no_mangle)]
extern "C" fn finish() -> u64 {
    let output = enter(events::finish).unwrap_or_else(|error| format!("x{error}"));
    OUTPUT.set(output.into_bytes());
    OUTPUT.with_borrow(|output| pack(output))
}
