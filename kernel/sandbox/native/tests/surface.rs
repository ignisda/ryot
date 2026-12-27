mod support;

use std::collections::BTreeSet;

use ryot_sandboxd::protocol::Level;
use serde_json::{Value, json};

const LANGUAGE_GLOBALS: &[&str] = &[
    "AggregateError",
    "Array",
    "ArrayBuffer",
    "AsyncDisposableStack",
    "BigInt",
    "BigInt64Array",
    "BigUint64Array",
    "Boolean",
    "DataView",
    "Date",
    "DisposableStack",
    "Error",
    "EvalError",
    "FinalizationRegistry",
    "Float16Array",
    "Float32Array",
    "Float64Array",
    "Function",
    "Infinity",
    "Int16Array",
    "Int32Array",
    "Int8Array",
    "Intl",
    "Iterator",
    "JSON",
    "Map",
    "Math",
    "NaN",
    "Number",
    "Object",
    "Promise",
    "Proxy",
    "RangeError",
    "ReferenceError",
    "Reflect",
    "RegExp",
    "Set",
    "String",
    "SuppressedError",
    "Symbol",
    "SyntaxError",
    "TypeError",
    "URIError",
    "Uint16Array",
    "Uint32Array",
    "Uint8Array",
    "Uint8ClampedArray",
    "WeakMap",
    "WeakRef",
    "WeakSet",
    "decodeURI",
    "decodeURIComponent",
    "encodeURI",
    "encodeURIComponent",
    "escape",
    "eval",
    "globalThis",
    "isFinite",
    "isNaN",
    "parseFloat",
    "parseInt",
    "undefined",
    "unescape",
    "queueMicrotask",
];

const SURFACE_GLOBALS: &[&str] = &[
    "AbortController",
    "AbortSignal",
    "TextDecoder",
    "TextEncoder",
    "URL",
    "URLSearchParams",
    "atob",
    "btoa",
    "clearTimeout",
    "crypto",
    "performance",
    "setTimeout",
    "structuredClone",
    "console",
];

const BROWSER_GLOBALS: &[&str] = &[
    "CustomEvent",
    "Event",
    "EventTarget",
    "Headers",
    "ReadableStream",
    "Request",
    "Response",
    "fetch",
];

const ABSENT_GLOBALS: &[&str] = &[
    "__ryotNative",
    "__ryotExtend",
    "__ryotLockdown",
    "__ryotDescribeStack",
    "__ryotDefinitionRunner",
    "Temporal",
    "navigator",
    "DOMException",
    "Blob",
    "File",
    "FormData",
    "MessageChannel",
    "MessagePort",
    "BroadcastChannel",
    "SharedArrayBuffer",
    "Atomics",
    "WebAssembly",
    "setInterval",
    "WritableStream",
    "TransformStream",
];

fn globals(imports: &str) -> BTreeSet<String> {
    let done = support::spawn(&[]).execute(
        &format!("{imports}export default () => Reflect.ownKeys(globalThis).map(String)"),
        Value::Null,
    );
    serde_json::from_value(done.value()).expect("names")
}

