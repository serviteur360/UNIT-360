import { useEffect, useState } from "react";

export default function MessagesPanel({ onBack }) {
  const token = localStorage.getItem("unite360_token");
  const [conversations, setConversations] = useState([]);
  const [connections, setConnections] = useState([]);
  const [organizations, setOrganizations] = useState([]);
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [content, setContent] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function api(path, options = {}) {
    const response = await fetch(`/api/messages${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Une erreur est survenue.");
    return data;
  }

  async function loadConversations() {
    try {
      const data = await api("/conversations");
      setConversations(data.conversations || []);
    } catch (err) { setError(err.message); }
  }

  useEffect(() => {
    loadConversations();
    fetch("/api/connections", { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json()).then(d => setConnections(d.connections || []))
      .catch(() => {});
    fetch("/api/organizations/mine", { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json()).then(d => setOrganizations(d.organizations || []))
      .catch(() => {});
  }, []);

  async function openConversation(id) {
    setLoading(true);
    setError("");
    try {
      const data = await api(`/${id}`);
      setSelected(data.conversation);
      setMessages(data.messages || []);
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }

  async function startPrivate(userId) {
    setError("");
    try {
      const data = await api(`/private/${userId}`, { method: "POST" });
      await loadConversations();
      await openConversation(data.conversation.id);
    } catch (err) { setError(err.message); }
  }

  async function startOrganization(orgId) {
    setError("");
    try {
      const data = await api(`/organization/${orgId}`, { method: "POST" });
      await loadConversations();
      await openConversation(data.conversation.id);
    } catch (err) { setError(err.message); }
  }

  async function sendMessage(event) {
    event.preventDefault();
    if (!selected || !content.trim()) return;
    setError("");
    try {
      await api(`/${selected.id}`, {
        method: "POST",
        body: JSON.stringify({ content: content.trim() })
      });
      setContent("");
      await openConversation(selected.id);
      await loadConversations();
    } catch (err) { setError(err.message); }
  }

  return (
    <main style={{maxWidth:1100,margin:"25px auto",padding:16,color:"#fff"}}>
      <button onClick={onBack}>← Retour</button>
      <h2>💬 Messagerie UNITÉ 360</h2>
      {error && <p style={{color:"#ff7777"}}>{error}</p>}

      <section style={{display:"grid",gridTemplateColumns:"minmax(240px, 1fr) 2fr",gap:16}}>
        <aside style={{background:"#151e33",padding:15,borderRadius:12}}>
          <h3>Mes conversations</h3>
          {conversations.map(c => (
            <button key={c.id} onClick={() => openConversation(c.id)}
              style={{display:"block",width:"100%",padding:10,marginBottom:7,textAlign:"left"}}>
              {c.type === "private"
                ? (c.otherFullName || c.otherUsername || "Membre")
                : (c.organizationName || "Groupe")}
              <small style={{display:"block"}}>{c.lastMessage || "Aucun message"}</small>
            </button>
          ))}

          <h3>Nouvelle conversation privée</h3>
          {connections.map(user => (
            <button key={user.id} onClick={() => startPrivate(user.id)}
              style={{display:"block",width:"100%",padding:8,marginBottom:5}}>
              ✉️ {user.fullName || user.username}
            </button>
          ))}

          <h3>Groupes d’organisations</h3>
          {organizations.map(org => (
            <button key={org.id} onClick={() => startOrganization(org.id)}
              style={{display:"block",width:"100%",padding:8,marginBottom:5}}>
              👥 {org.name}
            </button>
          ))}
        </aside>

        <section style={{background:"#151e33",padding:15,borderRadius:12,minHeight:400}}>
          <h3>{selected ? "Discussion" : "Sélectionnez une conversation"}</h3>
          <div style={{minHeight:280,maxHeight:420,overflowY:"auto"}}>
            {messages.map(m => (
              <article key={m.id} style={{padding:10,margin:"8px 0",background:"#26344f",borderRadius:8}}>
                <strong>{m.senderFullName || m.senderUsername || "Membre"}</strong>
                <p style={{margin:"6px 0"}}>{m.content}</p>
                <small>{m.createdAt || m.created_at || ""}</small>
              </article>
            ))}
            {loading && <p>Chargement...</p>}
          </div>
          {selected && (
            <form onSubmit={sendMessage} style={{display:"flex",gap:8,marginTop:12}}>
              <input value={content} onChange={e => setContent(e.target.value)}
                maxLength={5000} placeholder="Écrire un message..."
                style={{flex:1,minWidth:0,padding:12}} />
              <button type="submit" disabled={!content.trim()}>Envoyer</button>
            </form>
          )}
        </section>
      </section>
    </main>
  );
}
