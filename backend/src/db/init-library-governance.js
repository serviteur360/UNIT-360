import { db } from "./connection.js";

function addColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    console.log(`Ajout : ${table}.${column}`);
  }
}

try {
  addColumn("publications", "rights_holder", "TEXT");
  addColumn("publications", "rights_basis", "TEXT");
  addColumn("publications", "rights_confirmed", "INTEGER NOT NULL DEFAULT 0");
  addColumn("publications", "subscription_allowed", "INTEGER NOT NULL DEFAULT 0");
  addColumn("publications", "individual_sale_allowed", "INTEGER NOT NULL DEFAULT 0");
  addColumn("publications", "rights_confirmed_at", "TEXT");

  addColumn("publication_authors", "rights_confirmed", "INTEGER NOT NULL DEFAULT 0");
  addColumn("publication_authors", "consent_subscription", "INTEGER NOT NULL DEFAULT 0");
  addColumn("publication_authors", "consent_sale", "INTEGER NOT NULL DEFAULT 0");
  addColumn("publication_authors", "consent_at", "TEXT");

  addColumn("publications", "review_round", "INTEGER NOT NULL DEFAULT 1");
  addColumn("editorial_reviews", "review_round", "INTEGER NOT NULL DEFAULT 1");
  db.exec("CREATE INDEX IF NOT EXISTS idx_editorial_reviews_round ON editorial_reviews(publication_id, review_round, reviewer_id)");

  console.log("Gouvernance des droits éditoriaux initialisée.");
} finally {
  db.close();
}
