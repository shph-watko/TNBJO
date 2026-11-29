# Phase 1 — implemented scope and verification checklist

## Delivered code

### Application shell
- Responsive dashboard, desktop sidebar, Android bottom navigation
- Thai navigation and formal navy / champagne-gold visual system
- Font Awesome 6 icons and SweetAlert2 alerts
- Local TH Sarabun PSK font hook; the licensed font file itself is not distributed in this repository

### Authentication
- First-admin setup guarded by Worker secret SETUP_SECRET and a one-admin database constraint
- PBKDF2-SHA-256 password hashes with per-user random salt
- Random, opaque session tokens stored as SHA-256 hashes in D1
- HttpOnly, Secure, SameSite=Strict session cookie
- Login and logout endpoints

### Payment order documents
- New payment order form with payee, purpose, date, amount, payment method, tax ID, reference number, budget code, and note
- Amounts stored as integer satang
- Document number format PO-<Buddhist year>-<6-digit sequence>
- Sequence updated in D1 with one atomic UPSERT/RETURNING statement; issued numbers are not recycled
- Payment register, search, detail view
- Admin cancellation with required reason
- Audit records for issue, cancellation, settings, and branding upload

### System settings and brand asset
- Organization name, unit, address, authorized signer and position
- Garuda display checkbox
- PNG upload stored in private R2 and proxied through an authenticated Worker endpoint
- Garuda cannot be enabled until an image has been uploaded

### Actual printing
- Opens a separate document page and calls the browser's real print dialog
- 80 mm receipt template sized to a 72 mm print area
- A4 payment order template
- Thai baht text, date in Thai locale, document number and signer block
- Cancelled documents print a prominent cancellation mark
- Print-request log is stored, but it does not claim that paper physically printed
- Printer test opens the actual print dialog for a physical test page

## Intentionally not implemented in Phase 1

- Direct Bluetooth-to-JP80 ESC/POS byte transport
- Direct cutter command
- Full cheque register, bank cheque stock print, MICR / bank-specific layouts
- Multi-step approval, multi-user administration UI, role invitations
- Attachments for invoices/receipts, exports, and advanced reporting

These are not represented in the UI as working features. The sidebar identifies later modules as not yet available.

## JP80 compatibility facts supplied by the product listing

- Model JP80
- USB and Bluetooth
- ESC/POS
- Thermal, 160 mm/s
- 512 dots per line
- Print width 72 mm
- Roll width 79.5±0.5 mm
- Auto cutter (full or partial) per listing

The listing does not identify BLE GATT vs Bluetooth Classic SPP, GATT service/characteristic UUIDs, Thai code-page behavior, or the actual ESC/POS cutter profile. Therefore browser direct-print and cutter support cannot be asserted. The UI supports Chrome's actual print dialog path and explicitly does not show a fake Bluetooth-connected state.

An 80 mm receipt printer cannot output a full-size bank cheque. A landscape preview does not change its physical print width.

## Before first production use

1. Install dependencies with Node.js >=22.18.
2. Configure a private R2 bucket named tnbjo-documents.
3. Provision/bind D1 database tnbjo-db.
4. Configure the SETUP_SECRET as a Cloudflare secret; use a separate strong local value in ignored .dev.vars.
5. Apply migrations/0001_initial_schema.sql to the intended D1 database.
6. Deploy the Worker and visit the HTTPS URL.
7. Complete first-admin setup.
8. Set the organization name and signer information.
9. Upload the authority-approved Garuda PNG if required.
10. Add the licensed TH Sarabun PSK WOFF2 file at public/fonts/THSarabunPSK.woff2.
11. Print a physical test page from an Android Chrome device to the installed JP80 Android print service.
12. Obtain from the seller/manufacturer: BLE/SPP profile, GATT UUIDs (if BLE), writable characteristic, ESC/POS command profile, Thai codepage/raster guidance and cutter support. Only then implement and test direct browser Bluetooth output.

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
- A4 and 80 mm print actions invoke the real browser print dialog.
- Physical output, Thai character shape, scale, paper feed and cutter must be verified on the actual JP80; the application has not been hardware-validated yet.
- The direct BLE adapter tries the JP80H-UB candidate GATT service/characteristic documented by an external MIT SDK. The supplied listing only says JP80, so a matching submodel/firmware is not confirmed. The app reports connection failure if the service or writable characteristic is absent; it does not pretend to connect.
