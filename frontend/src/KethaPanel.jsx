import { useCallback, useEffect, useState } from "react";

const phases = [
  {
    id: "OBSERVER",
    title: "Observer",
    description: "Collecter les faits, observations et problèmes.",
    cognitiveSteps: ["PERCEVOIR", "CONNAÎTRE"],
    types: ["OBSERVATION", "PREUVE", "PROBLEME"]
  },
  {
    id: "COMPRENDRE",
    title: "Comprendre",
    description: "Analyser les causes, hypothèses et possibilités.",
    cognitiveSteps: ["ANALYSER", "IMAGINER"],
    types: ["HYPOTHESE", "ANALYSE", "IDEE", "OPPORTUNITE"]
  },
  {
    id: "DECIDER",
    title: "Décider",
    description: "Formaliser les choix et orientations.",
    cognitiveSteps: ["RAISONNER", "CHOISIR"],
    types: ["DECISION"]
  },
  {
    id: "AGIR",
    title: "Agir",
    description: "Transformer les décisions en actions.",
    cognitiveSteps: ["TRANSFORMER", "METTRE EN ŒUVRE"],
    types: ["ACTION"]
  },
  {
    id: "EVALUER",
    title: "Évaluer",
    description: "Mesurer les résultats et apprentissages.",
    cognitiveSteps: ["MESURER", "APPRENDRE", "RECOMMENCER"],
    types: ["RESULTAT", "LECON"]
  }
];

const foundations = [
  {
    title: "UNITÉ",
    description: "Reconnaître les capacités et les ressources de chaque acteur."
  },
  {
    title: "RELATION",
    description: "Connecter les personnes, les connaissances et les ressources."
  },
  {
    title: "TRANSFORMATION",
    description: "Faire évoluer les connaissances et les ressources en solutions."
  },
  {
    title: "CRÉATION DE VALEUR",
    description: "Produire des bénéfices utiles, concrets et mesurables."
  },
  {
    title: "PARTAGE",
    description: "Faire bénéficier plusieurs acteurs de la valeur créée."
  },
  {
    title: "PAIX",
    description: "Préserver la confiance, la coopération et la prospérité durable."
  }
];

const humanMechanisms = [
  {
    title: "PERCEPTION",
    description: "Recevoir et interpréter les informations de l'environnement.",
    contribution: "Détecter les réalités et alimenter l'observation."
  },
  {
    title: "MÉMOIRE",
    description: "Conserver et mobiliser les expériences et connaissances.",
    contribution: "Relier les expériences passées aux situations présentes."
  },
  {
    title: "IMAGINATION",
    description: "Concevoir des possibilités et des solutions nouvelles.",
    contribution: "Nourrir la créativité et l'innovation."
  },
  {
    title: "LANGAGE",
    description: "Exprimer et transmettre les connaissances.",
    contribution: "Faciliter la communication et l'intelligence collective."
  },
  {
    title: "RAISONNEMENT",
    description: "Analyser, comparer et construire des conclusions.",
    contribution: "Soutenir la compréhension et les décisions."
  },
  {
    title: "APPRENTISSAGE",
    description: "Enrichir les connaissances à partir de l'expérience.",
    contribution: "Améliorer les actions futures."
  }
];

const intelligenceMatrix = [
  {
    mechanism: "PERCEPTION",
    contributions: [
      "Détecter les faits et problèmes",
      "Repérer les relations et signaux",
      "Identifier les enjeux",
      "Adapter l'action aux réalités",
      "Constater les changements"
    ]
  },
  {
    mechanism: "MÉMOIRE",
    contributions: [
      "Mobiliser les expériences passées",
      "Comparer les situations",
      "Tirer des enseignements",
      "Réutiliser les acquis",
      "Conserver les leçons"
    ]
  },
  {
    mechanism: "IMAGINATION",
    contributions: [
      "Envisager des possibilités",
      "Concevoir des solutions",
      "Explorer les choix",
      "Innover dans l'action",
      "Imaginer des améliorations"
    ]
  },
  {
    mechanism: "LANGAGE",
    contributions: [
      "Exprimer les observations",
      "Partager les analyses",
      "Délibérer sur les choix",
      "Coordonner les acteurs",
      "Communiquer les résultats"
    ]
  },
  {
    mechanism: "RAISONNEMENT",
    contributions: [
      "Distinguer les faits",
      "Analyser les causes",
      "Évaluer les options",
      "Résoudre les difficultés",
      "Interpréter les résultats"
    ]
  },
  {
    mechanism: "APPRENTISSAGE",
    contributions: [
      "Identifier les besoins",
      "Enrichir les connaissances",
      "Améliorer les choix",
      "Acquérir de l'expérience",
      "Apprendre et recommencer"
    ]
  }
];

