# Canvas editor foundation

Status: **reference** (27 Nov 2026). The model the scenario email / browser-page
editor is built on, written so another developer — or another AI session — can
understand it and build the same kind of editor for the other surfaces the app
needs one for (Landing page, Certificate, Announcement, and so on).

This is the *how it works and why* document. The code is the source of truth;
file and symbol names below point into it.

---

## 1. What this is

A WYSIWYG **free-position canvas editor**, modelled on Power BI's report canvas,
not a word-processor. The author places elements anywhere on a fixed-width
"page", layers them, groups them, and the saved output is plain HTML that renders
the same in the preview and to the end user.

It currently drives two surfaces inside one React component:

- the **email body** (page width 600px), and
- the **browser page / "page 2"** (width 1280px) a phishing click can open.

The same foundation is meant to be reused for the app's other editors
(**Landing page**, **Certificate**, etc. — see §10).

**Primary files**

| File | Role |
|------|------|
| `frontend/VShield/src/services/canvasLayout.js` | The layout model: geometry, layers, groups, and the DOM ⇄ HTML conversion. Half pure functions, half DOM helpers. |
| `frontend/VShield/src/services/canvasText.js` | Text/styling helpers: paste cleaning, font sizes, unit conversion, link placeholders. Pure. |
| `frontend/VShield/src/services/simulationPages.js` | Page *semantics* for the phishing simulation: page ids, the On-Click/link placeholders, preview fill, and what makes a page valid. Partly reusable, partly simulation-specific. |
| `frontend/VShield/src/Pages/Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor.jsx` | The editor component itself: state, pointer handling, toolbar, Selection pane, modals. Large. |
| `*.test.mjs` next to the services | `node --test` unit tests for the **pure** functions (no DOM). |

---

## 2. The core mental model

Four ideas carry the whole design. Hold these and the rest follows.

1. **A page is a fixed-width box.** The author designs at a true pixel width
   (600 for email, 1280 for browser). The editor *scales the whole page down* to
   fit the viewport (CSS `transform: scale()`), so **the canvas never scrolls
   sideways** — only down. Because the design width is fixed, the preview and the
   delivered HTML match the canvas exactly.

2. **Every element is an absolutely-positioned item.** No flow layout. Each item
   has `position:absolute; left; top; width; height; z-index`. The author moves
   and resizes items freely; items may overlap.

3. **Layer order is DOM order.** `z-index` is just the item's index among its
   siblings (back = 1). "Bring forward / send backward" swap siblings by one;
   "to front / back" move to the ends. See `moveLayers` / `renumberLayers`.

4. **Groups are one level deep.** An item can be a *group* that contains *parts*,
   positioned relative to the group. A group cannot contain another group. A
   single click selects the top-level item (which may be a group); a double-click
   reaches a part inside it.

Everything saved is ordinary HTML. Everything the editor draws *on top* (handles,
toolbars, snap guides, marquee) is **never saved** — it is marked
`data-floating-control` and lives outside the saved tree.

---

## 3. The DOM contract

This is the single most important section to copy. A "laid-out page" is:

```html
<div class="vshield-page" data-page-width="600" data-min-height="360"
     style="position:relative; width:600px; height:…; margin:0 auto; overflow:hidden; box-sizing:border-box; background-color:…">

  <!-- an item -->
  <div class="vshield-canvas-item" data-type="text"
       style="position:absolute; left:40px; top:24px; width:520px; height:auto; z-index:3; box-sizing:border-box; margin:0">
     …content…
  </div>

  <!-- a group: parts positioned relative to the group box -->
  <div class="vshield-canvas-item vshield-group-item" data-type="group"
       style="position:absolute; left:…; top:…; width:…; height:…; z-index:2">
     <div class="vshield-canvas-item" data-type="shape" data-item-name="Background"
          style="position:absolute; left:0; top:0; width:…; height:…"></div>
     <div class="vshield-canvas-item" data-type="text" style="position:absolute; …"></div>
  </div>
</div>
```

