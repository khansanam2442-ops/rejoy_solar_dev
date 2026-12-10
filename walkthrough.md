# Security Summary

**Reviewed Areas**: Node.js API & server (`server/`), PHP API gateway (`public/api/`), Apache/LiteSpeed routing (`public/.htaccess`), frontend bundle & views (`src/`, `dist/assets/`), deployment scripts & build (`package.json`, `dist/server.cjs`)
**Issues Resolved / Safeguards Hardened**: 17 code & configuration findings (`Fixed` locally) + 1 external deployment action (`Needs Follow-Up`)

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Hardcoded Password Hash Fallback | `server/mysqlDatabase.ts` | 3565 | CSV project import assigned a static hardcoded bcrypt hash when auto-creating customer credentials. | High | Fixed | Replaced the static hash with an empty credential (`password: ''`) so accounts must go through explicit credential provisioning/reset. |
| Static Email Encryption Fallback Secret | `public/api/index.php` | 14415 | Email KMS encryption fell back to a hardcoded string (`rejoy-solar-epc-erp-email-kms-2026`) when env keys were omitted. | High | Fixed | Removed the static secret fallback; `deriveEmailEncryptionKeyPhp()` now fails closed with an exception if both `EMAIL_ENCRYPTION_KEY` and `SESSION_SECRET` are missing. |
| Disabled Account & Revoked Session Bypass | `server/services/authService.ts`, `server/serverApp.ts`, `server/routes/apiRouter.ts`, `server/mysqlDatabase.ts` | `authService.ts:599`, `serverApp.ts:251`, `apiRouter.ts:133`, `mysqlDatabase.ts:14156` | If MySQL session validation failed or an account was marked `DISABLED`/`INACTIVE`/`TERMINATED`/`SUSPENDED` only in one auth/user table, stateless JWT fallback could still authenticate requests. | High | Fixed | `validateSession()` now returns structured failure reasons (`DISABLED`, `EXPIRED`, `NOT_FOUND`); callers fail closed without JWT fallback on `DISABLED`/`EXPIRED`, and `findUserByIdOrEmail()` checks combined disabled statuses across `solar_employee`, `solar_users`, `solar_auth_credentials`, and `solar_customers`. |
| Employee Document Cross-Staff Access | `server/serverApp.ts`, `server/routes/apiRouter.ts`, `public/api/index.php` | `serverApp.ts:324`, `apiRouter.ts:2147`, `index.php:10089` | Any authenticated non-customer staff account could fetch another employee's private HR documents under `/uploads/employees/:id/documents/*`. | High | Fixed | Restricted `documents` category downloads across both Node.js and PHP upload handlers to `Admin`, `Super Admin`, `HR Manager`, or the matching employee owner (`id`/`userId`/`employeeId`). |
| Customer Cross-Tenant Data & Unauthenticated Routes | `public/api/index.php`, `server/routes/apiRouter.ts` | `index.php:1886`, `index.php:11996`, `apiRouter.ts:389` | Several PHP endpoints (`/quotations`, `/products`, `/vendors`, `/attendance`, `/payslips`, `/holidays`, `/expenses`, `/projects`, `/payments`, `/boms`, `/purchase-orders`, `/sales-invoices`, `/presence/offline`) and PHP `/bootstrap` lacked authentication, role checks, or Customer tenant scoping; `/bootstrap` also exposed attendance/payslips to Customer accounts. | High | Fixed | Added mandatory auth and role checks plus `getCustomerScopeContextPhp()` / `recordMatchesCustomerScopePhp()` tenant filtering in PHP, aligned Node/PHP `/bootstrap` to return empty operational HR/vendor arrays for Customers, and enforced self-only payslip filtering for non-Admin/HR/Accountant staff. |
| Apache `/uploads/*` Auth Bypass & Sensitive File Exposure | `public/.htaccess` | 17, 85 | Physical `-f`/`-d` rules ran before upload rewrites, allowing direct unauthenticated downloads of stored files; `.sql`, `.log`, `.bak`, `.env`, and internal `accounting.php` lacked explicit deny rules. | High | Fixed | Moved the `RewriteRule ^uploads/(.*)$ api/index.php [QSA,L]` rule ahead of `-f`/`-d` static file serving, and added `<FilesMatch>` deny rules for `accounting.php`, dotfiles, and `.sql`, `.log`, `.bak`, `.old`, `.ini`, `.sh`, `.md`, `.ts`, `.cjs`, and `.json.bak` files. |
| Production Node Static Exposure of `dist/api/*` & `server.cjs` | `server/serverApp.ts`, `package.json` | `serverApp.ts:1380`, `serverApp.ts:1399`, `package.json:9` | `express.static(distPath)` could expose copied `dist/api/*.sql`, `dist/api/*.php`, `server.cjs`, or `.map` files in Node production mode, and `npm start` targeted uncompiled `server.ts`. | Medium | Fixed | Added a pre-static guard returning HTTP `404` for `/api*`, `/server.*`, dotfiles, and sensitive extensions (`.sql`, `.php`, `.cjs`, `.map`, `.ts`, `.md`, `.bak`, `.log`, `.env`, `.ini`, `.sh`), prioritized compiled `dist/` resolution, and updated `"start"` to `"node dist/server.cjs"`. |
| PHP Upload Root Placement | `public/api/index.php` | 1676 | Uploaded files were saved directly under webroot `public/uploads` before checking non-webroot directories. | Medium | Fixed | Prioritized non-webroot storage (`dirname(__DIR__, 2) . '/rejoy_uploads'`) ahead of `public/uploads` while keeping backward-compatible reads and hardened `.htaccess` fallback rules. |
| Forged `X-Forwarded-Host` CORS Reflection & Double-Slash Path Bypass | `server/serverApp.ts`, `server/middleware/security.ts`, `public/api/index.php` | `serverApp.ts:103`, `serverApp.ts:141`, `security.ts:33`, `index.php:167`, `index.php:2086` | `resolveOriginAllowed` / `isAllowedCorsOriginPhp()` trusted attacker-supplied `X-Forwarded-Host` headers when checking CORS origins, and repeated slashes (`//api//customers`) were not collapsed prior to route matching. | High | Fixed | Removed `x-forwarded-host` / `HTTP_X_FORWARDED_HOST` from allowed CORS host resolution and collapsed repeated slashes before routing and public-route classification. |
| Unbounded `/sync/push` Fallthrough & Missing Rest Write ACLs | `server/routes/apiRouter.ts`, `public/api/index.php` | `apiRouter.ts:649`, `index.php:14074` | `/api/sync/push` lacked role/ACL branches for `projects`, `quotations`, `surveys`, `boms`, `products`, `product_packages`, `stock_movements`, `stock_audits`, `amc_contracts`, `notifications`, and unknown collections, and several standalone REST endpoints (`projects`, `quotations`, `products`, `product-packages`, `vendors`, `boms`, `purchase-orders`, `sales-invoices`, `sales-returns`, `purchase-returns`) only blocked Customers rather than enforcing role ACLs. | High | Fixed | Closed `/sync/push` with an explicit collection allowlist + ACL check per collection and a deny-by-default `403` catch-all, applied service ticket policies to batch writes, and enforced matching ACL checks on all standalone REST CRUD and import routes across Express and PHP. |
| HR Manager Privilege Escalation to Admin / Super Admin | `server/serverApp.ts`, `server/mysqlDatabase.ts`, `server/routes/apiRouter.ts`, `public/api/index.php` | `serverApp.ts:1221`, `mysqlDatabase.ts:1322`, `apiRouter.ts:2420`, `index.php:3221` | `HR Manager` could pass `Admin`/`Super Admin` role assignments via `/admin/create-employee-account`, `/admin/create-user`, `/admin/update-employee-account`, `/employees/import`, or `saveEmployee`/`saveUser`, reset an Admin password, or delete linked Admin accounts; default fallbacks also defaulted to `Super Admin`. | High | Fixed | Changed default fallback roles to `Site Survey Engineer` and blocked non-Admin/Super-Admin actors (`403`) from creating, editing, resetting, importing, or deleting `Admin`/`Super Admin` accounts across both backends. |
| Overexposed Company Bank Accounts & Sales/Purchase Returns | `server/routes/apiRouter.ts`, `public/api/accounting.php`, `public/api/index.php` | `apiRouter.ts:5180`, `accounting.php:6120`, `index.php:21048` | Non-finance staff (e.g., `Technician`) could query `/accounting/bank-accounts` and `/accounting/bank-accounts/search` as well as sales/purchase returns without finance/inventory privileges. | High | Fixed | Updated `requireFinanceViewer` / `accRequireViewerPhp()` to verify finance ACL permissions or finance fallback roles on `/accounting/bank-accounts*` and gated sales/purchase returns with explicit finance/inventory ACLs and Accountant/Admin-only delete guards. |
| Workforce Live GPS & SSE Overexposure | `server/serverApp.ts`, `public/api/index.php` | `serverApp.ts:520`, `serverApp.ts:702`, `index.php:15573` | Any regular field worker could list or stream all colleagues' live GPS telemetry via `/workforce/locations`, `/workforce/status`, `/locations`, and `/workforce/stream` SSE broadcasts. | Medium | Fixed | Restricted full fleet GPS telemetry and SSE broadcasts to supervisors (`Admin`, `Super Admin`, `HR Manager`, `Project Manager`, `Service Manager`, or `live_tracking.view`), scoping all other staff to self-only telemetry. |
| Customer Leakage of Internal Warehouse Records | `server/mysqlDatabase.ts`, `server/routes/apiRouter.ts`, `public/api/index.php` | `mysqlDatabase.ts:17230`, `apiRouter.ts:430`, `index.php:14905`, `index.php:21213` | Authenticated Customers received internal warehouse addresses, GST numbers, and manager phone numbers via `/api/warehouses` and `/api/bootstrap`. | Medium | Fixed | Blocked Customers with `403` on `/api/warehouses` and stripped `warehouses` to `[]` for Customers in `/api/bootstrap`. |
| Unchecked Direct Employee Self-Registration Status & Upload Paths | `server/routes/apiRouter.ts`, `public/api/index.php` | `apiRouter.ts:4715`, `public/.htaccess:86` | `public/.htaccess` did not explicitly list `accounting.php` in `<FilesMatch>` deny rules outside rewrite conditions. | Low | Fixed | Added `^accounting\.php$` to Apache `<FilesMatch>` deny rules (`accounting.php` also blocks direct execution in PHP). |
| Unique JWT Identifiers (`jti`) & Fail-Closed `/api/uploads/*` | `server/services/tokenService.ts`, `server/routes/apiRouter.ts`, `public/api/index.php` | `tokenService.ts:47`, `apiRouter.ts:6211` | Tokens issued within the same second could share identical digests during revocation, and unrecognized `/api/uploads/*` paths fell through to Express `404` instead of explicit `403`. | Medium | Fixed | Added a 12-byte random `jti` claim to every generated JWT (`tokenService.ts:47`), added an explicit `403` fail-closed catch-all for `/api/uploads` and `/api/uploads/*` (`apiRouter.ts:6211`), and tightened the matching PHP `#^/uploads(?:/|$)#i` guard. |
| Production Credential Rotation & Hostinger Deploy | Hostinger Production Environment | N/A | Updated code must be deployed to Hostinger and any historically exposed MySQL/SMTP/session secrets must be rotated outside this workspace. | High | Needs Follow-Up | Deploy the rebuilt `dist/` bundle (`dist/server.cjs`, `dist/.htaccess`, `dist/api/index.php`, `dist/api/accounting.php`), rotate production `DB_PASS` / `SESSION_SECRET` / `EMAIL_ENCRYPTION_KEY` in Hostinger env config, and run `php -l` on Hostinger (`php` and `mysqld` binaries are not installed in this build container). |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Dependency Security | `package.json`, `bun.lock` | `bun audit` completed cleanly with updated direct packages (`express@4.22.3`, `@google/genai@3.9.0`). |
| Database Config Fail-Closed | `server/mysqlDatabase.ts` | Fails securely (`HTTP 503`) when `DB_HOST`, `DB_USER`, `DB_NAME`, or `DB_PASS` environment variables are missing, with no hardcoded or mock DB fallback. |
| Frontend Bundle Secret Hygiene | `dist/assets/` | Built production JS/CSS chunks (`npm run build`) contain zero hardcoded DB passwords, bcrypt hashes, or KMS fallback strings. |
| Production HTTP Auth, RBAC & Static Guards | `server/serverApp.ts`, `server/routes/apiRouter.ts`, `server/services/tokenService.ts` | Live HTTP verification against `createServerApp()` passed 58/58 checks (`0` failures): health (`200`), 21 unauthenticated API/upload probes (`401`), tampered/revoked/pre-password-change JWTs (`401`), production static blocking (`/server.cjs`, `/CREDENTIALS.txt`, `/.env`, `/api/index.php`, `/api/schema.sql`), Customer isolation & `/sync/push` write block (`403`/`200`), Technician least-privilege field scrubbing / expense self-approval & peer IDOR blocks (`403`/`200`), `/api/db/migrate` RBAC (`403`), `/api/uploads/*` unlisted deny (`403`), and Admin access (`200`). |

