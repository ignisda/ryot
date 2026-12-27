use std::cell::{Cell, RefCell};
use std::pin::Pin;
use std::rc::Rc;
use std::sync::{Arc, OnceLock};
use std::task::{Context, Poll, Waker};
use std::time::{Duration, Instant};

use futures_util::stream::{FuturesUnordered, StreamExt};
use serde::Deserialize;
use serde_json::value::RawValue;
use tokio::sync::{Semaphore, oneshot};

use crate::admission::{Admitted, CpuLease, LaneSlots};
use crate::console::{ConsoleCollector, MESSAGE_BYTES, truncate_utf8};
use crate::images::{ImageCache, Loaded};
use crate::os::ThreadClock;
use crate::outbox::{Outbox, ResultReceipt};
use crate::protocol::{
    ChunkedType, Finished, HostOutcome, NAME_LENGTH, Outbound, Outcome, Phase, Run, Usage,
};
use crate::registry::{Entry, Meter, StopCause};
use crate::runtime::{Guest, RunState, Runtime, Turn};
use crate::sha256;

const RESULT_BYTES: usize = ChunkedType::Done.message_bytes();
pub const HOST_CALLS: u32 = 1_000;
pub const CONCURRENT_HOST_CALLS: usize = 4;
const JOURNAL_READ: &str = "journalRead";
const SOURCE_MAP: &str = "//# sourceMappingURL=";

thread_local! {
    static RUNNING: RefCell<Option<String>> = const { RefCell::new(None) };
}

type Escalation = Box<dyn Fn(&str) + Send + Sync>;

static ESCALATION: OnceLock<Escalation> = OnceLock::new();

pub(crate) fn set_running(handle: Option<String>) {
    RUNNING.with(|running| *running.borrow_mut() = handle);
}

pub fn set_escalation(escalate: impl Fn(&str) + Send + Sync + 'static) {
    ESCALATION.set(Box::new(escalate)).ok();
}

fn escalate_running() {
    let handle = RUNNING.with(|running| running.try_borrow().ok().and_then(|value| value.clone()));
    if let (Some(handle), Some(escalate)) = (handle, ESCALATION.get()) {
        escalate(&handle);
    }
}

pub fn abort_on_panic() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        previous(info);
        escalate_running();
        std::process::abort();
    }));
}

/// How a host call ended, as the guest numbers it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Reply {
    Success = 0,
    Failure = 1,
    /// The script made a call it may not make.
    Misuse = 2,
}

/// An answer on its way into the guest, and the receipt dropped once the host no longer holds it.
pub(crate) struct Answer {
    pub(crate) reply: Reply,
    pub(crate) text: String,
    _receipt: Option<ResultReceipt>,
}

impl Answer {
    fn error(reply: Reply, message: impl Into<String>) -> Self {
        Self {
            reply,
            text: message.into(),
            _receipt: None,
        }
    }

    fn stopping() -> Self {
        Self::error(Reply::Failure, "Sandbox execution is stopping")
    }

    fn settled(
        outcome: Result<HostOutcome, oneshot::error::RecvError>,
        receipt: ResultReceipt,
    ) -> Self {
        match outcome {
            Ok(HostOutcome::Success(value)) => Self {
                reply: Reply::Success,
                text: value.into_string(),
                _receipt: Some(receipt),
            },
            Ok(HostOutcome::Failure(message)) => Self::error(Reply::Failure, message),
            Err(_) => Self::error(Reply::Failure, "Host call was abandoned"),
        }
    }
}

type Settling = Pin<Box<dyn Future<Output = (u32, Answer)>>>;

pub(crate) struct HostLink {
    entry: Arc<Entry>,
    lease: Rc<CpuLease>,
    outbox: Outbox,
    generation: u32,
    next: Cell<u64>,
    calls: Cell<u32>,
    next_id: Cell<u32>,
    slots: Arc<Semaphore>,
    /// Calls made since the run last looked, already sent when a slot was free.
    started: RefCell<Vec<Settling>>,
}

impl HostLink {
    pub(crate) const NAME_BYTES: usize = NAME_LENGTH * 4;
    pub(crate) const ARGS_BYTES: usize = 1024 * 1024;

    fn new(entry: Arc<Entry>, lease: Rc<CpuLease>, outbox: Outbox, generation: u32) -> Self {
        Self {
            entry,
            lease,
            outbox,
            generation,
            next: Cell::new(1),
            calls: Cell::new(0),
            next_id: Cell::new(1),
            slots: Arc::new(Semaphore::new(CONCURRENT_HOST_CALLS)),
            started: RefCell::default(),
        }
    }

