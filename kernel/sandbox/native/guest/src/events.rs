use std::cell::{Cell, RefCell};
use std::collections::HashMap;

use rquickjs::{
    CatchResultExt, Ctx, Exception, Function, Object, Persistent, Promise, Result, String as Text,
    Value, promise::PromiseState, qjs,
};

use crate::host::{self, Reply};
use crate::surface::utf8;

type Callback = Persistent<Function<'static>>;

/// `turn` found the run finished.
const DONE: f64 = -1.0;
/// `turn` found nothing to do until a host call is settled.
const IDLE: f64 = -2.0;

struct Timer {
    id: u32,
    due: f64,
    callback: Callback,
}

struct Trusted {
    run: Callback,
    record_uncaught: Callback,
    install_browser_globals: Callback,
}

thread_local! {
    static TRUSTED: RefCell<Option<Trusted>> = const { RefCell::new(None) };
    static RESULT: RefCell<Option<Persistent<Promise<'static>>>> = const { RefCell::new(None) };
    static CALLS: RefCell<HashMap<u32, (Callback, Callback)>> = RefCell::default();
    static TIMERS: RefCell<Vec<Timer>> = const { RefCell::new(Vec::new()) };
    static NEXT_TIMER: Cell<u32> = const { Cell::new(1) };
    static REJECTIONS: RefCell<Vec<(usize, Persistent<Value<'static>>)>> = const { RefCell::new(Vec::new()) };
}

fn trusted<'js>(ctx: &Ctx<'js>, select: impl Fn(&Trusted) -> &Callback) -> Result<Function<'js>> {
    TRUSTED.with_borrow(|trusted| {
        let trusted = trusted.as_ref().expect("the runtime is sealed");
        select(trusted).clone().restore(ctx)
    })
}

pub fn seal(ctx: &Ctx) -> Result<()> {
    let lockdown: Function = ctx.globals().get("__ryotLockdown")?;
    let functions: Object = lockdown.call(())?;
    TRUSTED.set(Some(Trusted {
        run: functions.get("run")?,
        record_uncaught: functions.get("recordUncaught")?,
        install_browser_globals: functions.get("installBrowserGlobals")?,
    }));
    Ok(())
}

pub fn install_browser_globals(ctx: &Ctx) -> Result<()> {
    if TRUSTED.with_borrow(Option::is_none) {
        return Ok(());
    }
    trusted(ctx, |trusted| &trusted.install_browser_globals)?.call(())
}

pub fn track_rejection<'js>(ctx: Ctx<'js>, promise: Value<'js>, reason: Value<'js>, handled: bool) {
    // SAFETY: only the address is used, to pair a late handler with its rejection.
    let promise = unsafe { qjs::JS_VALUE_GET_PTR(promise.as_raw()) } as usize;
    REJECTIONS.with_borrow_mut(|rejections| {
        if handled {
            rejections.retain(|(rejected, _)| *rejected != promise);
        } else {
            rejections.push((promise, Persistent::save(&ctx, reason)));
        }
    });
}

pub fn create_timer<'js>(ctx: Ctx<'js>, callback: Function<'js>, delay: f64) -> u32 {
    let id = NEXT_TIMER.replace(NEXT_TIMER.get().wrapping_add(1));
    let timer = Timer {
        id,
        due: host::elapsed_ms() + delay,
        callback: Persistent::save(&ctx, callback),
    };
    TIMERS.with_borrow_mut(|timers| timers.push(timer));
    id
}

pub fn cancel_timer(id: u32) {
    TIMERS.with_borrow_mut(|timers| timers.retain(|timer| timer.id != id));
}

pub fn host_call<'js>(ctx: Ctx<'js>, name: Text<'js>, args: Text<'js>) -> Result<Promise<'js>> {
    let (promise, resolve, reject) = ctx.promise()?;
    let id = host::call(&utf8(&name)?, &utf8(&args)?);
    CALLS.with_borrow_mut(|calls| {
        calls.insert(
            id,
            (
                Persistent::save(&ctx, resolve),
                Persistent::save(&ctx, reject),
            ),
        )
    });
    Ok(promise)
}

pub fn inline_batch<'js>(ctx: Ctx<'js>, args: Text<'js>) -> Result<Value<'js>> {
    let (reply, answer) = host::inline_batch(&utf8(&args)?);
    match reply {
        Reply::Success => parse_json(&ctx, answer),
        _ => Err(Exception::throw_message(
            &ctx,
            &String::from_utf8_lossy(&answer),
        )),
    }
}

