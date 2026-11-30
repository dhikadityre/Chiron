# Global Chiron documentation reader rollout

## Intent

Apply the approved reader UI and reliability improvements from the three-page sample to every browser-based course document without changing lesson content or removing existing controls.

## Scope

- Apply to all 82 HTML documents under `courses/` that currently load `.assets/style.css` and `.assets/chiron-client.js`.
- Keep Markdown lesson sources and generated page content unchanged.
- Apply styles and behavior to future compiler output through the same shared assets.
- Preserve all existing navigation, tabs, course filters, bookmarking, highlighting, notes, AI prompts, annotations, quizzes, diagrams, and IDE actions.

## Shared-asset integration

- Move the approved sample reader presentation rules into `.assets/style.css`, using the existing shared stylesheet already loaded by every course document.
- Move the sample toolbar and document-tab behavior into a focused shared reader runtime. Load it exactly once through the shared `.assets/chiron-client.js` bootstrap, following the existing asset URL resolution pattern.
- Remove the sample-only stylesheet and script references from the three pages after their behavior is provided by the shared assets. Remove the sample files once no references remain.
- Leave the curriculum compiler and generated HTML untouched: its output already includes the shared stylesheet and client bootstrap.
- Keep the existing shared annotation-engine correction; do not change annotation behavior beyond the established fix.

## Behavior and visual requirements

- Retain the reading-first layout, responsive toolbar and tabs, readable content measure, mobile-safe top spacing, bottom-center annotation quick actions with reserved document end space, and readable light/dark theme contrast.
- Keep toolbar and tabs usable at narrow widths; support horizontal drag scrolling without stealing normal clicks or covering adjacent content.
- Keep “Semua Stabilo” usable outside clipped toolbar overflow, with a viewport-bounded, internally scrollable menu that layers above the reader while open.
- Keep “Catatan & AI” and existing annotation actions operable.
- Add “Tutup Tab Lain” behavior that preserves the current page and active tab while closing other in-page tab entries.
- Preserve all original content, destinations, controls, tab semantics, and session-local behavior.

## Non-goals

- Rewriting lessons, changing curriculum structure, or generating new document content.
- Changing feature semantics, removing controls, or changing persisted user data.
- Editing all 82 HTML files or adding duplicate per-page CSS/JavaScript links.
- Adding dependencies or broad application architecture changes.

## Risks and mitigations

- Shared CSS can affect every course page. Keep selectors scoped to existing reader-shell elements and verify representative roadmaps, lessons, and the special-topic page.
- The shared client bootstrap runs across all documents. Load the reader runtime once and make its initialization safe when expected reader elements are absent.
- The three sample pages currently include the sample script; remove those references in the same cutover to avoid duplicate pointer and click handlers.
- Compiler-generated HTML must continue to inherit the changes. Confirm the compiler emits the shared stylesheet and client bootstrap; do not regenerate output.

## Acceptance checks

- Every course HTML document still loads the shared stylesheet, client bootstrap, and annotation engine; no page depends on the sample-only assets.
- Current and newly generated reader pages receive the shared design and behavior without per-page markup changes.
- At narrow phone, tablet, and desktop widths, the header does not clip, overlap content, or show an obstructive scrollbar; drag scrolling and ordinary clicks both work.
- The “Semua Stabilo” menu remains visible and actionable on short screens; “Catatan & AI” opens; closing other tabs leaves the current page open.
- Existing lesson content and features remain intact on representative Flutter, iOS, and special-topic pages.
