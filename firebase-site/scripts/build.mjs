import { copyFile, lstat, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const siteDirectory = path.resolve(scriptDirectory, "..");
const workspaceDirectory = path.resolve(siteDirectory, "..");
const assetsDirectory = path.join(workspaceDirectory, ".assets");
const outputDirectory = path.join(siteDirectory, "dist");
const arguments_ = process.argv.slice(2);
const useEmulators = arguments_.includes("--emulator");
if (arguments_.some((argument) => argument !== "--emulator") || arguments_.length > 1) {
  throw new Error("Usage: node scripts/build.mjs [--emulator]");
}

function validateFirebaseConfig(config) {
  for (const key of ["apiKey", "authDomain", "projectId", "appId"]) {
    if (typeof config?.[key] !== "string" || config[key].trim() === "") {
      throw new Error(`Firebase public config is missing ${key}`);
    }
  }
}

let firebaseConfig;
if (useEmulators) {
  firebaseConfig = {
    apiKey: "demo-api-key",
    authDomain: "demo-chiron-protected.firebaseapp.com",
    projectId: "demo-chiron-protected",
    appId: "1:123456789:web:demo",
  };
} else {
  const configPath = path.join(siteDirectory, "firebase-config.json");
  try {
    firebaseConfig = JSON.parse(await readFile(configPath, "utf8"));
  } catch {
    throw new Error(
      "Missing firebase-site/firebase-config.json. Create the Firebase web app after account authorization; its web config is public, not a server secret.",
    );
  }
  validateFirebaseConfig(firebaseConfig);
  if (firebaseConfig.projectId.startsWith("demo-") || firebaseConfig.useEmulators === true) {
    throw new Error("Production build refuses demo/emulator Firebase configuration");
  }
}
if (useEmulators) {
  validateFirebaseConfig(firebaseConfig);
}

const connectSources = [
  "'self'",
  "https://identitytoolkit.googleapis.com",
  "https://securetoken.googleapis.com",
  "https://firestore.googleapis.com",
  "https://firebaseinstallations.googleapis.com",
];
if (useEmulators) {
  connectSources.push(
    "http://localhost:9099",
    "http://127.0.0.1:9099",
    "http://localhost:8080",
    "http://127.0.0.1:8080",
  );
}
const assetOrigins = useEmulators
  ? ["http://127.0.0.1:5173", "http://localhost:5173"]
  : [
      `https://${firebaseConfig.projectId}.web.app`,
      `https://${firebaseConfig.projectId}.firebaseapp.com`,
    ];
const assetSources = [...new Set(["'self'", ...assetOrigins])].join(" ");
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src ${assetSources} 'unsafe-inline'`,
  `style-src ${assetSources} 'unsafe-inline'`,
  `img-src ${assetSources} data:`,
  `font-src ${assetSources} data:`,
  `connect-src ${connectSources.join(" ")}`,
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const existingOutput = await lstat(outputDirectory).catch(() => null);
const outputMarker = path.join(outputDirectory, ".generated-by-chiron-private-build");
if (
  existingOutput &&
  (!existingOutput.isDirectory() ||
    existingOutput.isSymbolicLink() ||
    (await readFile(outputMarker, "utf8").catch(() => "")) !== "chiron-private-reader")
) {
  throw new Error("Refusing to replace firebase-site/dist without its generated-output marker");
}
await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
await writeFile(outputMarker, "chiron-private-reader");

const htmlTemplate = await readFile(path.join(siteDirectory, "src", "index.html"), "utf8");
if (!htmlTemplate.includes("__APP_CSP__")) {
  throw new Error("App HTML is missing its CSP build token");
}
await writeFile(
  path.join(outputDirectory, "index.html"),
  htmlTemplate.replace("__APP_CSP__", contentSecurityPolicy),
);
await copyFile(path.join(siteDirectory, "src", "app.css"), path.join(outputDirectory, "app.css"));
await writeFile(
  path.join(outputDirectory, "firebase-config.json"),
  JSON.stringify({ firebaseConfig, useEmulators }, null, 2) + "\n",
);

await build({
  entryPoints: [path.join(siteDirectory, "src", "main.js")],
  outfile: path.join(outputDirectory, "main.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  sourcemap: false,
  legalComments: "none",
});

async function copyAsset(source, destination, allowedRoot) {
  const resolvedSource = await realpath(source);
  const resolvedRoot = await realpath(allowedRoot);
  if (resolvedSource !== resolvedRoot && !resolvedSource.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error(`Asset escapes approved source root: ${path.basename(source)}`);
  }
  await mkdir(path.dirname(destination), { recursive: true });
  await copyFile(resolvedSource, destination);
}

const browserAssets = [
  "style.css",
  "chiron-annotations.js",
  "chiron-page-markers.js",
  "chiron-reader.js",
];
for (const name of browserAssets) {
  await copyAsset(
    path.join(assetsDirectory, name),
    path.join(outputDirectory, "assets", name),
    assetsDirectory,
  );
}
await copyFile(
  path.join(siteDirectory, "src", "chiron-client.js"),
  path.join(outputDirectory, "assets", "chiron-client.js"),
);

const packageDirectory = path.join(siteDirectory, "node_modules");
const prismDirectory = path.join(packageDirectory, "prismjs");
const prismOutput = path.join(outputDirectory, "assets", "prism");
await mkdir(prismOutput, { recursive: true });
await build({
  entryPoints: [path.join(prismDirectory, "prism.js")],
  outfile: path.join(prismOutput, "prism.min.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2020",
  minify: true,
  sourcemap: false,
  legalComments: "none",
});
await copyAsset(
  path.join(prismDirectory, "themes", "prism-tomorrow.min.css"),
  path.join(prismOutput, "themes", "prism-tomorrow.min.css"),
  prismDirectory,
);

const prismComponents = JSON.parse(
  await readFile(path.join(prismDirectory, "components.json"), "utf8"),
).languages;
const requiredLanguages = new Set(["swift", "dart", "json", "yaml"]);
const includeDependencies = (name) => {
  const component = prismComponents[name];
  if (!component) {
    throw new Error(`Unknown Prism language component: ${name}`);
  }
  const requirements = component.require
    ? Array.isArray(component.require)
      ? component.require
      : [component.require]
    : [];
  for (const dependency of requirements) {
    if (!requiredLanguages.has(dependency)) {
      requiredLanguages.add(dependency);
      includeDependencies(dependency);
    }
  }
};
for (const language of [...requiredLanguages]) {
  includeDependencies(language);
}
for (const language of requiredLanguages) {
  await copyAsset(
    path.join(prismDirectory, "components", `prism-${language}.min.js`),
    path.join(prismOutput, "components", `prism-${language}.min.js`),
    prismDirectory,
  );
}

await copyAsset(
  path.join(packageDirectory, "mermaid", "dist", "mermaid.min.js"),
  path.join(outputDirectory, "assets", "mermaid", "mermaid.min.js"),
  packageDirectory,
);

console.log(
  `Built ${useEmulators ? "emulator" : "production"} shell at firebase-site/dist (public assets only).`,
);
