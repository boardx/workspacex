/** Match the desktop gateway's reserved local credentials. They never identify a cloud session. */
export function isLocalAccountToken(token: string): boolean {
  const value = token.trim();
  return value === "guest-local-offline" || value === "preview-token" || value.startsWith("local-");
}