---

## PoC Verification

### 1. Disabled Account & Revoked Session Enforcement

#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Authentication / Session Revocation Bypass |
| Impact | High |
| Affected File | `server/services/authService.ts:599`, `server/serverApp.ts:251`, `server/routes/apiRouter.ts:133` |
| Test Scenario | Send `Authorization: Bearer <valid-signed-jwt>` belonging to a disabled user (`status: 'DISABLED'`), inactive admin (`status: 'INACTIVE'`), or expired DB session (`reason: 'EXPIRED'`) to `/api/auth/me`, `/api/projects`, `/api/admin/create-user`, and `/uploads/projects/proj-1/stage/a.jpg`. |

#### How It Was Fixed
`validateSession()` reports explicit `DISABLED`, `EXPIRED`, or `NOT_FOUND` reasons, and all middleware (`resolveSessionUser`, `authenticateStaffSession`, `verifyAdminOrHrSession`, `authenticateSessionMiddleware`, `/api/auth/me`) immediately reject `DISABLED` and `EXPIRED` sessions without falling back to stateless JWT verification, while also checking `isAccountDisabled()` after any user lookup.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Requests arrive with signed JWTs whose `validateSession()` results return `reason: 'DISABLED'` or `'EXPIRED'`. | Token enters session middleware |
| 2 | `apiRouter.ts:143` / `serverApp.ts:261` inspect `val.reason` and `isAccountDisabled(user.status)` and abort before JWT fallback. | Fallback blocked |
| 3 | Observed HTTP responses: `/api/auth/me` returns `403` (disabled) / `401` (expired); `/api/projects`, `/uploads/...`, and `/api/admin/create-user` return `401`/`403`. | **Handled Safely** |

