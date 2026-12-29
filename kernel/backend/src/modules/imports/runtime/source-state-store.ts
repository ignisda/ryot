import { UPLOAD_MAX_FILE_BYTES } from "@ryot-io/contract/modules/assets/upload-policy";
import { IngestionPayload, type IngestionScope } from "@ryot-io/contract/modules/imports/ingestion";
import { jsonValueEquals, stableStringify } from "@ryot-io/ts-utils/json";
import { compareCodeUnits } from "@ryot-io/ts-utils/order";
import { Context, Effect, FileSystem, Layer, Schema } from "effect";

import { IngestionPayloads } from "#modules/assets/storage/ingestion-payloads";
import { PluginConfigEncryptionKey } from "#modules/plugins/configuration/encryption-key";

import { IngestionCaptures } from "../capture-service";
import { ImportsRepository } from "../repository";
import { ImportSourceState } from "./source-state";
import { ImportRunError } from "./workflow-errors";

const { namedArtifactPaths: _namedArtifactPaths, ...sourceFields } = ImportSourceState.fields;

const DurableSourceState = Schema.Struct({
	...sourceFields,
	files: Schema.Record(Schema.String, IngestionPayload),
});
const Ciphertext = Schema.Struct({
	keyId: Schema.String,
	nonce: Schema.String,
	ciphertext: Schema.String,
});
/** Names a run's admitted source payload to the operations its workflow calls. */
export const SOURCE_PAYLOAD_HANDLE = "source-payload";

const maximumStateBytes = 1024 * 1024;
const maximumEnvelopeBytes = 48 * 1024 * 1024;
const maximumFileBytes = UPLOAD_MAX_FILE_BYTES;
const encryptionPurpose = "ryot/ingestion/admitted-input";
const AdmittedEnvelope = Schema.Struct({ rawBody: Schema.String, contentType: Schema.String });

