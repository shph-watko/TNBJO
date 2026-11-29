# Deployment and first-use guide

## Requirements

- Node.js 22.18 or newer
- npm
- Cloudflare account with Workers, D1 and R2 access
- GitHub repository access
- HTTPS URL for browser use

The project uses the Cloudflare Vite plugin v2 beta and Cloudflare's cf CLI with cloudflare.config.ts. Do not add a Wrangler config to this project unless intentionally migrating the toolchain.

## Local preparation

1. Clone the repo and install:
   npm install
2. Copy .dev.vars.example to .dev.vars.
3. Set SETUP_SECRET to a long random string in .dev.vars.
4. Generate Worker types / build:
   npm run typecheck
   npm run build
5. Run local development with npm run dev.
6. Use the local D1 database attached to the DB binding. Check available local D1 identifiers with:
   cf d1 list --local
7. Apply local migrations using the ID shown by the local list:
   cf d1 migrations apply <LOCAL_DATABASE_ID> --dir migrations --local

## Cloudflare resources

- D1 binding: DB -> tnbjo-db. The D1 binding is declared by name; cf can provision an automatically provisioned D1 resource when deploying, or you can create/link it explicitly and use its database ID when applying migrations.
- R2 binding: DOCS -> tnbjo-documents. Create this bucket before deployment; R2 binding names refer to an existing bucket.

Before applying migrations, confirm the selected account, environment, and D1 database ID. Do not apply production migrations to the local or staging database by mistake.

## Secret handling

SETUP_SECRET is declared as a required Worker secret. Set it in the Cloudflare deployment environment, for example through the Cloudflare dashboard's Worker settings, or pass a private secrets file to cf deploy using the supported --secrets-file option.

Never commit:
- .dev.vars
- .secrets.json or any file containing real secrets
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
   cf d1 migrations apply <DATABASE_ID> --dir migrations
7. Open the Worker URL over HTTPS.
8. Complete first-admin setup with the same SETUP_SECRET configured on the Worker.
9. Enter the actual organization name/address/signer data.
10. Upload an authorized Garuda PNG only if the organization is permitted to use it.

## First physical print

- On Android, open the HTTPS Worker URL in Chrome.
- Complete one-time admin setup and enter organization settings.
- Use a real record that has been created in this database.
- On the record detail page, select A4 or 80 mm.
- Chrome opens the real Android print dialog. Choose the JP80 only if it is exposed by an installed Android print service or driver.
- Confirm actual paper size, margins, Thai glyph rendering, print density and cutter operation on paper.

For direct Bluetooth printing, use the Center Printer menu, press Connect JP80, select the device, and ensure the expected GATT service and writable characteristic are found. Test-print first. The candidate profile is specifically documented for JP80H-UB; the supplied listing only names JP80, so hardware match remains unverified.

A successful Bluetooth send means the browser wrote ESC/POS bytes into the BLE characteristic. It does not prove the paper physically printed or the cutter moved. Verify on the actual unit.

## Bluetooth direct-print gate

Do not claim or enable direct Web Bluetooth printing until the JP80 seller/manufacturer supplies:
- Bluetooth profile: BLE GATT or Bluetooth Classic SPP
- GATT service UUID and writable characteristic UUID (for BLE)
- Supported ESC/POS command set / firmware
- Thai text code page or raster image printing support
- Cutter control command and cut mode

Web Bluetooth in Chrome connects through BLE GATT. It is not a generic Classic SPP socket. If the JP80 is SPP-only, direct browser printing requires another manufacturer-supported bridge or service.

## Production readiness

Phase 1 is an initial implementation, not an independent financial-system certification. Before real financial use, validate access controls, backups/restore, document policy, audit retention, legal form requirements, and security with the organization. Add multi-user/approval workflow and review operational permissions before wider deployment.
