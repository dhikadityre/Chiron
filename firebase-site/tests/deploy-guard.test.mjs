import assert from "node:assert/strict";
import test from "node:test";

import { assertProductionBuild } from "../src/deploy-guard.js";

test("production Hosting deploy refuses an emulator build", () => {
  assert.throws(
    () =>
      assertProductionBuild({
        useEmulators: true,
        firebaseConfig: { projectId: "demo-chiron-protected" },
      }),
    /emulator/i,
  );
});

test("production Hosting deploy requires an explicit non-demo project", () => {
  assert.throws(
    () =>
      assertProductionBuild({
        useEmulators: false,
        firebaseConfig: { projectId: "demo-chiron-protected" },
      }),
    /demo/i,
  );
  assert.throws(() => assertProductionBuild({ firebaseConfig: { projectId: "chiron" } }));
});

test("a configured non-emulator Firebase build passes the guard", () => {
  assert.doesNotThrow(() =>
    assertProductionBuild({
      useEmulators: false,
      firebaseConfig: { projectId: "chironitans" },
    }),
  );
});
