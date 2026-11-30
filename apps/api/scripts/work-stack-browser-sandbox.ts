// Local process executor for the isolated Work Stack browser fixture.
import { createSandboxServer } from "../../skill-sandbox/src/server";
const port = Number(process.env.WORK_STACK_BROWSER_SANDBOX_PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535 || !process.env.WORKSPACEX_ISOLATION_ID) {
  throw new Error("Start with the Work Stack browser isolation wrapper");
}
createSandboxServer().listen(port, "127.0.0.1");
