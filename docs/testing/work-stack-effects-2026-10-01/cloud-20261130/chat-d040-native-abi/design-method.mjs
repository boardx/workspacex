/** Isolated D040 S162 1.0.1 adapter fixture. The candidate package remains immutable. */
import designPackage from "./design.cjs";
import { pathToFileURL } from "node:url";

export function run(request) {
  return designPackage.design(request);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  process.stdout.write(JSON.stringify(run(JSON.parse(Buffer.concat(chunks).toString("utf8")))));
}