**Classes** (`canvasLayout.js` constants):

- `vshield-page` (`PAGE_CLASS`) — the page root. Exactly one per editor surface.
- `vshield-canvas-item` (`ITEM_CLASS`) — any selectable item, top-level or a part.
- `vshield-group-item` (`GROUP_CLASS`) — added to an item that is a group.

**Data attributes:**

| Attribute | On | Meaning |
|-----------|----|---------|
| `data-page-width` | page | design width in px (authoritative; default from `PAGE_WIDTH`) |
| `data-min-height` | page | least height the page keeps |
| `data-type` | item | one of `text, button, input, image, shape, card, element, group` — drives icons, resize behaviour, On-Click eligibility |
| `data-item-name` | item | author's rename, shown in the Selection pane (else a name is derived from text) |
| `data-hidden="true"` | item | hidden: `display:none` and left out of the saved/sent output |
| `data-action`, `data-url` | item | the On-Click (simulation only — see §8) |
| `data-floating-control="true"` | overlay | editor-only chrome; never part of a saved item |

**Invariants** (keep these true or geometry breaks):

- An item's `left/top` are relative to its parent: the page for a top-level item,
  the group box for a part.
- `writeRect` always sets `box-sizing:border-box` and `margin:0`, so nested
  margins never shift a lifted item.
- `z-index` is assigned only by `renumberLayers(parent)` from sibling order.
- The page is `overflow:hidden`; its height is fit to its lowest item plus
  `PAGE_BOTTOM_ROOM` by `fitPageHeight`.

---

## 4. Pure core vs DOM helpers (`canvasLayout.js`)

The module is split so the hard geometry is **testable without a browser**.

**Pure (unit-tested in `canvasLayout.test.mjs`):**

- `unionRects`, `rectsIntersect` — rectangle maths.
- `fitScale(available, pageWidth)` — the scale that fits the page to the viewport
  (never above 1).
- `pageHeightFor(rects, min)` — page height from its items.
- `clampToPage(rect, pageWidth)` — keep an item inside the page horizontally.
- `moveLayers(order, moving, op)` — `forward|backward|front|back` on an id list.
- `alignRects(rects, mode, bounds)` — left/center/right/top/middle/bottom.
- `distributeRects(rects, axis)` — even the gaps.
- `snapLines(container, others)` / `snapRect(rect, lines, threshold)` — snapping
  to page and sibling edges/centres.
- `resizeRect(start, handle, dx, dy, opts)` — the 8 resize handles, with optional
  ratio lock and min size.
- `scaleIntoGroup(part, from, to)` — scale a part when its group is resized.

**DOM helpers (browser only, not unit-tested):**

- `readRect(el)` / `writeRect(el, rect, {height})` — item geometry ⇄ inline style.
- `pageOf(host)`, `layerItems(parent)`, `renumberLayers(parent)`,
  `fitPageHeight(page, min)`.
- `layoutPageHtml(html, {width, minHeight, textStyle, background})` — convert
  flowing HTML into a laid-out page (see §6).
- `emptyPageHtml(width, minHeight, bg)`, `isLaidOut(html)`.

**Rule of thumb when extending:** push every calculation you can into a pure
function and test it; keep DOM functions thin. New editors reuse the pure core
unchanged.

---

## 5. Coordinates and scaling

There are **three** coordinate spaces, and most editor bugs are a confusion
between them:

1. **Page space** — the design pixels an item is stored in (`left/top/width`).
2. **Overlay space** — the scrollable editor area where handles/toolbars are
   drawn at full size (unscaled).
3. **Screen space** — `getBoundingClientRect()`.

The page is rendered inside a wrapper with `transform: scale(canvasFit)` where
`canvasFit = fitScale(viewportWidth − gutter, pageWidth)`. A `ResizeObserver` on
the scroller recomputes `canvasFit` whenever the editor resizes.

