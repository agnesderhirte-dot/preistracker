// Schickt eine Nachricht an den ntfy-Kanal (Vercel-Variable NTFY_TOPIC).
// Zugelassen ist nur der GitHub-Workflow dieses Repos auf main, geprueft ueber
// das kurzlebige, von GitHub signierte OIDC-Token. Es gibt also kein Passwort zu verwalten.
const crypto = require("node:crypto");
const ISS = "https://token.actions.githubusercontent.com";
const lesen = t => JSON.parse(Buffer.from(t, "base64url").toString("utf8"));

function anspruchOk(c, jetzt = Date.now() / 1000) {
  return c.iss === ISS && c.aud === "bambu-filament-preise" &&
    c.repository === "agnesderhirte-dot/preistracker" && c.ref === "refs/heads/main" &&
    c.exp > jetzt - 30 && (c.nbf || 0) < jetzt + 60;
}

function signaturOk(token, keys) {
  const [k, p, s] = token.split(".");
  const kopf = lesen(k);
  const jwk = keys.find(x => x.kid === kopf.kid);
  if (kopf.alg !== "RS256" || !jwk) return false;
  return crypto.verify("RSA-SHA256", Buffer.from(k + "." + p),
    crypto.createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(s, "base64url"));
}

async function erlaubt(token) {
  try {
    if (!anspruchOk(lesen(token.split(".")[1]))) return false;
    const r = await fetch(ISS + "/.well-known/jwks", { signal: AbortSignal.timeout(10000) });
    return signaturOk(token, (await r.json()).keys);
  } catch (e) { return false; }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ fehler: "nur POST" });
  const token = (req.headers.authorization || "").replace(/^Bearer /, "");
  if (!(await erlaubt(token))) return res.status(401).json({ fehler: "nicht erlaubt" });
  if (!process.env.NTFY_TOPIC) return res.status(500).json({ fehler: "NTFY_TOPIC fehlt" });
  const { title, message, priority, tags, click } = req.body || {};
  const r = await fetch("https://ntfy.sh/", {
    method: "POST", signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ topic: process.env.NTFY_TOPIC, title, message, priority, tags, click }),
  });
  const a = await r.json().catch(() => ({}));
  res.status(r.ok && a.id ? 200 : 502).json({ ok: r.ok && !!a.id, ntfy: r.status });
};
module.exports.anspruchOk = anspruchOk;
module.exports.signaturOk = signaturOk;
