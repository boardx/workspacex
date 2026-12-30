import { meetingDigits } from "@repo/contracts/workspace-messaging";

export function meetingCode(id: string): string {
  const digits = meetingDigits(id);
  return [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6)].join(" ");
}
