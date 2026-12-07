import { useState, useEffect } from 'react';
import ProfilePanel from './ProfilePanel.jsx';
import NetworkPanel from './NetworkPanel.jsx';
import PmePanel from './PmePanel.jsx';
import KethaPanel from './KethaPanel.jsx';
import ProjectsPanel from './ProjectsPanel.jsx';
import TasksPanel from './TasksPanel.jsx';
import MarketplacePanel from './MarketplacePanel.jsx';
import LibraryPanel from './LibraryPanel.jsx';
import MessagesPanel from './MessagesPanel.jsx';
import SocialFeedPanel from './SocialFeedPanel.jsx';

function App() {
  const [status, setStatus] = useState('Connexion...');
  const [users, setUsers] = useState([]);

  const [authMode, setAuthMode] = useState(null);
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('unite360_user')) || null;
    } catch {
      return null;
    }
  });

  const [authForm, setAuthForm] = useState({
    username: '',
    email: '',
    password: '',
    fullName: ''
  });

  const [authError, setAuthError] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showNetwork, setShowNetwork] = useState(false);
  const [showPme, setShowPme] = useState(false);
  const [showKetha, setShowKetha] = useState(false);
  const [showProjects, setShowProjects] = useState(false);
  const [showTasks, setShowTasks] = useState(false);
  const [showMarketplace, setShowMarketplace] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showMessages, setShowMessages] = useState(false);
  const [showSocial, setShowSocial] = useState(false);
  const [showMenu, setShowMenu] = useState(false);

  useEffect(() => {
    checkBackend();
    loadPublicData();
  }, []);

  async function checkBackend() {
    try {
      const res = await fetch('/api/health');

      if (!res.ok) {
        throw new Error('Backend indisponible');
      }

      const data = await res.json();

      setStatus(`✅ ${data.status} - ${data.version}`);
    } catch {
      setStatus('❌ Backend hors ligne');
    }
  }

  async function loadPublicData() {
    try {
      const usersRes = await fetch('/api/users');

      if (usersRes.ok) {
        setUsers(await usersRes.json());
      }
    } catch {
      setUsers([]);
    }
  }

  function openAuth(mode) {
    setAuthMode(mode);
    setAuthError('');
    setAuthMessage('');
  }

  function closeAuth() {
    setAuthMode(null);
    setAuthError('');
    setAuthMessage('');
    setAuthForm({
      username: '',
      email: '',
      password: '',
      fullName: ''
    });
  }

  function handleInput(event) {
    const { name, value } = event.target;

    setAuthForm(prev => ({
      ...prev,
      [name]: value
    }));

    setAuthError('');
    setAuthMessage('');
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();

    setAuthError('');
    setAuthMessage('');
    setAuthLoading(true);

    try {
      const endpoint =
        authMode === 'register'
          ? '/api/auth/register'
          : '/api/auth/login';

      const body =
        authMode === 'register'
          ? {
              username: authForm.username,
              email: authForm.email,
              password: authForm.password,
              fullName: authForm.fullName
            }
          : {
              email: authForm.email,
              password: authForm.password
            };

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || 'Une erreur est survenue.'
        );
      }

      if (data.token && data.user) {
        localStorage.setItem(
          'unite360_token',
          data.token
        );

        localStorage.setItem(
          'unite360_user',
          JSON.stringify(data.user)
        );

        setCurrentUser(data.user);

        await loadPublicData();

        setAuthMessage(
          authMode === 'register'
            ? 'Bienvenue dans UNITÉ 360 ! Votre espace est prêt.'
            : 'Connexion réussie. Heureux de vous retrouver.'
        );

        setTimeout(() => {
          closeAuth();
        }, 700);
      } else {
        throw new Error(
          'Réponse du serveur incomplète.'
        );
      }

    } catch (error) {
      setAuthError(error.message);
    } finally {
      setAuthLoading(false);
    }
  }

  function logout() {
    localStorage.removeItem('unite360_token');
    localStorage.removeItem('unite360_user');

    setCurrentUser(null);
    setShowProfile(false);
    setShowNetwork(false);
    setShowMessages(false);
    setShowSocial(false);
    setShowPme(false);
    setShowKetha(false);
    setShowProjects(false);
    setAuthMode(null);
    setAuthError('');
    setAuthMessage('');
  }

  function goToSection(id) {
    setShowMenu(false);
    setShowProfile(false);
    setShowNetwork(false);
    setShowPme(false);
    setShowKetha(false);
    setShowProjects(false);
    setShowTasks(false);
    setShowMarketplace(false);
    setShowLibrary(false);
    setShowMessages(false);
    setShowSocial(false);
    setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }

  function openKethaFromMenu() {
    setShowMenu(false);
    if (!currentUser) {
      openAuth('login');
      return;
    }
    setShowProfile(false);
    setShowNetwork(false);
    setShowPme(false);
    setShowProjects(false);
    setShowTasks(false);
    setShowMarketplace(false);
    setShowLibrary(false);
    setShowMessages(false);
    setShowSocial(false);
    setShowKetha(true);
  }

  return (
    <div id="top" style={styles.page}>

      <header style={styles.header}>
        <div>
          <div style={styles.logo}>
            UNITÉ <span style={styles.logoAccent}>360</span>
          </div>
          <div style={styles.tagline}>Au sommet repose l’unité</div>
        </div>

        <div style={styles.headerRight}>
          <div style={styles.status}>{status}</div>

          {currentUser ? (
            <div style={styles.userHeader}>
              <span style={styles.userName}>{currentUser.fullName}</span>
              <button
                onClick={() => {
                  setShowMenu(false);
                  goToSection('top');
                  setShowProfile(true);
                }}
                style={styles.loginButton}
              >
                Mon profil
              </button>
            </div>
          ) : (
            <div style={styles.authButtons}>
              <button onClick={() => openAuth('login')} style={styles.loginButton}>
                Se connecter
              </button>
              <button onClick={() => openAuth('register')} style={styles.registerButton}>
                Créer un compte
              </button>
            </div>
          )}

          <div style={{ position: 'relative' }}>
            <button
              onClick={() => setShowMenu(value => !value)}
              aria-label="Ouvrir le menu principal"
              aria-expanded={showMenu}
              style={{
                border: '1px solid #39415d',
                borderRadius: '10px',
                background: '#131a2e',
                color: '#ffffff',
                fontSize: '27px',
                lineHeight: '1',
                padding: '7px 13px',
                cursor: 'pointer'
              }}
            >
              ⋮
            </button>

            {showMenu && (
              <nav style={{
                position: 'absolute',
                top: '48px',
                right: '0',
                width: 'min(310px, calc(100vw - 35px))',
                maxHeight: '75vh',
                overflowY: 'auto',
                padding: '12px',
                border: '1px solid #39466c',
                borderRadius: '14px',
                background: '#131a2e',
                boxShadow: '0 16px 40px rgba(0,0,0,0.45)',
                zIndex: 1000
              }}>
                <button onClick={() => goToSection('top')}
                style={menuItemStyle}>⌂ Accueil</button>

                <button onClick={() => goToSection('about')} style={menuItemStyle}>
                  Qui sommes-nous ?
                </button>

                <div style={menuGroupStyle}>NOS TROIS UNIVERS</div>
                <button onClick={() => goToSection('apprendre')} style={menuItemStyle}>
                  📚 APPRENDRE — Académie, Bibliothèque
                </button>
                <button onClick={() => goToSection('cooperer')} style={menuItemStyle}>
                  🤝 COOPÉRER — Réseau, Social, Messagerie, Projets, Tâches
                </button>
                <button onClick={() => goToSection('entreprendre')} style={menuItemStyle}>
                  🚀 ENTREPRENDRE — PME, Idées, Marketplace
                </button>

                <div style={menuGroupStyle}>INTELLIGENCE TRANSVERSALE</div>
                <button onClick={openKethaFromMenu} style={menuItemStyle}>
                  🧠 KETHA
                </button>

                <div style={menuGroupStyle}>MON ESPACE</div>
                {currentUser ? (
                  <>
                    <button onClick={() => {
                      setShowMenu(false);
                      setShowNetwork(false);
                      setShowPme(false);
                      setShowKetha(false);
                      setShowProjects(false);
                      setShowTasks(false);
                      setShowMarketplace(false);
                      setShowLibrary(false);
                      setShowMessages(false);
                      setShowSocial(false);
                      setShowProfile(true);
                    }} style={menuItemStyle}>👤 Mon profil</button>
                    <button onClick={() => {
                      setShowMenu(false);
                      logout();
                    }} style={menuItemStyle}>↪ Déconnexion</button>
                  </>
                ) : (
                  <>
                    <button onClick={() => {
                      setShowMenu(false);
                      openAuth('login');
                    }} style={menuItemStyle}>Se connecter</button>
                    <button onClick={() => {
                      setShowMenu(false);
                      openAuth('register');
                    }} style={menuItemStyle}>Créer un compte</button>
                  </>
                )}
              </nav>
            )}
          </div>
        </div>
      </header>

      <main>

        {currentUser && (
          <section style={styles.welcomeBar}>

            <div>
              <span style={styles.welcomeEyebrow}>
                ESPACE PERSONNEL
              </span>

              <h2 style={styles.welcomeTitle}>
                Bonjour {currentUser.fullName} 👋
              </h2>

              <p style={styles.welcomeText}>
                Votre identité numérique UNITÉ 360 est active.
                Vous pouvez maintenant rencontrer, coopérer,
                créer et progresser.
              </p>
            </div>

            <div style={styles.identityCard}>
              <strong>@{currentUser.username}</strong>
              <span>{currentUser.email}</span>
              <small>
                Profil {currentUser.role === 'admin'
                  ? 'administrateur'
                  : 'membre'}
              </small>
            </div>

          </section>
        )}

        {currentUser && showSocial ? (
          <SocialFeedPanel onBack={() => setShowSocial(false)} />
        ) : currentUser && showMessages ? (
          <MessagesPanel onBack={() => setShowMessages(false)} />
        ) : currentUser && showLibrary ? (
          <LibraryPanel onBack={() => setShowLibrary(false)} />
        ) : currentUser && showMarketplace ? (
          <MarketplacePanel onBack={() => setShowMarketplace(false)} />
        ) : currentUser && showTasks ? (
          <TasksPanel
            userId={currentUser.id}
            onBack={() => setShowTasks(false)}
          />
        ) : currentUser && showProjects ? (
          <ProjectsPanel
            userId={currentUser.id}
            onBack={() => setShowProjects(false)}
          />
        ) : currentUser && showKetha ? (
          <KethaPanel
            userId={currentUser.id}
            onBack={() => setShowKetha(false)}
          />
        ) : currentUser && showPme ? (
          <PmePanel onBack={() => setShowPme(false)} />
        ) : currentUser && showNetwork ? (
          <NetworkPanel onBack={() => setShowNetwork(false)} />
        ) : currentUser && showProfile ? (
          <ProfilePanel onBack={() => setShowProfile(false)} />
        ) : (
          <>
        <section style={styles.hero}>

          <div style={styles.heroContent}>

            <p style={styles.eyebrow}>
              L’ÉCOSYSTÈME HUMAIN INTELLIGENT
            </p>

            <h1 style={styles.heroTitle}>
              Connecter les personnes,
              <br />
              les idées et les compétences.
            </h1>

            <p style={styles.heroText}>
              UNITÉ 360 crée un espace où les personnes peuvent
              se rencontrer, coopérer, créer et progresser
              ensemble pour produire un impact positif.
            </p>

            <div style={styles.buttons}>

              <button
                onClick={() =>
                  currentUser
                    ? window.scrollTo({
                        top: 600,
                        behavior: 'smooth'
                      })
                    : openAuth('register')
                }
                style={styles.primaryButton}
              >
                {currentUser
                  ? 'Entrer dans mon espace'
                  : 'Commencer'}
              </button>

              <button
                onClick={() =>
                  document
                    .getElementById('modules')
                    ?.scrollIntoView({
                      behavior: 'smooth'
                    })
                }
                style={styles.secondaryButton}
              >
                Découvrir UNITÉ 360
              </button>

            </div>

          </div>

        </section>

        <section style={styles.steps}>

          <Step
            number="01"
            title="Rencontrer"
            text="Découvrir des personnes, des idées et des opportunités."
          />

          <Step
            number="02"
            title="Coopérer"
            text="Créer des relations autour de compétences et d’objectifs communs."
          />

          <Step
            number="03"
            title="Créer"
            text="Transformer les idées et les compétences en projets."
          />

          <Step
            number="04"
            title="Progresser"
            text="Apprendre, transmettre et construire un impact durable."
          />

        </section>


<section id="about" style={{
  maxWidth: "1200px",
  margin: "35px auto 55px",
  padding: "42px 24px",
  scrollMarginTop: "25px"
}}>
  <p style={{color:"#8ea2ff",fontWeight:"700",letterSpacing:"2px"}}>
    NOTRE IDENTITÉ
  </p>
  <h2 style={{fontSize:"32px",margin:"10px 0 18px"}}>
    Qui sommes-nous ?
  </h2>
  <p style={{color:"#c0c9dc",fontSize:"17px",lineHeight:"1.9",maxWidth:"900px"}}>
    UNITÉ 360 est un écosystème humain intelligent qui relie les personnes,
    les connaissances, les organisations et les initiatives. Il vise à
    transformer les idées et les compétences en actions concrètes,
    en résultats mesurables et en prospérité partagée.
  </p>

  <div style={{
    display:"grid",
    gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",
    gap:"16px",
    marginTop:"28px"
  }}>
    <div style={aboutCardStyle}>
      <h3 style={aboutTitleStyle}>Notre vision</h3>
      <p style={aboutTextStyle}>La prospérité partagée : construire un avenir où chacun peut contribuer et progresser.</p>
    </div>
    <div style={aboutCardStyle}>
      <h3 style={aboutTitleStyle}>Notre mission</h3>
      <p style={aboutTextStyle}>Créer la paix par l’entrepreneuriat, la coopération et la transformation locale.</p>
    </div>
    <div style={aboutCardStyle}>
      <h3 style={aboutTitleStyle}>Notre principe</h3>
      <p style={aboutTextStyle}>Personne ne prospère seul. La réussite durable se construit ensemble.</p>
    </div>
    <div style={aboutCardStyle}>
      <h3 style={aboutTitleStyle}>Notre démarche</h3>
      <p style={aboutTextStyle}>Observer, comprendre, décider, agir, mesurer et apprendre.</p>
    </div>
  </div>
</section>

<section id="modules" style={{paddingTop:"20px",paddingBottom:"50px"}}>
  <h2 style={{
    maxWidth:"1200px",margin:"0 auto 12px",padding:"0 24px",
    fontSize:"34px"
  }}>
    Les trois univers de UNITÉ 360
  </h2>
  <p style={{
    maxWidth:"1200px",margin:"0 auto 42px",padding:"0 24px",
    color:"#9da7bd",lineHeight:"1.7"
  }}>
    Apprendre, unir les capacités et entreprendre pour créer une prospérité partagée.
  </p>

      <div style={{
        maxWidth: "1200px", margin: "0 auto 42px",
        padding: "0 24px"
      }}>
        <p style={{color:"#8ea2ff",fontWeight:"700",letterSpacing:"2px"}}>
          01 — DÉVELOPPER LES CAPACITÉS
        </p>
        <h3 id="apprendre" style={{fontSize:"27px",margin:"8px 0",scrollMarginTop:"25px"}}>APPRENDRE</h3>
        <p style={{color:"#9da7bd",lineHeight:"1.6",marginBottom:"22px"}}>
          Acquérir des connaissances, développer des compétences et transmettre le savoir.
        </p>
      </div>

      <div style={{
        maxWidth: "1200px", margin: "0 auto",
        padding: "0 24px",
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
        gap: "18px"
      }}>
        <Module status="En développement"
              icon="🎓"
              title="Académie"
              text="Apprenez, développez vos compétences et transmettez votre savoir."
            />
<Module
              icon="📚"
              title="Bibliothèque & Édition"
              text="Découvrez les ouvrages, déposez vos manuscrits et suivez le processus éditorial."
              onClick={() => {
                if (!currentUser) {
                  setAuthMode("login");
                  return;
                }
                setShowMarketplace(false);
                setShowTasks(false);
                setShowProjects(false);
                setShowLibrary(true);
              }}
            />
      </div>


      <div style={{
        maxWidth: "1200px", margin: "0 auto 42px",
        padding: "0 24px"
      }}>
        <p style={{color:"#8ea2ff",fontWeight:"700",letterSpacing:"2px"}}>
          02 — UNIR LES FORCES
        </p>
        <h3 id="cooperer" style={{fontSize:"27px",margin:"8px 0",scrollMarginTop:"25px"}}>COOPÉRER</h3>
        <p style={{color:"#9da7bd",lineHeight:"1.6",marginBottom:"22px"}}>
          Relier les personnes, les organisations et les équipes pour réaliser des projets communs.
        </p>
      </div>

      <div style={{
        maxWidth: "1200px", margin: "0 auto",
        padding: "0 24px",
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
        gap: "18px"
      }}>
        <Module
              icon="👥"
              title="Réseau"
              text="Construisez votre réseau humain et professionnel."
              onClick={() => {
                if (!currentUser) {
                  setAuthMode("login");
                  return;
                }
                setShowProfile(false);
                setShowNetwork(true);
              }}
            />
<Module
              icon="🌐"
              title="Réseau social"
              text="Publiez, partagez des photos et vidéos, réagissez et échangez avec la communauté."
              onClick={() => {
                if (!currentUser) { setAuthMode("login"); return; }
                setShowProfile(false);
                setShowNetwork(false);
                setShowMessages(false);
                setShowPme(false);
                setShowKetha(false);
                setShowProjects(false);
                setShowTasks(false);
                setShowMarketplace(false);
                setShowLibrary(false);
                setShowSocial(true);
              }}
            />
<Module
              icon="💬"
              title="Messagerie"
              text="Échangez en privé avec vos connexions et dans les groupes de vos organisations."
              onClick={() => {
                if (!currentUser) { setAuthMode("login"); return; }
                setShowProfile(false);
                setShowNetwork(false);
                setShowPme(false);
                setShowKetha(false);
                setShowProjects(false);
                setShowTasks(false);
                setShowMarketplace(false);
                setShowLibrary(false);
                setShowMessages(true);
              }}
            />
<Module status="En développement"
              icon="🤝"
              title="Coopération"
              text="Transformez les connexions en collaborations concrètes."
            />
<Module
              icon="🚀"
              title="Projets"
              text="Créez et développez des projets avec votre communauté."
              onClick={() => {
                if (!currentUser) {
                  setAuthMode("login");
                  return;
                }
                setShowProfile(false);
                setShowNetwork(false);
                setShowPme(false);
                setShowKetha(false);
                setShowProjects(true);
              }}
            />
<Module
              icon="📋"
              title="Tâches"
              text="Organisez le travail, attribuez les responsabilités et suivez les réalisations."
              onClick={() => {
                if (!currentUser) {
                  setAuthMode("login");
                  return;
                }
                setShowProfile(false);
                setShowNetwork(false);
                setShowPme(false);
                setShowKetha(false);
                setShowProjects(false);
                setShowTasks(true);
              }}
            />
      </div>


      <div style={{
        maxWidth: "1200px", margin: "0 auto 42px",
        padding: "0 24px"
      }}>
        <p style={{color:"#8ea2ff",fontWeight:"700",letterSpacing:"2px"}}>
          03 — CRÉER DE LA VALEUR
        </p>
        <h3 id="entreprendre" style={{fontSize:"27px",margin:"8px 0",scrollMarginTop:"25px"}}>ENTREPRENDRE & TRANSFORMER</h3>
        <p style={{color:"#9da7bd",lineHeight:"1.6",marginBottom:"22px"}}>
          Accompagner les PME, valoriser les offres et transformer les opportunités en réalisations.
        </p>
      </div>

      <div style={{
        maxWidth: "1200px", margin: "0 auto",
        padding: "0 24px",
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
        gap: "18px"
      }}>
        <Module
              icon="🏢"
              title="Gestion des PME"
              text="Enregistrez, consultez et accompagnez les entreprises."
              onClick={() => {
                if (!currentUser) {
                  setAuthMode("login");
                  return;
                }
                setShowProfile(false);
                setShowNetwork(false);
                setShowPme(true);
              }}
            />
<Module status="En développement"
              icon="💡"
              title="Idées"
              text="Partagez vos idées et trouvez des personnes capables de les développer."
            />
<Module
              icon="🛒"
              title="Marketplace"
              text="Valorisez vos produits, services et compétences."
              onClick={() => {
                if (!currentUser) {
                  setAuthMode("login");
                  return;
                }
                setShowProfile(false);
                setShowNetwork(false);
                setShowPme(false);
                setShowKetha(false);
                setShowProjects(false);
                setShowTasks(false);
                setShowMarketplace(true);
              }}
            />
      </div>


  <div style={{
    maxWidth:"1152px",margin:"55px auto 20px",padding:"30px 24px",
    borderRadius:"20px",border:"1px solid #39466c",
    background:"linear-gradient(135deg,#151e38,#17142d)"
  }}>
    <p style={{color:"#8ea2ff",fontWeight:"700",letterSpacing:"2px"}}>
      INTELLIGENCE TRANSVERSALE
    </p>
    <h3 style={{fontSize:"28px",margin:"10px 0"}}>KETHA — Intelligence collective</h3>
    <p style={{color:"#c0c9dc",lineHeight:"1.8"}}>
      Observer → Comprendre → Décider → Agir → Mesurer → Apprendre.
      KETHA relie les connaissances, les décisions et les résultats
      dans les trois univers de UNITÉ 360.
    </p>
    <div style={{maxWidth:"350px",marginTop:"22px"}}>
      <Module
        icon="🧠"
        title="Accéder à KETHA"
        text="Transformez les observations et les connaissances en décisions, actions et résultats mesurables."
        onClick={() => {
          if (!currentUser) {
            setAuthMode("login");
            return;
          }
          setShowProfile(false);
          setShowNetwork(false);
          setShowPme(false);
          setShowKetha(true);
        }}
      />
    </div>
  </div>
</section>

<section style={styles.dashboard}>

          <div>

            <p style={styles.eyebrow}>
              UNITÉ 360 EN ACTION
            </p>

            <h2 style={styles.dashboardTitle}>
              Une plateforme qui transforme la connexion
              en capacité d’agir.
            </h2>

          </div>

          <div style={styles.stats}>

            <Stat
              value={users.length}
              label="Utilisateurs"
            />

            <Stat
              value="—"
              label="Projets par organisation"
            />

            <Stat
              value="360°"
              label="Vision"
            />

          </div>

        </section>

          </>
        )}
      </main>

      <footer style={styles.footer}>

        <strong>UNITÉ 360</strong>

        <span>
          Connecter · Coopérer · Créer · Progresser
        </span>

      </footer>

      {authMode && (
        <div
          style={styles.modalOverlay}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeAuth();
            }
          }}
        >

          <div style={styles.modal}>

            <button
              onClick={closeAuth}
              style={styles.closeButton}
              aria-label="Fermer"
            >
              ×
            </button>

            <div style={styles.modalLogo}>
              UNITÉ <span style={styles.logoAccent}>360</span>
            </div>

            <p style={styles.modalEyebrow}>
              {authMode === 'register'
                ? 'REJOINDRE L’ÉCOSYSTÈME'
                : 'RETROUVER VOTRE ESPACE'}
            </p>

            <h2 style={styles.modalTitle}>
              {authMode === 'register'
                ? 'Créer votre identité UNITÉ 360'
                : 'Bienvenue à nouveau'}
            </h2>

            <p style={styles.modalText}>
              {authMode === 'register'
                ? 'Votre parcours commence par une connexion.'
                : 'Connectez-vous pour continuer votre parcours.'}
            </p>

            {authError && (
              <div style={styles.errorBox}>
                ❌ {authError}
              </div>
            )}

            {authMessage && (
              <div style={styles.successBox}>
                ✅ {authMessage}
              </div>
            )}

            <form
              onSubmit={handleAuthSubmit}
              style={styles.form}
            >

              {authMode === 'register' && (
                <>
                  <label style={styles.label}>
                    Nom complet

                    <input
                      name="fullName"
                      type="text"
                      value={authForm.fullName}
                      onChange={handleInput}
                      placeholder="Votre nom complet"
                      style={styles.input}
                      required
                    />
                  </label>

                  <label style={styles.label}>
                    Nom d'utilisateur

                    <input
                      name="username"
                      type="text"
                      value={authForm.username}
                      onChange={handleInput}
                      placeholder="Ex. jonas360"
                      style={styles.input}
                      required
                    />
                  </label>
                </>
              )}

              <label style={styles.label}>
                Adresse email

                <input
                  name="email"
                  type="email"
                  value={authForm.email}
                  onChange={handleInput}
                  placeholder="vous@example.com"
                  style={styles.input}
                  required
                />
              </label>

              <label style={styles.label}>
                Mot de passe

                <input
                  name="password"
                  type="password"
                  value={authForm.password}
                  onChange={handleInput}
                  placeholder="Minimum 6 caractères"
                  style={styles.input}
                  minLength="6"
                  required
                />
              </label>

              <button
                type="submit"
                disabled={authLoading}
                style={{
                  ...styles.primaryButton,
                  ...styles.submitButton,
                  opacity: authLoading ? 0.65 : 1
                }}
              >
                {authLoading
                  ? 'Traitement...'
                  : authMode === 'register'
                    ? 'Créer mon compte'
                    : 'Se connecter'}
              </button>

            </form>

            <div style={styles.switchAuth}>

              {authMode === 'register'
                ? 'Vous avez déjà un compte ?'
                : 'Vous n’avez pas encore de compte ?'}

              <button
                onClick={() =>
                  openAuth(
                    authMode === 'register'
                      ? 'login'
                      : 'register'
                  )
                }
                style={styles.switchButton}
              >
                {authMode === 'register'
                  ? 'Se connecter'
                  : 'Créer un compte'}
              </button>

            </div>

          </div>

        </div>
      )}

    </div>
  );
}


