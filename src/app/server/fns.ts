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
export const createPlacementsBatch = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.createPlacementsBatch(data));
export const quickStart = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.quickStart(data));
export const createPlacement = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.createPlacement(data));
export const getLeads = createServerFn({ method: "GET" }).validator(raw).handler(({ data }) => impl.getLeads(data));
export const deleteLead = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.deleteLead(data));
export const saveDestination = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.saveDestination(data));
export const createMoment = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.createMoment(data));
export const getMoment = createServerFn({ method: "GET" }).validator(raw).handler(({ data }) => impl.getMoment(data));
export const saveMoment = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.saveMoment(data));
export const publishMoment = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.publishMoment(data));
export const previewMoment = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.previewMoment(data));
export const suggestEntry = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.suggestEntry(data));
export const getReview = createServerFn({ method: "GET" }).handler(() => impl.getReview());
export const reviewEntry = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.reviewEntry(data));
export const switchAccount = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.switchAccount(data));
export const createClient = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.createClient(data));
export const renameWorkspace = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.renameWorkspace(data));
export const getResults = createServerFn({ method: "GET" }).validator(raw).handler(({ data }) => impl.getResults(data));
export const getSharedReport = createServerFn({ method: "GET" }).validator(raw).handler(({ data }) => impl.getSharedReport(data));
export const createReportLink = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.createReportLink(data));
export const deleteReportLink = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.deleteReportLink(data));
export const uploadAirings = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.uploadAirings(data));
export const clearAirings = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.clearAirings(data));
export const getLive = createServerFn({ method: "GET" }).validator(raw).handler(({ data }) => impl.getLive(data));
export const openLive = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.openLive(data));
export const liveCommand = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.liveCommand(data));
export const editEntry = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.editEntry(data));
export const seedDemo = createServerFn({ method: "POST" }).handler(() => impl.seedDemo());
export const createToken = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.createToken(data));
export const revokeToken = createServerFn({ method: "POST" }).validator(raw).handler(({ data }) => impl.revokeToken(data));
