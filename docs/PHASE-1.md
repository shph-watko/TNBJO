# Phase 1 — implemented scope and verification checklist

## Delivered code

### Application shell
- Responsive dashboard, desktop sidebar, Android bottom navigation
- Thai navigation and formal navy / champagne-gold visual system
- Font Awesome 6 icons and SweetAlert2 alerts
- Local TH Sarabun PSK font hook; the licensed font file itself is not distributed in this repository

### Authentication and access
- First-admin setup guarded by Worker secret SETUP_SECRET and a one-admin database constraint
- PBKDF2-SHA-256 password hashes with per-user random salt
- Random opaque session tokens stored as SHA-256 hashes in D1
- HttpOnly, Secure, SameSite=Strict session cookie
- Login and logout endpoints
- Financial record creation and cancellation permissions checked in the Worker

### Payment order documents
- New payment order form with payee, purpose, date, amount, payment method, tax ID, reference number, budget code and note
- Amounts stored as integer satang
- Document number format PO-<Buddhist year>-<6-digit sequence>
- Sequence allocated using atomic D1 UPSERT/RETURNING; issued numbers are never recycled
- Payment register, search, detail view
- Admin cancellation with required reason; document record remains in the database
- Audit records for issuance, cancellation, settings and branding upload

### System settings and brand asset
- Organization name, unit, address, authorized signer and position
- Garuda display checkbox
- PNG upload stored in private R2 and proxied through authenticated Worker endpoint
- Garuda cannot be enabled until an image has been uploaded

### Actual printing

**Android Chrome browser print**
- Opens a real document page and invokes the device's real browser print dialog
- 80 mm receipt template sized to 72 mm printable width
- A4 payment order template
- Thai baht text, Thai date, document number and signature blocks
- Cancelled documents display a cancellation watermark
- Browser print dialog request is recorded but does not prove the paper printed

**Direct Web Bluetooth BLE**
- `src/printer.js` implements a BLE GATT connection adapter and ESC/POS raster transport
- Uses the candidate JP80H-UB service UUID `49535343-fe7d-4ae5-8fa9-9fafd205e455`
- Uses the candidate writable characteristic UUID `49535343-8841-43f4-a8d4-ecbe34729bb3`
- Uses Chrome's actual Bluetooth chooser, GATT connect, primary-service and characteristic discovery
- Verifies writable characteristic properties before showing connected state
- Renders the actual saved payment document as a 512-dot raster image
- Transfers ESC/POS bytes in paced 100-byte chunks
- Sends paper feed and full-cut ESC/POS command after the image data
- Records a `bluetooth_transfer_completed` event only after the browser write sequence resolves
- Reports an error if the candidate GATT service/characteristic is missing; it does not fake successful connection

The BLE UUIDs above are documented in a third-party MIT-licensed printer SDK for the **JP80H-UB** model profile. The supplied product listing only says **JP80** and does not show the H-UB suffix or Bluetooth profile. The user's exact hardware variant is therefore not yet confirmed. The app's candidate-profile transport is implemented, but it has not been tested against the physical unit.

A Bluetooth transfer completion means bytes were written to the BLE characteristic. It does not prove the thermal head printed them, that paper fed correctly, or that the cutter physically moved. Physical acceptance testing is mandatory.

## Intentionally not implemented in Phase 1

- Full cheque register, cheque number lifecycle, bank-specific cheque stock print, MICR / magnetic character and bank-specific layouts
- Multi-step approval, multi-user administration UI, invitations and permissions administration UI
- Attachments for invoices/receipts, exports and advanced reporting
- Financial disbursement reconciliation, bank statement matching and cleared-cheque state

These are not shown as functioning modules. Sidebar labels for future modules are marked as later-phase items.

## JP80 compatibility facts supplied by the product listing

- Model JP80
- USB and Bluetooth
- ESC/POS
- Thermal, 160 mm/s
- 512 dots per line
- Print width 72 mm
- Roll width 79.5±0.5 mm
- Auto cutter (full or partial) per listing

The listing does not identify BLE GATT vs Bluetooth Classic SPP, GATT service/characteristic UUIDs, Thai code-page behavior or the actual ESC/POS cutter profile.

A third-party MIT SDK has a JP80H-UB profile using the candidate UUIDs listed above. TNBJO tries this profile. If the user's printer does not expose the same service and writable characteristic, the connection will fail visibly and it will not send document bytes. Ask the vendor for the Bluetooth profile and GATT UUIDs if that happens.

An 80 mm receipt printer cannot output a full-size bank cheque. A landscape preview does not change its physical print width.

## Current Cloudflare deployment status

- Worker `tnbjo` is deployed to `https://tnbjo.hr-phonixcenter.workers.dev`.
- D1 binding `DB` targets `tnbjo-db`.
- R2 binding `DOCS` targets `tnbjo-documents`.
- Secret binding `SETUP_SECRET` is present; its value is intentionally not recorded in the repository.
- The `workers.dev` subdomain is enabled and Preview URLs are disabled.
- Deployment metadata and bindings have been confirmed through the Cloudflare API. HTTP rendering was not independently tested from the execution environment.

## Before first production use

1. Install dependencies with Node.js >=22.18.
2. Configure a private R2 bucket named tnbjo-documents.
3. Provision/bind D1 database tnbjo-db.
4. Configure SETUP_SECRET as a Cloudflare Worker secret; use a separate strong local value in ignored .dev.vars.
5. Apply migrations/0001_initial_schema.sql to the intended D1 database.
6. Deploy the Worker and visit the HTTPS URL.
7. Complete first-admin setup.
8. Set the organization name and signer information.
9. Upload the authority-approved Garuda PNG if required.
10. Add the licensed TH Sarabun PSK WOFF2 file at public/fonts/THSarabunPSK.woff2.
11. On Android Chrome, enable Bluetooth, open the Printer Center and select Connect JP80. Confirm that the candidate GATT service and writable characteristic are found.
12. Print a test page. Verify Thai characters, darkness, paper feed, printed width and cutter operation on the actual device.
13. If the candidate service is not found, obtain the exact BLE/SPP profile and UUIDs from the seller/manufacturer. Do not use direct printing until the proper profile is integrated and tested.

## Manual acceptance checks

- First visit shows one-time admin setup only if the database has no admin.
- Admin can sign in and sign out.
- Wrong credentials are rejected.
- Dashboard counts match SQL data; new databases show zero records rather than demo transactions.
- Creating a payment order writes one database record and audit row, and returns one unique document number.
- Repeated saves create unique sequence values.
- Search results match document number, payee and purpose.
- Detail page displays the saved record.
- Only admin can cancel; cancellation requires a reason and retains document history.
- Settings are persisted in D1.
- Garuda upload persists in R2 and remains private behind authenticated access.
- Browser A4 and 80 mm print actions invoke the real browser print dialog.
- Direct BLE connection only reports connected after service/characteristic discovery succeeds.
- BLE test print sends bytes only after a real GATT connection.
- Actual printed page, Thai glyphs, size, feed and cutter behavior must be visually verified on the JP80; the application has not been hardware-validated.
