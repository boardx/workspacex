import { redirect } from "next/navigation";

export default function OrganizationBrainRedirectPage(): never {
  redirect("/brain?tab=organization");
}
