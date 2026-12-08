import { readDeploymentEdition } from "../deployment/edition";

type Environment = Readonly<Record<string, string | undefined>>;

function isLoopbackEndpoint(value: string | undefined, protocol: "http:" | "ws:"): boolean {
  if (!value || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === protocol && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
    && !url.username && !url.password;
}

/** Desktop Ollama calls retain usage receipts, without reserving or settling a hosted wallet. */
export function isDesktopOllamaCompute(provider: string, env: Environment = process.env): boolean {
  if (provider !== "ollama" || env.KERNEL_MODEL_PROVIDER !== "ollama" || readDeploymentEdition(env) !== "local") {
    return false;
  }
  return isLoopbackEndpoint(env.KERNEL_MODEL_BASE_URL, "http:");
}

/** Recognize native ASR only when the server selected its own desktop loopback gateway. */
export function isDesktopLocalCompute(
  provider: string,
  purpose: string | null | undefined,
  env: Environment = process.env,
): boolean {
  return isDesktopOllamaCompute(provider, env)
    || (purpose === "native-asr" && provider === "local-gateway"
      && env.KERNEL_ASR_PROVIDER === provider && readDeploymentEdition(env) === "local"
      && isLoopbackEndpoint(env.KERNEL_ASR_BASE_URL, "ws:"));
}