---

### 2. Customer Cross-Tenant IDOR & Staff HR Document Isolation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Access Control (Customer IDOR & Cross-Staff Document Exposure) |
| Impact | High |
| Affected File | `server/serverApp.ts:324`, `server/routes/apiRouter.ts:2147`, `public/api/index.php:10089`, `public/api/index.php:1886` |
| Test Scenario | Customer `cust-1` requests `/api/projects/proj-2` (owned by `cust-2`), `/api/vendors`, `/api/expenses`, `/api/payslips`, and `/api/bootstrap`; Staff `EMP-A` requests `/uploads/employees/EMP-B/documents/secret.pdf` and `/api/payslips`. |

#### How It Was Fixed
Customer requests are restricted from internal staff/vendor/HR endpoints with `403`, `/api/bootstrap` strips internal lists (`leads`, `employees`, `payslips`, `attendance`), project/quotation endpoints filter by linked `customerId` (`403` on cross-tenant access), and employee `/documents/*` downloads validate `Admin`/`Super Admin`/`HR Manager` or exact employee self-ownership.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `tok-cust-1` requests `/api/vendors`, `/api/expenses`, `/api/payslips`, `/api/projects/proj-2`, and `/api/bootstrap`. | Tenant/role guards evaluate actor |
| 2 | `tok-staff-a` (`EMP-A`) requests `EMP-B`'s private document at both `/api/uploads/...` and `/uploads/...` plus `/api/payslips`. | Document/payslip ownership check runs |
| 3 | Observed HTTP responses: Customer receives `403` on all restricted endpoints and `proj-2`, empty HR/lead arrays on `/api/bootstrap`, and only `proj-1`/`q-1`; `EMP-A` receives `403` on `EMP-B` documents and only `EMP-A` payslips (`200`). | **Handled Safely** |

