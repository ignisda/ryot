import { Link, Text } from "react-email";

const proKeyGuideLink = "https://docs.ryot.io/self-hosting/pro-key.html#activate-pro";

const ProKey = (props: { proKey: string }) => (
	<>
		<Text>
			Copy the whole key, including <strong>ryot_pro_</strong> at the start:
		</Text>
		<Text className="rounded-md border border-solid border-line bg-page p-4 font-mono break-all">
			{props.proKey}
		</Text>
		<Text>
			Activate it using the{" "}
			<Link href={proKeyGuideLink} className="text-link underline">
				Pro key guide
			</Link>
			.
		</Text>
	</>
);

export default ProKey;
