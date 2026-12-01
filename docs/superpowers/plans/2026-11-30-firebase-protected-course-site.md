# Firebase-Protected Course Site Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish the Chiron courses on Firebase Spark so only the three approved, verified email addresses can read course content, with no billing enabled.

**Architecture:** Firebase Hosting serves a small sign-in shell and reviewed runtime assets only. A local content builder converts reachable course pages and the 35 user-approved text sources into Firestore documents; Firebase Authentication plus Firestore Rules gate reads. The browser renders a requested page only after an allowlisted identity is authenticated.

**Tech Stack:** Firebase Hosting, Firebase Authentication email-link sign-in, Cloud Firestore Rules, Firebase Emulator Suite, modular Firebase Web SDK, Firebase Admin SDK for local import using Application Default Credentials, Python 3 stdlib content builder, Node.js tests/build.

**Spec:** `docs/superpowers/specs/2026-11-30-firebase-protected-course-site-design.md`

## Global Constraints

- Use Firebase Spark only. Never enable Blaze billing or add a payment method.
- Only `dhikadityre.dev@gmail.com`, `dhikaaditya1@gmail.com`, and `developer@samir.co.id` with verified email claims may read Firestore content.
- Firestore Rules are authoritative; deny anonymous, non-allowlisted, unverified, list, and client-write operations.
- Firebase Hosting must not contain course HTML, Markdown/source bodies, private sidecars, sync metadata, or an exported content bundle.
- Import only the 83 reachable HTML pages, required public runtime assets, and the 35 approved linked text files; fail on new/unapproved `file://` targets.
- Do not deploy service-account credentials, Firebase Admin SDK code, local workspace paths, local-daemon URLs, or IDE-launcher code.
- Rewrite the 371 `http://gitlab.samir.co.id` links to HTTPS; GitLab authorization remains separate from site authorization.
- Use locally hosted, pinned Mermaid/Prism assets; do not load third-party scripts into an authenticated course page.
- Confirm Firestore location before provisioning; it cannot be changed later. Recommend `asia-southeast2` (Jakarta) for the intended Indonesian users.
- Do not create or deploy a Firebase project until the user has selected the execution method and completed Firebase/Google authorization.
- Do not add Cloud Functions, Cloud Run, Cloud Storage, a paid plan, custom domain, Telegram login, or analytics unless the user approves a separate design.
- Do not claim total security: an allowed reader can copy/share content, and a compromised approved mailbox can grant access.

## Review Focus

1. **Anonymous direct page/Firestore request:** show only the login shell; Firestore denies content reads. Test a known page document ID without authentication.
2. **Signed-in wrong or unverified email:** no manifest or page body is rendered. Test both claim combinations in Firestore Rules.
3. **Email-link opened on another device or reused:** require the Firebase flow's email confirmation; reject expired/reused links without fetching content. Test with Auth Emulator action links.
4. **Unexpected or missing source file:** content build fails when any of the approved 35 source targets is missing or a new `file://` target appears; no partial import. Test in content-builder task.
5. **Content path and link rewriting:** preserve deep links and internal navigation while removing local absolute paths and HTTP GitLab URLs. Test known route, source-file route, and rewritten HTTPS link.

---

## File Structure

- Create `firebase-site/package.json` — scripts and runtime/development dependencies for Firebase client, emulator tests, bundling, and local import.
- Create `firebase-site/firebase.json` — Hosting shell rewrite, Firestore Rules path, emulator ports, and minimal security headers.
- Create `firebase-site/firestore.rules` — exact verified-email allowlist; deny list/write and all unmatched paths.
- Create `firebase-site/source-files.json` — the 35 approved external source paths represented relative to the workspace source roots, plus stable private route IDs; never contains absolute workstation paths.
- Create `firebase-site/scripts/build_course_content.py` — discover reachable HTML, extract approved source targets, sanitize metadata, rewrite links, and emit a temporary import bundle.
- Create `firebase-site/scripts/import_firestore.mjs` — validate/import the temporary bundle using Firebase Admin SDK and ADC; no service-account key.
- Create `firebase-site/scripts/build.mjs` — bundle the sign-in shell and locally hosted runtime dependencies into `firebase-site/dist`.
- Create `firebase-site/src/index.html`, `main.js`, `auth.js`, `content.js`, `firebase-config.js`, and `app.css` — login shell, Firebase initialization, guarded route lookup, and logout UI.
- Create `firebase-site/tests/test_course_content.py` — content selection, path rewriting, and fail-closed source validation tests.
- Create `firebase-site/tests/firestore.rules.test.mjs` — emulator tests for auth and authorization behavior.
- Create `firebase-site/tests/auth.test.mjs` — pure allowlist and route-resolution tests; email-link sign-in itself is exercised with the Auth Emulator.
- Create `firebase-site/tests/import_firestore.test.mjs` — schema validation and emulator-backed bounded-import tests.
- Modify `.gitignore` only to exclude Firebase emulator state and generated Firebase debug logs; existing `node_modules/` and `dist/` rules already cover package/build output.