    fn check(
        &self,
        name: Option<String>,
        args: Option<String>,
    ) -> Result<(String, Box<RawValue>), String> {
        let name = name
            .filter(|name| !name.is_empty() && name.encode_utf16().count() <= NAME_LENGTH)
            .ok_or_else(|| {
                format!("Host function names must be 1..{NAME_LENGTH} UTF-16 code units")
            })?;
        let args = host_arguments(args)?;
        if name != JOURNAL_READ {
            if self.calls.get() >= HOST_CALLS {
                return Err(format!("Sandbox execution exceeds {HOST_CALLS} host calls"));
            }
            self.calls.set(self.calls.get() + 1);
        }
        Ok((name, args))
    }

    /// Starts a call and returns the number its answer will carry. `None` stands for text over its limit.
    pub(crate) fn call(&self, name: Option<String>, args: Option<String>) -> u32 {
        let id = self.next_id.replace(self.next_id.get().wrapping_add(1));
        let mut settling: Settling = match self.check(name, args) {
            Err(message) => Box::pin(std::future::ready((
                id,
                Answer::error(Reply::Misuse, message),
            ))),
            Ok((name, args)) => {
                let seq = self.next_seq();
                let entry = self.entry.clone();
                let outbox = self.outbox.clone();
                let slots = self.slots.clone();
                let generation = self.generation;
                Box::pin(async move {
                    let _slot = slots.acquire_owned().await.expect("host call slots");
                    let Some(receiver) = entry.await_result(seq) else {
                        return (id, Answer::stopping());
                    };
                    let receipt = ResultReceipt {
                        outbox: outbox.clone(),
                        generation,
                        handle: entry.handle.clone(),
                        seq,
                    };
                    send_host_call(&outbox, generation, &entry, seq, name, args);
                    (id, Answer::settled(receiver.await, receipt))
                })
            }
        };
        // The call leaves now, not when the script next waits.
        let mut settled = settling
            .as_mut()
            .poll(&mut Context::from_waker(Waker::noop()));
        self.started.borrow_mut().push(match &mut settled {
            Poll::Pending => settling,
            Poll::Ready(_) => Box::pin(std::future::ready(match settled {
                Poll::Ready(answer) => answer,
                Poll::Pending => unreachable!("matched above"),
            })),
        });
        id
    }

    fn next_seq(&self) -> u64 {
        self.next.replace(self.next.get() + 1)
    }

    pub(crate) fn inline_batch(&self, args: Option<String>) -> Answer {
        let args = match host_arguments(args) {
            Ok(args) => args,
            Err(message) => return Answer::error(Reply::Failure, message),
        };
        let seq = self.next_seq();
        let Some(receiver) = self.entry.await_result(seq) else {
            return Answer::stopping();
        };
        self.lease.park_for_inline();
        send_host_call(
            &self.outbox,
            self.generation,
            &self.entry,
            seq,
            "inlineBatch".to_owned(),
            args,
        );
        // This synchronous bridge cannot yield back to the enclosing Tokio task to renew its budget.
        let outcome = pollster::block_on(tokio::task::unconstrained(receiver));
        self.entry.inline_settlement_finished();
        if !self.lease.resume_after_inline() {
            return Answer::stopping();
        }
        Answer::settled(
            outcome,
            ResultReceipt {
                outbox: self.outbox.clone(),
                generation: self.generation,
                handle: self.entry.handle.clone(),
                seq,
            },
        )
    }
}

fn host_arguments(args: Option<String>) -> Result<Box<RawValue>, String> {
    let args =
        args.ok_or_else(|| format!("Host call arguments exceed {} bytes", HostLink::ARGS_BYTES))?;
    RawValue::from_string(args).map_err(|error| error.to_string())
}

fn send_host_call(
    outbox: &Outbox,
    generation: u32,
    entry: &Entry,
    seq: u64,
    name: String,
    args: Box<RawValue>,
) {
    let call = Outbound::HostCall {
        generation,
        handle: entry.handle.clone(),
        seq,
        name,
        args,
    };
    outbox.send(generation, &entry.handle, seq, ChunkedType::HostCall, call);
}

fn bounded(mut message: String) -> String {
    truncate_utf8(&mut message, MESSAGE_BYTES);
    message
}

type Failure = (Phase, String);

/// A guest that ended without an answer: it was stopped, or it broke its own engine.
fn broken(error: wasmtime::Error) -> Failure {
    let overflowed = matches!(
        error.downcast_ref::<wasmtime::Trap>(),
        Some(wasmtime::Trap::StackOverflow)
    );
    let message = if overflowed {
        "RangeError: Maximum call stack size exceeded".to_owned()
    } else {
        format!("The script stopped unexpectedly: {error}")
    };
    (Phase::Execution, message)
}

