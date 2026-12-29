export const SANDBOX_SDK_ROOT_IMPORT = "@ryot-io/plugin-backend-sdk/core";
export const SANDBOX_SDK_AUTOMATION_IMPORT = "@ryot-io/plugin-backend-sdk/automation";
export const SANDBOX_SDK_PROVIDER_IMPORT = "@ryot-io/plugin-backend-sdk/provider";
export const SANDBOX_SDK_WORKFLOW_IMPORT = "@ryot-io/plugin-backend-sdk/workflow";
export const SANDBOX_SDK_FILESYSTEM_IMPORT = "@ryot-io/plugin-backend-sdk/filesystem";
const SANDBOX_SDK_IMPORT_WIRE_IMPORT = "@ryot-io/plugin-backend-sdk/imports";
export const SANDBOX_SDK_RYOTQL_EXECUTION_IMPORT = "@ryot-io/plugin-backend-sdk/ryotql-execution";

export const PLUGIN_KIT_EFFECT_IMPORT = "@ryot-io/plugin-kit/effect";
export const PLUGIN_KIT_RYOTQL_IMPORT = "@ryot-io/plugin-kit/ryotql";
export const PLUGIN_KIT_LANGUAGES_IMPORT = "@ryot-io/plugin-kit/languages";
const PLUGIN_KIT_OPERATIONS_IMPORT = "@ryot-io/plugin-kit/operations";
const PLUGIN_KIT_SCHEMA_IMPORT = "@ryot-io/plugin-kit/schema";
const PLUGIN_KIT_MESSAGES_IMPORT = "@ryot-io/plugin-kit/messages";
export const PLUGIN_KIT_COMPRESSION_IMPORT = "@ryot-io/plugin-kit/compression";
const PLUGIN_KIT_IMPORT_INPUTS_IMPORT = "@ryot-io/plugin-kit/import-inputs";

const sharedRuntimeExternals = ["effect", "dependency-runtime", "filesystem"] as const;

/** The SDK and Plugin Kit entry points that resolve to the one `library` runtime module. */
export const SANDBOX_LIBRARY_IMPORTS = [
	SANDBOX_SDK_ROOT_IMPORT,
	SANDBOX_SDK_AUTOMATION_IMPORT,
	SANDBOX_SDK_PROVIDER_IMPORT,
	SANDBOX_SDK_WORKFLOW_IMPORT,
	SANDBOX_SDK_IMPORT_WIRE_IMPORT,
	"@ryot-io/plugin-backend-sdk/browser",
	"@ryot-io/plugin-backend-sdk/driver",
	"@ryot-io/plugin-backend-sdk/folds",
	"@ryot-io/plugin-backend-sdk/graphql",
	"@ryot-io/plugin-backend-sdk/http",
	"@ryot-io/plugin-backend-sdk/markdown-text",
	"@ryot-io/plugin-backend-sdk/operation",
	"@ryot-io/plugin-backend-sdk/query",
	"@ryot-io/plugin-backend-sdk/wire",
	PLUGIN_KIT_SCHEMA_IMPORT,
	PLUGIN_KIT_MESSAGES_IMPORT,
	PLUGIN_KIT_OPERATIONS_IMPORT,
	PLUGIN_KIT_IMPORT_INPUTS_IMPORT,
] as const;

