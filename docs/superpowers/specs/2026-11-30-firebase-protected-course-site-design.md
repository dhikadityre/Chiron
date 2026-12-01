# Firebase-Protected Course Site

**Status:** Draft; awaiting user approval. Do not implement, create a Firebase project, or deploy before approval.

## Intent

Publish the Chiron course site so only `dhikadityre.dev@gmail.com`, `dhikaaditya1@gmail.com`, and `developer@samir.co.id` can read course material. User preference: no-cost plan and no payment method or automatic billing. An unauthenticated visitor must not be able to retrieve course content by guessing or opening a direct URL.

## Goals

- Use Firebase Spark only; do not enable Blaze billing or add a payment method.
- Require Firebase Authentication and verified identity for course access.
- Enforce the exact three-email allowlist in Firestore Security Rules, not only in browser JavaScript.
- Keep all course HTML and linked text/source resources out of Firebase Hosting's public files.
- Preserve course navigation and reading behavior as far as the existing pages allow; keep local annotations/progress local to the browser.
- Exclude `.notes.json`, `course_markers.json`, `.DS_Store`, sync metadata, daemon access, and IDE launcher behavior from hosted/public assets.
- Test that anonymous and non-allowlisted identities cannot read Firestore content or recover it from Hosting URLs.

## Non-goals and anti-goals

- No guarantee of “100% security”; an allowed user can copy or share content, and compromised email accounts remain a risk.
- No custom backend, Cloud Functions, Cloud Run, Cloud Storage, paid Firebase plan, custom domain, or Telegram login in this version.
- No public hosting of course HTML followed by a client-only login overlay.
- No Firebase client writes to course documents.

## Current project facts

- The selected scope is the full `samir-mobile-master` index and all three requested course directories: `samir-mobile`, `samir-mobile-flutter`, and `samir-mobile-ios`. It contains 83 HTML pages; the largest is 117,885 bytes, below Firestore's 1 MiB document limit.
- The lessons contain 44 `file://` links to 35 existing text files outside the Chiron course directory (Markdown, Dart, Swift, YAML, and one extensionless file). The user approved copying exactly these linked files into the same protected Firestore collection; together they are 518,653 bytes, with the largest 45,535 bytes. Rewrite their local-file links to authenticated site routes.
- Import only the 83 reachable HTML pages, the required stylesheet/runtime assets, and the 35 approved linked source files. Unlinked `README`, `NOTES`, `GLOSSARY`, `MISSION`, `RESOURCES`, local sidecars, and generated metadata are excluded.
- The existing `.assets/build_public_site.py` creates a static public package. That package must **not** be deployed unchanged to Firebase Hosting because it includes course HTML files as directly retrievable assets.
- Course pages use inline JavaScript and external Mermaid/Prism scripts. The public build disables the local daemon and removes the IDE launcher, but the Firebase version also needs to avoid leaking sync metadata and should not execute unreviewed third-party CDN code in an authenticated page.
- There is no `firebase.json`, `.firebaserc`, Firebase CLI, or Firebase CLI login in the project/environment now.

## Approaches considered

1. **Cloudflare Pages + Access Free** — fewest changes and an edge-level gate for the current static site. The user's Zero Trust checkout showed $0 for the Free tier but required billing details and authorization for possible charges beyond free limits. Not selected because avoiding billing authorization is the stated priority.
2. **Firebase Spark + Authentication + Firestore** — no payment method required on Spark, but requires a protected reader: publish only the app shell and non-sensitive assets to Hosting; store the course pages in Firestore; read them only after sign-in. Copy out-of-directory source files only if the user explicitly approves. Selected by the user because it best matches the no-card/no-billing preference, accepting a larger rewrite. Firebase's no-cost quotas still apply; do not upgrade to Blaze.
3. **Keep the site local/private** — no internet exposure, but does not meet the goal of sharing a web site with the three readers.

## Proposed design

- Firebase Hosting serves a small login/reader application and reviewed static assets only. Deep links route to that shell; they never map to a course HTML file in Hosting.
- A migration/build step converts the reachable course pages and 35 user-approved linked text files into Firestore documents, keyed by stable public route IDs rather than local absolute paths. It omits local notes/markers, hidden files, internal sync/update metadata, and IDE/daemon integration. It must fail closed on an unrecognized file type, an unapproved new `file://` target, or a document exceeding Firestore's per-document limit.
- Firebase email-link sign-in verifies each user's email inbox without assuming a Google identity. The browser may show an allowlist message before requesting a link, but this is only UX, not enforcement.
- Firestore rules allow reads only when `request.auth` exists, its email is verified, and its email exactly matches one of the three addresses. Rules deny all client writes and collection listing; the reader fetches the manifest and content documents by key. No rules match means deny by default.
- The app checks auth state before fetching/rendering course data and signs out or denies access for other identities. Firebase web configuration is public by design; no service-account key, private credential, or course body belongs in Hosting files.
- Audit page scripts before migration. Remove local-daemon/IDE behavior and sync metadata. Prefer locally hosted, pinned Mermaid/Prism assets over CDN scripts so third-party code does not receive an authenticated page's DOM. Keep the existing course HTML behavior only where it can be preserved without weakening the isolation boundary.
- Candidate Firebase Hosting address: `chironitans.web.app`; project/site ID availability is unverified.

## Constraints and prerequisites

- Firebase Spark is the only acceptable billing plan. If a required feature asks to enable billing or add a payment method, stop and return for a decision.
- Firebase project creation, Authentication provider setup, and Hosting deployment require the user's Google/Firebase account. The Cloudflare login does not establish Firebase login.
- Firebase CLI is not installed or authenticated in this environment. Do not install it, create a project, or begin OAuth until the design is approved.
- Use the Firebase Emulator Suite to test Firestore rules before publishing. Ensure test coverage includes anonymous, non-allowlisted, unverified, and each allowlisted identity.

## Acceptance checks

1. Anonymous Firestore reads are denied.
2. A signed-in but non-allowlisted identity cannot read the manifest or any page document.
3. An allowlisted, verified identity can read pages; an unverified or wrong email cannot.
4. Client writes and collection listing are denied.
5. Hosting contains no course HTML, Markdown, private sidecars, course sync metadata, IDE launcher, or local-daemon URL; direct URLs return only the login shell, not course content.
6. Site works within Spark; no billing plan is enabled and no card is attached.

## Builder calls to verify

- Use Firebase email-link sign-in for all three approved email addresses; Firestore Rules remain the access-control boundary.
- Preserve course reading/navigation, Mermaid diagrams, code highlighting, and local reader UI where possible. If a required interaction cannot be preserved without weakening isolation, stop and explain the trade-off rather than silently dropping it.
- Existing external source links target GitLab over HTTP. The GitLab host responds over HTTPS; rewrite those links to HTTPS. GitLab authorization remains separate from Firebase site access.
- Use `chironitans.web.app` if Firebase confirms availability; if unavailable, ask the user before choosing a different project/site ID.
## Official references

- Firebase no-cost plans and quotas: https://firebase.google.com/pricing
- Firestore authorization rules: https://firebase.google.com/docs/firestore/security/rules-conditions
- Firestore quotas and 1 MiB document limit: https://firebase.google.com/docs/firestore/quotas
- Firebase email-link sign-in: https://firebase.google.com/docs/auth/web/email-link-auth
- Firebase Hosting: https://firebase.google.com/docs/hosting
