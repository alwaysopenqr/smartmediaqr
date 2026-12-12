import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { SignInForm } from "../components/sign-in";
import { ErrorLine, useAction } from "../components/ui";
import { acceptInvite, getInvite } from "../server/fns";

/** An invitation link. It names the workspace and the role; joining takes one tap once signed in. */
export const Route = createFileRoute("/join/$token")({
  loader: ({ params }) => getInvite({ data: { token: params.token } }),
  // The address is the permission: keep it out of referrers and search engines.
  head: () => ({ meta: [{ title: "Invitation · SmartMediaQR" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" }] }),
  notFoundComponent: () => <Closed title="This invitation link is no longer on" />,
  component: Join,
});

function Closed({ title }: { title: string }) {
  return (
    <main className="mx-auto max-w-xl px-5 py-24 text-center">
      <h1 className="text-[26px] font-semibold tracking-tight">{title}</h1>
      <p className="mt-3 text-[15px] text-mute">Ask the person who sent it for a new one.</p>
    </main>
  );
}

const CAN = { editor: "You will be able to make and change codes, pages and campaigns.", viewer: "You will be able to see codes and results, and change nothing." } as const;

function Join() {
  const { invite, signedIn, email, database, google } = Route.useLoaderData();
  const { token } = Route.useParams();
  const accept = useServerFn(acceptInvite);
  const action = useAction<null>();
  const navigate = useNavigate();
  if (invite.state === "expired") return <Closed title="This invitation has expired" />;
  if (invite.state === "used" && !signedIn) return <Closed title="This invitation was already used" />;
  return (
    <main className="mx-auto max-w-xl px-5 py-16">
      <p className="eyebrow">Invitation</p>
      <h1 className="mt-3 text-[30px] font-semibold leading-tight tracking-tight">Join {invite.workspace} on SmartMediaQR</h1>
      <p className="mt-3 text-[16px] leading-relaxed text-mute">{CAN[invite.role]}</p>
      <section className="panel mt-8 p-6">
        {signedIn ? (
          <>
            <p className="text-[15px] text-mute">Signed in as <span className="text-white">{email}</span>.</p>
            <button id="join-accept" className="btn mt-4 w-full" disabled={action.busy} onClick={() => action.run(() => accept({ data: { token } }), () => navigate({ to: "/app" }))}>{action.busy ? "Joining…" : `Join ${invite.workspace}`}</button>
            <ErrorLine error={action.error} />
          </>
        ) : (
          <>
            <h2 className="text-[20px] font-semibold">Sign in to join</h2>
            <SignInForm database={database} google={google} />
          </>
        )}
      </section>
    </main>
  );
}
