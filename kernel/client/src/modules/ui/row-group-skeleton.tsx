import type { Text } from "@ryot-io/i18n/text";
import { RowGroup, Skeleton } from "@ryot-io/plugin-ui-sdk";

/** Holds the place of a `RowGroup` while its rows load. */
export function RowGroupSkeleton(props: {
	readonly label: Text;
	readonly rows?: number;
	readonly leading?: boolean;
}) {
	return (
		<RowGroup role="status" aria-busy="true" aria-label={props.label}>
			{Array.from({ length: props.rows ?? 1 }, (_, index) => (
				<div key={index} className="flex min-h-14 items-center gap-3 px-4 py-3">
					{props.leading === true && <Skeleton className="size-10 shrink-0 rounded-lg" />}
					<div className="grid flex-1 gap-2">
						<Skeleton className="h-4 w-32" />
						<Skeleton className="h-3 w-56 max-w-full" />
					</div>
				</div>
			))}
		</RowGroup>
	);
}
