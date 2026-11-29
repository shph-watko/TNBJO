# Deployment and first-use guide

## Requirements

- Node.js 22.18 or newer
- npm
- Cloudflare account with Workers, D1 and R2 access
- GitHub repository access
- HTTPS URL for browser use
- Android phone with Chrome and Bluetooth enabled for direct BLE test

The project uses the Cloudflare Vite plugin v2 beta and Cloudflare's cf CLI with cloudflare.config.ts. Do not add a Wrangler config to this project unless intentionally migrating the toolchain.

## Local preparation

1. Clone the repository and install dependencies:
   ```sh
   npm install
   ```
2. Copy .dev.vars.example to .dev.vars.
3. Set SETUP_SECRET to a long random string in .dev.vars.
4. Generate Worker types and build:
   ```sh
   npm run typecheck
   npm run build
   ```
5. Run local development with npm run dev.
6. Use the local D1 database attached to the DB binding. Check available local D1 identifiers with:
   ```sh
   cf d1 list --local
   ```
7. Apply local migrations using the ID shown by the local list:
   ```sh
   cf d1 migrations apply <LOCAL_DATABASE_ID> --dir migrations --local
   ```

## Cloudflare resources

- D1 binding: DB -> tnbjo-db. Confirm the D1 resource and its database ID for the intended account/environment.
- R2 binding: DOCS -> tnbjo-documents. Create this bucket before deployment; R2 bindings refer to existing buckets.

Before applying migrations, confirm the selected account, environment and D1 database ID. Do not apply production migrations to local or staging by mistake.

## Secret handling

SETUP_SECRET is declared as a required Worker secret. Set it in the Cloudflare deployment environment using the Cloudflare dashboard or the supported cf CLI secret command.

Never commit:
- .dev.vars
- .secrets*.json or any file containing real secrets
- Cloudflare API tokens
- user passwords

The .dev.vars.example file contains a placeholder only; do not use it as a real setup secret.

## Deploy

1. Authenticate using cf auth login.
2. Confirm D1 and R2 resources exist in the intended account.
3. Run npm run typecheck and npm run build.
4. Deploy with npm run deploy (or cf deploy).
5. Retrieve the actual D1 database ID with cf d1 list.
6. Apply migrations:
   ```sh
   cf d1 migrations apply <DATABASE_ID> --dir migrations
   ```
7. Open the Worker URL over HTTPS.
8. Complete first-admin setup with the same SETUP_SECRET configured on the Worker.
9. Enter the actual organization name, address and signer data.
10. Upload an authorized Garuda PNG only if the organization is permitted to use it.

## Existing Cloudflare deployment

The initial Worker is deployed as `tnbjo` at:

`https://tnbjo.hr-phonixcenter.workers.dev`

The Cloudflare account has the following TNBJO resources:
- D1: `tnbjo-db`, database ID `b07ad567-1e28-4050-99ea-ddfc44591249`
- R2: `tnbjo-documents`
- Worker bindings: `DB`, `DOCS`, and secret binding `SETUP_SECRET`
- `workers.dev` is enabled; Preview URLs are disabled.

The Worker serves the HTML/CSS/JS through module-backed responses, including the Phase 2 browser module /src/phase2.js, and delegates API requests to src/index.js. The Worker remains named tnbjo; keep the current D1/R2/secret bindings unchanged when redeploying.

## Database migration tracking

Both migrations have already been applied to the TNBJO D1 database. The d1_migrations table is seeded with 0001_initial_schema.sql and 0002_phase2_workflow_cheques.sql so future cf d1 migrations apply runs do not reapply them. For a new environment, apply all migrations normally from the migrations/ directory.

## Phase 2 workflow setup

After the admin account is available, use the จัดการผู้ใช้งาน menu to create at least one reviewer account and one finance account. New payment orders require reviewer step 1 and admin final approval. Without an active reviewer account, newly created documents will remain in the review queue. Existing Phase 1 documents have approval status not_required; open an old document as admin/finance and use the Submit for approval action when it should be processed under the new workflow.

## Updated print layout

The latest Worker print templates use a horizontal header within the normal 80 mm roll feed, with Garuda at the upper-left, organization information to the right, high-contrast raster for direct BLE printing, and blank signature areas before each signature line. The A4 browser-print document requests landscape orientation. The font family is set to TH Sarabun PSK, but the licensed WOFF2 file must be installed at `public/fonts/THSarabunPSK.woff2`; until then the browser uses the configured fallback fonts.

## First physical print

### Direct Bluetooth path
- On Android, open the HTTPS Worker URL in Chrome.
- Complete one-time admin setup and enter organization settings.
- Turn on Bluetooth and power on the JP80 with paper loaded.
- Open TNBJO Printer Center and tap Connect JP80.
- Select the device from Chrome's Bluetooth chooser.
- The app will look for the candidate JP80H-UB GATT service and writable characteristic. The product listing only says JP80; match is not confirmed.
- If it connects, run the BLE test-print action.
- Verify Thai glyphs, actual paper width, raster darkness, feed and cutter operation.
- If service/characteristic lookup fails, ask the seller for the actual BLE/SPP profile, GATT UUIDs, write mode and ESC/POS cutter/raster specification. Do not claim a direct connection until the exact profile is added and tested.

### Android print-service fallback
- Open a real payment record in TNBJO.
- Select the Chrome print action for A4 or 80 mm.
- Chrome opens the Android print dialog. Select JP80 only if the device/print service exposes it.
- Confirm physical output and scale on paper.

A successful BLE write means the browser transferred ESC/POS bytes to the GATT characteristic. It does not prove that the thermal head printed or that the cutter moved. A print-dialog request also does not prove a page emerged. Verify each on the actual unit.

## Bluetooth protocol note

The candidate GATT UUIDs in the app come from the JP80H-UB profile in the third-party MIT-licensed BlumiBTPrinterSDK. The exact printer shown by the user may be a different JP80 variant or Bluetooth Classic SPP device. Chrome Web Bluetooth uses BLE GATT; it is not a generic Classic SPP socket.

## Production readiness

Phase 1 and Phase 2 are an initial implementation, not independent financial-system certification. Before real financial use, validate access controls, backups/restore, document policy, audit retention, legal form requirements and security with the organization. Add multi-user approval workflow and review operational permissions before wider deployment.
