import { db } from "./connection.js";

db.exec(`
CREATE TABLE IF NOT EXISTS service_entries (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  service_type TEXT NOT NULL CHECK(service_type IN ('pme','project')),
  project_id TEXT,
  description TEXT NOT NULL,
  hours REAL NOT NULL CHECK(hours > 0),
  hourly_rate REAL NOT NULL DEFAULT 10 CHECK(hourly_rate = 10),
  amount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','approved','rejected','invoiced','paid')),
  submitted_by TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(organization_id) REFERENCES organizations(id),
  FOREIGN KEY(project_id) REFERENCES projects(id),
  FOREIGN KEY(submitted_by) REFERENCES users(id),
  FOREIGN KEY(approved_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS service_invoices (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  invoice_number TEXT NOT NULL UNIQUE,
  total_hours REAL NOT NULL,
  hourly_rate REAL NOT NULL DEFAULT 10,
  total_amount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','paid','cancelled')),
  created_by TEXT NOT NULL,
  paid_by TEXT,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(organization_id) REFERENCES organizations(id),
  FOREIGN KEY(created_by) REFERENCES users(id),
  FOREIGN KEY(paid_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS service_invoice_items (
  invoice_id TEXT NOT NULL,
  service_entry_id TEXT NOT NULL UNIQUE,
  PRIMARY KEY(invoice_id, service_entry_id),
  FOREIGN KEY(invoice_id) REFERENCES service_invoices(id),
  FOREIGN KEY(service_entry_id) REFERENCES service_entries(id)
);

CREATE INDEX IF NOT EXISTS idx_service_entries_org
ON service_entries(organization_id, status);

CREATE INDEX IF NOT EXISTS idx_service_invoices_org
ON service_invoices(organization_id, created_at);
`);


const invoiceColumns = db.prepare("PRAGMA table_info(service_invoices)").all();
if (!invoiceColumns.some(column => column.name === "payment_method")) {
  db.exec("ALTER TABLE service_invoices ADD COLUMN payment_method TEXT");
}
if (!invoiceColumns.some(column => column.name === "payment_reference")) {
  db.exec("ALTER TABLE service_invoices ADD COLUMN payment_reference TEXT");
}

console.log("Facturation horaire PME et Projets initialisée.");