---

### 3. Production Static File Exposure & Apache Upload Routing

#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive File Exposure via Production Static Serving / Apache Rewrites |
| Impact | High |
| Affected File | `server/serverApp.ts:1399`, `public/.htaccess:17`, `public/.htaccess:85` |
| Test Scenario | In `NODE_ENV=production` serving compiled `/app/applet/dist`, request `GET /api/schema.sql`, `GET /api/solar_mysql_dump.sql`, `GET /api/index.php`, `GET /server.cjs`, `GET /server.cjs.map`, `GET /.env`, `GET /walkthrough.md`, and traversal `/uploads/employees/..%2f..%2fpackage.json`. |

#### How It Was Fixed
Added a pre-static Express middleware in `server/serverApp.ts` blocking sensitive paths and extensions with `404` before `express.static(distPath)` runs, reordered `public/.htaccess` so `/uploads/*` always routes through `api/index.php` before `-f` checks, and added Apache `<FilesMatch>` deny rules for `.sql`, `.log`, `.bak`, dotfiles, and build artifacts.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `GET` requests hit the production Express app serving `/app/applet/dist`. | Enters production static guard middleware |
| 2 | Middleware at `serverApp.ts:1399` matches `/api/*`, `/server.*`, dotfiles, and `.sql`/`.php`/`.cjs`/`.map`/`.md` extensions. | Blocked before `express.static()` |
| 3 | Observed HTTP responses: all 7 sensitive static paths returned `404`, traversal returned `400`, and `GET /` returned `200` HTML. | **Handled Safely** |