To convert a screen rect to the overlay so a handle lands on the item:
`toOverlay(getBoundingClientRect())` (in the component). `pageScale()` is the
page-rect width ÷ offset width (app zoom × fit); `overlayScale()` is the
scroller's. When you drag, divide screen deltas by `pageScale()` to get page px.

**Why fixed width + scale:** it guarantees the three promises the author cares
about — no horizontal scroll, and preview/delivery identical to the canvas.

**Previews follow the same rule.** A full-screen page preview (the browser
page, a landing page: `BrowserPagePreview`, and the Landing Page Catalogue's
own previews) draws the page through `FittedPageFrame`: the page at its fixed
width in a sandboxed frame, scaled by `fitScale(available width, page width)`
(never enlarged), read from the page root by `pageSizeOf(html)`. Only a page
taller than the screen scrolls, and only up and down. HTML that is not a
laid-out page fills the frame as it is.

---

## 6. Converting legacy / template HTML into items

Templates and older saved content are **flowing HTML** (nested `<div>`s, a card,
headings, a button), not laid-out pages. `layoutPageHtml` renders that HTML in a
hidden host at the page width, measures every block, and rebuilds it as absolute
items. Key behaviours:

- **Each top-level block becomes its own item**, placed where it rendered.
- **A "panel" (a card with ≥2 structural children) becomes a group**: its own box
  styles become a back `data-type="shape"` part named `Background`, and each child
  becomes a part.
- **Transparent wrappers are flattened.** Real templates are deeply nested (card →
  a padding-only wrapper → paragraphs and a button). `collectItems` recurses
  through wrapper `<div>`s that have no box of their own, so buried elements
  surface as their own items. Elements *with* a box (a coloured callout) are kept
  whole.
- **Action buttons are lifted out as solo top-level items** (in front of the
  group), so Submit/Verify/Sign-in is selectable and configurable on its own —
  see `isButton` in `layoutPageHtml`.

Raw template HTML that has no item markers is first run through
`componentizeTemplateHtml` (in the component), which tags `<a>` buttons,
images, headings, paragraphs, inputs and styled containers with
`vshield-canvas-item` + `data-type`. `ensurePageHtml(html, pageId, width, {fresh})`
is the single entry point the component uses: it lays out if needed, optionally
neutralises actions (§8), and strips `contenteditable`.

The conversion is **one-way and cached** — once laid out, HTML round-trips as a
page; `isLaidOut` guards against re-converting.

---

## 7. Selection, editing and pointer model

- **The page root is not `contenteditable`.** Text is edited one item at a time:
  a double-click (or Enter/F2) sets `contenteditable` on that single item
  (`editingRef`/`editingItem`). On save, `contenteditable` and `spellcheck` are
  stripped from the HTML.
- **Click semantics:** a press selects the top-level item under the cursor, which
  may be a group. Once a part of a group is selected, further presses pick parts
  of that group. A double-click on a group selects the part under the mouse; a
  double-click on a text item edits it. `Esc` steps back out: stop editing → part
  to group → clear selection.
- **Multi-select:** Ctrl/Shift-click adds items at the same level; a drag on empty
  canvas is a marquee (`startBoxSelect`).
- **Overlays:** handles, the selection frame, the multi-select toolbar, snap
  guides and the marquee are drawn in overlay space from `toOverlay(...)` and are
  marked `data-floating-control` so they never enter the saved HTML.
