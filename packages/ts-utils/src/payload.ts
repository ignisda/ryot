import { isObjectRecord } from "./predicates";

export const textValue = (value: unknown) => {
	if (typeof value === "string") {
		return value.trim() || undefined;
	}
	if (typeof value === "number") {
		return String(value);
	}
	return undefined;
};

/** Follows `path` through nested objects, ignoring the case of each name. */
export const pathValue = (input: unknown, path: ReadonlyArray<string>) =>
	path.reduce<unknown>(
		(current, key) =>
			isObjectRecord(current)
				? Object.entries(current).find(([name]) => name.toLowerCase() === key.toLowerCase())?.[1]
				: undefined,
		input,
	);

export const firstPathText = (payload: unknown, paths: ReadonlyArray<ReadonlyArray<string>>) =>
	paths.map((path) => textValue(pathValue(payload, path))).find(Boolean);

/** The named field of a multipart form, the whole body of any other type, or null for a form without it. */
export const formFieldText = (
	{ rawBody, contentType }: { readonly rawBody: string; readonly contentType: string },
	field: string,
) => {
	if (contentType.split(";")[0]?.trim().toLowerCase() !== "multipart/form-data") {
		return rawBody;
	}
	const boundary = contentType
		.match(/boundary=(?:"([^"]+)"|([^;]+))/i)
		?.slice(1)
		.find(Boolean)
		?.trim();
	if (!boundary) {
		return null;
	}
	for (const section of rawBody.split(`--${boundary}`)) {
		const [headers, ...parts] = section.split(/\r?\n\r?\n/);
		if (headers?.includes(`name="${field}"`)) {
			return parts
				.join("\n\n")
				.replace(/\r?\n--$/, "")
				.trim();
		}
	}
	return null;
};
