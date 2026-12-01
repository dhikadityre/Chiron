import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.resolve(SCRIPT_DIR, "..");
const HOSTING_DIST = path.join(PROJECT_DIR, "dist");
const MAX_DOCUMENT_BYTES = 1_000_000;
const MAX_BATCH_WRITES = 400;
const MAX_BATCH_BYTES = 8_000_000;
const CONTENT_FIELDS = ["body", "contentType", "id", "route", "title"];

const IMPORT_ACCOUNT_EMAIL = "dhikadityre.dev@gmail.com";

export function createFirebaseCliCredential(firebaseAuth) {
  const account = firebaseAuth
    .getAllAccounts()
    .find(({ user }) => user?.email === IMPORT_ACCOUNT_EMAIL);
  if (!account?.tokens?.refresh_token) {
    throw new Error(`Log in to Firebase CLI as ${IMPORT_ACCOUNT_EMAIL} before importing`);
  }

  return {
    async getAccessToken() {
      const token = await firebaseAuth.getAccessToken(account.tokens.refresh_token, []);
      if (typeof token?.access_token !== "string" || !Number.isFinite(token.expires_in)) {
        throw new Error("Firebase CLI did not return a valid access token");
      }
      return { access_token: token.access_token, expires_in: token.expires_in };
    },
  };
}

function firestoreValue(value) {
  if (typeof value === "string") return { stringValue: value };
  if (isRecord(value)) {
    return {
      mapValue: {
        fields: Object.fromEntries(
          Object.entries(value).map(([key, item]) => [key, firestoreValue(item)]),
        ),
      },
    };
  }
  throw new Error("Firestore import supports string fields and nested maps only");
}

function firestoreWrite(projectId, collection, id, data) {
  return {
    update: {
      name: `projects/${projectId}/databases/(default)/documents/${collection}/${id}`,
      fields: Object.fromEntries(
        Object.entries(data).map(([key, value]) => [key, firestoreValue(value)]),
      ),
    },
  };
}

