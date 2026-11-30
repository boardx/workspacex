/** Isolated D040 S158 2.0.0 adapter fixture. The candidate package remains immutable. */
import validationPackage from "./recompute.cjs";
import { pathToFileURL } from "node:url";

export function run(request) {
  return validationPackage.recompute(request);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  process.stdout.write(JSON.stringify(run(JSON.parse(Buffer.concat(chunks).toString("utf8")))));
}
