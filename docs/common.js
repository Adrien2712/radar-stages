/* Shared by index.html and offre.html */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const TODAY = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; })();
const toDate = s => s ? new Date(s.length === 10 ? s + "T00:00:00" : s) : null;
const daysFrom = s => s ? Math.round((toDate(s.slice(0, 10)) - TODAY) / 864e5) : null;  // future = positive
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const fmt = (s, year) => { if (!s) return ""; const d = toDate(s.slice(0, 10)); return `${d.getDate()} ${MOIS[d.getMonth()]}${year ? " " + d.getFullYear() : ""}`; };
const hhmm = d => `${String(d.getHours()).padStart(2, "0")}h${String(d.getMinutes()).padStart(2, "0")}`;
const ago = iso => {
  const m = Math.round((Date.now() - new Date(iso)) / 6e4);
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `il y a ${h} h` : `il y a ${Math.floor(h / 24)} j`;
};
const seenAt = j => (!j.seed && j.first_seen) ? j.first_seen : (j.published || "");
function whenLabel(j) {  // when the radar spotted it (precise), or the publication date
  if (!j.seed && j.first_seen) {
    const d = new Date(j.first_seen), days = Math.floor((TODAY - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
    return days <= 0 ? hhmm(d) : days === 1 ? "hier" : days < 7 ? `il y a ${days} j` : fmt(j.first_seen);
  }
  return j.published ? fmt(j.published) : "—";
}
const sortNew = (a, b) => seenAt(b).localeCompare(seenAt(a)) || (b.score || 0) - (a.score || 0);
const isNew = j => !j.seed && j.first_seen && Date.now() - new Date(j.first_seen) < 24 * 36e5;
const ELIG = {eligible: "Éligible", check: "À vérifier", no: "Non éligible"};
const eligOf = j => (j.elig || {}).status || "check";
const DOMAIN_LABEL = {"IB": "Investment Banking", "M&A": "M&A", "PE": "Private Equity"};

function initials(name) {  // "Crédit Agricole CIB" → "CA", "Lazard" → "LA"
  const w = String(name || "?").replace(/\(.*?\)/g, "").replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/)
    .filter(x => x && !/^(the|de|du|des|la|le|and|et|group|groupe|partners|capital|&)$/i.test(x));
  if (!w.length) return "?";
  return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase();
}
const logo = name => `<span class="logo" aria-hidden="true">${esc(initials(name))}</span>`;

function offerRow(j, opts = {}) {
  const meta = [j.location || j.country, j.domain ? (j.sub ? `${DOMAIN_LABEL[j.domain]} · ${j.sub}` : DOMAIN_LABEL[j.domain]) : j.team, j.cycle]
    .filter(Boolean).join(" · ");
  return `<a class="row" href="offre.html?id=${encodeURIComponent(j.id)}">
    ${logo(j.company)}
    <span><span class="firm">${isFav(j) ? '<span class="star" title="Favori">★</span>' : ""}${esc(j.company)}</span>${isNew(j) ? '<span class="new">nouveau</span>' : ""}${opts.tag !== false && isFollowed(j.company) && !isFav(j) ? '<span class="tag">suivie</span>' : ""}
      <span class="t">${esc(j.title)}</span>${opts.meta === false ? "" : `<span class="meta">${esc(meta)}</span>`}</span>
    <span class="right"><span class="el ${eligOf(j)}">${ELIG[eligOf(j)]}</span>
      <span class="when">${whenLabel(j)}</span></span>
  </a>`;
}

let DATA = null, AUTRES = null;
async function loadData() {
  DATA = await (await fetch("jobs.json?" + Date.now())).json();
  return DATA;
}
async function loadAutres() {
  if (!AUTRES) AUTRES = (await (await fetch("autres.json?" + Date.now())).json()).jobs || [];
  return AUTRES;
}

/* last scan time, from GitHub itself (falls back on the data's own timestamp) */
async function lastScan() {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/), repo = location.pathname.split("/")[1];
  if (m && repo) {
    try {
      const r = await fetch(`https://api.github.com/repos/${m[1]}/${repo}/actions/workflows/radar.yml/runs?per_page=1&status=completed`);
      const run = ((await r.json()).workflow_runs || [])[0];
      if (run) return new Date(run.updated_at);
    } catch (e) {}
  }
  return DATA && DATA.updated ? new Date(DATA.updated) : null;
}
async function showLive() {
  const d = await lastScan();
  if (!d || !$("live")) return;
  const late = (Date.now() - d) / 6e4 > 45;
  $("live").innerHTML = `<span class="dot ${late ? "late" : ""}"></span><span class="t">dernier scan </span>${hhmm(d)}<span class="ago"> · ${ago(d)}</span>`;
}

