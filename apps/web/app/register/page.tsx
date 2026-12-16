import { redirect } from "next/navigation";

export default function RegisterRedirectPage({
  searchParams,
}: {
  searchParams?: Record<string, string | string[] | undefined>;
}): never {
  const params = new URLSearchParams();
  if (searchParams) {
    for (const [key, val] of Object.entries(searchParams)) {
      if (typeof val === "string") {
        params.set(key, val);
      } else if (Array.isArray(val)) {
        for (const item of val) params.append(key, item);
      }
    }
  }
  const suffix = params.toString();
  redirect(suffix ? `/auth/register?${suffix}` : "/auth/register");
}
