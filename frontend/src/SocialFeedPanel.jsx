import { useEffect, useState } from "react";

export default function SocialFeedPanel({ onBack }) {
  const token = localStorage.getItem("unite360_token");

  const [posts, setPosts] = useState([]);
  const [content, setContent] = useState("");
  const [visibility, setVisibility] = useState("connections");
  const [media, setMedia] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [statuses, setStatuses] = useState([]);
  const [statusContent, setStatusContent] = useState("");
  const [statusFile, setStatusFile] = useState(null);
  const [statusSending, setStatusSending] = useState(false);
  const [activeStatus, setActiveStatus] = useState(null);
  const [statusError, setStatusError] = useState("");


  async function api(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body && !(options.body instanceof FormData)
          ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {})
      }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || "Une erreur est survenue.");
    }

    return data;
  }

  async function loadFeed() {
    setLoading(true);
    setError("");

    try {
      const data = await api("/api/social/feed");
      setPosts(data.posts || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadFeed();
    loadStatuses();
  }, []);

  async function loadStatuses() {
    try {
      const data = await api("/api/social/statuses");
      setStatuses(data.statuses || []);
      setStatusError("");
    } catch (e) {
      setStatusError(e.message);
    }
  }

  async function createStatus(e) {
    e.preventDefault();
    setStatusSending(true);
    setStatusError("");

    try {
      const form = new FormData();
      form.append("content", statusContent);
      if (statusFile) form.append("media", statusFile);

      await api("/api/social/statuses", {
        method: "POST",
        body: form
      });

      setStatusContent("");
      setStatusFile(null);
      e.target.reset();
      await loadStatuses();
    } catch (e) {
      setStatusError(e.message);
    } finally {
      setStatusSending(false);
    }
  }

  async function deleteStatus(id) {
    if (!window.confirm("Supprimer ce statut ?")) return;

    try {
      await api(`/api/social/statuses/${id}`, { method: "DELETE" });
      setActiveStatus(null);
      await loadStatuses();
    } catch (e) {
      setStatusError(e.message);
    }
  }


  async function createPost(e) {
    e.preventDefault();
    setSending(true);
    setError("");
    setMessage("");

    try {
      const form = new FormData();
      form.append("content", content);
      form.append("visibility", visibility);

      for (const file of media) {
        form.append("media", file);
      }

      await api("/api/social/posts", {
        method: "POST",
        body: form
      });

      setContent("");
      setMedia([]);
      e.target.reset();
      setMessage("Publication créée.");
      await loadFeed();
    } catch (e) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  }

  const buttonStyle = {
    padding: "9px 14px",
    border: "1px solid #cbd5e1",
    borderRadius: "8px",
    background: "white",
    cursor: "pointer"
  };

  return (
    <main style={{
      maxWidth: "850px",
      margin: "0 auto",
      padding: "20px",
      color: "#1e293b"
    }}>
      <button onClick={onBack} style={buttonStyle}>
        ← Retour
      </button>

      <h1>Réseau social UNITÉ 360</h1>
      <p>Rencontrer. Coopérer. Partager. Progresser.</p>

      <section style={{
        background: "white",
        border: "1px solid #e2e8f0",
        borderRadius: "14px",
        padding: "16px",
        margin: "20px 0"
      }}>
        <h3>Statuts — 24 heures</h3>
        <form onSubmit={createStatus}>
          <textarea
            value={statusContent}
            onChange={e => setStatusContent(e.target.value)}
            maxLength={1000}
            placeholder="Que souhaitez-vous partager aujourd'hui ?"
            style={{
              width: "100%",
              minHeight: "65px",
              padding: "10px",
              boxSizing: "border-box",
              border: "1px solid #cbd5e1",
              borderRadius: "9px"
            }}
          />
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
            onChange={e => setStatusFile(e.target.files?.[0] || null)}
            style={{ display: "block", margin: "10px 0" }}
          />
          <button type="submit" disabled={statusSending} style={buttonStyle}>
            {statusSending ? "Publication..." : "Publier mon statut"}
          </button>
        </form>

        {statusError && (
          <p style={{ color: "#dc2626" }}>{statusError}</p>
        )}

        <div style={{
          display: "flex",
          gap: "14px",
          overflowX: "auto",
          padding: "14px 0"
        }}>
          {statuses.map(status => (
            <button
              key={status.id}
              type="button"
              onClick={() => setActiveStatus(status)}
              style={{
                border: "0",
                background: "transparent",
                minWidth: "76px",
                cursor: "pointer",
                textAlign: "center"
              }}
            >
              <SocialAvatar
                url={status.avatarUrl}
                token={token}
                name={status.fullName || status.username}
              />
              <small style={{
                display: "block",
                maxWidth: "76px",
                overflow: "hidden",
                textOverflow: "ellipsis"
              }}>
                {status.isMine ? "Mon statut" : (status.fullName || status.username)}
              </small>
            </button>
          ))}
        </div>
        {statuses.length === 0 && (
          <small>Aucun statut actif pour le moment.</small>
        )}
      </section>


      <form onSubmit={createPost} style={{
        background: "white",
        border: "1px solid #e2e8f0",
        borderRadius: "14px",
        padding: "18px",
        marginBottom: "24px"
      }}>
        <h3>Créer une publication</h3>

        <textarea
          value={content}
          onChange={e => setContent(e.target.value)}
          maxLength={5000}
          placeholder="Que souhaitez-vous partager avec votre communauté ?"
          style={{
            width: "100%",
            minHeight: "110px",
            padding: "12px",
            boxSizing: "border-box",
            border: "1px solid #cbd5e1",
            borderRadius: "9px"
          }}
        />

        <p>
          <small>{content.length}/5000 caractères</small>
        </p>

        <label>
          Photos ou vidéos (maximum 4 fichiers) :
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
            multiple
            onChange={e => setMedia(Array.from(e.target.files || []).slice(0, 4))}
            style={{ display: "block", margin: "12px 0" }}
          />
        </label>

        <label>
          Visibilité :
          <select
            value={visibility}
            onChange={e => setVisibility(e.target.value)}
            style={{ marginLeft: "10px", padding: "8px" }}
          >
            <option value="connections">Mes connexions</option>
            <option value="public">Tous les membres</option>
          </select>
        </label>

        <div style={{ marginTop: "15px" }}>
          <button disabled={sending} type="submit" style={{
            ...buttonStyle,
            background: "#1d4ed8",
            color: "white",
            border: "none"
          }}>
            {sending ? "Publication..." : "Publier"}
          </button>
        </div>
      </form>

      {message && <p style={{ color: "green" }}>{message}</p>}
      {error && <p style={{ color: "crimson" }}>{error}</p>}

      <h2>Fil d'actualité</h2>

      {loading && <p>Chargement des publications...</p>}

      {!loading && posts.length === 0 && (
        <p>Aucune publication pour le moment. Soyez le premier à partager une idée.</p>
      )}

      <div id="social-posts">
        {posts.map(post => (
          <article key={post.id} data-post-id={post.id}
            style={{
              background: "white",
              border: "1px solid #e2e8f0",
              borderRadius: "14px",
              padding: "18px",
              marginBottom: "16px"
            }}>
            <div style={{
              display: "flex", alignItems: "center",
              gap: "10px", marginBottom: "8px"
            }}>
              <SocialAvatar
                url={post.avatarUrl}
                token={token}
                name={post.fullName || post.username}
              />
              <div>
                <strong>{post.fullName || post.username}</strong>
                <small style={{ display: "block", color: "#64748b" }}>
                  @{post.username} · {new Date(post.createdAt).toLocaleString("fr-FR")}
                </small>
              </div>
            </div>
            <p style={{ whiteSpace: "pre-wrap", lineHeight: "1.6" }}>
              {post.content}
            </p>
            <div className="social-media-list">
              {post.media?.map(item => (
                <SocialMedia key={item.id} item={item} token={token} />
              ))}
            </div>
            <SocialActions
              post={post}
              api={api}
              reload={loadFeed}
              buttonStyle={buttonStyle}
              token={token}
            />
          </article>
        ))}
      </div>

      {activeStatus && (
        <div
          onClick={() => setActiveStatus(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            background: "rgba(15,23,42,0.88)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px"
          }}
        >
          <section
            onClick={e => e.stopPropagation()}
            style={{
              background: "white",
              borderRadius: "16px",
              padding: "20px",
              width: "100%",
              maxWidth: "520px",
              maxHeight: "90vh",
              overflowY: "auto"
            }}
          >
            <div style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              marginBottom: "16px"
            }}>
              <SocialAvatar
                url={activeStatus.avatarUrl}
                token={token}
                name={activeStatus.fullName || activeStatus.username}
              />
              <div style={{ flex: 1 }}>
                <strong>{activeStatus.fullName || activeStatus.username}</strong>
                <small style={{ display: "block", color: "#64748b" }}>
                  Expire le {new Date(
                    activeStatus.expiresAt.replace(" ", "T") + "Z"
                  ).toLocaleString("fr-FR")}
                </small>
              </div>
              <button
                type="button"
                onClick={() => setActiveStatus(null)}
                style={buttonStyle}
              >
                Fermer
              </button>
            </div>

            {activeStatus.content && (
              <p style={{ whiteSpace: "pre-wrap", lineHeight: "1.6" }}>
                {activeStatus.content}
              </p>
            )}

            {activeStatus.mediaUrl && (
              <SocialMedia
                item={{
                  id: activeStatus.id,
                  url: activeStatus.mediaUrl,
                  mediaType: activeStatus.mediaType,
                  originalName: activeStatus.originalName
                }}
                token={token}
              />
            )}

            {activeStatus.isMine && (
              <button
                type="button"
                onClick={() => deleteStatus(activeStatus.id)}
                style={{
                  ...buttonStyle,
                  color: "#b91c1c",
                  borderColor: "#fecaca",
                  marginTop: "16px"
                }}
              >
                Supprimer mon statut
              </button>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

function SocialAvatar({ url, token, name }) {
  const [src, setSrc] = useState("");

  useEffect(() => {
    let objectUrl;
    let cancelled = false;

    if (!url) {
      setSrc("");
      return;
    }

    fetch(url, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(response => {
        if (!response.ok) throw new Error("Photo inaccessible");
        return response.blob();
      })
      .then(blob => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setSrc("");
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, token]);

  const initials = String(name || "?")
    .trim().split(/\\s+/).slice(0, 2)
    .map(part => part[0] || "").join("").toUpperCase();

  return (
    <span style={{
      width: "42px", height: "42px", borderRadius: "50%",
      overflow: "hidden", display: "inline-flex",
      alignItems: "center", justifyContent: "center",
      background: "#e2e8f0", color: "#334155",
      fontWeight: "bold", flexShrink: 0
    }}>
      {src
        ? <img src={src} alt="" style={{
            width: "100%", height: "100%", objectFit: "cover"
          }} />
        : initials}
    </span>
  );
}

function SocialMedia({ item, token }) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let objectUrl;
    let cancelled = false;

    async function loadMedia() {
      try {
        if (item.mediaType === "video") {
          const response = await fetch(`${item.url}/stream-token`, {
            headers: { Authorization: `Bearer ${token}` }
          });

          if (!response.ok) {
            const detail = await response.text();
            throw new Error(`HTTP ${response.status}: ${detail.slice(0, 180)}`);
          }

          const data = await response.json();
          if (!data.url) throw new Error("Lien de lecture indisponible.");

          if (!cancelled) setSrc(data.url);
          return;
        }

        const response = await fetch(item.url, {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (!response.ok) {
          const detail = await response.text();
          throw new Error(`HTTP ${response.status}: ${detail.slice(0, 180)}`);
        }

        const blob = await response.blob();
        console.log("[PHOTO] MIME:", blob.type, "Taille:", blob.size);

        if (!blob.type.startsWith("image/")) {
          throw new Error("Le serveur n'a pas transmis un type image : " + blob.type);
        }

        try {
          const bitmap = await createImageBitmap(blob);
          console.log("[PHOTO] Décodage réussi :", bitmap.width, "x", bitmap.height);
          bitmap.close();
        } catch (decodeError) {
          throw new Error("JPEG reçu mais non décodable : " + decodeError.message);
        }

        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error("Conversion de la photo impossible."));
          reader.readAsDataURL(blob);
        });

        if (!cancelled) setSrc(dataUrl);
      } catch (err) {
        console.error("Erreur média :", err);
        if (!cancelled) setError(err.message || "Erreur inconnue");
      }
    }

    loadMedia();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item.id, item.url, item.mediaType, token]);

  if (error) return <p style={{ color: "red" }}>Média inaccessible : {error}</p>;
  if (!src) return <p>Chargement du média...</p>;

  return item.mediaType === "photo" ? (
    <img src={src} alt={item.originalName}
      onError={() => setError("Le navigateur a reçu le fichier, mais n'arrive pas à afficher l'image.")}
      style={{ maxWidth: "100%", maxHeight: "450px", borderRadius: "10px" }} />
  ) : (
    <video src={src} controls playsInline preload="metadata"
      style={{ width: "100%", maxHeight: "450px" }} />
  );
}

function SocialActions({ post, api, reload, buttonStyle, token }) {
  const user = JSON.parse(localStorage.getItem("unite360_user") || "{}");
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState("");
  const [showComments, setShowComments] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function react(type) {
    try {
      setBusy(true);
      if (post.myReaction === type) {
        await api(`/api/social/posts/${post.id}/reactions`, {
          method: "DELETE"
        });
      } else {
        await api(`/api/social/posts/${post.id}/reactions`, {
          method: "POST",
          body: JSON.stringify({ reaction: type })
        });
      }
      await reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function loadComments() {
    try {
      const data = await api(`/api/social/posts/${post.id}/comments`);
      setComments(data.comments || []);
      setShowComments(true);
    } catch (e) {
      setError(e.message);
    }
  }

  async function addComment(e) {
    e.preventDefault();
    if (!commentText.trim()) return;

    try {
      await api(`/api/social/posts/${post.id}/comments`, {
        method: "POST",
        body: JSON.stringify({ content: commentText })
      });
      setCommentText("");
      await loadComments();
      await reload();
    } catch (e) {
      setError(e.message);
    }
  }

  async function deleteComment(id) {
    if (!window.confirm("Supprimer ce commentaire ?")) return;
    try {
      await api(`/api/social/comments/${id}`, { method: "DELETE" });
      await loadComments();
      await reload();
    } catch (e) {
      setError(e.message);
    }
  }

  async function share() {
    const text = window.prompt("Ajouter un message à votre partage :", "");
    if (text === null) return;

    try {
      await api(`/api/social/posts/${post.id}/share`, {
        method: "POST",
        body: JSON.stringify({
          content: text,
          visibility: "connections"
        })
      });
      await reload();
      setError("");
      window.alert("Publication partagée.");
    } catch (e) {
      setError(e.message);
    }
  }

  async function removePost() {
    if (!window.confirm("Supprimer définitivement cette publication ?")) return;
    try {
      await api(`/api/social/posts/${post.id}`, { method: "DELETE" });
      await reload();
    } catch (e) {
      setError(e.message);
    }
  }

  async function download(item) {
    if (!item.downloadUrl) return;

    try {
      const response = await fetch(item.downloadUrl, {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("unite360_token")}`
        }
      });
      if (!response.ok) throw new Error("Téléchargement refusé ou indisponible.");

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = item.originalName || "media";
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <div style={{ marginTop: "14px" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
        <button disabled={busy} style={buttonStyle}
          onClick={() => react("like")}>
          {post.myReaction === "like" ? "👍 Aimé" : "👍 J'aime"}
        </button>
        <button disabled={busy} style={buttonStyle}
          onClick={() => react("love")}>❤️ J'adore</button>
        <button disabled={busy} style={buttonStyle}
          onClick={() => react("support")}>🤝 Soutenir</button>
        <button disabled={busy} style={buttonStyle}
          onClick={() => react("insightful")}>💡 Pertinent</button>
        <button style={buttonStyle} onClick={loadComments}>
          💬 Commentaires ({post.commentCount})
        </button>
        <button style={buttonStyle} onClick={share}>
          ↗ Partager ({post.shareCount})
        </button>
        {post.authorId === user.id && (
          <button style={{ ...buttonStyle, color: "crimson" }}
            onClick={removePost}>Supprimer</button>
        )}
      </div>

      <p style={{ color: "#64748b", fontSize: "13px" }}>
        {post.reactionCount} réaction(s)
      </p>

      {post.media?.filter(item => item.downloadUrl).map(item => (
        <button key={item.id} style={buttonStyle}
          onClick={() => download(item)}>
          ⬇ Télécharger {item.originalName}
        </button>
      ))}

      {error && <p style={{ color: "crimson" }}>{error}</p>}

      {showComments && (
        <section style={{
          marginTop: "14px",
          padding: "12px",
          background: "#f8fafc",
          borderRadius: "10px"
        }}>
          <h4>Commentaires</h4>

          {comments.map(comment => (
            <div key={comment.id} style={{
              padding: "9px 0",
              borderBottom: "1px solid #e2e8f0"
            }}>
              <div style={{
                display: "flex", alignItems: "center", gap: "9px"
              }}>
                <SocialAvatar
                  url={comment.avatarUrl}
                  token={token}
                  name={comment.fullName || comment.username}
                />
                <strong>{comment.fullName || comment.username}</strong>
              </div>
              <p style={{ whiteSpace: "pre-wrap" }}>{comment.content}</p>
              {(comment.authorId === user.id || post.authorId === user.id) && (
                <button style={buttonStyle}
                  onClick={() => deleteComment(comment.id)}>
                  Supprimer
                </button>
              )}
            </div>
          ))}

          <form onSubmit={addComment} style={{ marginTop: "12px" }}>
            <textarea
              value={commentText}
              onChange={e => setCommentText(e.target.value)}
              maxLength={3000}
              placeholder="Écrire un commentaire..."
              style={{ width: "100%", minHeight: "65px", padding: "8px" }}
            />
            <button type="submit" style={buttonStyle}>
              Envoyer
            </button>
            <button type="button" style={buttonStyle}
              onClick={() => setShowComments(false)}>
              Fermer
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
