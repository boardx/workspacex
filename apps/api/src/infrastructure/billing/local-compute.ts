import { readDeploymentEdition } from "../deployment/edition";

type Environment = Readonly<Record<string, string | undefined>>;

/** Desktop Ollama calls retain usage receipts, without reserving or settling a hosted wallet. */
export function isDesktopOllamaCompute(provider: string, env: Environment = process.env): boolean {
  if (provider !== "ollama" || env.KERNEL_MODEL_PROVIDER !== "ollama" || readDeploymentEdition(env) !== "local") {
    return false;
  }
  try {
    const url = new URL(env.KERNEL_MODEL_BASE_URL ?? "");
    return url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
      && !url.username && !url.password;
  } catch {
    return false;
  }
}
