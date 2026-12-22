import { useEffect, useState } from "react";

const API = "/api/academy";
const token = () => localStorage.getItem("unite360_token");

async function call(path, options = {}) {
  const response = await fetch(API + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token()}`,
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || data.error || "Opération impossible.");
  }
  return data;
}

const box = {
  background: "#171f35",
  border: "1px solid #34415f",
  borderRadius: 14,
  padding: 18,
  marginBottom: 14
};

const input = {
  width: "100%",
  padding: 12,
  margin: "7px 0 13px",
  borderRadius: 8,
  border: "1px solid #455475",
  background: "#10182b",
  color: "#fff",
  boxSizing: "border-box"
};

const button = {
  padding: "11px 16px",
  border: 0,
  borderRadius: 8,
  background: "#667eea",
  color: "#fff",
  fontWeight: 700,
  cursor: "pointer",
  margin: "5px 5px 5px 0"
};

export default function AcademyPanel({ onBack }) {
  const [courses, setCourses] = useState([]);
  const [profile, setProfile] = useState(null);
  const [selected, setSelected] = useState(null);
  const [progressByEnrollment, setProgressByEnrollment] = useState({});
  const [courseContent, setCourseContent] = useState(null);
  const [readerCourseId, setReaderCourseId] = useState(null);
  const [readerEnrollmentId, setReaderEnrollmentId] = useState(null);
  const [activeLesson, setActiveLesson] = useState(null);
  const [resourceUrls, setResourceUrls] = useState([]);
  const [resourceBusy, setResourceBusy] = useState(false);
  const [editingLesson, setEditingLesson] = useState(null);
  const [moduleTitle, setModuleTitle] = useState("");
  const [lessonForm, setLessonForm] = useState({
    moduleId: "", title: "", content: "",
    visibility: "enrolled", weight: "1"
  });

  const [reference, setReference] = useState("");
  const [form, setForm] = useState({
    title: "",
    description: "",
    category: "",
    price: "0"
  });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [liveSessions, setLiveSessions] = useState([]);
  const [liveForm, setLiveForm] = useState({
    title: "", description: "", provider: "zoom",
    startsAt: "", endsAt: "", externalUrl: ""
  });
  const [attendanceBySession, setAttendanceBySession] = useState({});


  async function load() {
    setLoading(true);
    setError("");
    try {
      const [catalog, me] = await Promise.all([
        fetch(API + "/courses").then(async r => {
          if (!r.ok) throw new Error("Catalogue indisponible.");
          return r.json();
        }),
        call("/me")
      ]);
      setCourses(Array.isArray(catalog) ? catalog : []);
      setProfile(me);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, []);

  async function enroll(course) {
    setError("");
    setMessage("");
    try {
      const result = await call(`/courses/${course.id}/enroll`, {
        method: "POST",
        body: JSON.stringify({})
      });
      setMessage(
        result.paymentRequired
          ? `Demande créée. Montant à régler : ${result.amount} ${result.currency}. Déclarez ensuite votre référence de paiement dans « Mes formations ».`
          : "Inscription confirmée. Vous pouvez retrouver cette formation dans « Mes formations »."
      );
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function submitPayment(enrollmentId) {
    setError("");
    setMessage("");
    try {
      await call(`/enrollments/${enrollmentId}/payments`, {
        method: "POST",
        body: JSON.stringify({ reference })
      });
      setReference("");
      setMessage("Référence transmise. Votre paiement attend la vérification de l'administration.");
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function loadProgress(enrollmentId) {
    setError("");
    try {
      const result = await call(`/enrollments/${enrollmentId}/progress`);
      setProgressByEnrollment(current => ({
        ...current,
        [enrollmentId]: result
      }));
    } catch (e) {
      setError(e.message);
    }
  }

  async function completeLesson(enrollmentId, lessonId) {
    setError("");
    setMessage("");
    try {
      await call(`/lessons/${lessonId}/progress`, {
        method: "POST",
        body: JSON.stringify({
          status: "completed",
          progress_percent: 100
        })
      });
      setMessage("Leçon terminée. Progression enregistrée.");
      await loadProgress(enrollmentId);
    } catch (e) {
      setError(e.message);
    }
  }



  async function loadLiveSessions(courseId) {
    try {
      const rows = await call(`/courses/${courseId}/live-sessions`);
      setLiveSessions(Array.isArray(rows) ? rows : []);
    } catch (e) {
      setLiveSessions([]);
      setError(e.message);
    }
  }

  async function createLiveSession() {
    if (!courseContent?.course?.id) return;
    setError("");
    setMessage("");

    if (!liveForm.title.trim()) {
      setError("Veuillez renseigner le titre de la séance.");
      return;
    }
    if (!liveForm.startsAt || !liveForm.endsAt) {
      setError("Veuillez renseigner les dates de début et de fin.");
      return;
    }
    if (new Date(liveForm.endsAt) <= new Date(liveForm.startsAt)) {
      setError("La date de fin doit être postérieure à la date de début.");
      return;
    }

    setMessage("Programmation en cours...");

    try {
      const payload = {
        ...liveForm,
        startsAt: new Date(liveForm.startsAt).toISOString(),
        endsAt: new Date(liveForm.endsAt).toISOString()
      };

      await call(`/courses/${courseContent.course.id}/live-sessions`, {
        method: "POST",
        body: JSON.stringify(payload)
      });

      setMessage("Classe virtuelle programmée.");
      setLiveForm({
        title: "", description: "", provider: "zoom",
        startsAt: "", endsAt: "", externalUrl: ""
      });
      await loadLiveSessions(courseContent.course.id);
    } catch (e) {
      setError(e.message);
    }
  }

  async function cancelLiveSession(sessionId) {
    if (!window.confirm("Annuler cette séance ?")) return;
    try {
      await call(`/live-sessions/${sessionId}/cancel`, { method: "PATCH" });
      setMessage("Séance annulée.");
      await loadLiveSessions(courseContent.course.id);
    } catch (e) {
      setError(e.message);
    }
  }

  async function loadAttendance(sessionId) {
    try {
      const rows = await call(`/live-sessions/${sessionId}/attendance`);
      setAttendanceBySession(previous => ({ ...previous, [sessionId]: rows }));
    } catch (e) {
      setError(e.message);
    }
  }

  async function recordAttendance(sessionId) {
    const userId = window.prompt("Identifiant utilisateur de l'apprenant :");
    if (!userId?.trim()) return;

    const joinedAt = window.prompt("Heure d'arrivée (ISO 8601), ou laisser vide :") || null;
    const leftAt = window.prompt("Heure de départ (ISO 8601), ou laisser vide :") || null;

    try {
      await call(`/live-sessions/${sessionId}/attendance`, {
        method: "POST",
        body: JSON.stringify({ userId: userId.trim(), joinedAt, leftAt })
      });
      setMessage("Présence enregistrée.");
      await loadAttendance(sessionId);
    } catch (e) {
      setError(e.message);
    }
  }

  async function loadCourseContent(courseId, enrollmentId = null) {
    setError("");
    setMessage("");
    try {
      const result = await call(`/courses/${courseId}/content`);
      setCourseContent(result);
      setReaderCourseId(courseId);
      setReaderEnrollmentId(enrollmentId);
      setActiveLesson(null);
      await loadLiveSessions(courseId);
    } catch (e) {
      setError(e.message);
    }
  }

  async function createModule(courseId) {
    setError("");
    if (!moduleTitle.trim()) return;
    try {
      await call(`/courses/${courseId}/modules`, {
        method: "POST",
        body: JSON.stringify({ title: moduleTitle.trim() })
      });
      setModuleTitle("");
      setMessage("Module créé.");
      await loadCourseContent(courseId);
    } catch (e) {
      setError(e.message);
    }
  }

  async function createLesson(moduleId) {
    setError("");
    if (!lessonForm.title.trim()) {
      setError("Le titre de la leçon est obligatoire.");
      return;
    }
    try {
      await call(`/modules/${moduleId}/lessons`, {
        method: "POST",
        body: JSON.stringify({
          title: lessonForm.title.trim(),
          content: lessonForm.content,
          visibility: lessonForm.visibility,
          weight: Number(lessonForm.weight)
        })
      });
      setLessonForm({
        moduleId: "", title: "", content: "",
        visibility: "enrolled", weight: "1"
      });
      setMessage("Leçon créée en brouillon.");
      await loadCourseContent(courseContent.course.id);
    } catch (e) {
      setError(e.message);
    }
  }

  async function saveLesson() {
    if (!editingLesson) return;
    setError("");
    try {
      await call(`/lessons/${editingLesson.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editingLesson.title,
          content: editingLesson.content,
          visibility: editingLesson.visibility,
          weight: Number(editingLesson.weight),
          status: editingLesson.status
        })
      });
      setMessage("Leçon enregistrée.");
      setEditingLesson(null);
      await loadCourseContent(courseContent.course.id);
    } catch (e) {
      setError(e.message);
    }
  }


  // ACADEMY MEDIA UI V1
  async function uploadResource(lessonId, file) {
    if (!file) return;

    setError("");
    setMessage("");

    if (file.size > 250 * 1024 * 1024) {
      setError("Le fichier dépasse la limite de 250 Mo.");
      return;
    }

    setResourceBusy(true);
    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch(
        API + `/lessons/${lessonId}/resources`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token()}` },
          body: formData
        }
      );

      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.message || "Import impossible.");
      }

      setMessage("Ressource importée avec succès.");
      await loadCourseContent(courseContent.course.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setResourceBusy(false);
    }
  }

  async function deleteResource(resourceId) {
    if (!window.confirm("Supprimer définitivement cette ressource ?")) return;

    setError("");
    try {
      await call(`/resources/${resourceId}`, { method: "DELETE" });
      setMessage("Ressource supprimée.");
      await loadCourseContent(courseContent.course.id);
    } catch (e) {
      setError(e.message);
    }
  }

  async function loadResourceUrls(resources = []) {
    setResourceBusy(true);

    setResourceUrls(previous => {
      previous.forEach(item => URL.revokeObjectURL(item.url));
      return [];
    });

    try {
      const loaded = await Promise.all(resources.map(async resource => {
        const response = await fetch(
          API + `/resources/${resource.id}`,
          { headers: { Authorization: `Bearer ${token()}` } }
        );

        if (!response.ok) {
          throw new Error("Impossible de charger " + resource.filename);
        }

        const blob = await response.blob();
        return {
          ...resource,
          url: URL.createObjectURL(blob)
        };
      }));

      setResourceUrls(loaded);
    } catch (e) {
      setError(e.message);
    } finally {
      setResourceBusy(false);
    }
  }

  useEffect(() => {
    return () => {
      resourceUrls.forEach(item => URL.revokeObjectURL(item.url));
    };
  }, [resourceUrls]);

  async function openLesson(lessonId) {
    setError("");
    try {
      const result = await call(`/lessons/${lessonId}`);
      const lesson = result.lesson || result;
      setActiveLesson(lesson);
      await loadResourceUrls(lesson.resources || []);

      if (readerEnrollmentId) {
        try {
          await call(`/lessons/${lessonId}/progress`, {
            method: "POST",
            body: JSON.stringify({
              status: "in_progress",
              progress_percent: 5
            })
          });
          await loadProgress(readerEnrollmentId);
        } catch (progressError) {
          // Une consultation publique ne crée pas de progression apprenant.
        }
      }
    } catch (e) {
      setError(e.message);
    }
  }

  async function reviewPayment(paymentId, decision) {
    setError("");
    setMessage("");

    if (!window.confirm(
      decision === "verified"
        ? "Confirmer la réception réelle de ce paiement ?"
        : "Confirmer le rejet de ce paiement ?"
    )) return;

    let reason = null;
    if (decision === "rejected") {
      reason = window.prompt("Motif du rejet :");
      if (reason === null) return;
      if (!reason.trim()) {
        setError("Le motif du rejet est obligatoire.");
        return;
      }
    }

    try {
      await call(`/payments/${paymentId}/verify`, {
        method: "PATCH",
        body: JSON.stringify({ decision, reason })
      });
      setMessage(
        decision === "verified"
          ? "Paiement validé. Inscription activée."
          : "Paiement rejeté."
      );
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function createCourse(e) {
    e.preventDefault();
    setError("");
    setMessage("");
    try {
      const course = await call("/courses", {
        method: "POST",
        body: JSON.stringify({
          title: form.title,
          description: form.description,
          category: form.category || null,
          price: Number(form.price),
          currency: "USD"
        })
      });
      setMessage(`Formation créée en brouillon : ${course.title || form.title}.`);
      setForm({ title: "", description: "", category: "", price: "0" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function publishCourse(courseId) {
    setError("");
    setMessage("");
    try {
      await call(`/courses/${courseId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "published" })
      });
      setMessage("Formation publiée dans le catalogue.");
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  const editableCourses = [
    ...(profile?.createdCourses || []),
    ...(profile?.managedCourses || []),
    ...(profile?.teachingCourses || [])
  ].filter((course, index, all) =>
    all.findIndex(item => item.id === course.id) === index
  );

  const statusLabel = {
    pending: "Paiement en attente",
    active: "Inscription active",
    suspended: "Suspendue",
    completed: "Terminée",
    cancelled: "Annulée",
    submitted: "Paiement soumis",
    verified: "Paiement vérifié",
    rejected: "Paiement rejeté"
  };

  return (
    <main style={{
      minHeight: "100vh",
      background: "#0d1425",
      color: "#f2f5ff",
      padding: "22px",
      boxSizing: "border-box"
    }}>
      <div style={{ maxWidth: 1050, margin: "auto" }}>
        <button style={button} onClick={onBack}>← Retour</button>

        <header style={{ margin: "18px 0 28px" }}>
          <p style={{ color: "#8ea2ff", letterSpacing: 2, fontWeight: 700 }}>
            UNITÉ 360 — DÉVELOPPER LES CAPACITÉS
          </p>
          <h1 style={{ fontSize: 32, marginBottom: 8 }}>🎓 Académie</h1>
          <p style={{ color: "#b7c2d9", lineHeight: 1.7 }}>
            Apprendre, développer des compétences, transmettre le savoir
            et transformer les connaissances en réalisations concrètes.
          </p>
        </header>

        {error && <div style={{ ...box, borderColor: "#d45b68", color: "#ff9da7" }}>{error}</div>}
        {message && <div style={{ ...box, borderColor: "#438e72", color: "#9de0bd" }}>{message}</div>}
        {loading && <p>Chargement de l'Académie...</p>}

        <section style={box}>
          <h2>Catalogue des formations</h2>
          {!courses.length && !loading && <p>Aucune formation publiée pour le moment.</p>}

          {courses.map(course => (
            <article key={course.id} style={{
              ...box,
              background: "#202b45",
              marginTop: 12
            }}>
              <h3>{course.title}</h3>
              {course.category && <p style={{ color: "#9eafff" }}>{course.category}</p>}
              <p style={{ color: "#c1cbe0", whiteSpace: "pre-wrap" }}>
                {course.description || "Présentation à venir."}
              </p>
              <strong>
                {Number(course.price) === 0
                  ? "Gratuit"
                  : `${course.price} ${course.currency || "USD"}`}
              </strong>
              <div>
                <button style={button} onClick={() => setSelected(course)}>
                  Voir la formation
                </button>
                <button style={button} onClick={() => enroll(course)}>
                  S'inscrire
                </button>
              </div>
              {selected?.id === course.id && (
                <div style={{ borderTop: "1px solid #455475", marginTop: 12, paddingTop: 12 }}>
                  <p>{course.description || "Aucune description supplémentaire."}</p>
                  <p>Tarif : {course.price} {course.currency || "USD"}</p>
                  <button style={button} onClick={() => enroll(course)}>Confirmer l'inscription</button>
                  <button style={{ ...button, background: "#455475" }} onClick={() => setSelected(null)}>Fermer</button>
                </div>
              )}
            </article>
          ))}
        </section>

        <section style={box}>
          <h2>Mes formations</h2>
          {!profile?.enrollments?.length && <p>Vous n'avez pas encore d'inscription.</p>}
          {profile?.enrollments?.map(enrollment => (
            <article key={enrollment.id} style={{ ...box, background: "#202b45" }}>
              <h3>{enrollment.title}</h3>
              <button
                style={button}
                disabled={enrollment.status !== "active"}
                onClick={() => loadCourseContent(enrollment.course_id, enrollment.id)}
              >
                Parcourir les leçons
              </button>

              {readerCourseId === enrollment.course_id && courseContent && (
                <div style={{ ...box, background: "#10182b" }}>
                  <h4>Programme : {courseContent.course.title}</h4>
                  {courseContent.modules.map(module => (
                    <div key={module.id}>
                      <h4>{module.title}</h4>
                      {module.lessons.map(lesson => (
                        <button
                          key={lesson.id}
                          style={{ ...button, background: "#455475" }}
                          onClick={() => openLesson(lesson.id)}
                        >
                          Lire : {lesson.title}
                        </button>
                      ))}
                    </div>
                  ))}
                  {activeLesson && (
                    <article style={{ ...box, background: "#202b45" }}>
                      <h3>{activeLesson.title}</h3>
                      <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.7 }}>
                        {activeLesson.content || "Contenu non renseigné."}
                      </div>

                      <h4>Supports pédagogiques</h4>
                      {resourceBusy && <p>Chargement des ressources...</p>}
                      {resourceUrls.map(resource => (
                        <div key={resource.id} style={{
                          margin: "12px 0", padding: 12,
                          border: "1px solid #455475", borderRadius: 10
                        }}>
                          <p>{resource.filename}</p>
                          {resource.mime_type?.startsWith("audio/") && (
                            <audio controls preload="metadata"
                              src={resource.url} style={{ width: "100%" }} />
                          )}
                          {resource.mime_type?.startsWith("video/") && (
                            <video controls preload="metadata"
                              src={resource.url}
                              style={{ width: "100%", maxHeight: 420 }} />
                          )}
                          {!resource.mime_type?.startsWith("audio/") &&
                           !resource.mime_type?.startsWith("video/") && (
                            <a href={resource.url} target="_blank"
                              rel="noreferrer" style={{ color: "#9db4ff" }}>
                              Ouvrir ou télécharger le document
                            </a>
                          )}
                        </div>
                      ))}
                      <button
                        style={{ ...button, background: "#23865b" }}
                        onClick={() => completeLesson(enrollment.id, activeLesson.id)}
                      >
                        Marquer cette leçon comme terminée
                      </button>
                    </article>
                  )}
                </div>
              )}

              <p>Inscription : {statusLabel[enrollment.status] || enrollment.status}</p>

              {Number(enrollment.price) > 0 && (
                <div style={{ borderLeft: "3px solid #667eea", paddingLeft: 12 }}>
                  <p>
                    Paiement : {{
                      submitted: "Référence reçue — vérification en cours",
                      verified: "Paiement confirmé — accès activé",
                      rejected: "Paiement refusé",
                      pending: "En attente de paiement"
                    }[enrollment.payment_status] ||
                      (enrollment.payment_status || "Aucun paiement déclaré")}
                  </p>
                  {enrollment.payment_reference && (
                    <p>Référence : {enrollment.payment_reference}</p>
                  )}
                  {enrollment.payment_status === "rejected" && (
                    <p style={{ color: "#ff9da7" }}>
                      Motif du rejet : {enrollment.rejection_reason || "Motif non précisé."}
                    </p>
                  )}
                </div>
              )}

              <button
                style={button}
                disabled={enrollment.status !== "active"}
                onClick={() => loadProgress(enrollment.id)}
              >
                Voir ma progression
              </button>

              {progressByEnrollment[enrollment.id] && (
                <div style={{
                  marginTop: 12,
                  padding: 12,
                  borderRadius: 10,
                  background: "#10182b"
                }}>
                  <h4>Ma progression pédagogique</h4>
                  <p>
                    {progressByEnrollment[enrollment.id].completedLessons}
                    {" / "}
                    {progressByEnrollment[enrollment.id].totalLessons}
                    {" leçons terminées"}
                  </p>
                  <div style={{
                    height: 12,
                    background: "#34415f",
                    borderRadius: 10,
                    overflow: "hidden"
                  }}>
                    <div style={{
                      width: `${progressByEnrollment[enrollment.id].progressPercent}%`,
                      height: "100%",
                      background: "#45bd85"
                    }} />
                  </div>
                  <strong>
                    {progressByEnrollment[enrollment.id].progressPercent} %
                  </strong>

                  {progressByEnrollment[enrollment.id].lessons.map(lesson => (
                    <div key={lesson.id} style={{
                      borderTop: "1px solid #34415f",
                      padding: "10px 0",
                      marginTop: 8
                    }}>
                      <strong>{lesson.module_title}</strong>
                      <p>{lesson.title}</p>
                      <p>
                        Statut : {
                          lesson.progress_status === "completed"
                            ? "Terminée"
                            : lesson.progress_status === "in_progress"
                              ? "En cours"
                              : "À commencer"
                        }
                      </p>
                      {lesson.progress_status !== "completed" && (
                        <button
                          style={button}
                          onClick={() => completeLesson(enrollment.id, lesson.id)}
                        >
                          Marquer comme terminée
                        </button>
                      )}
                    </div>
                  ))}

                  {!progressByEnrollment[enrollment.id].lessons.length && (
                    <p>Aucune leçon publiée et accessible pour cette formation.</p>
                  )}
                </div>
              )}

              <p>Tarif : {enrollment.price} {enrollment.currency}</p>

              {Number(enrollment.price) > 0 &&
                enrollment.status === "pending" &&
                (!enrollment.payment_status || enrollment.payment_status === "rejected") && (
                <div>
                  <label>Référence de paiement</label>
                  <input
                    style={input}
                    value={reference}
                    onChange={e => setReference(e.target.value)}
                    placeholder="Référence reçue après paiement"
                  />
                  <button
                    style={button}
                    disabled={!reference.trim()}
                    onClick={() => submitPayment(enrollment.id)}
                  >
                    Transmettre la référence
                  </button>
                </div>
              )}
            </article>
          ))}
        </section>


        {/* CLASSES VIRTUELLES — ACADEMY V1 */}
        {courseContent?.canTeach && (
          <section style={box}>
            <h2>Classes virtuelles</h2>
            <p>Programmer et gérer les séances de cette formation.</p>

            <h3>Programmer une séance</h3>
            <label>Titre de la séance</label>
            <input
              style={input}
              value={liveForm.title}
              placeholder="Ex. : Entrepreneuriat — séance 1"
              onChange={e => setLiveForm({ ...liveForm, title: e.target.value })}
            />

            <label>Description</label>
            <textarea
              style={input}
              value={liveForm.description}
              onChange={e => setLiveForm({ ...liveForm, description: e.target.value })}
            />

            <label>Plateforme</label>
            <select
              style={input}
              value={liveForm.provider}
              onChange={e => setLiveForm({ ...liveForm, provider: e.target.value })}
            >
              <option value="zoom">Zoom</option>
              <option value="teams">Microsoft Teams</option>
              <option value="external">Lien externe existant</option>
            </select>

            {liveForm.provider === "external" && (
              <>
                <label>Lien HTTPS de la réunion</label>
                <input
                  style={input}
                  type="url"
                  placeholder="https://..."
                  value={liveForm.externalUrl}
                  onChange={e => setLiveForm({ ...liveForm, externalUrl: e.target.value })}
                />
              </>
            )}

            <label>Date et heure de début</label>
            <input
              style={input}
              type="datetime-local"
              value={liveForm.startsAt}
              onChange={e => setLiveForm({ ...liveForm, startsAt: e.target.value })}
            />

            <label>Date et heure de fin</label>
            <input
              style={input}
              type="datetime-local"
              value={liveForm.endsAt}
              onChange={e => setLiveForm({ ...liveForm, endsAt: e.target.value })}
            />

            <button
              type="button"
              style={button}
              onClick={createLiveSession}
            >
              Programmer la classe virtuelle
            </button>

            <h3>Calendrier et séances</h3>
            <button
              style={button}
              onClick={() => loadLiveSessions(courseContent.course.id)}
            >
              Actualiser les séances
            </button>

            {liveSessions.length === 0 && <p>Aucune séance programmée.</p>}

            {liveSessions.map(session => (
              <article key={session.id} style={{ ...box, background: "#202b45" }}>
                <h4>{session.title}</h4>
                <p>Plateforme : {session.provider}</p>
                <p>Début : {new Date(session.starts_at).toLocaleString()}</p>
                <p>Fin : {new Date(session.ends_at).toLocaleString()}</p>
                <p>État : {session.status}</p>

                {session.join_url && session.status !== "cancelled" && (
                  <a
                    href={session.join_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ ...button, display: "inline-block", textDecoration: "none" }}
                  >
                    Rejoindre la classe
                  </a>
                )}

                {session.status === "scheduled" && (
                  <button
                    style={{ ...button, background: "#9b3545" }}
                    onClick={() => cancelLiveSession(session.id)}
                  >
                    Annuler la séance
                  </button>
                )}

                <button
                  style={button}
                  onClick={() => loadAttendance(session.id)}
                >
                  Voir les présences
                </button>

                <button
                  style={button}
                  onClick={() => recordAttendance(session.id)}
                >
                  Enregistrer une présence
                </button>

                {attendanceBySession[session.id] && (
                  <div>
                    <h4>Historique des présences</h4>
                    {attendanceBySession[session.id].length === 0
                      ? <p>Aucune présence enregistrée.</p>
                      : attendanceBySession[session.id].map(row => (
                        <p key={row.id}>
                          {row.username} — arrivée : {row.joined_at || "Non renseignée"}
                          {" — "}départ : {row.left_at || "Non renseigné"}
                          {" — "}{row.duration_minutes} min
                        </p>
                      ))
                    }
                  </div>
                )}
              </article>
            ))}
          </section>
        )}

        {profile?.isAcademyAdmin && (
          <section style={box}>
            <h2>Paiements à vérifier</h2>
            {!profile.pendingPayments?.length && (
              <p>Aucun paiement en attente de vérification.</p>
            )}
            {profile.pendingPayments?.map(payment => (
              <article key={payment.payment_id} style={{ ...box, background: "#202b45" }}>
                <h3>{payment.course_title}</h3>
                <p>Apprenant : {payment.learner_id}</p>
                <p>Référence : <strong>{payment.reference}</strong></p>
                <p>Montant : {payment.amount} {payment.currency}</p>
                <p>Soumis le : {payment.submitted_at}</p>
                <button
                  style={{ ...button, background: "#23865b" }}
                  onClick={() => reviewPayment(payment.payment_id, "verified")}
                >
                  Valider le paiement
                </button>
                <button
                  style={{ ...button, background: "#a33e4b" }}
                  onClick={() => reviewPayment(payment.payment_id, "rejected")}
                >
                  Rejeter
                </button>
              </article>
            ))}
          </section>
        )}

        {profile?.isAcademyAdmin && (
          <section style={box}>
            <h2>Mes formations créées</h2>
            {!profile.createdCourses?.length && <p>Aucune formation créée.</p>}
            {profile.createdCourses?.map(course => (
              <article key={course.id} style={{ ...box, background: "#202b45" }}>
                <h3>{course.title}</h3>
                <p>Statut : {{
                  draft: "Brouillon",
                  published: "Publiée",
                  archived: "Archivée"
                }[course.status] || course.status}</p>
                <p>Tarif : {course.price} {course.currency}</p>
                {course.status === "draft" && (
                  <button
                    style={button}
                    onClick={() => publishCourse(course.id)}
                  >
                    Publier la formation
                  </button>
                )}
              </article>
            ))}
          </section>
        )}


        {editableCourses.length > 0 && (
          <section style={box}>
            <h2>Éditeur pédagogique</h2>
            <label>Formation à gérer</label>
            <select
              style={input}
              value={courseContent?.course?.id || ""}
              onChange={e => {
                if (e.target.value) loadCourseContent(e.target.value);
                else setCourseContent(null);
              }}
            >
              <option value="">Sélectionner une formation</option>
              {editableCourses.map(course => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>

            {courseContent?.canTeach && (
              <>
                <h3>Créer un module</h3>
                <input
                  style={input}
                  value={moduleTitle}
                  placeholder="Titre du module"
                  onChange={e => setModuleTitle(e.target.value)}
                />
                <button
                  style={button}
                  disabled={!moduleTitle.trim()}
                  onClick={() => createModule(courseContent.course.id)}
                >
                  Ajouter le module
                </button>

                {courseContent.modules.map(module => (
                  <article key={module.id} style={{ ...box, background: "#202b45" }}>
                    <h3>{module.title}</h3>
                    {module.lessons.map(lesson => (
                      <div key={lesson.id} style={{ borderTop: "1px solid #455475", padding: 10 }}>
                        <strong>{lesson.title}</strong>
                        <p>Statut : {lesson.status} — Visibilité : {lesson.visibility}</p>
                        {(lesson.resources || []).map(resource => (
                          <div key={resource.id} style={{
                            display: "flex", justifyContent: "space-between",
                            alignItems: "center", gap: 8, margin: "6px 0"
                          }}>
                            <span>{resource.filename}</span>
                            <button
                              style={{ ...button, background: "#9b3545" }}
                              onClick={() => deleteResource(resource.id)}
                            >
                              Supprimer
                            </button>
                          </div>
                        ))}
                        <button
                          style={button}
                          onClick={() => setEditingLesson({ ...lesson })}
                        >
                          Modifier la leçon
                        </button>
                        {editingLesson?.id === lesson.id && (
                          <div>
                            <label>Titre</label>
                            <input
                              style={input}
                              value={editingLesson.title}
                              onChange={e => setEditingLesson({
                                ...editingLesson, title: e.target.value
                              })}
                            />
                            <label>Contenu pédagogique</label>
                            <textarea
                              style={{ ...input, minHeight: 180 }}
                              value={editingLesson.content || ""}
                              onChange={e => setEditingLesson({
                                ...editingLesson, content: e.target.value
                              })}
                            />
                            <label>Visibilité</label>
                            <select
                              style={input}
                              value={editingLesson.visibility}
                              onChange={e => setEditingLesson({
                                ...editingLesson, visibility: e.target.value
                              })}
                            >
                              <option value="public">Publique</option>
                              <option value="enrolled">Apprenants inscrits</option>
                              <option value="restricted">Équipe pédagogique</option>
                            </select>
                            <label>Statut</label>
                            <select
                              style={input}
                              value={editingLesson.status}
                              onChange={e => setEditingLesson({
                                ...editingLesson, status: e.target.value
                              })}
                            >
                              <option value="draft">Brouillon</option>
                              <option value="published">Publiée</option>
                              <option value="archived">Archivée</option>
                            </select>
                            <label>Importer audio, vidéo ou document (250 Mo maximum)</label>
                            <input
                              style={input}
                              type="file"
                              accept="audio/*,video/*,.pdf,.doc,.docx,.ppt,.pptx,.xlsx"
                              disabled={resourceBusy}
                              onChange={e => {
                                const file = e.target.files?.[0];
                                if (file) uploadResource(editingLesson.id, file);
                                e.target.value = "";
                              }}
                            />
                            <button style={button} onClick={saveLesson}>
                              Enregistrer la leçon
                            </button>
                            <button
                              style={{ ...button, background: "#455475" }}
                              onClick={() => setEditingLesson(null)}
                            >
                              Annuler
                            </button>
                          </div>
                        )}
                      </div>
                    ))}

                    <h4>Ajouter une leçon</h4>
                    <input
                      style={input}
                      placeholder="Titre de la leçon"
                      value={lessonForm.moduleId === module.id ? lessonForm.title : ""}
                      onChange={e => setLessonForm({
                        ...lessonForm, moduleId: module.id, title: e.target.value
                      })}
                    />
                    <textarea
                      style={{ ...input, minHeight: 130 }}
                      placeholder="Rédiger le contenu de la leçon..."
                      value={lessonForm.moduleId === module.id ? lessonForm.content : ""}
                      onChange={e => setLessonForm({
                        ...lessonForm, moduleId: module.id, content: e.target.value
                      })}
                    />
                    <label>Visibilité de la leçon</label>
                    <select
                      style={input}
                      value={lessonForm.moduleId === module.id ? lessonForm.visibility : "enrolled"}
                      onChange={e => setLessonForm({
                        ...lessonForm, moduleId: module.id, visibility: e.target.value
                      })}
                    >
                      <option value="public">Publique</option>
                      <option value="enrolled">Apprenants inscrits</option>
                      <option value="restricted">Équipe pédagogique</option>
                    </select>
                    <label>Pondération</label>
                    <input
                      style={input}
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={lessonForm.moduleId === module.id ? lessonForm.weight : "1"}
                      onChange={e => setLessonForm({
                        ...lessonForm, moduleId: module.id, weight: e.target.value
                      })}
                    />
                    <button
                      style={button}
                      disabled={lessonForm.moduleId !== module.id || !lessonForm.title.trim()}
                      onClick={() => createLesson(module.id)}
                    >
                      Créer la leçon
                    </button>
                  </article>
                ))}
              </>
            )}
          </section>
        )}

        {profile?.isAcademyAdmin && (
          <section style={box}>
            <h2>Administration — Créer une formation</h2>
            <form onSubmit={createCourse}>
              <label>Titre de la formation</label>
              <input
                style={input}
                required
                maxLength={180}
                value={form.title}
                onChange={e => setForm({ ...form, title: e.target.value })}
              />
              <label>Description</label>
              <textarea
                style={{ ...input, minHeight: 100 }}
                value={form.description}
                onChange={e => setForm({ ...form, description: e.target.value })}
              />
              <label>Catégorie</label>
              <input
                style={input}
                value={form.category}
                onChange={e => setForm({ ...form, category: e.target.value })}
              />
              <label>Prix en USD (0 = gratuit)</label>
              <input
                style={input}
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={e => setForm({ ...form, price: e.target.value })}
              />
              <button style={button} type="submit">Créer la formation</button>
            </form>
          </section>
        )}

        <section style={box}>
          <h2>Équipe pédagogique</h2>
          <p>Formations gérées : {profile?.managedCourses?.length || 0}</p>
          <p>Formations enseignées : {profile?.teachingCourses?.length || 0}</p>
        </section>
      </div>
    </main>
  );
}
