-- Phase 2: approval workflow, cheque register, and administration
ALTER TABLE payment_orders
  ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'not_required'
  CHECK (approval_status IN ('not_required','pending_review','pending_approval','approved','rejected'));

ALTER TABLE payment_orders
  ADD COLUMN approval_completed_at TEXT;

ALTER TABLE payment_orders
  ADD COLUMN approval_completed_by TEXT REFERENCES users(id);

CREATE INDEX IF NOT EXISTS payment_orders_approval
  ON payment_orders(approval_status, document_date DESC);

CREATE TABLE IF NOT EXISTS payment_approvals (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payment_orders(id),
  step_no INTEGER NOT NULL CHECK (step_no IN (1, 2)),
  step_name TEXT NOT NULL,
  required_role TEXT NOT NULL CHECK (required_role IN ('reviewer','admin')),
  status TEXT NOT NULL CHECK (status IN ('waiting','pending','approved','rejected','skipped')),
  action_by TEXT REFERENCES users(id),
  comments TEXT,
  created_at TEXT NOT NULL,
  acted_at TEXT,
  UNIQUE(payment_id, step_no)
);

CREATE INDEX IF NOT EXISTS payment_approvals_queue
  ON payment_approvals(required_role, status, created_at);

CREATE TABLE IF NOT EXISTS cheque_register (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL UNIQUE REFERENCES payment_orders(id),
  cheque_no TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  bank_branch TEXT,
  account_name TEXT,
  cheque_date TEXT NOT NULL,
  amount_satang INTEGER NOT NULL CHECK (amount_satang > 0),
  status TEXT NOT NULL DEFAULT 'prepared'
    CHECK (status IN ('prepared','issued','cleared','void')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  issued_at TEXT,
  cleared_at TEXT,
  void_reason TEXT,
  UNIQUE(bank_name, cheque_no)
);

CREATE INDEX IF NOT EXISTS cheque_register_date
  ON cheque_register(cheque_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS cheque_register_status
  ON cheque_register(status, cheque_date DESC);