const collectiveMechanisms = [
  {
    title: "CONTRIBUTION",
    description: "Chaque acteur apporte ses observations, expériences, compétences et connaissances.",
    function: "Enrichir les ressources intellectuelles du groupe."
  },
  {
    title: "CONFRONTATION",
    description: "Les informations, expériences et différents points de vue sont comparés et examinés.",
    function: "Faire apparaître les convergences, les différences et les contradictions."
  },
  {
    title: "SYNTHÈSE",
    description: "Les connaissances et analyses sont organisées pour construire une compréhension commune.",
    function: "Relier les informations et produire une vision partagée."
  },
  {
    title: "DÉLIBÉRATION",
    description: "Les possibilités, arguments, conséquences et choix sont discutés.",
    function: "Éclairer les décisions et favoriser des choix réfléchis."
  },
  {
    title: "COORDINATION",
    description: "Les responsabilités, ressources et actions sont organisées entre les acteurs.",
    function: "Transformer les décisions en efforts collectifs cohérents."
  }
];

const valueTransformation = [
  {
    title: "CONNAISSANCES",
    description: "Mobiliser les informations, expériences et compétences disponibles.",
    result: "Des ressources intellectuelles mobilisables."
  },
  {
    title: "COMPRÉHENSION COMMUNE",
    description: "Relier les connaissances et construire une lecture partagée de la réalité.",
    result: "Une compréhension collective."
  },
  {
    title: "DÉCISION",
    description: "Choisir une orientation à partir des analyses et des possibilités.",
    result: "Une orientation clairement définie."
  },
  {
    title: "ACTION COORDONNÉE",
    description: "Mobiliser les acteurs, les responsabilités et les ressources.",
    result: "Une action collective organisée."
  },
  {
    title: "VALEUR CRÉÉE",
    description: "Produire des bénéfices économiques, sociaux et environnementaux.",
    result: "Des bénéfices utiles et observables."
  },
  {
    title: "VALEUR PARTAGÉE",
    description: "Organiser une répartition juste et durable des bénéfices entre les acteurs.",
    result: "Une prospérité bénéficiant à plusieurs acteurs."
  },
  {
    title: "APPRENTISSAGE",
    description: "Mesurer les résultats, tirer les leçons et améliorer les actions futures.",
    result: "Une capacité collective de progression."
  }
];

const initialForm = {
  record_type: "OBSERVATION",
  title: "",
  content: "",
  confidentiality: "organization",
  source: ""
};

const initialEvaluation = {
  indicator: "",
  baseline: "",
  target: "",
  observedResult: "",
  unit: "",
  evidence: "",
  valueCreated: "",
  beneficiaries: "",
  sustainability: ""
};

const evaluationFields = [
  { key: "indicator", label: "Indicateur à mesurer", required: true },
  { key: "baseline", label: "Situation initiale" },
  { key: "target", label: "Objectif visé" },
  { key: "observedResult", label: "Résultat réellement observé", required: true },
  { key: "unit", label: "Unité de mesure", singleLine: true },
  { key: "evidence", label: "Preuve ou élément justificatif" },
  { key: "valueCreated", label: "Valeur créée" },
  { key: "beneficiaries", label: "Bénéficiaires" },
  { key: "sustainability", label: "Durabilité du résultat" }
];

const styles = {
  page: {
    maxWidth: 1140,
    margin: "35px auto 80px",
    padding: 25,
    color: "#fff"
  },
  panel: {
    padding: 25,
    borderRadius: 18,
    background: "#131a2e",
    border: "1px solid #293653",
    marginBottom: 22
  },
  muted: {
    color: "#aeb8cf",
    lineHeight: 1.6
  },
  input: {
    width: "100%",
    boxSizing: "border-box",
    padding: 13,
    borderRadius: 9,
    border: "1px solid #394766",
    background: "#0b1020",
    color: "#fff",
    marginTop: 7,
    marginBottom: 15
  },
  button: {
    border: 0,
    borderRadius: 9,
    padding: "12px 18px",
    background: "#667eea",
    color: "#fff",
    fontWeight: 700,
    cursor: "pointer"
  },
  secondary: {
    border: "1px solid #394766",
    borderRadius: 9,
    padding: "10px 15px",
    background: "transparent",
    color: "#fff",
    cursor: "pointer"
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))",
    gap: 12
  },
  card: {
    padding: 17,
    borderRadius: 12,
    border: "1px solid #34415f",
    background: "#10172a",
    color: "#fff"
  }
};

