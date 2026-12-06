import { useCallback, useEffect, useState } from "react";
import PmeDiagnosticsPanel from "./PmeDiagnosticsPanel.jsx";
import BillingPanel from "./BillingPanel.jsx";

const initialForm = {
  name: "",
  sector: "",
  legal_form: "",
  manager_name: "",
  phone: "",
  email: "",
  address: "",
  employee_count: ""
};

function displayRole(role) {
  const labels = {
    admin: "Administrateur",
    advisor: "Conseiller",
    entrepreneur: "Entrepreneur",
    member: "Membre"
  };

  return labels[role] || role || "Non renseigné";
}

function formatDate(value) {
  if (!value) return "Non renseigné";

  const normalized = /^[0-9]{4}-[0-9]{2}-[0-9]{2}/.test(value)
    && !/[zZ]|[+-][0-9]{2}:[0-9]{2}$/.test(value)
      ? value.replace(" ", "T") + "Z"
      : value;

  const date = new Date(normalized);

  if (Number.isNaN(date.getTime())) return value;

  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Africa/Lubumbashi",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);

  const get = type => parts.find(p => p.type === type)?.value || "";

  return `${get("day")}/${get("month")}/${get("year")} à ${get("hour")}:${get("minute")}`;
}

const sectors = [
  "Commerce général",
  "Agroalimentaire",
  "Agriculture",
  "Transport",
  "Construction",
  "Services",
  "Artisanat",
  "Technologie",
  "Autre"
];

