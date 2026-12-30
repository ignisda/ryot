import { Text } from "react-email";

import Layout from "../layout";
import ProKey from "../pro-key";

type ProKeyRegeneratedEmailProps = { proKey: string };

const subject = "Your new Ryot Pro key";

const ProKeyRegeneratedEmail = (props: ProKeyRegeneratedEmailProps) => (
	<Layout
		lang="en"
		dir="ltr"
		headingText={subject}
		previewText="Your previous key no longer works."
	>
		<Text>Your previous key no longer works.</Text>
		<ProKey proKey={props.proKey} />
	</Layout>
);

ProKeyRegeneratedEmail.subject = subject;

export default ProKeyRegeneratedEmail;