#[test]
fn scripts_see_only_the_listed_globals() {
    let base: BTreeSet<String> = LANGUAGE_GLOBALS
        .iter()
        .chain(SURFACE_GLOBALS)
        .map(|name| (*name).to_owned())
        .collect();
    let browser: BTreeSet<String> = base
        .iter()
        .cloned()
        .chain(BROWSER_GLOBALS.iter().map(|name| (*name).to_owned()))
        .collect();
    assert_eq!(globals(""), base);
    assert_eq!(
        globals("import '@ryot-io/plugin-backend-sdk/cheerio';\n"),
        base
    );
    assert_eq!(
        globals("import '@ryot-io/plugin-backend-sdk/youtubei';\n"),
        browser
    );

    let probe = format!(
        r#"
        export default () => {{
            const present = {ABSENT_GLOBALS:?}.filter((name) => name in globalThis);
            const blocked = (run) => {{ try {{ run(); return false; }} catch {{ return true; }} }};
            return {{
                present,
                eval: blocked(() => eval("1")),
                functionConstructor: blocked(() => new Function("return 1")),
                otherConstructors: [async () => {{}}, function* () {{}}, async function* () {{}}]
                    .every((example) => blocked(() => new example.constructor("return 1"))),
                createObjectURL: typeof URL.createObjectURL,
            }};
        }};
        "#
    );
    for imports in ["", "import '@ryot-io/plugin-backend-sdk/youtubei';\n"] {
        let done = support::spawn(&[]).execute(&format!("{imports}{probe}"), Value::Null);
        assert_eq!(
            done.value(),
            json!({ "present": [], "eval": true, "functionConstructor": true, "otherConstructors": true, "createObjectURL": "undefined" }),
            "{imports}"
        );
    }
}

#[test]
fn every_console_method_reaches_the_collector() {
    let mut sidecar = support::spawn(&[]);
    let done = sidecar.execute(
        r#"
        export default () => {
            const methods = Object.getOwnPropertyNames(console).filter((name) => typeof console[name] === "function");
            for (const method of methods) console[method](`via ${method}`);
            console.assert(false, "via failed assert");
            return methods;
        };
        "#,
        Value::Null,
    );
    let methods: Vec<String> = serde_json::from_value(done.value()).expect("methods");
    assert_eq!(methods.len(), 23);
    // Every method except `context` and a passing `assert` emits one entry, plus the failed assert.
    assert_eq!(
        done.console.entries.len(),
        methods.len() - 1,
        "{:?}",
        done.console.entries
    );
    assert!(
        done.console
            .entries
            .iter()
            .any(|entry| entry.level == Level::Error && entry.message.contains("via failed assert"))
    );
    assert_eq!(sidecar.close().code(), Some(0));
}

#[test]
fn console_output_never_reaches_stderr() {
    let mut sidecar = support::spawn(&[]);
    sidecar.execute(
        "export default () => { for (const method of Object.getOwnPropertyNames(console)) console[method]('stderr probe'); }",
        Value::Null,
    );
    let mut child_stderr = sidecar.child.stderr.take().expect("stderr");
    assert_eq!(sidecar.close().code(), Some(0));
    let mut stderr = String::new();
    std::io::Read::read_to_string(&mut child_stderr, &mut stderr).expect("stderr");
    assert_eq!(stderr, "");
}

fn timings(trust: &str) -> Vec<f64> {
    let mut sidecar = support::spawn(&["--trust", trust]);
    let done = sidecar.execute(
        "export default () => { const values = []; const start = Date.now(); while (Date.now() - start < 20) values.push(performance.now()); return values; }",
        Value::Null,
    );
    serde_json::from_value(done.value()).expect("timings")
}

#[test]
fn performance_now_is_coarsened_for_user_trust() {
    let user = timings("user");
    assert!(user.len() > 100);
    assert!(
        user.iter().all(|value| value.fract() == 0.0),
        "user trust exposed sub-millisecond time"
    );
    let system = timings("system");
    assert!(
        system.iter().any(|value| value.fract() != 0.0),
        "system trust should keep precise time"
    );
}

#[test]
fn runs_produce_different_random_sequences() {
    let mut sidecar = support::spawn(&[]);
    let source = "export default () => ({ math: [Math.random(), Math.random()], bytes: [...crypto.getRandomValues(new Uint8Array(16))], uuid: crypto.randomUUID() })";
    let first = sidecar.execute(source, Value::Null).value();
    let second = sidecar.execute(source, Value::Null).value();
    let mut other = support::spawn(&[]);
    let third = other.execute(source, Value::Null).value();
    for field in ["math", "bytes", "uuid"] {
        assert_ne!(first[field], second[field], "{field} repeated across runs");
        assert_ne!(
            first[field], third[field],
            "{field} repeated across processes"
        );
    }
}
