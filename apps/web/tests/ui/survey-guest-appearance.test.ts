// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  SurveyRuntimeSchema,
  type SurveyAppearance,
  type SurveyDraftInput,
  type SurveyRuntime,
} from "@repo/contracts/survey-runtime";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { GUEST_LOCAL_OFFLINE_TOKEN, GUEST_SURVEYS_STORAGE_KEY } from "@/lib/guest-workspace-store";
import { guestAwareSurveyRequest as request } from "@/lib/survey-guest-runtime";
import { surveyRuntimeMessages } from "@/lib/survey/runtime-error-copy";
import { surveyRequest, SurveySystemError } from "@/lib/survey/runtime-client";

vi.mock("@/lib/survey/runtime-client", async original => ({
  ...await original<typeof import("@/lib/survey/runtime-client")>(),
  surveyRequest: vi.fn(),
}));

const branded: SurveyAppearance = {
  theme: "team",
  plain: false,
  logo: {
    src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    position: "right",
    height: 36,
    backing: true,
  },
};
const plain: SurveyAppearance = { theme: "minimal", plain: true };
const draft: SurveyDraftInput = {
  title: "团队调研",
  questions: [{ id: "q1", type: "short", title: "建议", required: true, order: 1, chapterId: "c", options: [] }],
  template: { id: "tpl", title: "调研报告", sections: [] },
};

beforeEach(() => {
  localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, GUEST_LOCAL_OFFLINE_TOKEN);
  vi.mocked(surveyRequest).mockRejectedValue(new SurveySystemError(surveyRuntimeMessages.network));
});

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  localStorage.removeItem(GUEST_SURVEYS_STORAGE_KEY);
  localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
});

function create(appearance?: SurveyAppearance) {
  return request("/surveys", { method: "POST", body: { ...draft, appearance } }, SurveyRuntimeSchema);
}

function saveSource(item: SurveyRuntime, appearance?: SurveyAppearance) {
  const { design, publication, reportTemplate } = item.source!.documents;
  return request(`/surveys/${item.id}/source`, {
    method: "PUT",
    body: {
      expectedVersion: item.version,
      ...(appearance ? { appearance } : {}),
      documents: {
        design: design.markdown,
        publication: publication.markdown,
        reportTemplate: reportTemplate.markdown,
      },
    },
  }, SurveyRuntimeSchema);
}

function publish(item: SurveyRuntime) {
  return request(`/surveys/${item.id}/publish`, {
    method: "POST", body: { expectedVersion: item.version },
  }, SurveyRuntimeSchema);
}

it("persists guest appearance independently of Markdown across save, reload, session change and logo removal", async () => {
  const first = await create(branded);
  expect(first.appearance).toEqual(branded);
  expect(JSON.stringify(first.source)).not.toContain("data:image/");
  const retained = await saveSource(first);
  localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "signed-in");
  const loaded = await request(`/surveys/${first.id}`, {}, SurveyRuntimeSchema);
  expect(loaded.appearance).toEqual(branded);
  expect(loaded.version).toBe(retained.version);
  const updated = await saveSource(loaded, plain);
  expect(updated.appearance).toEqual(plain);
  expect(updated.source!.contentHash).toBe(first.source!.contentHash);
  expect(localStorage.getItem(GUEST_SURVEYS_STORAGE_KEY)).not.toContain("data:image/");
  expect(surveyRequest).toHaveBeenCalledTimes(1);
});

it("withdraws a changed appearance from ready status and locks it at publication", async () => {
  const first = await create();
  const url = `/surveys/${first.id}`;
  const ready = await request(url + "/prepare", {
    method: "POST", body: { expectedVersion: first.version },
  }, SurveyRuntimeSchema);
  const updated = await request(url, {
    method: "PUT", body: { expectedVersion: ready.version, appearance: branded },
  }, SurveyRuntimeSchema);
  expect(updated.status).toBe("draft");
  const published = await publish(updated);
  expect(published.publication?.appearance).toEqual(branded);
  expect(published.collectionBatches?.[0]?.appearance).toEqual(branded);
  expect(JSON.stringify(published.publication?.sourceSnapshot)).not.toContain("data:image/");
  await expect(saveSource(published, plain)).rejects.toThrow(surveyRuntimeMessages.closed);
  await expect(request(url, {
    method: "PUT", body: { expectedVersion: published.version, draft: { ...draft, appearance: plain } },
  })).rejects.toThrow(surveyRuntimeMessages.closed);
  const publicUrl = `/public/surveys/${published.publication!.token}`;
  await expect(request(publicUrl)).resolves.toMatchObject({ appearance: branded });
  // Even if the draft diverges, an existing token resolves its own batch.
  localStorage.setItem(GUEST_SURVEYS_STORAGE_KEY, JSON.stringify([{ ...published, appearance: plain }]));
  await expect(request(publicUrl)).resolves.toMatchObject({ appearance: branded });
});

it("does not leak draft branding onto a legacy guest link without an appearance", async () => {
  const legacy = await publish(await create());
  localStorage.setItem(GUEST_SURVEYS_STORAGE_KEY, JSON.stringify([{ ...legacy, appearance: branded }]));
  const response = await request<{ appearance?: SurveyAppearance }>(`/public/surveys/${legacy.publication!.token}`);
  expect(response.appearance).toBeUndefined();
});

it("allows report saves without changing the published logo, regardless of storage key order", async () => {
  const published = await publish(await create(branded));
  const reordered = { logo: branded.logo, plain: branded.plain, theme: branded.theme };
  localStorage.setItem(GUEST_SURVEYS_STORAGE_KEY, JSON.stringify([{ ...published, appearance: reordered }]));
  const changed = await request(`/surveys/${published.id}`, {
    method: "PUT",
    body: { expectedVersion: published.version, draft: { ...draft, appearance: branded } },
  }, SurveyRuntimeSchema);
  const retained = await request(`/surveys/${published.id}`, {
    method: "PUT", body: { expectedVersion: changed.version, draft },
  }, SurveyRuntimeSchema);
  expect(retained.appearance).toEqual(branded);
  expect(retained.publication?.appearance).toEqual(branded);
});

it("keeps the last saved version if the guest browser cannot store the logo", async () => {
  const first = await create(plain);
  vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
    throw new DOMException("Storage full", "QuotaExceededError");
  });
  await expect(saveSource(first, branded)).rejects.toThrow(surveyRuntimeMessages.localStorage);
  await expect(request(`/surveys/${first.id}`, {}, SurveyRuntimeSchema))
    .resolves.toMatchObject({ version: first.version, appearance: plain });
});
