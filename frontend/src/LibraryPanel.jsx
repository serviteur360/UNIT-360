import { useEffect, useState } from "react";

const API = "/api/library";
const token = () => localStorage.getItem("unite360_token");

async function call(path, options = {}) {
  const r = await fetch(API + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token()}`
    }
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Opération impossible.");
  return data;
}

export default function LibraryPanel({ onBack }) {
  const [tab, setTab] = useState("catalog");
  const [catalog, setCatalog] = useState([]);
  const [mine, setMine] = useState([]);
  const [queue, setQueue] = useState([]);
  const [libraryRole, setLibraryRole] = useState("");
  const [staff, setStaff] = useState([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    title: "", subtitle: "", publication_type: "book",
    abstract: "", language: "fr", access_model: "free"
  });

  const user = JSON.parse(localStorage.getItem("unite360_user") || "null");

  async function load() {
    setError("");
    try {
      const c = await fetch(API + "/catalog").then(r => r.json());
      setCatalog(c.publications || []);
      const m = await call("/mine");
      setMine(m.publications || []);
      try {
        const q = await call("/editorial/queue");
        setQueue(q.publications || []);
        setLibraryRole(q.role || "");
      } catch {}
      try {
        const s = await call("/staff");
        setStaff(s.staff || []);
      } catch {}
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => { load(); }, []);

  async function create(e) {
    e.preventDefault();
    setError(""); setMessage("");
    try {
      await call("/publications", {
        method: "POST", body: JSON.stringify(form)
      });
      setMessage("Manuscrit créé en brouillon.");
      setForm({
        title: "", subtitle: "", publication_type: "book",
        abstract: "", language: "fr", access_model: "free"
      });
      setTab("mine");
      await load();
    } catch (e) { setError(e.message); }
  }

  async function rights(id, access) {
    const holder = window.prompt("Titulaire des droits d'auteur :");
    if (!holder) return;
    const basis = window.prompt("Fondement des droits (auteur, contrat, licence...) :");
    if (!basis) return;
    try {
      await call(`/publications/${id}/rights`, {
        method: "POST",
        body: JSON.stringify({
          rights_holder: holder,
          rights_basis: basis,
          subscription_allowed: ["subscription","both"].includes(access),
          individual_sale_allowed: ["purchase","both"].includes(access)
        })
      });
      setMessage("Déclaration des droits enregistrée.");
      await load();
    } catch (e) { setError(e.message); }
  }

  async function submit(id) {
    try {
      await call(`/publications/${id}/submit`, { method: "POST", body: "{}" });
      setMessage("Manuscrit soumis à l'équipe éditoriale.");
      await load();
    } catch (e) { setError(e.message); }
  }

  async function review(item) {
    const choice = window.prompt(
      "CHOISIR LA DÉCISION :\n1 — Accepter le manuscrit\n2 — Demander une révision\n3 — Rejeter le manuscrit"
    );
    const decisions = {
      "1": "recommend_accept",
      "2": "recommend_revision",
      "3": "recommend_reject"
    };
    const decision = decisions[(choice || "").trim()];
    if (!decision) {
      setError("Choix invalide. Sélectionnez 1, 2 ou 3.");
      return;
    }

    const comments = window.prompt("Commentaires détaillés de l'évaluation :");
    if (!comments || comments.trim().length < 5) {
      setError("Veuillez saisir un commentaire d'au moins 5 caractères.");
      return;
    }

    try {
      await call(`/publications/${item.id}/reviews`, {
        method: "POST",
        body: JSON.stringify({ decision, comments: comments.trim() })
      });
      setMessage("Évaluation enregistrée.");
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function assign(item) {
    const reviewer_id = window.prompt("Identifiant de l'évaluateur habilité :");
    if (!reviewer_id) return;
    try {
      await call(`/publications/${item.id}/assign-reviewer`, {
        method: "POST", body: JSON.stringify({ reviewer_id })
      });
      setMessage("Évaluateur attribué.");
      await load();
    } catch (e) { setError(e.message); }
  }

  async function publish(item) {
    if (!window.confirm("Confirmer la publication après vérification des droits et évaluations ?")) return;
    try {
      await call(`/publications/${item.id}/publish`, {
        method: "POST", body: "{}"
      });
      setMessage("Publication autorisée.");
      await load();
    } catch (e) { setError(e.message); }
  }

  async function addStaff() {
    const user_id = window.prompt("Identifiant de l'utilisateur actif :");
    if (!user_id) return;
    const role = window.prompt("Rôle : editor ou reviewer");
    if (!["editor", "reviewer"].includes(role)) return;
    try {
      await call("/staff", {
        method: "POST", body: JSON.stringify({ user_id, role })
      });
      setMessage("Habilitation attribuée.");
      await load();
    } catch (e) { setError(e.message); }
  }

  const button = {
    padding: "9px 13px", margin: 4, border: 0,
    borderRadius: 7, cursor: "pointer", background: "#176b52",
    color: "white"
  };
  const field = {
    display: "block", width: "100%", boxSizing: "border-box",
    padding: 10, margin: "7px 0 13px", borderRadius: 7,
    border: "1px solid #ccd4dc"
  };
  const card = {
    background: "white", color: "#172033", padding: 14,
    borderRadius: 10, margin: "12px 0", border: "1px solid #e1e6eb"
  };

  return <main style={{ padding: 18, maxWidth: 900, margin: "auto", color: "white" }}>
    <button style={button} onClick={onBack}>← Retour</button>
    <h2>Bibliothèque & Maison d'édition</h2>
    <p>Ouvrages, manuscrits, publications scientifiques et gouvernance éditoriale.</p>

    {["catalog","mine","create","queue","staff"].map(t =>
      <button key={t} style={button} onClick={() => setTab(t)}>
        {{
          catalog: "Catalogue",
          mine: "Mes manuscrits",
          create: "Déposer un manuscrit",
          queue: "Espace éditorial",
          staff: "Équipe éditoriale"
        }[t]}
      </button>
    )}

    {message && <p style={{color:"#72e0a8"}}>{message}</p>}
    {error && <p style={{color:"#ff9999"}}>{error}</p>}

    {tab === "catalog" && catalog.length === 0 && <p style={card}>Le catalogue est actuellement vide. Les ouvrages seront affichés après leur publication.</p>}
    {tab === "catalog" && catalog.map(p => <article key={p.id} style={card}>
      <h3>{p.title}</h3>
      <p>{p.subtitle}</p>
      <p>{p.authors || "Auteur non renseigné"}</p>
      <p>{p.publication_type} · {p.language} · {p.access_model}</p>
      <p>{p.abstract}</p>
    </article>)}

    {tab === "create" && <form onSubmit={create} style={card}>
      <h3>Nouveau manuscrit</h3>
      <label>Titre</label>
      <input style={field} required maxLength="250" value={form.title}
        onChange={e => setForm({...form,title:e.target.value})}/>
      <label>Sous-titre</label>
      <input style={field} value={form.subtitle}
        onChange={e => setForm({...form,subtitle:e.target.value})}/>
      <label>Type de publication</label>
      <select style={field} value={form.publication_type}
        onChange={e => setForm({...form,publication_type:e.target.value})}>
        <option value="book">Livre</option>
        <option value="article">Article scientifique</option>
        <option value="report">Rapport</option>
        <option value="thesis">Mémoire ou thèse</option>
        <option value="other">Autre</option>
      </select>
      <label>Résumé</label>
      <textarea style={field} rows="5" value={form.abstract}
        onChange={e => setForm({...form,abstract:e.target.value})}/>
      <label>Langue</label>
      <select style={field} value={form.language}
        onChange={e => setForm({...form,language:e.target.value})}>
        <option value="fr">Français</option>
        <option value="en">Anglais</option>
        <option value="sw">Swahili</option>
      </select>
      <label>Mode d'accès souhaité</label>
      <select style={field} value={form.access_model}
        onChange={e => setForm({...form,access_model:e.target.value})}>
        <option value="free">Gratuit</option>
        <option value="subscription">Abonnement</option>
        <option value="purchase">Achat individuel</option>
        <option value="both">Abonnement et achat</option>
      </select>
      <button style={button}>Créer le brouillon</button>
    </form>}

    {tab === "mine" && mine.length === 0 && <p style={card}>Vous n’avez pas encore de manuscrit enregistré.</p>}
    {tab === "mine" && mine.map(p => <article key={p.id} style={card}>
      <h3>{p.title}</h3>
      <p>Statut : {p.status} · Révision : {p.review_round}</p>
      <p>Accès : {p.access_model}</p>
      {["draft","revision_requested"].includes(p.status) && <>
        <button style={button} onClick={() => rights(p.id,p.access_model)}>
          Déclarer les droits
        </button>
        <button style={button} onClick={() => submit(p.id)}>
          Soumettre à l'édition
        </button>
      </>}
      <button style={button} onClick={async () => {
        try {
          const r = await call(`/publications/${p.id}/feedback`);
          alert((r.reviews || []).map(x =>
            `Tour ${x.review_round} — ${x.decision || "En attente"}\n${x.comments || ""}`
          ).join("\n\n") || "Aucun avis disponible.");
        } catch(e) { setError(e.message); }
      }}>Consulter les avis</button>
    </article>)}

    {tab === "queue" && queue.length === 0 && <p style={card}>Aucun dossier éditorial disponible, ou accès éditorial non attribué à votre compte.</p>}
    {tab === "queue" && queue.map(p => <article key={p.id} style={card}>
      <h3>{p.title}</h3>
      <p>{p.publication_type} · {p.status}</p>
      {libraryRole !== "reviewer" &&
        <button style={button} onClick={() => assign(p)}>Attribuer un évaluateur</button>}
      {libraryRole === "reviewer" &&
        <button style={button} onClick={() => review(p)}>Évaluer</button>}
      {libraryRole === "manager" &&
        <button style={button} onClick={() => publish(p)}>Valider la publication</button>}
    </article>)}

    {tab === "staff" && <>
      {staff.length === 0 && <p style={card}>Aucun éditeur ou évaluateur enregistré, ou accès réservé au responsable de la Bibliothèque.</p>}
      <button style={button} onClick={addStaff}>Attribuer une habilitation</button>
      {staff.map(s => <article key={s.user_id} style={card}>
        <strong>{s.full_name}</strong>
        <p>{s.role} · {s.status}</p>
        {s.status === "active" && s.role !== "manager" &&
          <button style={button} onClick={async () => {
            try {
              await call(`/staff/${s.user_id}/revoke`, {method:"PATCH",body:"{}"});
              await load();
            } catch(e) { setError(e.message); }
          }}>Révoquer</button>}
      </article>)}
    </>}
  </main>;
}
