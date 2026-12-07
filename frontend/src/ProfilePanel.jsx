import { useEffect, useState } from 'react';

export default function ProfilePanel({ onBack }) {
  const [profile, setProfile] = useState({
    bio: '',
    location: '',
    profession: '',
    organization: '',
    experience: '',
    skills: '',
    website: ''
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarPreview, setAvatarPreview] = useState('');
  const [avatarBusy, setAvatarBusy] = useState(false);

  useEffect(() => {
    async function loadProfile() {
      try {
        const token = localStorage.getItem('unite360_token');
        const res = await fetch('/api/profile/me', {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Chargement impossible');

        const p = data.profile || {};
        if (p.avatarUrl) await refreshAvatar(p.avatarUrl);
        setProfile({
          bio: p.bio || '',
          location: p.location || '',
          profession: p.profession || '',
          organization: p.organization || '',
          experience: p.experience || '',
          skills: Array.isArray(p.skills) ? p.skills.join(', ') : '',
          website: p.website || ''
        });
      } catch (e) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    }
    loadProfile();
  }, []);


  async function refreshAvatar(url) {
    const token = localStorage.getItem('unite360_token');
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) throw new Error("Impossible de charger la photo.");
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    setAvatarUrl(url);
    setAvatarPreview(objectUrl);
  }

  async function uploadAvatar(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("La photo dépasse la limite de 5 Mo.");
      e.target.value = '';
      return;
    }

    setAvatarBusy(true);
    setError('');
    setMessage('');

    try {
      const form = new FormData();
      form.append('avatar', file);
      const token = localStorage.getItem('unite360_token');
      const res = await fetch('/api/profile/me/avatar', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Import impossible.");
      await refreshAvatar(data.avatarUrl);
      setMessage("Photo de profil mise à jour.");
    } catch (err) {
      setError(err.message);
    } finally {
      setAvatarBusy(false);
      e.target.value = '';
    }
  }

  async function deleteAvatar() {
    if (!window.confirm("Supprimer votre photo de profil ?")) return;
    setAvatarBusy(true);
    setError('');
    setMessage('');

    try {
      const token = localStorage.getItem('unite360_token');
      const res = await fetch('/api/profile/me/avatar', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Suppression impossible.");
      setAvatarUrl('');
      setAvatarPreview('');
      setMessage("Photo supprimée.");
    } catch (err) {
      setError(err.message);
    } finally {
      setAvatarBusy(false);
    }
  }

  function change(e) {
    setProfile(p => ({ ...p, [e.target.name]: e.target.value }));
    setMessage('');
    setError('');
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');

    try {
      const token = localStorage.getItem('unite360_token');
      const res = await fetch('/api/profile/me', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          ...profile,
          skills: profile.skills.split(',')
            .map(s => s.trim()).filter(Boolean)
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Enregistrement impossible');

      const saved = data.profile;

      if (saved) {
        setProfile({
          bio: saved.bio || '',
          location: saved.location || '',
          profession: saved.profession || '',
          organization: saved.organization || '',
          experience: saved.experience || '',
          skills: Array.isArray(saved.skills)
            ? saved.skills.join(', ')
            : '',
          website: saved.website || ''
        });
      }

      setMessage('Profil enregistré avec succès.');
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p>Chargement du profil...</p>;

  return (
    <section style={{ maxWidth: 760, margin: '30px auto', padding: 24 }}>
      <h2>Mon profil UNITÉ 360</h2>
      <p>Présentez votre identité, vos compétences et votre expérience.</p>

      <div style={{ marginBottom: 24 }}>
        <h3>Photo de profil</h3>
        {avatarPreview ? (
          <img src={avatarPreview} alt="Photo de profil"
            style={{
              width: 120, height: 120, borderRadius: '50%',
              objectFit: 'cover', display: 'block', marginBottom: 12
            }} />
        ) : (
          <p>Aucune photo de profil.</p>
        )}

        <input type="file" accept="image/jpeg,image/png,image/webp"
          onChange={uploadAvatar} disabled={avatarBusy} />

        <p>JPG, PNG ou WebP — maximum 5 Mo.</p>

        {avatarUrl && (
          <button type="button" onClick={deleteAvatar}
            disabled={avatarBusy}>
            Supprimer ma photo
          </button>
        )}
        {avatarBusy && <p>Traitement de la photo...</p>}
      </div>

      <form onSubmit={save}>
        {[
          ['bio', 'Présentation', 'textarea'],
          ['location', 'Localisation'],
          ['profession', 'Profession'],
          ['organization', 'Organisation'],
          ['experience', 'Expérience'],
          ['skills', 'Compétences (séparées par des virgules)'],
          ['website', 'Site web']
        ].map(([name, label, type]) => (
          <label key={name} style={{ display: 'block', marginBottom: 16 }}>
            <strong>{label}</strong>
            {type === 'textarea' ? (
              <textarea
                name={name}
                value={profile[name]}
                onChange={change}
                rows="4"
                style={fieldStyle}
              />
            ) : (
              <input
                name={name}
                value={profile[name]}
                onChange={change}
                style={fieldStyle}
              />
            )}
          </label>

        ))}

        {error && <p style={{ color: '#c62828' }}>{error}</p>}
        {message && <p style={{ color: '#16834a' }}>{message}</p>}

        <button type="submit" disabled={saving}>
          {saving ? 'Enregistrement...' : 'Enregistrer mon profil'}
        </button>

        <button type="button" onClick={onBack}>
          Retour à l’accueil
        </button>
      </form>
    </section>
  );
}

const fieldStyle = {
  display: 'block',
  width: '100%',
  boxSizing: 'border-box',
  padding: 12,
  marginTop: 6,
  border: '1px solid #ccc',
  borderRadius: 8,
  font: 'inherit'
};
