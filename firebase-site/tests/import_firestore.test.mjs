import assert from "node:assert/strict";
import test from "node:test";

import {
  createFirebaseCliCredential,
  createFirestoreRestClient,
  parseImportBundle,
  writeImportBundle,
} from "../scripts/import_firestore.mjs";

const contentDocument = (id, route) => ({
  collection: "courseContent",
  id,
  route,
  contentType: "text/plain",
  title: id,
  body: `body for ${id}`,
});

const bundleText = (documents) => {
  const routes = Object.fromEntries(documents.map(({ id, route }) => [route, id]));
  return [
    { collection: "courseManifest", id: "routes", routes },
    ...documents,
  ].map((document) => JSON.stringify(document)).join("\n");
};

test("bundle parsing accepts only matching manifest and approved content documents", () => {
  const documents = [contentDocument("page-root", "/"), contentDocument("source-one", "/source/source-one")];
  const parsed = parseImportBundle(bundleText(documents));

  assert.deepEqual(parsed.manifest.routes, {
    "/": "page-root",
    "/source/source-one": "source-one",
  });
  assert.deepEqual(parsed.documents.map(({ id }) => id), ["page-root", "source-one"]);
});

test("bundle parsing rejects unknown collections, duplicate IDs, and route mismatches", () => {
  const valid = bundleText([contentDocument("page-root", "/")]).split("\n").map(JSON.parse);
  assert.throws(
    () => parseImportBundle([valid[0], { ...valid[1], collection: "public" }].map((record) => JSON.stringify(record)).join("\n")),
    /content document/i,
  );
  assert.throws(
    () => parseImportBundle(bundleText([contentDocument("same", "/"), contentDocument("same", "/other")])),
    /duplicate/i,
  );
  assert.throws(
    () => parseImportBundle([valid[0], { ...valid[1], route: "/other" }].map((record) => JSON.stringify(record)).join("\n")),
    /manifest|route/i,
  );
});

test("writes bounded content batches before publishing the route manifest", async () => {
  const documents = [
    contentDocument("page-one", "/one"),
    contentDocument("page-two", "/two"),
    contentDocument("page-three", "/three"),
  ];
  const parsed = parseImportBundle(bundleText(documents));
  const committedBatches = [];
  const client = {
    async commit(writes) {
      committedBatches.push(writes);
    },
  };

  await writeImportBundle(client, parsed, "chironitans", { maxBatchWrites: 2 });

  assert.deepEqual(committedBatches.map((batch) => batch.length), [2, 1, 1]);
  assert.deepEqual(committedBatches.flatMap((batch) => batch.map(({ update }) => update.name)), [
    "projects/chironitans/databases/(default)/documents/courseContent/page-one",
    "projects/chironitans/databases/(default)/documents/courseContent/page-two",
    "projects/chironitans/databases/(default)/documents/courseContent/page-three",
    "projects/chironitans/databases/(default)/documents/courseManifest/routes",
  ]);
  assert.deepEqual(Object.keys(committedBatches.at(-1)[0].update.fields), ["routes"]);
  assert.equal(committedBatches[0][0].update.fields.body.stringValue, "body for page-one");
});

test("Firestore REST client sends authenticated commit requests", async () => {
  const requests = [];
  const client = createFirestoreRestClient({
    projectId: "chironitans",
    credential: {
      async getAccessToken() {
        return { access_token: "secret-token", expires_in: 3600 };
      },
    },
    async fetchImpl(url, init) {
      requests.push({ url, init });
      return { ok: true, status: 200, async json() { return { writeResults: [] }; } };
    },
  });

  const writes = [{
    update: {
      name: "document",
      fields: { body: { stringValue: "private" } },
    },
  }];
  await client.commit(writes);

  assert.equal(
    requests[0].url,
    "https://firestore.googleapis.com/v1/projects/chironitans/databases/(default)/documents:commit",
  );
  assert.equal(requests[0].init.headers.Authorization, "Bearer secret-token");
  assert.equal(JSON.parse(requests[0].init.body).writes[0].update.fields.body.stringValue, "private");
});


test("Firebase Admin credential uses the allowlisted Firebase CLI account", async () => {
  const requested = [];
  const credential = createFirebaseCliCredential({
    getAllAccounts: () => [
      { user: { email: "other@example.com" }, tokens: { refresh_token: "wrong-refresh" } },
      { user: { email: "dhikadityre.dev@gmail.com" }, tokens: { refresh_token: "approved-refresh" } },
    ],
    async getAccessToken(refreshToken, scopes) {
      requested.push([refreshToken, scopes]);
      return { access_token: "access-token", expires_in: 3600 };
    },
  });

  assert.deepEqual(await credential.getAccessToken(), {
    access_token: "access-token",
    expires_in: 3600,
  });
  assert.deepEqual(requested, [["approved-refresh", []]]);
  assert.throws(
    () => createFirebaseCliCredential({ getAllAccounts: () => [] }),
    /dhikadityre\.dev@gmail\.com/i,
  );
});
