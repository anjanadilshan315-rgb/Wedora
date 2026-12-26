# Dashboard and Wedora verification history

This file records checks run after the backend code was moved into the two Next.js projects. Each new check should be appended with its date, commands, and results.

## 2026-12-24

### Result: not verified; both projects are currently blocked by missing installed dependencies

- Checked listeners on ports `3000` and `3001`: neither app was running.
- Dashboard: `npm run build` reached Next.js compilation, then failed because runtime API packages `compression`, `cors`, `express`, `helmet`, and `multer` could not be resolved.
- Wedora: `npm run build` stopped in its `prebuild` dependency check. The check reported missing API packages and their types, including `express`, `cors`, `compression`, `helmet`, `multer`, `cloudinary`, `exceljs`, `nodemailer`, `pino`, `tsx`, and `vitest`.
- `npm ls --depth=0` confirmed unmet dependencies in both projects.
- Tried `npm install --include=dev --include=optional` in Wedora to restore its locked dependencies. It produced no output and remained running for over a minute, so it was interrupted. No successful installation was confirmed.
- Older browser and shared MySQL result files exist under `Wedora/.qa/` with timestamps from 2026-12-03. They do not confirm the current state.

### Next verification steps

1. Install dependencies from each project's lockfile (`npm ci --include=dev --include=optional`).
2. Run `npm run build` in both `dashboard/` and `Wedora/`.
3. Start both apps and check `/api/v1/health` on ports `3001` and `3000`; then run the local browser check if the database and test accounts are available.
4. Append the actual outcomes here. Do not mark either app as working until those checks pass.

## 2026-12-24 follow-up

### Result: both dev servers start, but production verification is blocked by TypeScript errors and MySQL is unavailable

- Installed dependencies in both projects. Their package manifests had dependencies added without matching lockfile entries; `npm install --include=dev --include=optional --legacy-peer-deps --no-audit --no-fund` updated each lockfile and installed packages. npm needed the legacy peer option because Vitest 5.1.2 requests `@types/node` 22+ while both manifests specify `@types/node` 20.
- Dashboard `npm run lint`: passed with no warnings or errors.
- Wedora `npm run lint`: passed with 9 warnings and 0 errors.
- Dashboard production build: JavaScript compilation passed, then TypeScript failed at `src/app/(app)/customers/[id]/page.tsx` because `useParams()` may be null.
- Wedora production build: JavaScript compilation passed; TypeScript failed on nullable `useParams()` and `useSearchParams()` values across invitation, dashboard, login, and registration pages.
- Wedora invitation unit tests: 23 passed, 0 failed (basic, standard, premium, and free source tests).
- Both dev servers started. Dashboard and Wedora `/` and `/login` returned HTTP 200.
- Both `/api/v1/health` endpoints returned HTTP 503 because MySQL at `127.0.0.1:3306` was not accepting connections. DB-backed and browser integration checks were not run.
- Next.js font fetching was unavailable inside the sandbox. Wedora's build was retried outside it and compiled, then reached the TypeScript failures above. Dashboard dev mode fell back from Google Fonts and still served its pages.

### Remaining work before calling both apps fully working

1. Start the local MySQL service and confirm the `wedora` database is available.
2. Fix nullable route/search parameter handling in Dashboard and Wedora, then rerun both production builds.
3. Rerun `/api/v1/health`, the local browser flow, and the database-backed integration checks; append the results here.

## 2026-12-24 final verification

### Result: both production builds and the full local checks passed

- Fixed App Router hook typing in Dashboard and Wedora. Their app components always run under the App Router; non-null assertions now reflect that context despite the nullable compatibility types introduced by the coexisting Pages API route.
- Fixed Dashboard's permission de-duplication transform to use `Array.from(new Set(list))`, which compiles with the project's configured TypeScript target.
- Updated the shared MySQL check's default API URL to the Dashboard's embedded API at `http://localhost:3001/api/v1`.
- Dashboard `npm run build`: passed.
- Wedora `npm run build`: passed.
- Dashboard `npm run lint`: passed with 0 warnings and 0 errors.
- Wedora `npm run lint`: passed with 9 warnings and 0 errors.
- Wedora unit and isolated integration suites: 35 checks passed across Basic, Free, Standard, and Premium.
- Both production servers started successfully. `/api/v1/health` returned HTTP 200 with `database: up` on ports 3000 and 3001.
- Shared MySQL end-to-end check: 126 checks passed for all four plans.
- Local browser check in headless Edge: 58 checks passed, 0 failures, 0 runtime errors. This included customer/admin login, all main routes, invitation wizard submission, contact-message handoff, and mobile dashboard views.

Both apps passed the production and end-to-end checks. Wedora still reports the 9 lint warnings listed above; they do not fail lint or build.

## 2026-12-24 route-by-route audit

- Compared both production build route manifests with the browser route list. Every user-facing Dashboard route and Wedora route was visited, including the four published studio invitation variants. The two omitted Wedora pages, `/register` and `/invite/free`, were checked separately and returned HTTP 200.
- Checked 83 API route/method combinations without mutating data: protected customer/admin routes returned the expected 401, invalid public/auth payloads returned 422, and public read routes returned their expected statuses. All 83 matched.
- Checked 26 authenticated and public API reads across templates, customer profile/invitations/guests/email batches/wishes, admin profile/dashboard/staff/permissions/customers/invitations/guests/wishes/templates/studios/messages, and the sample workbook. All 26 passed.
- Confirmed the existing public invitation detail endpoint returned HTTP 200 for the known sample invitation.

The route and API checks supplement the 126 shared MySQL checks and 58 browser checks above. They confirm the route surface and main workflows; they do not claim every possible input or error branch has been exhaustively fuzzed.
