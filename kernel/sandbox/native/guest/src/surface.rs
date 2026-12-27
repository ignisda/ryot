use std::cell::Cell;

use rquickjs::{Ctx, Error, Exception, Function, Object, Result, String as Text, TypedArray, qjs};
use sha2::Digest;

use crate::{events, host, modules, stack};

const URL_BYTES: usize = 1 << 20;

/// The text as UTF-8, with every lone surrogate replaced by U+FFFD.
pub fn utf8(text: &Text) -> Result<String> {
    let ctx = text.ctx();
    let mut length = 0;
    // SAFETY: the string is live, and QuickJS keeps the copy until it is freed below.
    let mut bytes = unsafe {
        let copy = qjs::JS_ToCStringLen2(
            ctx.as_raw().as_ptr(),
            &mut length,
            text.as_value().as_raw(),
            false,
        );
        if copy.is_null() {
            return Err(Error::Exception);
        }
        let bytes = std::slice::from_raw_parts(copy.cast::<u8>(), length as usize).to_vec();
        qjs::JS_FreeCString(ctx.as_raw().as_ptr(), copy);
        bytes
    };
    let mut index = 0;
    while index + 2 < bytes.len() {
        if bytes[index] == 0xed && bytes[index + 1] >= 0xa0 {
            bytes[index..index + 3].copy_from_slice("\u{fffd}".as_bytes());
            index += 2;
        }
        index += 1;
    }
    String::from_utf8(bytes).map_err(|_| Exception::throw_type(ctx, "Text could not be encoded"))
}

fn fill(target: &TypedArray<u8>, bytes: &[u8]) -> usize {
    let Some(raw) = target.as_raw() else {
        return 0;
    };
    let length = raw.len().min(bytes.len());
    // SAFETY: the array is live and `length` fits both sides.
    unsafe {
        raw.as_ptr()
            .cast::<u8>()
            .copy_from_nonoverlapping(bytes.as_ptr(), length)
    };
    length
}

fn bytes<'a>(source: &'a TypedArray<u8>) -> &'a [u8] {
    // SAFETY: no script code runs while a native function holds the slice.
    unsafe { source.as_bytes() }.unwrap_or_default()
}

fn url_parse(input: String, base: Option<String>) -> Option<Vec<String>> {
    if input.len() > URL_BYTES || base.as_ref().is_some_and(|base| base.len() > URL_BYTES) {
        return None;
    }
    let url = match base {
        Some(base) => url::Url::parse(&base).ok()?.join(&input).ok()?,
        None => url::Url::parse(&input).ok()?,
    };
    let host = match (url.host_str(), url.port()) {
        (Some(host), Some(port)) => format!("{host}:{port}"),
        (Some(host), None) => host.to_owned(),
        _ => String::new(),
    };
    let decorate = |prefix: &str, value: Option<&str>| match value {
        Some(value) if !value.is_empty() => format!("{prefix}{value}"),
        _ => String::new(),
    };
    Some(vec![
        url.as_str().to_owned(),
        url.origin().ascii_serialization(),
        format!("{}:", url.scheme()),
        url.username().to_owned(),
        url.password().unwrap_or_default().to_owned(),
        host,
        url.host_str().unwrap_or_default().to_owned(),
        url.port().map(|port| port.to_string()).unwrap_or_default(),
        url.path().to_owned(),
        decorate("?", url.query()),
        decorate("#", url.fragment()),
    ])
}

fn utf8_decode(ctx: Ctx, source: TypedArray<u8>, fatal: bool, strip_bom: bool) -> Result<String> {
    let bytes = match bytes(&source) {
        [0xef, 0xbb, 0xbf, rest @ ..] if strip_bom => rest,
        bytes => bytes,
    };
    if fatal {
        std::str::from_utf8(bytes)
            .map(str::to_owned)
            .map_err(|_| Exception::throw_type(&ctx, "The encoded data was not valid utf-8"))
    } else {
        Ok(String::from_utf8_lossy(bytes).into_owned())
    }
}

fn digest(ctx: Ctx, algorithm: String, data: TypedArray<u8>, out: TypedArray<u8>) -> Result<()> {
    let data = bytes(&data);
    let digest = match algorithm.as_str() {
        "SHA-1" => sha1::Sha1::digest(data).to_vec(),
        "SHA-256" => sha2::Sha256::digest(data).to_vec(),
        "SHA-384" => sha2::Sha384::digest(data).to_vec(),
        "SHA-512" => sha2::Sha512::digest(data).to_vec(),
        _ => return Err(Exception::throw_type(&ctx, "Unsupported digest algorithm")),
    };
    if out.len() != digest.len() {
        return Err(Exception::throw_type(
            &ctx,
            "Digest output has the wrong length",
        ));
    }
    fill(&out, &digest);
    Ok(())
}

