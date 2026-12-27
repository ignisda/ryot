use crate::protocol::{CONSOLE_ENTRIES, Console, ConsoleEntry, Level};

pub const MESSAGE_BYTES: usize = 8 * 1024;
pub const CONSOLE_BYTES: usize = 256 * 1024;

pub(crate) fn truncate_utf8(message: &mut String, max: usize) -> bool {
    if message.len() <= max {
        return false;
    }
    let mut end = max;
    while !message.is_char_boundary(end) {
        end -= 1;
    }
    message.truncate(end);
    true
}

#[derive(Default)]
pub(crate) struct ConsoleCollector {
    entries: Vec<ConsoleEntry>,
    truncated: bool,
    bytes: usize,
}

impl ConsoleCollector {
    pub(crate) fn into_console(self) -> Console {
        Console {
            entries: self.entries,
            truncated: self.truncated,
        }
    }

    pub(crate) fn push(&mut self, level: Level, mut message: String) {
        self.truncated |= truncate_utf8(&mut message, MESSAGE_BYTES);
        if self.entries.len() >= CONSOLE_ENTRIES || self.bytes + message.len() > CONSOLE_BYTES {
            self.truncated = true;
            return;
        }
        self.bytes += message.len();
        self.entries.push(ConsoleEntry { level, message });
    }
}