/* ============================================================ storage: Supabase when set up, else this browser */
let SB = null, USER = null;
const local = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const Store = {
  synced: () => !!(SB && USER),
  async contacts() {
    if (this.synced()) { const {data, error} = await SB.from("contacts").select("*").order("name"); if (error) throw error; return data; }
    return local.get("radar-contacts", []);
  },
  async saveContact(c) {
    c.updated_at = new Date().toISOString();
    if (this.synced()) {
      const row = {...c}; if (!row.id) delete row.id;
      const {data, error} = await SB.from("contacts").upsert(row).select().single(); if (error) throw error; return data;
    }
    const all = local.get("radar-contacts", []);
    if (!c.id) c.id = "c" + Date.now().toString(36);
    local.set("radar-contacts", [...all.filter(x => x.id !== c.id), c]); return c;
  },
  async deleteContact(id) {
    if (this.synced()) { await SB.from("contacts").delete().eq("id", id); return; }
    local.set("radar-contacts", local.get("radar-contacts", []).filter(x => x.id !== id));
  },
  async notebook() {
    if (this.synced()) { const {data} = await SB.from("notebook").select("*").maybeSingle(); return parseNote(data ? data.content : ""); }
    return parseNote(local.get("radar-notebook", ""));
  },
  async saveNotebook(note) {
    const text = JSON.stringify({v: 2, springs: note.springs || "", stages: note.stages || ""});
    if (this.synced()) { const {error} = await SB.from("notebook").upsert({user_id: USER.id, content: text, updated_at: new Date().toISOString()}); if (error) throw error; return; }
    local.set("radar-notebook", text);
  },
  async prefs() {
    if (this.synced()) { const {data} = await SB.from("prefs").select("*").maybeSingle(); return data ? data.data || {} : {}; }
    return local.get("radar-prefs", {});
  },
  async savePrefs(p) {
    if (this.synced()) { const {error} = await SB.from("prefs").upsert({user_id: USER.id, data: p}); if (error) throw error; return; }
    local.set("radar-prefs", p);
  }
};
let CONTACTS = [], NOTE = {springs: "", stages: ""}, PREFS = {};
function parseNote(t) {  // {"v":2,"springs":…,"stages":…} — older plain text becomes "Candidatures"
  if (typeof t === "string" && t.startsWith('{"v":2')) { try { const o = JSON.parse(t); return {springs: o.springs || "", stages: o.stages || ""}; } catch (e) {} }
  return {springs: "", stages: t || ""};
}
async function initStore() {
  const cfg = (DATA && DATA.supabase) || {};
  if (cfg.url && cfg.anon_key && window.supabase) {
    SB = SB || window.supabase.createClient(cfg.url, cfg.anon_key);
    const {data} = await SB.auth.getSession();
    USER = data.session ? data.session.user : null;
  }
  try { [CONTACTS, NOTE, PREFS] = await Promise.all([Store.contacts(), Store.notebook(), Store.prefs()]); } catch (e) { console.error(e); }
  PREFS = PREFS || {};
  if (!PREFS.followSeeded) {  // the big names are followed from the start (unfollow any of them on its page)
    const now = new Date().toISOString(), firms = (DATA && DATA.firms) || null;
    const seed = DEFAULT_FOLLOW.filter(n => !firms || firms[n]);
    PREFS = {...PREFS, followSeeded: now, follow: {...Object.fromEntries(seed.map(n => [n, now])), ...(PREFS.follow || {})}};
    try { await Store.savePrefs(PREFS); } catch (e) { console.error(e); }
  }
}
const DEFAULT_FOLLOW = ["J.P. Morgan", "Goldman Sachs", "Morgan Stanley", "Bank of America", "Citi", "Barclays", "Deutsche Bank",
  "BNP Paribas", "Crédit Agricole CIB", "Société Générale", "Natixis CIB",
  "Lazard", "Rothschild & Co", "Evercore", "Centerview Partners", "PJT Partners", "Perella Weinberg Partners", "Messier & Associés",
  "Ardian", "KKR", "Blackstone", "Apollo", "Eurazeo", "PAI Partners"];
