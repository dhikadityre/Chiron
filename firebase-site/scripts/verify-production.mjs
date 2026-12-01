import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { assertProductionBuild } from "../src/deploy-guard.js";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const siteDirectory = path.resolve(scriptDirectory, "..");
const outputDirectory = path.join(siteDirectory, "dist");

let buildConfig;
try {
  buildConfig = JSON.parse(
    await readFile(path.join(outputDirectory, "firebase-config.json"), "utf8"),
  );
} catch {
  throw new Error("Firebase Hosting deploy refused: generated Firebase config is missing or invalid.");
}

await access(path.join(outputDirectory, ".generated-by-chiron-private-build"));
assertProductionBuild(buildConfig);
console.log("Production Firebase Hosting build verified.");
