import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { deleteStudyAudio, readAudio, saveAudio } from "@/components/itv/studio/audio-store";

it("stores independent local recordings and deletes only the selected scope and interview", async () => {
  const save = (scope: string, id: string, person: number, text: string) =>
    saveAudio(scope, id, person, "rec", new Blob([text]));
  await Promise.all([
    save("o1/u1", "itv-1", 0, "first"),
    save("o1/u1", "itv-1", 1, "second"),
    save("o1/u2", "itv-1", 0, "other owner"),
    save("o1/u1", "itv-10", 0, "other study"),
  ]);
  const read = async (scope: string, id: string, person: number) =>
    (await readAudio(scope, id, person, "rec"))?.text();
  expect(await read("o1/u1", "itv-1", 0)).toBe("first");
  expect(await read("o1/u1", "itv-1", 1)).toBe("second");
  expect(await readAudio("o1/u1", "itv-1", 0, "another-recording")).toBeNull();
  await deleteStudyAudio("o1/u1", "itv-1");
  expect(await read("o1/u1", "itv-1", 0)).toBeUndefined();
  expect(await read("o1/u1", "itv-1", 1)).toBeUndefined();
  expect(await read("o1/u2", "itv-1", 0)).toBe("other owner");
  expect(await read("o1/u1", "itv-10", 0)).toBe("other study");
});
