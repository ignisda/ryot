use std::cell::OnceCell;

use sourcemap::SourceMap;

use crate::{host, modules};

thread_local! {
    static MAP: OnceCell<Option<SourceMap>> = const { OnceCell::new() };
}

/// Splits `:line:column` off the start of the text after a module name.
fn position(text: &str) -> Option<(u32, u32, &str)> {
    fn number(text: &str) -> Option<(u32, &str)> {
        let text = text.strip_prefix(':')?;
        let end = text
            .find(|character: char| !character.is_ascii_digit())
            .unwrap_or(text.len());
        Some((text[..end].parse().ok()?, &text[end..]))
    }
    let (line, rest) = number(text)?;
    let (column, rest) = number(rest)?;
    Some((line, column, rest))
}

/// Rewrites the script's own frames to the positions its author wrote.
pub fn map(stack: String) -> String {
    let Some(specifier) = modules::script_specifier() else {
        return stack;
    };
    if !stack.contains(&specifier) {
        return stack;
    }
    MAP.with(|map| {
        let map = map.get_or_init(|| SourceMap::from_slice(&host::source_map()).ok());
        let Some(map) = map else {
            return stack;
        };
        let mut mapped = String::with_capacity(stack.len());
        let mut rest = stack.as_str();
        while let Some(start) = rest.find(&specifier) {
            let after = &rest[start + specifier.len()..];
            let original = position(after).and_then(|(line, column, after)| {
                let token = map.lookup_token(line.checked_sub(1)?, column.checked_sub(1)?)?;
                let source = token.get_source()?;
                let (line, column) = token.get_src();
                Some((format!("{source}:{}:{}", line + 1, column + 1), after))
            });
            mapped.push_str(&rest[..start]);
            match original {
                Some((original, after)) => {
                    mapped.push_str(&original);
                    rest = after;
                }
                None => {
                    mapped.push_str(&specifier);
                    rest = after;
                }
            }
        }
        mapped.push_str(rest);
        mapped
    })
}
