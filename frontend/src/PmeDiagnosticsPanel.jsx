import { useCallback, useEffect, useState } from "react";

const API = "/api/pme/diagnostics";

export default function PmeDiagnosticsPanel({ organizationId, role }) {
  const [diagnostics, setDiagnostics] = useState([]);
  const [selected, setSelected] = useState(null);
  const [items, setItems] = useState([]);
  const [actions, setActions] = useState([]);
  const [actionHistory, setActionHistory] = useState([]);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [confidentiality, setConfidentiality] = useState("private");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [transformingId, setTransformingId] = useState("");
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

  async function transformDiagnostic(diagnostic) {
    setTransformingId(diagnostic.id);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/projects/from-diagnostic", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          diagnosticId: diagnostic.id,
          organizationId
        })
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          data.error || data.message || "Impossible de transformer ce diagnostic."
        );
      }

      const projectName = data.project?.title || diagnostic.title;

      if (data.alreadyExists) {
        setMessage(
          "Le projet « " + projectName + " » existe déjà. " +
          (data.tasksExisting || 0) + " tâche(s) source déjà associée(s)."
        );
      } else {
        setMessage(
          "Projet « " + projectName + " » créé. " +
          (data.tasksCreated || 0) + " tâche(s) créée(s) à partir de " +
          (data.actionsFound || 0) + " action(s)."
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setTransformingId("");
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
          fetch(`/api/organizations/${organizationId}/members`, { headers: { Authorization: `Bearer ${token}` } }).then(async response => { const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.message || data.error || "Impossible de charger les membres."); return data; })
        ]);

      setSelected(details);
      setItems(Array.isArray(diagnosticItems) ? diagnosticItems : []);
      setActions(Array.isArray(diagnosticActions) ? diagnosticActions : []);
      const histories = await Promise.all((Array.isArray(diagnosticActions) ? diagnosticActions : []).map(action => request(`/${diagnostic.id}/actions/${action.id}/history`)));
      setActionHistory(histories.flatMap(entries => Array.isArray(entries) ? entries : []));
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
      const entries = await request(`/${selected.id}/actions/${created.id}/history`);
      setActionHistory(current => [...current, ...(Array.isArray(entries) ? entries : [])]);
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

  async function updateAction(event, actionId) {
    event.preventDefault();

    const form = event.currentTarget;
    const data = new FormData(form);

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const updated = await request(`/${selected.id}/actions/${actionId}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: data.get("status"),
          result: data.get("result") || null,
          learning: data.get("learning") || null
        })
      });

      setActions(current =>
        current.map(action => action.id === actionId ? updated : action)
      );
      const entries = await request(`/${selected.id}/actions/${actionId}/history`);
      setActionHistory(current => [...current.filter(entry => entry.action_id !== actionId), ...(Array.isArray(entries) ? entries : [])]);
      setMessage("Suivi de l'action enregistré avec succès.");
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
    setActionHistory([]);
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
                {diagnostic.confidentiality === "organization" &&
                  (diagnostic.created_by === currentUser?.id ||
                    ["admin", "advisor"].includes(role)) && (
                    <button
                      type="button"
                      className="pme-button"
                      disabled={Boolean(transformingId)}
                      onClick={() => transformDiagnostic(diagnostic)}
                      style={{ marginLeft: 8 }}
                    >
                      {transformingId === diagnostic.id
                        ? "Transformation..."
                        : "Transformer en projet"}
                    </button>
                  )}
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
          {canManage && (
            <form onSubmit={createAction}>
              <h4>Nouvelle action de suivi</h4>

              <input
                className="pme-input"
                placeholder="Intitulé de l'action"
                value={actionTitle}
                onChange={e => setActionTitle(e.target.value)}
                maxLength={160}
                required
              />

              <textarea
                className="pme-input"
                placeholder="Description de l'action"
                value={actionDescription}
                onChange={e => setActionDescription(e.target.value)}
                maxLength={3000}
                rows={3}
              />

              <select
                className="pme-input"
                value={actionItemId}
                onChange={e => {
                  const selectedItem = items.find(item => item.id === e.target.value);
                  setActionItemId(e.target.value);

                  if (selectedItem) {
                    const recommendation = selectedItem.recommendation || "";
                    setActionTitle(
                      (recommendation || selectedItem.description).slice(0, 160)
                    );
                    setActionDescription(recommendation);

                    const delays = {
                      critical: 3,
                      high: 7,
                      medium: 15,
                      low: 30
                    };

                    const due = new Date();
                    due.setDate(
                      due.getDate() + (delays[selectedItem.priority] || 15)
                    );

                    const localDate = new Date(
                      due.getTime() - due.getTimezoneOffset() * 60000
                    ).toISOString().slice(0, 10);

                    setActionDueDate(localDate);
                  }
                }}
                required
              >
                <option value="" disabled>Choisir le constat concerné</option>
                {items.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.description.slice(0, 100)}
                  </option>
                ))}
              </select>

              <select
                className="pme-input"
                value={actionResponsibleId}
                onChange={e => setActionResponsibleId(e.target.value)}
              >
                <option value="">Responsable à désigner</option>
                {members.map(member => (
                  <option key={member.id} value={member.id}>
                    {member.full_name || member.username}
                  </option>
                ))}
              </select>

              <input
                className="pme-input"
                type="date"
                value={actionDueDate}
                onChange={e => setActionDueDate(e.target.value)}
              />

              <button
                className="pme-button"
                type="submit"
                disabled={saving}
              >
                Enregistrer l'action
              </button>
            </form>
          )}
          <h4>Actions de suivi</h4>
          {actions.length === 0 ? (
            <p className="pme-muted">Aucune action enregistrée.</p>
          ) : (
            actions.map(action => (
              <div className="pme-item" key={action.id}>
                <strong>{action.title}</strong>
                {action.item_id ? (
                  <div className="pme-muted">
                    <p>
                      Constat associé : {
                        items.find(item => item.id === action.item_id)?.description
                        || "Constat introuvable."
                      }
                    </p>
                    <p>
                      Recommandation : {
                        items.find(item => item.id === action.item_id)?.recommendation
                        || "Aucune recommandation."
                      }
                    </p>
                  </div>
                ) : (
                  <p className="pme-muted">Action générale, sans constat associé.</p>
                )}
                <p>{action.description || "Aucune description."}</p>
                <p>Responsable : {action.responsible_username || "Non désigné"}</p>
                <p>
                  Échéance : {action.due_date || "Non définie"}
                </p>
                <p className="pme-muted">
                  Statut : {statusLabels[action.status] || action.status}
                </p>

                <details className="pme-history">
                  <summary>Historique du suivi ({actionHistory.filter(entry => entry.action_id === action.id).length})</summary>
                  {actionHistory.filter(entry => entry.action_id === action.id).length === 0 ? (
                    <p className="pme-muted">Aucun historique disponible.</p>
                  ) : actionHistory.filter(entry => entry.action_id === action.id).map(entry => (
                    <div className="pme-item" key={entry.id}>
                      <p>{entry.recorded_at} — {entry.recorded_by_username || "Utilisateur"}</p>
                      <p>Statut : {statusLabels[entry.status] || entry.status}</p>
                      <p>Résultat : {entry.result || "Non renseigné"}</p>
                      <p>Apprentissage : {entry.learning || "Non renseigné"}</p>
                    </div>
                  ))}
                </details>
                {canManage && (
                  <form onSubmit={event => updateAction(event, action.id)}>
                    <select
                      name="status"
                      className="pme-input"
                      defaultValue={action.status}
                    >
                      <option value="pending">En attente</option>
                      <option value="in_progress">En cours</option>
                      <option value="completed">Terminée</option>
                      <option value="cancelled">Annulée</option>
                    </select>

                    <textarea
                      name="result"
                      className="pme-input"
                      defaultValue={action.result || ""}
                      placeholder="Résultat obtenu"
                      maxLength={3000}
                      rows={3}
                    />

                    <textarea
                      name="learning"
                      className="pme-input"
                      defaultValue={action.learning || ""}
                      placeholder="Apprentissage tiré"
                      maxLength={3000}
                      rows={3}
                    />

                    <button
                      className="pme-button"
                      type="submit"
                      disabled={saving}
                    >
                      Enregistrer le suivi
                    </button>
                  </form>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}
