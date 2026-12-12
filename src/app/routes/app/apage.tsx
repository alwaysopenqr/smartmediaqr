import { createFileRoute, Link } from "@tanstack/react-router";
import { PageEditor } from "../../components/page-editor";
import { getCampaigns } from "../../server/fns";

export const Route = createFileRoute("/app/apage")({ loader: () => getCampaigns(), component: DefaultPageEditor });

function DefaultPageEditor() {
  const { account, role } = Route.useLoaderData();
  const d = account.default_destination;
  return (
    <PageEditor scope="account" saved={d?.kind === "page" ? d.page : undefined} accountName={account.name} canEdit={role !== "viewer"}
      crumbs={[{ label: "Campaigns", to: "/app" }, { label: "Default page" }]}
      title="Your account's default page" caption="A code opens this when neither it nor its campaign has a destination."
      back={<Link to="/app" className="underline underline-offset-4 hover:text-white">Back to campaigns</Link>} />
  );
}
