import { redirect } from "next/navigation";

export default function RegisterRedirectPage({ searchParams }: { searchParams: { claim?: string | string[] } }): never {
  // Repeated query keys arrive as arrays. Keep only a single, explicit claim request.
  redirect(searchParams.claim === "1" ? "/auth/register?claim=1" : "/auth/register");
}