/// The compiled script and its inline source map, which the script itself has no use for.
fn split_source(source: &str) -> (&str, String) {
    let Some(start) = source.rfind(SOURCE_MAP) else {
        return (source, String::new());
    };
    let map = source[start + SOURCE_MAP.len()..]
        .split_once("base64,")
        .map(|(_, map)| map.trim().to_owned())
        .unwrap_or_default();
    (&source[..start], map)
}

#[derive(Deserialize)]
struct Mode {
    mode: Option<String>,
}

/// A declaration may not observe anything outside itself even while it loads, and only its own run
/// installs the guard that makes that an error.
fn is_declaration(input: &RawValue) -> bool {
    serde_json::from_str::<Mode>(input.get())
        .is_ok_and(|input| input.mode.as_deref() == Some("declaration"))
}

pub struct Executor {
    generation: u32,
    user_trust: bool,
    runtime: Arc<Runtime>,
    outbox: Outbox,
    cpu: Arc<LaneSlots>,
    images: Arc<ImageCache>,
    tokio: tokio::runtime::Runtime,
}

impl Executor {
    pub fn new(
        generation: u32,
        user_trust: bool,
        runtime: Arc<Runtime>,
        outbox: Outbox,
        cpu: Arc<LaneSlots>,
        images: Arc<ImageCache>,
    ) -> Self {
        let tokio = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("tokio runtime");
        Self {
            generation,
            user_trust,
            runtime,
            outbox,
            cpu,
            images,
            tokio,
        }
    }

    pub fn execute(&self, run: &Run, entry: &Arc<Entry>) -> Finished {
        let digest = sha256::hex(run.module.source.as_bytes());
        if digest != run.module.sha256 {
            return Outcome::Failed {
                phase: Phase::Integrity,
                message: "module source does not match its sha256".to_owned(),
            }
            .without_run();
        }
        let console = Rc::new(RefCell::new(ConsoleCollector::default()));
        let lease = CpuLease::new(entry.clone(), self.cpu.clone(), run.lane);
        let host = Rc::new(HostLink::new(
            entry.clone(),
            lease.clone(),
            self.outbox.clone(),
            self.generation,
        ));
        {
            let clock = ThreadClock::current();
            entry.state().meter = Some(Meter {
                clock,
                cpu_start: clock.elapsed(),
                started: Instant::now(),
                paused: Default::default(),
                paused_since: None,
            });
        }
        let (source, source_map) = split_source(&run.module.source);
        let state = || {
            RunState::new(
                entry.clone(),
                host.clone(),
                console.clone(),
                source_map.clone(),
            )
        };
        let mut guest = None;
        let result = self.tokio.block_on(Admitted::new(lease.clone(), async {
            tokio::select! {
                biased;
                result = async {
                    let guest = guest.insert(self.prepare(run, source, &digest, state).map_err(broken)?);
                    self.drive(guest, &host, run.input.get()).await
                } => Some(result),
                () = entry.abort.notified() => None,
            }
        }));
        let memory_bytes = guest.as_ref().map_or(0, Guest::grown_bytes);
        entry.state().finished = true;
        drop(guest);
        host.started.borrow_mut().clear();

        let state = entry.state();
        let outcome = match state.stopping.as_ref().map(|stopping| &stopping.cause) {
            Some(StopCause::Cancelled) => Outcome::Cancelled,
            Some(StopCause::Limit { kind, message }) => Outcome::Limit {
                limit: *kind,
                message: message.clone(),
            },
            None => match result {
                Some(Ok(value)) => match RawValue::from_string(value) {
                    Ok(value) => Outcome::Completed { value },
                    Err(error) => Outcome::Failed {
                        phase: Phase::Result,
                        message: error.to_string(),
                    },
                },
                Some(Err((phase, message))) => Outcome::Failed {
                    phase,
                    message: bounded(message),
                },
                None => Outcome::Failed {
                    phase: Phase::Execution,
                    message: "execution was stopped".to_owned(),
                },
            },
        };
        let usage = Usage {
            memory_bytes,
            cpu_wait_ms: lease.waited_ms(),
        };
        let console = std::mem::take(&mut *console.borrow_mut()).into_console();
        (outcome, console, usage)
    }

    /// Starts an instance that has the script, already loaded when that is the same for every run.
    fn prepare(
        &self,
        run: &Run,
        source: &str,
        digest: &str,
        state: impl Fn() -> RunState,
    ) -> wasmtime::Result<Guest> {
        let specifier = format!("ryot-module:/{digest}.js");
        let unloaded = || {
            let mut guest = self.runtime.start(state())?;
            guest.set_script(&specifier, source)?;
            Ok(guest)
        };
        if is_declaration(&run.input) {
            return unloaded();
        }
        match self.images.get(digest) {
            Some(Loaded::Image(image)) => return self.runtime.start_from(&image, state()),
            Some(Loaded::EachRun) => return unloaded(),
            None => {}
        }
        let mut guest: Guest = unloaded()?;
        if matches!(guest.preload(), Ok(true)) {
            let image = self.runtime.capture(&guest, state())?;
            self.images.insert(digest, Loaded::Image(Arc::new(image)));
            return Ok(guest);
        }
        if guest.state_mut().entry.stopped() {
            return Err(wasmtime::Error::msg("the run was stopped"));
        }
        drop(guest);
        self.images.insert(digest, Loaded::EachRun);
        unloaded()
    }

