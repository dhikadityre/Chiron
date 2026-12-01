import assert from "node:assert/strict";
import test from "node:test";

import { isAllowedEmail, isAllowedUser } from "../src/auth.js";
import { escapePlainText, resolveRouteDocumentId } from "../src/content.js";

test("the login allowlist matches only the three approved email addresses", () => {
  assert.equal(isAllowedEmail("dhikadityre.dev@gmail.com"), true);
  assert.equal(isAllowedEmail("DHIKADITYRE.DEV@GMAIL.COM"), true);
  assert.equal(isAllowedEmail(" dhikaaditya1@gmail.com "), true);
  assert.equal(isAllowedEmail("developer@samir.co.id"), true);
  assert.equal(isAllowedEmail("someone@gmail.com"), false);
  assert.equal(isAllowedEmail("developer@samir.co.id.attacker.test"), false);
  assert.equal(isAllowedEmail("developer+alias@samir.co.id"), false);
});

test("a user must have both an approved email and a verified email claim", () => {
  assert.equal(
    isAllowedUser({ email: "developer@samir.co.id", emailVerified: true }),
    true,
  );
  assert.equal(
    isAllowedUser({ email: "developer@samir.co.id", emailVerified: false }),
    false,
  );
  assert.equal(
    isAllowedUser({ email: "someone@gmail.com", emailVerified: true }),
    false,
  );
  assert.equal(isAllowedUser(null), false);
});

test("route lookup strips query and fragment before matching the private manifest", () => {
  const manifest = {
    routes: {
      "/": "page-0000000000000000",
      "/samir-mobile-ios/00-learning-roadmap.html": "page-1111111111111111",
    },
  };

  assert.equal(resolveRouteDocumentId("/", manifest), "page-0000000000000000");
  assert.equal(
    resolveRouteDocumentId(
      "/samir-mobile-ios/00-learning-roadmap.html?tab=ios#overview",
      manifest,
    ),
    "page-1111111111111111",
  );
  assert.equal(resolveRouteDocumentId("/not-in-manifest.html", manifest), null);
  assert.equal(resolveRouteDocumentId("https://attacker.test/", manifest), null);
});

test("plain text content is escaped before HTML rendering", () => {
  assert.equal(
    escapePlainText(`<&>\"'`),
    "&lt;&amp;&gt;&quot;&#39;",
  );
});