## Task 1: Build a closed, private-content import bundle

**Files:** `firebase-site/source-files.json`, `firebase-site/scripts/build_course_content.py`, `firebase-site/tests/test_course_content.py`

**Interfaces:**
- Produces `build_documents(course_root: Path, workspace_root: Path, approved_sources: Path) -> list[dict[str, str]]`.
- Each document has `id`, `route`, `contentType`, `title`, and `body`; the manifest is a separate Firestore document. IDs are stable and do not contain absolute paths.
- Produces a temporary JSONL bundle only; never writes course bodies under Hosting's `dist`.
- [ ] **Step 1: Write failing tests** for the 83-page internal route graph, all required public runtime assets, 35 approved external text sources, stable IDs, removal of `file://` and sync metadata, HTTPS GitLab rewriting, exclusion of unlinked NOTES/README/metadata files, safe escaping of source text, and failure for a missing or newly referenced source.
- [ ] **Step 2: Run the focused tests and confirm they fail** with missing builder behavior.

  Run: `python3 -m unittest discover -s firebase-site/tests -p 'test_course_content.py'`

- [ ] **Step 3: Implement `build_documents(...)`** using Python stdlib HTML parsing. Resolve `file://` references only against the two source roots used by the approved course files, compare discovered targets with `source-files.json`, and reject missing, binary, oversized, or unapproved files. Strip `CHIRON_COURSE_UPDATES`, daemon/IDE references, and unlinked side files. Rewrite local source links to private reader routes and GitLab links to HTTPS.
- [ ] **Step 4: Run the focused tests and a real-source dry run.** Assert all expected documents are generated; inspect route IDs/metadata only, not emit bodies to logs. Confirm every document is below 1 MiB and the output contains no absolute workstation path.

  Run: `python3 -m unittest discover -s firebase-site/tests -p 'test_course_content.py'`

## Task 2: Define and prove Firestore access rules

**Files:** `firebase-site/package.json`, `firebase-site/firebase.json`, `firebase-site/firestore.rules`, `firebase-site/tests/firestore.rules.test.mjs`, `.gitignore`

**Interfaces:**
- Rule helper `isAllowed()` requires `request.auth != null`, `request.auth.token.email_verified == true`, and exact membership in the three approved addresses.
- `courseManifest/{document}` and `courseContent/{document}` permit `get` only when `isAllowed()`; deny `list`, all writes, and all unmatched paths.
- Emulator tests use synthetic verified/unverified auth claims; never real user credentials.

- [ ] **Step 1: Write failing rules tests** for anonymous reads, each allowlisted verified email, a wrong email, an unverified allowlisted email, collection listing, client create/update/delete, and unknown paths.
- [ ] **Step 2: Run tests against Firestore Emulator and confirm denial cases fail before rules are added.**

  Run: `npm --prefix firebase-site run test:rules`

- [ ] **Step 3: Add minimal Firebase config and rules.** Hosting serves only `dist` and rewrites unknown paths to the login shell; emulator config uses a demo project ID. Add only essential headers (`X-Content-Type-Options`, `Referrer-Policy`, and frame restrictions); no broad permissions or paid services.
- [ ] **Step 4: Run rules tests and verify all cases pass.** Keep Firestore test output explicit about allowed and denied cases.

  Run: `npm --prefix firebase-site run test:rules`

## Task 3: Build the authenticated reader shell

**Files:** `firebase-site/src/index.html`, `main.js`, `auth.js`, `content.js`, `firebase-config.js`, `app.css`, `firebase-site/scripts/build.mjs`, `firebase-site/tests/auth.test.mjs`, `firebase-site/package.json`

