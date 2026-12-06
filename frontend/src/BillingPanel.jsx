import { useCallback, useEffect, useState } from "react";

const RATE = 10;

export default function BillingPanel({ organizationId, role, serviceType }) {
  const token = localStorage.getItem("unite360_token");
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json"
  };

  const [entries, setEntries] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState("");
  const [description, setDescription] = useState("");
  const [hours, setHours] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("M-Pesa");
  const [paymentReference, setPaymentReference] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const manager = ["admin", "advisor"].includes(role);
  const reviewer = ["admin", "advisor", "entrepreneur"].includes(role);

  const call = async (path, options = {}) => {
    const response = await fetch(path, {
      ...options,
      headers: { ...headers, ...(options.headers || {}) }
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Une erreur est survenue.");
    return data;
  };

  const load = useCallback(async () => {
    if (!organizationId) return;
    setLoading(true);
    setError("");
    try {
      const id = encodeURIComponent(organizationId);
      const [entryData, invoiceData] = await Promise.all([
        call(`/api/billing/entries?organizationId=${id}`),
        call(`/api/billing/invoices?organizationId=${id}`)
      ]);
      setEntries((entryData.entries || []).filter(entry => entry.service_type === serviceType));
      setInvoices(invoiceData.invoices || []);

      if (serviceType === "project") {
        const projectData = await call(`/api/projects?organizationId=${id}`);
        setProjects(Array.isArray(projectData) ? projectData : []);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [organizationId, serviceType]);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async e => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await call("/api/billing/entries", {
        method: "POST",
        body: JSON.stringify({
          organizationId,
          serviceType,
          projectId: serviceType === "project" ? projectId : null,
          description,
          hours: Number(hours)
        })
      });
      setDescription("");
      setHours("");
      setMessage("Heures déclarées. Elles sont en attente de validation.");
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const review = async (entryId, decision) => {
    setError("");
    try {
      await call(
        `/api/billing/entries/${encodeURIComponent(entryId)}/review?organizationId=${encodeURIComponent(organizationId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ decision })
        }
      );
      setMessage(decision === "approved" ? "Heures validées." : "Déclaration refusée.");
      await load();
    } catch (e) {
      setError(e.message);
    }
  };

  const createInvoice = async () => {
    setError("");
    try {
      await call("/api/billing/invoices", {
        method: "POST",
        body: JSON.stringify({ organizationId, entryIds: selectedIds })
      });
      setSelectedIds([]);
      setMessage("Facture créée à partir des heures validées.");
      await load();
    } catch (e) {
      setError(e.message);
    }
  };

  const markPaid = async invoiceId => {
    const method = window.prompt(
      "Moyen de paiement (ex. M-Pesa, Airtel Money, Orange Money, banque) :",
      paymentMethod
    );
    if (!method || method.trim().length < 2) return;

    const reference = window.prompt("Référence de transaction ou preuve de paiement :");
    if (!reference || reference.trim().length < 2) return;

    if (!window.confirm("Confirmez-vous avoir vérifié la réception effective du paiement ?")) return;

    setError("");
    try {
      await call(
        `/api/billing/invoices/${encodeURIComponent(invoiceId)}/payment?organizationId=${encodeURIComponent(organizationId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            paymentMethod: method.trim(),
            paymentReference: reference.trim()
          })
        }
      );
      setPaymentMethod(method.trim());
      setPaymentReference("");
      setMessage("Paiement vérifié et enregistré.");
      await load();
    } catch (e) {
      setError(e.message);
    }
  };

  const money = value => `${Number(value || 0).toFixed(2)} USD`;

  return (
    <section style={{ background: "#151e33", color: "#fff", border: "1px solid #34415f", borderRadius: 14, padding: 18, marginTop: 20 }}>
      <h2>Facturation des prestations</h2>
      <p style={{ color: "#aab6d3" }}>
        Gestion {serviceType === "pme" ? "PME" : "de projets"} · {RATE} USD/heure.
        Les heures sont facturées uniquement après validation.
      </p>

      {error && <p style={{ color: "#ff9999" }}>{error}</p>}
      {message && <p style={{ color: "#9be3bf" }}>{message}</p>}

      <h3>Déclarer le temps de travail</h3>
      <form onSubmit={submit}>
        {serviceType === "project" && (
          <>
            <label>Projet concerné</label>
            <select
              value={projectId}
              onChange={e => setProjectId(e.target.value)}
              required
              style={field}
            >
              <option value="">Choisir un projet</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </>
        )}

        <label>Description de la prestation</label>
        <textarea
          value={description}
          onChange={e => setDescription(e.target.value)}
          minLength={5}
          maxLength={2000}
          required
          placeholder="Décrire précisément le travail réalisé..."
          style={{ ...field, minHeight: 75 }}
        />

        <label>Nombre d'heures</label>
        <input
          type="number"
          min="0.01"
          max="24"
          step="0.01"
          value={hours}
          onChange={e => setHours(e.target.value)}
          required
          style={field}
        />

        <p style={{ color: "#aab6d3" }}>
          Montant estimé : {money(Number(hours || 0) * RATE)}
        </p>
        <button disabled={saving} style={button}>
          {saving ? "Enregistrement..." : "Déclarer les heures"}
        </button>
      </form>

      <h3>Historique des prestations</h3>
      {loading ? <p>Chargement...</p> : entries.length === 0 ? (
        <p style={{ color: "#aab6d3" }}>Aucune prestation déclarée.</p>
      ) : entries.map(entry => (
        <article key={entry.id} style={card}>
          <strong>{entry.description}</strong>
          <p>{entry.service_type === "pme" ? "Gestion PME" : "Gestion de projet"}</p>
          <p>{entry.hours} h × {RATE} USD = {money(entry.amount)}</p>
          <p>Déclaré par : {entry.submitted_name || "Utilisateur"}</p>
          <p>Statut : <strong>{entry.status}</strong></p>

          {reviewer && entry.status === "pending" && (
            <div>
              <button style={button} onClick={() => review(entry.id, "approved")}>Valider</button>
              <button style={{ ...button, background: "#9b3d4b" }} onClick={() => review(entry.id, "rejected")}>Refuser</button>
            </div>
          )}

          {manager && entry.status === "approved" && (
            <label style={{ display: "block", marginTop: 8 }}>
              <input
                type="checkbox"
                checked={selectedIds.includes(entry.id)}
                onChange={e => setSelectedIds(old =>
                  e.target.checked ? [...old, entry.id] : old.filter(id => id !== entry.id)
                )}
              /> Inclure dans une facture
            </label>
          )}
        </article>
      ))}

      {manager && selectedIds.length > 0 && (
        <button style={button} onClick={createInvoice}>
          Créer une facture ({selectedIds.length} prestation(s))
        </button>
      )}

      <h3>Factures</h3>
      {invoices.length === 0 ? (
        <p style={{ color: "#aab6d3" }}>Aucune facture créée.</p>
      ) : invoices.map(invoice => (
        <article key={invoice.id} style={card}>
          <strong>{invoice.invoice_number}</strong>
          <p>{invoice.total_hours} heures · {money(invoice.total_amount)}</p>
          <p>Statut : <strong>{invoice.status}</strong></p>
          {invoice.status === "paid" && <p>Moyen : {invoice.payment_method || "Non renseigné"} · Référence : {invoice.payment_reference || "Non renseignée"}</p>}
          {manager && invoice.status === "pending" && (
            <button style={button} onClick={() => markPaid(invoice.id)}>
              Confirmer le paiement vérifié
            </button>
          )}
        </article>
      ))}
    </section>
  );
}

const field = {
  display: "block",
  width: "100%",
  boxSizing: "border-box",
  padding: 11,
  margin: "8px 0 14px",
  borderRadius: 8,
  border: "1px solid #34415f",
  background: "#0b1020",
  color: "#fff"
};

const button = {
  padding: "10px 14px",
  margin: "5px 6px 5px 0",
  border: 0,
  borderRadius: 8,
  background: "#536dfe",
  color: "#fff",
  cursor: "pointer"
};

const card = {
  background: "#10172a",
  border: "1px solid #34415f",
  borderRadius: 9,
  padding: 13,
  margin: "10px 0"
};
