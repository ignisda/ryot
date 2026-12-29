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

const libraryBindings = (program: Program, libraries: ReadonlySet<string>) =>
	new Set(
		program.body.flatMap((statement) =>
			statement.type === "ImportDeclaration" && libraries.has(statement.source.value)
				? statement.specifiers.map(({ local }) => local.name)
				: [],
		),
	);

/** Whether a callee is reached from a library import, or is the `pipe` every library value has. */
const isLibraryCallee = (callee: Node, bindings: ReadonlySet<string>): boolean => {
	if (callee.type === "Identifier") {
		return bindings.has(callee.name);
	}
	if (callee.type === "CallExpression") {
		return isLibraryCallee(callee.callee, bindings);
	}
	return (
		callee.type === "MemberExpression" &&
		((!callee.computed && callee.property.name === "pipe") ||
			isLibraryCallee(callee.object, bindings))
	);
};

const moduleLevelInitializers = (program: Program) =>
	program.body.flatMap((statement): ReadonlyArray<null | Node> => {
		const declaration =
			statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
		if (declaration?.type === "VariableDeclaration") {
			return declaration.declarations.map(({ init }) => init);
		}
		return declaration?.type === "ClassDeclaration" ? [declaration.superClass] : [];
	});

/**
 * Tells the bundler that calls into `libraries` only build values, so a bundle leaves out the
 * module-level schemas, effects and definitions nothing in it reads. A plugin's own functions may
 * change state, so calls to them always stay.
 */
export const pureLibraryCallsPlugin = (libraries: ReadonlySet<string>): Plugin => ({
	enforce: "post",
	name: "ryot:pure-library-calls",
	transform: (code) => {
		const program = parseAst(code, { lang: "js" });
		const bindings = libraryBindings(program, libraries);
		const calls = new Set<number>();
		const visit = (value: unknown): void => {
			if (Array.isArray(value)) {
				value.forEach(visit);
				return;
			}
			if (!isAstNode(value) || FUNCTION_TYPES.has(value.type)) {
				return;
			}
			if (
				(value.type === "CallExpression" || value.type === "NewExpression") &&
				isLibraryCallee(value.callee, bindings)
			) {
				calls.add(value.start);
			}
			Object.values(value).forEach(visit);
		};
		moduleLevelInitializers(program).forEach(visit);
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
