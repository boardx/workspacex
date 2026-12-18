import { redirect } from "next/navigation";

export default function RegisterRedirectPage(): never {
  redirect("/auth/register");
}