**Interfaces:**
- `sendLoginLink(email: string): Promise<void>` rejects a non-allowlisted address in the UI before sending; Firestore Rules remain the actual data boundary.
- `resolveSignInLink(url: string, email: string): Promise<User>` completes Firebase email-link sign-in and requires verified email.
- `loadRoute(route: string, user: User): Promise<CourseDocument>` fetches the protected route manifest and one content document by ID; it never lists a collection. `CourseDocument` contains `contentType`, `title`, and `body`.
- `escapePlainText(text: string): string` escapes `&`, `<`, `>`, `"`, and `'` before rendering text resources.
- `renderLogin(message?: string): void` displays only the shell. `renderCourse(document: CourseDocument): void` uses `document.write()` only for curated HTML; renders Markdown/code/YAML through `escapePlainText()` inside `<pre>`. Sign-out clears visible content and returns to the shell.

- [ ] **Step 1: Write failing tests** for exact-email allowlist behavior, route resolution, and escaped rendering of plain-text source in `auth.test.mjs`; reserve email-link completion and denied-read browser checks for the emulator smoke test.
- [ ] **Step 2: Run the focused client tests and confirm they fail.**
  Run: `npm --prefix firebase-site run test:client`
- [ ] **Step 3: Implement the minimal shell and modular Firebase client.** Bundle Firebase SDK and pinned Mermaid/Prism assets locally. Load Firebase web configuration from the public app config (not a secret); do not bundle Admin SDK. After a successful Firestore read, use `document.open()`, `document.write(html)`, and `document.close()` for HTML pages to preserve curated page navigation and interactions. Display non-HTML sources as escaped `<pre>` text, never as executable markup. Inject a sign-out link that returns through the shell, signs out, and never leaves course content visible.
- [ ] **Step 4: Build and run the app against Auth, Firestore, and Hosting Emulators.** In a real browser, verify anonymous direct URLs show no course body, an allowlisted emulator identity can navigate pages and source routes, a wrong email is denied, a reused/expired email link is rejected, and sign-out removes visible content.

  Run: `npm --prefix firebase-site run build`

## Task 4: Import and deploy on Spark, then verify the public boundary

**Files:** `firebase-site/scripts/import_firestore.mjs`, `firebase-site/firebase.json`, generated `firebase-site/dist`, Firebase project settings (console)

**Interfaces:**
- `importFirestore(projectId: string, bundlePath: string): Promise<void>` validates the bundle before writes, uses Application Default Credentials, writes bounded batches, and never logs document bodies.
- Deployment takes an explicit `FIREBASE_PROJECT_ID`; do not create a default project alias or enable billing implicitly.

- [ ] **Step 1: Add importer tests** in `import_firestore.test.mjs` for schema validation, batch boundaries, no body logging, and rejection when project ID/bundle is missing.
- [ ] **Step 2: Run importer tests and confirm they fail before implementation.**
  Run: `npm --prefix firebase-site run test:importer`
- [ ] **Step 3: Implement the Admin SDK importer with ADC.** Do not create or download a service-account key. Use a temporary bundle outside `dist` and delete it after successful import.
- [ ] **Step 4: Wait for user Firebase setup:** user signs into Firebase/Google, creates the project on Spark without billing, confirms the `chironitans` project/site ID is available, approves the Firestore location (recommend `asia-southeast2`, Jakarta; immutable after creation), and authorizes the required Firebase and Google Cloud CLI scopes. The environment currently has no Firebase CLI or `gcloud`; install only the local tools needed for emulator/deploy and ADC login. If setup asks for a card, billing, Blaze, or a service-account key, stop.
- [ ] **Step 5: Configure Firebase Authentication email-link sign-in and authorize the Hosting domain, create one Firestore database in the confirmed region, deploy Firestore Rules first, import content, then deploy Hosting.** Use Firebase CLI with the explicit project ID; do not deploy the source course directory or the old `dist` package.
- [ ] **Step 6: Verify the public site in a browser.** Test a direct lesson URL while signed out (shell only), sign in with the primary allowlisted email (user completes the email link), open a lesson and a source route, sign out, and verify content disappears. Run a direct unauthenticated Firestore read and confirm Rules deny it. Confirm Hosting assets contain no course body, source bundle, absolute path, `.notes.json`, `.DS_Store`, course markers, sync metadata, or local daemon URL. Do not claim the other two real inbox flows were manually verified; emulator tests cover their rules.

## No-commit constraint

Do not commit or push; repository instructions require explicit user approval before committing.
