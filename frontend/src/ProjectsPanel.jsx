import BillingPanel from "./BillingPanel.jsx";
import { useCallback, useEffect, useState } from "react";

const styles = {
  page: {
    maxWidth: 1100,
    margin: "30px auto",
    padding: 20,
    color: "#fff"
  },
  panel: {
    background: "#151e33",
    border: "1px solid #34415f",
    borderRadius: 14,
    padding: 22,
    marginBottom: 20
  },
  input: {
    width: "100%",
    padding: 12,
    marginTop: 8,
    marginBottom: 15,
    borderRadius: 8,
    border: "1px solid #34415f",
    background: "#0b1020",
    color: "#fff",
    boxSizing: "border-box"
  },
  button: {
    padding: "10px 15px",
    borderRadius: 8,
    border: 0,
    background: "#536dfe",
    color: "#fff",
    cursor: "pointer",
    marginRight: 8,
    marginTop: 8
  },
  muted: { color: "#aab6d3" },
  card: {
    background: "#10172a",
    border: "1px solid #34415f",
    borderRadius: 10,
    padding: 16,
    marginTop: 12
  }
};

export default function ProjectsPanel({ userId, onBack }) {
  const token = localStorage.getItem("unite360_token");
  const storageKey = `unite360_workspace_org_${userId}`;

  const [organizations, setOrganizations] = useState([]);
  const [organizationId, setOrganizationId] = useState("");
  const [projects, setProjects] = useState([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json"
  };

  const loadProjects = useCallback(async (id) => {
    if (!id) {
      setProjects([]);
      return;
    }

    const response = await fetch(
      `/api/projects?organizationId=${encodeURIComponent(id)}`,
      { headers }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Impossible de charger les projets.");
    }

    setProjects(data);
  }, [token]);

  useEffect(() => {
    let active = true;

    async function initialize() {
      try {
        const response = await fetch("/api/organizations/mine", {
          headers
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Impossible de charger les organisations.");
        }

        const items = data.organizations || [];
        if (!active) return;

        setOrganizations(items);

        if (items.length) {
          const savedId = localStorage.getItem(storageKey);

          const selected =
            items.find(org => org.id === savedId) ||
            items.find(org => org.slug === "unite-360") ||
            items[0];

          setOrganizationId(selected.id);
          localStorage.setItem(storageKey, selected.id);
          await loadProjects(selected.id);
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    initialize();

    return () => {
      active = false;
    };
  }, [userId, loadProjects]);

  async function changeOrganization(event) {
    const id = event.target.value;
    setOrganizationId(id);
    localStorage.setItem(storageKey, id);
    setError("");
    setMessage("");

    try {
      await loadProjects(id);
    } catch (err) {
      setError(err.message);
    }
  }

  async function createProject(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers,
        body: JSON.stringify({
          organizationId,
          title,
          description
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Création impossible.");
      }

      setTitle("");
      setDescription("");
      setMessage("Projet créé avec succès.");
      await loadProjects(organizationId);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(project, status) {
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `/api/projects/${project.id}?organizationId=${encodeURIComponent(organizationId)}`,
        {
          method: "PUT",
          headers,
          body: JSON.stringify({ status })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Modification impossible.");
      }

      setMessage("Statut du projet mis à jour.");
      await loadProjects(organizationId);
    } catch (err) {
      setError(err.message);
    }
  }

  async function deleteProject(project) {
    if (!window.confirm(`Supprimer le projet « ${project.title} » ?`)) {
      return;
    }

    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `/api/projects/${project.id}?organizationId=${encodeURIComponent(organizationId)}`,
        { method: "DELETE", headers }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Suppression impossible.");
      }

      setMessage(data.message || "Projet supprimé.");
      await loadProjects(organizationId);
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) {
    return <main style={styles.page}>Chargement des projets...</main>;
  }

  return (
    <main style={styles.page}>
      <button style={styles.button} onClick={onBack}>
        ← Retour à l'accueil
      </button>

      <section style={styles.panel}>
        <p style={{ color: "#8ea2ff", fontWeight: 700 }}>
          UNITÉ 360 · GESTION DES PROJETS
        </p>
        <h1>Projets</h1>
        <p style={styles.muted}>
          Organiser les initiatives et transformer les idées en actions.
        </p>

        <label>Organisation de travail</label>
        {organizations.length ? (
          <select
            style={styles.input}
            value={organizationId}
            onChange={changeOrganization}
          >
            {organizations.map(org => (
              <option key={org.id} value={org.id}>
                {org.name} — {org.role}
              </option>
            ))}
          </select>
        ) : (
          <p style={styles.muted}>
            Aucune adhésion active. Rejoignez une organisation pour gérer ses projets.
          </p>
        )}
      </section>

      {error && <section style={{ ...styles.panel, color: "#ff9b9b" }}>{error}</section>}
      {message && <section style={{ ...styles.panel, color: "#9be3bf" }}>{message}</section>}

      {organizationId && (
        <>
          <section style={styles.panel}>
            <h2>Créer un projet</h2>
            <form onSubmit={createProject}>
              <label>Titre du projet</label>
              <input
                style={styles.input}
                value={title}
                onChange={e => setTitle(e.target.value)}
                maxLength={200}
                required
              />

              <label>Description</label>
              <textarea
                style={{ ...styles.input, minHeight: 100 }}
                value={description}
                onChange={e => setDescription(e.target.value)}
                maxLength={10000}
              />

              <button style={styles.button} disabled={saving}>
                {saving ? "Enregistrement..." : "Créer le projet"}
              </button>
            </form>
          </section>

          <section style={styles.panel}>
            <h2>Projets de l'organisation</h2>
            <p style={styles.muted}>{projects.length} projet(s)</p>

            {projects.length === 0 ? (
              <p style={styles.muted}>Aucun projet enregistré pour le moment.</p>
            ) : projects.map(project => (
              <article key={project.id} style={styles.card}>
                <h3>{project.title}</h3>
                <p style={styles.muted}>{project.description || "Sans description."}</p>
                <p>
                  Statut : <strong>{project.status}</strong>
                </p>
                <p style={styles.muted}>
                  Responsable : {project.owner_name || project.owner_username || "Non précisé"}
                </p>

                {(organizations.find(org => org.id === organizationId)?.role === "admin" ||
                  project.owner_id === userId) && (
                  <>
                    {project.status !== "completed" && (
                      <button
                        style={styles.button}
                        onClick={() => updateStatus(project, "completed")}
                      >
                        Terminer
                      </button>
                    )}

                    {project.status !== "archived" && (
                      <button
                        style={styles.button}
                        onClick={() => updateStatus(project, "archived")}
                      >
                        Archiver
                      </button>
                    )}

                    {project.status === "archived" && (
                      <button
                        style={styles.button}
                        onClick={() => updateStatus(project, "active")}
                      >
                        Réactiver
                      </button>
                    )}
                  </>
                )}

                {organizations.find(org => org.id === organizationId)?.role === "admin" && (
                  <button
                    style={{ ...styles.button, background: "#a33b4b" }}
                    onClick={() => deleteProject(project)}
                  >
                    Supprimer
                  </button>
                )}
              </article>
            ))}
          </section>

          <BillingPanel
            organizationId={organizationId}
            role={organizations.find(org => org.id === organizationId)?.role}
            serviceType="project"
          />
        </>
      )}
    </main>
  );
}