function loginBox() {
  if (!SB) return `<div class="notice">Pour l'instant, tout est enregistré <b>dans ce navigateur</b>.</div>`;
  if (USER) return `<div class="notice"><span class="live" style="margin:0"><span class="dot"></span>synchronisé</span><span>Connecté (${esc(USER.email)}) : tes données sont privées et synchronisées entre tes appareils.</span><span class="spacer"></span><a class="link" data-logout>Se déconnecter</a></div>`;
  return `<div class="notice"><span>Connecte-toi pour retrouver tes données (privées) sur tous tes appareils.</span>
    <form id="login"><input class="field" name="email" type="email" placeholder="E-mail" required autocomplete="username">
    <input class="field" name="pw" type="password" placeholder="Mot de passe" required autocomplete="current-password">
    <button class="btn small">Se connecter</button><span class="sub" id="loginmsg"></span></form></div>`;
}
async function logout() {
  // "local": forget the session on this browser without asking the server first. The default ("global") asks
  // Supabase, and if that call fails the session is kept, so the page reloads still connected.
  try { await SB.auth.signOut({scope: "local"}); } catch (e) { console.error(e); }
  try { Object.keys(localStorage).filter(k => /^sb-.*-auth-token/.test(k)).forEach(k => localStorage.removeItem(k)); } catch (e) {}
  USER = null;
}
function accountHTML() {
  if (!SB) return "";
  return USER ? `<button class="acct" data-logout title="${esc(USER.email)}"><span class="dot"></span>Connecté · <u>Se déconnecter</u></button>`
    : `<button class="acct off" data-go="suivi">Se connecter</button>`;
}
async function savePrefs() { try { await Store.savePrefs(PREFS); } catch (e) { console.error(e); alert("Impossible d'enregistrer : " + e.message); } }

/* ============================================================ favourites, followed firms, hidden offers, tracked applications */
const isFav = j => !!(PREFS.fav || {})[j.id];
const isFollowed = name => !!(PREFS.follow || {})[name];
const isHidden = j => !!((PREFS.hiddenJobs || {})[j.id] || (PREFS.hiddenFirms || {})[j.company]);
function flip(key, k, on, val) {  // PREFS[key][k] = val (or removed), then save
  const m = {...(PREFS[key] || {})};
  if (on) m[k] = val || new Date().toISOString(); else delete m[k];
  PREFS = {...PREFS, [key]: m};
  return savePrefs();
}
const APP_STATUSES = ["À postuler", "Postulé", "Test", "Entretien", "Offre", "Refus"];
const appOf = j => (PREFS.apps || {})[j.id];
function trackJob(j, status) {
  const old = appOf(j) || {};
  return flip("apps", j.id, true, {...old, company: j.company, title: j.title, url: j.url, domain: j.domain || "", status,
    added: old.added || todayISO(), applied: status === "Postulé" ? (old.applied || todayISO()) : (old.applied || "")});
}
const todayISO = () => new Date().toISOString().slice(0, 10);

/* ============================================================ firm pages and outside links */
const cleanName = n => String(n || "").replace(/\s*\(.*?\)\s*/g, " ").trim();
const firmPage = n => `boite.html?n=${encodeURIComponent(n)}`;
const firmInfo = n => ((DATA && DATA.firms) || {})[n] || {};
const alumniSearch = n => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(cleanName(n) + " EDHEC")}`;
const linkedinJobs = n => `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(cleanName(n) + " intern")}`;
const linkedinCompany = n => `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(cleanName(n))}`;
const glassdoorSearch = n => `https://www.glassdoor.fr/Search/results.htm?keyword=${encodeURIComponent(cleanName(n))}`;
const dealsNews = n => `https://www.google.com/search?tbm=nws&q=${encodeURIComponent(`"${cleanName(n)}" (deal OR acquisition OR LBO OR "conseil")`)}`;