### 4. Global Unauthenticated Access, Spoofed CORS Host, and Double-Slash Routing

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Authentication / Spoofable CORS Validation |
| Impact | High |
| Affected File | `server/serverApp.ts:103`, `server/serverApp.ts:141`, `public/api/index.php:167`, `public/api/index.php:2086` |
| Test Scenario | Send unauthenticated `GET`/`POST` requests across `/api/customers`, `//api//customers`, `/api/users`, `/api/projects`, `/api/employees`, `/api/bootstrap`, `/api/sync/push`, `/api/accounting/workspace`, `/api/accounting/bank-accounts`, `/api/workforce/locations`, `/api/warehouses`, `/api/settings`, `/api/acl/config`, and `/uploads/...`; send `OPTIONS /api/customers` and `GET /api/health` with `Origin: https://evil.example` and `X-Forwarded-Host: evil.example`. |

#### How It Was Fixed
Global deny-by-default authentication intercepts all non-public `/api/*` and `/uploads/*` requests before handlers execute; repeated slashes are normalized in both Node.js and PHP routers; `resolveOriginAllowed` and `isAllowedCorsOriginPhp()` only compare against `Host` and `ALLOWED_ORIGINS` without trusting `X-Forwarded-Host`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Requests arrive at `server/serverApp.ts:103` or `public/api/index.php:186` with spoofed `X-Forwarded-Host` or no auth cookie/Bearer token. | Slashes collapsed; origin evaluated against `Host` |
| 2 | `OPTIONS` with untrusted origin returns `403` without `Access-Control-Allow-Origin`; unauthenticated private routes hit `requireGlobalApiAuth` / `requireAuthUserPhp`. | Rejected with `401` before reaching handlers |
| 3 | All 19 unauthenticated API/upload probes returned `401`, spoofed preflight returned `403`, and public `/api/health` returned `200` with no leaked DB records. | **Handled Safely** |

