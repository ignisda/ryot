import {
	API_KEY_MAX_EXPIRY_DAYS,
	CreateApiKeyBody,
} from "@ryot-io/contract/modules/account/schemas";
import type { WriteAccess } from "@ryot-io/contract/oauth";
import { useT } from "@ryot-io/i18n/react";
import { kernelMessage } from "@ryot-io/kernel-messages/message";
import { useRyotMutation, useRyotSchedule } from "@ryot-io/plugin-client-sdk/react";
import {
	Button,
	CopyField,
	Dialog,
	DialogFlow,
	Field,
	Notice,
	Select,
	TextField,
} from "@ryot-io/plugin-ui-sdk";
import { Form, useAppForm } from "@ryot-io/plugin-ui-sdk/form";
import { AppIcon } from "@ryot-io/plugin-ui-sdk/icon";
import { Effect, Schema } from "effect";
import { type RefObject, useRef, useState } from "react";

import { useShareAction } from "#/modules/device/share";

import { createApiKeyMutation } from "./service";
import { WriteAccessField } from "./write-access";

const DAY_MS = 86_400_000;

const expiryOptions = [
	{ value: "30", label: kernelMessage("client.access.expiry.days", { count: 30 }) },
	{ value: "90", label: kernelMessage("client.access.expiry.days", { count: 90 }) },
	{ value: "365", label: kernelMessage("client.access.expiry.years", { count: 1 }) },
	{ value: "custom", label: kernelMessage("client.access.expiry.custom") },
	{ value: "never", label: kernelMessage("client.access.expiry.never") },
] as const;

type Created = { readonly key: string; readonly name: string };

type Expiry = {
	readonly customDays: string;
	readonly option: (typeof expiryOptions)[number]["value"];
};

type CreateApiKeyValues = {
	readonly name: string;
	readonly expiry: Expiry;
	readonly writeAccess: WriteAccess;
};

const defaultValues: CreateApiKeyValues = {
	name: "",
	writeAccess: "confirm",
	expiry: { option: "90", customDays: "" },
};

const isExpiryDays = Schema.is(CreateApiKeyBody.fields.expiresInDays);

const expiryDays = ({ option, customDays }: Expiry) => {
	if (option === "never") {
		return null;
	}
	const input = option === "custom" ? customDays : option;
	const days = Number(input);
	return /^\d+$/.test(input) && isExpiryDays(days) ? days : undefined;
};

export function CreateApiKeyDialog(props: {
	readonly onClose: () => void;
	readonly triggerRef: RefObject<null | HTMLButtonElement>;
}) {
	const t = useT();
	const create = useRyotMutation(createApiKeyMutation);
	const nameRef = useRef<HTMLInputElement>(null);
	const [created, setCreated] = useState<null | Created>(null);
	const form = useAppForm({
		defaultValues,
		onSubmit: ({ value }) => {
			const name = value.name.trim();
			const expiresInDays = expiryDays(value.expiry);
			if (expiresInDays === undefined) {
				return undefined;
			}
			return Effect.runPromise(
				create
					.mutateEffect({ name, expiresInDays, writeAccess: value.writeAccess })
					.pipe(
						Effect.match({
							onFailure: () => undefined,
							onSuccess: ({ key }) => setCreated({ key, name }),
						}),
					),
			);
		},
	});

	const invalidExpiry = t(
		kernelMessage("client.access.expiry.invalid", { maximum: API_KEY_MAX_EXPIRY_DAYS }),
	);

	return (
		<DialogFlow initialFocusRef={nameRef} triggerRef={props.triggerRef}>
			{created === null ? (
				<Dialog
					key="create"
					onClose={props.onClose}
					dismissible={!create.isPending}
					closeLabel={t(kernelMessage("common.action.close"))}
					title={t(kernelMessage("client.access.create.title"))}
					description={t(kernelMessage("client.access.create.description"))}
					footer={
						<>
							<Button variant="ghost" onClick={props.onClose} disabled={create.isPending}>
								{t(kernelMessage("common.action.cancel"))}
							</Button>
							<form.SubmitButton>
								{t(kernelMessage("client.access.create.submit"))}
							</form.SubmitButton>
						</>
					}
				>
					<Form
						form={form}
						className="grid gap-5"
						label={t(kernelMessage("client.access.create.title"))}
					>
						<form.Field
							name="name"
							validators={[
								{
									triggers: ["change", "blur"],
									run: ({ value }) =>
										value.trim() === ""
											? t(kernelMessage("client.access.create.name-required"))
											: undefined,
								},
							]}
						>
							{(field) => (
								<field.TextField
									ref={nameRef}
									autoComplete="off"
									label={t(kernelMessage("client.access.create.name-label"))}
									placeholder={t(kernelMessage("client.access.create.name-placeholder"))}
								/>
							)}
						</form.Field>
						<form.Field name="writeAccess">
							{(field) => (
								<WriteAccessField
									value={field.value}
									disabled={create.isPending}
									onChange={field.handleChange}
								/>
							)}
						</form.Field>
						<form.Field
							name="expiry"
							validators={[
								{
									triggers: ["change", "blur"],
									run: ({ value }) => (expiryDays(value) === undefined ? invalidExpiry : undefined),
								},
							]}
						>
							{(field) => (
								<ExpiryField
									value={field.value}
									onBlur={field.handleBlur}
									onChange={field.handleChange}
									error={field.errors[0]?.message}
								/>
							)}
						</form.Field>
						{create.error !== null ? (
							<Notice tone="danger">{t(kernelMessage("client.access.create.failed"))}</Notice>
						) : null}
					</Form>
				</Dialog>
			) : (
				<Dialog
					key="saved"
					onClose={props.onClose}
					closeLabel={t(kernelMessage("common.action.close"))}
					title={t(kernelMessage("client.access.create.saved-title"))}
					description={t(kernelMessage("client.access.create.saved-description"))}
					footer={<Button onClick={props.onClose}>{t(kernelMessage("common.action.done"))}</Button>}
				>
					<RevealedKey created={created} />
				</Dialog>
			)}
		</DialogFlow>
	);
}