    async fn drive(
        &self,
        guest: &mut Guest,
        host: &HostLink,
        input: &str,
    ) -> Result<String, Failure> {
        guest.begin(self.user_trust, input).map_err(broken)?;
        let mut settling: FuturesUnordered<Settling> = FuturesUnordered::new();
        loop {
            let next = guest.turn().map_err(broken)?;
            settling.extend(host.started.borrow_mut().drain(..));
            let due = match next {
                Turn::Done => {
                    let text = guest.finish(RESULT_BYTES + 1).map_err(broken)?;
                    return completion(text);
                }
                Turn::Idle if settling.is_empty() => {
                    return Err((
                        Phase::Execution,
                        "The script waits for something that never happens".to_owned(),
                    ));
                }
                Turn::Idle => None,
                Turn::Timer(delay) => {
                    Some(Duration::try_from_secs_f64(delay / 1e3).unwrap_or(Duration::MAX))
                }
            };
            let answered = tokio::select! {
                biased;
                answered = settling.next(), if !settling.is_empty() => answered,
                () = tokio::time::sleep(due.unwrap_or_default()), if due.is_some() => None,
            };
            if let Some((id, answer)) = answered {
                guest
                    .settle(id, answer.reply, &answer.text)
                    .map_err(broken)?;
            }
        }
    }
}

/// Splits the bootstrap's status letter from the result behind it.
fn completion(text: Result<String, usize>) -> Result<String, Failure> {
    let mut text = text.map_err(|_| {
        (
            Phase::Result,
            format!("result exceeds {RESULT_BYTES} bytes"),
        )
    })?;
    let status = text.chars().next();
    text.drain(..status.map_or(0, char::len_utf8));
    match status {
        Some('c') => Ok(text),
        Some('d') => Err((Phase::Resolution, text)),
        Some('e') => Err((Phase::Evaluation, text)),
        Some('r') => Err((Phase::Result, text)),
        _ => Err((Phase::Execution, text)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_link_name_length_uses_utf16_code_units() {
        let entry = Arc::new(Entry::new(
            "host-call-name-length".to_owned(),
            crate::protocol::Limits::minimal(),
        ));
        let lease = CpuLease::new(
            entry.clone(),
            LaneSlots::new(1),
            crate::protocol::Lane::Interactive,
        );
        let host = HostLink::new(entry, lease, Outbox::default(), 1);
        let args = || Some("null".to_owned());

        assert!(host.check(Some("😀".repeat(64)), args()).is_ok());
        assert!(matches!(
            host.check(Some("😀".repeat(65)), args()),
            Err(message) if message == "Host function names must be 1..128 UTF-16 code units"
        ));
    }

    #[test]
    fn worker_panic_reports_the_execution_and_ends_the_process() {
        if std::env::var_os("RYOT_WORKER_PANIC_PROBE").is_some() {
            abort_on_panic();
            set_escalation(|handle| {
                let fatal = Outbound::Fatal {
                    generation: 1,
                    handle: handle.to_owned(),
                };
                println!(
                    "{}",
                    String::from_utf8(crate::protocol::encode_outbound(&fatal)).expect("fatal")
                );
                std::process::exit(crate::server::EXIT_ESCALATED);
            });
            std::thread::spawn(|| {
                RUNNING.with(|running| *running.borrow_mut() = Some("panic-run".to_owned()));
                panic!("worker panic probe");
            })
            .join()
            .expect("worker must end the process");
            return;
        }
        let output = std::process::Command::new(std::env::current_exe().expect("test binary"))
            .args([
                "--exact",
                "execute::tests::worker_panic_reports_the_execution_and_ends_the_process",
                "--nocapture",
            ])
            .env("RYOT_WORKER_PANIC_PROBE", "1")
            .output()
            .expect("panic probe");
        assert_eq!(output.status.code(), Some(crate::server::EXIT_ESCALATED));
        let stdout = String::from_utf8_lossy(&output.stdout);
        let fatal = stdout
            .lines()
            .find_map(|line| crate::protocol::decode_outbound(line.as_bytes()).ok())
            .expect("fatal frame");
        assert!(
            matches!(fatal, Outbound::Fatal { generation: 1, handle } if handle == "panic-run")
        );
        assert!(String::from_utf8_lossy(&output.stderr).contains("worker panic probe"));
    }
}