/* the trade a firm or an offer belongs to, for messages and interview prep */
function tradeOf(j) {
  const sub = j.sub || "", dom = j.domain || "";
  if (/Private Debt/.test(sub)) return "debt";
  if (/LevFin|Restructuring/.test(sub)) return "debt";
  if (dom === "PE") return "pe";
  if (dom === "M&A" || dom === "IB") return "ma";
  const c = firmInfo(j.company).category || j.category || "";
  if (/Private Equity|Infra|Investisseur/.test(c)) return "pe";
  if (/Dette/.test(c)) return "debt";
  return "ma";
}
function tradeLabel(j, lang) {
  const sub = j.sub || "";
  if (/LevFin/.test(sub)) return "Leveraged Finance";
  if (/Restructuring/.test(sub)) return "Restructuring";
  if (/Private Debt/.test(sub)) return lang === "en" ? "Private Debt" : "dette privée";
  if (/ECM|DCM/.test(sub)) return lang === "en" ? "Capital Markets" : "marchés de capitaux";
  const c = firmInfo(j.company).category || j.category || "";
  if (j.domain === "PE" || (!j.domain && /Private Equity/.test(c))) return "Private Equity";
  if (!j.domain && /Infra/.test(c)) return lang === "en" ? "Infrastructure investing" : "investissement en infrastructures";
  if (!j.domain && /Dette/.test(c)) return lang === "en" ? "Private Debt" : "dette privée";
  if (!j.domain && /Transaction/.test(c)) return "Transaction Services";
  if (j.domain === "IB") return "Investment Banking";
  return "M&A";
}