export class ImportSourceStateStore extends Context.Service<ImportSourceStateStore>()(
	"@ryot-io/kernel-backend/modules/imports/runtime/source-state-store/ImportSourceStateStore",
	{
		make: Effect.gen(function* () {
			const captures = yield* IngestionCaptures;
			const payloads = yield* IngestionPayloads;
			const repository = yield* ImportsRepository;
			const keys = yield* PluginConfigEncryptionKey;
			const fs = yield* FileSystem.FileSystem;
			const load = Effect.fn("ImportSourceStateStore.load")(function* (scope: IngestionScope) {
				const bytes = yield* captures.read(scope, "admitted-source", maximumStateBytes);
				const envelope = yield* Schema.decodeEffect(Schema.fromJsonString(Ciphertext))(
					new TextDecoder().decode(bytes),
				);
				const plaintext = yield* (yield* keys.load).decryptWithSubkey(
					encryptionPurpose,
					envelope,
					scope,
				);
				return yield* Schema.decodeEffect(Schema.fromJsonString(DurableSourceState))(plaintext);
			});
			/** Stores the state with its input files: those at local paths, and those already captured as `files`. */
			const store = Effect.fn("ImportSourceStateStore.store")(function* (input: {
				scope: IngestionScope;
				state: ImportSourceState;
				files?: Readonly<Record<string, IngestionPayload>>;
			}) {
				const { namedArtifactPaths, ...state } = input.state;
				const entries = Object.entries(namedArtifactPaths).sort(([a], [b]) =>
					compareCodeUnits(a, b),
				);
				if (entries.length > 32) {
					return yield* new ImportRunError({ message: "Too many ingestion input files" });
				}
				const files: Record<string, IngestionPayload> = { ...input.files };
				for (const [index, [key, path]] of entries.entries()) {
					const info = yield* fs.stat(path);
					if (Number(info.size) > maximumFileBytes) {
						return yield* new ImportRunError({
							message: "Ingestion input file exceeds its byte limit",
						});
					}
					const capture = yield* captures.publish({
						state: "sealed",
						checkpoint: null,
						ordinal: index + 1,
						scope: input.scope,
						phase: "collection",
						id: `admitted-file:${key}`,
						maxBytes: maximumFileBytes,
						bytes: yield* fs.readFile(path),
					});
					if (capture.payload) {
						files[key] = capture.payload;
					}
				}
				const durable = { ...state, files };
				const previous = yield* repository.getCapture(input.scope, "admitted-source");
				if (previous) {
					if (!jsonValueEquals(yield* load(input.scope), durable)) {
						return yield* new ImportRunError({
							message: "Ingestion admitted input identity changed",
						});
					}
					return yield* Effect.void;
				}
				const plaintext = yield* Schema.encodeEffect(Schema.fromJsonString(DurableSourceState))(
					durable,
				);
				const encrypted = yield* (yield* keys.load).encryptWithSubkey(
					encryptionPurpose,
					plaintext,
					input.scope,
				);
				yield* captures.publish({
					ordinal: 0,
					state: "sealed",
					checkpoint: null,
					scope: input.scope,
					phase: "collection",
					id: "admitted-source",
					maxBytes: maximumStateBytes,
					bytes: new TextEncoder().encode(stableStringify(encrypted)),
					inputFingerprint: yield* (yield* keys.load).fingerprint(durable),
				});
				return yield* Effect.void;
			});
			/** Encrypts a delivery as the capture its run is admitted with. */
			const sealEnvelope = Effect.fn("ImportSourceStateStore.sealEnvelope")(function* (
				scope: IngestionScope,
				input: typeof AdmittedEnvelope.Type,
			) {
				const plaintext = yield* Schema.encodeEffect(Schema.fromJsonString(AdmittedEnvelope))(
					input,
				);
				const encrypted = yield* (yield* keys.load).encryptWithSubkey(
					encryptionPurpose,
					plaintext,
					scope,
				);
				return yield* captures.prepare({
					scope,
					ordinal: 33,
					state: "sealed",
					checkpoint: null,
					phase: "collection",
					id: "admitted-envelope",
					maxBytes: maximumEnvelopeBytes,
					bytes: new TextEncoder().encode(stableStringify(encrypted)),
					inputFingerprint: yield* (yield* keys.load).fingerprint(input),
				});
			});
			const loadEnvelope = Effect.fn("ImportSourceStateStore.loadEnvelope")(function* (
				scope: IngestionScope,
			) {
				const bytes = yield* captures.read(scope, "admitted-envelope", maximumEnvelopeBytes);
				const envelope = yield* Schema.decodeEffect(Schema.fromJsonString(Ciphertext))(
					new TextDecoder().decode(bytes),
				);
				return yield* Schema.decodeEffect(Schema.fromJsonString(AdmittedEnvelope))(
					yield* (yield* keys.load).decryptWithSubkey(encryptionPurpose, envelope, scope),
				);
			});
			/** What the source handle reads: the admitted source payload, and for an integration run its delivery. */
			const materializePayload = Effect.fn("ImportSourceStateStore.materializePayload")(function* (
				scope: IngestionScope,
			) {
				const { sourcePayload } = yield* load(scope);
				const integration = yield* repository.getIntegrationInput(scope);
				const payload =
					integration === null || integration.lot === null
						? sourcePayload
						: {
								...sourcePayload,
								integrationContext: integration.envelope ? yield* loadEnvelope(scope) : {},
							};
				return yield* payloads.writeTemporary(new TextEncoder().encode(stableStringify(payload)));
			});
			return { load, store, loadEnvelope, sealEnvelope, materializePayload };
		}),
	},
) {
	static readonly layer = Layer.effect(this, this.make).pipe(
		Layer.provide(
			Layer.mergeAll(
				IngestionCaptures.layer,
				IngestionPayloads.layer,
				ImportsRepository.layer,
				PluginConfigEncryptionKey.layer,
			),
		),
	);
}