function Step({ number, title, text }) {
  return (
    <div style={styles.step}>

      <div style={styles.stepNumber}>
        {number}
      </div>

      <h3 style={styles.stepTitle}>
        {title}
      </h3>

      <p style={styles.stepText}>
        {text}
      </p>

    </div>
  );
}


function Module({ icon, title, text, onClick, status }) {
  return (
    <div
      style={{
        ...styles.module,
        cursor: onClick ? "pointer" : "default"
      }}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
    >

      <div style={styles.moduleIcon}>
        {icon}
      </div>

      <h3 style={styles.moduleTitle}>
        {title}
      </h3>

      {status && (
        <span style={{
          display:"inline-block",marginBottom:"12px",
          padding:"5px 9px",borderRadius:"20px",
          background:"#332b1b",color:"#f2c879",
          fontSize:"11px",fontWeight:"700"
        }}>
          {status}
        </span>
      )}

      <p style={styles.moduleText}>
        {text}
      </p>

    </div>
  );
}


function Stat({ value, label }) {
  return (
    <div style={styles.stat}>

      <strong style={styles.statValue}>
        {value}
      </strong>

      <span style={styles.statLabel}>
        {label}
      </span>

    </div>
  );
}


const aboutCardStyle = {
  padding: "22px",
  borderRadius: "14px",
  border: "1px solid #303b59",
  background: "#121a30"
};