export const SANDBOX_RUNTIME_REGISTRY = [
	{
		aliases: [],
		runner: false,
		name: "languages",
		packageName: "@ryot-io/languages",
		sdkImport: PLUGIN_KIT_LANGUAGES_IMPORT,
		runtimeExternals: sharedRuntimeExternals,
	},
	{
		runner: true,
		name: "effect",
		aliases: ["effect"],
		subpathAliases: true,
		runtimeExternals: [],
		packageName: "effect",
		sdkImport: PLUGIN_KIT_EFFECT_IMPORT,
	},
	{
		aliases: [],
		runner: true,
		runtimeExternals: [],
		name: "dependency-runtime",
		packageName: "@ryot-io/plugin-backend-sdk",
		sdkImport: "@ryot-io/plugin-backend-sdk/dependency-runtime",
	},
	{
		aliases: [],
		runner: true,
		name: "filesystem",
		runtimeExternals: ["effect"],
		sdkImport: SANDBOX_SDK_FILESYSTEM_IMPORT,
		packageName: "@ryot-io/plugin-backend-sdk",
	},
	{
		aliases: [],
		runner: false,
		name: "cheerio",
		packageName: "cheerio",
		runtimeExternals: sharedRuntimeExternals,
		sdkImport: "@ryot-io/plugin-backend-sdk/cheerio",
	},
	{
		aliases: [],
		runner: false,
		name: "markdown",
		runtimeExternals: sharedRuntimeExternals,
		packageName: "@ryot-io/plugin-backend-sdk",
		sdkImport: "@ryot-io/plugin-backend-sdk/markdown",
	},
	{
		aliases: [],
		runner: false,
		name: "youtubei",
		packageName: "youtubei.js",
		runtimeExternals: sharedRuntimeExternals,
		sdkImport: "@ryot-io/plugin-backend-sdk/youtubei",
		sourceAliases: [
			{ specifier: "youtubei.js/web", entryRelativePath: "dist/src/platform/web.js" },
		],
	},
	{
		aliases: [],
		runner: false,
		name: "fflate",
		packageName: "fflate",
		runtimeExternals: sharedRuntimeExternals,
		sdkImport: "@ryot-io/plugin-backend-sdk/fflate",
	},
	{
		aliases: [],
		runner: false,
		name: "papaparse",
		packageName: "papaparse",
		runtimeExternals: sharedRuntimeExternals,
		sdkImport: "@ryot-io/plugin-backend-sdk/papaparse",
	},
	{
		aliases: [],
		runner: false,
		name: "fast-xml-parser",
		packageName: "fast-xml-parser",
		runtimeExternals: sharedRuntimeExternals,
		sdkImport: "@ryot-io/plugin-backend-sdk/fast-xml-parser",
	},
	{
		aliases: [],
		runner: true,
		name: "ryotql",
		packageName: "@ryot-io/ryotql",
		sdkImport: PLUGIN_KIT_RYOTQL_IMPORT,
		runtimeExternals: sharedRuntimeExternals,
	},
	{
		aliases: [],
		runner: true,
		sdkInternal: true,
		name: "ryotql-execution",
		runtimeExternals: ["effect"],
		packageName: "@ryot-io/plugin-backend-sdk",
		sdkImport: SANDBOX_SDK_RYOTQL_EXECUTION_IMPORT,
	},
	{
		aliases: [],
		runner: false,
		name: "compression",
		packageName: "fflate",
		sdkImport: PLUGIN_KIT_COMPRESSION_IMPORT,
		runtimeExternals: sharedRuntimeExternals,
	},
	{
		runner: false,
		name: "library",
		sdkInternal: true,
		aliases: SANDBOX_LIBRARY_IMPORTS,
		packageName: "@ryot-io/plugin-backend-sdk",
		sdkImport: "@ryot-io/plugin-backend-sdk/library",
		runtimeExternals: [...sharedRuntimeExternals, "ryotql", "ryotql-execution"],
	},
] as const;

export const SANDBOX_RUNTIME_EXTERNAL_SPECIFIERS = [
	...SANDBOX_RUNTIME_REGISTRY.map(({ sdkImport }) => sdkImport),
	...SANDBOX_RUNTIME_REGISTRY.flatMap(({ aliases }) => aliases),
] as const;

/**
 * What fold scripts import at runtime. They bundle the library, because the hash of a fold's code is
 * what tells the kernel that its stored values must be computed again.
 */
export const SANDBOX_FOLD_EXTERNAL_SPECIFIERS = SANDBOX_RUNTIME_REGISTRY.filter(
	({ name }) => name !== "library",
).flatMap(({ aliases, sdkImport }) => Array.of<string>(sdkImport).concat(aliases));

export const SANDBOX_RUNTIME_PLUGIN_SPECIFIERS = SANDBOX_RUNTIME_REGISTRY.filter(
	(entry) => !("sdkInternal" in entry),
).flatMap(({ aliases, sdkImport }) => Array.of<string>(sdkImport).concat(aliases));

export const PLUGIN_KIT_IMPORTS = [
	PLUGIN_KIT_LANGUAGES_IMPORT,
	PLUGIN_KIT_EFFECT_IMPORT,
	PLUGIN_KIT_RYOTQL_IMPORT,
	PLUGIN_KIT_SCHEMA_IMPORT,
	PLUGIN_KIT_OPERATIONS_IMPORT,
	PLUGIN_KIT_MESSAGES_IMPORT,
	PLUGIN_KIT_COMPRESSION_IMPORT,
] as const;