- **Selection pane** (Power BI's): lists items front-to-back, groups expand to
  their parts; per-row show/hide (`data-hidden`), double-click rename
  (`data-item-name`), drag to reorder or move into/out of a group.

### 7a. An editor in half of the page (`halfWidth`)

Where a page places the editor in half its width (a two-column wizard step,
the other column holding recipients), the full ribbon would wrap onto several
rows and a fixed 220px frame would push the page past the screen. Such a page
passes `halfWidth`. Collapsed:

- **One-row ribbon:** only the starting tools that fit the first row show.
  The tools that would wrap are hidden (`display:none`, not clipped, so the
  first row's drop-down menus still open) and measured again whenever the
  ribbon's width changes (`fitCollapsedTools`). The controls on the right
  (HTML, Expand) always show.
- **No Templates:** the Templates menu is left off the collapsed ribbon. It
  is on the ribbon once expanded. (There is no separate email body library
  anywhere: Templates is the one place to start from a design.)
- **Height set by the page, never by the design:** the frame takes the
  height its column leaves it (`flex-1`, at least 140px) instead of a fixed
  220px. The page gives it that room as the last `flex-1 min-h-0` child of
  its column, inside a screen-high shell that does not scroll. A long design
  scrolls inside the canvas and never makes the frame, the column or the page
  taller.

Expanded, it is the full-screen editor with every tool, as for any editor.

Today: Start New Campaign → Campaign Email and Announcement Roll out →
Email. Full-width editors (Create Scenario, Create Announcement template)
leave it off: the whole ribbon, Templates, and the fixed 220px frame.

---

## 8. Page semantics and the On-Click model (`simulationPages.js`)

This layer is where the generic canvas meets *this* app's phishing simulation.
Some is reusable (ids, preview fill); the On-Click rules are simulation-specific.

- **Pages:** `EMAIL_PAGE_ID = 1`, `BROWSER_PAGE_ID = 2`, `MAX_PAGES = 2`,
  `PAGE_LABELS`.
- **Link placeholders** (the only "actions", because email clients and the served
  page follow *links*, never scripts):
  - `{{phishLink}}` — click → landing page (`data-action="landing"`).
  - `{{phishLink}}?next=browser` — click → browser page (`data-action="page"`).
  - `{{compromiseLink}}` — browser page submit → compromised (`data-action="training"`).
- **Nothing is pre-wired.** `toBrowserPageHtml(html)` neutralises a *fresh*
  template: strips `data-action`/`data-url`, turns phishing/compromise links into
  inert `#`, adds `onclick="return false;"`. The author sets the On-Click on the
  real submit button. `ensurePageHtml(..., {fresh:true})` applies this on both
  pages; a *saved* page keeps whatever it already has (never neutralised on load).
- **Which elements may carry an action:** any element on the email; only a real
  submit button on the browser page (`ACTION_WORDS` + `isActionButton`).
- **Validation:** `simulationProblem({emailBody, browserPageHtml})` returns the
  message that blocks a save (email needs a trap; a browser page must be opened by
  the email and must have a configured compromise action; no page may show a
  broken picture). The wizard's Next button stays enabled and toasts the message.
- **Preview:** `previewHtml` / `previewSubject` fill placeholders with sample
  values and strip editor-only markup, so the author sees what the recipient sees.

### 8a. The announcement mode (`mode="announcement"`)

The same component, with `mode="announcement"`, is the announcement email
editor: Announcements → create template (`AnnouncementEmailDetailsTab`) and
Roll out → Email (`AnnouncementTemplateEmail`, which opens on the chosen
template's edited email for last-minute changes). It is the first surface to
swap in its own semantics layer, `services/announcementActions.js`:

- No browser page (no `onBrowserPageChange`), and every email element may
  carry an On-Click.
- The On-Click has four options, each registering the acknowledgement first:
  only that; attach a training path (assigned, then My Training); redirect to
  My Space; redirect to the courses section (My Space scrolled to "Explore
  More About VOIS Cyber Security and Awareness", `/my-space#courses`). Each is
  a `{{ackLink}}` link: `{{ackLink}}`, `?then=path`, `?then=myspace`,
  `?then=courses`. announcement-sender makes it each person's
  `GET /ack/{token}`; the tracking Lambda records it and redirects. (Links
  saved earlier may read `?then=package&path=<id>` or `?then=path&path=<id>`;
  both still work, and read as "attach a training path".)
- "Only register" and "Attach training path" also set the acknowledgement's
  points, in the Gamification Engine's card inside the On-Click window. They
  are kept on the element as `data-ack-points`, one value per email; the
  roll-out stores them as `announcementAcknowledged`, which the points engine
  scores (once per person) when they acknowledge.
- "Attach training path" adds step 3 to the Roll out wizard,
  **Attach Training Path** (`AnnouncementsAttachTrainingPath`): the campaign
  wizard's path gallery (`StartCampaign/TrainingPathGallery`), Mandatory or
  Not Mandatory, and an expiry (a date, or a number of days after the person
  acknowledges). The roll-out row keeps `training` (Yes/No), `mandatory`
  (Yes/No/NA), `trainingPathAttached`, `trainingExpireType` and
  `trainingExpireDate` (`services/announcementTraining.js`); reference-api
  checks them. Mandatory training is labelled on My Training.
- `announcementProblem(html)` blocks Next until there is at least one.
- Templates, Elements and fx come from `Pages/Announcement/announcementMaterials.js`,
  in place of the phishing lures and credential screens: ten comms templates
  grouped Security & Compliance / IT & Operations / People & Culture /
  Leadership / Events, and blocks such as Header Banner, Info Note, Key Dates,
  Event Details, Leader Quote, Next Steps and Divider. None carries an
  On-Click: the author sets it on the button. A new template starts from the
  first one. The fx (subject and body) is `ANNOUNCEMENT_FX`: `@UserName` only,
  the one announcement-sender fills in. `announcementMaterials.test.mjs` keeps
  lures and preset On-Clicks out.
- The On-Click window saves in two steps: the action (Save On Click Action),
  then, for the two that carry points, the acknowledgement points (Save
  Points), which start at +30 (`DEFAULT_ACK_POINTS`).
- The Roll out → Email step places the editor in half of the page, so it
  sets `halfWidth` (§7a); the create template step is full width and
  shows the whole ribbon.
- Ids: templates ANT-00001, roll-outs ANC-00001 (reference-api); both
  wizards show the next one read-only (`GET /announcements` nextIds).
  `seed-data/migrate_announcement_ids.py` renamed the old ANC-00N templates.
- The wizards' step strips navigate only from Review: an earlier step opens
  its page; elsewhere BACK and NEXT move between steps.
- Dropdowns in the wizards (`GlobalComponents/DropdownSelect`, the roll-out's
  recipient pickers) open in `GlobalComponents/AnchoredPanel`: portalled to
  `<body>`, fixed under the field and zoom-matched, so no card clips or covers them.
  The Email ID dropdowns turn on its `searchable` and `sortable` (A to Z / Z to A).
- Acknowledgement is stored per person on their recipients row
  (`acknowledged`: Not Yet → Yes; No once the roll-out's end has passed), with
  a count (`acknowledgedYes`) on the roll-out's announcements row.
  Every roll-out has an End Time after its Start Time (no "Auto End post
  sending"; reference-api refuses one without). After the end, pressing the
  button records nothing: no Yes, no event (so no points), no training, no
  count; the page says the announcement has ended.

### 8b. Start New Campaign → Campaign Email (simulation mode)

Step 3 of the campaign wizard (`StartCampaign/CampaignEmail.jsx`) is the same
editor in its default simulation mode, as on Create Scenario: the email
(page 1) and its optional browser page (page 2), both copied from the chosen
scenario (`campaignWizard.scenarioContent`) and saved on the campaign draft as
`emailBody` and `browserPageHtml` (which the tracking Lambda serves).

- The canvas mounts only once the draft has loaded, so it opens on the
  campaign's own email.
- NEXT runs `simulationProblem` as Create Scenario does, after the sender,
  subject and recipient checks.
- The subject matches Create Scenario: required, three rows that scroll, one
  line only, fx from `SUBJECT_FX` (no links).
- It sits in half of the page beside the recipients, so it sets `halfWidth`
  (§7a): a one-row ribbon, Templates only when expanded, and a frame that
  fills its column. The step has no email body library of its own.
- Review & Publish previews like Create Scenario's review: the email in the
  mail client preview (`EmailPreviewModal`), the browser page full screen
  (`BrowserPagePreview`, shared with the editor's own page 2 preview).

For a **non-simulation editor** (Certificate, generic Landing page) you keep the
canvas (§2–§7) and replace this layer with your own notion of "what the output
means" — or drop actions entirely.

---

### 8c. The landing page mode (`mode="landing"`, Landing Page Catalogue)

The Landing Page Catalogue designer is the same editor with `mode="landing"`.
Everything else is unchanged: the ribbon, the items, groups, Selection pane,
undo/redo, its own expand, the page size menu and the HTML view. What the
mode swaps:

| | Landing mode |
|---|---|
| Pages | One page, the landing page, of the **browser** kind: 1280px wide, at least 720px tall. No page 2 (no `onBrowserPageChange`). |
| On-Click | One option, **Redirect to My Training Page** (`services/landingActions.js`, id `my-training`). It writes `href="{{trainingLink}}"` and `data-action="my-training"`. No points, no second step. |
| Link menu | Linking selected text offers the same one option. |
| Templates / elements | `LandingPageCatalogue/landingMaterials.js`: the catalogue's designed templates plus the bundled samples, grouped by section, and the five landing elements. None arrives with an On-Click: the author sets it. |
| fx | Only what the tracking Lambda fills on a landing page: @UserName, @UserEmailID, @UserDepartment, @UserCountry, @CurrentDate. |
| Preview | Full screen (`BrowserPagePreview`), scaled to the screen's width (§5); `{{trainingLink}}` shows as a sample address. |

How the placeholder is served: the tracking Lambda's `link_training` rewrites
`{{trainingLink}}` (and the older `/my-training` and `#training`) to the app's
My Training URL. The editor never writes the app's absolute address into a page.

On the catalogue page:

- The editor fills the designer's area (`fillHeight`: collapsed, the frame
  takes the height its container leaves, as `halfWidth` does, without the
  one-row ribbon).
- Opening a saved page: `sanitizeLandingHtml`, then `adoptLegacyTrainingLinks`
  makes the earlier editor's training buttons (`data-action="training"`,
  `/my-training`) the `my-training` On-Click. A page saved with the earlier
  editor's background wrapper (`data-vshield-canvas-bg`) gets that colour as
  the page's own when the canvas lays it out.
- The canvas reports a laid-out copy of a page that was not laid out yet; that
  copy becomes the baseline, so opening a page is never an unsaved change.
- Saving: `sanitizeLandingHtml`, the 350KB size check, then the save-choice
  modal, as before. A training On-Click is not required to save.
- Gallery cards draw a canvas page at its width, scaled to the card
  (`CanvasPageThumbnail`).
- **Back** (in the designer's header) returns to where the designer was
  opened from: Create Scenario's Attach Outcomes ("Design a new one") or
  Start New Campaign's Landing Page step ("Create New One"), which pass
  `returnTo` (and `returnState`) in the navigation state; opened from the
  gallery it goes back to the gallery. A page created from either returns
  to it with `createdLandingPage`, attached.

### 8d. Start New Campaign → Landing Page (`mode="landing"`)

Step 4 of the campaign wizard (`StartCampaign/LandingPageDetails.jsx`) is the
same landing page canvas as the catalogue (`mode="landing"`, `fillHeight`),
below the Landing Page ID/Name row and the Attach any other / Create New One
cards. It opens on the campaign's own copy (`landingPageContent` on the
draft) or else the attached catalogue page, and mounts once the draft (and,
without a copy, the catalogue) has loaded.

- **Edits overwrite the stored landing page.** The header says so, on the
  right. A real edit (never the canvas's first laid-out copy) sets
  `landingPageEdited` on the draft; NEXT then writes the page back with
  `PUT /landing-pages/{landingPageId}` before going on, and stops with a
  toast if that fails. Attaching another page clears the flag.
- NEXT runs the catalogue's checks: `sanitizeLandingHtml` and the 350KB cap.
- Preview, expand and the HTML view are the canvas's own.

## 9. What is saved vs what is editor-only

Saved (round-trips as the page HTML):

- the `vshield-page` root, its width/min-height/background;
- every `vshield-canvas-item` with its position, size, `z-index`, `data-type`,
  `data-item-name`, `data-hidden`, and (simulation) `data-action`/`data-url`.

Never saved (stripped or marked `data-floating-control`):

- `contenteditable` / `spellcheck`;
- the fx tint (an editor-only CSS class, `.vshield-fx`, not inline style);
- handles, toolbars, snap guides, the marquee, picture-upload markers;
- hover outlines (CSS scoped to `.vshield-editor-canvas`).

`synchroniseEditorValue()` is the choke point: it tidies the page, strips
editor-only attributes, updates `pageHeightPx`, and emits the clean HTML via
`onChange` / `onBrowserPageChange`.

---

## 10. Building a new editor on this foundation

To add, say, a **Certificate** or **Landing page** editor:

1. **Reuse `canvasLayout.js` as-is.** It has no simulation knowledge. Pick a page
   width and min height for your surface (add entries to `PAGE_WIDTH` /
   `PAGE_MIN_HEIGHT`, or pass explicit values to `layoutPageHtml` / `emptyPageHtml`).
2. **Reuse `canvasText.js` as-is** for paste cleaning, font sizes and units.
3. **Render the same DOM contract** (§3): one `vshield-page`, items with the
   classes and inline geometry, `z-index` via `renumberLayers`.
4. **Reuse the scale-to-fit shell** (§5): a scaled wrapper + `ResizeObserver` →
   `fitScale`, overlays drawn from `toOverlay`.
5. **Reuse the pointer/selection/group model** (§7): the click/double-click
   semantics, the Selection pane, the eight handles, snapping and alignment are
   all surface-agnostic.
6. **Replace the semantics layer** (§8) with your own:
   - A Certificate has no actions — drop `data-action` and the On-Click modal.
   - A Landing page is done as a mode of the shared editor (§8c): its own
     action set (`ACTION_SETS.landing`), page kind, templates and fx.
   - Keep placeholder-fill for the preview if your output is personalised.
7. **Keep the save contract** (§9): one `synchroniseEditorValue`-style choke point
   that emits clean HTML.

The honest caveat: the editor component itself
(`EmailBodyRichTextEditor.jsx`) is large and still carries email/browser
specifics. The clean seams to extract for reuse are the **three service modules**
and the **DOM contract**. A good refactor would lift the pointer/selection/group
engine into a shared hook (e.g. `useCanvasEditor`) that each surface wraps; until
then, copy the component and swap the semantics layer.

---

## 11. Testing conventions

- **Pure functions are unit-tested** with `node --test` (`*.test.mjs`), no DOM,
  no jsdom. Run: `cd frontend/VShield && npm test`.
- **DOM functions** (`layoutPageHtml`, pointer handling) are **not** unit-tested
  here — there is no browser in CI. They are verified by hand in the app. When you
  add geometry, put it in a pure function and test it; keep the DOM wrapper thin.
- `npm run build` must stay clean. ESLint is advisory (pre-existing react-hooks
  debt, per `AGENTS.md`); don't add new unused vars.

---

## 12. Invariants and gotchas (quick list)

- One `vshield-page` per surface; items are its descendants only.
- `left/top` are parent-relative; a part's parent is its group.
- `z-index` comes only from `renumberLayers`; never hand-set it.
- Groups are one level deep — never nest a group in a group.
- Buttons in templates are lifted **solo**, not kept inside the group.
- Fresh templates start with **no** On-Click; saved pages keep theirs.
- Everything drawn over the canvas is `data-floating-control` and must never be
  saved; `contenteditable`/`spellcheck`/fx-tint are stripped on save.
- Design at the fixed page width; the viewport only scales it. Don't let an item's
  width depend on the viewport.
- The email is delivered with **absolute positions as designed** (a product
  decision): it looks right in the preview and Apple Mail, and reflows in Outlook
  for Windows, new Outlook and Gmail.
