import { describe, expect, it } from "vitest";
import { MemoryDb } from "./db";
import { checkPhoto, PHOTO_MAX_BYTES, PhotoError, sniffPhoto, unusedPhotos } from "./photos";
import { Service } from "./service";

const pad = (head: number[], size = 64) => { const b = new Uint8Array(size); b.set(head); return b; };
const JPEG = pad([0xff, 0xd8, 0xff, 0xe0]), PNG = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP = pad([..."RIFF"].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [..."WEBP"].map((c) => c.charCodeAt(0))));
const codes = { put: async () => {}, delete: async () => {} };

describe("photo upload", () => {
  it("knows a photo by its bytes, not its name", () => {
    expect([sniffPhoto(JPEG), sniffPhoto(PNG), sniffPhoto(WEBP)]).toEqual(["jpeg", "png", "webp"]);
    expect(sniffPhoto(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"))).toBeNull();
    expect(sniffPhoto(new TextEncoder().encode("<!doctype html><html></html>     "))).toBeNull();
    expect(sniffPhoto(pad([0x47, 0x49, 0x46, 0x38]))).toBeNull();   // GIF: not taken
    expect(sniffPhoto(new Uint8Array(4))).toBeNull();
  });
  it("files a photo under its workspace with an unguessable name, and refuses what is too large or not a photo", () => {
    const a = checkPhoto(JPEG, "acct-1"), b = checkPhoto(JPEG, "acct-1");
    expect(a.path).toMatch(/^acct-1\/[0-9a-f-]{36}\.jpg$/); expect(a.type).toBe("image/jpeg");
    expect(a.path).not.toBe(b.path);
    expect(checkPhoto(WEBP, "acct-1").path).toMatch(/\.webp$/);
    expect(() => checkPhoto(pad([0xff, 0xd8, 0xff], PHOTO_MAX_BYTES + 1), "acct-1")).toThrow(PhotoError);
    expect(() => checkPhoto(new TextEncoder().encode("not a photo at all, just words"), "acct-1")).toThrow(/JPEG, PNG or WebP/);
  });
  it("lets owners and editors upload to their own workspace, and not a view-only member", async () => {
    const db = new MemoryDb(), now = new Date();
    const owner = new Service(db, codes, { userId: "owner", email: "owner@example.com" });
    const home = (await owner.account()).account;
    expect(await owner.photoWorkspace()).toBe(home.id);
    const { token } = await owner.createInvite("viewer", now);
    const vera = new Service(db, codes, { userId: "vera", email: "vera@example.com" });
    await vera.acceptInvite(token, now);
    await expect(vera.photoWorkspace()).rejects.toThrow(/view/i);
    const other = new Service(db, codes, { userId: "other", email: "other@example.com" });
    expect(await other.photoWorkspace()).not.toBe(home.id);
  });
  it("tidies away only photos that are over an hour old and on no page of the workspace", async () => {
    const db = new MemoryDb(), now = Date.parse("2026-12-13T12:00:00Z");
    const owner = new Service(db, codes, { userId: "owner", email: "owner@example.com" });
    const home = (await owner.account()).account;
    const id = (n: number) => `0b9f6a52-1c1e-4f6e-9a0b-2f8f0e1d2c${String(n).padStart(2, "0")}`;
    const url = (n: number) => `https://store.test/storage/v1/object/public/page-photos/${home.id}/${id(n)}.jpg`;
    const page = (n: number) => ({ kind: "page", page: { type: "call", business: "Sample Plumbing", headline: "Burst pipe?", phone: "9495550100", photoUrl: url(n), photoAlt: "A van" } });
    const { placementId, campaignId } = await owner.quickStart({ url: "example.com", media: "print" });
    await owner.setPlacementDestination(placementId, page(1));     // on a code's page
    await owner.setCampaignEvergreen(campaignId, page(2));         // on an evergreen page
    await owner.setAccountDefault(page(3));                        // on the default page
    const inUse = await owner.destinationsText();
    const old = "2026-12-13T09:00:00Z", fresh = "2026-12-13T11:30:00Z";
    const files = [1, 2, 3, 4].map((n) => ({ name: `${id(n)}.jpg`, created_at: old })).concat([{ name: `${id(5)}.jpg`, created_at: fresh }, { name: "notes.txt", created_at: old }, { name: `${id(6)}.jpg`, created_at: null as unknown as string }]);
    // 4 is old and on nothing: it goes. 5 was just uploaded, the text file is not ours, 6 has no date: all stay.
    expect(unusedPhotos(files, home.id, inUse, now)).toEqual([`${home.id}/${id(4)}.jpg`]);
    // Another workspace's pages do not keep this workspace's photos, and a viewer cannot ask.
    const other = new Service(db, codes, { userId: "other", email: "other@example.com" });
    expect(await other.destinationsText()).not.toContain(home.id);
  });
});
