# Global Chiron reader rollout plan

> **For agentic workers:** Use `executing-plans` and track each task with the checkboxes below.

**Goal:** Apply the approved reader layout and interaction fixes to all 82 course HTML pages while preserving lesson content and every existing feature.

**Architecture:** Promote the sample CSS into `.assets/style.css`. Rename the sample behavior script to `.assets/chiron-reader.js` and load it from the existing `.assets/chiron-client.js` bootstrap, which all 82 course pages already include. Remove sample-only asset references from the three sample pages and retire the old sample asset files. Do not edit generated HTML broadly or change the curriculum compiler.

**Tech Stack:** Static HTML, CSS, JavaScript, local browser verification.

**Design:** `docs/superpowers/specs/2026-11-27-doc-reader-global-rollout-design.md`

## Constraints

- Preserve all page content, links, and existing controls, including catalog, TOC, favorites, important, bookmark, stable-marker filters, notes, AI, annotations, quizzes, diagrams, and IDE actions.
- Do not regenerate curriculum HTML or alter Markdown lesson sources.
- Keep reader CSS scoped to existing reader-shell elements; initialize shared behavior safely when a page lacks relevant controls.
- The three sample pages must not load the reader runtime both directly and through the shared client.
- Do not change annotation semantics; retain the existing `currentDrawerTab` fix.

## Review focus

- All 82 course pages use the same shared assets, and the compiler emits those assets for future pages.
- The global client bootstrap must load the reader runtime exactly once after the document shell exists.
- At phone, tablet, desktop, and short-phone heights, controls remain operable, rows do not overlap, and the filter menu stays within the viewport.
- “Tutup tab lain” leaves the active page open; “Semua Stabilo” and “Catatan & AI” remain actionable.
- Lesson text, destinations, and other feature behavior remain unchanged.

---

### Task 1: Promote reader presentation to the shared stylesheet

**Files:**
- Modify: `.assets/style.css`
- Retire: `.assets/reading-sample.css`

**Steps:**
- [x] Move the approved responsive reader rules from the sample stylesheet into the shared stylesheet, preserving the same cascade order and behavior.
- [x] Remove the obsolete sample stylesheet once the rules are in the shared stylesheet.
- [x] Keep selectors scoped to current reader-shell elements; do not rewrite unrelated base styles.

**Verification:**
- [x] Parse the shared stylesheet in browser and check that its computed styles match the sample for representative reader elements.
- [x] Check no page-level horizontal overflow at 313/521/929/1440px and safe-area/header/content spacing on a narrow viewport.

### Task 2: Promote reader interactions to the shared runtime

**Files:**
- Rename: `.assets/reading-sample.js` → `.assets/chiron-reader.js`
- Modify: `.assets/chiron-client.js`
- Modify: `.assets/chiron-annotations.js` to retain the default recap tab
- Verify: the three sample HTML pages; edit only if sample-only asset references are present

**Steps:**
- [x] Load `chiron-reader.js` from the existing client bootstrap using the existing asset-relative URL pattern.
- [x] Keep the current drag-versus-click handling, tab-strip scrolling, active-tab alignment, close-other-tabs action, filter-menu positioning, and viewport-bounded menu behavior.
- [x] Confirm no direct sample stylesheet/script references remain in course HTML; remove only any references present in the current checkout.
- [x] Retire the old sample script path after all references are removed.

**Verification:**
- [x] Confirm all 82 pages still load the shared client and stylesheet; confirm no course page references `reading-sample.css` or `reading-sample.js`.
- [x] Confirm the bootstrap loads the reader runtime once; all 82 supported pages have the expected toolbar.
- [x] On representative Flutter, iOS, and special-topic pages, verify normal clicks survive pointer jitter, drag scrolling works on both strips, and active-tab alignment is retained on load.
- [x] Verify “Tutup tab lain” preserves the current document and “Semua Stabilo” and “Catatan & AI” remain operable.
- [x] At 313×200px, scroll the filter menu internally and activate its last option.

### Task 3: Verify the global rollout across responsive surfaces

**Files:**
- Verify: shared styles and runtime on representative pages in local Chromium

**Steps:**
- [x] Open both course roadmaps, a long technical lesson, and the special-topic page with the shared assets.
- [x] Check 313/390/521/929/1440px widths, light and dark themes, and the short 313×200px menu case.
- [x] Confirm header spacing, toolbar/tab separation, scrollability, overlay layers, final-content clearance, and no document-level horizontal overflow.
- [x] Confirm representative existing features (catalog, TOC, tab navigation, bookmark/favorites/markers, notes/AI, annotations, and IDE links) still function.

**Acceptance:**
- [x] All 82 current HTML pages inherit the design through shared assets, with no duplicated sample-only references.
- [x] Future compiler output inherits the design without modifying the compiler.
- [x] Existing content and features remain intact; all responsive and interaction checks pass.
