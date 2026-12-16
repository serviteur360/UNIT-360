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
  const [reviewers, setReviewers] = useState([]);
  const [assignmentId, setAssignmentId] = useState("");
  const [reviewerSelection, setReviewerSelection] = useState("");
  const [rightsHolder, setRightsHolder] = useState("");
  const [rightsBasis, setRightsBasis] = useState("");
  const [rightsAccepted, setRightsAccepted] = useState(false);
  const [subscriptions, setSubscriptions] = useState([]);
  const [subscriptionQueue, setSubscriptionQueue] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [purchaseQueue, setPurchaseQueue] = useState([]);
  const [readerPublication, setReaderPublication] = useState(null);
  const [readerUrl, setReaderUrl] = useState("");
  const [uploading, setUploading] = useState("");
  const [coverFile, setCoverFile] = useState(null);
  const [manuscriptFile, setManuscriptFile] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    title: "", subtitle: "", publication_type: "book",
    abstract: "", language: "fr", access_model: "free", sale_price: 10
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
        const a = await call("/subscriptions/mine");
        setSubscriptions(a.subscriptions || []);
      } catch {}
      try {
        const q = await call("/subscriptions/admin/queue");
        setSubscriptionQueue(q.payments || []);
      } catch {}
      try {
        const p = await call("/purchases/mine");
        setPurchases(p.purchases || []);
      } catch {}
      try {
        const q = await call("/purchases/admin/queue");
        setPurchaseQueue(q.purchases || []);
      } catch {}
      try {
        const q = await call("/editorial/queue");
        setQueue(q.publications || []);
        setLibraryRole(q.role || "");
      } catch {}
      try {
        const r = await call("/reviewers");
        setReviewers(r.reviewers || []);
      } catch { setReviewers([]); }
      try {
        const s = await call("/staff");
        setStaff(s.staff || []);
      } catch {}
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => { load(); }, []);

  useEffect(() => {
    return () => {
      if (readerUrl) URL.revokeObjectURL(readerUrl);
    };
  }, [readerUrl]);

  async function uploadManuscript(publicationId, file) {
    if (!file) return;
    setError(""); setMessage("");
    setUploading(publicationId);
    try {
      const data = new FormData();
      data.append("manuscript", file);
      const response = await fetch(
        API + `/publications/${publicationId}/file`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token()}` },
          body: data
        }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Dépôt impossible.");
      setMessage("Manuscrit PDF déposé dans l'espace privé.");
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setUploading("");
    }
  }

  async function uploadCover(publicationId, file) {
    if (!file) return;
    setError(""); setMessage("");
    setUploading(publicationId);
    try {
      const data = new FormData();
      data.append("cover", file);
      const response = await fetch(
        API + `/publications/${publicationId}/cover`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token()}` },
          body: data
        }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Dépôt de couverture impossible.");
      setMessage("Couverture déposée avec succès.");
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setUploading("");
    }
  }

  async function openReader(publication) {
    setError(""); setMessage("");
    try {
      const response = await fetch(
        API + `/publications/${publication.id}/read`,
        { headers: { Authorization: `Bearer ${token()}` } }
      );
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Lecture impossible.");
      }
      const blob = await response.blob();
      if (readerUrl) URL.revokeObjectURL(readerUrl);
      setReaderUrl(URL.createObjectURL(blob));
      setReaderPublication(publication);
    } catch (e) {
      setError(e.message);
    }
  }

  async function saveProgress(publicationId) {
    const value = window.prompt("Progression de lecture (en %) :");
    if (value === null) return;
    const percent = Number(value);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      setError("Saisissez une progression entre 0 et 100.");
      return;
    }
    try {
      await call(`/publications/${publicationId}/progress`, {
        method: "PUT",
        body: JSON.stringify({
          progress_percent: percent,
          last_position: `${percent}%`
        })
      });
      setMessage("Progression de lecture enregistrée.");
    } catch (e) {
      setError(e.message);
    }
  }

  function closeReader() {
    setReaderPublication(null);
    if (readerUrl) URL.revokeObjectURL(readerUrl);
    setReaderUrl("");
  }

  async function requestSubscription() {
    try {
      const result = await call("/subscriptions", {method:"POST", body:"{}"});
      const id = result.subscription.id;
      const info = await call(`/subscriptions/${id}/payment-info`);
      const message = `Bonjour, je souhaite régler mon abonnement annuel à la bibliothèque UNITÉ 360 de 10 USD. Merci de me communiquer les modalités de paiement.`;
      if (info.whatsapp) {
        const phone = info.whatsapp.replace(/\\D/g, "");
        window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, "_blank");
      } else if (info.email) {
        window.location.href = `mailto:${info.email}?subject=${encodeURIComponent("Abonnement bibliothèque UNITÉ 360")}&body=${encodeURIComponent(message)}`;
      } else {
        setMessage("Demande créée. Les coordonnées du gestionnaire ne sont pas configurées.");
      }
      await load();
      setMessage("Demande d'abonnement créée : 10 USD pour 12 mois. Contactez le gestionnaire pour payer.");
    } catch(e) { setError(e.message); }
  }

  async function declareSubscriptionPayment(id) {
    try {
      const method = window.prompt("Moyen de paiement : M-Pesa, Airtel Money, Orange Money, Banque ou Espèces");
      if (!method) return;
      const reference = window.prompt(method === "Espèces" ? "Référence ou numéro du reçu de paiement en espèces :" : "Référence de la transaction :");
      if (!reference) return;
      await call(`/subscriptions/${id}/payment`, {
        method:"POST",
        body:JSON.stringify({method,reference})
      });
      setMessage("Paiement déclaré, en attente de vérification.");
      await load();
    } catch(e) { setError(e.message); }
  }

  async function verifySubscriptionPayment(id, decision) {
    try {
      await call(`/subscriptions/payments/${id}/verify`, {
        method:"PATCH", body:JSON.stringify({decision})
      });
      setMessage(decision === "verified" ? "Paiement vérifié : abonnement activé pour 12 mois." : "Paiement refusé.");
      await load();
    } catch(e) { setError(e.message); }
  }

  async function requestPurchase(publicationId) {
    setError(""); setMessage("");
    try {
      const result = await call(`/publications/${publicationId}/purchase`, {
        method: "POST",
        body: "{}"
      });
      setMessage(`Demande créée pour « ${result.title} » : ${result.amount} USD. Déclarez votre paiement dans Mes achats.`);
      setTab("purchases");
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function declarePurchasePayment(id) {
    try {
      const method = window.prompt("Moyen de paiement : M-Pesa, Airtel Money, Orange Money, Banque ou Espèces");
      if (!method) return;
      const reference = window.prompt("Référence de transaction ou numéro du reçu :");
      if (!reference) return;
      await call(`/purchases/${id}/payment`, {
        method: "POST",
        body: JSON.stringify({ method, reference })
      });
      setMessage("Paiement déclaré. Il reste à vérifier par le gestionnaire.");
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function downloadPurchase(id, title) {
    setError(""); setMessage("");
    try {
      const response = await fetch(
        API + `/publications/${id}/download`,
        { headers: { Authorization: `Bearer ${token()}` } }
      );
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Téléchargement impossible.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(title || "ouvrage").replace(/[^a-z0-9_-]/gi, "_")}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setMessage("Téléchargement autorisé. Le PDF comporte un filigrane personnalisé.");
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function verifyPurchase(id, decision) {
    try {
      await call(`/purchases/${id}/verify`, {
        method: "PATCH",
        body: JSON.stringify({ decision })
      });
      setMessage(decision === "verified"
        ? "Paiement vérifié : téléchargement autorisé."
        : "Paiement refusé : aucun téléchargement autorisé.");
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function create(e) {
    e.preventDefault();
    setError(""); setMessage("");

    if (!rightsHolder.trim() || !rightsBasis.trim() || !rightsAccepted) {
      setError("Veuillez compléter et confirmer la déclaration des droits avant le dépôt.");
      return;
    }

    try {
      const created = await call("/publications", {
        method: "POST", body: JSON.stringify(form)
      });

      if (coverFile) {
        const data = new FormData();
        data.append("cover", coverFile);
        const response = await fetch(
          API + `/publications/${created.publicationId}/cover`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token()}` },
            body: data
          }
        );
        const result = await response.json();
        if (!response.ok) {
          setError("Brouillon créé, mais couverture non déposée : " +
            (result.error || "erreur inconnue") +
            ". Vous pourrez la déposer depuis Mes manuscrits.");
          setTab("mine");
          await load();
          return;
        }
      }

      if (manuscriptFile) {
        const data = new FormData();
        data.append("manuscript", manuscriptFile);
        const response = await fetch(
          API + `/publications/${created.publicationId}/file`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token()}` },
            body: data
          }
        );
        const result = await response.json();
        if (!response.ok) {
          setError("Brouillon créé, mais PDF non déposé : " +
            (result.error || "erreur inconnue") +
            ". Vous pourrez réessayer depuis Mes manuscrits.");
          setTab("mine");
          await load();
          return;
        }
      }

      try {
        await call(`/publications/${created.publicationId}/rights`, {
          method: "POST",
          body: JSON.stringify({
            rights_holder: rightsHolder.trim(),
            rights_basis: rightsBasis.trim(),
            subscription_allowed: ["subscription", "both"].includes(form.access_model),
            individual_sale_allowed: ["purchase", "both"].includes(form.access_model)
          })
        });
      } catch (rightsError) {
        setError("Brouillon créé, mais déclaration des droits non enregistrée : " +
          rightsError.message + ". Reprenez-la depuis Mes manuscrits.");
        setTab("mine");
        await load();
        return;
      }

      setMessage(manuscriptFile
        ? "Manuscrit créé avec son PDF dans l'espace privé."
        : coverFile
          ? "Manuscrit créé avec sa couverture."
          : "Manuscrit créé en brouillon.");
      setCoverFile(null);
      setManuscriptFile(null);
      setRightsHolder("");
      setRightsBasis("");
      setRightsAccepted(false);
      setForm({
        title: "", subtitle: "", publication_type: "book",
        abstract: "", language: "fr", access_model: "free", sale_price: 10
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

  function assign(item) {
    setAssignmentId(item.id);
    setReviewerSelection(reviewers[0]?.user_id || "");
    setError("");
  }

  async function confirmAssign(item) {
    if (!reviewerSelection) {
      setError("Aucun évaluateur actif disponible.");
      return;
    }
    try {
      await call(`/publications/${item.id}/assign-reviewer`, {
        method: "POST",
        body: JSON.stringify({ reviewer_id: reviewerSelection })
      });
      setAssignmentId("");
      setReviewerSelection("");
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

    {["catalog","mine","create","queue","staff","subscription","purchases","purchaseQueue"].map(t =>
      <button key={t} style={button} onClick={() => setTab(t)}>
        {{
          catalog: "Catalogue",
          mine: "Mes manuscrits",
          create: "Déposer un manuscrit",
          queue: "Espace éditorial",
          staff: "Équipe éditoriale",
          subscription: "Abonnement annuel",
          purchases: "Mes achats",
          purchaseQueue: "Vérifier les achats"
        }[t]}
      </button>
    )}

    {message && <p style={{color:"#72e0a8"}}>{message}</p>}
    {error && <p style={{color:"#ff9999"}}>{error}</p>}


    {readerPublication && readerUrl && <section style={{
      ...card, position:"fixed", inset:"3%", zIndex:1000,
      overflow:"auto", margin:0, boxShadow:"0 0 0 100vmax rgba(0,0,0,.75)"
    }}>
      <h3>Lecture en ligne — {readerPublication.title}</h3>
      <button style={button} onClick={closeReader}>Fermer le lecteur</button>
      <button style={button} onClick={() => saveProgress(readerPublication.id)}>
        Enregistrer ma progression
      </button>
      <iframe
        title={`Lecture de ${readerPublication.title}`}
        src={readerUrl}
        style={{width:"100%",height:"75vh",border:"1px solid #ccd4dc",marginTop:12}}
      />
      <p style={{color:"#596579"}}>
        Lecture réservée à votre compte. Le document n'est pas proposé au téléchargement.
        Des captures d'écran ou copies externes restent techniquement possibles.
      </p>
    </section>}

    {tab === "subscription" && <section style={card}>
      <h3>Abonnement annuel à la bibliothèque</h3>
      <p><strong>10 USD / 12 mois</strong></p>
      <p>Le paiement est vérifié manuellement avant activation.</p>
      <button style={button} onClick={requestSubscription}>Demander mon abonnement</button>
      <h3>Mes abonnements</h3>
      {!subscriptions.length && <p>Aucune demande enregistrée.</p>}
      {subscriptions.map(sub => <article key={sub.id} style={card}>
        <p>Statut : <strong>{sub.status}</strong></p>
        <p>Début : {sub.starts_at || "Non activé"} · Fin : {sub.ends_at || "—"}</p>
        {sub.status === "pending" &&
          <button style={button} onClick={() => declareSubscriptionPayment(sub.id)}>J'ai effectué le paiement</button>}
      </article>)}
      {subscriptionQueue.length > 0 && <>
        <h3>Vérification des paiements — Gestionnaire</h3>
        {subscriptionQueue.map(pay => <article key={pay.id} style={card}>
          <p>{pay.full_name} · {pay.amount} {pay.currency}</p>
          <p>{pay.payment_method} · Référence : {pay.payment_reference}</p>
          <button style={button} onClick={() => verifySubscriptionPayment(pay.id,"verified")}>Valider et activer</button>{" "}
          <button style={button} onClick={() => verifySubscriptionPayment(pay.id,"rejected")}>Refuser</button>
        </article>)}
      </>}
    </section>}
\n    {tab === "purchases" && <section style={card}>
      <h3>Mes achats de livres</h3>
      {!purchases.length && <p>Aucun achat enregistré.</p>}
      {purchases.map(p => <article key={p.id} style={card}>
        <h4>{p.title}</h4>
        <p>Montant : {p.amount} {p.currency}</p>
        <p>État du paiement : <strong>{p.payment_status}</strong></p>
        <p>Téléchargements : {p.download_count}</p>
        {p.payment_status === "pending" &&
          <button style={button} onClick={() => declarePurchasePayment(p.id)}>
            Déclarer mon paiement
          </button>}
        {p.payment_status === "verified" &&
          <button style={button} onClick={() => downloadPurchase(p.publication_id, p.title)}>
            Télécharger mon PDF
          </button>}
      </article>)}
    </section>}

    {tab === "purchaseQueue" && <section style={card}>
      <h3>Vérification des achats — Gestionnaire</h3>
      {!purchaseQueue.length && <p>Aucun paiement en attente, ou accès réservé au gestionnaire.</p>}
      {purchaseQueue.map(p => <article key={p.id} style={card}>
        <h4>{p.title}</h4>
        <p>Acheteur : {p.full_name} · {p.email}</p>
        <p>Montant : {p.amount} {p.currency}</p>
        <p>Moyen : {p.payment_method || "Non déclaré"}</p>
        <p>Référence : {p.payment_reference || "Non déclarée"}</p>
        <button style={button} onClick={() => verifyPurchase(p.id, "verified")}>Valider le paiement</button>
        <button style={button} onClick={() => verifyPurchase(p.id, "rejected")}>Refuser</button>
      </article>)}
    </section>}

    {tab === "catalog" && catalog.length === 0 && <p style={card}>Le catalogue est actuellement vide. Les ouvrages seront affichés après leur publication.</p>}
    {tab === "catalog" && catalog.map(p => <article key={p.id} style={card}>
      {p.cover_available && <img
        src={API + `/publications/${p.id}/cover`}
        alt={`Couverture de ${p.title}`}
        style={{width:"150px",maxHeight:"220px",objectFit:"contain",display:"block",marginBottom:"12px"}}
      />}
      <h3>{p.title}</h3>
      <p>{p.subtitle}</p>
      <p>{p.authors || "Auteur non renseigné"}</p>
      <p>{p.publication_type} · {p.language} · {p.access_model}</p>
      {p.individual_sale_allowed && ["purchase", "both"].includes(p.access_model) &&
        <p><strong>Prix : {Number(p.sale_price || 10).toFixed(2)} USD</strong></p>}
      <p>{p.abstract}</p>
      {p.subscription_allowed && <button style={button} onClick={() => openReader(p)}>Lire en ligne</button>}
      {p.individual_sale_allowed && ["purchase", "both"].includes(p.access_model) &&
        <button style={button} onClick={() => requestPurchase(p.id)}>Acheter ce livre</button>}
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
      <label>Couverture du livre (JPG, PNG ou WebP · 5 Mo maximum)</label>
      <input
        style={field}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={e => setCoverFile(e.target.files?.[0] || null)}
      />
      {coverFile && <small>Image sélectionnée : {coverFile.name}</small>}
      <label>Manuscrit PDF (25 Mo maximum)</label>
      <input
        style={field}
        type="file"
        accept="application/pdf,.pdf"
        onChange={e => {
          const file = e.target.files?.[0] || null;
          if (!file) {
            setManuscriptFile(null);
            return;
          }
          if (!file.name.toLowerCase().endsWith(".pdf") ||
              (file.type && file.type !== "application/pdf")) {
            setError("Veuillez sélectionner un fichier PDF valide.");
            setManuscriptFile(null);
            e.target.value = "";
            return;
          }
          if (file.size > 25 * 1024 * 1024) {
            setError("Le fichier PDF dépasse la limite de 25 Mo.");
            setManuscriptFile(null);
            e.target.value = "";
            return;
          }
          setError("");
          setManuscriptFile(file);
        }}
      />
      {manuscriptFile &&
        <small>PDF sélectionné : {manuscriptFile.name}</small>}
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

      <h4>Déclaration des droits d'auteur</h4>
      <p>Ces informations sont nécessaires avant la soumission du manuscrit à l'édition.</p>
      <label>Titulaire des droits</label>
      <input style={field} required maxLength="250" value={rightsHolder}
        onChange={e => setRightsHolder(e.target.value)}
        placeholder="Nom de l'auteur ou du titulaire des droits"/>
      <label>Fondement des droits</label>
      <textarea style={field} required rows="3" maxLength="2000"
        value={rightsBasis}
        onChange={e => setRightsBasis(e.target.value)}
        placeholder="Ex. : œuvre originale dont je suis l'auteur, contrat ou licence..."/>
      <label style={{display:"block",margin:"12px 0"}}>
        <input type="checkbox" checked={rightsAccepted}
          onChange={e => setRightsAccepted(e.target.checked)}/>
        {" "}Je confirme être habilité à déclarer ces droits et autoriser le mode d'accès choisi.
      </label>
      {["purchase", "both"].includes(form.access_model) && <>
        <label>Prix de vente individuel (USD)</label>
        <input style={field} type="number" min="0.01" max="100000" step="0.01"
          required value={form.sale_price}
          onChange={e => setForm({...form, sale_price: e.target.value})}/>
        <small>Prix proposé par l'auteur, sous réserve de validation des droits.</small>
      </>}
      <button style={button}>Créer le brouillon</button>
    </form>}

    {tab === "mine" && mine.length === 0 && <p style={card}>Vous n’avez pas encore de manuscrit enregistré.</p>}
    {tab === "mine" && mine.map(p => <article key={p.id} style={card}>
      <h3>{p.title}</h3>
      <p>Statut : {p.status} · Révision : {p.review_round}</p>
      <p>Accès : {p.access_model}</p>
      {["draft","revision_requested"].includes(p.status) && <>
        <label style={{display:"block",margin:"10px 0"}}>
          Déposer ou remplacer la couverture (JPG, PNG ou WebP)
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            style={field}
            disabled={uploading === p.id}
            onChange={e => {
              uploadCover(p.id, e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        <label style={{display:"block",margin:"10px 0"}}>
          Déposer le manuscrit PDF (25 Mo maximum)
          <input
            type="file"
            accept="application/pdf,.pdf"
            disabled={uploading === p.id}
            style={field}
            onChange={e => {
              uploadManuscript(p.id, e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        {uploading === p.id && <p>Dépôt en cours…</p>}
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
      {libraryRole !== "reviewer" && <>
        <button style={button} onClick={() => assign(p)}>Attribuer un évaluateur</button>
        {assignmentId === p.id && <div style={card}>
          <label>Choisir un évaluateur actif</label>
          <select style={field} value={reviewerSelection}
            onChange={e => setReviewerSelection(e.target.value)}>
            <option value="">Sélectionner un évaluateur</option>
            {reviewers.map(r => <option key={r.user_id} value={r.user_id}>{r.full_name}</option>)}
          </select>
          {!reviewers.length && <p>Aucun évaluateur actif disponible.</p>}
          <button style={button} disabled={!reviewerSelection}
            onClick={() => confirmAssign(p)}>Confirmer l'attribution</button>
          <button style={button} onClick={() => setAssignmentId("")}>Annuler</button>
        </div>}
      </>}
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