function RevealedKey(props: { readonly created: Created }) {
	const t = useT();
	const shareAction = useShareAction();
	return (
		<div className="grid gap-4">
			<CopyField
				multiline
				value={props.created.key}
				label={props.created.name}
				action={shareAction({ text: props.created.key })}
			/>
			<div className="grid gap-1.5">
				<span className="text-label font-medium text-text">
					{t(kernelMessage("client.access.create.usage-title"))}
				</span>
				<p className="text-label text-text-muted">
					{t(kernelMessage("client.access.create.usage-detail"))}
				</p>
				<code className="rounded-md bg-surface-2 px-3 py-2 font-mono text-label text-text">
					{t(kernelMessage("client.access.create.usage-header"))}
				</code>
			</div>
			<Notice tone="warning" icon={<AppIcon name="lock" />}>
				{t(kernelMessage("client.access.create.leak-warning"))}
			</Notice>
		</div>
	);
}

function ExpiryField(props: {
	readonly value: Expiry;
	readonly onBlur: () => void;
	readonly error: string | undefined;
	readonly onChange: (value: Expiry) => void;
}) {
	const t = useT();
	const schedule = useRyotSchedule();
	const expiryLabel = t(kernelMessage("client.access.create.expiration"));
	const { option, customDays } = props.value;
	const days = expiryDays(props.value);
	return (
		<div className="grid gap-1.5">
			<div className="grid auto-cols-fr grid-flow-col gap-3">
				<Field label={expiryLabel}>
					{({ id }) => (
						<Select
							id={id}
							value={option}
							label={expiryLabel}
							onChange={(next) => props.onChange({ customDays, option: next })}
							choices={expiryOptions.map(({ value, label }) => ({ value, label: t(label) }))}
						/>
					)}
				</Field>
				{option === "custom" && (
					<Field error={props.error} label={t(kernelMessage("client.access.expiry.custom-days"))}>
						{(control) => (
							<TextField
								{...control}
								value={customDays}
								inputMode="numeric"
								onBlur={props.onBlur}
								className="min-w-0 w-full"
								onChange={(event) =>
									props.onChange({ option, customDays: event.currentTarget.value })
								}
								placeholder={t(
									kernelMessage("client.access.expiry.range", { maximum: API_KEY_MAX_EXPIRY_DAYS }),
								)}
							/>
						)}
					</Field>
				)}
			</div>
			{days !== undefined && (
				<p className="text-label text-text-muted">
					{t(
						days === null
							? kernelMessage("client.access.create.expiry-never-hint")
							: kernelMessage("client.access.create.expiry-date-hint", {
									date: new Date(schedule.now() + days * DAY_MS),
								}),
					)}
				</p>
			)}
		</div>
	);
}