export default function KethaPanel({ userId, onBack }) {
  const token = localStorage.getItem("unite360_token");

  const [organizations, setOrganizations] = useState([]);
  const [organizationId, setOrganizationId] = useState("");
  const [records, setRecords] = useState([]);
  const [diagnostics, setDiagnostics] = useState([]);
  const [sourceDiagnosticId, setSourceDiagnosticId] = useState("");
  const [form, setForm] = useState(initialForm);
  const [evaluation, setEvaluation] = useState(initialEvaluation);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [workflowSavingId, setWorkflowSavingId] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedPhase, setSelectedPhase] = useState("OBSERVER");

  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json"
  };

  const loadRecords = useCallback(async (id) => {
    if (!id) {
      setRecords([]);
      return;
    }

    const response = await fetch(
      `/api/intelligence?organizationId=${encodeURIComponent(id)}`,
      { headers }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Impossible de charger les données.");
    }

    setRecords(data.records || []);
  }, [token]);

  const loadDiagnostics = useCallback(async (id) => {
    if (!id) {
      setDiagnostics([]);
      return;
    }

    const response = await fetch(
      `/api/pme/diagnostics/organizations/${encodeURIComponent(id)}`,
      { headers }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || data.message || "Impossible de charger les diagnostics.");
    }

    setDiagnostics(
      (Array.isArray(data) ? data : []).filter(
        diagnostic => diagnostic.confidentiality === "organization"
      )
    );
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

        if (items.length > 0) {
          const storageKey = `unite360_ketha_org_${userId}`;
          const savedOrganizationId = localStorage.getItem(storageKey);

          const selectedOrganization =
            items.find(org => org.id === savedOrganizationId) ||
            items.find(org => org.slug === "unite-360") ||
            items[0];

          setOrganizationId(selectedOrganization.id);
          localStorage.setItem(storageKey, selectedOrganization.id);

          await Promise.all([
            loadRecords(selectedOrganization.id),
            loadDiagnostics(selectedOrganization.id)
          ]);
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
  }, [loadRecords, loadDiagnostics, userId]);

  async function changeOrganization(event) {
    const id = event.target.value;

    setOrganizationId(id);
    setDiagnostics([]);
    setSourceDiagnosticId("");
    localStorage.setItem(`unite360_ketha_org_${userId}`, id);
    setError("");
    setMessage("");

    try {
      await Promise.all([loadRecords(id), loadDiagnostics(id)]);
    } catch (err) {
      setError(err.message);
    }
  }

  function changePhase(phase) {
    setSelectedPhase(phase.id);
    setForm(prev => ({
      ...prev,
      record_type: phase.types[0]
    }));
    setError("");
    setMessage("");
  }

  async function submitRecord(event) {
    event.preventDefault();

    if (selectedPhase === "DECIDER" && !sourceDiagnosticId) {
      setError("Sélectionnez le diagnostic partagé auquel cette décision se rapporte.");
      return;
    }

    if (selectedPhase === "DECIDER" && form.confidentiality !== "organization") {
      setError("Une décision liée à un diagnostic doit être partagée avec l'organisation.");
      return;
    }

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/intelligence", {
        method: "POST",
        headers,
        body: JSON.stringify({
          organizationId,
          ...form,
          entity_type: "organization",
          entity_id: organizationId,
          metadata: {
            framework: "KETHA",
            phase: selectedPhase,
            ...(selectedPhase === "DECIDER"
              ? { source_diagnostic_id: sourceDiagnosticId }
              : {}),
            ...(selectedPhase === "EVALUER" ? { evaluation } : {})
          }
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Impossible d'enregistrer.");
      }

      setForm(initialForm);
      if (selectedPhase === "EVALUER") {
        setEvaluation(initialEvaluation);
      }
      setMessage("Enregistrement KETHA créé avec succès.");

      await loadRecords(organizationId);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function runWorkflowAction(record, action) {
    setWorkflowSavingId(record.id);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `/api/intelligence/${encodeURIComponent(record.id)}/workflow`,
        {
          method: "PATCH",
          headers,
          body: JSON.stringify({ organizationId, action })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Action KETHA impossible.");
      }

      setMessage("Action KETHA enregistrée. L'historique a été actualisé.");
      await loadRecords(organizationId);
    } catch (err) {
      setError(err.message);
    } finally {
      setWorkflowSavingId(null);
    }
  }

  const currentPhase = phases.find(p => p.id === selectedPhase);
  const selectedOrganization = organizations.find(
    org => org.id === organizationId
  );
  const currentRole = selectedOrganization?.role;
  const canApproveWorkflow = ["admin", "advisor"].includes(currentRole);

  const kethaRecords = records.filter(record =>
    record.metadata?.framework === "KETHA"
  );

  const phaseRecords = kethaRecords.filter(record =>
    currentPhase?.types.includes(record.record_type)
  );

  if (loading) {
    return <main style={styles.page}>Chargement de KETHA...</main>;
  }

  return (
    <main style={styles.page}>
      <button style={styles.secondary} onClick={onBack}>
        ← Retour à l'accueil
      </button>

      <section style={styles.panel}>
        <p style={{ color: "#8ea2ff", fontWeight: 700, letterSpacing: 2 }}>
          CADRE TRANSVERSAL DE TRANSFORMATION
        </p>

        <h1 style={{ fontSize: 38, marginBottom: 8 }}>KETHA</h1>

        <h2 style={{ fontSize: 19, fontWeight: 500 }}>
          De la connaissance à la prospérité partagée.
        </h2>

        <p style={styles.muted}>
          Observer, comprendre, décider, agir et évaluer pour
          transformer les connaissances en résultats mesurables.
        </p>
      </section>

      <section style={styles.panel}>
        <p style={{ color: "#8ea2ff", fontWeight: 700, letterSpacing: 1.5 }}>
          LES PRINCIPES QUI ORIENTENT KETHA
        </p>

        <h2>Les six fondements</h2>

        <p style={styles.muted}>
          Ces fondements constituent l'orientation philosophique de KETHA.
          Ils guident la transformation des connaissances en valeur et en
          prospérité partagée.
        </p>

        <div style={styles.grid}>
          {foundations.map((foundation, index) => (
            <article key={foundation.title} style={styles.card}>
              <strong style={{ color: "#8ea2ff" }}>
                0{index + 1}
              </strong>

              <h3>{foundation.title}</h3>

              <p style={styles.muted}>
                {foundation.description}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section style={styles.panel}>
        <p style={{
          color: "#8ea2ff",
          fontWeight: 700,
          letterSpacing: 1.5
        }}>
          LES CAPACITÉS QUI NOURRISSENT KETHA
        </p>

        <h2>Les mécanismes de l'intelligence humaine</h2>

        <p style={styles.muted}>
          Ces capacités permettent à l'être humain de percevoir son
          environnement, de conserver ses expériences, d'imaginer
          des possibilités, de communiquer, de raisonner et
          d'apprendre. Elles interagissent et alimentent toutes les
          phases du cycle KETHA.
        </p>

        <div style={styles.grid}>
          {humanMechanisms.map((mechanism, index) => (
            <article key={mechanism.title} style={styles.card}>
              <strong style={{ color: "#8ea2ff" }}>
                0{index + 1}
              </strong>

              <h3>{mechanism.title}</h3>

              <p style={styles.muted}>
                {mechanism.description}
              </p>

              <small style={{ color: "#d6def5", lineHeight: 1.6 }}>
                <strong>Contribution à KETHA :</strong>{" "}
                {mechanism.contribution}
              </small>
            </article>
          ))}
        </div>
      </section>

      <section style={styles.panel}>
        <p style={{color:"#8ea2ff",fontWeight:700,letterSpacing:1.5}}>
          MATRICE D'INTELLIGENCE COLLECTIVE
        </p>

        <h2>L'interaction des capacités humaines dans le cycle KETHA</h2>

        <p style={styles.muted}>
          Les mécanismes humains interagissent et contribuent aux
          différentes phases. Cette matrice présente leurs contributions
          possibles, sans imposer un ordre rigide.
        </p>

        <div style={{overflowX:"auto",width:"100%"}}>
          <table style={{
            width:"100%",
            minWidth:"850px",
            borderCollapse:"collapse",
            textAlign:"left"
          }}>
            <thead>
              <tr>
                {["MÉCANISME","OBSERVER","COMPRENDRE","DÉCIDER","AGIR","ÉVALUER"].map(title => (
                  <th key={title} style={{
                    padding:"12px",
                    color:"#8ea2ff",
                    borderBottom:"1px solid #46516b"
                  }}>
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {intelligenceMatrix.map(row => (
                <tr key={row.mechanism}>
                  <th style={{
                    padding:"12px",
                    color:"#d6def5",
                    borderBottom:"1px solid #303b52",
                    verticalAlign:"top"
                  }}>
                    {row.mechanism}
                  </th>
                  {row.contributions.map((item,index) => (
                    <td key={index} style={{
                      padding:"12px",
                      color:"#d6def5",
                      borderBottom:"1px solid #303b52",
                      verticalAlign:"top",
                      lineHeight:1.5,
                      fontSize:"13px"
                    }}>
                      {item}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p style={{...styles.muted,marginTop:"14px"}}>
          L'intelligence collective se construit par la mise en relation
          des perceptions, expériences, idées, raisonnements, échanges
          et apprentissages des différents acteurs.
        </p>
      </section>


      <section style={styles.panel}>
        <p style={{color:"#8ea2ff",fontWeight:700}}>
          LES MÉCANISMES DE L'INTELLIGENCE COLLECTIVE
        </p>
        <h2>Construire une intelligence commune</h2>
        <p style={styles.muted}>
          Plusieurs acteurs mettent en relation leurs connaissances,
          confrontent leurs points de vue et organisent leurs capacités
          pour comprendre et agir ensemble.
        </p>
        <div style={styles.grid}>
          {collectiveMechanisms.map((item,index) => (
            <article key={item.title} style={styles.card}>
              <strong style={{color:"#8ea2ff"}}>0{index+1}</strong>
              <h3>{item.title}</h3>
              <p style={styles.muted}>{item.description}</p>
              <small style={{color:"#d6def5",lineHeight:1.6}}>
                <strong>Fonction :</strong> {item.function}
              </small>
            </article>
          ))}
        </div>
        <p style={styles.muted}>
          Ces mécanismes peuvent se chevaucher et se renforcer
          mutuellement. Ils ne constituent pas une succession rigide.
        </p>
      </section>


      <section style={styles.panel}>
        <p style={{color:"#8ea2ff",fontWeight:700,letterSpacing:1.5}}>
          DE L'INTELLIGENCE À LA PROSPÉRITÉ PARTAGÉE
        </p>

        <h2>Le modèle de transformation de la valeur</h2>

        <p style={styles.muted}>
          L'intelligence prend une dimension opérationnelle lorsqu'elle
          permet de transformer les connaissances en décisions, les
          décisions en actions et les actions en valeur utile et partagée.
        </p>

        <div style={styles.grid}>
          {valueTransformation.map((item,index) => (
            <article key={item.title} style={styles.card}>
              <strong style={{color:"#8ea2ff"}}>
                ÉTAPE 0{index+1}
              </strong>
              <h3>{item.title}</h3>
              <p style={styles.muted}>{item.description}</p>
              <small style={{color:"#d6def5",lineHeight:1.6}}>
                <strong>Résultat attendu :</strong>{" "}
                {item.result}
              </small>
              {index < valueTransformation.length - 1 && (
                <p style={{color:"#8ea2ff",fontWeight:700}}>
                  ↓ Étape suivante
                </p>
              )}
            </article>
          ))}
        </div>

        <div style={{...styles.card,marginTop:"16px"}}>
          <h3>Les dimensions de la valeur créée</h3>
          <p style={styles.muted}>
            <strong>Économique :</strong> revenus, productivité,
            emplois et viabilité.
          </p>
          <p style={styles.muted}>
            <strong>Sociale :</strong> inclusion, compétences,
            conditions de vie et bénéfices collectifs.
          </p>
          <p style={styles.muted}>
            <strong>Environnementale :</strong> préservation des
            ressources et réduction des impacts négatifs.
          </p>
          <p style={styles.muted}>
            La durabilité des résultats et la répartition des
            bénéfices entre les acteurs doivent également être évaluées.
          </p>
        </div>

        <p style={{...styles.muted,marginTop:"14px"}}>
          L'apprentissage nourrit un nouveau cycle : les résultats
          observés enrichissent les connaissances et améliorent
          les décisions futures.
        </p>
      </section>

      {error && (
        <div style={{ ...styles.panel, color: "#ffb5bd" }}>
          {error}
        </div>
      )}

      {message && (
        <div style={{ ...styles.panel, color: "#9be3bf" }}>
          {message}
        </div>
      )}

      <section style={styles.panel}>
        <h2>Organisation de travail</h2>

        {organizations.length === 0 ? (
          <p style={styles.muted}>
            Aucune adhésion active n'est associée à votre compte.
            Vous devez rejoindre une organisation pour utiliser KETHA.
          </p>
        ) : (
          <select
            value={organizationId}
            onChange={changeOrganization}
            style={styles.input}
          >
            {organizations.map(org => (
              <option key={org.id} value={org.id}>
                {org.name} — {org.role}
              </option>
            ))}
          </select>
        )}
      </section>

      {organizationId && (
        <>
          <section style={styles.panel}>
            <h2>Le cycle opérationnel KETHA</h2>

            <div style={styles.grid}>
              {phases.map((phase, index) => (
                <button
                  key={phase.id}
                  onClick={() => changePhase(phase)}
                  style={{
                    ...styles.card,
                    textAlign: "left",
                    cursor: "pointer",
                    borderColor:
                      selectedPhase === phase.id ? "#8ea2ff" : "#34415f"
                  }}
                >
                  <strong style={{ color: "#8ea2ff" }}>
                    0{index + 1}
                  </strong>

                  <h3>{phase.title}</h3>

                  <small style={styles.muted}>
                    {phase.description}
                  </small>

                  <div style={{
                    marginTop: 12,
                    padding: 9,
                    borderRadius: 8,
                    background: "#0b1020"
                  }}>
                    <small style={{ color: "#8ea2ff" }}>
                      DIMENSIONS COGNITIVES
                    </small>
                    <p style={{ marginBottom: 0, fontSize: 13 }}>
                      {phase.cognitiveSteps.join(" → ")}
                    </p>
                  </div>

                  <p>
                    {kethaRecords.filter(r =>
                      phase.types.includes(r.record_type)
                    ).length} enregistrement(s)
                  </p>
                </button>
              ))}
            </div>
          </section>

          <section style={styles.panel}>
            <h2>{currentPhase?.title}</h2>
            <p style={styles.muted}>{currentPhase?.description}</p>

            <form onSubmit={submitRecord}>
              <label>
                Type d'enregistrement
                <select
                  style={styles.input}
                  value={form.record_type}
                  onChange={e =>
                    setForm({ ...form, record_type: e.target.value })
                  }
                >
                  {currentPhase?.types.map(type => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
              </label>

              {selectedPhase === "DECIDER" && (
                <label>
                  Diagnostic PME concerné (obligatoire)
                  <select
                    style={styles.input}
                    value={sourceDiagnosticId}
                    onChange={e => setSourceDiagnosticId(e.target.value)}
                    required
                  >
                    <option value="">Choisir un diagnostic partagé</option>
                    {diagnostics.map(diagnostic => (
                      <option key={diagnostic.id} value={diagnostic.id}>
                        {diagnostic.title}
                      </option>
                    ))}
                  </select>
                  <small style={styles.muted}>
                    Seuls les diagnostics partagés avec cette organisation sont proposés.
                    La décision devra ensuite être approuvée par un administrateur ou un conseiller.
                    {diagnostics.length === 0
                      ? " Aucun diagnostic partagé accessible actuellement."
                      : ""}
                  </small>
                </label>
              )}

              <label>
                Titre
                <input
                  style={styles.input}
                  value={form.title}
                  maxLength={200}
                  onChange={e =>
                    setForm({ ...form, title: e.target.value })
                  }
                  required
                />
              </label>

              <label>
                Description / contenu
                <textarea
                  style={{
                    ...styles.input,
                    minHeight: 120,
                    resize: "vertical"
                  }}
                  value={form.content}
                  maxLength={20000}
                  onChange={e =>
                    setForm({ ...form, content: e.target.value })
                  }
                  required
                />
              </label>

              {selectedPhase === "EVALUER" && (
                <section style={{
                  ...styles.card,
                  marginBottom: 18,
                  textAlign: "left"
                }}>
                  <h3>Fiche d'évaluation</h3>
                  <p style={styles.muted}>
                    Documentez la situation initiale, l'objectif,
                    les résultats observés et la valeur créée.
                    Les informations déclarées ne sont pas automatiquement
                    considérées comme vérifiées.
                  </p>

                  {evaluationFields.map(field => (
                    <label key={field.key}>
                      {field.label}
                      {field.singleLine ? (
                        <input
                          style={styles.input}
                          value={evaluation[field.key]}
                          maxLength={500}
                          onChange={e =>
                            setEvaluation({
                              ...evaluation,
                              [field.key]: e.target.value
                            })
                          }
                          required={Boolean(field.required)}
                        />
                      ) : (
                        <textarea
                          style={{
                            ...styles.input,
                            minHeight: 75,
                            resize: "vertical"
                          }}
                          value={evaluation[field.key]}
                          maxLength={5000}
                          onChange={e =>
                            setEvaluation({
                              ...evaluation,
                              [field.key]: e.target.value
                            })
                          }
                          required={Boolean(field.required)}
                        />
                      )}
                    </label>
                  ))}
                </section>
              )}

              <label>
                Source (facultatif)
                <input
                  style={styles.input}
                  value={form.source}
                  maxLength={1000}
                  onChange={e =>
                    setForm({ ...form, source: e.target.value })
                  }
                />
              </label>

              <label>
                Confidentialité
                <select
                  style={styles.input}
                  value={form.confidentiality}
                  onChange={e =>
                    setForm({ ...form, confidentiality: e.target.value })
                  }
                >
                  <option value="organization">Organisation</option>
                  <option value="private">Privé — auteur uniquement</option>
                </select>
              </label>

              <button
                type="submit"
                disabled={saving || (selectedPhase === "DECIDER" && (
                  !sourceDiagnosticId || form.confidentiality !== "organization"
                ))}
                style={{
                  ...styles.button,
                  marginTop: 5,
                  opacity: saving ? 0.6 : 1
                }}
              >
                {saving
                  ? "Enregistrement..."
                  : "Enregistrer dans INTELLIGENCE CORE"}
              </button>
            </form>
          </section>

          <section style={styles.panel}>
            <h2>Historique — {currentPhase?.title}</h2>

            {phaseRecords.length === 0 ? (
              <p style={styles.muted}>
                Aucun enregistrement dans cette étape.
              </p>
            ) : (
              phaseRecords.map(record => (
                <article
                  key={record.id}
                  style={{ ...styles.card, marginBottom: 12 }}
                >
                  <small style={{ color: "#8ea2ff" }}>
                    {record.record_type} · {record.confidentiality}
                  </small>

                  <h3>{record.title}</h3>

                  <p style={{
                    ...styles.muted,
                    whiteSpace: "pre-wrap"
                  }}>
                    {record.content}
                  </p>

                  {record.metadata?.evaluation && (
                    <section style={{
                      ...styles.card,
                      marginTop: 12,
                      padding: 14,
                      textAlign: "left"
                    }}>
                      <h4 style={{ color: "#8ea2ff", marginTop: 0 }}>
                        ÉVALUATION DES RÉSULTATS
                      </h4>

                      {(() => {
                        const evaluation = record.metadata.evaluation;

                        const fields = [
                          ["Indicateur", evaluation.indicator],
                          ["Unité", evaluation.unit],
                          ["Preuve", evaluation.evidence],
                          ["Valeur créée", evaluation.valueCreated],
                          ["Bénéficiaires", evaluation.beneficiaries],
                          ["Durabilité", evaluation.sustainability]
                        ];

                        const comparisons = [
                          ["Situation initiale", evaluation.baseline],
                          ["Objectif visé", evaluation.target],
                          ["Résultat observé", evaluation.observedResult]
                        ];

                        return (
                          <>
                            <div style={styles.grid}>
                              {fields.filter(([, value]) => value?.trim()).map(
                                ([label, value]) => (
                                  <div key={label}>
                                    <small style={styles.muted}>{label}</small>
                                    <p style={{ whiteSpace: "pre-wrap" }}>
                                      {value}
                                    </p>
                                  </div>
                                )
                              )}
                            </div>

                            <h4>Comparaison des résultats</h4>

                            <div style={styles.grid}>
                              {comparisons.filter(([, value]) => value?.trim()).map(
                                ([label, value]) => (
                                  <div key={label} style={{
                                    padding: 10,
                                    borderRadius: 8,
                                    background: "#0b1020"
                                  }}>
                                    <small style={styles.muted}>{label}</small>
                                    <p style={{ whiteSpace: "pre-wrap" }}>
                                      {value}
                                    </p>
                                  </div>
                                )
                              )}
                            </div>
                          </>
                        );
                      })()}
                    </section>
                  )}

                  <small style={styles.muted}>
                    Vérification : {record.verification_status}
                  </small>

                  {record.confidentiality === "organization" && (
                    <section style={{
                      ...styles.card,
                      marginTop: 12,
                      padding: 12,
                      textAlign: "left"
                    }}>
                      <h4 style={{ marginTop: 0, color: "#8ea2ff" }}>
                        VALIDATION HUMAINE KETHA
                      </h4>

                      {record.record_type === "DECISION" && (
                        <>
                          <p style={styles.muted}>
                            Statut : {record.metadata?.workflow?.decision_status || "En attente d'approbation"}
                            {record.metadata?.workflow?.sensitive ? " · Décision stratégique" : ""}
                          </p>

                          {currentRole === "admin" &&
                            !record.metadata?.workflow?.sensitive &&
                            record.metadata?.workflow?.decision_status !== "approved" && (
                              <button
                                type="button"
                                style={styles.secondary}
                                disabled={workflowSavingId === record.id}
                                onClick={() => runWorkflowAction(record, "mark_sensitive")}
                              >
                                Classer comme stratégique
                              </button>
                            )}

                          {canApproveWorkflow &&
                            record.metadata?.workflow?.decision_status !== "approved" &&
                            (!record.metadata?.workflow?.sensitive || currentRole === "admin") && (
                              <button
                                type="button"
                                style={styles.button}
                                disabled={workflowSavingId === record.id}
                                onClick={() => runWorkflowAction(record, "approve_decision")}
                              >
                                Approuver la décision
                              </button>
                            )}
                        </>
                      )}

                      {["PREUVE", "RESULTAT"].includes(record.record_type) && (
                        <>
                          {canApproveWorkflow &&
                            !["verified", "disputed"].includes(record.verification_status) && (
                              <button
                                type="button"
                                style={styles.button}
                                disabled={workflowSavingId === record.id}
                                onClick={() => runWorkflowAction(record, "verify")}
                              >
                                Vérifier
                              </button>
                            )}

                          {canApproveWorkflow &&
                            record.verification_status !== "disputed" && (
                              <button
                                type="button"
                                style={styles.secondary}
                                disabled={workflowSavingId === record.id}
                                onClick={() => runWorkflowAction(record, "dispute")}
                              >
                                Contester
                              </button>
                            )}
                        </>
                      )}

                      {record.record_type === "LECON" && (
                        <>
                          <p style={styles.muted}>
                            Capitalisation : {record.metadata?.workflow?.capitalization_status || "Non demandée"}
                          </p>

                          {(String(record.author_id) === String(userId) || canApproveWorkflow) &&
                            record.metadata?.workflow?.capitalization_status !== "approved" && (
                              <button
                                type="button"
                                style={styles.secondary}
                                disabled={workflowSavingId === record.id}
                                onClick={() => runWorkflowAction(record, "request_capitalization")}
                              >
                                Demander la capitalisation
                              </button>
                            )}

                          {canApproveWorkflow &&
                            record.metadata?.workflow?.capitalization_status === "pending" && (
                              <button
                                type="button"
                                style={styles.button}
                                disabled={workflowSavingId === record.id}
                                onClick={() => runWorkflowAction(record, "approve_capitalization")}
                              >
                                Approuver la capitalisation
                              </button>
                            )}
                        </>
                      )}

                      {workflowSavingId === record.id && (
                        <p style={styles.muted}>Traitement en cours...</p>
                      )}
                    </section>
                  )}
                </article>
              ))
            )}
          </section>
        </>
      )}
    </main>
  );
}
