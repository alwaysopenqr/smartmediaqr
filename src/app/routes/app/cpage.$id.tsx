import { createFileRoute, Link } from "@tanstack/react-router";
import { PageEditor } from "../../components/page-editor";
import { getCampaign } from "../../server/fns";

export const Route = createFileRoute("/app/cpage/$id")({ loader: ({ params }) => getCampaign({ data: { id: params.id } }), component: EvergreenPageEditor });

function EvergreenPageEditor() {
  const { account, campaign, role } = Route.useLoaderData();
  const d = campaign.evergreen_destination;
  return (
    <PageEditor scope="campaign" id={campaign.id} saved={d?.kind === "page" ? d.page : undefined} accountName={account.name} canEdit={role !== "viewer"}
      crumbs={[{ label: "Campaigns", to: "/app" }, { label: campaign.name, to: "/app/c/$id", params: { id: campaign.id } }, { label: "Evergreen page" }]}
      title="This campaign's evergreen page" caption={`Every code in ${campaign.name} without its own destination opens this.`}
      back={<Link to="/app/c/$id" params={{ id: campaign.id }} className="underline underline-offset-4 hover:text-white">Back to the campaign</Link>} />
  );
}
