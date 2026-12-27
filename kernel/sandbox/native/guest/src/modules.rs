use std::cell::RefCell;
use std::collections::HashMap;

use rquickjs::loader::{ImportAttributes, Loader, Resolver};
use rquickjs::module::Declared;
use rquickjs::{Ctx, Error, Exception, Module, Result};

use crate::events;

#[derive(Default)]
struct Modules {
    /// Sources of runtime modules, needed only until the runtime image is sealed.
    sources: HashMap<String, String>,
    imports: HashMap<String, String>,
    /// The module whose import brings in the browser-like globals.
    browser: Option<String>,
    script: Option<(String, Option<String>)>,
    rejection: Option<String>,
}

thread_local! {
    static MODULES: RefCell<Modules> = RefCell::default();
}

pub fn add_source(name: String, source: String) {
    MODULES.with_borrow_mut(|modules| modules.sources.insert(name, source));
}

pub fn add_import(specifier: String, target: String) {
    MODULES.with_borrow_mut(|modules| modules.imports.insert(specifier, target));
}

pub fn set_browser_module(name: String) {
    MODULES.with_borrow_mut(|modules| modules.browser = Some(name));
}

pub fn seal() {
    MODULES.with_borrow_mut(|modules| modules.sources = HashMap::new());
}

pub fn set_script(specifier: String, source: String) {
    MODULES.with_borrow_mut(|modules| modules.script = Some((specifier, Some(source))));
}

pub fn script_specifier() -> Option<String> {
    MODULES.with_borrow(|modules| {
        modules
            .script
            .as_ref()
            .map(|(specifier, _)| specifier.clone())
    })
}

pub fn last_rejection() -> Option<String> {
    MODULES.with_borrow(|modules| modules.rejection.clone())
}

fn reject(ctx: &Ctx, message: String) -> Error {
    let error = Exception::throw_type(ctx, &message);
    MODULES.with_borrow_mut(|modules| modules.rejection = Some(message));
    error
}

pub struct Modulator;

impl Resolver for Modulator {
    fn resolve<'js>(
        &mut self,
        ctx: &Ctx<'js>,
        _base: &str,
        specifier: &str,
        _attributes: Option<ImportAttributes<'js>>,
    ) -> Result<String> {
        let resolved = MODULES.with_borrow(|modules| {
            let own = modules
                .script
                .as_ref()
                .is_some_and(|(name, _)| name == specifier);
            if own || modules.sources.contains_key(specifier) {
                return Some((specifier.to_owned(), false));
            }
            let target = modules
                .imports
                .get(specifier)
                .or_else(|| modules.imports.values().find(|target| *target == specifier))?;
            Some((target.clone(), modules.browser.as_ref() == Some(target)))
        });
        let Some((target, browser)) = resolved else {
            return Err(reject(ctx, format!("import not allowed: {specifier}")));
        };
        if browser {
            events::install_browser_globals(ctx)?;
        }
        Ok(target)
    }
}

impl Loader for Modulator {
    fn load<'js>(
        &mut self,
        ctx: &Ctx<'js>,
        name: &str,
        _attributes: Option<ImportAttributes<'js>>,
    ) -> Result<Module<'js, Declared>> {
        let source = MODULES.with_borrow_mut(|modules| match &mut modules.script {
            Some((specifier, source)) if specifier == name => source.take(),
            _ => modules.sources.remove(name),
        });
        match source {
            Some(source) => Module::declare(ctx.clone(), name, source),
            None => Err(reject(ctx, format!("module not available: {name}"))),
        }
    }
}
