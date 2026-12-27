// The parts of Intl that Ryot scripts need: numeric en-US dates in any time zone, and locale tags.
((globalThis) => {
	"use strict";

	const native = globalThis.__ryotNative;
	const ObjectDefineProperty = Object.defineProperty;
	const RangeError_ = RangeError;
	const TypeError_ = TypeError;
	const String_ = String;
	const Number_ = Number;
	const DateNow = Date.now;
	const ArrayIsArray = Array.isArray;
	const states = new WeakMap();
	const get = WeakMap.prototype.get.bind(states);
	const set = WeakMap.prototype.set.bind(states);

	const numeric = ["numeric", "2-digit"];
	const supported = {
		calendar: ["gregory"],
		day: numeric,
		era: ["short"],
		fractionalSecondDigits: [1, 2, 3],
		hour: numeric,
		hour12: [true, false],
		hourCycle: ["h12", "h23"],
		minute: numeric,
		month: numeric,
		numberingSystem: ["latn"],
		second: numeric,
		timeZoneName: ["longOffset"],
		year: numeric,
	};
	const dateFields = ["year", "month", "day"];
	const timeFields = ["hour", "minute", "second", "fractionalSecondDigits"];
	const ignored = ["timeZone", "localeMatcher", "formatMatcher"];
	const styles = ["dateStyle", "timeStyle", "weekday", "dayPeriod"];

	const stateOf = (format) => {
		const state = get(format);
		if (state === undefined) {
			throw new TypeError_("Expected an Intl.DateTimeFormat");
		}
		return state;
	};

	const pad = (value, length = 2) => String_(value).padStart(length, "0");

	const partsOf = (format, date) => {
		const { options, timeZone } = stateOf(format);
		const time = date === undefined ? DateNow() : Number_(date);
		if (!(Math.abs(time) <= 8.64e15)) {
			throw new RangeError_("Invalid time value");
		}
		const [year, month, day, hour, minute, second, offset] = native.timeZoneFields(timeZone, time);
		const parts = [];
		const add = (type, value, separator) => {
			if (parts.length > 0 && separator !== undefined) {
				parts.push({ type: "literal", value: separator });
			}
			parts.push({ type, value: String_(value) });
		};
		const sized = (name, value) => (options[name] === "2-digit" ? pad(value % 100) : value);
		if (options.month !== undefined) add("month", sized("month", month), "/");
		if (options.day !== undefined) add("day", sized("day", day), "/");
		if (options.year !== undefined) {
			add("year", sized("year", options.era !== undefined && year <= 0 ? 1 - year : year), "/");
		}
		if (options.era !== undefined) add("era", year > 0 ? "AD" : "BC", " ");
		let separator = ", ";
		const addTime = (type, value, own) => {
			add(type, value, separator === ", " ? separator : own);
			separator = own;
		};
		if (options.hour !== undefined) {
			const shown = options.hour12 ? hour % 12 || 12 : hour;
			const wide = options.hour === "2-digit" || !options.hour12;
			addTime("hour", wide ? pad(shown) : shown, ":");
		}
		const together = (options.hour !== undefined) + (options.minute !== undefined) + (options.second !== undefined) > 1;
		if (options.minute !== undefined) addTime("minute", together ? pad(minute) : minute, ":");
		if (options.second !== undefined) addTime("second", together ? pad(second) : second, ":");
		if (options.fractionalSecondDigits !== undefined) {
			const milliseconds = ((Math.floor(time) % 1000) + 1000) % 1000;
			addTime("fractionalSecond", pad(milliseconds, 3).slice(0, options.fractionalSecondDigits), ".");
		}
		if (options.hour !== undefined && options.hour12) {
			add("dayPeriod", hour < 12 ? "AM" : "PM", " ");
		}
		if (options.timeZoneName !== undefined) {
			const minutes = Math.trunc(Math.abs(offset) / 60);
			const seconds = Math.abs(offset) % 60;
			const value =
				offset === 0
					? "GMT"
					: `GMT${offset < 0 ? "-" : "+"}${pad(Math.trunc(minutes / 60))}:${pad(minutes % 60)}${seconds === 0 ? "" : `:${pad(seconds)}`}`;
			add("timeZoneName", value, separator === ", " ? ", " : " ");
		}
		return parts;
	};

	const readOptions = (input) => {
		const options = {};
		for (const name of styles) {
			if (input[name] !== undefined) {
				throw new RangeError_(`Intl.DateTimeFormat does not support ${name} in Ryot scripts`);
			}
		}
		for (const name of Object.keys(supported)) {
			const value = input[name];
			if (value === undefined) {
				continue;
			}
			if (!supported[name].includes(value)) {
				throw new RangeError_(
					`Intl.DateTimeFormat does not support ${name} ${String_(value)} in Ryot scripts`,
				);
			}
			options[name] = value;
		}
		if ([...dateFields, ...timeFields].every((name) => options[name] === undefined)) {
			for (const name of dateFields) {
				options[name] = "numeric";
			}
		}
		options.hour12 ??= options.hourCycle !== "h23";
		return options;
	};

	const canonicalLocales = (locales) => {
		if (locales === undefined) {
			return [];
		}
		const list =
			typeof locales === "string" || locales instanceof Locale
				? [locales]
				: ArrayIsArray(locales)
					? locales
					: [...locales];
		const tags = list.map((locale) => {
			if (typeof locale !== "string" && (typeof locale !== "object" || locale === null)) {
				throw new TypeError_("Incorrect locale information provided");
			}
			return localeFields(locale)[0];
		});
		return [...new Set(tags)];
	};

	function DateTimeFormat(locales, options = {}) {
		if (new.target === undefined) {
			return new DateTimeFormat(locales, options);
		}
		canonicalLocales(locales);
		const requested = options.timeZone === undefined ? "UTC" : String_(options.timeZone);
		const timeZone = native.timeZone(requested);
		if (timeZone === undefined || timeZone === null) {
			throw new RangeError_(`Invalid time zone specified: ${requested}`);
		}
		set(this, { timeZone, options: readOptions(options) });
	}

	const methods = {
		formatToParts(date) {
			return partsOf(this, date);
		},
		resolvedOptions() {
			const { options, timeZone } = stateOf(this);
			const { hour12, hourCycle, ...fields } = options;
			return {
				locale: "en-US",
				calendar: "gregory",
				numberingSystem: "latn",
				timeZone,
				...(options.hour === undefined ? {} : { hour12, hourCycle: hour12 ? "h12" : "h23" }),
				...fields,
			};
		},
	};
	const define = (target, values) => {
		for (const name of Object.keys(values)) {
			ObjectDefineProperty(target, name, {
				writable: true,
				configurable: true,
				value: values[name],
			});
		}
	};
	define(DateTimeFormat.prototype, methods);
	ObjectDefineProperty(DateTimeFormat.prototype, "format", {
		configurable: true,
		get() {
			stateOf(this);
			return (date) =>
				partsOf(this, date)
					.map((part) => part.value)
					.join("");
		},
	});
	ObjectDefineProperty(DateTimeFormat.prototype, Symbol.toStringTag, {
		configurable: true,
		value: "Intl.DateTimeFormat",
	});

	const localeFields = (tag, options = {}, maximize = false) => {
		const text = String_(tag);
		const option = (name) => (options[name] === undefined ? undefined : String_(options[name]));
		const fields = native.locale(text, option("script"), option("region"), maximize);
		if (fields === undefined || fields === null) {
			throw new RangeError_("Incorrect locale information provided");
		}
		return fields;
	};

	class Locale {
		#fields;
		constructor(tag, options = {}) {
			if (typeof tag !== "string" && (typeof tag !== "object" || tag === null)) {
				throw new TypeError_("First argument to Intl.Locale constructor can't be empty or missing");
			}
			this.#fields = localeFields(tag, options);
		}
		get baseName() {
			return this.#fields[0].split("-u-")[0];
		}
		get language() {
			return this.#fields[1];
		}
		get script() {
			return this.#fields[2] ?? undefined;
		}
		get region() {
			return this.#fields[3] ?? undefined;
		}
		maximize() {
			return new Locale(localeFields(this.#fields[0], {}, true)[0]);
		}
		toString() {
			return this.#fields[0];
		}
	}

	const Intl = {};
	define(Intl, { Locale, DateTimeFormat, getCanonicalLocales: canonicalLocales });
	ObjectDefineProperty(Intl, Symbol.toStringTag, { configurable: true, value: "Intl" });
	ObjectDefineProperty(globalThis, "Intl", { writable: true, configurable: true, value: Intl });
})(globalThis);