/* ============================================================ messages ready to copy */
function dispo(lang) {
  const p = (DATA && DATA.profile) || {}, f = p.available_from || "2027-06", t = p.available_to || "2028-08";
  const M = lang === "en" ? ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    : ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const m = s => `${M[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}`;
  return lang === "en" ? `${m(f)} – ${m(t)}` : `${m(f)} – ${m(t)}`;
}
function messages(j, lang) {
  const C = cleanName(j.company), D = tradeLabel(j, lang), T = j.title || "", d = dispo(lang);
  if (lang === "en") return [
    ["LinkedIn invitation to an alum", "300 characters max", true,
`Hi [First name], I'm a Master in Finance student at EDHEC and I'm very interested in ${D} at ${C}. Your background really caught my attention: would you have 15 minutes for a quick chat in the coming weeks? Many thanks, Adrien`],
    ["Message once they accept", "", false,
`Hi [First name],

Thank you for accepting my invitation. I'm a first-year Master in Finance student at EDHEC, preparing a gap year (${d}) that I would like to dedicate to ${D}.

${C} is one of the firms that appeal to me most, especially [a recent deal / the team / the sectors you cover]. I would love to hear about your day-to-day at ${C}, what makes the difference in the recruiting process, and how best to prepare an application.

Would you be available for a 15–20 minute call, at whatever time suits you best?

Best regards,
Adrien [Last name]
[Phone] · [LinkedIn]`],
    ["Follow-up", "no answer after 7 to 10 days", false,
`Hi [First name],

I'm following up on my message from [date]. I know your days are busy: even a 10-minute chat in a few weeks would be very helpful for me to better understand the job at ${C}.

Thank you again for your time,
Adrien`],
    ["Thank-you after a call or an interview", "send it the same day", false,
`Hi [First name],

Thank you very much for the time you gave me [today]. Your advice on [specific point] was really helpful, and our conversation strengthened my wish to join ${C}${T ? ` as ${T}` : ""}.

I'll keep you posted on my application.

Best regards,
Adrien`],
    ["Spontaneous application", "gap-year internship", false,
`Subject: Spontaneous application – ${D} internship – ${d}

Dear Sir or Madam,

I am a Master in Finance student at EDHEC Business School, looking for a 6-month ${D} internship as part of my gap year, starting [month 2027].

${C} particularly appeals to me because of [its positioning / a recent deal / its culture]. Fluent in French, English and Spanish, [your strengths: modelling, previous experience…], I would be delighted to contribute to your deal teams.

Please find my CV attached. I would welcome the opportunity to discuss my application with you.

Yours faithfully,
Adrien [Last name]`]];
  const deD = /^[aeiouyéèh]/i.test(D) ? "d'" + D : "de " + D;
  return [
    ["Invitation LinkedIn à un alumni", "300 caractères maximum", true,
`Bonjour [Prénom], je suis étudiant à l'EDHEC (Master in Finance) et je m'intéresse de près aux métiers ${deD} chez ${C}. Votre parcours m'a beaucoup intéressé : auriez-vous 15 minutes pour un court échange ? Merci d'avance, Adrien`],
    ["Message après acceptation", "", false,
`Bonjour [Prénom],

Merci d'avoir accepté mon invitation. Je suis en M1 à l'EDHEC (Master in Finance) et je prépare mon année de césure (${d}), que je souhaite consacrer à des stages en ${D}.

${C} fait partie des maisons qui m'attirent le plus, notamment pour [un deal récent / l'équipe / les secteurs couverts]. J'aimerais beaucoup avoir votre regard sur votre quotidien chez ${C}, sur ce qui fait la différence dans le processus de recrutement et sur la meilleure façon de préparer une candidature.

Seriez-vous disponible pour un appel de 15 à 20 minutes, à l'horaire qui vous arrange ?

Bien à vous,
Adrien [Nom]
[Téléphone] · [LinkedIn]`],
    ["Relance", "sans réponse après 7 à 10 jours", false,
`Bonjour [Prénom],

Je me permets de revenir vers vous au sujet de mon message du [date]. Je sais que vos journées sont chargées : un échange de 10 minutes, même dans quelques semaines, me serait déjà très utile pour mieux comprendre le métier chez ${C}.

Merci encore pour votre temps,
Adrien`],
    ["Remerciement après un appel ou un entretien", "à envoyer le jour même", false,
`Bonjour [Prénom],

Merci beaucoup pour le temps que vous m'avez accordé [aujourd'hui]. Vos conseils sur [point précis] m'ont été très utiles, et notre échange a renforcé mon envie de rejoindre ${C}${T ? ` sur le poste « ${T} »` : ""}.

Je vous tiendrai au courant de la suite de ma candidature.

Bien à vous,
Adrien`],
    ["Candidature spontanée", "stage de césure", false,
`Objet : Candidature spontanée – stage ${D} – ${d}

Madame, Monsieur,

Étudiant à l'EDHEC Business School (Master in Finance), je recherche un stage de 6 mois en ${D} dans le cadre de mon année de césure, à partir de [mois 2027].

${C} m'attire particulièrement pour [son positionnement / un deal récent / sa culture]. Trilingue (français, anglais, espagnol) et [tes atouts : modélisation, expériences…], je serais ravi de contribuer au travail de vos équipes.

Vous trouverez mon CV en pièce jointe. Je serais heureux d'en échanger avec vous lors d'un entretien.

Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.

Adrien [Nom]`]];
}
function templatesHTML(j, lang) {
  lang = lang || local.get("radar-msglang", "fr");
  const id = "msg-" + Math.random().toString(36).slice(2, 8);
  return `<details class="fold tools-fold" id="${id}" data-msgctx="${esc(JSON.stringify({company: j.company, title: j.title || "", domain: j.domain || "", sub: j.sub || "", category: j.category || ""}))}">
    <summary>Messages prêts à copier <span class="sub">· alumni, relance, remerciement, candidature spontanée</span></summary>
    <div class="msg-top"><div class="seg">${[["fr", "Français"], ["en", "English"]].map(([k, l]) => `<button data-msglang="${k}" class="${lang === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <span class="sub">Remplace ce qui est entre [crochets] : tu peux écrire directement dans les cadres avant de copier.</span></div>
    <div class="msgs">${messages(j, lang).map(([title, hint, short, text]) => `<div class="msg">
      <div class="msg-h"><b>${esc(title)}</b>${hint ? `<span class="sub">${esc(hint)}</span>` : ""}<span class="spacer"></span>
        ${short ? `<span class="count mono sub" data-limit="300"></span>` : ""}<button class="btn ghost small" data-copy>Copier</button></div>
      <textarea class="msg-t" rows="${Math.min(16, text.split("\n").length + 1)}" ${short ? 'data-limit="300"' : ""}>${esc(text)}</textarea></div>`).join("")}</div>
  </details>`;
}

/* ============================================================ interview prep */
const PREP = {
  ma: {label: "M&A / Investment Banking", tech: [
    ["Walk me through a DCF.", "Flux de trésorerie disponibles prévisionnels (EBITDA − impôts − capex − variation du BFR), actualisés au WACC, plus une valeur terminale (Gordon ou multiple de sortie) : on obtient l'EV, puis on passe à l'equity value."],
    ["Comment passe-t-on de l'Enterprise Value à l'Equity Value ?", "EV − dette nette (dette financière − trésorerie) − intérêts minoritaires − actions de préférence, + participations non consolidées."],
    ["Quelles sont les grandes méthodes de valorisation ? Laquelle donne en général la valeur la plus haute ?", "Comparables boursiers, transactions comparables, DCF (et LBO comme plancher). Les transactions sont souvent plus hautes : elles intègrent une prime de contrôle et des synergies."],
    ["L'amortissement augmente de 10 € : quel impact sur les 3 états financiers (IS à 25 %) ?", "Résultat net −7,5 ; flux de trésorerie +2,5 (on rajoute 10, on retire 7,5) ; bilan : immobilisations −10, trésorerie +2,5, capitaux propres −7,5. Le bilan reste équilibré."],
    ["Une acquisition est-elle relutive ou dilutive ?", "On compare le BPA pro forma au BPA actuel. Payée en actions : relutive si le P/E de l'acheteur est supérieur à celui de la cible. Payée en dette : relutive si le coût de la dette après impôt est inférieur au rendement de la cible (1 / P/E)."],
    ["Pourquoi utiliser l'EV/EBITDA plutôt que le P/E ?", "L'EV/EBITDA ne dépend ni de la structure financière, ni des amortissements, ni de la fiscalité : il compare mieux des entreprises entre elles."]],
    fit: ["Parle-moi de toi (2 minutes : parcours, déclic, pourquoi ce poste).", "Pourquoi le M&A ? Pourquoi pas le conseil ou le private equity ?", "Pourquoi {C} plutôt qu'une autre maison ? (taille des deals, secteurs, culture, alumni rencontrés : cite-les)", "Raconte un deal récent que tu as suivi : acheteur, cible, multiple, logique, financement.", "Un moment où tu as travaillé sous forte pression ou en équipe."]},
  pe: {label: "Private Equity", tech: [
    ["Walk me through an LBO.", "Rachat financé en grande partie par de la dette, remboursée par les flux de la société pendant 4 à 6 ans, puis revente. Le rendement vient de la croissance de l'EBITDA, de l'expansion du multiple et du désendettement."],
    ["Qu'est-ce qui fait une bonne cible de LBO ?", "Flux de trésorerie stables et prévisibles, peu de capex, position de marché solide, bon management, leviers d'amélioration identifiés et une sortie claire."],
    ["Tu doubles ta mise en 5 ans : quel TRI ? Et si tu la triples ?", "x2 en 5 ans ≈ 15 % de TRI ; x3 en 5 ans ≈ 25 %. (x2 en 3 ans ≈ 26 %.)"],
    ["Quelle différence entre TRI et multiple (MOIC) ? Pourquoi regarder les deux ?", "Le TRI tient compte du temps, le multiple non. Un TRI élevé sur une durée courte peut cacher peu de valeur créée en absolu."],
    ["Présente-moi une entreprise dans laquelle tu investirais.", "Marché, positionnement, modèle économique, thèse d'investissement, risques et prix (multiple d'entrée)."]],
    fit: ["Parle-moi de toi (2 minutes).", "Pourquoi le private equity, et pourquoi maintenant plutôt qu'après quelques années de M&A ?", "Pourquoi {C} ? Que penses-tu d'une participation récente de son portefeuille ?", "Comment travailles-tu quand tu as peu d'informations et peu de temps ?"]},
  debt: {label: "Dette (LevFin, dette privée, restructuring)", tech: [
    ["Quels ratios regarde un prêteur ?", "Levier (dette nette / EBITDA), couverture des intérêts (EBITDA / intérêts), flux de trésorerie / dette, et loan-to-value."],
    ["Quelle différence entre dette senior, unitranche et mezzanine ?", "Le rang de remboursement, les garanties, la rémunération et les covenants. L'unitranche mélange senior et subordonnée en une seule ligne, avec un taux unique."],
    ["Qu'est-ce qu'un covenant ? Maintenance ou incurrence ?", "Un engagement du débiteur. Maintenance : testé à intervalles réguliers (ex. levier < 5x chaque trimestre). Incurrence : testé seulement quand la société fait une opération (nouvel emprunt, dividende…)."],
    ["Une société à 5x de levier voit son EBITDA baisser de 20 % : que se passe-t-il ?", "Le levier monte à 6,25x : risque de bris de covenant, puis négociation avec les prêteurs (waiver, reset, apport en fonds propres de l'actionnaire)."],
    ["Pourquoi la dette privée a-t-elle autant grandi depuis 2008 ?", "Les banques ont reculé (Bâle III), les fonds offrent rapidité et certitude d'exécution, et les investisseurs institutionnels cherchent du rendement."]],
    fit: ["Parle-moi de toi (2 minutes).", "Pourquoi la dette plutôt que l'equity ?", "Pourquoi {C} ? Un financement récent qui t'a marqué ?", "Comment analyserais-tu le risque d'une entreprise que tu ne connais pas ?"]}
};
function prepHTML(j) {
  const P = PREP[tradeOf(j)], C = cleanName(j.company);
  return `<details class="fold tools-fold"><summary>Préparer l'entretien <span class="sub">· ${esc(P.label)}</span></summary>
    <div class="prep">
      <div class="eyebrow" style="margin:18px 0 6px">Questions techniques</div>
      ${P.tech.map(([q, a]) => `<details class="qa"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}
      <div class="eyebrow" style="margin:22px 0 6px">Motivation et fit</div>
      <ul class="bul">${P.fit.map(q => `<li>${esc(q.replace("{C}", C))}</li>`).join("")}</ul>
      <p class="sub" style="margin:14px 0 18px">À lire aussi : <a class="link" href="${esc(glassdoorSearch(C))}" target="_blank" rel="noopener">questions d'entretien chez ${esc(C)} sur Glassdoor ↗</a> · <a class="link" href="${esc(dealsNews(C))}" target="_blank" rel="noopener">ses deals récents ↗</a> · <a class="link" href="${esc(alumniSearch(C))}" target="_blank" rel="noopener">alumni EDHEC ↗</a></p>
    </div></details>`;
}

/* copy buttons, language switch and the 300-character counter, on every page */
function fitText(box) { box.querySelectorAll(".msg-t").forEach(t => { t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; }); }
function countChars(t) { const c = t.closest(".msg") && t.closest(".msg").querySelector(".count"); if (c) { const n = t.value.length; c.textContent = `${n} / 300`; c.style.color = n > 300 ? "var(--urgent)" : ""; } }
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-copy]");
  if (b) {
    const t = b.closest(".msg").querySelector("textarea");
    try { await navigator.clipboard.writeText(t.value); } catch (err) { t.select(); document.execCommand("copy"); }
    b.textContent = "✓ Copié"; b.classList.add("done"); setTimeout(() => { b.textContent = "Copier"; b.classList.remove("done"); }, 1600);
    return;
  }
  const l = e.target.closest("[data-msglang]");
  if (l) {
    local.set("radar-msglang", l.dataset.msglang);
    const box = l.closest("[data-msgctx]"), ctx = JSON.parse(box.dataset.msgctx);
    const tmp = document.createElement("div"); tmp.innerHTML = templatesHTML(ctx, l.dataset.msglang);
    const fresh = tmp.firstElementChild; fresh.open = true; box.replaceWith(fresh);
    fresh.querySelectorAll("textarea[data-limit]").forEach(countChars); fitText(fresh);
  }
});
document.addEventListener("input", e => { if (e.target.matches && e.target.matches("textarea[data-limit]")) countChars(e.target); });
document.addEventListener("toggle", e => { if (e.target.matches && e.target.matches(".tools-fold") && e.target.open) { e.target.querySelectorAll("textarea[data-limit]").forEach(countChars); fitText(e.target); } }, true);

/* ============================================================ motion: cards rise in, big figures count up */
const REDUCED = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
function countUp(el) {
  const m = el.textContent.trim().match(/^(\d+)(.*)$/);
  if (!m || REDUCED) return;
  const end = +m[1], rest = m[2], t0 = performance.now(), dur = 700;
  if (end < 2) return;
  const step = t => { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(end * e) + rest; if (p < 1) requestAnimationFrame(step); };
  el.textContent = "0" + rest; requestAnimationFrame(step);
}
function animateIn(root) {
  if (!root || REDUCED) return;
  const items = root.querySelectorAll(".fig,.block,.dom,.rows > .row,.firmcard,.linkcard,.firmcat,.kcol,.paper,.facts > div,.toolbar,.panel,details.fold");
  let i = 0;
  items.forEach(el => {
    if (el.closest("details:not([open])") && el.tagName !== "DETAILS") return;
    el.classList.remove("rise"); void el.offsetWidth;
    el.style.animationDelay = Math.min(i++, 14) * 28 + "ms"; el.classList.add("rise");
  });
  root.querySelectorAll(".fig .n").forEach(countUp);
}
