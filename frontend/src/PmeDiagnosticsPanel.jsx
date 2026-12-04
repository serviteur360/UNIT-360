import { useCallback, useEffect, useState } from "react";

const API = "/api/pme/diagnostics";

export default function PmeDiagnosticsPanel({ organizationId, role }) {
  const [diagnostics, setDiagnostics] = useState([]);
  const [selected, setSelected] = useState(null);
  const [items, setItems] = useState([]);
  const [actions, setActions] = useState([]);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [confidentiality, setConfidentiality] = useState("private");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [itemDomain, setItemDomain] = useState("management");
  const [itemFindingType, setItemFindingType] = useState("difficulty");
  const [itemDescription, setItemDescription] = useState("");
  const [itemPriority, setItemPriority] = useState("medium");
  const [itemRecommendation, setItemRecommendation] = useState("");

  const [members, setMembers] = useState([]);
  const [actionTitle, setActionTitle] = useState("");
  const [actionDescription, setActionDescription] = useState("");
  const [actionItemId, setActionItemId] = useState("");
  const [actionResponsibleId, setActionResponsibleId] = useState("");
  const [actionDueDate, setActionDueDate] = useState("");


  const token = localStorage.getItem("unite360_token");

  const request = useCallback(async (path, options = {}) => {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers
      }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.message || data.error || "Une erreur est survenue.");
    }

    return data;
  }, [token]);

  const loadDiagnostics = useCallback(async () => {
    if (!organizationId) return;

    setLoading(true);
    setError("");

    try {
      const data = await request(`/organizations/${organizationId}`);
      setDiagnostics(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [organizationId, request]);

  useEffect(() => {
    loadDiagnostics();
  }, [loadDiagnostics]);

  async function createDiagnostic(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");

    try {
      await request(`/organizations/${organizationId}`, {
        method: "POST",
        body: JSON.stringify({
          title,
          summary,
          confidentiality
        })
      });

      setTitle("");
      setSummary("");
      setConfidentiality("private");
      setMessage("Diagnostic créé avec succès.");
      await loadDiagnostics();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function openDiagnostic(diagnostic) {
    setLoading(true);
    setError("");
    setMessage("");

    try {
      const [details, diagnosticItems, diagnosticActions, memberData] =
        await Promise.all([
          request(`/${diagnostic.id}`),
          request(`/${diagnostic.id}/items`),
          request(`/${diagnostic.id}/actions`),
          request(`/organizations/${organizationId}/members`)
        ]);

      setSelected(details);
      setItems(Array.isArray(diagnosticItems) ? diagnosticItems : []);
      setActions(Array.isArray(diagnosticActions) ? diagnosticActions : []);
      setMembers(Array.isArray(memberData.members) ? memberData.members : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function createItem(event) {
    event.preventDefault();
    if (!selected) return;

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const created = await request(`/${selected.id}/items`, {
        method: "POST",
        body: JSON.stringify({
          domain: itemDomain,
          findingType: itemFindingType,
          description: itemDescription,
          priority: itemPriority,
          recommendation: itemRecommendation || null
        })
      });

      setItems(current => [...current, created]);
      setItemDescription("");
      setItemRecommendation("");
      setItemPriority("medium");
      setMessage("Constat enregistré avec succès.");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function createAction(event) {
    event.preventDefault();
    if (!selected) return;

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const created = await request(`/${selected.id}/actions`, {
        method: "POST",
        body: JSON.stringify({
          title: actionTitle,
          description: actionDescription || null,
          itemId: actionItemId || null,
          responsibleUserId: actionResponsibleId || null,
          dueDate: actionDueDate || null,
          status: "pending"
        })
      });

      setActions(current => [...current, created]);
      setActionTitle("");
      setActionDescription("");
      setActionItemId("");
      setActionResponsibleId("");
      setActionDueDate("");
      setMessage("Action de suivi enregistrée avec succès.");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function closeDiagnostic() {
    setSelected(null);
    setItems([]);
    setActions([]);
    setError("");
    setMessage("");
  }

  const currentUser = (() => {
    try {
      return JSON.parse(localStorage.getItem("unite360_user")) || null;
    } catch {
      return null;
    }
  })();

  const isAuthor = selected?.created_by === currentUser?.id;

  const canManage = isAuthor ||
    (selected?.confidentiality === "organization" &&
      ["admin", "advisor"].includes(role));

  const statusLabels = {
    draft: "Brouillon",
    active: "En cours",
    completed: "Terminé",
    open: "Ouvert",
    in_progress: "En cours",
    resolved: "Résolu",
    pending: "En attente",
    cancelled: "Annulée"
  };

  return (
    <section className="pme-card" style={{ marginTop: 20 }}>
      <div className="pme-row">
        <h3>Diagnostics PME</h3>
        {selected && (
          <button className="pme-button pme-secondary"
            onClick={closeDiagnostic}>
            ← Diagnostics
          </button>
        )}
      </div>
      {error && <p className="pme-error">{error}</p>}
      {message && <p style={{ color: "#22c55e" }}>{message}</p>}

      {!selected && (
        <>
          <form onSubmit={createDiagnostic}>
            <h4>Nouveau diagnostic</h4>
            <input
              className="pme-input"
              placeholder="Titre du diagnostic"
              value={title}
              onChange={e => setTitle(e.target.value)}
              maxLength={160}
              required
            />
            <textarea
              className="pme-input"
              placeholder="Résumé et objectif"
              value={summary}
              onChange={e => setSummary(e.target.value)}
              maxLength={2000}
              rows={3}
            />
            <select
              className="pme-input"
              value={confidentiality}
              onChange={e => setConfidentiality(e.target.value)}
            >
              <option value="private">Privé — auteur uniquement</option>
              <option value="organization">Partagé avec les membres actifs</option>
            </select>

            <button className="pme-button" type="submit" disabled={saving}>
              {saving ? "Création..." : "Créer le diagnostic"}
            </button>
          </form>

          <h4>Diagnostics disponibles</h4>

          {loading ? (
            <p className="pme-muted">Chargement...</p>
          ) : diagnostics.length === 0 ? (
            <p className="pme-muted">
              Aucun diagnostic accessible pour cette PME.
            </p>
          ) : (
            diagnostics.map(diagnostic => (
              <div className="pme-item" key={diagnostic.id}>
                <strong>{diagnostic.title}</strong>
                <p className="pme-muted">
                  {diagnostic.confidentiality === "private"
                    ? "Privé"
                    : "Partagé"}
                </p>
                <p className="pme-muted">
                  Statut : {statusLabels[diagnostic.status] || diagnostic.status}
                </p>
                <button
                  className="pme-button"
                  onClick={() => openDiagnostic(diagnostic)}
                >
                  Ouvrir
                </button>
              </div>
            ))
          )}
        </>
      )}

      {selected && (
        <div>
          <h4>{selected.title}</h4>
          <p>{selected.summary || "Aucun résumé fourni."}</p>
          <p className="pme-muted">
            Confidentialité : {selected.confidentiality === "private"
              ? "Privé"
              : "Partagé"}
          </p>

          {canManage && (
            <form onSubmit={createItem}>
              <h4>Ajouter un constat</h4>

              <select
                className="pme-input"
                value={itemDomain}
                onChange={e => setItemDomain(e.target.value)}
              >
                <option value="management">Gestion</option>
                <option value="finance">Finances</option>
                <option value="sales">Ventes</option>
                <option value="operations">Opérations</option>
                <option value="human_resources">Ressources humaines</option>
                <option value="strategy">Stratégie</option>
              </select>

              <select
                className="pme-input"
                value={itemFindingType}
                onChange={e => setItemFindingType(e.target.value)}
              >
                <option value="strength">Point fort</option>
                <option value="difficulty">Difficulté</option>
              </select>

              <textarea
                className="pme-input"
                placeholder="Décrire le constat"
                value={itemDescription}
                onChange={e => setItemDescription(e.target.value)}
                maxLength={3000}
                rows={3}
                required
              />

              <select
                className="pme-input"
                value={itemPriority}
                onChange={e => setItemPriority(e.target.value)}
              >
                <option value="low">Priorité faible</option>
                <option value="medium">Priorité moyenne</option>
                <option value="high">Priorité élevée</option>
                <option value="critical">Priorité critique</option>
              </select>

              <textarea
                className="pme-input"
                placeholder="Recommandation proposée (facultatif)"
                value={itemRecommendation}
                onChange={e => setItemRecommendation(e.target.value)}
                maxLength={3000}
                rows={3}
              />

              <button className="pme-button" type="submit" disabled={saving}>
                {saving ? "Enregistrement..." : "Enregistrer le constat"}
              </button>
            </form>
          )}

          <h4>Constats du diagnostic</h4>
          {items.length === 0 ? (
            <p className="pme-muted">Aucun constat enregistré.</p>
          ) : (
            items.map(item => (
              <div className="pme-item" key={item.id}>
                <strong>{item.description}</strong>
                <p>Domaine : {item.domain}</p>
                <p>Type : {item.finding_type === "strength"
                  ? "Point fort" : "Difficulté"}</p>
                <p>Priorité : {item.priority}</p>
                <p>
                  Recommandation : {item.recommendation || "Aucune"}
                </p>
                <p className="pme-muted">
                  Statut : {statusLabels[item.status] || item.status}
                </p>
              </div>
            ))
          )}

          <h4>Actions de suivi</h4>
          {actions.length === 0 ? (
            <p className="pme-muted">Aucune action enregistrée.</p>
          ) : (
            actions.map(action => (
              <div className="pme-item" key={action.id}>
                <strong>{action.title}</strong>
                <p>{action.description || "Aucune description."}</p>
                <p>Responsable : {action.responsible_username || "Non désigné"}</p>
                <p>
                  Échéance : {action.due_date || "Non définie"}
                </p>
                <p className="pme-muted">
                  Statut : {statusLabels[action.status] || action.status}
                </p>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}
