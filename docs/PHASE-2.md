# Phase 2 — approvals, cheque register, user administration and reports

## Delivered

### 1. Two-step payment approval

New payment orders are created with:
- Document status: issued (the document has been issued by TNBJO)
- Approval status: pending_review

The approval chain is:
1. Reviewer — checks the document, payee, purpose and payment details.
2. Admin — performs final approval after the reviewer has approved.

The backend stores one payment_approvals row per step. The first row starts as pending, the second starts as waiting and becomes pending only after step 1 is approved.

Rejection requires a reason of at least five characters. A rejected document is not silently deleted and keeps the approval history. A fresh document must be created to restart the process; a return-for-correction/resubmission state is not included yet.

A creator cannot act as the reviewer in step 1. If an admin created the document, a different reviewer must complete step 1 before the admin can take the final step. This ensures at least one independent review of an admin-created document.

### 2. Cheque register

A cheque can be registered only when:
- The related payment order uses payment method cheque
- The document is not cancelled
- Approval status is approved
- No cheque is already registered for the payment

The payment amount is copied from the approved payment order; the cheque register does not allow an operator to key a different amount.

Fields:
- Cheque number
- Bank
- Branch (optional)
- Account name (optional)
- Cheque date
- Related payment order and amount

Status transitions:
- prepared → issued or void
- issued → cleared or void
- cleared and void are terminal in this phase

Voiding a cheque requires a reason. Cheque number is unique within the bank name, and each payment order can have one cheque register entry.

Important: issued and cleared are manually recorded workflow statuses. The application is not connected to the bank and does not receive bank confirmation or statement data. The cheque register does not print bank cheque stock, MICR characters or bank-specific cheque layouts.

### 3. User administration

Admins can:
- Create finance, reviewer and viewer accounts
- Set initial password (minimum 12 characters)
- Change non-admin roles
- Activate/deactivate non-admin accounts
- Reset a user's password

Password hashes use PBKDF2-SHA-256 with 100,000 iterations to remain within Cloudflare Workers Web Crypto support. Passwords are never returned by the users API. Resetting a password or changing a user's role/status revokes existing sessions for that account.

The application currently keeps a single admin account. Additional admin accounts are not created from the UI.

### 4. Payment reports

The report screen supports:
- Date range
- Payment method
- Approval status
- Count of documents
- Total amount in satang/baht
- Approved and pending totals
- Detail rows linked back to payment documents
- CSV export with UTF-8 BOM and spreadsheet formula-injection escaping

The report shows issued payment documents, excluding cancelled documents. The current endpoint returns at most 2,000 records per query.

## Roles

| Role | Intended access |
|---|---|
| admin | Full system configuration, user management, final approval, cancellation, cheque entry/status |
| finance | Create payment orders, register/update cheques, view payment register and reports |
| reviewer | Review step 1, read payment details and reports |
| viewer | Read payment/cheque registers and reports |

API role checks are performed in the Worker; hiding menu links is not the security boundary.

## D1 schema added

Migration 0002_phase2_workflow_cheques.sql:
- Adds payment_orders.approval_status, approval_completed_at, approval_completed_by
- Creates payment_approvals
- Creates cheque_register
- Adds indexes for approval queue and cheque status/date

Existing Phase 1 payment records default to not_required; they are not retroactively pushed into the new approval queue. An admin or finance user can open an old payment detail and use the Submit for approval action to create the two approval steps for that legacy document. Only newly created payment orders enter pending_review automatically.

## Cloudflare deployment

The Phase 2 migration has been applied to the TNBJO production D1 database. The d1_migrations tracking table has been populated with migration names 0001_initial_schema.sql and 0002_phase2_workflow_cheques.sql to prevent a later CLI migration run from trying to reapply already-applied changes.

The Worker tnbjo was redeployed with the Phase 2 API and UI modules. Existing D1, R2 and SETUP_SECRET bindings were retained.

## Acceptance checklist

- Create a finance user and a reviewer user from the admin account.
- Sign in as finance and create a new payment order.
- Confirm the document appears in the review queue but not the final admin queue.
- Sign in as reviewer, approve the document, and confirm the admin queue receives it.
- Sign in as admin and approve the document.
- For the legacy Phase 1 cheque document, open its detail page as admin/finance and submit it into the new approval process; complete reviewer and admin steps before registering its cheque number.
- Confirm approval status becomes approved and both steps have actor/time metadata.
- Create a cheque-method payment, complete both approval steps, and register its cheque number.
- Check that the cheque amount matches the approved payment order and cannot be changed through the cheque form.
- Mark cheque as issued, then cleared; verify terminal state.
- Test cheque void with a required reason.
- Create a viewer account and verify that write endpoints reject it.
- Change a user's role or deactivate the account and verify old sessions are revoked.
- Filter reports by date, method and approval state; export CSV and check Thai text in a spreadsheet.

Phase 2 code and Worker deployment were completed, but these end-to-end acceptance checks still need to be run with the admin, finance and reviewer accounts on the actual site. Do not treat a successful Cloudflare deployment as a substitute for workflow validation by the organization.