fn random_fill(target: TypedArray<u8>) {
    let mut bytes = vec![0; target.len()];
    host::random(&mut bytes);
    fill(&target, &bytes);
}

thread_local! {
    static RANDOM: Cell<Option<(u64, u64)>> = const { Cell::new(None) };
}

/// `Math.random`, seeded by the host the first time a run asks (xorshift128+).
fn random() -> f64 {
    let (mut a, b) = RANDOM.get().unwrap_or_else(|| {
        let mut seed = [0; 16];
        host::random(&mut seed);
        let seed = u128::from_le_bytes(seed) | 1;
        ((seed >> 64) as u64, seed as u64)
    });
    a ^= a << 23;
    a ^= (a >> 17) ^ b ^ (b >> 26);
    RANDOM.set(Some((b, a)));
    (a.wrapping_add(b) >> 11) as f64 / (1_u64 << 53) as f64
}

/// The canonical name of a time zone, or nothing when it does not exist.
fn time_zone(name: String) -> Option<String> {
    if ["utc", "etc/utc", "gmt", "etc/gmt"].contains(&name.to_ascii_lowercase().as_str()) {
        return Some("UTC".to_owned());
    }
    jiff::tz::TimeZone::get(&name)
        .ok()
        .and_then(|zone| zone.iana_name().map(str::to_owned))
}

/// Year, month, day, hour, minute, second and UTC offset in seconds of a moment in a time zone.
fn time_zone_fields(ctx: Ctx, name: String, timestamp_ms: f64) -> Result<Vec<i32>> {
    let zone = jiff::tz::TimeZone::get(&name)
        .map_err(|_| Exception::throw_range(&ctx, "Invalid time zone"))?;
    let timestamp = jiff::Timestamp::from_millisecond(timestamp_ms.floor() as i64)
        .map_err(|_| Exception::throw_range(&ctx, "Invalid time value"))?;
    let local = timestamp.to_zoned_datetime(zone);
    Ok(vec![
        i32::from(local.year()),
        i32::from(local.month()),
        i32::from(local.day()),
        i32::from(local.hour()),
        i32::from(local.minute()),
        i32::from(local.second()),
        local.offset().seconds(),
    ])
}

/// The canonical tag, language, script and region of a locale, or nothing for a malformed tag.
fn locale(
    tag: String,
    script: Option<String>,
    region: Option<String>,
    maximize: bool,
) -> Option<Vec<Option<String>>> {
    let mut locale = tag.parse::<icu_locale::Locale>().ok()?;
    if let Some(script) = script {
        locale.id.script = Some(script.parse().ok()?);
    }
    if let Some(region) = region {
        locale.id.region = Some(region.parse().ok()?);
    }
    icu_locale::LocaleCanonicalizer::new_extended().canonicalize(&mut locale);
    if maximize {
        icu_locale::LocaleExpander::new_extended().maximize(&mut locale.id);
    }
    Some(vec![
        Some(locale.to_string()),
        Some(locale.id.language.to_string()),
        locale.id.script.map(|script| script.to_string()),
        locale.id.region.map(|region| region.to_string()),
    ])
}

pub fn install(ctx: &Ctx) -> Result<()> {
    let native = Object::new(ctx.clone())?;
    macro_rules! define {
        ($($name:literal => $function:expr),* $(,)?) => {
            $(native.set($name, Function::new(ctx.clone(), $function)?.with_name($name)?)?;)*
        };
    }
    define! {
        "digest" => digest,
        "locale" => locale,
        "random" => random,
        "timeZone" => time_zone,
        "urlParse" => url_parse,
        "hostCall" => events::host_call,
        "mapStack" => stack::map,
        "utf8Decode" => utf8_decode,
        "randomFill" => random_fill,
        "elapsedMs" => host::elapsed_ms,
        "createTimer" => events::create_timer,
        "cancelTimer" => events::cancel_timer,
        "inlineBatch" => events::inline_batch,
        "timeZoneFields" => time_zone_fields,
        "lastResolutionRejection" => modules::last_rejection,
        "utf8Length" => |text: Text| utf8(&text).map(|text| text.len() as u32),
        "utf8EncodeInto" => |text: Text, target: TypedArray<u8>| {
            utf8(&text).map(|text| fill(&target, text.as_bytes()) as u32)
        },
        "console" => |level: u32, message: Text| {
            utf8(&message).map(|message| host::console(level, &message))
        },
    }
    ctx.globals().set("__ryotNative", native)
}
