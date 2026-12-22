import { useEffect, useState } from "react";

const API = "/api/marketplace";
const token = () => localStorage.getItem("unite360_token");

async function call(path, options = {}) {
  const response = await fetch(API + path, {
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : {"Content-Type": "application/json"}),
      Authorization: `Bearer ${token()}`,
      ...(options.headers || {})
    }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Opération impossible.");
  return data;
}

export default function MarketplacePanel({ onBack }) {
  const [tab, setTab] = useState("catalog");
  const [catalog, setCatalog] = useState([]);
  const [mine, setMine] = useState([]);
  const [buyerOrders, setBuyerOrders] = useState([]);
  const [sellerOrders, setSellerOrders] = useState([]);
  const [organizations, setOrganizations] = useState([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [attachments, setAttachments] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [form, setForm] = useState({
    organizationId: "",
    title: "",
    description: "",
    listingType: "product",
    price: "",
    currency: "USD",
    accessModel: "quote"
  });

  async function load() {
    setError("");

    try {
      const response = await fetch(API + "/catalog");
      if (!response.ok) throw new Error("Catalogue indisponible.");
      const items = await response.json();
      setCatalog(Array.isArray(items) ? items : []);
    } catch (e) {
      setError("Catalogue : " + e.message);
    }

    try {
      const own = await call("/mine");
      setMine(Array.isArray(own) ? own : []);
    } catch (e) {
      setError(previous => previous ? previous + " | Mes offres : " + e.message : "Mes offres : " + e.message);
    }

    try {
      const response = await fetch("/api/organizations/mine", {
        headers: { Authorization: `Bearer ${token()}` }
      });
      if (!response.ok) throw new Error("Organisations indisponibles.");
      const orgs = await response.json();
      const eligibleOrganizations = (orgs.organizations || []).filter(
        o => ["admin", "advisor", "entrepreneur"].includes(o.role)
      );
      setOrganizations(orgs.organizations || []);
      if (!form.organizationId && eligibleOrganizations.length) {
        setForm(f => ({ ...f, organizationId: eligibleOrganizations[0].id }));
      }
    } catch (e) {
      setError(previous => previous ? previous + " | " + e.message : e.message);
    }
  }

  useEffect(() => { load(); }, []);

  useEffect(() => {
    const urls = attachments.map(file =>
      file.type.startsWith("image/") ? URL.createObjectURL(file) : null
    );
    setPreviews(urls);
    return () => urls.forEach(url => url && URL.revokeObjectURL(url));
  }, [attachments]);

  async function createListing(e) {
    e.preventDefault();
    setError("");
    setMessage("");
    try {
      const listing = await call("/listings", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          price: form.price === "" ? null : Number(form.price)
        })
      });

      if (attachments.length) {
        const data = new FormData();
        attachments.forEach(file => data.append("files", file));
        await call(`/listings/${listing.id}/attachments`, {
          method: "POST",
          body: data
        });
      }

      setAttachments([]);
      setMessage("Offre et pièces jointes enregistrées en brouillon.");
      setForm(f => ({ ...f, title: "", description: "", price: "" }));
      setTab("mine");
      await load();
    } catch (e) { setError(e.message); }
  }

  async function publish(id, status) {
    try {
      await call(`/listings/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });
      setMessage(status === "published" ? "Offre publiée." : "Offre mise à jour.");
      await load();
    } catch (e) { setError(e.message); }
  }

  async function requestQuote(listingId) {
    const text = window.prompt("Décrivez votre demande de devis ou de partenariat :");
    if (!text) return;
    try {
      await call("/requests", {
        method: "POST",
        body: JSON.stringify({ listingId, requestType: "quote", message: text })
      });
      setMessage("Votre demande a été envoyée.");
    } catch (e) { setError(e.message); }
  }

  async function order(item) {
    if (!window.confirm(`Commander ${item.title} au prix de ${item.price} ${item.currency} ?`)) return;
    try {
      const result = await call("/orders", {
        method: "POST",
        body: JSON.stringify({ listingId: item.id, quantity: 1 })
      });
      setMessage(`Commande créée : ${result.id}. Elle reste en attente de paiement.`);
    } catch (e) { setError(e.message); }
  }

  async function loadOrders() {
    try {
      const [buyer, seller] = await Promise.all([
        call("/orders/mine"),
        call("/orders/seller")
      ]);
      setBuyerOrders(Array.isArray(buyer) ? buyer : []);
      setSellerOrders(Array.isArray(seller) ? seller : []);
    } catch (e) {
      setError(e.message);
    }
  }

  async function approveOrder(id, decision) {
    const reason = decision === "rejected"
      ? window.prompt("Motif du refus :") : "";
    if (decision === "rejected" && reason === null) return;
    try {
      await call(`/orders/${id}/approval`, {
        method: "PATCH",
        body: JSON.stringify({ decision, reason })
      });
      setMessage(decision === "approved" ? "Commande approuvée." : "Commande refusée.");
      await loadOrders();
    } catch (e) { setError(e.message); }
  }

  async function buyerPayment(order) {
    try {
      const info = await call(`/orders/${order.id}/payment-info`);
      const message = `Bonjour, concernant ma commande UNITÉ 360 ${order.id}, montant ${order.amount} ${order.currency}. Merci de me communiquer les modalités de paiement.`;
      if (info.mpesa) window.alert(`M-Pesa : ${info.mpesa}`);
      if (info.whatsapp) {
        const phone = info.whatsapp.replace(/\\D/g, "");
        window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, "_blank");
      } else if (info.email) {
        window.location.href = `mailto:${info.email}?subject=${encodeURIComponent("Commande UNITÉ 360")}&body=${encodeURIComponent(message)}`;
      } else {
        window.alert("Coordonnées du vendeur non configurées.");
      }
    } catch (e) { setError(e.message); }
  }

  async function declareBuyerPayment(order) {
    try {
      const method = window.prompt("Moyen de paiement utilisé (ex. M-Pesa) :");
      if (!method) return;
      const reference = window.prompt("Référence de la transaction :");
      if (!reference) return;
      await call(`/orders/${order.id}/payment`, {
        method: "POST",
        body: JSON.stringify({ method, reference })
      });
      setMessage("Paiement déclaré. En attente de vérification du vendeur.");
      await loadOrders();
    } catch (e) { setError(e.message); }
  }

  async function verifyPayment(id, status) {
    try {
      await call(`/payments/${id}/verify`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });
      setMessage(status === "verified" ? "Paiement vérifié." : "Paiement rejeté.");
      await loadOrders();
    } catch (e) { setError(e.message); }
  }

  async function updateOrderStatus(id, status) {
    try {
      await call(`/orders/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });
      setMessage("Suivi de commande mis à jour.");
      await loadOrders();
    } catch (e) { setError(e.message); }
  }

  const button = (active) => ({
    padding: "10px 14px", borderRadius: 8, border: "1px solid #d5dce5",
    background: active ? "#12304a" : "#fff",
    color: active ? "#fff" : "#263746", fontWeight: 600
  });

  const field = {
    width: "100%", padding: 11, margin: "6px 0 14px",
    border: "1px solid #ccd5df", borderRadius: 8, boxSizing: "border-box"
  };

  return (
    <main style={{ maxWidth: 950, margin: "auto", padding: 20, color: "#263746" }}>
      <button onClick={onBack} style={button(false)}>← Retour</button>
      <h1 style={{ color: "#12304a" }}>Marketplace UNITÉ 360</h1>
      <p>Un espace de coopération commerciale pour les PME, les services et les publications.</p>

      <nav style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "20px 0" }}>
        <button style={button(tab === "catalog")} onClick={() => setTab("catalog")}>Catalogue</button>
        <button style={button(tab === "mine")} onClick={() => setTab("mine")}>Mes offres</button>
        <button style={button(tab === "create")} onClick={() => setTab("create")}>Créer une offre</button>
        <button style={button(tab === "buyerOrders")} onClick={() => { setTab("buyerOrders"); loadOrders(); }}>Mes commandes</button>
        <button style={button(tab === "sellerOrders")} onClick={() => { setTab("sellerOrders"); loadOrders(); }}>Commandes reçues</button>
      </nav>

      {message && <p style={{ background: "#e6f5eb", padding: 12, borderRadius: 8 }}>{message}</p>}
      {error && <p style={{ background: "#fdebea", color: "#9b2929", padding: 12, borderRadius: 8 }}>{error}</p>}

      {tab === "catalog" && (
        <section>
          <h2>Offres disponibles</h2>
          {!catalog.length && <p>Aucune offre publiée pour le moment.</p>}
          {catalog.map(item => (
            <article key={item.id} style={{ border: "1px solid #dce3e9", borderRadius: 12, padding: 16, margin: "12px 0" }}>
              <small>{item.listing_type.toUpperCase()} · {item.organization_name}</small>
              {item.cover_id && <img
                src={`${API}/covers/${item.cover_id}`}
                alt={`Couverture de ${item.title}`}
                style={{width:"100%",maxWidth:220,maxHeight:290,objectFit:"contain",display:"block",margin:"12px auto"}}
              />}
              <h3>{item.title}</h3>
              <p>{item.description}</p>
              <strong style={{fontSize:20,color:"#12304a"}}>
                {item.access_model === "fixed"
                  ? `${item.price} ${item.currency}`
                  : item.access_model === "free" ? "Gratuit" : "Prix sur demande"}
              </strong>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                {item.access_model === "fixed"
                  ? <button style={button(true)} onClick={() => order(item)}>Commander</button>
                  : <button style={button(true)} onClick={() => requestQuote(item.id)}>Demander un devis</button>}
              </div>
            </article>
          ))}
        </section>
      )}

      {tab === "mine" && (
        <section>
          <h2>Mes offres</h2>
          {!mine.length && <p>Vous n'avez pas encore créé d'offre.</p>}
          {mine.map(item => (
            <article key={item.id} style={{ border: "1px solid #dce3e9", borderRadius: 12, padding: 16, margin: "12px 0" }}>
              <small>{item.organization_name} · {item.status}</small>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
              <label style={{display:"block",margin:"10px 0"}}>
                Ajouter la couverture :
                <input type="file" accept="image/jpeg,image/png,image/webp"
                  onChange={async e => {
                    const file=e.target.files?.[0];
                    if (!file) return;
                    const data=new FormData();
                    data.append("files",file);
                    try {
                      await call(`/listings/${item.id}/attachments`,{method:"POST",body:data});
                      setMessage("Couverture ajoutée.");
                      await load();
                    } catch(err) { setError(err.message); }
                    e.target.value="";
                  }}
                />
              </label>
              {item.status !== "published" && (
                <button style={button(true)} onClick={() => publish(item.id, "published")}>Publier</button>
              )}
              {item.status === "published" && (
                <button style={button(false)} onClick={() => publish(item.id, "archived")}>Archiver</button>
              )}
            </article>
          ))}
        </section>
      )}

      {tab === "buyerOrders" && (
        <section>
          <h2>Mes commandes</h2>
          {!buyerOrders.length && <p>Vous n'avez pas encore passé de commande.</p>}
          {buyerOrders.map(order => (
            <article key={order.id} style={{border:"1px solid #dce3e9",borderRadius:12,padding:16,margin:"12px 0"}}>
              <h3>{order.title}</h3>
              <p>{order.amount} {order.currency} · Quantité : {order.quantity}</p>
              <p>Approbation : {order.approval_status} · Commande : {order.status}</p>
              <p>Paiement : {order.payment_status || "Non déclaré"}</p>
              {order.approval_status === "approved" && !order.payment_id && <>
                <button style={button(true)} onClick={() => buyerPayment(order)}>Contacter le vendeur pour les modalités de paiement</button>{" "}
                <button style={button(false)} onClick={() => declareBuyerPayment(order)}>J’ai effectué le paiement</button>
              </>}
              {order.approval_status === "approved" && order.payment_status === "rejected" && <>
                <button style={button(true)} onClick={() => buyerPayment(order)}>Recontacter le vendeur</button>{" "}
                <button style={button(false)} onClick={() => declareBuyerPayment(order)}>Déclarer à nouveau le paiement</button>
              </>}
            </article>
          ))}
        </section>
      )}

      {tab === "sellerOrders" && (
        <section>
          <h2>Commandes reçues</h2>
          {!sellerOrders.length && <p>Aucune commande reçue.</p>}
          {sellerOrders.map(order => (
            <article key={order.id} style={{border:"1px solid #dce3e9",borderRadius:12,padding:16,margin:"12px 0"}}>
              <h3>{order.title}</h3>
              <p>Acheteur : {order.buyer_name}</p>
              <p>{order.amount} {order.currency} · Quantité : {order.quantity}</p>
              <p>Approbation : {order.approval_status} · Commande : {order.status}</p>
              {order.approval_status === "pending" && <>
                <button style={button(true)} onClick={() => approveOrder(order.id,"approved")}>Approuver</button>{" "}
                <button style={button(false)} onClick={() => approveOrder(order.id,"rejected")}>Refuser</button>
              </>}
              {order.payment_id && <>
                <p>Paiement : {order.payment_method} · Référence : {order.payment_reference} · {order.payment_status}</p>
                {order.payment_status === "pending" && <>
                  <button style={button(true)} onClick={() => verifyPayment(order.payment_id,"verified")}>Valider le paiement</button>{" "}
                  <button style={button(false)} onClick={() => verifyPayment(order.payment_id,"rejected")}>Rejeter le paiement</button>
                </>}
              </>}
              {order.status === "confirmed" &&
                <button style={button(true)} onClick={() => updateOrderStatus(order.id,"processing")}>Démarrer le traitement</button>}
              {order.status === "processing" &&
                <button style={button(true)} onClick={() => updateOrderStatus(order.id,"completed")}>Confirmer la livraison</button>}
            </article>
          ))}
        </section>
      )}

      {tab === "create" && (
        <form onSubmit={createListing}>
          <h2>Créer une offre</h2>
          <label>Organisation</label>
          <select style={field} value={form.organizationId}
            onChange={e => setForm({ ...form, organizationId: e.target.value })} required>
            <option value="">Choisir une organisation</option>
            {organizations.filter(o => ["admin", "advisor", "entrepreneur"].includes(o.role)).map(o => <option key={o.id} value={o.id}>{o.name} · {o.role}</option>)}
          </select>

          <label>Titre</label>
          <input style={field} required maxLength="200" value={form.title}
            onChange={e => setForm({ ...form, title: e.target.value })} />

          <label>Description</label>
          <textarea style={field} rows="4" value={form.description}
            onChange={e => setForm({ ...form, description: e.target.value })} />

          <label>Type d'offre</label>
          <select style={field} value={form.listingType}
            onChange={e => setForm({ ...form, listingType: e.target.value })}>
            <option value="product">Produit</option>
            <option value="service">Service</option>
            <option value="book">Livre / publication</option>
          </select>

          <label>Mode commercial</label>
          <select style={field} value={form.accessModel}
            onChange={e => setForm({ ...form, accessModel: e.target.value })}>
            <option value="quote">Prix sur demande</option>
            <option value="fixed">Prix fixe</option>
            <option value="free">Gratuit</option>
          </select>

          {form.accessModel === "fixed" && <>
            <label>Prix</label>
            <input style={field} type="number" min="0" step="0.01" required
              value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} />
            <select style={field} value={form.currency}
              onChange={e => setForm({ ...form, currency: e.target.value })}>
              <option value="USD">USD</option><option value="CDF">CDF</option>
            </select>
          </>}


          <section style={{border:"1px solid #dce3e9",borderRadius:12,padding:14,margin:"16px 0"}}>
            <h3>Photos et documents</h3>
            <p style={{fontSize:13}}>Maximum 8 fichiers, 10 Mo par fichier.</p>

            <label>Photos (JPG, PNG, WebP)</label>
            <input style={field} type="file" accept="image/jpeg,image/png,image/webp"
              multiple onChange={e => {
                const files = Array.from(e.target.files || []);
                setAttachments(old => [...old,...files].slice(0,8));
                e.target.value = "";
              }} />

            <label>Documents (PDF, Word, Excel)</label>
            <input style={field} type="file"
              accept=".pdf,.doc,.docx,.xlsx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              multiple onChange={e => {
                const files = Array.from(e.target.files || []);
                setAttachments(old => [...old,...files].slice(0,8));
                e.target.value = "";
              }} />

            {attachments.map((file,index) => (
              <div key={`${file.name}-${index}`} style={{
                display:"flex",alignItems:"center",gap:10,
                borderBottom:"1px solid #e5e9ee",padding:"8px 0"
              }}>
                {previews[index] ?
                  <img src={previews[index]} alt={file.name}
                    style={{width:58,height:58,objectFit:"cover",borderRadius:8}} /> :
                  <span style={{fontSize:26}}>📄</span>}
                <div style={{flex:1,minWidth:0}}>
                  <div style={{overflowWrap:"anywhere"}}>{file.name}</div>
                  <small>{(file.size/1024/1024).toFixed(2)} Mo</small>
                </div>
                <button type="button" style={button(false)}
                  onClick={() => setAttachments(old => old.filter((_,i) => i !== index))}>
                  Retirer
                </button>
              </div>
            ))}
          </section>

          <p style={{ fontSize: 13 }}>L'offre sera enregistrée en brouillon. Vous pourrez la publier ensuite.</p>
          <button type="submit" style={button(true)}>Enregistrer l'offre</button>
        </form>
      )}
    </main>
  );
}
