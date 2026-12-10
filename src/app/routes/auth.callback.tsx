import { createFileRoute } from "@tanstack/react-router";
import { finishSignIn } from "../server/fns";

export const Route = createFileRoute("/auth/callback")({
  validateSearch: (s: Record<string, unknown>) => ({ code: typeof s.code === "string" ? s.code : "" }),
  loaderDeps: ({ search }) => ({ code: search.code }),
  loader: ({ deps }) => finishSignIn({ data: { code: deps.code } }),
  component: () => null,
});