export default function PmePanel({ onBack }) {
  const [pmes, setPmes] = useState([]);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({ ...initialForm });
  const [mode, setMode] = useState("list");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");


  const token = localStorage.getItem("unite360_token");
  const completenessFields = [
    ["name", "Nom de la PME"],
    ["sector", "Secteur d'activité"],
    ["legal_form", "Forme juridique"],
    ["manager_name", "Responsable"],
    ["phone", "Téléphone"],
    ["email", "Email"],
    ["address", "Adresse"],
    ["employee_count", "Nombre d'employés"]
  ];

  const filledFields = completenessFields.filter(([key]) => {
    const value = selected?.[key];
    return value !== null && value !== undefined
      && String(value).trim() !== "";
  });

  const completeness = Math.round(
    (filledFields.length / completenessFields.length) * 100
  );

  const missingFields = completenessFields
    .filter(([key]) => {
      const value = selected?.[key];
      return value === null || value === undefined
        || String(value).trim() === "";
    })
    .map(([, label]) => label);


  const request = useCallback(async (url, options = {}) => {
    const response = await fetch(url, {
      ...options,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        Authorization: `Bearer ${token}`,
        ...options.headers
      }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        data.error ||
        `Erreur HTTP ${response.status} (${response.statusText}) : ${JSON.stringify(data)}`
      );
    }

    return data;
  }, [token]);

  const loadPmes = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const data = await request("/api/pme");
      setPmes(data.pmes || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [request]);

  async function loadHistory(id) {
    setHistoryError("");
    setHistory([]);

    try {
      const data = await request(`/api/pme/${id}/history`);
      setHistory(data.history || []);
    } catch (err) {
      setHistoryError(err.message);
    }
  }

  useEffect(() => {
    loadPmes();
  }, [loadPmes]);

  async function openDetails(id) {
    setLoading(true);
    setError("");
    setMessage("");

    try {
      const data = await request(`/api/pme/${id}`);
      setSelected(data.pme);
      setMode("detail");
        await loadHistory(id);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function startCreate() {
    setSelected(null);
    setForm({ ...initialForm });
    setError("");
    setMessage("");
    setMode("create");
  }

  function startEdit() {
    if (!selected) return;

    setForm({
      name: selected.name || "",
      sector: selected.sector || "",
      legal_form: selected.legal_form || "",
      manager_name: selected.manager_name || "",
      phone: selected.phone || "",
      email: selected.email || "",
      address: selected.address || "",
      employee_count: selected.employee_count ?? ""
    });

    setError("");
    setMessage("");
    setMode("edit");
  }

  function change(event) {
    const { name, value } = event.target;
    setForm(previous => ({ ...previous, [name]: value }));
    setError("");
  }

  function backToList() {
    setSelected(null);
    setHistory([]);
    setHistoryError("");
    setMode("list");
    setError("");
    setMessage("");
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");

    const payload = {
      ...form,
      employee_count:
        form.employee_count === ""
          ? null
          : Number(form.employee_count)
    };

    try {
      if (mode === "create") {
        const data = await request("/api/pme", {
          method: "POST",
          body: JSON.stringify(payload)
        });

        await loadPmes();

        if (data.pme?.id) {
          const detail = await request(`/api/pme/${data.pme.id}`);
          setSelected(detail.pme);
          setMode("detail");
          await loadHistory(data.pme.id);
        }

        setMessage(data.message || "PME créée avec succès.");
      } else if (mode === "edit" && selected) {
        const data = await request(`/api/pme/${selected.id}`, {
          method: "PUT",
          body: JSON.stringify(payload)
        });

        setSelected({
          ...data.pme,
          role: selected.role
        });

        await loadPmes();
        setMode("detail");
        await loadHistory(selected.id);
        setMessage(data.message || "PME modifiée avec succès.");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const filteredPmes = pmes.filter(pme =>
    [pme.name, pme.sector, pme.manager_name]
      .some(value =>
        (value || "").toLowerCase().includes(search.toLowerCase())
      )
  );

  const canEdit =
    selected && ["admin", "advisor"].includes(selected.role);

  return (
    <section style={{
      maxWidth: 1140,
      margin: "28px auto 70px",
      padding: "0 20px",
      color: "#ffffff",
      fontFamily: "Arial, sans-serif"
    }}>
      <style>{`
        .pme-card {
          background: #131a2e;
          border: 1px solid #293450;
          border-radius: 15px;
          padding: 20px;
          margin-top: 20px;
        }
        .pme-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit,minmax(180px,1fr));
          gap: 14px;
        }
        .pme-stat {
          background: #172342;
          border: 1px solid #293450;
          border-radius: 12px;
          padding: 20px;
        }
        .pme-stat strong {
          display: block;
          font-size: 30px;
          margin-bottom: 8px;
        }
        .pme-muted {
          color: #9da7bd;
          line-height: 1.5;
        }
        .pme-button {
          padding: 11px 16px;
          border: 0;
          border-radius: 9px;
          background: #667eea;
          color: white;
          font-weight: bold;
          cursor: pointer;
        }
        .pme-secondary {
          background: transparent;
          border: 1px solid #465273;
        }
        .pme-field {
          box-sizing: border-box;
          width: 100%;
          padding: 12px;
          margin-top: 7px;
          border: 1px solid #394766;
          border-radius: 8px;
          background: #0e1528;
          color: white;
          font: inherit;
        }
        .pme-label {
          display: block;
          margin-bottom: 15px;
          color: #dce3f5;
        }
        .pme-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
        }
        .pme-error,.pme-success {
          padding: 12px;
          border-radius: 8px;
          margin: 15px 0;
        }
        .pme-error { background: #3c202b; color: #ffb3bd; }
        .pme-success { background: #17372f; color: #9df0c8; }
        .pme-item {
          padding: 16px 0;
          border-bottom: 1px solid #293450;
        }
        .pme-details {
          display: grid;
          grid-template-columns: repeat(auto-fit,minmax(200px,1fr));
          gap: 12px;
        }
        .pme-detail {
          background: #0e1528;
          border: 1px solid #293450;
          border-radius: 9px;
          padding: 14px;
          overflow-wrap: anywhere;
        }
        .pme-detail small {
          display: block;
          color: #9da7bd;
          margin-bottom: 7px;
        }
        @media(max-width:600px) {
          .pme-card { padding: 14px; }
        }
      `}</style>

      <div className="pme-row">
        <div>
          <p style={{ color: "#8ea2ff", letterSpacing: 2 }}>
            MODULE 01 · UNITÉ 360
          </p>
          <h1>Gestion des PME</h1>
          <p className="pme-muted">
            Enregistrer, retrouver et accompagner les entreprises.
          </p>
        </div>

        <button className="pme-button pme-secondary" onClick={onBack}>
          ← Retour à l’accueil
        </button>
      </div>

      {error && <div className="pme-error">⚠️ {error}</div>}
      {message && <div className="pme-success">✓ {message}</div>}

      {mode === "list" && (
        <>
          <div className="pme-grid">
            <div className="pme-stat">
              <strong>{pmes.length}</strong>
              <span className="pme-muted">PME accessibles</span>
            </div>
            <div className="pme-stat">
              <strong>{new Set(pmes.map(p => p.sector)).size}</strong>
              <span className="pme-muted">Secteurs représentés</span>
            </div>
            <div className="pme-stat">
              <strong>{pmes.filter(p => p.role === "advisor").length}</strong>
              <span className="pme-muted">PME suivies comme conseiller</span>
            </div>
          </div>

          <div className="pme-row" style={{ marginTop: 28 }}>
            <h2>Répertoire des entreprises</h2>
            <button className="pme-button" onClick={startCreate}>
              + Ajouter une PME
            </button>
          </div>

          <input
            className="pme-field"
            style={{ marginBottom: 15 }}
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Rechercher une PME ou un responsable..."
          />

          <div className="pme-card">
            {loading ? (
              <p className="pme-muted">Chargement des PME...</p>
            ) : filteredPmes.length === 0 ? (
              <p className="pme-muted">Aucune PME trouvée.</p>
            ) : (
              filteredPmes.map(pme => (
                <div className="pme-item" key={pme.id}>
                  <div>
                    <strong>{pme.name}</strong>
                    <p className="pme-muted">
                      {pme.sector} · {displayRole(pme.role)}
                    </p>
                    {pme.manager_name && (
                      <small className="pme-muted">
                        Responsable : {pme.manager_name}
                      </small>
                    )}
                  </div>

                  <button
                    className="pme-button pme-secondary"
                    onClick={() => openDetails(pme.id)}
                  >
                    Consulter →
                  </button>
                </div>
              ))
            )}
          </div>
        </>
      )}

      {(mode === "create" || mode === "edit") && (
        <div className="pme-card">
          <div className="pme-row">
            <h2>
              {mode === "create" ? "Enregistrer une PME" : "Modifier la PME"}
            </h2>
            <button className="pme-button pme-secondary" onClick={backToList}>
              Annuler
            </button>
          </div>

          <p className="pme-muted">
            Les champs marqués d'un astérisque sont obligatoires.
          </p>

          <form onSubmit={submit}>
<div className="pme-details">
              <label className="pme-label">
                Nom de la PME *
                <input
                  className="pme-field"
                  name="name"
                  value={form.name}
                  onChange={change}
                  required
                  maxLength="150"
                />
              </label>

              <label className="pme-label">
                Secteur d'activité *
                <select
                  className="pme-field"
                  name="sector"
                  value={form.sector}
                  onChange={change}
                  required
                >
                  <option value="">Choisir un secteur</option>
                  {sectors.map(sector => (
                    <option key={sector} value={sector}>{sector}</option>
                  ))}
                </select>
              </label>

              <label className="pme-label">
                Forme juridique
                <input className="pme-field" name="legal_form"
                  value={form.legal_form} onChange={change}
                  placeholder="Ex. SARL, établissement..." />
              </label>

              <label className="pme-label">
                Responsable
                <input className="pme-field" name="manager_name"
                  value={form.manager_name} onChange={change} />
              </label>

              <label className="pme-label">
                Téléphone
                <input className="pme-field" name="phone"
                  value={form.phone} onChange={change} />
              </label>

              <label className="pme-label">
                Email
                <input className="pme-field" type="email" name="email"
                  value={form.email} onChange={change} />
              </label>

              <label className="pme-label">
                Adresse
                <input className="pme-field" name="address"
                  value={form.address} onChange={change} />
              </label>

              <label className="pme-label">
                Nombre d'employés
                <input className="pme-field" type="number" min="0" step="1"
                  name="employee_count" value={form.employee_count}
                  onChange={change} />
              </label>
            </div>

            <button className="pme-button" type="submit" disabled={saving}>
              {saving ? "Enregistrement..." :
                mode === "create" ? "Enregistrer la PME" :
                "Sauvegarder les modifications"}
            </button>
          </form>
        </div>
      )}

      {mode === "detail" && selected && (
        <div className="pme-card">
          <div className="pme-row">
            <div>
              <p style={{ color: "#8ea2ff", fontSize: 12 }}>
                FICHE ENTREPRISE
              </p>
              <h2 style={{ margin: "5px 0" }}>{selected.name}</h2>
              <p className="pme-muted">{selected.sector}</p>
            </div>

            <div className="pme-row">
              {canEdit && (
                <button className="pme-button" onClick={startEdit}>
                  Modifier
                </button>
              )}

              <button className="pme-button pme-secondary" onClick={backToList}>
                ← Liste
              </button>
            </div>
          </div>

                      <div className="pme-card" style={{ marginTop: 16 }}>
              <div className="pme-row">
                <strong>Complétude de la fiche</strong>
                <strong>{completeness}%</strong>
              </div>

              <div style={{
                height: 10,
                background: "#26334f",
                borderRadius: 10,
                overflow: "hidden",
                marginTop: 10
              }}>
                <div style={{
                  width: `${completeness}%`,
                  height: "100%",
                  background: completeness === 100 ? "#22c55e" : "#8ea2ff",
                  borderRadius: 10,
                  transition: "width 0.3s ease"
                }} />
              </div>

              <p className="pme-muted" style={{ marginTop: 10 }}>
                {filledFields.length} information(s) renseignée(s) sur 8.
              </p>

              {missingFields.length > 0 ? (
                <p className="pme-muted">
                  À compléter : {missingFields.join(", ")}.
                </p>
              ) : (
                <p style={{ color: "#22c55e" }}>
                  ✓ Fiche complète : toutes les informations sont renseignées.
                </p>
              )}
            </div>

            <div className="pme-details">
            {[
              ["Forme juridique", selected.legal_form],
              ["Responsable", selected.manager_name],
              ["Téléphone", selected.phone],
              ["Email", selected.email],
              ["Adresse", selected.address],
              ["Nombre d'employés", selected.employee_count],
              ["Rôle dans cette PME", displayRole(selected.role)],
              ["Date de création", formatDate(selected.created_at)],
              ["Dernière modification", formatDate(selected.updated_at)]
            ].map(([label, value]) => (
              <div className="pme-detail" key={label}>
                <small>{label}</small>
                <strong>
                  {value === null || value === undefined || value === ""
                    ? "Non renseigné" : value}
                </strong>
              </div>
            ))}
          </div>

            <div className="pme-card" style={{ marginTop: 16 }}>
              <h3 style={{ marginTop: 0 }}>Historique des activités</h3>

              {historyError ? (
                <p className="pme-error">{historyError}</p>
              ) : history.length === 0 ? (
                <p className="pme-muted">
                  Aucune activité enregistrée pour cette PME.
                </p>
              ) : (
                <div>
                  {history.map(entry => {
                    const actionLabel =
                      entry.action === "pme_created"
                        ? "Création de la PME"
                        : entry.action === "pme_updated"
                          ? "Modification de la PME"
                          : entry.action;

                    const labels = {
                      name: "Nom",
                      sector: "Secteur",
                      legal_form: "Forme juridique",
                      manager_name: "Responsable",
                      phone: "Téléphone",
                      email: "Email",
                      address: "Adresse",
                      employee_count: "Nombre d’employés"
                    };

                    return (
                      <div className="pme-item" key={entry.id}>
                        <strong>{actionLabel}</strong>
                        <p className="pme-muted">Par : {entry.actor}</p>
                        <p className="pme-muted">Date : {formatDate(entry.date)}</p>
                        {entry.metadata?.modified_fields?.length > 0 && (
                          <p>
                            Champs modifiés :{" "}
                            {entry.metadata.modified_fields
                              .map(field => labels[field] || field)
                              .join(", ")}.
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          <PmeDiagnosticsPanel organizationId={selected.id} role={selected.role} />
        <BillingPanel organizationId={selected.id} role={selected.role} serviceType="pme" />
        </div>
      )}
    </section>
  );
}
