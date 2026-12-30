import { redirect } from "next/navigation";
import { expect, it, vi } from "vitest";
import RegisterRedirectPage from "@/app/register/page";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

it.each<[Record<string, string | string[]>, string]>([
  [{}, "/auth/register"],
  [{ claim: "1" }, "/auth/register?claim=1"],
  [{ claim: "1", next: "/billing", guest: "1", email: "ignored@example.com" }, "/auth/register?claim=1"],
  [{ next: "https://example.org", redirect: "/home" }, "/auth/register"],
  [{ claim: "" }, "/auth/register"],
  [{ claim: "true" }, "/auth/register"],
  [{ claim: "01" }, "/auth/register"],
  [{ claim: "1&next=/billing" }, "/auth/register"],
  [{ claim: ["1", "1"] }, "/auth/register"],
  [{ claim: ["1", "0"] }, "/auth/register"],
  [{ claim: ["0", "1"] }, "/auth/register"],
])("redirects /register with %j to %s", (searchParams, destination) => {
  vi.mocked(redirect).mockClear();
  RegisterRedirectPage({ searchParams });
  expect(redirect).toHaveBeenCalledOnce();
  expect(redirect).toHaveBeenCalledWith(destination);
});