export function createFirestoreRestClient({ projectId, credential, fetchImpl = fetch }) {
  const endpoint =
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:commit`;
  return {
    async commit(writes) {
      const { access_token: accessToken } = await credential.getAccessToken();
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ writes }),
      });
      if (!response.ok) {
        let status = "";
        try {
          status = (await response.json()).error?.status ?? "";
        } catch {}
        throw new Error(`Firestore commit failed: HTTP ${response.status}${status ? ` ${status}` : ""}`);
      }
      return response.json();
    },
  };
}

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasExactKeys = (value, fields) =>
  isRecord(value) && Object.keys(value).sort().join("\0") === [...fields].sort().join("\0");

function storedContent(document) {
  return {
    route: document.route,
    contentType: document.contentType,
    title: document.title,
    body: document.body,
  };
}

export function parseImportBundle(text) {
  if (typeof text !== "string" || text.length === 0) {
    throw new Error("Import bundle is empty");
  }

  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  if (lines.length < 2 || lines.some((line) => line.length === 0)) {
    throw new Error("Import bundle must contain one manifest and at least one content document");
  }

  let manifest;
  const documents = [];
  const ids = new Set();
  const routes = new Set();

  for (const [index, line] of lines.entries()) {
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      throw new Error(`Invalid JSON on bundle line ${index + 1}`);
    }

    if (index === 0) {
      if (
        !hasExactKeys(record, ["collection", "id", "routes"]) ||
        record.collection !== "courseManifest" ||
        record.id !== "routes" ||
        !isRecord(record.routes) ||
        Object.keys(record.routes).length === 0
      ) {
        throw new Error("First bundle record must be the course route manifest");
      }
      manifest = record;
      continue;
    }

    if (
      !hasExactKeys(record, ["collection", ...CONTENT_FIELDS]) ||
      record.collection !== "courseContent" ||
      typeof record.id !== "string" ||
      record.id.length === 0 ||
      record.id.length > 1_500 ||
      record.id.includes("/") ||
      typeof record.route !== "string" ||
      !record.route.startsWith("/") ||
      record.route.startsWith("//") ||
      record.route.includes("\\") ||
      record.route.includes("?") ||
      record.route.includes("#") ||
      typeof record.title !== "string" ||
      typeof record.body !== "string" ||
      !["text/html", "text/plain"].includes(record.contentType)
    ) {
      throw new Error(`Invalid course content document on bundle line ${index + 1}`);
    }

    const data = storedContent(record);
    if (Buffer.byteLength(JSON.stringify(data), "utf8") > MAX_DOCUMENT_BYTES) {
      throw new Error(`Course content document exceeds the Firestore size limit on bundle line ${index + 1}`);
    }
    if (ids.has(record.id)) throw new Error(`Duplicate Firestore document ID: ${record.id}`);
    if (routes.has(record.route)) throw new Error(`Duplicate course route: ${record.route}`);
    ids.add(record.id);
    routes.add(record.route);
    documents.push({ id: record.id, data });
  }

  const manifestEntries = Object.entries(manifest.routes);
  if (
    manifestEntries.length !== documents.length ||
    manifestEntries.some(([route, id]) =>
      typeof route !== "string" || typeof id !== "string" ||
      documents.find((document) => document.id === id)?.data.route !== route
    )
  ) {
    throw new Error("Route manifest does not exactly match the course documents");
  }

  return { manifest: { routes: manifest.routes }, documents };
}

export async function writeImportBundle(client, bundle, projectId, limits = {}) {
  const maxBatchWrites = limits.maxBatchWrites ?? MAX_BATCH_WRITES;
  const maxBatchBytes = limits.maxBatchBytes ?? MAX_BATCH_BYTES;
  if (!Number.isInteger(maxBatchWrites) || maxBatchWrites < 1 || maxBatchWrites > 500) {
    throw new Error("Batch write limit must be between 1 and 500");
  }
  if (!Number.isInteger(maxBatchBytes) || maxBatchBytes < 1) {
    throw new Error("Batch byte limit must be a positive integer");
  }

  let batch = [];
  let bytes = 0;
  let imported = 0;
  for (const document of bundle.documents) {
    const write = firestoreWrite(projectId, "courseContent", document.id, document.data);
    const writeBytes = Buffer.byteLength(JSON.stringify(write), "utf8");
    if (writeBytes > maxBatchBytes) {
      throw new Error(`Document ${document.id} exceeds the configured batch size limit`);
    }
    if (batch.length > 0 && (batch.length >= maxBatchWrites || bytes + writeBytes > maxBatchBytes)) {
      await client.commit(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(write);
    bytes += writeBytes;
    imported += 1;
  }

  if (batch.length > 0) await client.commit(batch);
  const manifestWrite = firestoreWrite(projectId, "courseManifest", "routes", bundle.manifest);
  if (Buffer.byteLength(JSON.stringify(manifestWrite), "utf8") > maxBatchBytes) {
    throw new Error("Route manifest exceeds the configured batch size limit");
  }
  await client.commit([manifestWrite]);
  return imported + 1;
}

async function main() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const bundlePath = process.argv[2];
  if (!projectId || !bundlePath) {
    throw new Error("Set FIREBASE_PROJECT_ID and pass the private JSONL bundle path");
  }
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    throw new Error("Service-account key files are not accepted; use the authenticated Firebase CLI account");
  }

  const resolvedBundle = await realpath(bundlePath);
  const distRelativePath = path.relative(HOSTING_DIST, resolvedBundle);
  if (distRelativePath === "" || (!distRelativePath.startsWith(`..${path.sep}`) && distRelativePath !== ".." && !path.isAbsolute(distRelativePath))) {
    throw new Error("Private Firestore bundle must remain outside Hosting dist");
  }
  if (!(await stat(resolvedBundle)).isFile()) throw new Error("Bundle path must be a regular file");

  const config = JSON.parse(await readFile(path.join(PROJECT_DIR, "firebase-config.json"), "utf8"));
  if (config.projectId !== projectId) {
    throw new Error(`Target project ${projectId} does not match firebase-config.json`);
  }

  const text = await readFile(resolvedBundle, "utf8");
  const bundle = parseImportBundle(text);
  const firebaseAuth = createRequire(import.meta.url)("firebase-tools/lib/auth.js");
  const credential = createFirebaseCliCredential(firebaseAuth);
  const client = createFirestoreRestClient({ projectId, credential });
  const imported = await writeImportBundle(client, bundle, projectId);
  console.log(`Imported ${imported} Firestore documents into ${projectId}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
