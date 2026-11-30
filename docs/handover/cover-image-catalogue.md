# Cover image catalogue — handover

**Branch:** `feat/cover-image-catalogue-dev` · **PR:** [#345](https://github.com/VOISAwareness/security-awareness-platform/pull/345)
**Written:** 30 Nov 2026 · **State at that moment:** pushed, CI green, not merged, **not applied**

Replaces the six cover images bundled in the app with the 50-image catalogue
specified in `docs/database.md` section 1.27. `Pages/Scenarios/imageCatalogue.json`
was the last screen data with no backend behind it.

---

## 1. Nothing is at risk from losing this machine

Everything substantive lives outside the Codespace:

| Thing | Where it is | Safe? |
|---|---|---|
| All code, 6 commits | pushed to `origin/feat/cover-image-catalogue-dev` | yes |
| Review context, deploy steps, risks | PR #345 body | yes |
| The 50 seeded objects | `s3://security-awareness-poc-satyajit-2026/cover-catalogue/` | yes |
| The metadata sheet | committed at `frontend/VShield/src/DummyData/CoverImageCatalogueData.xlsx` | yes |

Only disposable things are local: a downloaded `terraform` binary in the
scratchpad and a `pip install openpyxl` that `backend/requirements-dev.txt`
now reproduces.

---

## 2. What was built

**Storage and delivery.** `cover-catalogue/` holds 50 PNGs plus `index.json`.
CloudFront serves them at `/covers/<CoverImageID>.png` — a third static path
family on the existing distribution, the same shape `/media/*` already uses.
The route is a **strict allowlist** of `index.json` and `CovImg-NNN.png`, not a
prefix match, so no other key under the prefix is reachable.

**`GET /cover-images`** in `reference-api` reads `index.json` and returns each
entry plus its CloudFront URL. The manifest is read server-side on purpose: the
picker makes no cross-origin fetch to the distribution, and the answer keeps
the API's `{data}` envelope. Held in module scope after the first read, and
marked `s-maxage=600`.

**The picker.** `Pages/CoverImageCatalogue/CoverImageCatalogueModal.jsx` went
from placeholder to the real thing: search over name and tags (every word must
match, so two words narrow), lazy-loaded images, loading / empty / no-match /
failed states, Escape to close. `AttachOutcomesTab`'s "Choose from catalogue"
opens it; the 234-line inline copy that was there is gone.

**The seeder.** `backend/seed-data/seed_cover_catalogue.py` builds the prefix
from an artwork file plus a CSV or `.xlsx` sheet.

### Files

```
backend/reference-api/lambda_function.py        GET /cover-images
backend/seed-data/seed_cover_catalogue.py       the seeder
backend/tests/test_cover_images.py              21 tests
backend/requirements-dev.txt                    + openpyxl (dev only)
frontend/.../CoverImageCatalogue/CoverImageCatalogueModal.jsx
frontend/.../services/coverCatalogue.js         shared one-read cache
frontend/.../services/api.js                    name mapping
frontend/.../AttachOutcomesTab/AttachOutcomesTab.jsx
frontend/.../CreateNewScenario/CreateNewScenario.jsx
frontend/.../DummyData/CoverImageCatalogueData.xlsx
infra/terraform/functions/scorm_path.js         /covers/* routing
infra/terraform/scorm_cdn.tf                    bucket policy statement
infra/terraform/reference_api.tf                route, COVER_BASE_URL, IAM
```

---

## 3. Decisions worth remembering

**Stored data did not change.** `api.js` maps the API's names into the
`{ id, title, image }` shape the picker and `scenarioMapper` already used, with
`image` being the CloudFront URL. `catalogueCoverName()` takes its last segment
exactly as it did for the bundled paths, so a scenario still stores
`CovImg-001.png` in `CoverImageID`. **Existing rows keep working; nothing needs
migrating.** This is the hinge the whole design turns on — do not "tidy" it by
storing the full URL.

**The sheet holds three columns only**: `CoverImageID`, `CoverImageName`,
`CoverImageTags` (max 3, comma-separated). **No `key` column** — the seeder
derives it from the id, so a hand-typed key could only drift. Extra columns are
ignored.

**One artwork, 50 entries.** The bytes are uploaded once and S3 copies them
server-side: 1 PUT + 49 `copy_object`, about 2.6 seconds, not 50 uploads.

**`openpyxl` is dev-only.** It is in `requirements-dev.txt`, never a Lambda
`requirements.txt`; the runtime stays stdlib + boto3 per AGENTS.md. A CSV sheet
needs no dependency at all.

**Two fixes outside the headline change** were required because the data source
moved from a bundled file to an API. Both were silent-failure bugs:
- `CreateNewScenario` looked the chosen cover up in the bundled six. Picking
  `CovImg-030` would have matched nothing and **saved an empty cover**.
- Editing a saved scenario matched its cover against that same list.

---

## 4. What is NOT done

**`terraform apply` has not run.** Neither `/covers/*` nor `GET /cover-images`
exists on live infrastructure. Confirmed by request: both return 404 today.
**Until it runs, the picker shows its error state.**

**All 50 entries point at one placeholder image** — `CovImg-001.png`, reused
for every id. The metadata is real; the artwork is not.

**The third world-readable prefix is now a real decision, not a hypothetical.**
`cover-catalogue/*` becomes publicly fetchable, joining `public-media/` and
`training-content/`. This is an open item in section 7 of `docs/database.md`.
The content is fixed stock artwork with no personal data, but the decision
should be made deliberately rather than ridden in on a feature PR.

---

## 5. Next steps, in order

1. **Review and merge PR #345.**
2. **Run Terraform from `main`** — Actions → Terraform → Run workflow. The
   workflow refuses any other branch (`Only from main`), so this cannot be done
   from the feature branch; it checks out whatever `main` holds. Run `plan`
   first. Expected: **3+ to change, 0 to destroy**
   (`aws_cloudfront_function.scorm_path`, `aws_cloudfront_distribution.scorm`,
   `aws_s3_bucket_policy.assets`, plus the route and env var on
   `reference_api`). **Anything to destroy means unrelated drift — stop and
   read the plan.**
3. **Then `apply`.** Do not leave a long gap after the merge: between merge and
   apply, `main` claims the route works while it still 404s.
4. **Check it.** `curl -o /dev/null -w '%{http_code}' https://d36tp8wb28b0en.cloudfront.net/covers/CovImg-001.png`
   should turn from 404 into 200.
5. **When the real artwork arrives**, rerun the seeder and invalidate.

Note that merging also starts `deploy-lambda.yml`, because the seeder lives
under `backend/**`. Expected and harmless: the loop is
`for f in backend/*/lambda_function.py`, and `seed-data/` has none.

---

## 6. Commands

Dependencies (`openpyxl` is only needed for an `.xlsx` sheet):

```bash
pip install -r backend/requirements-dev.txt
```

Dry run — validates the sheet, uploads nothing:

```bash
python3 backend/seed-data/seed_cover_catalogue.py \
  --image frontend/VShield/src/Pages/Scenarios/CovImg-001.png \
  --metadata frontend/VShield/src/DummyData/CoverImageCatalogueData.xlsx
```

Seed for real (needs AWS credentials for account 798299234472):

```bash
python3 backend/seed-data/seed_cover_catalogue.py \
  --image <the real artwork>.png \
  --metadata frontend/VShield/src/DummyData/CoverImageCatalogueData.xlsx \
  --write
```

**After reseeding, invalidate** — the static behaviour uses `CachingOptimized`,
and S3 objects without `Cache-Control` get a 1-day edge TTL, so the placeholder
would otherwise be served for up to 24h:

```bash
aws cloudfront list-distributions \
  --query "DistributionList.Items[?DomainName=='d36tp8wb28b0en.cloudfront.net'].Id" --output text
aws cloudfront create-invalidation --distribution-id <id> --paths "/covers/*"
```

Checks (all passed on the merged tree at the time of writing):

```bash
ruff check backend/ && python3 -m pytest backend/tests/   # 659 passed
cd frontend/VShield && npm run build
cd infra/terraform && terraform fmt -check && terraform validate
```

`terraform` is not installed in the Codespace — `fmt` and `validate` were run
from a downloaded 1.11.4 binary (the version `terraform.yml` pins). `plan`
needs the S3 backend and credentials, so it has only ever run in Actions.

---

## 7. Known lint state

`AttachOutcomesTab.jsx` reports **9 ESLint errors — all pre-existing**. It was
10 before this work; extracting the picker into its own file removed one.
Seven are `react-hooks/static-components` ("Cannot create components during
render"): `PreviewCardShell`, `AttachButton`, `OrDivider`,
`LandingPageCatalogueModal` and `TrainingPathCatalogueModal` are declared
inside the parent component, so each render makes new function identities and
React remounts the subtree — which loses input focus and scroll position.

AGENTS.md section 6 treats frontend ESLint as advisory until the prototype's
lint debt is cleared, so CI is not blocked. **Fixing them deserves its own
PR** — it touches the landing-page and training-path pickers, which this work
does not go near.