fn parse_json<'js>(ctx: &Ctx<'js>, mut json: Vec<u8>) -> Result<Value<'js>> {
    let length = json.len();
    json.push(0);
    // SAFETY: the text is terminated, and the result is checked before use.
    unsafe {
        let value = qjs::JS_ParseJSON(
            ctx.as_raw().as_ptr(),
            json.as_ptr().cast(),
            length as _,
            c"host result".as_ptr(),
        );
        let value = Value::from_raw(ctx.clone(), value);
        if qjs::JS_IsException(value.as_raw()) {
            return Err(rquickjs::Error::Exception);
        }
        Ok(value)
    }
}

pub fn settle(ctx: &Ctx, id: u32, reply: Reply, answer: Vec<u8>) -> Result<()> {
    let Some((resolve, reject)) = CALLS.with_borrow_mut(|calls| calls.remove(&id)) else {
        return Ok(());
    };
    let value = match reply {
        Reply::Success => parse_json(ctx, answer),
        Reply::Failure => Err(Exception::throw_message(
            ctx,
            &String::from_utf8_lossy(&answer),
        )),
        Reply::Misuse => Err(Exception::throw_type(
            ctx,
            &String::from_utf8_lossy(&answer),
        )),
    };
    match value {
        Ok(value) => resolve.restore(ctx)?.call((value,)),
        Err(_) => reject.restore(ctx)?.call((ctx.catch(),)),
    }
}

/// Runs promise jobs until none are left, then reports rejections nothing handled.
pub fn drain(ctx: &Ctx) -> Result<()> {
    loop {
        // SAFETY: the runtime is live and this is its only thread.
        let ran = unsafe {
            let runtime = qjs::JS_GetRuntime(ctx.as_raw().as_ptr());
            let mut context = std::ptr::null_mut();
            qjs::JS_ExecutePendingJob(runtime, &mut context)
        };
        if ran < 0 {
            ctx.catch();
        }
        if ran != 0 {
            continue;
        }
        let rejections = REJECTIONS.take();
        if rejections.is_empty() {
            return Ok(());
        }
        let Some(record) = TRUSTED.with_borrow(|trusted| {
            trusted
                .as_ref()
                .map(|trusted| trusted.record_uncaught.clone())
        }) else {
            return Err(ctx.throw(
                rejections
                    .into_iter()
                    .next()
                    .expect("rejection")
                    .1
                    .restore(ctx)?,
            ));
        };
        let record = record.restore(ctx)?;
        for (_, reason) in rejections {
            record.call::<_, ()>((reason.restore(ctx)?,))?;
        }
    }
}

pub fn begin(ctx: &Ctx, user_trust: bool, specifier: &str, input: &str) -> Result<()> {
    let result: Promise =
        trusted(ctx, |trusted| &trusted.run)?.call((user_trust, specifier, input))?;
    RESULT.set(Some(Persistent::save(ctx, result)));
    Ok(())
}

fn result<'js>(ctx: &Ctx<'js>) -> Result<Promise<'js>> {
    RESULT.with_borrow(|result| {
        result
            .as_ref()
            .expect("the run has begun")
            .clone()
            .restore(ctx)
    })
}

/// Whether loading a script left nothing behind that belongs to one run.
pub fn is_quiet() -> bool {
    CALLS.with_borrow(HashMap::is_empty) && TIMERS.with_borrow(Vec::is_empty)
}

/// Runs everything that is due and says how many milliseconds later the next timer is.
pub fn turn(ctx: &Ctx) -> Result<f64> {
    drain(ctx)?;
    let result = result(ctx)?;
    let first_new = NEXT_TIMER.get();
    let mut now = None;
    loop {
        if result.state() != PromiseState::Pending {
            return Ok(DONE);
        }
        let next = TIMERS.with_borrow(|timers| {
            timers
                .iter()
                .enumerate()
                .min_by(|(_, a), (_, b)| a.due.total_cmp(&b.due).then(a.id.cmp(&b.id)))
                .map(|(index, timer)| (index, timer.id, timer.due))
        });
        let Some((index, id, due)) = next else {
            return Ok(IDLE);
        };
        let now = *now.get_or_insert_with(host::elapsed_ms);
        if due > now || id >= first_new {
            return Ok((due - now).max(0.0));
        }
        let timer = TIMERS.with_borrow_mut(|timers| timers.swap_remove(index));
        timer.callback.restore(ctx)?.call::<_, ()>(())?;
        drain(ctx)?;
    }
}

pub fn finish(ctx: &Ctx) -> std::result::Result<String, String> {
    let settled = result(ctx)
        .and_then(|promise| promise.finish::<Text>())
        .and_then(|text| utf8(&text));
    settled.catch(ctx).map_err(|error| error.to_string())
}
