import { useCallback, useEffect, useState } from "react";

const styles = {
  page: { maxWidth: 1100, margin: "30px auto", padding: 20, color: "#fff" },
  panel: {
    background: "#151e33", border: "1px solid #34415f",
    borderRadius: 14, padding: 20, marginBottom: 18
  },
  input: {
    width: "100%", padding: 12, marginTop: 8, marginBottom: 12,
    borderRadius: 8, border: "1px solid #34415f",
    background: "#0b1020", color: "#fff", boxSizing: "border-box"
  },
  button: {
    padding: "10px 15px", borderRadius: 8, border: 0,
    background: "#536dfe", color: "#fff", cursor: "pointer",
    margin: "5px 7px 5px 0"
  },
  secondary: { background: "#34415f" },
  card: {
    background: "#10172a", border: "1px solid #34415f",
    borderRadius: 10, padding: 15, marginTop: 12
  },
  muted: { color: "#aab6d3" },
  error: { color: "#ff9999", marginBottom: 12 },
  success: { color: "#8ee0ae", marginBottom: 12 }
};

export default function CooperationsPanel({ userId, onBack }) {
  const token = localStorage.getItem("unite360_token");
  const storageKey = `unite360_workspace_org_${userId}`;

  const [organizations, setOrganizations] = useState([]);
  const [organizationId, setOrganizationId] = useState("");
  const [cooperations, setCooperations] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [sentInvitations, setSentInvitations] = useState([]);
  const [availableOrganizations, setAvailableOrganizations] = useState([]);
  const [selected, setSelected] = useState(null);
  const [commitments, setCommitments] = useState([]);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [cooperationType, setCooperationType] = useState("organizational");
  const [inviteOrganizationId, setInviteOrganizationId] = useState("");
  const [commitmentDescription, setCommitmentDescription] = useState("");
  const [commitmentType, setCommitmentType] = useState("productive");
  const [evidenceReference, setEvidenceReference] = useState("");
  const [mandateId, setMandateId] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json"
  };

  const request = useCallback(async (url, options = {}) => {
    const response = await fetch(url, {
      ...options,
      headers: { ...headers, ...(options.headers || {}) }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || "Une erreur est survenue.");
    }

    return data;
  }, [token]);

  const loadCooperations = useCallback(async () => {
    const data = await request("/api/cooperations/mine");
    setCooperations(data.cooperations || []);
  }, [request]);

  const loadInvitations = useCallback(async () => {
    const data = await request("/api/cooperations/invitations/mine");
    setInvitations(data.invitations || []);
  }, [request]);

  const loadCommitments = useCallback(async (id) => {
    const data = await request(`/api/cooperations/${encodeURIComponent(id)}/commitments`);
    setCommitments(data.commitments || []);
  }, [request]);

  const loadDetail = useCallback(async (id) => {
    const encodedId = encodeURIComponent(id);
    const [data, availableData, sentData] = await Promise.all([
      request(`/api/cooperations/${encodedId}`),
      request(`/api/cooperations/${encodedId}/organizations/available`),
      request(`/api/cooperations/${encodedId}/invitations`)
    ]);
    setSelected(data);
    setAvailableOrganizations(availableData.organizations || []);
    setSentInvitations(sentData.invitations || []);
    setInviteOrganizationId("");
    await loadCommitments(id);
  }, [request, loadCommitments]);

  useEffect(() => {
    let active = true;

    async function initialize() {
      try {
        const data = await request("/api/organizations/mine");
        if (!active) return;

        const items = data.organizations || [];
        setOrganizations(items);

        const savedId = localStorage.getItem(storageKey);
        const chosen = items.find(org => org.id === savedId) || items[0];

        if (chosen) {
          setOrganizationId(chosen.id);
          localStorage.setItem(storageKey, chosen.id);
        }

        await Promise.all([loadCooperations(), loadInvitations()]);
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    initialize();
    return () => { active = false; };
  }, [request, storageKey, loadCooperations, loadInvitations]);

  async function refresh() {
    await Promise.all([loadCooperations(), loadInvitations()]);
    if (selected?.cooperation?.id) {
      await loadDetail(selected.cooperation.id);
    }
  }

  async function runAction(action) {
    setSaving(true);
    setError("");
    setMessage("");

    try {
      await action();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function createCooperation(event) {
    event.preventDefault();

    await runAction(async () => {
      const data = await request("/api/cooperations", {
        method: "POST",
        body: JSON.stringify({
          organizationId,
          title,
          description,
          cooperationType
        })
      });

      setTitle("");
      setDescription("");
      setMessage(data.message || "Proposition créée.");
      await refresh();
      await loadDetail(data.cooperationId);
    });
  }

  async function expressInvitationInterest(id, expression) {
    await runAction(async () => {
      const data = await request(
        `/api/cooperations/invitations/${encodeURIComponent(id)}/interest`,
        {
          method: "POST",
          body: JSON.stringify({ expression })
        }
      );
      setMessage(data.message);
      await refresh();
    });
  }

  async function officialInvitationResponse(id, decision) {
    const mandateId = window.prompt(
      "Identifiant du mandat vérifié (portée accept_participation) :"
    );
    if (!mandateId || !mandateId.trim()) return;

    await runAction(async () => {
      const data = await request(
        `/api/cooperations/invitations/${encodeURIComponent(id)}/official-response`,
        {
          method: "POST",
          body: JSON.stringify({ decision, mandateId: mandateId.trim() })
        }
      );
      setMessage(data.message);
      await refresh();
    });
  }

  async function startNegotiation(id) {
    await runAction(async () => {
      const data = await request(`/api/cooperations/${encodeURIComponent(id)}/start`, {
        method: "POST",
        body: JSON.stringify({})
      });
      setMessage(data.message);
      await refresh();
    });
  }

  async function inviteOrganization(event) {
    event.preventDefault();

    if (!selected?.cooperation?.id) return;

    await runAction(async () => {
      const data = await request(
        `/api/cooperations/${encodeURIComponent(selected.cooperation.id)}/invitations`,
        {
          method: "POST",
          body: JSON.stringify({ organizationId: inviteOrganizationId.trim() })
        }
      );
      setInviteOrganizationId("");
      setMessage(data.message);
      await refresh();
    });
  }

  async function createCommitment(event) {
    event.preventDefault();

    if (!selected?.cooperation?.id) return;

    await runAction(async () => {
      const data = await request(
        `/api/cooperations/${encodeURIComponent(selected.cooperation.id)}/commitments`,
        {
          method: "POST",
          body: JSON.stringify({
            organizationId,
            description: commitmentDescription,
            commitmentType,
            evidenceReference
          })
        }
      );

      setCommitmentDescription("");
      setEvidenceReference("");
      setMessage(data.message);
      await loadCommitments(selected.cooperation.id);
    });
  }

  async function validateCommitment(id) {
    if (!mandateId.trim()) {
      setError("Saisissez l'identifiant de votre mandat de validation.");
      return;
    }

    await runAction(async () => {
      const data = await request(
        `/api/cooperations/${encodeURIComponent(selected.cooperation.id)}/commitments/${encodeURIComponent(id)}/validate`,
        {
          method: "POST",
          body: JSON.stringify({ mandateId: mandateId.trim() })
        }
      );

      setMessage(data.message);
      setMandateId("");
      await loadCommitments(selected.cooperation.id);
    });
  }

  return (
    <main style={styles.page}>
      <button style={{ ...styles.button, ...styles.secondary }} onClick={onBack}>
        ← Retour
      </button>

      <h1>🤝 COOPÉRER</h1>
      <p style={styles.muted}>
        Construire des collaborations entre organisations,
        avec des engagements explicites et une gouvernance responsable.
      </p>

      {error && <p style={styles.error}>{error}</p>}
      {message && <p style={styles.success}>{message}</p>}
      {saving && <p style={styles.muted}>Opération en cours…</p>}

      {loading ? (
        <p>Chargement de votre espace COOPÉRER…</p>
      ) : (
        <>
          <section style={styles.panel}>
            <h2>Mon organisation active</h2>

            {organizations.length === 0 ? (
              <p style={styles.muted}>
                Aucune organisation accessible. Rejoignez une organisation
                ou faites activer votre adhésion avant de proposer une coopération.
              </p>
            ) : (
              <select
                style={styles.input}
                value={organizationId}
                onChange={event => {
                  const id = event.target.value;
                  setOrganizationId(id);
                  localStorage.setItem(storageKey, id);
                }}
              >
                {organizations.map(org => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            )}
          </section>

          <section style={styles.panel}>
            <h2>Nouvelle proposition</h2>

            <form onSubmit={createCooperation}>
              <input
                style={styles.input}
                placeholder="Titre de la coopération"
                value={title}
                maxLength={180}
                onChange={event => setTitle(event.target.value)}
                required
                disabled={!organizationId || saving}
              />

              <textarea
                style={styles.input}
                placeholder="Décrivez l'objectif et les résultats attendus"
                value={description}
                maxLength={5000}
                rows={4}
                onChange={event => setDescription(event.target.value)}
                disabled={!organizationId || saving}
              />

              <select
                style={styles.input}
                value={cooperationType}
                onChange={event => setCooperationType(event.target.value)}
                disabled={!organizationId || saving}
              >
                <option value="organizational">Organisationnelle</option>
                <option value="productive">Productive</option>
                <option value="economic">Économique</option>
              </select>

              <button style={styles.button} disabled={!organizationId || saving}>
                Créer la proposition
              </button>
            </form>
          </section>

          <section style={styles.panel}>
            <h2>Invitations reçues ({invitations.length})</h2>

            {invitations.length === 0 && (
              <p style={styles.muted}>Aucune invitation en attente.</p>
            )}

            {invitations.map(invitation => (
              <article key={invitation.id} style={styles.card}>
                <h3>{invitation.cooperation_title}</h3>
                <p style={styles.muted}>
                  Organisation invitée : {invitation.organization_name}
                </p>
                <p style={styles.muted}>
                  Expiration : {invitation.expires_at || "Non précisée"}
                </p>

                <p style={styles.muted}>
                  Votre position personnelle ne constitue pas une décision officielle de l'organisation.
                </p>
                <button
                  style={styles.button}
                  disabled={saving}
                  onClick={() => expressInvitationInterest(invitation.id, "interested")}
                >
                  Je manifeste mon intérêt
                </button>
                <button
                  style={{ ...styles.button, ...styles.secondary }}
                  disabled={saving}
                  onClick={() => expressInvitationInterest(invitation.id, "not_interested")}
                >
                  Je ne manifeste pas d'intérêt
                </button>
                <button
                  style={{ ...styles.button, ...styles.secondary }}
                  disabled={saving}
                  onClick={() => officialInvitationResponse(invitation.id, "accept")}
                >
                  Acceptation officielle (représentant mandaté)
                </button>
                <button
                  style={{ ...styles.button, ...styles.secondary }}
                  disabled={saving}
                  onClick={() => officialInvitationResponse(invitation.id, "reject")}
                >
                  Refus officiel (représentant mandaté)
                </button>

              </article>
            ))}
          </section>

          {selected?.cooperation && (
            <section style={styles.panel}>
              <h2>Dossier : {selected.cooperation.title}</h2>
              <p style={styles.muted}>
                État : {selected.cooperation.status}
              </p>
              {selected.cooperation.status === "proposed" && (
                <button
                  style={styles.button}
                  disabled={saving}
                  onClick={() => startNegotiation(selected.cooperation.id)}
                >
                  Démarrer la négociation
                </button>
              )}

              <h3>Organisations participantes</h3>

              {(selected.participants || []).map(participant => (
                <div key={participant.organization_id} style={styles.card}>
                  <strong>{participant.organization_name}</strong>
                  <p style={styles.muted}>
                    Participation : {participant.participation_status}
                  </p>
                </div>
              ))}

              <h3>Inviter une organisation</h3>
              <form onSubmit={inviteOrganization}>
                <select
                  style={styles.input}
                  value={inviteOrganizationId}
                  onChange={event => setInviteOrganizationId(event.target.value)}
                  required
                >
                  <option value="">Sélectionner une organisation</option>
                  {availableOrganizations.map(org => (
                    <option key={org.id} value={org.id}>
                      {org.name} — {org.organization_type}
                    </option>
                  ))}
                </select>
                {availableOrganizations.length === 0 && (
                  <p style={styles.muted}>
                    Aucune autre organisation disponible pour cette coopération.
                  </p>
                )}
                <button
                  style={styles.button}
                  disabled={saving || !inviteOrganizationId || availableOrganizations.length === 0}
                >
                  Envoyer l'invitation
                </button>
              </form>

              <h3>Invitations envoyées</h3>
              {sentInvitations.length === 0 && (
                <p style={styles.muted}>Aucune invitation envoyée pour cette coopération.</p>
              )}
              {sentInvitations.map(invitation => (
                <article key={invitation.id} style={styles.card}>
                  <strong>{invitation.organization_name}</strong>
                  <p style={styles.muted}>
                    Statut : {invitation.status}
                  </p>
                  <p style={styles.muted}>
                    Envoyée le : {invitation.created_at}
                  </p>
                  <p style={styles.muted}>
                    Expiration : {invitation.expires_at || "Non précisée"}
                  </p>
                </article>
              ))}

              <h3>Déclarer un engagement</h3>
              <form onSubmit={createCommitment}>
                <textarea
                  style={styles.input}
                  placeholder="Décrivez l'engagement de votre organisation"
                  value={commitmentDescription}
                  maxLength={3000}
                  rows={3}
                  onChange={event => setCommitmentDescription(event.target.value)}
                  required
                />

                <select
                  style={styles.input}
                  value={commitmentType}
                  onChange={event => setCommitmentType(event.target.value)}
                >
                  <option value="productive">Productif</option>
                  <option value="organizational">Organisationnel</option>
                  <option value="economic">Économique</option>
                </select>

                <input
                  style={styles.input}
                  placeholder="Référence de preuve (facultative)"
                  value={evidenceReference}
                  maxLength={1000}
                  onChange={event => setEvidenceReference(event.target.value)}
                />

                <button style={styles.button} disabled={saving || !organizationId}>
                  Soumettre l'engagement
                </button>
              </form>

              <h3>Engagements déclarés</h3>

              {commitments.length === 0 && (
                <p style={styles.muted}>Aucun engagement enregistré.</p>
              )}

              {commitments.map(item => (
                <article key={item.id} style={styles.card}>
                  <strong>{item.organization_name}</strong>
                  <p>{item.description}</p>
                  <p style={styles.muted}>
                    Type : {item.commitment_type} · État : {item.status}
                  </p>
                  {item.status === "submitted" && (
                    <>
                      <input
                        style={styles.input}
                        placeholder="Identifiant du mandat actif"
                        value={mandateId}
                        onChange={event => setMandateId(event.target.value)}
                      />
                      <button
                        style={styles.button}
                        disabled={saving}
                        onClick={() => validateCommitment(item.id)}
                      >
                        Valider avec mandat
                      </button>
                    </>
                  )}
                </article>
              ))}
            </section>
          )}
        </>
      )}
    </main>
  );
}
