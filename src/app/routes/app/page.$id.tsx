import { createFileRoute, Link } from "@tanstack/react-router";
import { PageEditor } from "../../components/page-editor";
import { getPlacement } from "../../server/fns";

export const Route = createFileRoute("/app/page/$id")({ loader: ({ params }) => getPlacement({ data: { id: params.id } }), component: PlacementPageEditor });

function PlacementPageEditor() {
  const { account, campaign, placement, role, scanUrl } = Route.useLoaderData();
  return (
    <PageEditor scope="placement" id={placement.id} saved={placement.destination?.kind === "page" ? placement.destination.page : undefined} accountName={account.name} canEdit={role !== "viewer"}
      crumbs={[{ label: "Campaigns", to: "/app" }, { label: campaign.name, to: "/app/c/$id", params: { id: campaign.id } }, { label: placement.name, to: "/app/p/$id", params: { id: placement.id } }, { label: "Page" }]}
      title="The page this code opens" caption={scanUrl}
      back={<Link to="/app/p/$id" params={{ id: placement.id }} className="underline underline-offset-4 hover:text-white">Back to the code</Link>} />
  );
}
