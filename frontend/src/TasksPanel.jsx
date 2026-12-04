import { useCallback, useEffect, useState } from "react";

const styles = {
  page: { maxWidth: 1100, margin: "30px auto", padding: 20, color: "#fff" },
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

const statusLabels = {
  pending: "En attente",
  in_progress: "En cours",
  completed: "Terminée",
  cancelled: "Annulée"
};

async function readResponse(response, fallback) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || fallback);
  return data;
}

export default function TasksPanel({ userId, onBack }) {
  const token = localStorage.getItem("unite360_token");
  const storageKey = `unite360_workspace_org_${userId}`;

  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json"
  };

  const [organizations, setOrganizations] = useState([]);
  const [organizationId, setOrganizationId] = useState("");
  const [projects, setProjects] = useState([]);
  const [members, setMembers] = useState([]);
  const [tasks, setTasks] = useState([]);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [projectId, setProjectId] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [dueDate, setDueDate] = useState("");

  const [filterStatus, setFilterStatus] = useState("all");
  const [filterProject, setFilterProject] = useState("all");
  const [editingId, setEditingId] = useState("");
  const [editForm, setEditForm] = useState({});

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const currentOrganization = organizations.find(
    org => org.id === organizationId
  );
  const isAdmin = currentOrganization?.role === "admin";

  const loadTasks = useCallback(async (id) => {
    if (!id) {
      setTasks([]);
      return;
    }

    const response = await fetch(
      `/api/tasks?organizationId=${encodeURIComponent(id)}`,
      { headers }
    );

    setTasks(await readResponse(response, "Impossible de charger les tâches."));
  }, [token]);

  const loadWorkspace = useCallback(async (id) => {
    if (!id) return;

    const encodedId = encodeURIComponent(id);

    const [projectResponse, memberResponse] = await Promise.all([
      fetch(`/api/projects?organizationId=${encodedId}`, { headers }),
      fetch(`/api/organizations/${encodedId}/members`, { headers })
    ]);

    const [projectData, memberData] = await Promise.all([
      readResponse(projectResponse, "Impossible de charger les projets."),
      readResponse(memberResponse, "Impossible de charger les membres.")
    ]);

    setProjects(projectData);
    setMembers(memberData.members || []);
    await loadTasks(id);
  }, [loadTasks, token]);

  useEffect(() => {
    let active = true;

    async function initialize() {
      try {
        const response = await fetch("/api/organizations/mine", { headers });
        const data = await readResponse(
          response,
          "Impossible de charger les organisations."
        );

        if (!active) return;

        const items = data.organizations || [];
        setOrganizations(items);

        if (items.length) {
          const savedId = localStorage.getItem(storageKey);
          const selected =
            items.find(org => org.id === savedId) ||
            items.find(org => org.slug === "unite-360") ||
            items[0];

          setOrganizationId(selected.id);
          localStorage.setItem(storageKey, selected.id);
          await loadWorkspace(selected.id);
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    initialize();
    return () => { active = false; };
  }, [userId, loadWorkspace]);

  async function changeOrganization(id) {
    setOrganizationId(id);
    localStorage.setItem(storageKey, id);
    setError("");
    setMessage("");
    setLoading(true);
    try {
      await loadWorkspace(id);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function createTask(event) {
    event.preventDefault();
    if (!title.trim()) return setError("Le titre est obligatoire.");
    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/tasks", {
        method: "POST",
        headers,
        body: JSON.stringify({
          organizationId,
          title: title.trim(),
          description: description.trim(),
          projectId: projectId || null,
          assignedTo: assignedTo || null,
          dueDate: dueDate || null
        })
      });

      await readResponse(response, "Impossible de créer la tâche.");
      setTitle("");
      setDescription("");
      setProjectId("");
      setAssignedTo("");
      setDueDate("");
      setMessage("Tâche créée avec succès.");
      await loadTasks(organizationId);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }


  function beginEdit(task) {
    setEditingId(task.id);
    setEditForm({
      title: task.title || "",
      description: task.description || "",
      projectId: task.project_id || "",
      assignedTo: task.assigned_to || "",
      dueDate: task.due_date || ""
    });
    setError("");
    setMessage("");
  }

  async function saveEdit(taskId) {
    if (!editForm.title.trim()) {
      return setError("Le titre est obligatoire.");
    }

    setSaving(true);
    setError("");

    try {
      const response = await fetch(
        `/api/tasks/${encodeURIComponent(taskId)}?organizationId=${encodeURIComponent(organizationId)}`,
        {
          method: "PUT",
          headers,
          body: JSON.stringify({
            title: editForm.title.trim(),
            description: editForm.description.trim(),
            projectId: editForm.projectId || null,
            assignedTo: editForm.assignedTo || null,
            dueDate: editForm.dueDate || null
          })
        }
      );

      await readResponse(response, "Impossible de modifier la tâche.");
      setEditingId("");
      setMessage("Tâche mise à jour.");
      await loadTasks(organizationId);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }


  async function updateStatus(task, status) {
    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `/api/tasks/${encodeURIComponent(task.id)}?organizationId=${encodeURIComponent(organizationId)}`,
        {
          method: "PUT",
          headers,
          body: JSON.stringify({ status })
        }
      );

      await readResponse(response, "Impossible de changer le statut.");
      setMessage("Statut de la tâche mis à jour.");
      await loadTasks(organizationId);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }


  async function deleteTask(task) {
    if (!window.confirm(`Supprimer la tâche « ${task.title} » ?`)) return;

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `/api/tasks/${encodeURIComponent(task.id)}?organizationId=${encodeURIComponent(organizationId)}`,
        {
          method: "DELETE",
          headers
        }
      );

      await readResponse(response, "Impossible de supprimer la tâche.");
      setMessage("Tâche supprimée.");
      await loadTasks(organizationId);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const visibleTasks = tasks.filter(task => {
    const statusMatch =
      filterStatus === "all" || task.status === filterStatus;

    const projectMatch =
      filterProject === "all" ||
      (filterProject === "none" && !task.project_id) ||
      task.project_id === filterProject;

    return statusMatch && projectMatch;
  });


  if (loading) {
    return <div style={styles.page}>Chargement des tâches...</div>;
  }

  return (
    <main style={styles.page}>
      <header style={styles.panel}>
        <button style={styles.button} onClick={onBack}>
          ← Retour
        </button>

        <h1>Gestion des tâches</h1>
        <p style={styles.muted}>
          Organiser le travail, attribuer les responsabilités et suivre les résultats.
        </p>

        <label>Organisation active</label>
        <select
          style={styles.input}
          value={organizationId}
          onChange={event => changeOrganization(event.target.value)}
        >
          {organizations.map(org => (
            <option key={org.id} value={org.id}>
              {org.name} — {org.role}
            </option>
          ))}
        </select>
      </header>

      {error && (
        <div style={{ ...styles.panel, color: "#ff8585" }}>
          {error}
        </div>
      )}

      {message && (
        <div style={{ ...styles.panel, color: "#80e6a0" }}>
          {message}
        </div>
      )}

      {!organizationId ? (
        <section style={styles.panel}>
          Aucune organisation disponible.
        </section>
      ) : (
        <>
          <section style={styles.panel}>
            <h2>Créer une tâche</h2>

            <form onSubmit={createTask}>
              <label>Titre de la tâche *</label>
              <input
                style={styles.input}
                value={title}
                onChange={event => setTitle(event.target.value)}
                placeholder="Ex. Préparer le rapport mensuel"
                maxLength={200}
                required
              />

              <label>Description</label>
              <textarea
                style={{ ...styles.input, minHeight: 90 }}
                value={description}
                onChange={event => setDescription(event.target.value)}
                placeholder="Décrire le travail attendu..."
              />

              <label>Projet associé</label>
              <select
                style={styles.input}
                value={projectId}
                onChange={event => setProjectId(event.target.value)}
              >
                <option value="">Aucun projet</option>
                {projects.map(project => (
                  <option key={project.id} value={project.id}>
                    {project.title}
                  </option>
                ))}
              </select>

              <label>Responsable</label>
              <select
                style={styles.input}
                value={assignedTo}
                onChange={event => setAssignedTo(event.target.value)}
              >
                <option value="">Non attribuée</option>
                {members.map(member => (
                  <option key={member.id} value={member.id}>
                    {member.full_name || member.username}
                  </option>
                ))}
              </select>

              <label>Date limite</label>
              <input
                style={styles.input}
                type="date"
                value={dueDate}
                onChange={event => setDueDate(event.target.value)}
              />

              <button style={styles.button} disabled={saving}>
                {saving ? "Enregistrement..." : "Créer la tâche"}
              </button>
            </form>
          </section>

          <section style={styles.panel}>
            <h2>Suivi des tâches ({visibleTasks.length})</h2>

            <label>Filtrer par statut</label>
            <select
              style={styles.input}
              value={filterStatus}
              onChange={event => setFilterStatus(event.target.value)}
            >
              <option value="all">Tous les statuts</option>
              <option value="pending">En attente</option>
              <option value="in_progress">En cours</option>
              <option value="completed">Terminées</option>
              <option value="cancelled">Annulées</option>
            </select>

            <label>Filtrer par projet</label>
            <select
              style={styles.input}
              value={filterProject}
              onChange={event => setFilterProject(event.target.value)}
            >
              <option value="all">Tous les projets</option>
              <option value="none">Sans projet</option>
              {projects.map(project => (
                <option key={project.id} value={project.id}>
                  {project.title}
                </option>
              ))}
            </select>

            {visibleTasks.length === 0 ? (
              <p style={styles.muted}>
                Aucune tâche ne correspond à ces critères.
              </p>
            ) : (
              visibleTasks.map(task => {
                const canManage =
                  isAdmin || task.created_by === userId;

                const canUpdateStatus =
                  canManage || task.assigned_to === userId;

                const project = projects.find(
                  item => item.id === task.project_id
                );

                const assignee = members.find(
                  item => item.id === task.assigned_to
                );

                return (
                  <article key={task.id} style={styles.card}>
                    <h3>{task.title}</h3>
                    <p style={styles.muted}>
                      Statut : {statusLabels[task.status] || task.status}
                    </p>
                    <p>{task.description || "Aucune description."}</p>
                    <p style={styles.muted}>
                      Projet : {project?.title || "Aucun"}
                    </p>
                    <p style={styles.muted}>
                      Responsable : {assignee?.full_name || assignee?.username || "Non attribuée"}
                    </p>
                    <p style={styles.muted}>
                      Échéance : {task.due_date || "Non définie"}
                    </p>

                    {editingId === task.id ? (
                      <div>
                        <h4>Modifier la tâche</h4>

                        <input
                          style={styles.input}
                          value={editForm.title}
                          onChange={event =>
                            setEditForm({ ...editForm, title: event.target.value })
                          }
                          placeholder="Titre"
                        />

                        <textarea
                          style={{ ...styles.input, minHeight: 80 }}
                          value={editForm.description}
                          onChange={event =>
                            setEditForm({ ...editForm, description: event.target.value })
                          }
                          placeholder="Description"
                        />

                        <select
                          style={styles.input}
                          value={editForm.projectId}
                          onChange={event =>
                            setEditForm({ ...editForm, projectId: event.target.value })
                          }
                        >
                          <option value="">Aucun projet</option>
                          {projects.map(project => (
                            <option key={project.id} value={project.id}>
                              {project.title}
                            </option>
                          ))}
                        </select>

                        <select
                          style={styles.input}
                          value={editForm.assignedTo}
                          onChange={event =>
                            setEditForm({ ...editForm, assignedTo: event.target.value })
                          }
                        >
                          <option value="">Non attribuée</option>
                          {members.map(member => (
                            <option key={member.id} value={member.id}>
                              {member.full_name || member.username}
                            </option>
                          ))}
                        </select>

                        <input
                          style={styles.input}
                          type="date"
                          value={editForm.dueDate}
                          onChange={event =>
                            setEditForm({ ...editForm, dueDate: event.target.value })
                          }
                        />

                        <button
                          style={styles.button}
                          disabled={saving}
                          onClick={() => saveEdit(task.id)}
                        >
                          Enregistrer
                        </button>

                        <button
                          style={styles.button}
                          onClick={() => setEditingId("")}
                        >
                          Annuler
                        </button>
                      </div>
                    ) : (
                      <>
                        {canManage && (
                          <button
                            style={styles.button}
                            disabled={saving}
                            onClick={() => beginEdit(task)}
                          >
                            Modifier
                          </button>
                        )}

                        {canUpdateStatus && (
                          <div>
                            <label>Changer le statut</label>
                            <select
                              style={styles.input}
                              value={task.status}
                              disabled={saving}
                              onChange={event =>
                                updateStatus(task, event.target.value)
                              }
                            >
                              {Object.entries(statusLabels).map(([value, label]) => (
                                <option key={value} value={value}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {isAdmin && (
                          <button
                            style={{
                              ...styles.button,
                              background: "#a83248"
                            }}
                            disabled={saving}
                            onClick={() => deleteTask(task)}
                          >
                            Supprimer
                          </button>
                        )}
                      </>
                    )}
                  </article>
                );
              })
            )}
          </section>
        </>
      )}
    </main>
  );
}
