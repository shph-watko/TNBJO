# TNBJO Architecture

## Proposed runtime

- Frontend: React + TypeScript + Vite (single-page web application)
- Hosting/API: Cloudflare Workers + Static Assets
- Database: Cloudflare D1 (SQLite)
- Attachments: Cloudflare R2 (optional in initial prototype)
- Source control: GitHub
- UI: Font Awesome, SweetAlert2, TH Sarabun PSK
- Printer integration: browser-side adapter; no printer credentials on the server

The first implementation should remain a browser-based web app. Do not package it as a native Android application.

## Suggested project layout

```
src/
  app/
  components/
  features/
    dashboard/
    payments/
    payees/
    cheques/
    approvals/
    reports/
    settings/
    printer/
  lib/
  styles/
  types/
functions/
  api/
migrations/
docs/
public/
  fonts/
  images/
```

## Core domain entities

- users, roles, permissions
- organizations, departments
- payees, bank_accounts
- payment_orders, payment_order_items
- payment_vouchers
- cheque_register
- approval_steps, approval_actions
- attachments
- document_sequences
- system_settings
- print_jobs
- audit_logs

## Initial D1 schema outline

The detailed migrations must enforce foreign keys, uniqueness, indexes, and status transitions. Monetary values should be stored as integer satang, not floating-point numbers.

### payment_orders
- id (UUID/text primary key)
- document_no (unique)
- document_date (ISO date)
- payee_id
- purpose
- total_amount_satang (integer)
- payment_method (cheque/bank_transfer/cash)
- status (draft/submitted/under_review/approved/rejected/paid/cancelled)
- created_by
- created_at, updated_at

### cheque_register
- id
- cheque_no
- bank_id
- bank_account_id
- payee_id
- issue_date
- amount_satang
- payment_order_id
- status (draft/issued/cleared/void/stopped)
- created_at, updated_at

### approval_actions
- id
- document_type
- document_id
- actor_user_id
- action (submit/approve/reject/return/cancel)
- comment
- created_at

### audit_logs
- id
- actor_user_id
- action
- entity_type
- entity_id
- before_json
- after_json
- created_at

Use append-only audit records; do not silently rewrite approval history.

## Document numbering

Document sequences must be updated atomically in a D1 transaction/batch-safe design. The sequence key should include document type, organization, and fiscal year. Once a document has been issued, do not reuse its number after cancellation.

## Approval workflow

1. Creator prepares a draft.
2. Creator submits the document.
3. Assigned reviewer checks required fields and attachments.
4. Authorized approver approves, rejects, or returns it for correction.
5. Payment operator records the actual disbursement and supporting reference.
6. Every transition is recorded in approval_actions and audit_logs.

Approval permissions must be enforced server-side. Hiding buttons in the frontend is not authorization.

## Print design

Keep print rendering independent of payment workflow and printer transport:

- Document templates produce a print model.
- Preview renderer supports 80 mm roll receipt, A4 and landscape cheque preview.
- Printer adapter handles connection, encoding and ESC/POS operations.
- Web Bluetooth adapter is only enabled after discovering a compatible BLE GATT service and writable characteristic.
- Classic Bluetooth SPP cannot be assumed to work via Web Bluetooth.
- Add a preflight test (connect, query/known test payload where supported, short test print) before production usage.
- Thai text may require raster/image printing depending on printer code page and firmware.
- Cutter command must be configurable and sent only when the printer supports it.

## Security baseline

- Authentication required for all financial records.
- Role-based and organization-scoped authorization checked on each API.
- Strong server-side validation and parameterized SQL.
- CSRF protections for cookie-authenticated mutations.
- Rate limits on authentication and sensitive actions.
- Secrets stored as Cloudflare Worker secrets, never committed.
- Sensitive actions (approval, cheque void, document cancellation, permission changes) require audit events.
- Restrict access to attachments and apply content-type/size validation.
- Backups and restoration must be tested.
- Do not put real bank account or citizen identity data in demo fixtures.

## Legal / operational boundary

A generated cheque preview or cheque register is not itself a bank-issued negotiable instrument. Real cheque production must follow the bank's prescribed cheque stock, magnetic/optical specifications where applicable, and authorized signatory process. Thermal 80 mm receipt printers must not be represented as capable of printing a full-size bank cheque.
