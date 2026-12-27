use std::time::{Duration, Instant};

use crate::protocol::LimitKind;
use crate::registry::{Entry, Registry, StopCause};

pub const TICK: Duration = Duration::from_millis(5);
const INLINE_SETTLEMENT_LIMIT: Duration = Duration::from_secs(30);
const ABSOLUTE_LIMIT: Duration = Duration::from_secs(5 * 60);

/// `tick` lets running script code notice that it was stopped.
pub fn run(registry: Registry, grace: Duration, tick: impl Fn(), escalate: impl Fn(&Entry)) {
    loop {
        std::thread::sleep(TICK);
        let now = Instant::now();
        for entry in registry.active() {
            let mut state = entry.state();
            if state.finished {
                continue;
            }
            let Some(meter) = &state.meter else { continue };
            if let Some(stopping) = &state.stopping {
                // Only a run that keeps running or stays blocked in inline settlement after it was
                // stopped is a culprit; one waiting for a CPU slot stops as soon as it is polled.
                let active_since = state
                    .polling_since
                    .into_iter()
                    .chain(state.sync_waiting_since)
                    .max();
                let ignoring =
                    active_since.is_some_and(|active| now - stopping.since.max(active) > grace);
                if ignoring {
                    drop(state);
                    escalate(&entry);
                }
                continue;
            }
            let limits = &entry.limits;
            let exceeded = if meter.cpu() > Duration::from_millis(limits.cpu_ms) {
                Some((
                    LimitKind::Cpu,
                    format!("CPU limit of {} ms exceeded", limits.cpu_ms),
                ))
            } else if now - meter.started > ABSOLUTE_LIMIT {
                Some((
                    LimitKind::Deadline,
                    format!(
                        "absolute deadline of {} ms exceeded",
                        ABSOLUTE_LIMIT.as_millis()
                    ),
                ))
            } else if meter
                .paused_since
                .is_some_and(|since| now - since > INLINE_SETTLEMENT_LIMIT)
            {
                Some((
                    LimitKind::Deadline,
                    format!(
                        "inline settlement limit of {} ms exceeded",
                        INLINE_SETTLEMENT_LIMIT.as_millis()
                    ),
                ))
            } else if meter.script_time(now) > Duration::from_millis(limits.deadline_ms) {
                Some((
                    LimitKind::Deadline,
                    format!("deadline of {} ms exceeded", limits.deadline_ms),
                ))
            } else {
                None
            };
            if let Some((kind, message)) = exceeded {
                entry.stop(&mut state, StopCause::Limit { kind, message });
            }
        }
        tick();
    }
}