const aboutTitleStyle = {
  margin: "0 0 10px",
  color: "#8ea2ff",
  fontSize: "18px"
};

const aboutTextStyle = {
  margin: 0,
  color: "#c0c9dc",
  lineHeight: "1.7",
  fontSize: "14px"
};

const menuItemStyle = {
  display: 'block',
  width: '100%',
  padding: '12px 10px',
  border: 'none',
  borderRadius: '8px',
  background: 'transparent',
  color: '#e8ecf7',
  textAlign: 'left',
  fontSize: '14px',
  lineHeight: '1.5',
  cursor: 'pointer'
};

const menuGroupStyle = {
  margin: '12px 8px 5px',
  paddingTop: '10px',
  borderTop: '1px solid #303b59',
  color: '#8ea2ff',
  fontSize: '10px',
  fontWeight: '700',
  letterSpacing: '1.3px'
};

const styles = {

  page: {
    minHeight: '100vh',
    background: '#0b1020',
    color: '#ffffff',
    fontFamily: 'Arial, sans-serif'
  },

  header: {
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '24px 30px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '25px',
    borderBottom: '1px solid rgba(255,255,255,0.08)'
  },

  headerRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '18px',
    flexWrap: 'wrap',
    justifyContent: 'flex-end'
  },

  logo: {
    fontSize: '26px',
    fontWeight: '800',
    letterSpacing: '2px'
  },

  logoAccent: {
    color: '#8ea2ff'
  },

  tagline: {
    marginTop: '5px',
    color: '#9aa4bd',
    fontSize: '13px'
  },

  status: {
    color: '#9aa4bd',
    fontSize: '13px'
  },

  authButtons: {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap'
  },

  loginButton: {
    border: '1px solid #39415d',
    borderRadius: '9px',
    padding: '10px 15px',
    background: 'transparent',
    color: '#ffffff',
    cursor: 'pointer'
  },

  registerButton: {
    border: 'none',
    borderRadius: '9px',
    padding: '10px 15px',
    background: '#667eea',
    color: '#ffffff',
    fontWeight: '700',
    cursor: 'pointer'
  },

  userHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    flexWrap: 'wrap'
  },

  userName: {
    color: '#dbe1f2',
    fontSize: '14px',
    fontWeight: '700'
  },

  logoutButton: {
    border: '1px solid #39415d',
    borderRadius: '9px',
    padding: '9px 13px',
    background: '#131a2e',
    color: '#ffffff',
    cursor: 'pointer'
  },

  welcomeBar: {
    maxWidth: '1140px',
    margin: '28px auto 0',
    padding: '28px 32px',
    borderRadius: '18px',
    background: 'linear-gradient(135deg, #121b35, #19152f)',
    border: '1px solid #2b3657',
    display: 'grid',
    gridTemplateColumns: '1fr auto',
    gap: '25px',
    alignItems: 'center'
  },

  welcomeEyebrow: {
    color: '#8ea2ff',
    fontSize: '11px',
    fontWeight: '700',
    letterSpacing: '2px'
  },

  welcomeTitle: {
    margin: '8px 0',
    fontSize: '28px'
  },

  welcomeText: {
    margin: 0,
    color: '#aeb8cf',
    lineHeight: '1.6'
  },

  identityCard: {
    minWidth: '210px',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    padding: '18px',
    borderRadius: '12px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid rgba(255,255,255,0.08)'
  },

  hero: {
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '90px 30px 80px'
  },

  heroContent: {
    maxWidth: '850px'
  },

  eyebrow: {
    color: '#8ea2ff',
    fontSize: '13px',
    fontWeight: '700',
    letterSpacing: '2px',
    marginBottom: '20px'
  },

  heroTitle: {
    fontSize: 'clamp(42px, 7vw, 78px)',
    lineHeight: '1.05',
    margin: '0 0 28px',
    fontWeight: '800'
  },

  heroText: {
    maxWidth: '720px',
    fontSize: '20px',
    lineHeight: '1.7',
    color: '#b8c0d4',
    marginBottom: '35px'
  },

  buttons: {
    display: 'flex',
    gap: '15px',
    flexWrap: 'wrap'
  },

  primaryButton: {
    border: 'none',
    borderRadius: '10px',
    padding: '15px 28px',
    background: 'linear-gradient(135deg, #667eea, #764ba2)',
    color: '#fff',
    fontSize: '16px',
    fontWeight: '700',
    cursor: 'pointer'
  },

  secondaryButton: {
    border: '1px solid #39415d',
    borderRadius: '10px',
    padding: '15px 28px',
    background: 'transparent',
    color: '#fff',
    fontSize: '16px',
    cursor: 'pointer'
  },

  steps: {
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '20px 30px 90px',
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
    gap: '18px'
  },

  step: {
    padding: '28px',
    background: '#131a2e',
    border: '1px solid #202942',
    borderRadius: '16px'
  },

  stepNumber: {
    color: '#7f91ed',
    fontWeight: '700',
    marginBottom: '20px'
  },

  stepTitle: {
    fontSize: '22px',
    marginBottom: '12px'
  },

  stepText: {
    color: '#9da7bd',
    lineHeight: '1.6'
  },

  sectionTitle: {
    maxWidth: '1200px',
    margin: '0 auto 30px',
    padding: '0 30px',
    fontSize: '36px'
  },

  modules: {
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '0 30px 90px',
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
    gap: '18px'
  },

  module: {
    padding: '30px',
    background: '#11182b',
    border: '1px solid #202942',
    borderRadius: '16px'
  },

  moduleIcon: {
    fontSize: '32px',
    marginBottom: '18px'
  },

  moduleTitle: {
    fontSize: '21px',
    marginBottom: '10px'
  },

  moduleText: {
    color: '#9da7bd',
    lineHeight: '1.6'
  },

  dashboard: {
    maxWidth: '1140px',
    margin: '0 auto 80px',
    padding: '45px',
    borderRadius: '22px',
    background: 'linear-gradient(135deg, #151e38, #17142d)',
    border: '1px solid #2a3452',
    display: 'grid',
    gridTemplateColumns: '1fr auto',
    gap: '40px',
    alignItems: 'center'
  },

  dashboardTitle: {
    fontSize: '34px',
    lineHeight: '1.2',
    margin: 0
  },

  stats: {
    display: 'flex',
    gap: '28px',
    flexWrap: 'wrap'
  },

  stat: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px'
  },

  statValue: {
    fontSize: '30px'
  },

  statLabel: {
    color: '#9da7bd',
    fontSize: '13px'
  },

  footer: {
    padding: '30px',
    borderTop: '1px solid #202942',
    display: 'flex',
    justifyContent: 'space-between',
    gap: '20px',
    flexWrap: 'wrap',
    color: '#8993aa'
  },

  modalOverlay: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(0,0,0,0.75)',
    backdropFilter: 'blur(8px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '20px',
    zIndex: 1000,
    overflowY: 'auto'
  },

  modal: {
    width: '100%',
    maxWidth: '470px',
    position: 'relative',
    padding: '38px',
    borderRadius: '22px',
    background: '#11182b',
    border: '1px solid #2a3452',
    boxShadow: '0 25px 80px rgba(0,0,0,0.5)'
  },

  closeButton: {
    position: 'absolute',
    top: '14px',
    right: '16px',
    border: 'none',
    background: 'transparent',
    color: '#9da7bd',
    fontSize: '30px',
    cursor: 'pointer'
  },

  modalLogo: {
    fontSize: '24px',
    fontWeight: '800',
    letterSpacing: '2px',
    marginBottom: '25px'
  },

  modalEyebrow: {
    color: '#8ea2ff',
    fontSize: '11px',
    fontWeight: '700',
    letterSpacing: '2px',
    marginBottom: '10px'
  },

  modalTitle: {
    fontSize: '30px',
    lineHeight: '1.15',
    margin: '0 0 12px'
  },

  modalText: {
    color: '#9da7bd',
    lineHeight: '1.5',
    marginBottom: '22px'
  },

  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px'
  },

  label: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    color: '#d8deee',
    fontSize: '14px',
    fontWeight: '600'
  },

  input: {
    width: '100%',
    padding: '13px 14px',
    borderRadius: '10px',
    border: '1px solid #303b5b',
    outline: 'none',
    background: '#0b1020',
    color: '#ffffff',
    fontSize: '15px'
  },

  submitButton: {
    width: '100%',
    marginTop: '6px'
  },

  errorBox: {
    marginBottom: '16px',
    padding: '12px 14px',
    borderRadius: '10px',
    background: 'rgba(255,80,80,0.10)',
    border: '1px solid rgba(255,100,100,0.25)',
    color: '#ffb5b5',
    fontSize: '14px'
  },

  successBox: {
    marginBottom: '16px',
    padding: '12px 14px',
    borderRadius: '10px',
    background: 'rgba(70,200,130,0.10)',
    border: '1px solid rgba(70,200,130,0.25)',
    color: '#a9f0c9',
    fontSize: '14px'
  },

  switchAuth: {
    marginTop: '22px',
    textAlign: 'center',
    color: '#8f9ab2',
    fontSize: '13px'
  },

  switchButton: {
    border: 'none',
    background: 'transparent',
    color: '#8ea2ff',
    fontWeight: '700',
    cursor: 'pointer',
    marginLeft: '5px'
  }

};


export default App;