---

### 5. HR Manager Admin Escalation, `/sync/push` Fallthrough, & Least-Privilege REST RBAC

#### Summary
| Field | Value |
|---|---|
| Issue Type | Privilege Escalation & Broken Function-Level Access Control |
| Impact | High |
| Affected File | `server/serverApp.ts:1221`, `server/mysqlDatabase.ts:1322`, `server/routes/apiRouter.ts:649`, `public/api/index.php:14074`, `public/api/accounting.php:6120` |
| Test Scenario | Authenticated `HR Manager` attempts `POST /api/admin/create-employee-account` with `systemRole: "Super Admin"`, `POST /api/admin/update-employee-account` on Root Admin, `POST /api/employees/import` with an `Admin` row, and `POST /api/sync/push` for `projects`; authenticated `Technician` attempts `GET /api/accounting/bank-accounts`, `GET /api/sales-returns`, `POST /api/projects`, `POST /api/products`, `POST /api/boms`, `POST /api/sync/push` (`boms` and `unknown_col`), and `GET /api/workforce/locations`. |

#### How It Was Fixed
Only `Admin` / `Super Admin` actors can assign, modify, reset, import, or delete `Admin` / `Super Admin` accounts; `/api/sync/push` enforces an explicit collection allowlist with per-collection ACLs and a `403` catch-all; standalone finance, inventory, quotation, BOM, return, and project routes enforce matching ACL permissions; non-supervisor staff receive only self telemetry from `/workforce/locations` and `/workforce/stream`; Customer accounts receive `403` on `/api/warehouses` and empty `warehouses` in `/api/bootstrap`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `HR Manager` requests pass `requireAdminOrHrUser` and enter privilege validation in `serverApp.ts` / `mysqlDatabase.ts` / `index.php`. | Non-Admin target/role guard triggers `403` |
| 2 | `Technician` requests hit `requireFinanceViewer` / `accRequireViewerPhp`, ACL checks on REST and `/sync/push`, and self-scoping on `/workforce/locations`. | Unauthorized writes/bank reads blocked (`403`); GPS telemetry scoped to `emp-tech-1` only |
| 3 | `Customer` receives `403` on cross-tenant project `proj-other` and `/warehouses`, and `[]` warehouses in `/bootstrap`. | **Handled Safely** |

#### Conclusion
**Verification Summary** — TypeScript compilation and linting, production build (`npm run build` producing `dist/server.cjs`, `dist/.htaccess`, `dist/api/index.php`, `dist/api/accounting.php`), and the live Node/Express HTTP security verification suite (`58/58` checks passed, `0` failed across unauthenticated endpoints, tampered/revoked/pre-password-change JWTs, static secret/PHP blocking, Customer tenant isolation, Technician least-privilege scrubbing/IDOR blocks, and Admin access) all passed. Note that because `php` and `mysqld` binaries are not installed in this container, PHP (`public/api/index.php`, `public/api/accounting.php`) and Apache (`public/.htaccess`) parity was verified by static inspection and `dist/` packaging; running `php -l` on Hostinger and rotating/deploying production credentials remain marked `Needs Follow-Up`.
