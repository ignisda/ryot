import type { Node, Program } from "@oxc-project/types";
import { RolldownMagicString } from "rolldown";
import { parseAst } from "rolldown/parseAst";
import type { Plugin } from "vite";

import { isAstNode } from "../typescript/javascript-references";

const PURE_ANNOTATION = "/* @__PURE__ */ ";
const FUNCTION_TYPES = new Set([
	"FunctionExpression",
	"FunctionDeclaration",
	"ArrowFunctionExpression",
]);

const EFFECT_TYPES = new Set([
	"StaticBlock",
	"UpdateExpression",
	"AssignmentExpression",
	"TaggedTemplateExpression",
]);

const libraryBindings = (program: Program, libraries: ReadonlySet<string>) =>
	new Set(
		program.body.flatMap((statement) =>
			statement.type === "ImportDeclaration" && libraries.has(statement.source.value)
				? statement.specifiers.map(({ local }) => local.name)
				: [],
		),
	);

type Bindings = { readonly values: ReadonlySet<string>; readonly imports: ReadonlySet<string> };

/** Whether a callee is a library function, or the `pipe` of a value the library made. */
const isLibraryCallee = (callee: Node, bindings: Bindings): boolean => {
	if (callee.type === "Identifier") {
		return bindings.imports.has(callee.name);
	}
	if (callee.type === "CallExpression") {
		return isLibraryCallee(callee.callee, bindings);
	}
	if (callee.type !== "MemberExpression") {
		return false;
	}
	const isPipe = !callee.computed && callee.property.name === "pipe";
	return (
		isLibraryCallee(callee.object, bindings) ||
		(isPipe && callee.object.type === "Identifier" && bindings.values.has(callee.object.name))
	);
};

const moduleLevelInitializers = (program: Program) =>
	program.body.flatMap((statement): ReadonlyArray<{ name?: string; init: null | Node }> => {
		const declaration =
			statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
		if (declaration?.type === "VariableDeclaration") {
			return declaration.declarations.map(({ id, init }) =>
				declaration.kind === "const" && id.type === "Identifier"
					? { init, name: id.name }
					: { init },
			);
		}
		return declaration?.type === "ClassDeclaration" ? [{ init: declaration.superClass }] : [];
	});

/**
 * Tells the bundler that calls into `libraries` only build values, so a bundle leaves out the
 * module-level schemas, effects and definitions nothing in it reads. A plugin's own functions may
 * change state, so calls to them always stay. A callback passed to a library is not such a call.
 */
export const pureLibraryCallsPlugin = (libraries: ReadonlySet<string>): Plugin => ({
	enforce: "post",
	name: "ryot:pure-library-calls",
	transform: (code) => {
		const program = parseAst(code, { lang: "js" });
		const values = new Set<string>();
		const bindings = { values, imports: libraryBindings(program, libraries) };
		const calls = new Set<number>();
		// Returns whether the plugin's own code runs. Dropping a pure call keeps its arguments but not
		// its callee, so a callee that runs own code makes the call impure. Chained calls share their
		// start, where an annotation covers the whole chain.
		const visit = (value: unknown): boolean => {
			if (Array.isArray(value)) {
				return value.map(visit).includes(true);
			}
			if (!isAstNode(value) || FUNCTION_TYPES.has(value.type)) {
				return false;
			}
			if (
				EFFECT_TYPES.has(value.type) ||
				(value.type === "UnaryExpression" && value.operator === "delete")
			) {
				return true;
			}
			if (value.type !== "CallExpression" && value.type !== "NewExpression") {
				return Object.values(value).map(visit).includes(true);
			}
			const runsOwnCode = visit(value.arguments);
			if (visit(value.callee) || !isLibraryCallee(value.callee, bindings)) {
				calls.delete(value.start);
				return true;
			}
			calls.add(value.start);
			return runsOwnCode;
		};
		for (const { init, name } of moduleLevelInitializers(program)) {
			visit(init);
			if (name !== undefined && init?.type === "CallExpression" && calls.has(init.start)) {
				values.add(name);
			}
		}
		if (calls.size === 0) {
			return null;
		}
		const annotated = new RolldownMagicString(code);
		for (const start of calls) {
			annotated.appendLeft(start, PURE_ANNOTATION);
		}
		return { code: annotated.toString(), map: annotated.generateMap({ hires: true }).toString() };
	},
});
