const base = "http://localhost:5001";

const pmes = [
  { name: "PME Pilote 01", sector: "Commerce général" },
  { name: "PME Pilote 02", sector: "Agroalimentaire" },
  { name: "PME Pilote 03", sector: "Transport" },
  { name: "PME Pilote 04", sector: "Construction" },
  { name: "PME Pilote 05", sector: "Services" },
  { name: "PME Pilote 06", sector: "Agriculture" }
];

const { LOGIN_EMAIL: email, LOGIN_PASSWORD: password } = process.env;

if (!email || !password) throw new Error("Identifiants manquants.");

const login = await fetch(`${base}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email, password })
});

const auth = await login.json();
if (!login.ok || !auth.token) {
  throw new Error(auth.error || "Connexion impossible.");
}

const headers = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${auth.token}`
};

const check = await fetch(`${base}/api/pme`, { headers });
const existing = await check.json();

if (!check.ok || existing.total !== 0) {
  throw new Error("Liste non vide ou vérification impossible.");
}

for (const pme of pmes) {
  const response = await fetch(`${base}/api/pme`, {
    method: "POST",
    headers,
    body: JSON.stringify(pme)
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(`${pme.name} : ${result.error || "Échec"}`);
  }

  console.log("Créée :", result.pme.name, "-", result.pme.sector);
}

console.log("\nSix PME de démonstration créées.");
