import { createServerFn } from "@tanstack/react-start";
import * as impl from "./impl";

// The client imports these. Each body runs only on the server; everything
// server-only (database, cookies, Worker bindings) stays in impl.ts.
export type { Result } from "./impl";
const raw = (d: unknown) => d;

export const getHome = createServerFn({ method: "GET" }).handler(() => impl.getHome());
export const sendMagicLink = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.sendMagicLink(data));
export const googleSignInUrl = createServerFn({ method: "POST" }).handler(() => impl.googleSignInUrl());
export const finishSignIn = createServerFn({ method: "GET" }).validator(raw).handler(({ data }) => impl.finishSignIn(data));
export const signOut = createServerFn({ method: "POST" }).handler(() => impl.signOut());
export const getCampaigns = createServerFn({ method: "GET" }).handler(() => impl.getCampaigns());
export const getCampaign = createServerFn({ method: "GET" }).validator(raw).handler(({ data }) => impl.getCampaign(data));
export const getPlacement = createServerFn({ method: "GET" }).validator(raw).handler(({ data }) => impl.getPlacement(data));
export const createCampaign = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.createCampaign(data));
export const createPlacement = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.createPlacement(data));
export const saveDestination = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.saveDestination(data));
