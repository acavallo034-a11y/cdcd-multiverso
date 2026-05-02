/**
 * CDCD — Multiverso degli Increati
 * ─────────────────────────────────
 * Progetto: Vite + React  (npm create vite@latest cdcd -- --template react)
 *
 * Dipendenze:
 *   npm install            (react, react-dom già inclusi dal template Vite)
 *
 * Variabile d'ambiente — crea un file `.env` nella root del progetto:
 *   VITE_GEMINI_API_KEY=la_tua_chiave_gemini
 *
 * Tailwind CSS (opzionale ma consigliato):
 *   npm install -D tailwindcss @tailwindcss/vite
 *   Poi segui https://tailwindcss.com/docs/installation/using-vite
 *
 * Avvio:  npm run dev
 */
import { useState, useEffect, useRef, useCallback, useMemo, useReducer } from "react";

// ============================================================
// COSTANTI GLOBALI & DATI
// ============================================================

const GEMME_INIZIALI = 20000;
const COSTO_PULL = 160;
const COSTO_MULTI_PULL = 1440;
// Costi per banner (standard/speciale hanno costi ridotti)
const BANNER_COSTI = {
  standard:    { singolo: 80,  multi: 720  },
  speciale:    { singolo: 120, multi: 1080 },
  morgana:     { singolo: 160, multi: 1440 },
  primordiale: { singolo: 300, multi: 3000 },
};
const PITY_UP_PRIMORDIALE = 1000; // pity garantito UP nel banner Primordiale
const COSTO_SUMMON_SYSTEM = 40;
const PITY_SR = 10;
const PITY_SSR = 50;
const PITY_UR = 100;

const AFFINITA = {
  CINETICO:  "Kinetic",
  ARCANISTA: "Arcane",
  ASTRALE:   "Astral",
  ETEREO:    "Ethereal",
  MECCANICO: "Mechanic",
  BIOMORFO:  "Biomorph",
  PSIONICO:  "Psionic",
  TELLURICO: "Telluric",
  VUOTO:     "Void",
  CDCD:      "CDCD",
  // Legacy aliases (per compatibilità nemici/personaggi vecchi — mappati a nuove affinità)
  ESISTENZA: "Ethereal",
  ETERE:     "Astral",
};

const RARITÀ = { C: "C", R: "R", SR: "SR", SSR: "SSR", UR: "UR", UP: "UP" };

// ── Elemental Matrix 10×10 ─────────────────────────────────
// Regole: Kinetic > Arcane, Arcane > Astral, Astral > Ethereal,
// Ethereal > Kinetic, Mechanic > Biomorph, Biomorph > Psionic,
// Psionic > Telluric, Telluric > Mechanic.
// Void: neutro vs tutti tranne sé stesso (×0.8 vs Void).
// CDCD: sempre ≥ neutro — nessuna resistenza subita (min 1.0 vs tutti).
const _W = 1.3, _R = 0.8, _N = 1.0;
const ELEMENTAL_MATRIX = (() => {
  const AF = AFFINITA;
  const row = (strong, weak, others) => {
    const obj = {};
    Object.values(AF).forEach(v => { obj[v] = _N; });
    if (strong) obj[strong] = _W;
    if (weak)   obj[weak]   = _R;
    return obj;
  };
  return {
    [AF.CINETICO]:  row(AF.ARCANISTA, AF.MECCANICO),
    [AF.ARCANISTA]: row(AF.ASTRALE,   AF.CINETICO),
    [AF.ASTRALE]:   row(AF.ETEREO,    AF.ARCANISTA),
    [AF.ETEREO]:    row(AF.CINETICO,  AF.ASTRALE),
    [AF.MECCANICO]: row(AF.BIOMORFO,  AF.ETEREO),
    [AF.BIOMORFO]:  row(AF.PSIONICO,  AF.MECCANICO),
    [AF.PSIONICO]:  row(AF.TELLURICO, AF.BIOMORFO),
    [AF.TELLURICO]: row(AF.MECCANICO, AF.PSIONICO),
    // Void: neutro vs tutti, ×0.8 vs sé stesso
    [AF.VUOTO]: (() => { const o = {}; Object.values(AF).forEach(v => o[v] = _N); o[AF.VUOTO] = _R; return o; })(),
    // CDCD: minimo sempre neutro (nessuna resistenza subita)
    [AF.CDCD]:  (() => { const o = {}; Object.values(AF).forEach(v => o[v] = _N); return o; })(),
  };
})();

// Helper: get resonance — CDCD attackers never get < 1.0; CDCD defenders never get > 1.0 from others
const getResonance = (atkAff, defAff) => {
  // Attacker CDCD → neutral minimum enforced
  if (atkAff === AFFINITA.CDCD) return _N;
  // Defender CDCD → never bonus damage from non-CDCD
  if (defAff === AFFINITA.CDCD) return _N;
  return ELEMENTAL_MATRIX[atkAff]?.[defAff] || _N;
};

// ── Field Effects ──────────────────────────────────────────
// Un Field effect è attivo alla volta. Potenzia il gruppo specifico (+20% ATK, +10% DEF).
const FIELD_EFFECTS_DB = {
  kinetic_surge:    { id:"kinetic_surge",    nome:"Kinetic Surge Field",   affinità: AFFINITA.CINETICO,  atkBonus:1.20, defBonus:1.10, emoji:"⚡", col:"text-yellow-300" },
  arcane_vortex:    { id:"arcane_vortex",    nome:"Arcane Vortex Field",   affinità: AFFINITA.ARCANISTA, atkBonus:1.20, defBonus:1.10, emoji:"🔮", col:"text-violet-300" },
  astral_domain:    { id:"astral_domain",    nome:"Astral Domain Field",   affinità: AFFINITA.ASTRALE,   atkBonus:1.20, defBonus:1.10, emoji:"🌟", col:"text-sky-300"    },
  ethereal_realm:   { id:"ethereal_realm",   nome:"Ethereal Realm Field",  affinità: AFFINITA.ETEREO,    atkBonus:1.20, defBonus:1.10, emoji:"🌌", col:"text-blue-300"   },
  mechanic_forge:   { id:"mechanic_forge",   nome:"Mechanic Forge Field",  affinità: AFFINITA.MECCANICO, atkBonus:1.20, defBonus:1.10, emoji:"⚙️", col:"text-slate-300"  },
  biomorph_canopy:  { id:"biomorph_canopy",  nome:"Biomorph Canopy Field", affinità: AFFINITA.BIOMORFO,  atkBonus:1.20, defBonus:1.10, emoji:"🌿", col:"text-emerald-300"},
  psionic_storm:    { id:"psionic_storm",    nome:"Psionic Storm Field",   affinità: AFFINITA.PSIONICO,  atkBonus:1.20, defBonus:1.10, emoji:"🧠", col:"text-pink-300"   },
  telluric_quake:   { id:"telluric_quake",   nome:"Telluric Quake Field",  affinità: AFFINITA.TELLURICO, atkBonus:1.20, defBonus:1.10, emoji:"🌍", col:"text-amber-400"  },
  void_collapse:    { id:"void_collapse",    nome:"Void Collapse Field",   affinità: AFFINITA.VUOTO,     atkBonus:1.25, defBonus:1.00, emoji:"🕳️", col:"text-slate-500"  },
  primordial_throne:{ id:"primordial_throne",nome:"Primordial Throne",     affinità: AFFINITA.CDCD,      atkBonus:1.50, defBonus:1.30, emoji:"👑", col:"text-amber-200"  },
};
const AFFINITY_TO_FIELD = {
  [AFFINITA.CINETICO]:  "kinetic_surge",
  [AFFINITA.ARCANISTA]: "arcane_vortex",
  [AFFINITA.ASTRALE]:   "astral_domain",
  [AFFINITA.ETEREO]:    "ethereal_realm",
  [AFFINITA.MECCANICO]: "mechanic_forge",
  [AFFINITA.BIOMORFO]:  "biomorph_canopy",
  [AFFINITA.PSIONICO]:  "psionic_storm",
  [AFFINITA.TELLURICO]: "telluric_quake",
  [AFFINITA.VUOTO]:     "void_collapse",
  [AFFINITA.CDCD]:      "primordial_throne",
};

const RARITY_COLORS = {
  C: "#9ca3af", R: "#3b82f6", SR: "#a855f7", SSR: "#f59e0b", UR: "#ef4444",
  UP: "#00ffff",  // Ultra Premium — cyan
  UUP: "#ffd700"  // Ultra Ultra Premium — gold
};

const RARITY_GLOW = {
  C: "shadow-gray-500/30", R: "shadow-blue-500/50", SR: "shadow-purple-500/60",
  SSR: "shadow-amber-500/70", UR: "shadow-red-500/80",
  UP: "shadow-cyan-400/90",
  UUP: "shadow-yellow-300/95"
};

// ============================================================
// MOTORE AI — Google Gemini (Chat AI, Storia, Padrona)
// La chiave viene letta dalla variabile d'ambiente Vite:
//   VITE_GEMINI_API_KEY nel file .env nella root del progetto
// ============================================================
const GEMINI_API_KEY = import.meta.env.VITE_GEMINI_API_KEY;
const GEMINI_MODEL = "gemini-2.0-flash";
const GEMINI_GENERATE_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

const GEMINI_SAFETY_SETTINGS = [
  { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
  { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
];

/** `messages`: { role: "user"|"assistant", content: string } (stile Anthropic/OpenAI) */
const geminiGenerateContent = async ({ systemInstruction, messages, maxOutputTokens = 1024, temperature = 0.85 }) => {
  const contents = messages.map(m => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));
  const body = {
    contents,
    generationConfig: { maxOutputTokens, temperature, topP: 0.95 },
    safetySettings: GEMINI_SAFETY_SETTINGS,
  };
  if (systemInstruction?.trim()) {
    body.systemInstruction = { parts: [{ text: systemInstruction.trim() }] };
  }
  const res = await fetch(`${GEMINI_GENERATE_URL}?key=${encodeURIComponent(GEMINI_API_KEY)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let parsed = {};
    try { parsed = await res.json(); } catch (_) {}
    const msg = parsed?.error?.message || `Errore ${res.status}`;
    if (res.status === 429) throw new Error("Il Multiverso è sovraccarico... Attendi qualche secondo e riprova. (Rate limit)");
    if (res.status === 401 || res.status === 403) throw new Error("Chiave API non valida. (Auth error)");
    if (res.status === 500) throw new Error("Il Narratore è temporaneamente assente. (Server error)");
    throw new Error(String(msg).substring(0, 200));
  }
  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts;
  const text = Array.isArray(parts) ? parts.map(p => p.text || "").join("") : "";
  if (!text.trim()) {
    const br = data.promptFeedback?.blockReason;
    if (br) throw new Error(`Contenuto bloccato (${br})`);
    if (data.error?.message) throw new Error(data.error.message);
    throw new Error("Risposta API vuota");
  }
  return text.trim();
};

// ============================================================
// DATABASE PERSONAGGI (115+)
// ============================================================

const CDCD_IDS = ["hyperion","guardial","nemona","xeratius","obsidia","pgg_guardial"];
const UP_IDS  = ["hyperion","guardial","nemona","xeratius","obsidia","hyperion_eternal","guardial_perfect"]; // Ultra Premium
const UUP_IDS = ["hyperion_eternal","guardial_perfect"]; // Ultra Ultra Premium — Banner Anniversario

// ════════════════════════════════════════════════════════════
// PASSIVE ABILITIES — attivate all'entrata in campo (stile Pokémon)
// Ogni passiva ha: id, nome, desc, effetto (funzione applicata al team/nemico)
// ════════════════════════════════════════════════════════════
const PASSIVE_DB = {
  // ─── CDCD ───────────────────────────────────────────────────
  hyperion: {
    id: "eternal_flame", nome: "Eternal Flame",
    desc: "🔥 Entrata: il fuoco eterico avvolge il team — tutti gli ATK +35%, CRIT +20%, MP pieno",
    icona: "🔥",
    applica: (team, nemico) => ({
      team: team.map(p => ({ ...p, stats: { ...p.stats,
        physAtk: Math.floor(p.stats.physAtk * 1.35),
        imagAtk: Math.floor(p.stats.imagAtk * 1.35),
        primAtk: Math.floor(p.stats.primAtk * 1.35),
        critRate: Math.min(100, p.stats.critRate + 20),
        mp: p.stats.maxMp,
      }})),
      nemico,
    }),
  },
  guardial: {
    id: "stellar_dominion", nome: "Stellar Dominion",
    desc: "⭐ Entrata: la Dea degli Astri impone il suo dominio — tutte le DEF team ×2, ATK nemico −40%",
    icona: "⭐",
    applica: (team, nemico) => ({
      team: team.map(p => ({ ...p, stats: { ...p.stats,
        physDef: Math.floor(p.stats.physDef * 2),
        imagDef: Math.floor(p.stats.imagDef * 2),
        primDef: Math.floor(p.stats.primDef * 2),
      }})),
      nemico: { ...nemico,
        physAtk: Math.floor(nemico.physAtk * 0.6),
        imagAtk: Math.floor(nemico.imagAtk * 0.6),
        primAtk: Math.floor(nemico.primAtk * 0.6),
      },
    }),
  },
  nemona: {
    id: "queen_of_chaos", nome: "Queen of Chaos",
    desc: "🌀 Entrata: la Regina del Caos corrompe il campo — tutte le stat nemiche −50%, SPD team +4",
    icona: "🌀",
    applica: (team, nemico) => ({
      team: team.map(p => ({ ...p, stats: { ...p.stats, spd: p.stats.spd + 4 }})),
      nemico: { ...nemico,
        physAtk: Math.floor(nemico.physAtk * 0.5),
        imagAtk: Math.floor(nemico.imagAtk * 0.5),
        primAtk: Math.floor(nemico.primAtk * 0.5),
        physDef: Math.floor(nemico.physDef * 0.5),
        imagDef: Math.floor(nemico.imagDef * 0.5),
        primDef: Math.floor(nemico.primDef * 0.5),
        spd: Math.max(1, nemico.spd - 4),
        critRate: Math.max(0, nemico.critRate - 30),
      },
    }),
  },
  xeratius: {
    id: "entropy_field", nome: "Entropy Field",
    desc: "🕳️ Entrata: il campo collassa nell'entropia — PrimATK proprio ×1.8, tutte le DEF nemiche −60%",
    icona: "🕳️",
    applica: (team, nemico) => ({
      team: team.map(p => p.id === "xeratius"
        ? { ...p, stats: { ...p.stats, primAtk: Math.floor(p.stats.primAtk * 1.8) }}
        : p),
      nemico: { ...nemico,
        physDef: Math.floor(nemico.physDef * 0.4),
        imagDef: Math.floor(nemico.imagDef * 0.4),
        primDef: Math.floor(nemico.primDef * 0.4),
      },
    }),
  },
  obsidia: {
    id: "absolute_sovereignty", nome: "Absolute Sovereignty",
    desc: "👁️ Entrata: la Sovrana Assoluta riscrive le regole — team immune ai debuff, ATK +50%, HP pieno",
    icona: "👁️",
    applica: (team, nemico) => ({
      team: team.map(p => ({ ...p, stats: { ...p.stats,
        hp: p.stats.maxHp,
        physAtk: Math.floor(p.stats.physAtk * 1.5),
        imagAtk: Math.floor(p.stats.imagAtk * 1.5),
        primAtk: Math.floor(p.stats.primAtk * 1.5),
      }})),
      nemico,
    }),
  },
  pgg_guardial: {
    id: "primordial_law", nome: "Primordial Law",
    desc: "🌠 Entrata: la Legge Primordiale si manifesta — tutti gli ATK propri ×3, nemico paralizzato (SPD=0, DEF=0)",
    icona: "🌠",
    applica: (team, nemico) => ({
      team: team.map(p => p.id === "pgg_guardial"
        ? { ...p, stats: { ...p.stats,
            primAtk: Math.floor(p.stats.primAtk * 3),
            imagAtk: Math.floor(p.stats.imagAtk * 3),
            physAtk: Math.floor(p.stats.physAtk * 3),
          }}
        : p),
      nemico: { ...nemico, spd: 0, physDef: 0, imagDef: 0, primDef: 0 },
    }),
  },

  // ─── UR POTENZIATI ──────────────────────────────────────────
  thalirira: {
    id: "immortal_queen", nome: "Immortal Queen",
    desc: "⚔️ Entrata: la Regina Immortale di Solaria — PhysATK proprio ×2, team regenera 25% HP, SPD +3",
    icona: "⚔️",
    applica: (team, nemico) => ({
      team: team.map(p => ({
        ...p, stats: { ...p.stats,
          physAtk: p.id === "thalirira" ? Math.floor(p.stats.physAtk * 2) : p.stats.physAtk,
          hp: Math.min(p.stats.maxHp, Math.floor(p.stats.hp + p.stats.maxHp * 0.25)),
          spd: p.stats.spd + 3,
        }
      })),
      nemico,
    }),
  },
  morgana_rivelata: {
    id: "true_revelation", nome: "True Revelation",
    desc: "✨ Entrata: la verità si rivela — tutti gli ATK immaginari e primordiali del team ×1.6, MP pieno",
    icona: "✨",
    applica: (team, nemico) => ({
      team: team.map(p => ({ ...p, stats: { ...p.stats,
        imagAtk: Math.floor(p.stats.imagAtk * 1.6),
        primAtk: Math.floor(p.stats.primAtk * 1.6),
        mp: p.stats.maxMp,
      }})),
      nemico,
    }),
  },
  nina: {
    id: "universal_healer", nome: "Universal Healer",
    desc: "💚 Entrata: l'armonia universale guarisce — team a HP pieno, tutte le DEF +50%, MP pieno",
    icona: "💚",
    applica: (team, nemico) => ({
      team: team.map(p => ({ ...p, stats: { ...p.stats,
        hp: p.stats.maxHp,
        mp: p.stats.maxMp,
        physDef: Math.floor(p.stats.physDef * 1.5),
        imagDef: Math.floor(p.stats.imagDef * 1.5),
        primDef: Math.floor(p.stats.primDef * 1.5),
      }})),
      nemico,
    }),
  },
  sapphiria: {
    id: "hyperion_dna", nome: "Hyperion DNA",
    desc: "💎 Entrata: il DNA di Hyperion si risveglia — PrimATK proprio ×2.5, ATK team +30%, CRIT +15%",
    icona: "💎",
    applica: (team, nemico) => ({
      team: team.map(p => ({ ...p, stats: { ...p.stats,
        primAtk: p.id === "sapphiria" ? Math.floor(p.stats.primAtk * 2.5) : Math.floor(p.stats.primAtk * 1.3),
        physAtk: Math.floor(p.stats.physAtk * 1.3),
        critRate: Math.min(100, p.stats.critRate + 15),
      }})),
      nemico,
    }),
  },
  solitaria: {
    id: "border_walker", nome: "Border Walker",
    desc: "🌒 Entrata: cammina il confine tra luce e buio — DEF team +60%, ATK nemico −35%, SPD +2",
    icona: "🌒",
    applica: (team, nemico) => ({
      team: team.map(p => ({ ...p, stats: { ...p.stats,
        physDef: Math.floor(p.stats.physDef * 1.6),
        imagDef: Math.floor(p.stats.imagDef * 1.6),
        spd: p.stats.spd + 2,
      }})),
      nemico: { ...nemico,
        physAtk: Math.floor(nemico.physAtk * 0.65),
        imagAtk: Math.floor(nemico.imagAtk * 0.65),
      },
    }),
  },
  vespera: {
    id: "astral_seal_release", nome: "Astral Seal Release",
    desc: "🌙 Entrata: il Sigillo Astrale si libera — tutte le DEF nemiche −55%, ImagATK proprio ×2",
    icona: "🌙",
    applica: (team, nemico) => ({
      team: team.map(p => p.id === "vespera"
        ? { ...p, stats: { ...p.stats, imagAtk: Math.floor(p.stats.imagAtk * 2) }}
        : p),
      nemico: { ...nemico,
        physDef: Math.floor(nemico.physDef * 0.45),
        imagDef: Math.floor(nemico.imagDef * 0.45),
        primDef: Math.floor(nemico.primDef * 0.45),
      },
    }),
  },
};

// ════════════════════════════════════════════════════════════
// EXTENDED PASSIVE SETS — UP = 6 passives, UR = 3 passives
// Formato: { id, nome, desc, icona, trigger, applica }
// trigger: "entry" | "switch_in" | "on_attack" | "on_hit" | "on_kill" | "passive"
// ════════════════════════════════════════════════════════════
const EXTENDED_PASSIVES = {
  // ─── HYPERION (UP) — 6 Passives ─────────────────────────
  hyperion: [
    { id:"eternal_flame",      nome:"Eternal Flame",       icona:"🔥", trigger:"entry",
      desc:"On entry: team PrimATK +40%, CRIT +20%, full MP.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*1.40),critRate:Math.min(100,p.stats.critRate+20),mp:p.stats.maxMp}})),nemico:n }) },
    { id:"creation_aura",      nome:"Creation Aura",        icona:"✨", trigger:"passive",
      desc:"Passive: all allies gain +20% PrimATK.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*1.20)}})),nemico:n }) },
    { id:"fate_anchor",        nome:"Fate Anchor",          icona:"⚓", trigger:"on_hit",
      desc:"On hit: +10 Ultimate charge.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,ultimateCharge:Math.min(100,p.stats.ultimateCharge+10)}}:p),nemico:n }) },
    { id:"primordial_shield",  nome:"Primordial Shield",    icona:"🛡️", trigger:"entry",
      desc:"On entry: team PrimDEF ×2.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,primDef:Math.floor(p.stats.primDef*2)}})),nemico:n }) },
    { id:"ether_surge",        nome:"Ether Surge",          icona:"⚡", trigger:"on_kill",
      desc:"On kill: self PrimATK +50% for next turn.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*1.5)}}:p),nemico:n }) },
    { id:"sovereign_presence", nome:"Sovereign Presence",   icona:"👑", trigger:"passive",
      desc:"Passive: enemy SPD −3, CRIT −15%.",
      applica:(team,n)=>({ team,nemico:{...n,spd:Math.max(1,n.spd-3),critRate:Math.max(0,n.critRate-15)} }) },
    { id:"absolute_pact",       nome:"Absolute Pact",          icona:"🔗", trigger:"passive",
      desc:"If Guardial is in team: Hyperion & Guardial gain +50% PrimATK and team PrimDEF ×2.",
      applica:(team,n)=>{ const hasG=team.some(p=>p.id==="guardial"||p.id==="pgg_guardial"); return { team:hasG?team.map(p=>["hyperion","guardial","pgg_guardial"].includes(p.id)?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*1.50),physDef:Math.floor(p.stats.physDef*1.40),imagDef:Math.floor(p.stats.imagDef*1.40),primDef:Math.floor(p.stats.primDef*1.50)}}:({...p,stats:{...p.stats,primDef:Math.floor(p.stats.primDef*2)}})):team,nemico:n }; } },
  ],
  // ─── GUARDIAL (UP) — 6 Passives ─────────────────────────
  guardial: [
    { id:"stellar_dominion",   nome:"Stellar Dominion",     icona:"⭐", trigger:"entry",
      desc:"On entry: team DEF ×2, enemy ATK −40%.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,physDef:Math.floor(p.stats.physDef*2),imagDef:Math.floor(p.stats.imagDef*2),primDef:Math.floor(p.stats.primDef*2)}})),nemico:{...n,physAtk:Math.floor(n.physAtk*0.6),imagAtk:Math.floor(n.imagAtk*0.6),primAtk:Math.floor(n.primAtk*0.6)} }) },
    { id:"astral_veil",        nome:"Astral Veil",           icona:"🌙", trigger:"passive",
      desc:"Passive: team immune to first debuff per battle.",
      applica:(team,n)=>({ team:team.map(p=>({...p,_debuffShield:true})),nemico:n }) },
    { id:"goddess_grace",      nome:"Goddess Grace",         icona:"💜", trigger:"entry",
      desc:"On entry: full HP restore to all.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,hp:p.stats.maxHp}})),nemico:n }) },
    { id:"stellar_counter",    nome:"Stellar Counter",       icona:"🌠", trigger:"on_hit",
      desc:"On hit: +12 Ultimate charge.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,ultimateCharge:Math.min(100,p.stats.ultimateCharge+12)}}:p),nemico:n }) },
    { id:"divine_link",        nome:"Divine Link",           icona:"🔗", trigger:"passive",
      desc:"If Hyperion is in team: +25% PrimATK for both.",
      applica:(team,n)=>{ const hasHyp=team.some(p=>p.id==="hyperion"); return { team:hasHyp?team.map(p=>["guardial","hyperion"].includes(p.id)?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*1.25)}}:p):team,nemico:n }; } },
    { id:"last_stellarius",    nome:"Last Stellarius",       icona:"💫", trigger:"passive",
      desc:"Passive: all PrimATK damage dealt by Guardial +30%.",
      applica:(team,n)=>({ team:team.map(p=>p.id==="guardial"?{...p,_primDmgBonus:0.30}:p),nemico:n }) },
    { id:"supernova_ascension", nome:"Supernova Ascension",   icona:"🌟", trigger:"on_kill",
      desc:"On kill: restore 30% MaxHP to all allies and gain +20 Ultimate charge.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,ultimateCharge:Math.min(100,p.stats.ultimateCharge+20)}}:{...p,stats:{...p.stats,hp:Math.min(p.stats.maxHp,p.stats.hp+Math.floor(p.stats.maxHp*0.30))}}),nemico:n }) },
  ],
  // ─── NEMONA (UP) — 6 Passives ────────────────────────────
  nemona: [
    { id:"queen_of_chaos",     nome:"Queen of Chaos",        icona:"🌀", trigger:"entry",
      desc:"On entry: all enemy stats −50%, team SPD +4.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,spd:p.stats.spd+4}})),nemico:{...n,physAtk:Math.floor(n.physAtk*0.5),imagAtk:Math.floor(n.imagAtk*0.5),primAtk:Math.floor(n.primAtk*0.5),physDef:Math.floor(n.physDef*0.5),imagDef:Math.floor(n.imagDef*0.5),primDef:Math.floor(n.primDef*0.5),spd:Math.max(1,n.spd-4),critRate:Math.max(0,n.critRate-30)} }) },
    { id:"blood_curse",        nome:"Blood Curse",            icona:"🩸", trigger:"on_attack",
      desc:"On attack: 30% chance enemy loses 5% max HP per turn (bleed).",
      applica:(team,n,self)=>({ team,nemico:{...n,_bleedStacks:(n._bleedStacks||0)+1} }) },
    { id:"chaos_resonance",    nome:"Chaos Resonance",        icona:"💥", trigger:"passive",
      desc:"Passive: Void-type moves deal +20% extra damage.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,_voidDmgBonus:0.20}:p),nemico:n }) },
    { id:"demon_presence",     nome:"Demon Presence",         icona:"😈", trigger:"entry",
      desc:"On entry: enemy CRIT rate set to 0% for 3 turns.",
      applica:(team,n)=>({ team,nemico:{...n,critRate:0,_critLockTurns:3} }) },
    { id:"infernal_link",      nome:"Infernal Link",          icona:"🔥", trigger:"passive",
      desc:"If Cole or Aurora is in team: team ImagATK +30%.",
      applica:(team,n)=>{ const hasSon=team.some(p=>["cole","aurora"].includes(p.id)); return { team:hasSon?team.map(p=>({...p,stats:{...p.stats,imagAtk:Math.floor(p.stats.imagAtk*1.30)}})):team,nemico:n }; } },
    { id:"underworld_wrath",   nome:"Underworld Wrath",       icona:"👿", trigger:"on_kill",
      desc:"On kill: self ATK ×1.5, full MP restore.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,physAtk:Math.floor(p.stats.physAtk*1.5),imagAtk:Math.floor(p.stats.imagAtk*1.5),mp:p.stats.maxMp}}:p),nemico:n }) },
    { id:"primal_nightmare_core",nome:"Primal Nightmare Core", icona:"🌑", trigger:"on_hit",
      desc:"On hit: 25% chance to apply Nightmare (enemy misses next attack).",
      applica:(team,n,self)=>({ team,nemico:Math.random()<0.25?{...n,_frozenTurns:1}:n }) },
  ],
  // ─── XERATIUS (UP) — 6 Passives ──────────────────────────
  xeratius: [
    { id:"entropy_field",      nome:"Entropy Field",          icona:"🕳️", trigger:"entry",
      desc:"On entry: own PrimATK ×1.8, all enemy DEF −60%.",
      applica:(team,n)=>({ team:team.map(p=>p.id==="xeratius"?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*1.8)}}:p),nemico:{...n,physDef:Math.floor(n.physDef*0.4),imagDef:Math.floor(n.imagDef*0.4),primDef:Math.floor(n.primDef*0.4)} }) },
    { id:"void_hunger",        nome:"Void Hunger",             icona:"⬛", trigger:"on_attack",
      desc:"On attack: drain 10% of damage dealt as own HP.",
      applica:(team,n,self,dmg)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,hp:Math.min(p.stats.maxHp,p.stats.hp+Math.floor((dmg||0)*0.10))}}:p),nemico:n }) },
    { id:"black_gravity",      nome:"Black Gravity",           icona:"🌑", trigger:"passive",
      desc:"Passive: enemy SPD reduced by 5 permanently.",
      applica:(team,n)=>({ team,nemico:{...n,spd:Math.max(0,n.spd-5)} }) },
    { id:"collapse_field",     nome:"Collapse Field",          icona:"💨", trigger:"on_kill",
      desc:"On kill: set field to Void Collapse Field.",
      applica:(team,n,self,_,setField)=>{ if(setField) setField("void_collapse"); return { team,nemico:n }; } },
    { id:"destruction_seal",   nome:"Destruction Seal",        icona:"🔱", trigger:"entry",
      desc:"On entry: own PrimATK +40%, ignore 30% of enemy PrimDEF.",
      applica:(team,n)=>({ team:team.map(p=>p.id==="xeratius"?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*1.40)},_defPen:0.30}:p),nemico:n }) },
    { id:"annihilation_echo",  nome:"Annihilation Echo",       icona:"📢", trigger:"on_hit",
      desc:"On hit: +15 Ultimate charge.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,ultimateCharge:Math.min(100,p.stats.ultimateCharge+15)}}:p),nemico:n }) },
    { id:"negation_bond",       nome:"Negation Bond",            icona:"🌀", trigger:"passive",
      desc:"If Nemona is in team: both gain +35% ImagATK/PrimATK and enemy loses 2% MaxHP per turn (Void Erosion).",
      applica:(team,n)=>{ const hasN=team.some(p=>p.id==="nemona"); return { team:hasN?team.map(p=>["xeratius","nemona"].includes(p.id)?{...p,stats:{...p.stats,imagAtk:Math.floor(p.stats.imagAtk*1.35),primAtk:Math.floor(p.stats.primAtk*1.35)}}:p):team,nemico:hasN?{...n,_bleedStacks:(n._bleedStacks||0)+2}:n }; } },
  ],
  // ─── OBSIDIA (UP) — 6 Passives ───────────────────────────
  obsidia: [
    { id:"absolute_sovereignty",nome:"Absolute Sovereignty",  icona:"👁️", trigger:"entry",
      desc:"On entry: team full HP, all ATK +50%.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,hp:p.stats.maxHp,physAtk:Math.floor(p.stats.physAtk*1.5),imagAtk:Math.floor(p.stats.imagAtk*1.5),primAtk:Math.floor(p.stats.primAtk*1.5)}})),nemico:n }) },
    { id:"sovereign_law",      nome:"Sovereign Law",           icona:"⚖️", trigger:"passive",
      desc:"Passive: debuffs on allies reduced by 50%.",
      applica:(team,n)=>({ team:team.map(p=>({...p,_debuffReduction:0.50})),nemico:n }) },
    { id:"black_throne_aura",  nome:"Black Throne Aura",       icona:"🖤", trigger:"entry",
      desc:"On entry: enemy loses all buffs (stats locked to base).",
      applica:(team,n)=>({ team,nemico:{...n,physAtk:Math.floor(n.physAtk*0.7),imagAtk:Math.floor(n.imagAtk*0.7),primAtk:Math.floor(n.primAtk*0.7)} }) },
    { id:"rewrite_protocol",   nome:"Rewrite Protocol",        icona:"✏️", trigger:"on_hit",
      desc:"On hit: +12 Ultimate charge.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,ultimateCharge:Math.min(100,p.stats.ultimateCharge+12)}}:p),nemico:n }) },
    { id:"crimson_veil",       nome:"Crimson Veil",            icona:"🔴", trigger:"passive",
      desc:"Passive: all allies gain +10% to all DEF stats.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,physDef:Math.floor(p.stats.physDef*1.10),imagDef:Math.floor(p.stats.imagDef*1.10),primDef:Math.floor(p.stats.primDef*1.10)}})),nemico:n }) },
    { id:"sovereign_bond",     nome:"Sovereign Bond",          icona:"💠", trigger:"passive",
      desc:"If Guardial is in team: both gain +20% to all stats.",
      applica:(team,n)=>{ const hasG=team.some(p=>p.id==="guardial"); return { team:hasG?team.map(p=>["obsidia","guardial"].includes(p.id)?{...p,stats:{...p.stats,physAtk:Math.floor(p.stats.physAtk*1.20),imagAtk:Math.floor(p.stats.imagAtk*1.20),primAtk:Math.floor(p.stats.primAtk*1.20),physDef:Math.floor(p.stats.physDef*1.20),imagDef:Math.floor(p.stats.imagDef*1.20),primDef:Math.floor(p.stats.primDef*1.20)}}:p):team,nemico:n }; } },
    { id:"null_domain_pulse",   nome:"Null Domain Pulse",        icona:"🔲", trigger:"on_attack",
      desc:"On attack: 20% chance to reduce all enemy DEF by 25% permanently.",
      applica:(team,n,self)=>({ team,nemico:Math.random()<0.20?{...n,physDef:Math.floor(n.physDef*0.75),imagDef:Math.floor(n.imagDef*0.75),primDef:Math.floor(n.primDef*0.75)}:n }) },
  ],
  // ─── HYPERION: ETERNAL MONARCH — UUP, 6 Passive ───────────────────
  "hyperion_eternal": [
    { id:"eternal_monarch_aura",   nome:"Eternal Monarch Aura",    icona:"👑", trigger:"entry",
      desc:"On entry: PrimATK di tutto il team ×2. Il Monarca potenzia ogni alleato.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*2)}})), nemico:n }) },
    { id:"creation_overflow",      nome:"Creation Overflow",        icona:"🌌", trigger:"passive",
      desc:"Passive: PrimATK proprio ×1.8 — la creazione non conosce limiti.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*1.8)}}:p), nemico:n }) },
    { id:"sovereign_exponential",  nome:"Sovereign Exponential",    icona:"📈", trigger:"passive",
      desc:"Passive: se Guardial:PD è nel team, PrimATK di tutti i CDCD nel team ×3.",
      applica:(team,n)=>{ const hasPD=team.some(p=>p.id==="guardial_perfect"); return { team: hasPD?team.map(p=>["hyperion","guardial","nemona","xeratius","obsidia","hyperion_eternal","guardial_perfect"].includes(p.id)?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*3)}}:p):team, nemico:n }; } },
    { id:"monarch_defpen",         nome:"Monarch's Veil Piercer",   icona:"🗡️", trigger:"passive",
      desc:"Passive: ignora il 70% di tutte le difese nemiche in calcolo danno.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,_defPen:0.70}:p), nemico:n }) },
    { id:"eternal_rebirth",        nome:"Eternal Rebirth",          icona:"♾️", trigger:"on_hit",
      desc:"On hit: +20 Ultimate charge e PrimATK proprio +15% cumulativo.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,ultimateCharge:Math.min(100,(p.stats.ultimateCharge||0)+20),primAtk:Math.floor(p.stats.primAtk*1.15)}}:p), nemico:n }) },
    { id:"creation_sovereignty",   nome:"Creation Sovereignty",     icona:"🔱", trigger:"on_kill",
      desc:"On kill: team PrimATK ×2, HP pieno a tutti.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*2),hp:p.stats.maxHp}})), nemico:n }) },
    { id:"absolute_link_monarch",  nome:"Link: Perfect Dominatrix", icona:"🔗", trigger:"passive",
      logMsg:"🔗 The bond between the Monarch and the Empress fuels the Absolute.",
      desc:"If Guardial:PD is in team: PrimATK entrambi ×4, team +50% tutte le stat, CRIT 100%.",
      applica:(team,n)=>{ const hasPD=team.some(p=>p.id==="guardial_perfect"); if(!hasPD) return {team,nemico:n};
        return { team:team.map(p=>["hyperion_eternal","guardial_perfect"].includes(p.id)
          ?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*4),physAtk:Math.floor(p.stats.physAtk*1.5),imagAtk:Math.floor(p.stats.imagAtk*1.5),physDef:Math.floor(p.stats.physDef*1.5),imagDef:Math.floor(p.stats.imagDef*1.5),primDef:Math.floor(p.stats.primDef*1.5),hp:p.stats.maxHp,critRate:100}}
          :{...p,stats:{...p.stats,physAtk:Math.floor(p.stats.physAtk*1.5),imagAtk:Math.floor(p.stats.imagAtk*1.5),primAtk:Math.floor(p.stats.primAtk*1.5),physDef:Math.floor(p.stats.physDef*1.5),imagDef:Math.floor(p.stats.imagDef*1.5),primDef:Math.floor(p.stats.primDef*1.5)}}), nemico:n };
      } },
  ],
  // ─── GUARDIAL: PERFECT DOMINATRIX — UUP, 7 Passive ─────────────────
  "guardial_perfect": [
    { id:"perfect_taunt",          nome:"Perfect Taunt",           icona:"🛡️", trigger:"entry",
      desc:"On entry: tutti gli attacchi nemici reindirizzati su di lei, DEF propria ×3.",
      applica:(team,n)=>({ team:team.map(p=>p.id==="guardial_perfect"?{...p,tauntAttivo:true,_tauntActive:3,stats:{...p.stats,physDef:Math.floor(p.stats.physDef*3),imagDef:Math.floor(p.stats.imagDef*3),primDef:Math.floor(p.stats.primDef*3)}}:{...p,tauntAttivo:false}), nemico:n }) },
    { id:"first_nullify",          nome:"First Impact Nullifier",  icona:"🚫", trigger:"passive",
      desc:"Passive: il primo danno subito in battaglia è completamente annullato.",
      applica:(team,n)=>({ team:team.map(p=>p.id==="guardial_perfect"?{...p,_firstHitNullify:true}:p), nemico:n }) },
    { id:"counter_defense_double", nome:"Counter Defense Double",  icona:"⚡", trigger:"on_hit",
      desc:"On hit: ogni volta che viene colpita, DEF di tutto il team ×2.",
      applica:(team,n,self)=>({ team:team.map(p=>({...p,stats:{...p.stats,physDef:Math.floor(p.stats.physDef*2),imagDef:Math.floor(p.stats.imagDef*2),primDef:Math.floor(p.stats.primDef*2)}})), nemico:n }) },
    { id:"cdcd_empress_aura",      nome:"CDCD Empress Aura",       icona:"💫", trigger:"passive",
      desc:"Passive: tutti i CDCD nel team (inclusa lei) +50% a tutte le statistiche.",
      applica:(team,n)=>{ const CDCD_IDS=["hyperion","guardial","nemona","xeratius","obsidia","hyperion_eternal","guardial_perfect"]; return { team:team.map(p=>CDCD_IDS.includes(p.id)?{...p,stats:{...p.stats,physAtk:Math.floor(p.stats.physAtk*1.5),imagAtk:Math.floor(p.stats.imagAtk*1.5),primAtk:Math.floor(p.stats.primAtk*1.5),physDef:Math.floor(p.stats.physDef*1.5),imagDef:Math.floor(p.stats.imagDef*1.5),primDef:Math.floor(p.stats.primDef*1.5),maxHp:Math.floor(p.stats.maxHp*1.5),hp:Math.min(Math.floor(p.stats.maxHp*1.5),Math.floor(p.stats.hp*1.5)),spd:p.stats.spd+3,critRate:Math.min(100,p.stats.critRate+20)}}:p), nemico:n }; } },
    { id:"absolute_stellar_dps",   nome:"Absolute Stellar DPS",    icona:"🌟", trigger:"passive",
      desc:"Passive: PrimATK proprio ×2 e _primDmgBonus +80%.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*2)},_primDmgBonus:(p._primDmgBonus||0)+0.80}:p), nemico:n }) },
    { id:"empress_vengeance",      nome:"Empress Vengeance",        icona:"🔥", trigger:"on_kill",
      desc:"On kill: HP pieno a tutti, PrimATK team ×2.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,hp:p.stats.maxHp,primAtk:Math.floor(p.stats.primAtk*2)}})), nemico:n }) },
    { id:"absolute_link_empress",  nome:"Link: Eternal Monarch",   icona:"🔗", trigger:"passive",
      logMsg:"🔗 The bond between the Monarch and the Empress fuels the Absolute.",
      desc:"If Hyperion:EM is in team: PrimATK entrambi ×4, PrimDEF team ×3, +50% stat intero team.",
      applica:(team,n)=>{ const hasEM=team.some(p=>p.id==="hyperion_eternal"); if(!hasEM) return {team,nemico:n};
        return { team:team.map(p=>["hyperion_eternal","guardial_perfect"].includes(p.id)
          ?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*4),physDef:Math.floor(p.stats.physDef*2),imagDef:Math.floor(p.stats.imagDef*2),primDef:Math.floor(p.stats.primDef*3),hp:p.stats.maxHp,critRate:100}}
          :{...p,stats:{...p.stats,physAtk:Math.floor(p.stats.physAtk*1.5),imagAtk:Math.floor(p.stats.imagAtk*1.5),primAtk:Math.floor(p.stats.primAtk*1.5),physDef:Math.floor(p.stats.physDef*1.5),imagDef:Math.floor(p.stats.imagDef*1.5),primDef:Math.floor(p.stats.primDef*3)}}), nemico:n };
      } },
  ],
  // ─── PGG GUARDIAL (UP) — 6 Passives ──────────────────────
  pgg_guardial: [
    { id:"primordial_law",     nome:"Primordial Law",           icona:"🌠", trigger:"entry",
      desc:"On entry: own ATK ×3, enemy SPD=0, all DEF=0.",
      applica:(team,n)=>({ team:team.map(p=>p.id==="pgg_guardial"?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*3),imagAtk:Math.floor(p.stats.imagAtk*3),physAtk:Math.floor(p.stats.physAtk*3)}}:p),nemico:{...n,spd:0,physDef:0,imagDef:0,primDef:0} }) },
    { id:"goddess_absolute",   nome:"Goddess Absolute",         icona:"✨", trigger:"passive",
      desc:"Passive: all damage received by team −40%.",
      applica:(team,n)=>({ team:team.map(p=>({...p,_dmgReduction:0.40})),nemico:n }) },
    { id:"divine_wrath",       nome:"Divine Wrath",             icona:"⚡", trigger:"on_attack",
      desc:"On attack: 50% chance to trigger a free extra hit.",
      applica:(team,n,self)=>({ team,nemico:n,_extraHit:Math.random()<0.5 }) },
    { id:"supernova_core",     nome:"Supernova Core",           icona:"💥", trigger:"on_hit",
      desc:"On hit: +20 Ultimate charge.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,ultimateCharge:Math.min(100,p.stats.ultimateCharge+20)}}:p),nemico:n }) },
    { id:"primordial_sanctuary",nome:"Primordial Sanctuary",   icona:"🏛️", trigger:"entry",
      desc:"On entry: activate Primordial Throne Field.",
      applica:(team,n,self,_,setField)=>{ if(setField) setField("primordial_throne"); return { team,nemico:n }; } },
    { id:"star_requiem_core",  nome:"Star Requiem Core",        icona:"🌟", trigger:"on_kill",
      desc:"On kill: restore full HP and MP to entire team.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,hp:p.stats.maxHp,mp:p.stats.maxMp}})),nemico:n }) },
    { id:"transcendent_union",  nome:"Transcendent Union",       icona:"💠", trigger:"passive",
      desc:"If Hyperion is in team: team gains immunity to all debuffs and +60% to all stats.",
      applica:(team,n)=>{ const hasH=team.some(p=>p.id==="hyperion"); return { team:hasH?team.map(p=>({...p,_debuffReduction:1.0,stats:{...p.stats,physAtk:Math.floor(p.stats.physAtk*1.60),imagAtk:Math.floor(p.stats.imagAtk*1.60),primAtk:Math.floor(p.stats.primAtk*1.60),physDef:Math.floor(p.stats.physDef*1.60),imagDef:Math.floor(p.stats.imagDef*1.60),primDef:Math.floor(p.stats.primDef*1.60)}})):team,nemico:n }; } },
  ],
  // ─── UR PERSONAGGI — 3 Passives ───────────────────────────
  thalirira: [
    { id:"immortal_queen",     nome:"Immortal Queen",          icona:"⚔️", trigger:"entry",
      desc:"On entry: own PhysATK ×2, team +25% HP, SPD +3.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,physAtk:p.id==="thalirira"?Math.floor(p.stats.physAtk*2):p.stats.physAtk,hp:Math.min(p.stats.maxHp,Math.floor(p.stats.hp+p.stats.maxHp*0.25)),spd:p.stats.spd+3}})),nemico:n }) },
    { id:"solar_blade",        nome:"Solar Blade",             icona:"☀️", trigger:"on_attack",
      desc:"On attack: +20% PhysATK for that hit.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,physAtk:Math.floor(p.stats.physAtk*1.20)}}:p),nemico:n }) },
    { id:"residual_blade",     nome:"Residual Blade",          icona:"⚔️", trigger:"on_hit",
      desc:"On hit: +10 Ultimate charge. On killing blow: team PhysATK +20%.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,ultimateCharge:Math.min(100,p.stats.ultimateCharge+10)}}:p),nemico:n }) },
    { id:"royal_guard_link",   nome:"Royal Guard Link",        icona:"🔗", trigger:"passive",
      desc:"If Sapphiria is in team: both gain +15% PhysATK.",
      applica:(team,n)=>{ const has=team.some(p=>p.id==="sapphiria"); return { team:has?team.map(p=>["thalirira","sapphiria"].includes(p.id)?{...p,stats:{...p.stats,physAtk:Math.floor(p.stats.physAtk*1.15)}}:p):team,nemico:n }; } },
  ],
  morgana_rivelata: [
    { id:"true_revelation",    nome:"True Revelation",         icona:"✨", trigger:"entry",
      desc:"On entry: team ImagATK/PrimATK ×1.6, full MP.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,imagAtk:Math.floor(p.stats.imagAtk*1.6),primAtk:Math.floor(p.stats.primAtk*1.6),mp:p.stats.maxMp}})),nemico:n }) },
    { id:"summon_nexus",       nome:"Summon Nexus",            icona:"🌐", trigger:"passive",
      desc:"Passive: Summon System success rate +25%.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,_summonBonus:0.25}:p),nemico:n }) },
    { id:"arcane_overflow",    nome:"Arcane Overflow",         icona:"🔮", trigger:"on_kill",
      desc:"On kill: all team ImagATK +15% stacking, restore 20% MP.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,imagAtk:Math.floor(p.stats.imagAtk*1.15),mp:Math.min(p.stats.maxMp,Math.floor(p.stats.mp+p.stats.maxMp*0.20))}})),nemico:n }) },
    { id:"revelation_link",    nome:"Revelation Link",         icona:"💡", trigger:"passive",
      desc:"If any CDCD is in team: own PrimATK +50%.",
      applica:(team,n,self)=>{ const has=team.some(p=>UP_IDS.includes(p.id)); return { team:has?team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*1.50)}}:p):team,nemico:n }; } },
  ],
  nina: [
    { id:"universal_healer",   nome:"Universal Healer",        icona:"💚", trigger:"entry",
      desc:"On entry: team full HP/MP, all DEF +50%.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,hp:p.stats.maxHp,mp:p.stats.maxMp,physDef:Math.floor(p.stats.physDef*1.5),imagDef:Math.floor(p.stats.imagDef*1.5),primDef:Math.floor(p.stats.primDef*1.5)}})),nemico:n }) },
    { id:"life_weave",         nome:"Life Weave",              icona:"🌱", trigger:"passive",
      desc:"Passive: team regenerates 5% MaxHP per turn.",
      applica:(team,n)=>({ team:team.map(p=>({...p,_hpRegenRate:0.05})),nemico:n }) },
    { id:"healing_field",      nome:"Healing Field",           icona:"🌿", trigger:"passive",
      desc:"Passive: team receives 10% damage reduction. On switch-in: target ally +20% MaxHP.",
      applica:(team,n)=>({ team:team.map(p=>({...p,_dmgReduction:0.10})),nemico:n }) },
    { id:"guardian_link",      nome:"Guardian Link",           icona:"🔗", trigger:"passive",
      desc:"If Guardial is in team: team DEF +20% more.",
      applica:(team,n)=>{ const has=team.some(p=>p.id==="guardial"||p.id==="pgg_guardial"); return { team:has?team.map(p=>({...p,stats:{...p.stats,physDef:Math.floor(p.stats.physDef*1.20),imagDef:Math.floor(p.stats.imagDef*1.20),primDef:Math.floor(p.stats.primDef*1.20)}})):team,nemico:n }; } },
  ],
  sapphiria: [
    { id:"hyperion_dna",       nome:"Hyperion DNA",            icona:"💎", trigger:"entry",
      desc:"On entry: own PrimATK ×2.5, ATK +30%, CRIT +15%.",
      applica:(team,n)=>({ team:team.map(p=>p.id==="sapphiria"?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*2.5),physAtk:Math.floor(p.stats.physAtk*1.30),imagAtk:Math.floor(p.stats.imagAtk*1.30),critRate:Math.min(100,p.stats.critRate+15)}}:p),nemico:n }) },
    { id:"general_command_pass",nome:"General's Resolve",      icona:"🎖️", trigger:"on_kill",
      desc:"On kill: team ATK +10% stacking.",
      applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,physAtk:Math.floor(p.stats.physAtk*1.10),imagAtk:Math.floor(p.stats.imagAtk*1.10)}})),nemico:n }) },
    { id:"supreme_general",    nome:"Supreme General",         icona:"🎯", trigger:"passive",
      desc:"Passive: all CRIT hits deal +25% extra damage.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,_primDmgBonus:0.25}:p),nemico:n }) },
    { id:"dna_link",           nome:"DNA Link",                icona:"🧬", trigger:"passive",
      desc:"If Hyperion is in team: own PrimATK +40%.",
      applica:(team,n,self)=>{ const has=team.some(p=>p.id==="hyperion"); return { team:has?team.map(p=>p.id==="sapphiria"?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*1.40)}}:p):team,nemico:n }; } },
  ],
  solitaria: [
    { id:"border_walker",      nome:"Border Walker",           icona:"🌒", trigger:"entry",
      desc:"On entry: DEF +60%, enemy ATK −35%, SPD +2.",
      applica:(team,n)=>({ team:team.map(p=>p.id==="solitaria"?{...p,stats:{...p.stats,physDef:Math.floor(p.stats.physDef*1.6),imagDef:Math.floor(p.stats.imagDef*1.6),primDef:Math.floor(p.stats.primDef*1.6),spd:p.stats.spd+2}}:p),nemico:{...n,physAtk:Math.floor(n.physAtk*0.65),imagAtk:Math.floor(n.imagAtk*0.65),primAtk:Math.floor(n.primAtk*0.65)} }) },
    { id:"shadow_step",        nome:"Shadow Step",             icona:"👣", trigger:"passive",
      desc:"Passive: 20% chance to evade enemy attack.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,_evadeChance:0.20}:p),nemico:n }) },
    { id:"void_absorption",    nome:"Void Absorption",         icona:"⬛", trigger:"on_hit",
      desc:"On hit: absorb 8% of damage received as HP.",
      applica:(team,n,self)=>({ team,nemico:n }) },
    { id:"companion_link",     nome:"Companion Link",          icona:"🤝", trigger:"passive",
      desc:"If Nemona is in team: own ImagATK +35%.",
      applica:(team,n,self)=>{ const has=team.some(p=>p.id==="nemona"); return { team:has?team.map(p=>p.id==="solitaria"?{...p,stats:{...p.stats,imagAtk:Math.floor(p.stats.imagAtk*1.35)}}:p):team,nemico:n }; } },
  ],
  vespera: [
    { id:"astral_seal_release",nome:"Astral Seal Release",     icona:"🌙", trigger:"entry",
      desc:"On entry: enemy all DEF −55%, own ImagATK ×2.",
      applica:(team,n)=>({ team:team.map(p=>p.id==="vespera"?{...p,stats:{...p.stats,imagAtk:Math.floor(p.stats.imagAtk*2)}}:p),nemico:{...n,physDef:Math.floor(n.physDef*0.45),imagDef:Math.floor(n.imagDef*0.45),primDef:Math.floor(n.primDef*0.45)} }) },
    { id:"starfall",           nome:"Starfall",                icona:"💫", trigger:"on_attack",
      desc:"On attack: 25% chance to trigger bonus Astral hit for 50% ImagATK.",
      applica:(team,n,self)=>({ team,nemico:n,_astralHit:Math.random()<0.25 }) },
    { id:"astral_precision",   nome:"Astral Precision",        icona:"🌟", trigger:"passive",
      desc:"Passive: CRIT rate +15%. ImagATK hits have 20% chance to apply a secondary Astral hit.",
      applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,critRate:Math.min(100,p.stats.critRate+15)}}:p),nemico:n }) },
    { id:"seal_link",          nome:"Seal Link",               icona:"🔗", trigger:"passive",
      desc:"If Guardial is in team: enemy DEF −20% more.",
      applica:(team,n)=>{ const has=team.some(p=>["guardial","pgg_guardial"].includes(p.id)); return { team,nemico:has?{...n,physDef:Math.floor(n.physDef*0.80),imagDef:Math.floor(n.imagDef*0.80),primDef:Math.floor(n.primDef*0.80)}:n }; } },
  ],
};

// ════════════════════════════════════════════════════════════
// PRIMORDIAL ABILITIES — Solo per i 5 CDCD (UP)
// Usabile UNA volta per battaglia. Effetti devastanti.
// ════════════════════════════════════════════════════════════
const PRIMORDIAL_ABILITIES = {
  hyperion: {
    id:"infinito_etereo_ex", nome:"Infinito Etereo EX", icona:"⚡👑", tipo:"primordial",
    moltiplicatore: 50.0, mp: 0,
    desc:"PRIMORDIAL ABILITY — Hyperion shatters the fabric of existence. Deals ×50 PrimATK damage, ignores all defenses, sets field to Astral Domain. Once per battle.",
    ignoresDef: true, fieldEffect: "astral_domain",
  },
  guardial: {
    id:"supernova_astrale_ex", nome:"Supernova Astrale EX", icona:"🌟💥", tipo:"primordial",
    moltiplicatore: 40.0, mp: 0,
    desc:"PRIMORDIAL ABILITY — The Primordial Goddess detonates a stellar supernova. ×40 PrimATK, restores full HP to team, all enemy stats −70%. Once per battle.",
    ignoresDef: true, teamHeal: true, enemyDebuff: 0.30,
  },
  nemona: {
    id:"vuoto_incontrollato_ex", nome:"Vuoto Incontrollato EX", icona:"🌑💀", tipo:"primordial",
    moltiplicatore: 45.0, mp: 0,
    desc:"PRIMORDIAL ABILITY — The Queen of Chaos unleashes the uncontrolled Void. ×45 ImagATK damage ignoring all defenses, inflicts permanent CRIT lock and Bleed. Once per battle.",
    ignoresDef: true, tipo_danno:"imaginary", applica_extra:(team,n)=>({team,nemico:{...n,critRate:0,_bleedStacks:5}}),
  },
  xeratius: {
    id:"buio_apocalittico_ex", nome:"Buio Apocalittico EX", icona:"🕳️☠️", tipo:"primordial",
    moltiplicatore: 60.0, mp: 0,
    desc:"PRIMORDIAL ABILITY — Xeratius opens a singularity that annihilates reality. ×60 PrimATK, penetrates 100% of defenses, sets field to Void Collapse. Self ATK −50% next turn (cost). Once per battle.",
    ignoresDef: true, fieldEffect: "void_collapse", selfCost: { physAtk:0.5, imagAtk:0.5 },
  },
  obsidia: {
    id:"absolute_zero_throne_ex", nome:"Absolute Zero Throne EX", icona:"👑🖤", tipo:"primordial",
    moltiplicatore: 55.0, mp: 0,
    desc:"PRIMORDIAL ABILITY — Obsidia rewrites the laws of combat itself. ×55 PrimATK, enemy is Frozen (skips 2 turns), team gains Sovereign Immunity (immune to damage for 1 turn). Once per battle.",
    ignoresDef: true, freezeEnemy: 2, teamImmunity: 1,
  },
};

const buildChar = (id, nome, rarità, affinità, ruolo, desc, atk, def, hp, spd, critRate, mp, mosse, lore, imgEmoji, forme = null, primAtkOverride = null, primDefOverride = null, extra = {}) => {
  const isCDCD = CDCD_IDS.includes(id);
  const isUP   = UP_IDS.includes(id);
  const primMult = isCDCD ? 0.6 : 0.05;
  const isUUP  = UUP_IDS.includes(id);
  const rarFinal = isUUP ? "UUP" : isUP ? "UP" : rarità;
  return {
    id, nome, rarità: rarFinal, affinità, ruolo, desc, lore, imgEmoji, forme,
    // Single passiva per compatibilità legacy (prima entrata)
    passiva: PASSIVE_DB[id] || null,
    // Array di passive (new system: UP=6, UR=3, altri=1)
    passives: extra.passives || (PASSIVE_DB[id] ? [PASSIVE_DB[id]] : []),
    // Primordial Ability (solo UP — usabile una volta per battaglia)
    primordialAbility: extra.primordialAbility || null,
    // Ultimate charge progress (0-100)
    ultimateCharge: 0,
    // Link Ability: { partner: id, nome, desc, bonus: fn }
    linkAbility: extra.linkAbility || null,
    stats: {
      hp, maxHp: hp, mp: mp || 100, maxMp: mp || 100,
      physAtk: atk, physDef: def,
      imagAtk: Math.floor(atk * 0.8), imagDef: Math.floor(def * 0.8),
      primAtk: primAtkOverride !== null ? primAtkOverride : Math.floor(atk * primMult),
      primDef: primDefOverride !== null ? primDefOverride : Math.floor(def * primMult),
      spd, critRate,
      ultimateCharge: 0,
    },
    mosse: mosse || [],
    livello: 1, stelle: 1, ottenuto: false, inTeam: false,
    formaAttiva: null,
    primordialUsed: false, // traccia se PA già usata in questa battaglia
    _extra: extra || null, // mantiene passives e linkAbility per accesso in battaglia
  };
};

const PERSONAGGI_DB = [
  // ===== CDCD / INCREATI (UR) =====
  buildChar("hyperion", "Hyperion", "UP", AFFINITA.CDCD, "Attaccante", "Il Primordiale della Creazione",
    9500, 8000, 95000, 3, 95, 0,
    [
      { nome: "Ethereal Strike", tipo: "physical", moltiplicatore: 2.8, mp: 0, desc: "Colpo eterico devastante" },
      { nome: "Fate Manipulation", tipo: "imaginary", moltiplicatore: 3.5, mp: 0, desc: "Altera il destino del nemico" },
      { nome: "Aura Crown", tipo: "buff_all", moltiplicatore: 0, mp: 0, desc: "Corona dell'Aura — PrimATK team +50%, VEL +2, CRIT +20%." },
      { nome: "Ethereal Blessing", tipo: "heal_buff", moltiplicatore: 0, mp: 0, desc: "Benedizione Eterea — cura il 50% MaxHP di tutto il team e aumenta tutte le DEF del 60%. Nessun danno." },
      { nome: "Supreme King Judgement", tipo: "primordial", moltiplicatore: 6.0, mp: 0, desc: "Giudizio del Re Supremo" },
      { nome: "Infinito Etereo", tipo: "primordial", moltiplicatore: 25.0, mp: 0, desc: "ATTACCO SUPREMO — annichilisce la realtà intera" },
    ],
    "Signore della Creazione, colui che ha tessuto il primo filo del Multiverso dall'eterno silenzio.", "⚡", [
      { id: "oblivion", nome: "Oblivion Hyperion", req: "Sconfiggi 50 nemici con Hyperion", stats: { hp: 350000, maxHp: 350000, mp: 0, maxMp: 0, physAtk: 45000, physDef: 38000, imagAtk: 42000, imagDef: 35000, primAtk: 58000, primDef: 48000, spd: 7, critRate: 100 }, mosse: [
        { nome: "Oblivion Crush", tipo: "primordial", moltiplicatore: 35.0, mp: 0, desc: "Distruzione assoluta" },
        { nome: "Regal Outrage", tipo: "primordial", moltiplicatore: 50.0, mp: 0, desc: "Ira regale — forza pura che abbatte ogni difesa" },
        { nome: "Eternal Wrath", tipo: "physical", moltiplicatore: 28.0, mp: 0, desc: "Ira eterna — colpo fisico devastante" },
      ]},
      { id: "astral", nome: "Astral Hyperion", req: "Ottieni 5 frammenti Astrali", stats: { hp: 280000, maxHp: 280000, mp: 0, maxMp: 0, physAtk: 38000, physDef: 32000, imagAtk: 44000, imagDef: 38000, primAtk: 52000, primDef: 44000, spd: 5, critRate: 99 }, mosse: [
        { nome: "Astral Fragments", tipo: "primordial", moltiplicatore: 30.0, mp: 0, desc: "Frammenti astrali che distruggono la realtà" },
        { nome: "Star Annihilation", tipo: "primordial", moltiplicatore: 42.0, mp: 0, desc: "Annientamento stellare totale" },
        { nome: "Cosmic Override", tipo: "imaginary", moltiplicatore: 25.0, mp: 0, desc: "Sovrascrittura cosmica" },
      ]},
    ]
  ),
  buildChar("guardial", "Guardial", "UP", AFFINITA.CDCD, "Difensore/Support", "La Dea Primordiale — ultima Stellarius",
    9000, 9500, 99000, 1, 100, 0,
    [
      { nome: "Oblige Spell", tipo: "oblige", moltiplicatore: 0, mp: 0, desc: "Incantesimo dell'Obbligo Assoluto — raddoppia TUTTE le stat di Guardial e dimezza quelle del nemico. Nessun danno." },
      { nome: "Reverse Life", tipo: "heal", moltiplicatore: 0, mp: 0, desc: "Inverte il flusso vitale — ripristina l'HP di tutto il team al massimo. Nessun danno." },
      { nome: "Lost Universe", tipo: "primordial", moltiplicatore: 8.0, mp: 0, desc: "Proietta il nemico in un universo perduto — danno primordiale" },
      { nome: "Ancient Force", tipo: "primordial", moltiplicatore: 7.0, mp: 0, desc: "Forza antica primordiale" },
      { nome: "Supernova Astrale", tipo: "primordial", moltiplicatore: 15.0, mp: 0, desc: "ATTACCO SUPREMO — esplosione di energia astrale" },
    ],
    "Dea Primordiale, Imperatrice Suprema, ultima Stellarius. I suoi occhi viola/rosa custodiscono la memoria dell'universo.", "🌟"
  ),
  buildChar("nemona", "Nemona", "UP", AFFINITA.CDCD, "Attaccante/Debuffer", "Regina del Caos e degli Inferi",
    9200, 7500, 90000, 4, 92, 0,
    [
      { nome: "Voodoo Hex", tipo: "debuff_atk", moltiplicatore: 0, mp: 0, desc: "Maledizione Voodoo — ATK fisico e immaginario nemico −50%. Nessun danno." },
      { nome: "Chaos Shatter", tipo: "debuff_def", moltiplicatore: 0, mp: 0, desc: "Frantuma Difese — TUTTE le DEF nemiche −60%. Nessun danno." },
      { nome: "Demon's Embrace", tipo: "heal_buff", moltiplicatore: 0, mp: 0, desc: "Abbraccio Demoniaco — cura il 35% MaxHP del team e aumenta ImagATK +70%. Nessun danno." },
      { nome: "Blood-Voodoo Curse", tipo: "imaginary", moltiplicatore: 5.5, mp: 0, desc: "Maledizione voodoo — danno immaginario potenziato" },
      { nome: "Tridente Rosso", tipo: "physical", moltiplicatore: 6.0, mp: 0, desc: "Tridente cremisi devastante" },
      { nome: "Vuoto Incontrollato", tipo: "primordial", moltiplicatore: 13.0, mp: 0, desc: "ATTACCO SUPREMO — il vuoto inghiotte tutto" },
    ],
    "Ex regina degli Inferi, signora dell'antimatteria e delle maledizioni. Madre di Cole e Aurora.", "🌑", [
      { id: "primal", nome: "Primal Nightmare", req: "Usa Vuoto Incontrollato 10 volte", stats: { hp: 310000, maxHp: 310000, mp: 0, maxMp: 0, physAtk: 42000, physDef: 30000, imagAtk: 48000, imagDef: 35000, primAtk: 56000, primDef: 40000, spd: 8, critRate: 97 }, mosse: [
        { nome: "Nightmare Eruption", tipo: "primordial", moltiplicatore: 38.0, mp: 0, desc: "Eruzione dell'incubo primordiale" },
        { nome: "Chaos Unleashed", tipo: "primordial", moltiplicatore: 52.0, mp: 0, desc: "Caos scatenato — devastazione totale" },
        { nome: "Blood Apocalypse", tipo: "imaginary", moltiplicatore: 30.0, mp: 0, desc: "Apocalisse di sangue" },
      ]},
      { id: "caos", nome: "Caos Revolution", req: "Sconfiggi 30 boss con Nemona", stats: { hp: 260000, maxHp: 260000, mp: 0, maxMp: 0, physAtk: 36000, physDef: 28000, imagAtk: 44000, imagDef: 33000, primAtk: 50000, primDef: 38000, spd: 9, critRate: 95 }, mosse: [
        { nome: "Revolution Burst", tipo: "primordial", moltiplicatore: 32.0, mp: 0, desc: "Esplosione rivoluzionaria che abbatte ogni limite" },
        { nome: "Dark Spiral", tipo: "imaginary", moltiplicatore: 28.0, mp: 0, desc: "Spirale oscura del caos" },
        { nome: "Anarchy Surge", tipo: "physical", moltiplicatore: 22.0, mp: 0, desc: "Ondata dell'anarchia" },
      ]},
    ]
  ),
  buildChar("xeratius", "Xeratius", "UP", AFFINITA.CDCD, "Attaccante Primordiale", "Il Primordiale della Distruzione — pura forza offensiva, difese sacrificate",
    30000, 2500, 70000, 7, 99, 0,
    [
      { nome: "Entropy Debuff", tipo: "debuff_full", moltiplicatore: 0, mp: 0, desc: "Entropia Totale — TUTTE le stat nemiche −40%. Nessun danno." },
      { nome: "Void Shroud", tipo: "fortify", moltiplicatore: 0, mp: 0, desc: "Mantello del Vuoto — PrimATK proprio ×2, PrimDEF propria ×3. Nessun danno." },
      { nome: "Black Hole Strike", tipo: "primordial", moltiplicatore: 8.0, mp: 0, desc: "Colpo di buco nero — danno primordiale puro" },
      { nome: "Inverse Magic", tipo: "imaginary", moltiplicatore: 6.5, mp: 0, desc: "Magia inversa — ribalta le difese del nemico" },
      { nome: "Void Collapse", tipo: "primordial", moltiplicatore: 10.0, mp: 0, desc: "Collasso del vuoto — distrugge la realtà" },
      { nome: "Buio Apocalittico", tipo: "primordial", moltiplicatore: 22.0, mp: 0, desc: "ATTACCO SUPREMO — buco nero apocalittico (vulnerabile dopo l'uso)" },
    ],
    "Primordiale della Distruzione. Statistiche offensive al massimo, difese quasi inesistenti. Il suo Buio Apocalittico consuma interi piani di esistenza.", "🕳️",
    null, 28000, 1800
  ),
  buildChar("obsidia", "Obsidia", "UP", AFFINITA.CDCD, "Controllo/Support", "La Sovrana Assoluta",
    8500, 9800, 98000, 2, 96, 0,
    [
      { nome: "Black Throne", tipo: "debuff_full", moltiplicatore: 0, mp: 0, desc: "Trono Nero — Giuramento ontologico: TUTTE le stat nemiche −40%. Nessun danno." },
      { nome: "Dark Sovereignty", tipo: "buff_all", moltiplicatore: 0, mp: 0, desc: "Sovranità Oscura — stat team +40%, ATK nemico −30%. Nessun danno." },
      { nome: "Sovereign Vow", tipo: "fortify", moltiplicatore: 0, mp: 0, desc: "Giuramento Sovrano — tutte le DEF team ×2.5, PrimATK team +80%. Nessun danno." },
      { nome: "Sovereign Rewrite", tipo: "primordial", moltiplicatore: 9.0, mp: 0, desc: "Riscrive la realtà del combattimento" },
      { nome: "Crimson Decree", tipo: "imaginary", moltiplicatore: 5.5, mp: 0, desc: "Decreto cremisi" },
      { nome: "Absolute Zero Throne", tipo: "primordial", moltiplicatore: 16.0, mp: 0, desc: "ATTACCO SUPREMO — trono dello zero assoluto" },
    ],
    "Sovrana Assoluta, porta ali rosso-scuro e scettro con teschio. Condivide rispetto reciproco con Guardial.", "👑", [
      { id: "absolute", nome: "Absolute Sovereign", req: "Vinci 20 battaglie con Obsidia nel team", stats: { hp: 380000, maxHp: 380000, mp: 0, maxMp: 0, physAtk: 40000, physDef: 55000, imagAtk: 42000, imagDef: 52000, primAtk: 62000, primDef: 68000, spd: 4, critRate: 100 }, mosse: [
        { nome: "Absolute Dominion", tipo: "primordial", moltiplicatore: 45.0, mp: 0, desc: "Dominio assoluto su tutto il piano d'esistenza" },
        { nome: "Sovereign Erasure", tipo: "primordial", moltiplicatore: 60.0, mp: 0, desc: "Cancellazione sovrana — nega l'esistenza del nemico" },
        { nome: "Throne of Nothingness", tipo: "imaginary", moltiplicatore: 38.0, mp: 0, desc: "Trono del Nulla — controllo assoluto" },
      ]},
    ]
  ),

  // ===== HYPERION: ETERNAL MONARCH & GUARDIAL: PERFECT DOMINATRIX =====
  buildChar("hyperion_eternal", "Hyperion: Eternal Monarch", "UP", AFFINITA.CDCD, "DPS Primordiale Assoluto",
    "La forma suprema di Hyperion — il Re Eterno che ridefinisce la creazione stessa.",
    90000, 15000, 320000, 6, 100, 0,
    [
      { nome:"Monarch's Edict",           tipo:"prim_atk_double", moltiplicatore:0,    mp:0, desc:"Decreto del Monarca — PrimATK tutto il team ×2 per questo turno. Non infligge danno." },
      { nome:"Eternal Dominion",          tipo:"prim_atk_self_x3",moltiplicatore:0,    mp:0, desc:"Dominio Eterno — PrimATK proprio ×3. Non infligge danno." },
      { nome:"Creation Strike",           tipo:"primordial",       moltiplicatore:22.0, mp:0, desc:"Colpo della Creazione — danno primordiale puro amplificato dai bonus." },
      { nome:"Sovereign Annihilation",    tipo:"primordial",       moltiplicatore:35.0, mp:0, desc:"Annientamento Sovrano — ignora tutte le difese. Penetrazione totale.", ignoresDef:true },
      { nome:"Absolute Genesis",          tipo:"primordial",       moltiplicatore:55.0, mp:0, desc:"Genesi Assoluta — il colpo del Monarca Eterno. Critico garantito.", forcedCrit:true },
      { nome:"Infinito Eterno — Eternal", tipo:"primordial",       moltiplicatore:90.0, mp:0, desc:"SUPREMO — Infinito Eterno nella sua forma assoluta. Annulla l'esistenza.", ignoresDef:true, forcedCrit:true },
    ],
    "La forma definitiva di Hyperion. Quando il Monarca Eterno e l'Imperatrice Suprema combattono insieme, l'Assoluto si manifesta.", "⚡",
    null, 90000, 15000,
    {
      passives:[
        { id:"eternal_monarch_aura",   nome:"Eternal Monarch Aura",    icona:"👑", trigger:"entry",
          desc:"On entry: PrimATK di tutto il team ×2 (applicato esponenzialmente per ogni CDCD presente).",
          applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*2)}})), nemico:n }) },
        { id:"creation_overflow",      nome:"Creation Overflow",        icona:"🌌", trigger:"passive",
          desc:"Passive: PrimATK proprio ×1.8 ogni volta che questa passiva viene valutata.",
          applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*1.8)}}:p), nemico:n }) },
        { id:"sovereign_exponential",  nome:"Sovereign Exponential",    icona:"📈", trigger:"passive",
          desc:"Passive: se Guardial:PD è nel team, tutti i CDCD guadagnano PrimATK ×3.",
          applica:(team,n)=>{ const hasPD=team.some(p=>p.id==="guardial_perfect"); return { team: hasPD?team.map(p=>["hyperion","guardial","nemona","xeratius","obsidia","hyperion_eternal","guardial_perfect"].includes(p.id)?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*3)}}:p):team, nemico:n }; } },
        { id:"monarch_defpen",         nome:"Monarch's Veil Piercer",   icona:"🗡️", trigger:"passive",
          desc:"Passive: ignora il 70% di tutte le difese nemiche in calcolo danno.",
          applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,_defPen:0.70}:p), nemico:n }) },
        { id:"eternal_rebirth",        nome:"Eternal Rebirth",          icona:"♾️", trigger:"on_hit",
          desc:"On hit: +20 Ultimate charge e PrimATK proprio +15% cumulativo.",
          applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,ultimateCharge:Math.min(100,(p.stats.ultimateCharge||0)+20),primAtk:Math.floor(p.stats.primAtk*1.15)}}:p), nemico:n }) },
        { id:"creation_sovereignty",   nome:"Creation Sovereignty",     icona:"🔱", trigger:"on_kill",
          desc:"On kill: team PrimATK ×2, HP pieno a tutti.",
          applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*2),hp:p.stats.maxHp}})), nemico:n }) },
      ],
      linkAbility:{
        id:"absolute_link_monarch", nome:"Link: Perfect Dominatrix", partnerId:"guardial_perfect", icona:"🔗",
        desc:"Se Guardial:PD è nel team attivo: PrimATK di entrambi ×4, team +50% a tutte le stat, CRIT 100%.",
        logMsg:"🔗 The bond between the Monarch and the Empress fuels the Absolute.",
        applica:(team,n)=>{ const hasPD=team.some(p=>p.id==="guardial_perfect"); if(!hasPD) return {team,nemico:n};
          return { team:team.map(p=>["hyperion_eternal","guardial_perfect"].includes(p.id)
            ?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*4),physAtk:Math.floor(p.stats.physAtk*1.5),imagAtk:Math.floor(p.stats.imagAtk*1.5),physDef:Math.floor(p.stats.physDef*1.5),imagDef:Math.floor(p.stats.imagDef*1.5),primDef:Math.floor(p.stats.primDef*1.5),hp:p.stats.maxHp,critRate:100}}
            :{...p,stats:{...p.stats,physAtk:Math.floor(p.stats.physAtk*1.5),imagAtk:Math.floor(p.stats.imagAtk*1.5),primAtk:Math.floor(p.stats.primAtk*1.5),physDef:Math.floor(p.stats.physDef*1.5),imagDef:Math.floor(p.stats.imagDef*1.5),primDef:Math.floor(p.stats.primDef*1.5)}}), nemico:n };
        }
      }
    }
  ),

  buildChar("guardial_perfect", "Guardial: Perfect Dominatrix", "UP", AFFINITA.CDCD, "Difensore/DPS Primordiale",
    "L'Imperatrice Suprema nella sua forma assoluta. Dea, Padrona, Mia Signora — redirige ogni forza e risponde con potere senza limiti.",
    60000, 95000, 380000, 3, 100, 0,
    [
      { nome:"Oblige Spell — Absolute",     tipo:"oblige",         moltiplicatore:0,    mp:0, desc:"Incantesimo dell'Obbligo Assoluto — proprie stat ×2, stat nemico ÷2." },
      { nome:"Stellar Redirect",            tipo:"taunt",          moltiplicatore:0,    mp:0, desc:"Redirezionamento Stellare — tutti gli attacchi nemici si rivolgono su di lei. DEF propria ×4." },
      { nome:"Perfect Shield",              tipo:"first_nullify",  moltiplicatore:0,    mp:0, desc:"Scudo Perfetto — il prossimo danno ricevuto è completamente annullato." },
      { nome:"Empress Strike",              tipo:"primordial",     moltiplicatore:24.0, mp:0, desc:"Colpo dell'Imperatrice — PrimATK devastante con difese intatte." },
      { nome:"Dominion Crush",              tipo:"primordial",     moltiplicatore:38.0, mp:0, desc:"Schiacciamento del Dominio — forza primordiale concentrata. Ignora le difese.", ignoresDef:true },
      { nome:"Supernova Astrale — Perfect", tipo:"primordial",     moltiplicatore:85.0, mp:0, desc:"SUPREMO — Supernova Astrale nella forma assoluta. Trascende ogni difesa.", ignoresDef:true, forcedCrit:true },
    ],
    "Dea, Padrona, Mia Signora, Imperatrice Suprema. Ultima Stellarius nella sua forma più pura.", "💜",
    null, 60000, 95000,
    {
      passives:[
        { id:"perfect_taunt",          nome:"Perfect Taunt",           icona:"🛡️", trigger:"entry",
          desc:"On entry: tutti gli attacchi nemici vengono reindirizzati su di lei. DEF ×3.",
          applica:(team,n)=>({ team:team.map(p=>p.id==="guardial_perfect"?{...p,tauntAttivo:true,stats:{...p.stats,physDef:Math.floor(p.stats.physDef*3),imagDef:Math.floor(p.stats.imagDef*3),primDef:Math.floor(p.stats.primDef*3)}}:{...p,tauntAttivo:false}), nemico:n }) },
        { id:"first_nullify",          nome:"First Impact Nullifier",  icona:"🚫", trigger:"passive",
          desc:"Passive: il primo danno subito in battaglia è completamente annullato.",
          applica:(team,n)=>({ team:team.map(p=>p.id==="guardial_perfect"?{...p,_firstHitNullify:true}:p), nemico:n }) },
        { id:"counter_defense_double", nome:"Counter Defense Double",  icona:"⚡", trigger:"on_hit",
          desc:"On hit: ogni volta che viene colpita, DEF di tutto il team ×2.",
          applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,physDef:Math.floor(p.stats.physDef*2),imagDef:Math.floor(p.stats.imagDef*2),primDef:Math.floor(p.stats.primDef*2)}})), nemico:n }) },
        { id:"cdcd_empress_aura",      nome:"CDCD Empress Aura",       icona:"💫", trigger:"passive",
          desc:"Passive: tutti i CDCD nel team (inclusa lei) +50% a tutte le statistiche.",
          applica:(team,n)=>{ const CDCD_IDS=["hyperion","guardial","nemona","xeratius","obsidia","hyperion_eternal","guardial_perfect"]; return { team:team.map(p=>CDCD_IDS.includes(p.id)?{...p,stats:{...p.stats,physAtk:Math.floor(p.stats.physAtk*1.5),imagAtk:Math.floor(p.stats.imagAtk*1.5),primAtk:Math.floor(p.stats.primAtk*1.5),physDef:Math.floor(p.stats.physDef*1.5),imagDef:Math.floor(p.stats.imagDef*1.5),primDef:Math.floor(p.stats.primDef*1.5),maxHp:Math.floor(p.stats.maxHp*1.5),hp:Math.min(Math.floor(p.stats.maxHp*1.5),Math.floor(p.stats.hp*1.5)),spd:p.stats.spd+3,critRate:Math.min(100,p.stats.critRate+20)}}:p), nemico:n }; } },
        { id:"absolute_stellar_dps",   nome:"Absolute Stellar DPS",    icona:"🌟", trigger:"passive",
          desc:"Passive: PrimATK proprio ×2 e _primDmgBonus +80%.",
          applica:(team,n,self)=>({ team:team.map(p=>p.id===self?.id?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*2)},_primDmgBonus:(p._primDmgBonus||0)+0.80}:p), nemico:n }) },
        { id:"empress_vengeance",      nome:"Empress Vengeance",        icona:"🔥", trigger:"on_kill",
          desc:"On kill: HP pieno a tutti, PrimATK team ×2.",
          applica:(team,n)=>({ team:team.map(p=>({...p,stats:{...p.stats,hp:p.stats.maxHp,primAtk:Math.floor(p.stats.primAtk*2)}})), nemico:n }) },
      ],
      linkAbility:{
        id:"absolute_link_empress", nome:"Link: Eternal Monarch", partnerId:"hyperion_eternal", icona:"🔗",
        desc:"Se Hyperion:EM è nel team attivo: PrimATK entrambi ×4, PrimDEF team ×3, +50% stat intero team.",
        logMsg:"🔗 The bond between the Monarch and the Empress fuels the Absolute.",
        applica:(team,n)=>{ const hasEM=team.some(p=>p.id==="hyperion_eternal"); if(!hasEM) return {team,nemico:n};
          return { team:team.map(p=>["hyperion_eternal","guardial_perfect"].includes(p.id)
            ?{...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*4),physDef:Math.floor(p.stats.physDef*2),imagDef:Math.floor(p.stats.imagDef*2),primDef:Math.floor(p.stats.primDef*3),hp:p.stats.maxHp,critRate:100}}
            :{...p,stats:{...p.stats,physAtk:Math.floor(p.stats.physAtk*1.5),imagAtk:Math.floor(p.stats.imagAtk*1.5),primAtk:Math.floor(p.stats.primAtk*1.5),physDef:Math.floor(p.stats.physDef*1.5),imagDef:Math.floor(p.stats.imagDef*1.5),primDef:Math.floor(p.stats.primDef*3)}}), nemico:n };
        }
      }
    }
  ),

  // ===== PERSONAGGI UR POTENZIATI =====
  buildChar("thalirira", "Thalirira", "UR", AFFINITA.ASTRALE, "Attaccante/Support", "Regina di Solaria, Sword Queen immortale",
    8800, 7800, 88000, 6, 94, 80,
    [
      { nome: "Solar Blade", tipo: "physical", moltiplicatore: 3.5, mp: 20, desc: "Lama solare devastante" },
      { nome: "Queen's Guard", tipo: "buff_all", moltiplicatore: 0, mp: 25, desc: "Guardia Regale — ATK fisico team +50%, VEL +3. Nessun danno." },
      { nome: "Solar Blessing", tipo: "heal_buff", moltiplicatore: 0, mp: 30, desc: "Benedizione Solare — cura il 40% MaxHP del team, PhysATK proprio ×1.8. Nessun danno." },
      { nome: "Residual Attack", tipo: "imaginary", moltiplicatore: 4.8, mp: 30, desc: "Attacco residuale che persiste" },
      { nome: "Stellar Slash", tipo: "physical", moltiplicatore: 5.5, mp: 40, desc: "Fendente stellare" },
      { nome: "Supreme Radiance", tipo: "primordial", moltiplicatore: 10.0, mp: 60, desc: "Fulgore supremo — attacco definitivo" },
    ],
    "Figlia immortale di Guardial e Hyperion. Regina di Solaria, la sua spada non conosce sconfitta.", "⚔️"
  ),
  buildChar("morgana_rivelata", "Morgana Rivelata", "UR", AFFINITA.ARCANISTA, "Maga Universale", "Morgana nel suo stato di rivelazione",
    8200, 7200, 82000, 8, 92, 200,
    [
      { nome: "Universal Weave", tipo: "buff_all", moltiplicatore: 0, mp: 35, desc: "Tesse i Fili — ImagATK +70%, PrimATK +50% per tutto il team. Nessun danno." },
      { nome: "Arcane Veil", tipo: "buff_def", moltiplicatore: 0, mp: 30, desc: "Velo Arcano — DEF di tutto il team ×2, cura 25% MaxHP. Nessun danno." },
      { nome: "Revelation Burst", tipo: "imaginary", moltiplicatore: 4.2, mp: 30, desc: "Esplosione della rivelazione" },
      { nome: "Summon Cascade", tipo: "imaginary", moltiplicatore: 5.0, mp: 40, desc: "Cascata di evocazioni" },
      { nome: "Arcane Transcendence", tipo: "primordial", moltiplicatore: 7.0, mp: 50, desc: "Trascendenza arcana" },
      { nome: "Final Revelation", tipo: "primordial", moltiplicatore: 12.0, mp: 80, desc: "Rivelazione finale — potere illimitato" },
    ],
    "La vera forma di Morgana, risvegliata dalla forza del Summon System. La sua magia supera ogni limite.", "✨"
  ),
  buildChar("nina", "Nina", "UR", AFFINITA.BIOMORFO, "Support/Healer Elite", "Comanda tutte le energie eccetto Eterea e Astrale",
    6500, 8500, 75000, 7, 85, 180,
    [
      { nome: "Healing Field", tipo: "heal", moltiplicatore: 4.0, mp: 25, desc: "Campo guaritore — ripristina HP del team. Nessun danno." },
      { nome: "Barrier Shield", tipo: "buff_def", moltiplicatore: 0, mp: 30, desc: "Scudo Barriera — DEF fisica e immaginaria team +70%. Nessun danno." },
      { nome: "Absolute Mending", tipo: "heal", moltiplicatore: 0, mp: 40, desc: "Guarigione Assoluta — ripristina il 100% HP di tutto il team istantaneamente. Nessun danno." },
      { nome: "Universal Harmony", tipo: "heal_buff", moltiplicatore: 0, mp: 50, desc: "Armonia Universale — cura 40% MaxHP team, DEF +50%, MP pieno. Nessun danno." },
      { nome: "Energy Cascade", tipo: "imaginary", moltiplicatore: 3.0, mp: 20, desc: "Cascata di energia universale" },
      { nome: "Life Surge", tipo: "heal", moltiplicatore: 5.5, mp: 40, desc: "Ondata vitale — cura massiva" },
    ],
    "Comanda ogni forma di energia eccetto l'Eterea e l'Astrale. La sua Healing Field è considerata la guarigione più potente del Multiverso.", "💚"
  ),
  buildChar("sapphiria", "Sapphiria", "UR", AFFINITA.ETEREO, "Attaccante/Generale", "Suprema Generale, porta il DNA di Hyperion",
    8600, 8000, 80000, 7, 91, 120,
    [
      { nome: "General's Command", tipo: "buff_all", moltiplicatore: 0, mp: 30, desc: "Comando Supremo — ATK team +55%, PrimATK +40%. Nessun danno." },
      { nome: "Hyperion's Mantle", tipo: "fortify", moltiplicatore: 0, mp: 35, desc: "Manto di Hyperion — PrimATK proprio ×2, DEF team +50%, CRIT +25%. Nessun danno." },
      { nome: "Field Suppression", tipo: "debuff_full", moltiplicatore: 0, mp: 25, desc: "Soppressione del Campo — tutte le stat nemiche −35%. Nessun danno." },
      { nome: "Sapphire Strike", tipo: "physical", moltiplicatore: 3.8, mp: 25, desc: "Colpo di zaffiro cristallino" },
      { nome: "Hyperion's Legacy", tipo: "primordial", moltiplicatore: 6.0, mp: 45, desc: "Eredità di Hyperion" },
      { nome: "Crystal Annihilation", tipo: "primordial", moltiplicatore: 11.0, mp: 70, desc: "Annientamento cristallino" },
    ],
    "Porta il DNA di Hyperion nelle vene. Suprema Generale dell'esercito del Multiverso.", "💎"
  ),
  buildChar("solitaria", "Solitaria", "UR", AFFINITA.PSIONICO, "Attaccante/Support", "Sorella adottiva di Nemona, ex compagna di Guardial",
    8400, 7600, 78000, 8, 89, 130,
    [
      { nome: "Sister's Resolve", tipo: "buff_all", moltiplicatore: 0, mp: 25, desc: "Risolutezza Fraterna — HP team +30%, VEL +2. Nessun danno." },
      { nome: "Dark Companion", tipo: "debuff_full", moltiplicatore: 0, mp: 20, desc: "Compagna dell'Oscurità — TUTTE le stat nemiche −40%. Nessun danno." },
      { nome: "Void Shelter", tipo: "buff_def", moltiplicatore: 0, mp: 30, desc: "Rifugio del Vuoto — DEF team ×2.2, immunità parziale ai debuff avversari. Nessun danno." },
      { nome: "Solitary Edge", tipo: "physical", moltiplicatore: 3.6, mp: 20, desc: "Lama solitaria affilata" },
      { nome: "Void Bond", tipo: "imaginary", moltiplicatore: 4.0, mp: 30, desc: "Legame del vuoto" },
      { nome: "Eternal Solitude", tipo: "primordial", moltiplicatore: 9.0, mp: 65, desc: "Solitudine eterna — attacco definitivo" },
    ],
    "Sorella adottiva di Nemona, ex compagna fidata di Guardial. Cammina al confine tra luce e oscurità.", "🌒"
  ),
  buildChar("vespera", "Vespera", "UR", AFFINITA.ASTRALE, "Support/Attaccante", "Ex amica di Guardial, custode dell'Astral Seal",
    7800, 8200, 76000, 7, 87, 140,
    [
      { nome: "Star Barrier", tipo: "buff_def", moltiplicatore: 0, mp: 30, desc: "Barriera Stellare — danni ricevuti dal team −60%. Nessun danno." },
      { nome: "Vesper's Light", tipo: "heal", moltiplicatore: 3.0, mp: 25, desc: "Luce del Vespro — cura il team. Nessun danno." },
      { nome: "Astral Nullfield", tipo: "debuff_def", moltiplicatore: 0, mp: 35, desc: "Campo Astrale Nullo — tutte le DEF nemiche −55% e DEF team +40%. Nessun danno." },
      { nome: "Astral Seal", tipo: "imaginary", moltiplicatore: 4.5, mp: 35, desc: "Sigillo Astrale — blocca e danneggia" },
      { nome: "Twilight Strike", tipo: "physical", moltiplicatore: 3.4, mp: 20, desc: "Colpo crepuscolare" },
      { nome: "Sealed Cosmos", tipo: "primordial", moltiplicatore: 8.5, mp: 60, desc: "Cosmo sigillato — potere del sigillo svelato" },
    ],
    "Ex amica di Guardial, custodisce il misterioso Astral Seal. Il loro passato è avvolto nel silenzio.", "🌙"
  ),

  // ===== PERSONAGGIO SPECIALE: PGG (SBLOCCABILE MISSIONE LEGGENDARIA) =====
  buildChar("pgg_guardial", "Primordial Goddess Guardial", "UP", AFFINITA.CDCD, "PRIMORDIALE ASSOLUTA", "Forma assoluta della Dea Primordiale — contenuto end-game",
    99999, 9999, 99999, 1, 100, 0,
    [
      { nome: "Primordial Law", tipo: "fortify", moltiplicatore: 0, mp: 0, desc: "Legge Primordiale — tutte le stat di PGG ×3, nemico azzerato (DEF=0, SPD=0). Nessun danno." },
      { nome: "Star Requiem", tipo: "heal_buff", moltiplicatore: 0, mp: 0, desc: "Requiem Stellare — HP di tutto il team al massimo, DEF ×2, CRIT +50%. Nessun danno." },
      { nome: "Primordial Genesis", tipo: "primordial", moltiplicatore: 20.0, mp: 0, desc: "Genesi primordiale" },
      { nome: "Absolute Dominion of Stars", tipo: "primordial", moltiplicatore: 25.0, mp: 0, desc: "Dominio assoluto delle stelle" },
      { nome: "Reality Rewrite", tipo: "primordial", moltiplicatore: 30.0, mp: 0, desc: "Riscrittura della realtà" },
      { nome: "Lost Universe Absolute", tipo: "primordial", moltiplicatore: 35.0, mp: 0, desc: "Universo perduto assoluto" },
      { nome: "∞ Supernova Astrale Primordiale", tipo: "primordial", moltiplicatore: 99.0, mp: 0, desc: "∞ ATTACCO SUPREMO ASSOLUTO — oltre ogni limite" },
    ],
    "La forma assoluta di Guardial. Statistiche deliberatamente sbilanciate. Sblocca solo completando la Missione Leggendaria.", "🌠"
  ),

  // ===== PERSONAGGI FIGLI DEI CDCD =====
  buildChar("cole", "Cole", "SSR", AFFINITA.VUOTO, "Attaccante", "Figlio di Nemona e Hyperion",
    6800, 6200, 55000, 9, 88, 100,
    [
      { nome: "Chaos Blade", tipo: "physical", moltiplicatore: 2.8, mp: 20, desc: "Lama del caos" },
      { nome: "Dark Inheritance", tipo: "imaginary", moltiplicatore: 3.5, mp: 30, desc: "Eredità oscura dei genitori" },
      { nome: "Dual Nature Strike", tipo: "primordial", moltiplicatore: 5.0, mp: 40, desc: "Colpo della doppia natura" },
    ],
    "Figlio di Nemona e Hyperion. Porta in sé il caos della madre e la creazione del padre.", "🌀"
  ),
  buildChar("aurora", "Aurora", "SSR", AFFINITA.VUOTO, "Support/Attaccante", "Figlia di Nemona e Hyperion",
    6500, 6500, 52000, 8, 85, 110,
    [
      { nome: "Aurora Veil", tipo: "buff", moltiplicatore: 0, mp: 20, desc: "Velo aurorale protettivo" },
      { nome: "Dawn Strike", tipo: "physical", moltiplicatore: 2.6, mp: 15, desc: "Colpo dell'alba" },
      { nome: "Twilight Harmony", tipo: "primordial", moltiplicatore: 4.5, mp: 45, desc: "Armonia crepuscolare" },
    ],
    "Figlia di Nemona e Hyperion, porta la luce dell'aurora e il buio della notte in un equilibrio perfetto.", "🌅"
  ),

  // ===== PERSONAGGI SSR =====
  buildChar("elara", "Elara Luneth", "SSR", AFFINITA.ASTRALE, "Maga", "Arcimaga delle stelle cadenti",
    6200, 5800, 50000, 8, 82, 120,
    [{ nome: "Meteor Shower", tipo: "imaginary", moltiplicatore: 3.2, mp: 25, desc: "Pioggia di meteore" }, { nome: "Star Bind", tipo: "debuff", moltiplicatore: 1.5, mp: 20, desc: "Vincolo stellare" }, { nome: "Celestial Burst", tipo: "primordial", moltiplicatore: 5.8, mp: 50, desc: "Esplosione celeste" }],
    "Arcimaga del Collegio Stellare, studia i pattern cosmici degli Increati.", "⭐"
  ),
  buildChar("raziel", "Raziel Ashborn", "SSR", AFFINITA.VUOTO, "Guerriero", "Cavaliere delle ceneri",
    7000, 6800, 58000, 7, 80, 90,
    [{ nome: "Ash Slash", tipo: "physical", moltiplicatore: 3.0, mp: 15, desc: "Fendente di cenere" }, { nome: "Phoenix Rebirth", tipo: "heal", moltiplicatore: 2.0, mp: 30, desc: "Rinascita fenice" }, { nome: "Cinder Storm", tipo: "imaginary", moltiplicatore: 4.5, mp: 40, desc: "Tempesta di braci" }],
    "Guerriero rinato dalle ceneri di mille battaglie. La sua armatura è fusa con le sue cicatrici.", "🔥"
  ),
  buildChar("lyria", "Lyria Frostwhisper", "SSR", AFFINITA.ARCANISTA, "Healer", "Guaritrice del Polo Eterno",
    5800, 7000, 52000, 6, 75, 140,
    [{ nome: "Frost Heal", tipo: "heal", moltiplicatore: 3.5, mp: 20, desc: "Guarigione glaciale" }, { nome: "Ice Barrier", tipo: "buff", moltiplicatore: 0, mp: 25, desc: "Barriera di ghiaccio" }, { nome: "Blizzard Blessing", tipo: "primordial", moltiplicatore: 4.0, mp: 45, desc: "Benedizione della tormenta" }],
    "Guaritrice del Polo Eterno. Le sue mani gelide guariscono ogni ferita.", "❄️"
  ),
  buildChar("kael", "Kael Stormbringer", "SSR", AFFINITA.CINETICO, "Attaccante", "Maestro dei fulmini",
    7200, 5500, 54000, 10, 86, 100,
    [{ nome: "Thunder Bolt", tipo: "physical", moltiplicatore: 3.4, mp: 20, desc: "Fulmine devastante" }, { nome: "Storm Surge", tipo: "imaginary", moltiplicatore: 4.0, mp: 30, desc: "Ondata tempestosa" }, { nome: "Lightning King", tipo: "primordial", moltiplicatore: 6.5, mp: 55, desc: "Re del fulmine" }],
    "Domina i fulmini del Multiverso. La sua velocità è paragonata al pensiero.", "⚡"
  ),
  buildChar("seraphina", "Seraphina Vale", "SSR", AFFINITA.BIOMORFO, "Support", "Angelo Custode del Multiverso",
    5500, 7500, 48000, 7, 78, 150,
    [{ nome: "Divine Shield", tipo: "buff", moltiplicatore: 0, mp: 25, desc: "Scudo divino" }, { nome: "Holy Light", tipo: "heal", moltiplicatore: 2.8, mp: 20, desc: "Luce santa guaritrice" }, { nome: "Angelic Judgment", tipo: "imaginary", moltiplicatore: 4.2, mp: 40, desc: "Giudizio angelico" }],
    "Angelo custode che veglia sui viaggiatori del Multiverso.", "👼"
  ),
  buildChar("marak", "Marak Duskwalker", "SSR", AFFINITA.VUOTO, "Assassino", "Camminatore del crepuscolo",
    6600, 5200, 46000, 12, 90, 95,
    [{ nome: "Shadow Step", tipo: "physical", moltiplicatore: 2.5, mp: 10, desc: "Passo nell'ombra" }, { nome: "Dusk Blade", tipo: "physical", moltiplicatore: 3.8, mp: 20, desc: "Lama crepuscolare" }, { nome: "Void Execution", tipo: "imaginary", moltiplicatore: 5.5, mp: 45, desc: "Esecuzione del vuoto" }],
    "Assassino del Crepuscolo. Nessuno lo vede arrivare, nessuno sopravvive.", "🗡️"
  ),
  buildChar("zephyra", "Zephyra Windcall", "SSR", AFFINITA.ASTRALE, "Arciere", "Arciera dei venti eterni",
    6400, 5600, 50000, 11, 88, 105,
    [{ nome: "Wind Arrow", tipo: "physical", moltiplicatore: 2.8, mp: 15, desc: "Freccia del vento" }, { nome: "Gale Force", tipo: "imaginary", moltiplicatore: 3.5, mp: 25, desc: "Forza di tempesta" }, { nome: "Eternal Gust", tipo: "primordial", moltiplicatore: 5.2, mp: 48, desc: "Folata eterna" }],
    "Arciera dei venti eterni. Le sue frecce seguono il flusso del Multiverso.", "🏹"
  ),
  buildChar("valdris", "Valdris Ironhide", "SSR", AFFINITA.MECCANICO, "Tank", "Guardiano di ferro",
    7500, 8500, 72000, 5, 70, 80,
    [{ nome: "Iron Wall", tipo: "buff_def", moltiplicatore: 0, mp: 20, desc: "Muro di Ferro: tutte le DEF del team +70%" }, { nome: "Shield Bash", tipo: "physical", moltiplicatore: 3.2, mp: 15, desc: "Bastonata dello scudo — stordisce" }, { nome: "Fortress Mode", tipo: "taunt", moltiplicatore: 0, mp: 35, desc: "Modalità Fortezza: Valdris assorbe tutti gli attacchi nemici, DEF propria ×3" }],
    "Guardiano leggendario. Nessun attacco ha mai penetrato la sua armatura.", "🛡️"
  ),
  buildChar("ixara", "Ixara Dreamweaver", "SSR", AFFINITA.VUOTO, "Illusionista", "Tessitrice di sogni e incubi",
    6000, 6200, 49000, 9, 83, 130,
    [{ nome: "Dream Trap", tipo: "debuff", moltiplicatore: 1.5, mp: 20, desc: "Trappola onirica" }, { nome: "Nightmare Veil", tipo: "imaginary", moltiplicatore: 3.0, mp: 25, desc: "Velo dell'incubo" }, { nome: "Reality Fracture", tipo: "primordial", moltiplicatore: 5.0, mp: 50, desc: "Frattura della realtà" }],
    "Illusionista che tesse sogni e incubi. Nessuno sa dove finisce l'illusione.", "😴"
  ),
  buildChar("tyros", "Tyros Flameheart", "SSR", AFFINITA.ETEREO, "Attaccante", "Cuore di fiamma",
    7100, 5800, 53000, 9, 85, 100,
    [{ nome: "Flame Burst", tipo: "imaginary", moltiplicatore: 3.0, mp: 20, desc: "Esplosione di fiamma" }, { nome: "Fire Surge", tipo: "imaginary", moltiplicatore: 3.8, mp: 28, desc: "Ondata infuocata" }, { nome: "Inferno Core", tipo: "primordial", moltiplicatore: 6.0, mp: 52, desc: "Nucleo infernale" }],
    "Il suo cuore brucia con la fiamma primordiale. Ogni colpo lascia cenere.", "🔥"
  ),

  // ===== PERSONAGGI SR (30) =====
  ...Array.from({length: 30}, (_, i) => {
    const srChars = [
      { id: "mirael", n: "Mirael", af: AFFINITA.ETERE, r: "Maga", e: "🔮", d: "Studentessa di magia avanzata" },
      { id: "draven", n: "Draven", af: AFFINITA.VUOTO, r: "Guerriero", e: "⚔️", d: "Veterano di cento guerre" },
      { id: "celeste", n: "Celeste", af: AFFINITA.ESISTENZA, r: "Healer", e: "🌿", d: "Guaritrice della foresta" },
      { id: "thane", n: "Thane", af: AFFINITA.ETERE, r: "Arciere", e: "🏹", d: "Cacciatore di ombre" },
      { id: "prism", n: "Prism", af: AFFINITA.ESISTENZA, r: "Support", e: "💫", d: "Prisma di energia pura" },
      { id: "nyx", n: "Nyx", af: AFFINITA.VUOTO, r: "Assassino", e: "🌑", d: "Figlio della notte" },
      { id: "solus", n: "Solus", af: AFFINITA.ETERE, r: "Attaccante", e: "☀️", d: "Campione del sole" },
      { id: "vyxen", n: "Vyxen", af: AFFINITA.VUOTO, r: "Illusionista", e: "🦊", d: "Astuta manipolatrice" },
      { id: "ferrus", n: "Ferrus", af: AFFINITA.ESISTENZA, r: "Tank", e: "⚙️", d: "Colosso meccanico" },
      { id: "luna", n: "Luna", af: AFFINITA.ETERE, r: "Support", e: "🌙", d: "Fata lunare" },
      { id: "brandis", n: "Brandis", af: AFFINITA.VUOTO, r: "Guerriero", e: "🗡️", d: "Lama del vuoto" },
      { id: "crysta", n: "Crysta", af: AFFINITA.ESISTENZA, r: "Maga", e: "💠", d: "Maestra dei cristalli" },
      { id: "orin", n: "Orin", af: AFFINITA.ETERE, r: "Attaccante", e: "🌪️", d: "Cavaliere del tornado" },
      { id: "melisande", n: "Melisande", af: AFFINITA.ESISTENZA, r: "Healer", e: "🌸", d: "Sacerdotessa dei fiori" },
      { id: "vortan", n: "Vortan", af: AFFINITA.VUOTO, r: "Tank", e: "🦍", d: "Bestia primordiale" },
      { id: "sylph", n: "Sylph", af: AFFINITA.ETERE, r: "Arciere", e: "🍃", d: "Spirito della brezza" },
      { id: "dusk", n: "Dusk", af: AFFINITA.VUOTO, r: "Assassino", e: "🌆", d: "Ombra del crepuscolo" },
      { id: "radiance", n: "Radiance", af: AFFINITA.ESISTENZA, r: "Support", e: "✨", d: "Luce purificatrice" },
      { id: "gravex", n: "Gravex", af: AFFINITA.VUOTO, r: "Attaccante", e: "🌀", d: "Maestro della gravità" },
      { id: "evaris", n: "Evaris", af: AFFINITA.ETERE, r: "Maga", e: "🔯", d: "Studiosa degli Increati" },
      { id: "torren", n: "Torren", af: AFFINITA.ESISTENZA, r: "Guerriero", e: "🏔️", d: "Guardiano della montagna" },
      { id: "nixis", n: "Nixis", af: AFFINITA.VUOTO, r: "Healer", e: "💜", d: "Guaritore delle ombre" },
      { id: "blaze", n: "Blaze", af: AFFINITA.ETERE, r: "Attaccante", e: "🔥", d: "Maestro del fuoco vivo" },
      { id: "lumen", n: "Lumen", af: AFFINITA.ESISTENZA, r: "Support", e: "💡", d: "Portatore di luce" },
      { id: "carnyx", n: "Carnyx", af: AFFINITA.VUOTO, r: "Tank", e: "💀", d: "Morte ambulante" },
      { id: "aerin", n: "Aerin", af: AFFINITA.ETERE, r: "Arciere", e: "🌬️", d: "Figlia del vento" },
      { id: "obsidara", n: "Obsidara", af: AFFINITA.VUOTO, r: "Maga", e: "🖤", d: "Discepola di Obsidia" },
      { id: "tidal", n: "Tidal", af: AFFINITA.ESISTENZA, r: "Attaccante", e: "🌊", d: "Cavaliere delle maree" },
      { id: "pyra", n: "Pyra", af: AFFINITA.ETERE, r: "Attaccante", e: "🌋", d: "Furia vulcanica" },
      { id: "zorach", n: "Zorach", af: AFFINITA.VUOTO, r: "Guerriero", e: "⚔️", d: "Lama spezzata" },
    ];
    const c = srChars[i];
    const mosse_sr = (() => {
      if (c.r === "Support") return [
        { nome: "Rally Cry",      tipo: "buff_all", moltiplicatore: 0,   mp: 20, desc: "Grido di Battaglia: ATK team +40%, velocità +1" },
        { nome: "Mend",           tipo: "heal",     moltiplicatore: 2.5, mp: 25, desc: "Cura leggera" },
        { nome: "Special Art",    tipo: "imaginary", moltiplicatore: 2.5, mp: 20, desc: "Arte speciale" },
        { nome: "Ultimate",       tipo: "primordial", moltiplicatore: 4.0, mp: 40, desc: "Mossa definitiva" },
      ];
      if (c.r === "Tank") return [
        { nome: "Steel Guard",    tipo: "buff_def", moltiplicatore: 0,   mp: 20, desc: "Guardia d'Acciaio: tutte le DEF team +60%" },
        { nome: "Taunt",          tipo: "taunt",    moltiplicatore: 0,   mp: 15, desc: "Provocazione: attira su di sé tutti gli attacchi nemici" },
        { nome: "Heavy Slam",     tipo: "physical", moltiplicatore: 2.8, mp: 15, desc: "Colpo pesante" },
        { nome: "Ultimate",       tipo: "primordial", moltiplicatore: 4.0, mp: 40, desc: "Mossa definitiva" },
      ];
      if (c.r === "Healer") return [
        { nome: "Healing Wave",   tipo: "heal",     moltiplicatore: 3.0, mp: 20, desc: "Onda guaritrice — cura il team" },
        { nome: "Cleanse",        tipo: "heal_buff", moltiplicatore: 2.0, mp: 25, desc: "Purificazione: cura 20% MaxHP e DEF +30%" },
        { nome: "Special Art",    tipo: "imaginary", moltiplicatore: 2.5, mp: 20, desc: "Arte speciale" },
        { nome: "Ultimate",       tipo: "primordial", moltiplicatore: 4.0, mp: 40, desc: "Mossa definitiva" },
      ];
      return [
        { nome: "Basic Strike",   tipo: "physical",  moltiplicatore: 1.8, mp: 10, desc: "Attacco base" },
        { nome: "Special Art",    tipo: "imaginary", moltiplicatore: 2.5, mp: 20, desc: "Arte speciale" },
        { nome: "Ultimate",       tipo: "primordial", moltiplicatore: 4.0, mp: 40, desc: "Mossa definitiva" },
      ];
    })();
    return buildChar(c.id, c.n, "SR", c.af, c.r, c.d, 4500 + i * 80, 4000 + i * 60, 35000 + i * 800, 6 + (i % 6), 70 + (i % 20), 100 + i * 2,
      mosse_sr, `${c.d}. Un valoroso combattente del Multiverso.`, c.e);
  }),

  // ===== PERSONAGGI SR AGGIUNTIVI (20) =====
  buildChar("ravenna", "Ravenna Moonshard", "SR", AFFINITA.ASTRALE, "Maga", "Tessitrice di frammenti lunari", 4800, 4200, 37000, 8, 75, 110, [{nome:"Moon Shard",tipo:"imaginary",moltiplicatore:2.2,mp:15,desc:"Frammento lunare"},{nome:"Eclipse Veil",tipo:"debuff",moltiplicatore:1.5,mp:20,desc:"Velo dell'eclissi"},{nome:"Lunar Collapse",tipo:"primordial",moltiplicatore:3.5,mp:38,desc:"Collasso lunare"}], "Maga che attinge alla forza della luna frantumata.", "🌙"),
  buildChar("zoran", "Zoran Ironclad", "SR", AFFINITA.MECCANICO, "Tank", "Colossale difensore d'acciaio", 4600, 5500, 42000, 4, 65, 90, [{nome:"Iron Slam",tipo:"physical",moltiplicatore:2.0,mp:12,desc:"Schiacciata d'acciaio"},{nome:"Fortress Stance",tipo:"buff",moltiplicatore:0,mp:22,desc:"Postura fortezza"},{nome:"Steel Crush",tipo:"physical",moltiplicatore:3.8,mp:40,desc:"Schiacciata d'acciaio"}], "Guardiano corazzato, la sua resistenza è leggendaria.", "🛡️"),
  buildChar("aelindra", "Aelindra Starfall", "SR", AFFINITA.ASTRALE, "Arciere", "Cacciatrice di stelle cadenti", 4900, 4000, 36000, 10, 80, 105, [{nome:"Star Arrow",tipo:"physical",moltiplicatore:2.4,mp:14,desc:"Freccia stellare"},{nome:"Comet Trail",tipo:"imaginary",moltiplicatore:3.0,mp:24,desc:"Scia di cometa"},{nome:"Shooting Star",tipo:"primordial",moltiplicatore:4.2,mp:42,desc:"Stella cadente"}], "Arciere che segue le traiettorie degli astri.", "⭐"),
  buildChar("morven", "Morven Ashsoul", "SR", AFFINITA.VUOTO, "Guerriero", "Anima delle ceneri", 5100, 4400, 39000, 7, 78, 100, [{nome:"Ash Blade",tipo:"physical",moltiplicatore:2.2,mp:14,desc:"Lama di cenere"},{nome:"Soul Drain",tipo:"imaginary",moltiplicatore:2.8,mp:22,desc:"Drenaggio d'anima"},{nome:"Ash Storm",tipo:"imaginary",moltiplicatore:4.0,mp:40,desc:"Tempesta di cenere"}], "Guerriero redento dalla cenere di mille battaglie.", "💀"),
  buildChar("isolde", "Isolde Verdant", "SR", AFFINITA.BIOMORFO, "Healer", "Guaritrice delle foreste sacre", 4300, 4800, 40000, 6, 70, 130, [{nome:"Nature Heal",tipo:"heal",moltiplicatore:2.5,mp:18,desc:"Guarigione naturale"},{nome:"Vine Shield",tipo:"buff",moltiplicatore:0,mp:25,desc:"Scudo di rovi"},{nome:"Forest Blessing",tipo:"primordial",moltiplicatore:3.5,mp:42,desc:"Benedizione del bosco"}], "Sacerdotessa delle foreste perenni.", "🌿"),
  buildChar("theron", "Theron Stormcall", "SR", AFFINITA.CINETICO, "Attaccante", "Signore dei temporali", 5200, 4100, 38000, 9, 82, 108, [{nome:"Thunder Dash",tipo:"physical",moltiplicatore:2.6,mp:16,desc:"Scatto di tuono"},{nome:"Storm Surge",tipo:"imaginary",moltiplicatore:3.2,mp:26,desc:"Ondata tempestosa"},{nome:"Lightning Spear",tipo:"primordial",moltiplicatore:4.5,mp:44,desc:"Lancia di folgore"}], "Attinge alla furia dei temporali eterni.", "⚡"),
  buildChar("velara", "Velara Duskmend", "SR", AFFINITA.PSIONICO, "Support", "Rammendatrice del crepuscolo", 4400, 4600, 38500, 7, 72, 125, [{nome:"Dusk Mend",tipo:"heal",moltiplicatore:2.0,mp:16,desc:"Riparazione crepuscolare"},{nome:"Shadow Link",tipo:"buff",moltiplicatore:0,mp:24,desc:"Collegamento ombra"},{nome:"Twilight Ward",tipo:"buff",moltiplicatore:0,mp:36,desc:"Guardia del crepuscolo"}], "Tesse le ombre per guarire e proteggere.", "🌆"),
  buildChar("calix", "Calix Emberstrike", "SR", AFFINITA.CINETICO, "Attaccante", "Pugile di braci", 5400, 3900, 37500, 10, 84, 96, [{nome:"Ember Punch",tipo:"physical",moltiplicatore:2.8,mp:15,desc:"Pugno di brace"},{nome:"Fire Combo",tipo:"physical",moltiplicatore:3.4,mp:24,desc:"Combo infuocato"},{nome:"Inferno Fist",tipo:"primordial",moltiplicatore:4.8,mp:46,desc:"Pugno dell'inferno"}], "Combattente che avvolge i pugni di fuoco vivo.", "🔥"),
  buildChar("sylvara", "Sylvara Mistweave", "SR", AFFINITA.PSIONICO, "Maga", "Tessitrice di nebbie mistiche", 4700, 4300, 36500, 8, 76, 118, [{nome:"Mist Bolt",tipo:"imaginary",moltiplicatore:2.2,mp:15,desc:"Saetta di nebbia"},{nome:"Fog Veil",tipo:"debuff",moltiplicatore:1.5,mp:20,desc:"Velo di nebbia"},{nome:"Mystic Torrent",tipo:"imaginary",moltiplicatore:4.2,mp:44,desc:"Torrente mistico"}], "Controlla la nebbia per confondere i nemici.", "🌫️"),
  buildChar("draveth", "Draveth Bonecleave", "SR", AFFINITA.VUOTO, "Guerriero", "Spaccaossa del vuoto", 5300, 4500, 40500, 6, 77, 98, [{nome:"Bone Cleave",tipo:"physical",moltiplicatore:2.5,mp:14,desc:"Spaccatura d'osso"},{nome:"Void Rend",tipo:"imaginary",moltiplicatore:3.0,mp:24,desc:"Strappo del vuoto"},{nome:"Death Spiral",tipo:"imaginary",moltiplicatore:4.4,mp:45,desc:"Spirale della morte"}], "Guerriero che abbatte i nemici con pura ferocia.", "🦴"),
  buildChar("serina", "Serina Goldveil", "SR", AFFINITA.ARCANISTA, "Support", "Custode del velo dorato", 4500, 4900, 41000, 6, 73, 128, [{nome:"Golden Veil",tipo:"buff",moltiplicatore:0,mp:22,desc:"Velo dorato protettivo"},{nome:"Radiant Mend",tipo:"heal",moltiplicatore:2.2,mp:18,desc:"Riparazione radiante"},{nome:"Auric Blessing",tipo:"buff",moltiplicatore:0,mp:38,desc:"Benedizione aurea"}], "Sacerdotessa del velo dorato, protettrice di luce.", "✨"),
  buildChar("xeth", "Xeth Voidwalker", "SR", AFFINITA.VUOTO, "Assassino", "Camminatore tra i vuoti", 5000, 3800, 35500, 12, 86, 95, [{nome:"Void Step",tipo:"physical",moltiplicatore:2.0,mp:10,desc:"Passo nel vuoto"},{nome:"Null Strike",tipo:"imaginary",moltiplicatore:3.2,mp:22,desc:"Colpo del nulla"},{nome:"Abyss Execution",tipo:"imaginary",moltiplicatore:4.8,mp:46,desc:"Esecuzione abissale"}], "Si muove tra le crepe del Multiverso per colpire.", "🌑"),
  buildChar("lirien", "Lirien Dawnchant", "SR", AFFINITA.ASTRALE, "Support", "Cantrice dell'alba", 4400, 4700, 39000, 7, 74, 132, [{nome:"Dawn Song",tipo:"heal",moltiplicatore:2.0,mp:16,desc:"Canto dell'alba"},{nome:"Chorus of Light",tipo:"buff",moltiplicatore:0,mp:26,desc:"Coro di luce"},{nome:"Radiant Aria",tipo:"primordial",moltiplicatore:3.8,mp:42,desc:"Aria radiante"}], "Il suo canto risveglia la speranza nei cuori.", "🎵"),
  buildChar("borgath", "Borgath the Unyielding", "SR", AFFINITA.TELLURICO, "Tank", "L'Indomito", 5500, 5800, 48000, 3, 60, 85, [{nome:"Unyielding Stance",tipo:"buff",moltiplicatore:0,mp:20,desc:"Postura indomita"},{nome:"Earthshatter",tipo:"physical",moltiplicatore:2.4,mp:18,desc:"Frantumatore di terra"},{nome:"Titan's Roar",tipo:"physical",moltiplicatore:4.0,mp:42,desc:"Ruggito del Titano"}], "Colosso che non si è mai piegato in battaglia.", "🗿"),
  buildChar("nyxara", "Nyxara Phantomveil", "SR", AFFINITA.PSIONICO, "Illusionista", "Fantasma del velo", 4600, 4100, 36500, 9, 79, 115, [{nome:"Phantom Shift",tipo:"debuff",moltiplicatore:1.8,mp:18,desc:"Cambio fantasmatico"},{nome:"Veil of Nyx",tipo:"imaginary",moltiplicatore:2.8,mp:22,desc:"Velo di Nyx"},{nome:"Illusion Shatter",tipo:"imaginary",moltiplicatore:4.2,mp:44,desc:"Frantumazione illusoria"}], "Illusionista che usa i fantasmi come arma.", "👻"),
  buildChar("caelis", "Caelis Sunsword", "SR", AFFINITA.CINETICO, "Guerriero", "Spadaccino del sole", 5100, 4400, 39500, 8, 81, 100, [{nome:"Sun Slash",tipo:"physical",moltiplicatore:2.4,mp:14,desc:"Fendente solare"},{nome:"Radiant Thrust",tipo:"physical",moltiplicatore:3.0,mp:22,desc:"Spinta radiante"},{nome:"Solar Cleave",tipo:"primordial",moltiplicatore:4.5,mp:44,desc:"Taglio solare"}], "Porta la luce del sole nella lama.", "☀️"),
  buildChar("vorthex", "Vorthex Stormbound", "SR", AFFINITA.ARCANISTA, "Maga", "Legata alla tempesta", 4900, 4200, 37500, 9, 80, 112, [{nome:"Storm Bolt",tipo:"imaginary",moltiplicatore:2.4,mp:16,desc:"Saetta tempestosa"},{nome:"Tempest Bind",tipo:"debuff",moltiplicatore:2.0,mp:22,desc:"Vincolo della tempesta"},{nome:"Hurricane Core",tipo:"imaginary",moltiplicatore:4.2,mp:44,desc:"Nucleo dell'uragano"}], "La sua magia è nata da una tempesta primordiale.", "🌪️"),
  buildChar("erixa", "Erixa Bloodrose", "SR", AFFINITA.CINETICO, "Attaccante", "La Rosa Cremisi", 5200, 4000, 37000, 10, 83, 102, [{nome:"Thorn Strike",tipo:"physical",moltiplicatore:2.6,mp:16,desc:"Colpo di spina"},{nome:"Blood Bloom",tipo:"imaginary",moltiplicatore:3.2,mp:26,desc:"Fioritura di sangue"},{nome:"Crimson Gale",tipo:"physical",moltiplicatore:4.6,mp:46,desc:"Raffica cremisi"}], "Combatte con la grazia di un fiore e la ferocia di una spina.", "🌹"),
  buildChar("thalmon", "Thalmon Deepcrest", "SR", AFFINITA.TELLURICO, "Tank", "Cresta degli Abissi", 5400, 5600, 46000, 4, 66, 88, [{nome:"Deep Guard",tipo:"buff",moltiplicatore:0,mp:20,desc:"Guardia abissale"},{nome:"Crest Slam",tipo:"physical",moltiplicatore:2.6,mp:18,desc:"Schianto della cresta"},{nome:"Abyssal Wall",tipo:"buff",moltiplicatore:0,mp:38,desc:"Muro abissale"}], "Guardiano degli abissi marini.", "🌊"),
  buildChar("pyraxis", "Pyraxis Embersoul", "SR", AFFINITA.CINETICO, "Attaccante", "Anima di brace", 5300, 4200, 38500, 9, 82, 104, [{nome:"Ember Rush",tipo:"physical",moltiplicatore:2.4,mp:14,desc:"Carica di braci"},{nome:"Soul Ignite",tipo:"imaginary",moltiplicatore:3.2,mp:24,desc:"Ignizione dell'anima"},{nome:"Pyroclast",tipo:"primordial",moltiplicatore:4.8,mp:46,desc:"Piroclastico"}], "La sua anima brucia come lava vulcanica.", "🌋"),

  // ===== PERSONAGGI R (35) =====
  ...Array.from({length: 35}, (_, i) => {
    const names = ["Arion","Bela","Cael","Dova","Elan","Fray","Gira","Hael","Iris","Jorn","Kira","Leth","Mira","Nael","Olan","Pris","Qara","Reth","Sela","Torn","Ulan","Vela","Wren","Xara","Yael","Zira","Aela","Bron","Cira","Dael","Eora","Fael","Gael","Hira","Iola"];
    const afs = [AFFINITA.ETERE, AFFINITA.VUOTO, AFFINITA.ESISTENZA];
    const roles = ["Guerriero","Maga","Arciere","Healer","Support"];
    const emojis = ["⚔️","🔮","🏹","💚","✨","🗡️","🌿","💫","🌙","🔥"];
    return buildChar(`r_${names[i].toLowerCase()}`, names[i], "R", afs[i % 3], roles[i % 5], `Combattente comune del Multiverso`,
      2800 + i * 40, 2500 + i * 35, 20000 + i * 500, 5 + (i % 5), 60 + (i % 15), 80,
      [{ nome: "Attack", tipo: "physical", moltiplicatore: 1.4, mp: 8, desc: "Attacco" }, { nome: "Skill", tipo: "imaginary", moltiplicatore: 2.0, mp: 15, desc: "Abilità" }],
      `Abitante del Multiverso, combatte con coraggio nonostante i limiti.`, emojis[i % emojis.length]);
  }),

  // ===== PERSONAGGI C (25) =====
  ...Array.from({length: 25}, (_, i) => {
    const names = ["Aldric","Benna","Caros","Della","Edvard","Filia","Golan","Hesta","Ilan","Jessa","Kolt","Lina","Marro","Nessa","Ovar","Pella","Quil","Ressa","Soren","Tova","Ulna","Varro","Wessa","Xolla","Yenna"];
    const afs = [AFFINITA.ETERE, AFFINITA.VUOTO, AFFINITA.ESISTENZA];
    return buildChar(`c_${names[i].toLowerCase()}`, names[i], "C", afs[i % 3], "Comune", "Cittadino comune del Multiverso",
      1500 + i * 20, 1400 + i * 15, 12000 + i * 300, 4 + (i % 3), 50 + (i % 10), 60,
      [{ nome: "Basic Attack", tipo: "physical", moltiplicatore: 1.0, mp: 5, desc: "Attacco base" }],
      `Un semplice abitante del Multiverso.`, "👤");
  }),


  // ===== 300 SR GENERATI =====
  ...Array.from({length: 300}, (_, i) => {
    const names = ['Aldos', 'Beren', 'Caera', 'Dalvi', 'Erith', 'Fasol', 'Gavan', 'Helra', 'Idris', 'Jovel', 'Kalin', 'Lyren', 'Moras', 'Nydra', 'Orath', 'Pelvi', 'Quora', 'Rilen', 'Saryx', 'Talov', 'Urvek', 'Valix', 'Wolen', 'Xelra', 'Yvern', 'Zolar', 'Aevon', 'Brixal', 'Crael', 'Dolven', 'Elvira', 'Fraxis', 'Gylda', 'Horan', 'Ilven', 'Jolux', 'Krael', 'Lavar', 'Myxol', 'Nalor', 'Ovrix', 'Parel', 'Qualex', 'Roxal', 'Styven', 'Tavar', 'Urels', 'Vayol', 'Wyxen', 'Xorel', 'Yaver', 'Zorex', 'Alven', 'Bryxa', 'Cylor', 'Darev', 'Elaxo', 'Fyrex', 'Goval', 'Hixel', 'Ivral', 'Jyxor', 'Kavel', 'Lyrex', 'Moval', 'Novex', 'Olyxr', 'Pyrel', 'Qovar', 'Ryxol', 'Savel', 'Tyxor', 'Ulovar', 'Vyxel', 'Wnora', 'Xyrex', 'Ylova', 'Zavel', 'Arxon', 'Bylox', 'Ceval', 'Drexo', 'Elvax', 'Fyrel', 'Goxal', 'Hryxo', 'Ijova', 'Jyrel', 'Kylox', 'Laxor', 'Myrex', 'Naxol', 'Oryxe', 'Paxol', 'Qylor', 'Ryxel', 'Saxor', 'Tyrel', 'Uxova', 'Vyxor', 'Waxol', 'Xylor', 'Yoxar', 'Zraxo', 'Alvex', 'Baxol', 'Croxo', 'Dyxor', 'Elaxr', 'Foxal', 'Gyrex', 'Hoxal', 'Ixyor', 'Joxar', 'Kyxol', 'Loxar', 'Myxor', 'Noxal', 'Oxyor', 'Pyxor', 'Qoxal', 'Raxor', 'Saxol', 'Tyxor', 'Uxyal', 'Vyxal', 'Woxor', 'Xyxol', 'Yaxor', 'Zoxal', 'Alvyr', 'Byxol', 'Cxor', 'Daxol', 'Exyor', 'Fyxol', 'Gaxor', 'Haxol', 'Iyxor', 'Jaxol', 'Kyxor', 'Laxol', 'Maxor', 'Naxyr', 'Oaxol', 'Paxyr', 'Qaxol', 'Raxyr', 'Saxol', 'Taxor', 'Uxor', 'Vaxol', 'Waxyr', 'Xaxol', 'Yaxyr', 'Zaxol', 'Abvor', 'Bbxol', 'Cbvor', 'Dbxol', 'Ebvor', 'Fbxol', 'Gbvor', 'Hbxol', 'Ibvor', 'Jbxol', 'Kbvor', 'Lbxol', 'Mbvor', 'Nbxol', 'Obvor', 'Pbxol', 'Qbvor', 'Rbxol', 'Sbvor', 'Tbxol', 'Ubvor', 'Vbxol', 'Wbvor', 'Xbxol', 'Ybvor', 'Zbxol', 'Acvor', 'Bcxol', 'Ccvor', 'Dcxol', 'Ecvor', 'Fcxol', 'Gcvor', 'Hcxol', 'Icvor', 'Jcxol', 'Kcvor', 'Lcxol', 'Mcvor', 'Ncxol', 'Ocvor', 'Pcxol', 'Qcvor', 'Rcxol', 'Scvor', 'Tcxol', 'Ucvor', 'Vcxol', 'Wcvor', 'Xcxol', 'Ycvor', 'Zcxol', 'Advor', 'Bdxol', 'Cdvor', 'Ddxol', 'Edvor', 'Fdxol', 'Gdvor', 'Hdxol', 'Idvor', 'Jdxol', 'Kdvor', 'Ldxol', 'Mdvor', 'Ndxol', 'Odvor', 'Pdxol', 'Qdvor', 'Rdxol', 'Sdvor', 'Tdxol', 'Udvor', 'Vdxol', 'Wdvor', 'Xdxol', 'Ydvor', 'Zdxol', 'Aevor', 'Bexol', 'Cevor', 'Dexol', 'Eevor', 'Fexol', 'Gevor', 'Hexol', 'Ievor', 'Jexol', 'Kevor', 'Lexol', 'Mevor', 'Nexol', 'Oevor', 'Pexol', 'Qevor', 'Rexol', 'Sevor', 'Texol', 'Uevor', 'Vexol', 'Wevor', 'Xexol', 'Yevor', 'Zexol', 'Afvor', 'Bfxol', 'Cfvor', 'Dfxol', 'Efvor', 'Ffxol', 'Gfvor', 'Hfxol', 'Ifvor', 'Jfxol', 'Kfvor', 'Lfxol', 'Mfvor', 'Nfxol', 'Ofvor', 'Pfxol', 'Qfvor', 'Rfxol', 'Sfvor', 'Tfxol', 'Ufvor', 'Vfxol', 'Wfvor', 'Xfxol', 'Yfvor', 'Zfxol', 'Agvor', 'Bgxol', 'Cgvor', 'Dgxol', 'Egvor', 'Fgxol', 'Ggvor', 'Hgxol', 'Igvor', 'Jgxol', 'Kgvor', 'Lgxol', 'Mgvor', 'Ngxol'];
    const afs = [AFFINITA.CINETICO,AFFINITA.ARCANISTA,AFFINITA.ASTRALE,AFFINITA.ETEREO,AFFINITA.MECCANICO,AFFINITA.BIOMORFO,AFFINITA.PSIONICO,AFFINITA.TELLURICO,AFFINITA.VUOTO];
    const roles = ['Guerriero', 'Maga', 'Arciere', 'Healer', 'Support', 'Assassino', 'Tank', 'Attaccante', 'Illusionista'];
    const emojis = ['⚔️', '🔮', '🏹', '💚', '✨', '🗡️', '🌿', '💫', '🌙', '🔥', '💎', '⚡', '🌀', '🛡️', '👑', '🌸', '🦋', '🌊', '🌋', '🦅'];
    const n = names[i] || `SR_${i}`;
    return buildChar(`xsr_${n.toLowerCase()}`, n, 'SR', afs[i%9], roles[i%roles.length],
      `Combattente SR del Multiverso`, 4500+i*10, 4000+i*8, 35000+i*100, 6+(i%6), 70+(i%20), 100+i,
      [{nome:'Strike',tipo:'physical',moltiplicatore:1.8,mp:10,desc:'Attacco'},{nome:'Art',tipo:'imaginary',moltiplicatore:2.5,mp:20,desc:'Arte'},{nome:'Burst',tipo:'primordial',moltiplicatore:4.0,mp:40,desc:'Esplosione'}],
      `${n}, combattente SR del Multiverso degli Increati.`, emojis[i%emojis.length]);
  }),

  // ===== 200 SSR GENERATI =====
  ...Array.from({length: 200}, (_, i) => {
    const names = ['Aevara', 'Brixon', 'Celestyn', 'Dravyn', 'Elyndra', 'Faevon', 'Gaelyr', 'Helixon', 'Ivyndra', 'Jaexon', 'Kaelyr', 'Laevon', 'Maexyn', 'Naelyn', 'Oaeyn', 'Paelyx', 'Qaelyn', 'Raexon', 'Saelyn', 'Taexon', 'Uaelyn', 'Vaexon', 'Waelyn', 'Xaexon', 'Yaelyn', 'Zaexon', 'Aelynd', 'Belynd', 'Celynd', 'Delynd', 'Eelynd', 'Felynd', 'Gelynd', 'Helynd', 'Ielynd', 'Jelynd', 'Kelynd', 'Lelynd', 'Melynd', 'Nelynd', 'Oelynd', 'Pelynd', 'Qelynd', 'Relynd', 'Selynd', 'Telynd', 'Uelynd', 'Velynd', 'Welynd', 'Xelynd', 'Yelynd', 'Zelynd', 'Ailynd', 'Bilynd', 'Cilynd', 'Dilynd', 'Eilynd', 'Filynd', 'Gilynd', 'Hilynd', 'Iilynd', 'Jilynd', 'Kilynd', 'Lilynd', 'Milynd', 'Nilynd', 'Oilynd', 'Pilynd', 'Qilynd', 'Rilynd', 'Silynd', 'Tilynd', 'Uilynd', 'Vilynd', 'Wilynd', 'Xilynd', 'Yilynd', 'Zilynd', 'Aolynd', 'Bolynd', 'Colynd', 'Dolynd', 'Eolynd', 'Folynd', 'Golynd', 'Holynd', 'Iolynd', 'Jolynd', 'Kolynd', 'Lolynd', 'Molynd', 'Nolynd', 'Oolynd', 'Polynd', 'Qolynd', 'Rolynd', 'Solynd', 'Tolynd', 'Uolynd', 'Volynd', 'Wolynd', 'Xolynd', 'Yolynd', 'Zolynd', 'Aulynd', 'Bulynd', 'Culynd', 'Dulynd', 'Eulynd', 'Fulynd', 'Gulynd', 'Hulynd', 'Iulynd', 'Julynd', 'Kulynd', 'Lulynd', 'Mulynd', 'Nulynd', 'Oulynd', 'Pulynd', 'Qulynd', 'Rulynd', 'Sulynd', 'Tulynd', 'Uulynd', 'Vulynd', 'Wulynd', 'Xulynd', 'Yulynd', 'Zulynd', 'Axlynd', 'Bxlynd', 'Cxlynd', 'Dxlynd', 'Exlynd', 'Fxlynd', 'Gxlynd', 'Hxlynd', 'Ixlynd', 'Jxlynd', 'Kxlynd', 'Lxlynd', 'Mxlynd', 'Nxlynd', 'Oxlynd', 'Pxlynd', 'Qxlynd', 'Rxlynd', 'Sxlynd', 'Txlynd', 'Uxlynd', 'Vxlynd', 'Wxlynd', 'Xxlynd', 'Yxlynd', 'Zxlynd', 'Aylynd', 'Bylynd', 'Cylynd', 'Dylynd', 'Eylynd', 'Fylynd', 'Gylynd', 'Hylynd', 'Iylynd', 'Jylynd', 'Kylynd', 'Lylynd', 'Mylynd', 'Nylynd', 'Oylynd', 'Pylynd', 'Qylynd', 'Rylynd', 'Sylynd', 'Tylynd', 'Uylynd', 'Vylynd', 'Wylynd', 'Xylynd', 'Yylynd', 'Zylynd', 'Azlynd', 'Bzlynd', 'Czlynd', 'Dzlynd', 'Ezlynd', 'Fzlynd', 'Gzlynd', 'Hzlynd', 'Izlynd', 'Jzlynd', 'Kzlynd', 'Lzlynd', 'Mzlynd', 'Nzlynd', 'Ozlynd', 'Pzlynd', 'Qzlynd', 'Rzlynd'];
    const afs = [AFFINITA.CINETICO,AFFINITA.ARCANISTA,AFFINITA.ASTRALE,AFFINITA.ETEREO,AFFINITA.MECCANICO,AFFINITA.BIOMORFO,AFFINITA.PSIONICO,AFFINITA.TELLURICO,AFFINITA.VUOTO];
    const roles = ['Attaccante', 'Support', 'Maga', 'Tank', 'Healer', 'Guerriero', 'Assassino'];
    const emojis = ['⚔️', '🔮', '🏹', '💚', '✨', '🗡️', '🌿', '💫', '🌙', '🔥', '💎', '⚡', '🌀', '🛡️', '👑', '🌸', '🦋', '🌊', '🌋', '🦅'];
    const n = names[i] || `SSR_${i}`;
    const role_xssr = roles[i%roles.length];
    const mosse_xssr = role_xssr === 'Support' ? [
      { nome: 'Empower', tipo: 'buff_all', moltiplicatore: 0, mp: 18, desc: 'Potenzia tutto il team: ATK +40%' },
      { nome: 'Mystic Art', tipo: 'imaginary', moltiplicatore: 3.5, mp: 28, desc: 'Arte mistica' },
      { nome: 'Supreme Burst', tipo: 'primordial', moltiplicatore: 5.5, mp: 50, desc: 'Esplosione suprema' },
    ] : role_xssr === 'Tank' ? [
      { nome: 'Bulwark', tipo: 'buff_def', moltiplicatore: 0, mp: 20, desc: 'Bastione: tutte le DEF team +65%' },
      { nome: 'Taunt', tipo: 'taunt', moltiplicatore: 0, mp: 15, desc: 'Provocazione: attira su di sé tutti gli attacchi' },
      { nome: 'Elite Strike', tipo: 'physical', moltiplicatore: 3.0, mp: 20, desc: 'Colpo élite' },
    ] : role_xssr === 'Healer' ? [
      { nome: 'Sacred Mend', tipo: 'heal', moltiplicatore: 3.8, mp: 22, desc: 'Cura sacra del team' },
      { nome: 'Barrier Pulse', tipo: 'heal_buff', moltiplicatore: 2.0, mp: 30, desc: 'Impulso barriera: cura + DEF +40%' },
      { nome: 'Supreme Burst', tipo: 'primordial', moltiplicatore: 5.5, mp: 50, desc: 'Esplosione suprema' },
    ] : [
      { nome: 'Elite Strike', tipo: 'physical', moltiplicatore: 2.5, mp: 15, desc: 'Attacco elite' },
      { nome: 'Mystic Art', tipo: 'imaginary', moltiplicatore: 3.5, mp: 28, desc: 'Arte mistica' },
      { nome: 'Supreme Burst', tipo: 'primordial', moltiplicatore: 5.5, mp: 50, desc: 'Esplosione suprema' },
    ];
    return buildChar(`xssr_${n.toLowerCase()}`, n, 'SSR', afs[i%9], role_xssr,
      `Combattente SSR del Multiverso`, 6000+i*15, 5500+i*12, 48000+i*150, 7+(i%5), 80+(i%15), 110+i,
      mosse_xssr, `${n}, potente combattente SSR del Multiverso.`, emojis[i%emojis.length]);
  }),

  // ===== 100 UR GENERATI =====
  ...Array.from({length: 100}, (_, i) => {
    const names = ['Aethon', 'Braxis', 'Caelum', 'Draveth', 'Eternyx', 'Faelon', 'Gaelion', 'Haethos', 'Itheron', 'Jaethos', 'Kaelion', 'Laethos', 'Maelion', 'Naethos', 'Oaelion', 'Paethos', 'Qaelion', 'Raethos', 'Saelion', 'Taethos', 'Uaelion', 'Vaethos', 'Waelion', 'Xaethos', 'Yaelion', 'Zaethos', 'Aetion', 'Betion', 'Cetion', 'Detion', 'Eetion', 'Fetion', 'Getion', 'Hetion', 'Ietion', 'Jetion', 'Ketion', 'Letion', 'Metion', 'Netion', 'Oetion', 'Petion', 'Qetion', 'Retion', 'Setion', 'Tetion', 'Uetion', 'Vetion', 'Wetion', 'Xetion', 'Yetion', 'Zetion', 'Aition', 'Bition', 'Cition', 'Dition', 'Eition', 'Fition', 'Gition', 'Hition', 'Iition', 'Jition', 'Kition', 'Lition', 'Mition', 'Nition', 'Oition', 'Pition', 'Qition', 'Rition', 'Sition', 'Tition', 'Uition', 'Vition', 'Wition', 'Xition', 'Yition', 'Zition', 'Aotion', 'Botion', 'Cotion', 'Dotion', 'Eotion', 'Fotion', 'Gotion', 'Hotion', 'Iotion', 'Jotion', 'Kotion', 'Lotion', 'Motion', 'Notion', 'Ootion', 'Potion', 'Qotion', 'Rotion', 'Sotion', 'Totion', 'Uotion', 'Votion'];
    const afs = [AFFINITA.CINETICO,AFFINITA.ARCANISTA,AFFINITA.ASTRALE,AFFINITA.ETEREO,AFFINITA.MECCANICO,AFFINITA.BIOMORFO,AFFINITA.PSIONICO,AFFINITA.TELLURICO,AFFINITA.VUOTO];
    const roles = ['Attaccante Elite', 'Maga Suprema', 'Difensore Assoluto', 'Guaritrice Divina', 'Support Leggendario'];
    const emojis = ['⚔️', '🔮', '🏹', '💚', '✨', '🗡️', '🌿', '💫', '🌙', '🔥', '💎', '⚡', '🌀', '🛡️', '👑', '🌸', '🦋', '🌊', '🌋', '🦅'];
    const n = names[i] || `UR_${i}`;
    return buildChar(`xur_${n.toLowerCase()}`, n, 'UR', afs[i%9], roles[i%roles.length],
      `Entità UR del Multiverso`, 8000+i*20, 7000+i*18, 75000+i*200, 7+(i%4), 88+(i%10), 150+i,
      [{nome:'Primordial Strike',tipo:'physical',moltiplicatore:3.5,mp:20,desc:'Colpo primordiale'},{nome:'Reality Shatter',tipo:'imaginary',moltiplicatore:4.5,mp:35,desc:'Frantuma la realtà'},{nome:'Absolute Burst',tipo:'primordial',moltiplicatore:7.0,mp:60,desc:'Esplosione assoluta'}],
      `${n}, entità UR che trascende i limiti del Multiverso.`, emojis[i%emojis.length]);
  }),

  // ===== MORGANA (PROTAGONISTA) =====
  buildChar("morgana", "Morgana", "SSR", AFFINITA.ARCANISTA, "Maga Evocatrice", "Protagonista dotata del leggendario Summon System",
    6000, 5500, 48000, 9, 84, 200,
    [
      { nome: "Arcane Bolt", tipo: "imaginary", moltiplicatore: 2.0, mp: 15, desc: "Saetta arcana" },
      { nome: "Summon System", tipo: "special", moltiplicatore: 0, mp: 40, desc: "Patto del Summon System — tenta di evocare un CDCD (25% successo)" },
      { nome: "Mana Shield", tipo: "buff", moltiplicatore: 0, mp: 20, desc: "Scudo di mana" },
      { nome: "Reality Tear", tipo: "primordial", moltiplicatore: 5.5, mp: 50, desc: "Squarcio della realtà" },
    ],
    "La maga scelta dal Summon System. Il suo potere cresce con ogni legame stretto.", "🔮"
  ),
];


// ============================================================
// MATERIALI (farmabili da boss/storia)
// ============================================================
const MATERIALI_DB = {
  // Frammenti (nemici comuni → élite)
  "frammento_vuoto":    { id:"frammento_vuoto",    nome:"Frammento del Vuoto",     emoji:"🌑", rarità:"Comune",    desc:"Scheggia di energia oscura",           drop:["void_soldier","shadow_imp","chaos_pawn","shadow_demon","void_stalker"] },
  "frammento_etere":   { id:"frammento_etere",    nome:"Frammento Eterico",       emoji:"🌟", rarità:"Comune",    desc:"Scheggia di luce primordiale",         drop:["etere_wisp","etere_hunter","star_wraith"] },
  "frammento_acciajo": { id:"frammento_acciajo",  nome:"Frammento d'Acciaio",     emoji:"⚙️", rarità:"Comune",    desc:"Frammento di metallo incantato",       drop:["steel_golem_sm","iron_sentinel"] },
  // Essenze (boss)
  "essenza_caos":      { id:"essenza_caos",       nome:"Essenza del Caos",        emoji:"🌀", rarità:"Rara",      desc:"Essenza pura del caos primordiale",    drop:["chaos_beast","chaos_emperor","chaos_sovereign"] },
  "essenza_cristallo": { id:"essenza_cristallo",  nome:"Essenza Cristallina",     emoji:"💠", rarità:"Rara",      desc:"Cristallo d'energia pura",             drop:["crystal_guardian","eternal_sphinx"] },
  "essenza_inferno":   { id:"essenza_inferno",    nome:"Essenza dell'Inferno",    emoji:"🔥", rarità:"Rara",      desc:"Estratta dall'idra infernale",         drop:["inferno_hydra","etere_leviathan"] },
  "essenza_vuoto":     { id:"essenza_vuoto",      nome:"Essenza del Vuoto",       emoji:"🕳️", rarità:"Rara",      desc:"Nucleo di energia nullificante",       drop:["void_colossus","void_titan","void_god"] },
  "essenza_sovrana":   { id:"essenza_sovrana",    nome:"Essenza Sovrana",         emoji:"👑", rarità:"Rara",      desc:"Estratta da entità di dominio",        drop:["sovereign_wraith","primordial_golem","stellar_sovereign"] },
  // Nuclei (boss leggendari)
  "nucleo_nemesi":     { id:"nucleo_nemesi",      nome:"Nucleo della Nemesi",     emoji:"⚡", rarità:"Epica",     desc:"Nucleo puro di potere primordiale",    drop:["nemesis_prime","chaos_sovereign"] },
  "nucleo_astrale":    { id:"nucleo_astrale",     nome:"Nucleo Astrale",          emoji:"🌠", rarità:"Epica",     desc:"Concentrato di energia stellare",      drop:["astral_titan","stellar_sovereign","oblivion_herald"] },
  "nucleo_abisso":     { id:"nucleo_abisso",      nome:"Nucleo dell'Abisso",      emoji:"🌌", rarità:"Epica",     desc:"Estratto dall'abisso primordiale",     drop:["void_god","entropy_god","null_emperor"] },
  // Frammenti storia
  "memoria_increata":  { id:"memoria_increata",   nome:"Memoria Increata",        emoji:"📖", rarità:"Storica",   desc:"Frammento di memoria primordiale",     drop:["storia"] },
  // Materiale CDCD
  "essenza_increata":  { id:"essenza_increata",   nome:"Essenza Increata",        emoji:"∞",  rarità:"Leggendaria",desc:"Essenza pura degli Increati",         drop:["fallen_increato","anti_guardian","primordial_void"] },
};

// Probabilità drop materiali per tier nemico
const MATERIALI_DROP = {
  "Comune":      { frammenti: 2, max: 1, pool: ["frammento_vuoto","frammento_etere","frammento_acciajo"] },
  "Élite":       { frammenti: 3, max: 2, pool: ["frammento_vuoto","frammento_etere","frammento_acciajo"] },
  "Boss":        { frammenti: 0, max: 2, pool: ["essenza_caos","essenza_cristallo","essenza_inferno","essenza_vuoto","essenza_sovrana"] },
  "Epico":       { frammenti: 0, max: 3, pool: ["essenza_caos","essenza_vuoto","essenza_sovrana","nucleo_nemesi"] },
  "Leggendario":       { frammenti: 0, max: 3, pool: ["nucleo_nemesi","nucleo_astrale","nucleo_abisso"] },
  "Quasi-Impossibile": { frammenti: 0, max: 4, pool: ["nucleo_abisso","essenza_increata","nucleo_nemesi","nucleo_astrale"] },
  "Impossibile":       { frammenti: 0, max: 4, pool: ["nucleo_abisso","essenza_increata","nucleo_nemesi"] },
  "Impossibile": { frammenti: 0, max: 4, pool: ["nucleo_nemesi","nucleo_astrale","nucleo_abisso","essenza_increata"] },
  "CDCD":        { frammenti: 0, max: 5, pool: ["essenza_increata","nucleo_abisso","nucleo_astrale"] },
  "storia":      { frammenti: 0, max: 2, pool: ["memoria_increata","essenza_caos","essenza_cristallo"] },
};

// Costo leveling per rarità (materiali necessari per salire di livello)
const LEVEL_COST = {
  "C":   { base: { frammento_vuoto: 3 },                                        expPerLevel: 100 },
  "R":   { base: { frammento_vuoto: 5, frammento_etere: 2 },                    expPerLevel: 200 },
  "SR":  { base: { frammento_etere: 3, essenza_caos: 1 },                       expPerLevel: 500 },
  "SSR": { base: { essenza_caos: 2, essenza_cristallo: 1 },                     expPerLevel: 1200 },
  "UR":  { base: { nucleo_nemesi: 1 },                                          expPerLevel: 3000 },
  "UP":  { base: { essenza_increata: 1, nucleo_abisso: 1 },                     expPerLevel: 5000 },
};
// UR e UP richiedono anche essenza_increata dal livello 50+
const LEVEL_MAX = { "C": 30, "R": 50, "SR": 70, "SSR": 90, "UR": 120, "UP": 150 };

// Statistiche crescita per livello (% di incremento su base per livello)
const STAT_GROWTH = {
  "C":   0.015, // +1.5% per livello
  "R":   0.020,
  "SR":  0.025,
  "SSR": 0.030,
  "UR":  0.040, // +4% per livello — CDCD diventano devastanti
};

// Calcola le statistiche di un personaggio al suo livello attuale
const calcStatsConLivello = (char) => {
  const lv = char.livello || 1;
  if (lv <= 1) return char.stats;
  const growth = STAT_GROWTH[char.rarità] || 0.02;
  const mult = 1 + growth * (lv - 1);
  const s = char.stats;
  return {
    ...s,
    hp: Math.floor(s.maxHp * mult),
    maxHp: Math.floor(s.maxHp * mult),
    physAtk: Math.floor(s.physAtk * mult),
    physDef: Math.floor(s.physDef * mult),
    imagAtk: Math.floor(s.imagAtk * mult),
    imagDef: Math.floor(s.imagDef * mult),
    primAtk: Math.floor(s.primAtk * mult),
    primDef: Math.floor(s.primDef * mult),
    spd: s.spd + Math.floor(lv / 20),
    critRate: Math.min(100, s.critRate + Math.floor(lv / 15)),
    mp: s.maxMp, maxMp: s.maxMp,
  };
};

// ============================================================
// BOND ITEMS DB
// ============================================================
const BOND_ITEMS_DB = [
  // ── STAT BOOST ──
  { id:"heart_of_etere",   nome:"Heart of Etere",       emoji:"💛", rarità:"SR",  categoria:"stat",
    desc:"Cuore di energia eterea — PhysATK +25%, ImagATK +20%",
    effetto: s => ({ ...s, physAtk: Math.floor(s.physAtk * 1.25), imagAtk: Math.floor(s.imagAtk * 1.20) }),
    costo: { frammento_etere: 10, essenza_caos: 2 } },

  { id:"void_crystal",     nome:"Void Crystal",         emoji:"🔮", rarità:"SR",  categoria:"stat",
    desc:"Cristallo del vuoto — PrimATK +30%, CRIT +15%",
    effetto: s => ({ ...s, primAtk: Math.floor(s.primAtk * 1.30), critRate: Math.min(100, s.critRate + 15) }),
    costo: { frammento_vuoto: 10, essenza_vuoto: 2 } },

  { id:"iron_mantle",      nome:"Iron Mantle",          emoji:"🛡️", rarità:"SR",  categoria:"stat",
    desc:"Manto di ferro — PhysDEF +35%, ImagDEF +25%",
    effetto: s => ({ ...s, physDef: Math.floor(s.physDef * 1.35), imagDef: Math.floor(s.imagDef * 1.25) }),
    costo: { frammento_acciajo: 10, essenza_cristallo: 2 } },

  { id:"sovereign_seal",   nome:"Sovereign Seal",       emoji:"👁️", rarità:"SSR", categoria:"stat",
    desc:"Sigillo sovrano — tutte le stat +20%, VEL +2",
    effetto: s => ({ ...s, physAtk: Math.floor(s.physAtk*1.2), physDef: Math.floor(s.physDef*1.2), imagAtk: Math.floor(s.imagAtk*1.2), imagDef: Math.floor(s.imagDef*1.2), primAtk: Math.floor(s.primAtk*1.2), primDef: Math.floor(s.primDef*1.2), spd: s.spd+2 }),
    costo: { essenza_sovrana: 3, nucleo_nemesi: 1 } },

  { id:"primordial_core",  nome:"Primordial Core",      emoji:"💫", rarità:"SSR", categoria:"stat",
    desc:"Nucleo primordiale — PrimATK +50%, HP +30%",
    effetto: s => ({ ...s, primAtk: Math.floor(s.primAtk * 1.50), maxHp: Math.floor(s.maxHp * 1.30), hp: Math.floor(s.maxHp * 1.30) }),
    costo: { nucleo_abisso: 2, essenza_increata: 1 } },

  { id:"astral_crown",     nome:"Astral Crown",         emoji:"⭐", rarità:"UR",  categoria:"stat",
    desc:"Corona Astrale — tutte le stat +40%, CRIT +20%",
    effetto: s => ({ ...s, physAtk: Math.floor(s.physAtk*1.4), physDef: Math.floor(s.physDef*1.4), imagAtk: Math.floor(s.imagAtk*1.4), imagDef: Math.floor(s.imagDef*1.4), primAtk: Math.floor(s.primAtk*1.4), primDef: Math.floor(s.primDef*1.4), critRate: Math.min(100, s.critRate+20), spd: s.spd+3 }),
    costo: { nucleo_astrale: 3, essenza_increata: 2 } },

  // ── ENERGIA (MP regen) ──
  { id:"mana_spring",      nome:"Mana Spring",          emoji:"🔵", rarità:"SR",  categoria:"energia",
    desc:"Sorgente di mana — rigenerazione MP +10% aggiuntivo (totale +20% per turno)",
    mpRegenBonus: 0.10,
    effetto: s => s,
    costo: { frammento_etere: 8, frammento_vuoto: 5 } },

  { id:"etere_flux",       nome:"Etere Flux",           emoji:"⚡", rarità:"SSR", categoria:"energia",
    desc:"Flusso eterico — rigenerazione MP +25% aggiuntivo, MP massimo +20%",
    mpRegenBonus: 0.25,
    effetto: s => ({ ...s, maxMp: Math.floor(s.maxMp * 1.20), mp: Math.floor(s.maxMp * 1.20) }),
    costo: { essenza_caos: 2, nucleo_nemesi: 1 } },

  { id:"void_engine",      nome:"Void Engine",          emoji:"🌑", rarità:"SSR", categoria:"energia",
    desc:"Motore del vuoto — inizio battaglia con MP pieno, regen +15%",
    mpRegenBonus: 0.15,
    fullMpOnStart: true,
    effetto: s => s,
    costo: { essenza_vuoto: 3, nucleo_abisso: 1 } },

  { id:"infinity_cell",    nome:"Infinity Cell",        emoji:"∞",  rarità:"UR",  categoria:"energia",
    desc:"Cellula dell'Infinito — MP non si esaurisce mai (tutte le mosse costano 0)",
    infiniteMp: true,
    mpRegenBonus: 0.50,
    effetto: s => s,
    costo: { essenza_increata: 3, nucleo_astrale: 2, nucleo_abisso: 2 } },

  // ── DEBUFF NEMICO (si attivano all'entrata in battaglia) ──
  { id:"cursed_pendant",   nome:"Cursed Pendant",       emoji:"💀", rarità:"SR",  categoria:"debuff",
    desc:"Pendente maledetto — all'entrata: ATK fisico nemico −20%",
    debuffNemico: { physAtk: 0.80 },
    effetto: s => s,
    costo: { frammento_vuoto: 8, essenza_caos: 1 } },

  { id:"shatter_rune",     nome:"Shatter Rune",         emoji:"🔻", rarità:"SSR", categoria:"debuff",
    desc:"Runa della frattura — all'entrata: tutte le DEF nemiche −30%",
    debuffNemico: { physDef: 0.70, imagDef: 0.70, primDef: 0.70 },
    effetto: s => s,
    costo: { essenza_cristallo: 2, nucleo_nemesi: 1 } },

  { id:"null_seal",        nome:"Null Seal",            emoji:"🌀", rarità:"SSR", categoria:"debuff",
    desc:"Sigillo del Nulla — all'entrata: velocità nemico −4, CRIT nemico −25%",
    debuffNemico: { spd: -4, critRate: -25 },
    effetto: s => s,
    costo: { essenza_vuoto: 2, nucleo_abisso: 1 } },

  { id:"oblivion_brand",   nome:"Oblivion Brand",       emoji:"☄️", rarità:"UR",  categoria:"debuff",
    desc:"Marchio dell'Oblio — all'entrata: TUTTE le stat nemiche −45%",
    debuffNemico: { physAtk: 0.55, imagAtk: 0.55, primAtk: 0.55, physDef: 0.55, imagDef: 0.55, primDef: 0.55, spd: -5, critRate: -30 },
    effetto: s => s,
    costo: { essenza_increata: 4, nucleo_abisso: 3, nucleo_astrale: 2 } },
];

// ===== MISSIONI =====
const MISSIONI_DB = [
  // Giornaliere
  { id: "d1", tipo: "giornaliera", titolo: "Prima Vittoria", desc: "Vinci 1 battaglia", req: { tipo: "battaglie_vinte", amount: 1 }, ricompensa: { gemme: 200 }, completata: false, progresso: 0 },
  { id: "d2", tipo: "giornaliera", titolo: "Tre Vittorie", desc: "Vinci 3 battaglie", req: { tipo: "battaglie_vinte", amount: 3 }, ricompensa: { gemme: 500 }, completata: false, progresso: 0 },
  { id: "d3", tipo: "giornaliera", titolo: "Primo Gacha", desc: "Effettua 1 pull gacha", req: { tipo: "pull_totali", amount: 1 }, ricompensa: { gemme: 100 }, completata: false, progresso: 0 },
  { id: "d4", tipo: "giornaliera", titolo: "Multi Pull", desc: "Effettua 10 pull gacha", req: { tipo: "pull_totali", amount: 10 }, ricompensa: { gemme: 300 }, completata: false, progresso: 0 },
  { id: "d5", tipo: "giornaliera", titolo: "Collezionista", desc: "Ottieni 5 personaggi", req: { tipo: "personaggi_ottenuti", amount: 5 }, ricompensa: { gemme: 400 }, completata: false, progresso: 0 },
  // Settimanali
  { id: "w1", tipo: "settimanale", titolo: "Guerriero Settimanale", desc: "Vinci 20 battaglie", req: { tipo: "battaglie_vinte", amount: 20 }, ricompensa: { gemme: 2000 }, completata: false, progresso: 0 },
  { id: "w2", tipo: "settimanale", titolo: "Gacha Master", desc: "Effettua 50 pull", req: { tipo: "pull_totali", amount: 50 }, ricompensa: { gemme: 1500 }, completata: false, progresso: 0 },
  { id: "w3", tipo: "settimanale", titolo: "Team Builder", desc: "Ottieni 20 personaggi", req: { tipo: "personaggi_ottenuti", amount: 20 }, ricompensa: { gemme: 2500 }, completata: false, progresso: 0 },
  { id: "w4", tipo: "settimanale", titolo: "SSR Hunter", desc: "Ottieni 5 personaggi SSR o superiori", req: { tipo: "ssr_ottenuti", amount: 5 }, ricompensa: { gemme: 3000 }, completata: false, progresso: 0 },
  // Uniche
  { id: "u1", tipo: "unica", titolo: "Benvenuto nel Multiverso", desc: "Completa il tutorial", req: { tipo: "tutorial_completato", amount: 1 }, ricompensa: { gemme: 3000 }, completata: false, progresso: 0 },
  { id: "u2", tipo: "unica", titolo: "Primo SSR", desc: "Ottieni il tuo primo SSR", req: { tipo: "ssr_ottenuti", amount: 1 }, ricompensa: { gemme: 2000 }, completata: false, progresso: 0 },
  { id: "u3", tipo: "unica", titolo: "Primo UR", desc: "Ottieni il tuo primo UR", req: { tipo: "ur_ottenuti", amount: 1 }, ricompensa: { gemme: 5000 }, completata: false, progresso: 0 },
  { id: "u4", tipo: "unica", titolo: "Evocatore di CDCD", desc: "Ottieni un Increato tramite Summon System in battaglia", req: { tipo: "cdcd_evocati", amount: 1 }, ricompensa: { gemme: 8000 }, completata: false, progresso: 0 },
  { id: "u5", tipo: "unica", titolo: "Grande Collezione", desc: "Ottieni 50 personaggi diversi", req: { tipo: "personaggi_ottenuti", amount: 50 }, ricompensa: { gemme: 10000 }, completata: false, progresso: 0 },
  { id: "u6", tipo: "unica", titolo: "Team d'Elite", desc: "Ottieni tutti e 5 i CDCD", req: { tipo: "cdcd_ottenuti", amount: 5 }, ricompensa: { gemme: 20000 }, completata: false, progresso: 0 },
  // Missioni Forma CDCD — sbloccano le trasformazioni alternative
  // Hyperion — Oblivion Hyperion (sconfiggi 50 nemici con Hyperion)
  { id: "forma_hyperion_oblivion", tipo: "leggendaria", titolo: "★ L'Oblio di Hyperion", desc: "Sconfiggi 50 nemici con Hyperion nel team attivo", req: { tipo: "vittorie_con_char", charId: "hyperion", amount: 50 }, ricompensa: { gemme: 15000 }, completata: false, progresso: 0 },
  // Hyperion — Astral Hyperion (sconfiggi 30 boss con Hyperion)
  { id: "forma_hyperion_astral", tipo: "leggendaria", titolo: "★ Hyperion Astrale", desc: "Sconfiggi 30 boss con Hyperion nel team", req: { tipo: "boss_con_char", charId: "hyperion", amount: 30 }, ricompensa: { gemme: 20000 }, completata: false, progresso: 0 },
  // Nemona — Primal Nightmare (usa l'attacco supremo 10 volte con Nemona)
  { id: "forma_nemona_primal", tipo: "leggendaria", titolo: "★ Primal Nightmare", desc: "Usa Vuoto Incontrollato 10 volte con Nemona", req: { tipo: "supremo_con_char", charId: "nemona", amount: 10 }, ricompensa: { gemme: 15000 }, completata: false, progresso: 0 },
  // Nemona — Caos Revolution (sconfiggi 30 boss con Nemona)
  { id: "forma_nemona_caos", tipo: "leggendaria", titolo: "★ Caos Revolution", desc: "Sconfiggi 30 boss con Nemona nel team", req: { tipo: "boss_con_char", charId: "nemona", amount: 30 }, ricompensa: { gemme: 20000 }, completata: false, progresso: 0 },
  // Obsidia — Absolute Sovereign (vinci 20 battaglie con Obsidia nel team)
  { id: "forma_obsidia_absolute", tipo: "leggendaria", titolo: "★ Absolute Sovereign", desc: "Vinci 20 battaglie con Obsidia nel team attivo", req: { tipo: "vittorie_con_char", charId: "obsidia", amount: 20 }, ricompensa: { gemme: 15000 }, completata: false, progresso: 0 },
  // Missioni segrete PGG
  { id: "pgg1", tipo: "leggendaria", titolo: "★ Convergenza Stellare", desc: "Ottieni Thalirira, Sapphiria e Vespera", req: { tipo: "chars_specifici", chars: ["thalirira","sapphiria","vespera"] }, ricompensa: { gemme: 5000 }, completata: false, progresso: 0 },
  { id: "pgg2", tipo: "leggendaria", titolo: "★ Giudizio dei 5", desc: "Ottieni tutti e 5 gli Increati", req: { tipo: "cdcd_ottenuti", amount: 5 }, ricompensa: { gemme: 5000 }, completata: false, progresso: 0 },
  { id: "pgg3", tipo: "leggendaria", titolo: "★ 100 Vittorie", desc: "Vinci 100 battaglie totali", req: { tipo: "battaglie_vinte", amount: 100 }, ricompensa: { gemme: 5000 }, completata: false, progresso: 0 },
  { id: "pgg4", tipo: "leggendaria", titolo: "★ Collezione Suprema", desc: "Ottieni 80+ personaggi", req: { tipo: "personaggi_ottenuti", amount: 80 }, ricompensa: { gemme: 5000 }, completata: false, progresso: 0 },
  { id: "pgg5", tipo: "leggendaria", titolo: "★ Il Risveglio di Morgana", desc: "Ottieni Morgana Rivelata", req: { tipo: "chars_specifici", chars: ["morgana_rivelata"] }, ricompensa: { gemme: 5000 }, completata: false, progresso: 0 },
  // Extra
  { id: "e1", tipo: "unica", titolo: "Primo Confronto", desc: "Affronta la prima battaglia", req: { tipo: "battaglie_giocate", amount: 1 }, ricompensa: { gemme: 500 }, completata: false, progresso: 0 },
  { id: "e2", tipo: "unica", titolo: "10 Pull Club", desc: "Raggiungi 10 pull totali", req: { tipo: "pull_totali", amount: 10 }, ricompensa: { gemme: 1000 }, completata: false, progresso: 0 },
  { id: "e3", tipo: "unica", titolo: "Cento Pull", desc: "Raggiungi 100 pull totali", req: { tipo: "pull_totali", amount: 100 }, ricompensa: { gemme: 5000 }, completata: false, progresso: 0 },
  { id: "e4", tipo: "settimanale", titolo: "5 Boss Sconfitti", desc: "Sconfiggi 5 boss", req: { tipo: "boss_sconfitti", amount: 5 }, ricompensa: { gemme: 3000 }, completata: false, progresso: 0 },
  { id: "e5", tipo: "giornaliera", titolo: "Salva la Partita", desc: "Salva la partita manualmente", req: { tipo: "salvataggi_manuali", amount: 1 }, ricompensa: { gemme: 100 }, completata: false, progresso: 0 },
  { id: "e6", tipo: "unica", titolo: "Chat con un Increato", desc: "Parla con un CDCD nella Chat AI", req: { tipo: "chat_cdcd", amount: 1 }, ricompensa: { gemme: 2000 }, completata: false, progresso: 0 },
  { id: "e7", tipo: "unica", titolo: "Pity Break", desc: "Raggiungere il pity su qualunque banner", req: { tipo: "pity_raggiunto", amount: 1 }, ricompensa: { gemme: 3000 }, completata: false, progresso: 0 },
  { id: "e8", tipo: "settimanale", titolo: "Maratoneta", desc: "Combatti 30 battaglie in una settimana", req: { tipo: "battaglie_giocate", amount: 30 }, ricompensa: { gemme: 4000 }, completata: false, progresso: 0 },
  { id: "e9", tipo: "unica", titolo: "Universo Completo", desc: "Scopri tutti i banner disponibili", req: { tipo: "banner_visitati", amount: 3 }, ricompensa: { gemme: 1500 }, completata: false, progresso: 0 },
  { id: "e10", tipo: "unica", titolo: "Story Listener", desc: "Leggi 5 storie in Story Mode", req: { tipo: "storie_lette", amount: 5 }, ricompensa: { gemme: 2500 }, completata: false, progresso: 0 },
  { id: "e11", tipo: "giornaliera", titolo: "Allenamento Quotidiano", desc: "Combatti 5 battaglie oggi", req: { tipo: "battaglie_giocate", amount: 5 }, ricompensa: { gemme: 600 }, completata: false, progresso: 0 },
  { id: "e12", tipo: "unica", titolo: "Power of Friendship", desc: "Ottieni Nina e Thalirira nel team", req: { tipo: "chars_specifici", chars: ["nina","thalirira"] }, ricompensa: { gemme: 4000 }, completata: false, progresso: 0 },
  { id: "e13", tipo: "unica", titolo: "Il Caos Regna", desc: "Ottieni Nemona, Cole e Aurora", req: { tipo: "chars_specifici", chars: ["nemona","cole","aurora"] }, ricompensa: { gemme: 6000 }, completata: false, progresso: 0 },
  { id: "e14", tipo: "settimanale", titolo: "Difensore", desc: "Vinci 10 battaglie senza perdere un alleato", req: { tipo: "vittorie_perfette", amount: 10 }, ricompensa: { gemme: 5000 }, completata: false, progresso: 0 },
  { id: "e15", tipo: "unica", titolo: "Osserva le Stelle", desc: "Ottieni 3 personaggi con affinità Etere UR", req: { tipo: "ur_etere", amount: 3 }, ricompensa: { gemme: 8000 }, completata: false, progresso: 0 },
];

// ===== NEMICI =====
// Livelli: Comune, Élite, Boss, Boss Epico, Boss Leggendario, Livello CDCD
const NEMICI_DB = [
  // ── COMUNI ──
  { id: "void_soldier",    nome: "Soldato del Vuoto",      hp:5000,   maxHp:5000,   physAtk:300,  physDef:200,  imagAtk:250,  imagDef:180,  primAtk:50,   primDef:40,   spd:5,  critRate:20, affinità:AFFINITA.VUOTO,     emoji:"👹", loot:50,   exp:100,  livello:"Comune" },
  { id: "etere_wisp",      nome: "Fuoco Fatuo Eterico",    hp:3000,   maxHp:3000,   physAtk:200,  physDef:150,  imagAtk:350,  imagDef:200,  primAtk:30,   primDef:25,   spd:8,  critRate:25, affinità:AFFINITA.ETERE,     emoji:"🌟", loot:40,   exp:80,   livello:"Comune" },
  { id: "shadow_imp",      nome: "Diavoletto d'Ombra",     hp:4000,   maxHp:4000,   physAtk:250,  physDef:180,  imagAtk:300,  imagDef:150,  primAtk:40,   primDef:30,   spd:7,  critRate:22, affinità:AFFINITA.VUOTO,     emoji:"😈", loot:45,   exp:90,   livello:"Comune" },
  { id: "steel_golem_sm",  nome: "Golemetto d'Acciaio",    hp:6000,   maxHp:6000,   physAtk:280,  physDef:400,  imagAtk:180,  imagDef:300,  primAtk:20,   primDef:50,   spd:3,  critRate:10, affinità:AFFINITA.ESISTENZA, emoji:"🤖", loot:55,   exp:110,  livello:"Comune" },
  { id: "chaos_pawn",      nome: "Pedina del Caos",        hp:4500,   maxHp:4500,   physAtk:260,  physDef:160,  imagAtk:280,  imagDef:170,  primAtk:35,   primDef:28,   spd:6,  critRate:18, affinità:AFFINITA.VUOTO,     emoji:"🌀", loot:48,   exp:95,   livello:"Comune" },

  // ── ÉLITE ──
  { id: "shadow_demon",    nome: "Demone d'Ombra",         hp:8000,   maxHp:8000,   physAtk:450,  physDef:300,  imagAtk:600,  imagDef:400,  primAtk:80,   primDef:60,   spd:7,  critRate:40, affinità:AFFINITA.VUOTO,     emoji:"👿", loot:120,  exp:240,  livello:"Élite" },
  { id: "star_wraith",     nome: "Spettro Stellare",       hp:7000,   maxHp:7000,   physAtk:400,  physDef:250,  imagAtk:550,  imagDef:350,  primAtk:70,   primDef:55,   spd:9,  critRate:45, affinità:AFFINITA.ETERE,     emoji:"👻", loot:110,  exp:220,  livello:"Élite" },
  { id: "void_stalker",    nome: "Predatore del Vuoto",    hp:9000,   maxHp:9000,   physAtk:500,  physDef:320,  imagAtk:480,  imagDef:300,  primAtk:90,   primDef:65,   spd:8,  critRate:38, affinità:AFFINITA.VUOTO,     emoji:"🦂", loot:135,  exp:270,  livello:"Élite" },
  { id: "etere_hunter",    nome: "Cacciatore Eterico",     hp:7500,   maxHp:7500,   physAtk:420,  physDef:280,  imagAtk:520,  imagDef:360,  primAtk:75,   primDef:58,   spd:10, critRate:42, affinità:AFFINITA.ETERE,     emoji:"🦅", loot:125,  exp:250,  livello:"Élite" },
  { id: "iron_sentinel",   nome: "Sentinella di Ferro",    hp:11000,  maxHp:11000,  physAtk:380,  physDef:600,  imagAtk:300,  imagDef:500,  primAtk:50,   primDef:80,   spd:4,  critRate:15, affinità:AFFINITA.ESISTENZA, emoji:"🛡️", loot:140,  exp:280,  livello:"Élite" },

  // ── BOSS ──
  { id: "chaos_beast",     nome: "Bestia del Caos",        hp:15000,  maxHp:15000,  physAtk:700,  physDef:500,  imagAtk:600,  imagDef:400,  primAtk:150,  primDef:120,  spd:4,  critRate:30, affinità:AFFINITA.VUOTO,     emoji:"🐉", loot:200,  exp:400,  livello:"Boss",         isBoss:true },
  { id: "crystal_guardian",nome: "Guardiano Cristallino",  hp:20000,  maxHp:20000,  physAtk:900,  physDef:1200, imagAtk:700,  imagDef:950,  primAtk:200,  primDef:250,  spd:3,  critRate:20, affinità:AFFINITA.ESISTENZA, emoji:"💎", loot:320,  exp:640,  livello:"Boss",         isBoss:true },
  { id: "inferno_hydra",   nome: "Idra dell'Inferno",      hp:18000,  maxHp:18000,  physAtk:800,  physDef:450,  imagAtk:750,  imagDef:420,  primAtk:160,  primDef:110,  spd:5,  critRate:35, affinità:AFFINITA.ETERE,     emoji:"🐍", loot:280,  exp:560,  livello:"Boss",         isBoss:true },
  { id: "void_colossus",   nome: "Colosso del Vuoto",      hp:25000,  maxHp:25000,  physAtk:1000, physDef:800,  imagAtk:800,  imagDef:650,  primAtk:220,  primDef:180,  spd:2,  critRate:25, affinità:AFFINITA.VUOTO,     emoji:"🌑", loot:400,  exp:800,  livello:"Boss",         isBoss:true },
  { id: "eternal_sphinx",  nome: "Sfinge Eterna",          hp:22000,  maxHp:22000,  physAtk:850,  physDef:700,  imagAtk:900,  imagDef:750,  primAtk:190,  primDef:200,  spd:6,  critRate:40, affinità:AFFINITA.ESISTENZA, emoji:"🦁", loot:360,  exp:720,  livello:"Boss",         isBoss:true },

  // ── BOSS EPICI ──
  { id: "primordial_golem",nome: "Golem Primordiale",      hp:40000,  maxHp:40000,  physAtk:1500, physDef:1800, imagAtk:1000, imagDef:1500, primAtk:400,  primDef:500,  spd:2,  critRate:20, affinità:AFFINITA.ESISTENZA, emoji:"🗿", loot:600,  exp:1200, livello:"Epico",        isBoss:true },
  { id: "void_titan",      nome: "Titano del Vuoto",       hp:60000,  maxHp:60000,  physAtk:2800, physDef:2200, imagAtk:2200, imagDef:1900, primAtk:600,  primDef:500,  spd:2,  critRate:50, affinità:AFFINITA.VUOTO,     emoji:"🌀", loot:900,  exp:1800, livello:"Epico",        isBoss:true },
  { id: "chaos_emperor",   nome: "Imperatore del Caos",    hp:55000,  maxHp:55000,  physAtk:2600, physDef:1800, imagAtk:2400, imagDef:1600, primAtk:550,  primDef:420,  spd:5,  critRate:55, affinità:AFFINITA.VUOTO,     emoji:"👑", loot:850,  exp:1700, livello:"Epico",        isBoss:true },
  { id: "etere_leviathan", nome: "Leviatano Eterico",      hp:50000,  maxHp:50000,  physAtk:2400, physDef:1600, imagAtk:2800, imagDef:2000, primAtk:500,  primDef:380,  spd:4,  critRate:48, affinità:AFFINITA.ETERE,     emoji:"🐋", loot:800,  exp:1600, livello:"Epico",        isBoss:true },
  { id: "sovereign_wraith",nome: "Spettro Sovrano",        hp:65000,  maxHp:65000,  physAtk:3000, physDef:2000, imagAtk:2600, imagDef:1800, primAtk:700,  primDef:550,  spd:6,  critRate:58, affinità:AFFINITA.ESISTENZA, emoji:"💀", loot:950,  exp:1900, livello:"Epico",        isBoss:true },

  // ── BOSS LEGGENDARI (potenziati) ──
  { id: "nemesis_prime",   nome: "Nemesi Primordiale",     hp:350000,  maxHp:350000,  physAtk:18000,physDef:14000,imagAtk:16000,imagDef:12000,primAtk:8000, primDef:6000, spd:9,  critRate:75, affinità:AFFINITA.VUOTO,     emoji:"⚡", loot:5000,  exp:12000, livello:"Leggendario",  isBoss:true, isLegend:true },
  { id: "astral_titan",    nome: "Titano Astrale",         hp:420000,  maxHp:420000,  physAtk:20000,physDef:17000,imagAtk:22000,imagDef:18000,primAtk:10000,primDef:8000, spd:6,  critRate:80, affinità:AFFINITA.ETERE,     emoji:"🌠", loot:6000,  exp:15000, livello:"Leggendario",  isBoss:true, isLegend:true },
  { id: "void_god",        nome: "Dio del Vuoto",          hp:500000,  maxHp:500000,  physAtk:25000,physDef:20000,imagAtk:24000,imagDef:19000,primAtk:14000,primDef:12000,spd:7,  critRate:85, affinità:AFFINITA.VUOTO,     emoji:"🕳️", loot:8000,  exp:20000, livello:"Leggendario",  isBoss:true, isLegend:true },
  { id: "stellar_sovereign",nome:"Sovrano Stellare",       hp:600000,  maxHp:600000,  physAtk:28000,physDef:22000,imagAtk:30000,imagDef:24000,primAtk:16000,primDef:14000,spd:5,  critRate:82, affinità:AFFINITA.ETERE,     emoji:"🌌", loot:9000,  exp:25000, livello:"Leggendario",  isBoss:true, isLegend:true },
  { id: "chaos_sovereign",  nome:"Sovrano del Caos",       hp:700000,  maxHp:700000,  physAtk:32000,physDef:18000,imagAtk:35000,imagDef:20000,primAtk:20000,primDef:15000,spd:11, critRate:88, affinità:AFFINITA.VUOTO,     emoji:"🌀", loot:10000, exp:28000, livello:"Leggendario",  isBoss:true, isLegend:true },

  // ── BOSS AI LIMITI DELL'IMPOSSIBILE ──
  { id: "oblivion_herald",  nome: "Araldo dell'Oblio",     hp:1200000, maxHp:1200000, physAtk:45000,physDef:38000,imagAtk:50000,imagDef:42000,primAtk:30000,primDef:25000,spd:8,  critRate:90, affinità:AFFINITA.ESISTENZA, emoji:"☄️", loot:18000, exp:50000, livello:"Impossibile",  isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "entropy_god",      nome: "Dio dell'Entropia",     hp:1500000, maxHp:1500000, physAtk:55000,physDef:30000,imagAtk:45000,imagDef:28000,primAtk:65000,primDef:20000,spd:10, critRate:93, affinità:AFFINITA.VUOTO,     emoji:"🕳️", loot:22000, exp:60000, livello:"Impossibile",  isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "null_emperor",     nome: "Imperatore del Nulla",  hp:2000000, maxHp:2000000, physAtk:60000,physDef:55000,imagAtk:65000,imagDef:58000,primAtk:80000,primDef:70000,spd:12, critRate:95, affinità:AFFINITA.ESISTENZA, emoji:"👁️", loot:30000, exp:80000, livello:"Impossibile",  isBoss:true, isLegend:true, isCDCDLevel:true },


  // ── COMUNI (10 nuovi) ──
  { id: "dust_wraith",      nome: "Spettro di Polvere",     hp:3500,   maxHp:3500,   physAtk:220,  physDef:160,  imagAtk:280,  imagDef:140,  primAtk:35,   primDef:25,   spd:6,  critRate:18, affinità:AFFINITA.VUOTO,     emoji:"💨", loot:42,   exp:85,   livello:"Comune" },
  { id: "crystal_shard",    nome: "Scheggia Cristallina",   hp:4200,   maxHp:4200,   physAtk:240,  physDef:350,  imagAtk:200,  imagDef:280,  primAtk:25,   primDef:45,   spd:4,  critRate:12, affinità:AFFINITA.ESISTENZA, emoji:"🔷", loot:46,   exp:92,   livello:"Comune" },
  { id: "void_sprite",      nome: "Spirito del Vuoto",      hp:3200,   maxHp:3200,   physAtk:180,  physDef:130,  imagAtk:320,  imagDef:190,  primAtk:30,   primDef:22,   spd:9,  critRate:26, affinità:AFFINITA.VUOTO,     emoji:"🌫️", loot:38,   exp:76,   livello:"Comune" },
  { id: "iron_pup",         nome: "Cucciolo di Ferro",      hp:5500,   maxHp:5500,   physAtk:260,  physDef:420,  imagAtk:160,  imagDef:310,  primAtk:20,   primDef:48,   spd:3,  critRate:8,  affinità:AFFINITA.ESISTENZA, emoji:"🐾", loot:52,   exp:104,  livello:"Comune" },
  { id: "etere_moth",       nome: "Falena Eterica",         hp:2800,   maxHp:2800,   physAtk:170,  physDef:120,  imagAtk:310,  imagDef:180,  primAtk:28,   primDef:20,   spd:10, critRate:28, affinità:AFFINITA.ETERE,     emoji:"🦋", loot:36,   exp:72,   livello:"Comune" },
  { id: "chaos_runt",       nome: "Rinnegato del Caos",     hp:4800,   maxHp:4800,   physAtk:270,  physDef:170,  imagAtk:290,  imagDef:175,  primAtk:38,   primDef:30,   spd:7,  critRate:20, affinità:AFFINITA.VUOTO,     emoji:"😤", loot:50,   exp:100,  livello:"Comune" },
  { id: "stone_wisp",       nome: "Fuoco Fatuo Pietroso",   hp:4000,   maxHp:4000,   physAtk:210,  physDef:300,  imagAtk:190,  imagDef:240,  primAtk:22,   primDef:38,   spd:5,  critRate:14, affinità:AFFINITA.ESISTENZA, emoji:"🪨", loot:44,   exp:88,   livello:"Comune" },
  { id: "shadow_rat",       nome: "Ratto d'Ombra",          hp:2500,   maxHp:2500,   physAtk:200,  physDef:110,  imagAtk:260,  imagDef:130,  primAtk:32,   primDef:18,   spd:11, critRate:30, affinità:AFFINITA.VUOTO,     emoji:"🐀", loot:34,   exp:68,   livello:"Comune" },
  { id: "static_orb",       nome: "Orbe Statico",           hp:3800,   maxHp:3800,   physAtk:190,  physDef:140,  imagAtk:340,  imagDef:210,  primAtk:33,   primDef:24,   spd:8,  critRate:22, affinità:AFFINITA.ETERE,     emoji:"🔮", loot:40,   exp:80,   livello:"Comune" },
  { id: "bone_crawler",     nome: "Artiglio d'Osso",        hp:4600,   maxHp:4600,   physAtk:245,  physDef:175,  imagAtk:270,  imagDef:158,  primAtk:36,   primDef:27,   spd:6,  critRate:19, affinità:AFFINITA.VUOTO,     emoji:"🦴", loot:47,   exp:94,   livello:"Comune" },

  // ── ÉLITE (10 nuovi) ──
  { id: "hex_knight",       nome: "Cavaliere Maledetto",    hp:9500,   maxHp:9500,   physAtk:480,  physDef:380,  imagAtk:560,  imagDef:420,  primAtk:85,   primDef:68,   spd:6,  critRate:38, affinità:AFFINITA.VUOTO,     emoji:"🗡️", loot:128,  exp:256,  livello:"Élite" },
  { id: "prism_guardian",   nome: "Guardiano Prismatico",   hp:10000,  maxHp:10000,  physAtk:420,  physDef:580,  imagAtk:480,  imagDef:520,  primAtk:65,   primDef:88,   spd:3,  critRate:18, affinità:AFFINITA.ESISTENZA, emoji:"🌈", loot:145,  exp:290,  livello:"Élite" },
  { id: "void_reaper",      nome: "Mietitore del Vuoto",    hp:8500,   maxHp:8500,   physAtk:530,  physDef:290,  imagAtk:510,  imagDef:270,  primAtk:95,   primDef:62,   spd:10, critRate:46, affinità:AFFINITA.VUOTO,     emoji:"⚔️", loot:132,  exp:264,  livello:"Élite" },
  { id: "storm_elemental",  nome: "Elementale della Tempesta",hp:8000, maxHp:8000,   physAtk:440,  physDef:260,  imagAtk:590,  imagDef:380,  primAtk:78,   primDef:58,   spd:9,  critRate:43, affinità:AFFINITA.ETERE,     emoji:"⚡", loot:118,  exp:236,  livello:"Élite" },
  { id: "iron_colossus_sm", nome: "Piccolo Colosso di Ferro",hp:12000, maxHp:12000,  physAtk:400,  physDef:650,  imagAtk:310,  imagDef:550,  primAtk:55,   primDef:90,   spd:2,  critRate:12, affinità:AFFINITA.ESISTENZA, emoji:"🤖", loot:150,  exp:300,  livello:"Élite" },
  { id: "chaos_knight",     nome: "Cavaliere del Caos",     hp:9200,   maxHp:9200,   physAtk:510,  physDef:310,  imagAtk:490,  imagDef:295,  primAtk:88,   primDef:63,   spd:8,  critRate:41, affinità:AFFINITA.VUOTO,     emoji:"🌀", loot:136,  exp:272,  livello:"Élite" },
  { id: "ash_phoenix",      nome: "Fenice di Cenere",       hp:7500,   maxHp:7500,   physAtk:460,  physDef:240,  imagAtk:545,  imagDef:340,  primAtk:72,   primDef:52,   spd:11, critRate:48, affinità:AFFINITA.ETERE,     emoji:"🔥", loot:115,  exp:230,  livello:"Élite" },
  { id: "obsidian_golem_sm",nome: "Golemetto Ossidiana",    hp:10500,  maxHp:10500,  physAtk:390,  physDef:620,  imagAtk:290,  imagDef:530,  primAtk:50,   primDef:85,   spd:2,  critRate:10, affinità:AFFINITA.ESISTENZA, emoji:"⬛", loot:142,  exp:284,  livello:"Élite" },
  { id: "spectral_wolf",    nome: "Lupo Spettrale",         hp:8200,   maxHp:8200,   physAtk:490,  physDef:270,  imagAtk:470,  imagDef:255,  primAtk:82,   primDef:60,   spd:12, critRate:50, affinità:AFFINITA.VUOTO,     emoji:"🐺", loot:122,  exp:244,  livello:"Élite" },
  { id: "rune_archer",      nome: "Arciere Runico",         hp:7800,   maxHp:7800,   physAtk:450,  physDef:250,  imagAtk:535,  imagDef:355,  primAtk:74,   primDef:56,   spd:10, critRate:44, affinità:AFFINITA.ETERE,     emoji:"🏹", loot:120,  exp:240,  livello:"Élite" },

  // ── BOSS (10 nuovi) ──
  { id: "magma_titan",      nome: "Titano di Magma",        hp:19000,  maxHp:19000,  physAtk:850,  physDef:620,  imagAtk:640,  imagDef:480,  primAtk:175,  primDef:135,  spd:3,  critRate:28, affinità:AFFINITA.ETERE,     emoji:"🌋", loot:260,  exp:520,  livello:"Boss",  isBoss:true },
  { id: "frost_wyrm",       nome: "Viverna di Ghiaccio",    hp:17000,  maxHp:17000,  physAtk:780,  physDef:520,  imagAtk:720,  imagDef:500,  primAtk:155,  primDef:118,  spd:5,  critRate:32, affinità:AFFINITA.ESISTENZA, emoji:"❄️", loot:240,  exp:480,  livello:"Boss",  isBoss:true },
  { id: "iron_citadel",     nome: "Cittadella di Ferro",    hp:28000,  maxHp:28000,  physAtk:950,  physDef:1400, imagAtk:650,  imagDef:1100, primAtk:180,  primDef:270,  spd:1,  critRate:15, affinità:AFFINITA.ESISTENZA, emoji:"🏰", loot:450,  exp:900,  livello:"Boss",  isBoss:true },
  { id: "shadow_queen",     nome: "Regina delle Ombre",     hp:22000,  maxHp:22000,  physAtk:880,  physDef:540,  imagAtk:920,  imagDef:680,  primAtk:200,  primDef:165,  spd:7,  critRate:42, affinità:AFFINITA.VUOTO,     emoji:"👸", loot:350,  exp:700,  livello:"Boss",  isBoss:true },
  { id: "storm_emperor",    nome: "Imperatore della Tempesta",hp:16000,maxHp:16000,  physAtk:820,  physDef:480,  imagAtk:870,  imagDef:550,  primAtk:165,  primDef:108,  spd:8,  critRate:38, affinità:AFFINITA.ETERE,     emoji:"🌪️", loot:220,  exp:440,  livello:"Boss",  isBoss:true },
  { id: "ancient_golem",    nome: "Golem Antico",           hp:24000,  maxHp:24000,  physAtk:920,  physDef:1100, imagAtk:720,  imagDef:900,  primAtk:195,  primDef:235,  spd:2,  critRate:22, affinità:AFFINITA.ESISTENZA, emoji:"🗿", loot:380,  exp:760,  livello:"Boss",  isBoss:true },
  { id: "void_serpent",     nome: "Serpente del Vuoto",     hp:21000,  maxHp:21000,  physAtk:840,  physDef:460,  imagAtk:800,  imagDef:440,  primAtk:185,  primDef:128,  spd:6,  critRate:36, affinità:AFFINITA.VUOTO,     emoji:"🐍", loot:340,  exp:680,  livello:"Boss",  isBoss:true },
  { id: "rune_colossus",    nome: "Colosso Runico",         hp:26000,  maxHp:26000,  physAtk:1050, physDef:1300, imagAtk:780,  imagDef:1050, primAtk:210,  primDef:255,  spd:2,  critRate:18, affinità:AFFINITA.ESISTENZA, emoji:"🔱", loot:420,  exp:840,  livello:"Boss",  isBoss:true },
  { id: "blood_phoenix",    nome: "Fenice di Sangue",       hp:20000,  maxHp:20000,  physAtk:860,  physDef:490,  imagAtk:810,  imagDef:460,  primAtk:178,  primDef:122,  spd:7,  critRate:40, affinità:AFFINITA.ETERE,     emoji:"🦅", loot:310,  exp:620,  livello:"Boss",  isBoss:true },
  { id: "chaos_hydra",      nome: "Idra del Caos",          hp:23000,  maxHp:23000,  physAtk:900,  physDef:550,  imagAtk:850,  imagDef:520,  primAtk:192,  primDef:145,  spd:4,  critRate:33, affinità:AFFINITA.VUOTO,     emoji:"🐲", loot:365,  exp:730,  livello:"Boss",  isBoss:true },

  // ── BOSS EPICI (10 nuovi) ──
  { id: "void_archon",      nome: "Arconte del Vuoto",      hp:48000,  maxHp:48000,  physAtk:1700, physDef:1400, imagAtk:1500, imagDef:1200, primAtk:450,  primDef:380,  spd:5,  critRate:52, affinità:AFFINITA.VUOTO,     emoji:"👁️", loot:720,  exp:1440, livello:"Epico",  isBoss:true },
  { id: "stellar_demon",    nome: "Demone Stellare",        hp:58000,  maxHp:58000,  physAtk:2500, physDef:1600, imagAtk:2700, imagDef:1700, primAtk:580,  primDef:430,  spd:7,  critRate:56, affinità:AFFINITA.ETERE,     emoji:"⭐", loot:870,  exp:1740, livello:"Epico",  isBoss:true },
  { id: "iron_behemoth",    nome: "Behemoth di Ferro",      hp:75000,  maxHp:75000,  physAtk:1800, physDef:3500, imagAtk:1200, imagDef:2800, primAtk:350,  primDef:700,  spd:1,  critRate:20, affinità:AFFINITA.ESISTENZA, emoji:"🦏", loot:1050, exp:2100, livello:"Epico",  isBoss:true },
  { id: "chaos_herald",     nome: "Araldo del Caos",        hp:52000,  maxHp:52000,  physAtk:2300, physDef:1500, imagAtk:2500, imagDef:1600, primAtk:520,  primDef:400,  spd:8,  critRate:58, affinità:AFFINITA.VUOTO,     emoji:"📯", loot:820,  exp:1640, livello:"Epico",  isBoss:true },
  { id: "astral_golem",     nome: "Golem Astrale",          hp:62000,  maxHp:62000,  physAtk:1900, physDef:2800, imagAtk:1600, imagDef:2400, primAtk:420,  primDef:580,  spd:2,  critRate:25, affinità:AFFINITA.ETERE,     emoji:"🌠", loot:920,  exp:1840, livello:"Epico",  isBoss:true },
  { id: "shadow_emperor",   nome: "Imperatore delle Ombre", hp:68000,  maxHp:68000,  physAtk:3100, physDef:2100, imagAtk:2700, imagDef:1900, primAtk:720,  primDef:560,  spd:6,  critRate:60, affinità:AFFINITA.VUOTO,     emoji:"🌑", loot:980,  exp:1960, livello:"Epico",  isBoss:true },
  { id: "rune_hydra",       nome: "Idra Runica",            hp:56000,  maxHp:56000,  physAtk:2600, physDef:1700, imagAtk:2300, imagDef:1500, primAtk:560,  primDef:420,  spd:5,  critRate:54, affinità:AFFINITA.ESISTENZA, emoji:"🔱", loot:840,  exp:1680, livello:"Epico",  isBoss:true },
  { id: "frost_sovereign",  nome: "Sovrano del Gelo",       hp:45000,  maxHp:45000,  physAtk:1600, physDef:1900, imagAtk:1800, imagDef:2100, primAtk:400,  primDef:460,  spd:3,  critRate:48, affinità:AFFINITA.ESISTENZA, emoji:"🧊", loot:680,  exp:1360, livello:"Epico",  isBoss:true },
  { id: "storm_hydra",      nome: "Idra della Tempesta",    hp:53000,  maxHp:53000,  physAtk:2400, physDef:1550, imagAtk:2600, imagDef:1650, primAtk:540,  primDef:410,  spd:6,  critRate:53, affinità:AFFINITA.ETERE,     emoji:"🌪️", loot:810,  exp:1620, livello:"Epico",  isBoss:true },
  { id: "ancient_titan",    nome: "Titano Antico",          hp:70000,  maxHp:70000,  physAtk:3200, physDef:2300, imagAtk:2800, imagDef:2000, primAtk:740,  primDef:580,  spd:4,  critRate:55, affinità:AFFINITA.ESISTENZA, emoji:"🏛️", loot:1000, exp:2000, livello:"Epico",  isBoss:true },

  // ── BOSS LEGGENDARI (10 nuovi) ──
  { id: "void_archpriest",  nome: "Arcisacerdote del Vuoto",hp:400000, maxHp:400000, physAtk:19000,physDef:15000,imagAtk:17000,imagDef:13000,primAtk:9500, primDef:7000, spd:7,  critRate:76, affinità:AFFINITA.VUOTO,     emoji:"🧙", loot:5500, exp:13500, livello:"Leggendario", isBoss:true, isLegend:true },
  { id: "stellar_dragon",   nome: "Drago Stellare",         hp:480000, maxHp:480000, physAtk:22000,physDef:18000,imagAtk:24000,imagDef:19500,primAtk:11500,primDef:9000, spd:5,  critRate:78, affinità:AFFINITA.ETERE,     emoji:"🐉", loot:6500, exp:16000, livello:"Leggendario", isBoss:true, isLegend:true },
  { id: "iron_sovereign",   nome: "Sovrano di Ferro",       hp:380000, maxHp:380000, physAtk:17000,physDef:25000,imagAtk:14000,imagDef:22000,primAtk:7500, primDef:11000,spd:3,  critRate:65, affinità:AFFINITA.ESISTENZA, emoji:"🛡️", loot:5200, exp:12500, livello:"Leggendario", isBoss:true, isLegend:true },
  { id: "chaos_god_minor",  nome: "Dio Minore del Caos",    hp:550000, maxHp:550000, physAtk:26000,physDef:17000,imagAtk:30000,imagDef:19000,primAtk:16000,primDef:13000,spd:10, critRate:84, affinità:AFFINITA.VUOTO,     emoji:"🌀", loot:7500, exp:19000, livello:"Leggendario", isBoss:true, isLegend:true },
  { id: "astral_sovereign", nome: "Sovrano Astrale",        hp:520000, maxHp:520000, physAtk:24000,physDef:19000,imagAtk:26000,imagDef:21000,primAtk:12500,primDef:10500,spd:6,  critRate:81, affinità:AFFINITA.ETERE,     emoji:"🌟", loot:7000, exp:18000, livello:"Leggendario", isBoss:true, isLegend:true },
  { id: "void_archon_prime",nome: "Arconte Primordiale",    hp:650000, maxHp:650000, physAtk:30000,physDef:20000,imagAtk:33000,imagDef:22000,primAtk:18000,primDef:16000,spd:9,  critRate:86, affinità:AFFINITA.VUOTO,     emoji:"⚫", loot:9500, exp:26000, livello:"Leggendario", isBoss:true, isLegend:true },
  { id: "rune_dragon",      nome: "Drago Runico",           hp:430000, maxHp:430000, physAtk:21000,physDef:16500,imagAtk:23000,imagDef:18000,primAtk:10500,primDef:8500, spd:6,  critRate:79, affinità:AFFINITA.ESISTENZA, emoji:"🔱", loot:6200, exp:15500, livello:"Leggendario", isBoss:true, isLegend:true },
  { id: "shadow_sovereign", nome: "Sovrano delle Ombre",    hp:580000, maxHp:580000, physAtk:27000,physDef:16000,imagAtk:29000,imagDef:17500,primAtk:17000,primDef:14000,spd:10, critRate:83, affinità:AFFINITA.VUOTO,     emoji:"🌒", loot:8000, exp:21000, livello:"Leggendario", isBoss:true, isLegend:true },
  { id: "primordial_titan", nome: "Titano Primordiale",     hp:750000, maxHp:750000, physAtk:35000,physDef:25000,imagAtk:38000,imagDef:28000,primAtk:22000,primDef:18000,spd:8,  critRate:87, affinità:AFFINITA.ESISTENZA, emoji:"🏛️", loot:11000,exp:30000, livello:"Leggendario", isBoss:true, isLegend:true },
  { id: "etere_titan",      nome: "Titano Eterico",         hp:460000, maxHp:460000, physAtk:21500,physDef:17500,imagAtk:23500,imagDef:19000,primAtk:11000,primDef:9500, spd:7,  critRate:80, affinità:AFFINITA.ETERE,     emoji:"⚡", loot:6800, exp:17000, livello:"Leggendario", isBoss:true, isLegend:true },

  // ── IMPOSSIBILI (10 nuovi) ──
  { id: "void_sovereign_abs",nome:"Sovrano Assoluto del Vuoto",hp:1800000,maxHp:1800000,physAtk:58000,physDef:42000,imagAtk:62000,imagDef:46000,primAtk:85000,primDef:72000,spd:11,critRate:92, affinità:AFFINITA.VUOTO,     emoji:"⚫", loot:26000,exp:70000, livello:"Impossibile", isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "stellar_annihilator",nome:"Annientatore Stellare",hp:2200000,maxHp:2200000,physAtk:65000,physDef:38000,imagAtk:58000,imagDef:35000,primAtk:95000,primDef:25000,spd:13,critRate:94, affinità:AFFINITA.ETERE,     emoji:"💥", loot:32000,exp:85000, livello:"Impossibile", isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "chaos_absolute",    nome:"Caos Assoluto",          hp:1600000,maxHp:1600000,physAtk:52000,physDef:28000,imagAtk:70000,imagDef:32000,primAtk:75000,primDef:18000,spd:14, critRate:93, affinità:AFFINITA.VUOTO,     emoji:"🌀", loot:24000,exp:65000, livello:"Impossibile", isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "iron_god",          nome:"Dio di Ferro",           hp:2500000,maxHp:2500000,physAtk:48000,physDef:90000,imagAtk:38000,imagDef:78000,primAtk:42000,primDef:88000,spd:5,  critRate:85, affinità:AFFINITA.ESISTENZA, emoji:"⚙️", loot:36000,exp:95000, livello:"Impossibile", isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "primordial_shadow", nome:"Ombra Primordiale",      hp:1400000,maxHp:1400000,physAtk:50000,physDef:32000,imagAtk:48000,imagDef:30000,primAtk:72000,primDef:22000,spd:12, critRate:91, affinità:AFFINITA.VUOTO,     emoji:"🌑", loot:21000,exp:58000, livello:"Impossibile", isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "rune_apocalypse",   nome:"Apocalisse Runica",      hp:3000000,maxHp:3000000,physAtk:72000,physDef:65000,imagAtk:78000,imagDef:70000,primAtk:100000,primDef:85000,spd:9, critRate:95, affinità:AFFINITA.ESISTENZA, emoji:"🔱", loot:45000,exp:120000,livello:"Impossibile", isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "etere_apocalypse",  nome:"Apocalisse Eterica",     hp:1700000,maxHp:1700000,physAtk:56000,physDef:36000,imagAtk:60000,imagDef:40000,primAtk:88000,primDef:28000,spd:10, critRate:92, affinità:AFFINITA.ETERE,     emoji:"⚡", loot:25000,exp:68000, livello:"Impossibile", isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "sovereign_null",    nome:"Sovrano del Nulla",      hp:2800000,maxHp:2800000,physAtk:68000,physDef:60000,imagAtk:72000,imagDef:64000,primAtk:92000,primDef:78000,spd:8,  critRate:94, affinità:AFFINITA.ESISTENZA, emoji:"🕳️", loot:42000,exp:110000,livello:"Impossibile", isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "chaos_incarnate",   nome:"Caos Incarnato",         hp:1300000,maxHp:1300000,physAtk:47000,physDef:26000,imagAtk:68000,imagDef:30000,primAtk:68000,primDef:16000,spd:15, critRate:93, affinità:AFFINITA.VUOTO,     emoji:"💀", loot:20000,exp:55000, livello:"Impossibile", isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "void_overmind",     nome:"Supermente del Vuoto",   hp:2100000,maxHp:2100000,physAtk:62000,physDef:50000,imagAtk:58000,imagDef:47000,primAtk:88000,primDef:68000,spd:10, critRate:93, affinità:AFFINITA.VUOTO,     emoji:"🧠", loot:31000,exp:82000, livello:"Impossibile", isBoss:true, isLegend:true, isCDCDLevel:true },

  // ── LIVELLO CDCD (10 nuovi) ──
  { id: "corrupted_hyperion",nome:"Hyperion Corrotto",      hp:1500000,maxHp:1500000,physAtk:65000,physDef:55000,imagAtk:60000,imagDef:50000,primAtk:45000,primDef:38000,spd:7,  critRate:95, affinità:AFFINITA.ETERE,     emoji:"⚡", loot:40000,exp:150000,livello:"CDCD",  isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "inverted_guardial", nome:"Guardial Invertita",     hp:3000000,maxHp:3000000,physAtk:58000,physDef:62000,imagAtk:64000,imagDef:68000,primAtk:40000,primDef:44000,spd:3,  critRate:98, affinità:AFFINITA.ETERE,     emoji:"🌑", loot:55000,exp:200000,livello:"CDCD",  isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "nemona_true_form",  nome:"Nemona — Forma Vera",    hp:2000000,maxHp:2000000,physAtk:72000,physDef:40000,imagAtk:78000,imagDef:44000,primAtk:55000,primDef:30000,spd:10, critRate:97, affinità:AFFINITA.VUOTO,     emoji:"🌀", loot:45000,exp:170000,livello:"CDCD",  isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "xeratius_reborn",   nome:"Xeratius Rinato",        hp:1200000,maxHp:1200000,physAtk:120000,physDef:8000, imagAtk:80000,imagDef:5000, primAtk:200000,primDef:4000,spd:12, critRate:99, affinità:AFFINITA.VUOTO,     emoji:"🕳️", loot:38000,exp:140000,livello:"CDCD",  isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "obsidia_wrath",     nome:"Ira di Obsidia",         hp:4000000,maxHp:4000000,physAtk:80000,physDef:90000,imagAtk:85000,imagDef:95000,primAtk:120000,primDef:110000,spd:4, critRate:100,affinità:AFFINITA.ESISTENZA, emoji:"👑", loot:65000,exp:250000,livello:"CDCD",  isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "the_first_void",    nome:"Il Primo Vuoto",         hp:6000000,maxHp:6000000,physAtk:85000,physDef:80000,imagAtk:90000,imagDef:85000,primAtk:110000,primDef:100000,spd:5, critRate:99, affinità:AFFINITA.VUOTO,     emoji:"∞",  loot:75000,exp:300000,livello:"CDCD",  isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "creation_destroyer",nome:"Distruttore della Creazione",hp:3500000,maxHp:3500000,physAtk:75000,physDef:68000,imagAtk:82000,imagDef:72000,primAtk:105000,primDef:95000,spd:6,critRate:98, affinità:AFFINITA.ESISTENZA, emoji:"💫", loot:58000,exp:220000,livello:"CDCD",  isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "star_devourer",     nome:"Divoratore di Stelle",   hp:2500000,maxHp:2500000,physAtk:68000,physDef:58000,imagAtk:75000,imagDef:63000,primAtk:95000,primDef:85000,spd:8,  critRate:97, affinità:AFFINITA.ETERE,     emoji:"🌌", loot:48000,exp:180000,livello:"CDCD",  isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "absolute_entropy",  nome:"Entropia Assoluta",      hp:8000000,maxHp:8000000,physAtk:95000,physDef:88000,imagAtk:100000,imagDef:92000,primAtk:130000,primDef:120000,spd:7,critRate:100,affinità:AFFINITA.VUOTO,     emoji:"☠️", loot:99000,exp:500000,livello:"CDCD",  isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "primordial_end",    nome:"La Fine Primordiale",    hp:10000000,maxHp:10000000,physAtk:100000,physDef:95000,imagAtk:105000,imagDef:98000,primAtk:150000,primDef:140000,spd:6,critRate:100,affinità:AFFINITA.ESISTENZA,emoji:"🔮", loot:120000,exp:999999,livello:"CDCD", isBoss:true, isLegend:true, isCDCDLevel:true },
  // ── QUASI IMPOSSIBILI — tra Impossibile e CDCD ──
  { id: "abyss_sovereign",   nome: "Sovrano dell'Abisso",   hp:5000000, maxHp:5000000, physAtk:88000,physDef:75000,imagAtk:70000,imagDef:65000,primAtk:180000,primDef:140000,spd:4,critRate:60,loot:2000,exp:8000,affinità:"Void",   livello:"Quasi-Impossibile",emoji:"🌑",isBoss:true },
  { id: "eternal_devourer",  nome: "Divoratore Eterno",     hp:6500000, maxHp:6500000, physAtk:95000,physDef:82000,imagAtk:78000,imagDef:70000,primAtk:210000,primDef:160000,spd:3,critRate:55,loot:2500,exp:9000,affinità:"Etere",   livello:"Quasi-Impossibile",emoji:"🌀",isBoss:true },
  { id: "null_sovereign",    nome: "Sovrano del Nulla Assoluto",hp:8000000,maxHp:8000000,physAtk:105000,physDef:95000,imagAtk:88000,imagDef:80000,primAtk:250000,primDef:190000,spd:5,critRate:70,loot:3000,exp:10000,affinità:"Void",  livello:"Quasi-Impossibile",emoji:"⬛",isBoss:true },
  { id: "omega_entropy",     nome: "Entropia Omega",        hp:4500000, maxHp:4500000, physAtk:82000,physDef:68000,imagAtk:75000,imagDef:62000,primAtk:195000,primDef:150000,spd:6,critRate:65,loot:2200,exp:8500,affinità:"Caos",    livello:"Quasi-Impossibile",emoji:"♾️",isBoss:true },
  { id: "primordial_tyrant", nome: "Tiranno Primordiale",   hp:9000000, maxHp:9000000, physAtk:115000,physDef:100000,imagAtk:95000,imagDef:88000,primAtk:280000,primDef:220000,spd:4,critRate:75,loot:3500,exp:12000,affinità:"Primordiale",livello:"Quasi-Impossibile",emoji:"👁️",isBoss:true },
  { id: "stellar_executioner",nome:"Esecutore Stellare",    hp:7200000, maxHp:7200000, physAtk:99000,physDef:87000,imagAtk:84000,imagDef:76000,primAtk:230000,primDef:175000,spd:5,critRate:68,loot:2800,exp:9500,affinità:"Stellare", livello:"Quasi-Impossibile",emoji:"⭐",isBoss:true },
  { id: "void_singularity",  nome: "Singolarità del Vuoto", hp:12000000,maxHp:12000000,physAtk:125000,physDef:110000,imagAtk:100000,imagDef:95000,primAtk:320000,primDef:260000,spd:3,critRate:80,loot:4000,exp:15000,affinità:"Void",  livello:"Quasi-Impossibile",emoji:"🕳️",isBoss:true },
  { id: "incarnated_end",    nome: "La Fine Incarnata",     hp:15000000,maxHp:15000000,physAtk:140000,physDef:125000,imagAtk:115000,imagDef:105000,primAtk:380000,primDef:300000,spd:2,critRate:85,loot:5000,exp:20000,affinità:"Assoluto",livello:"Quasi-Impossibile",emoji:"🔺",isBoss:true },

  // ── LIVELLO CDCD (sfida massima, potenziato) ──
  { id: "fallen_increato",  nome: "Increato Caduto",       hp:999999,  maxHp:999999,  physAtk:35000,physDef:28000,imagAtk:32000,imagDef:25000,primAtk:22000,primDef:18000,spd:9,  critRate:92, affinità:AFFINITA.ESISTENZA, emoji:"🌌", loot:25000, exp:60000, livello:"CDCD",         isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "anti_guardian",    nome: "Anti-Guardial",         hp:2500000, maxHp:2500000, physAtk:50000,physDef:45000,imagAtk:55000,imagDef:48000,primAtk:35000,primDef:30000,spd:5,  critRate:96, affinità:AFFINITA.ETERE,     emoji:"🌑", loot:35000, exp:99000, livello:"CDCD",         isBoss:true, isLegend:true, isCDCDLevel:true },
  { id: "primordial_void",  nome: "Vuoto Primordiale",     hp:5000000, maxHp:5000000, physAtk:70000,physDef:65000,imagAtk:75000,imagDef:68000,primAtk:90000,primDef:80000,spd:3,  critRate:99, affinità:AFFINITA.VUOTO,     emoji:"∞",  loot:50000, exp:999999,livello:"CDCD",         isBoss:true, isLegend:true, isCDCDLevel:true },
];

// ============================================================
// STATO INIZIALE
// ============================================================
const getInitialState = () => ({
  gemme: 300000,
  gemme_lifetime: 300000,
  story_chapter: 1,
  pull_totali: 0,
  battaglie_vinte: 0,
  battaglie_giocate: 0,
  boss_sconfitti: 0,
  ssr_ottenuti: 0,
  ur_ottenuti: 0,
  cdcd_evocati: 0,
  cdcd_ottenuti: 0,
  vittorie_perfette: 0,
  pity_raggiunto: 0,
  chat_cdcd: 0,
  banner_visitati: 0,
  storie_lette: 0,
  salvataggi_manuali: 0,
  ur_etere: 0,
  tutorial_completato: 0,
  personaggi: PERSONAGGI_DB.map(p => ({...p, stats: {...p.stats}, ottenuto: ["morgana","hyperion","xeratius","nemona","obsidia","aurora","guardial"].includes(p.id)})),
  team: ["morgana","hyperion","nemona","xeratius"],
  missioni: JSON.parse(JSON.stringify(MISSIONI_DB)),
  gacha_banner: {
    standard:    { pity_ur: 0, pity_ssr: 0, pity_sr: 0 },
    speciale:    { pity_ur: 0, pity_ssr: 0, pity_sr: 0 },
    morgana:     { pity_ur: 0, pity_ssr: 0, pity_sr: 0 },
    primordiale: { pity_ur: 0, pity_ssr: 0, pity_sr: 0, pity_up: 0 },
  },
  forme_sbloccate: {},
  forme_progresso: {},
  vittorie_con_char: {},
  boss_con_char: {},
  supremo_con_char: {},
  pgg_sbloccata: false,
  notifiche: [],
  partita_iniziata: true,
  // Sistema Leveling
  materiali: {}, // { [materialId]: quantità }
  // Bond Items: { [charId]: bondItemId | null }
  bond_items: {},
  // exp personaggi: { [charId]: expAccumulata }
  char_exp: {},
  // Story Mode persistenza
  story_messaggi: [],    // array messaggi della storia
  story_iniziata: false, // se la storia è già partita
  story_free_target: null,
  punti_anniversario: 0,
  // Modalità speciali
  torre_piano_max: 0,        // piano massimo raggiunto nella Torre
  assalto_top3: [],          // top 3 punteggi Assalto Cronometrato
  incursione_vittorie: 0,    // vittorie totali Incursione Oscura
  caccia_uses_today: {},     // { [tier]: timestamp ultimo uso }
  duello_vittorie: 0,        // vittorie Duello degli Increati
});

// ============================================================
// HELPERS
// ============================================================
// Tipi di mossa che non fanno danno diretto
const TIPO_NO_DANNO = new Set(["buff","heal","debuff","special","oblige","buff_all","buff_def","heal_buff","debuff_atk","debuff_def","debuff_full","shield","fortify","empower","drain_field","null_zone","sovereign_vow","star_pulse","void_pact","chaos_link","seal_all","prim_atk_double","prim_atk_self_x3","first_nullify","fortify_redirect"]);

const calcDanno = (attaccante, difensore, mossa, opts = {}) => {
  if (!mossa || TIPO_NO_DANNO.has(mossa.tipo)) return { danno: 0, critico: false, resonance: 1 };
  // Selezione ATK e DEF per tipo
  let baseAtk, baseDef;
  if (mossa.tipo === "physical") {
    baseAtk = attaccante.stats.physAtk;
    baseDef = difensore.physDef;
  } else if (mossa.tipo === "imaginary") {
    baseAtk = attaccante.stats.imagAtk;
    baseDef = difensore.imagDef;
  } else {
    // primordial
    baseAtk = attaccante.stats.primAtk;
    baseDef = difensore.primDef;
  }
  // Resonance from 10-group matrix
  const resonance = getResonance(attaccante.affinità, difensore.affinità);
  // Defense penetration (from passives)
  const defPen = attaccante._defPen || 0;
  const effectiveDef = baseDef * (1 - defPen);
  // Primordial damage bonus (from passives)
  const primBonus = (mossa.tipo === "primordial" && attaccante._primDmgBonus) ? (1 + attaccante._primDmgBonus) : 1;
  // Void damage bonus
  const voidBonus = (mossa.tipo === "imaginary" && attaccante._voidDmgBonus) ? (1 + attaccante._voidDmgBonus) : 1;
  // MP Burn: spendi doppio MP per +50% DMG o Crit garantito
  const mpBurn = opts.mpBurn || false;
  const mpBurnType = opts.mpBurnType || "dmg"; // "dmg" | "crit"
  const burnDmgMult = (mpBurn && mpBurnType === "dmg") ? 1.5 : 1.0;
  // Ultimate: ignora le difese (charge = 100)
  const isUltimate = opts.ultimate || mossa.isUltimate || false;
  const ultimateDef = isUltimate ? 0 : effectiveDef;
  // Crit
  const forcedCrit = (mpBurn && mpBurnType === "crit") || mossa.forcedCrit || false;
  const critMult = (forcedCrit || Math.random() * 100 < attaccante.stats.critRate) ? 1.5 : 1.0;
  // Ignore defense (Primordial Ability, Ultimate)
  const ignoresDef = mossa.ignoresDef || isUltimate;
  const finalDef = ignoresDef ? 0 : ultimateDef;
  // Field effect bonus for attacker affinity
  const fieldBonus = opts.fieldBonus || 1.0;
  // Mental Break: se il nemico è in Mental Break, difese dimezzate
  const breakPenalty = difensore._mentalBreak ? 0.5 : 1.0;
  // Damage reduction on target (from passives)
  const dmgReduction = difensore._dmgReduction || 0;
  const dannoBase = Math.max(1, Math.floor(
    (baseAtk * mossa.moltiplicatore - finalDef * 0.35 * breakPenalty)
    * resonance * critMult * burnDmgMult * primBonus * voidBonus * fieldBonus
    * (1 - dmgReduction)
  ));
  return { danno: dannoBase, critico: critMult > 1, resonance, mpBurn, isUltimate };
};

const formatNum = n => n >= 10000 ? `${(n/1000).toFixed(1)}k` : n.toString();

// ============================================================
// COMPONENTI UI
// ============================================================

const Toast = ({ msg, tipo }) => (
  <div className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-lg border text-sm font-medium animate-pulse
    ${tipo === "success" ? "bg-emerald-900/90 border-emerald-500 text-emerald-200" :
      tipo === "error" ? "bg-red-900/90 border-red-500 text-red-200" :
      tipo === "warning" ? "bg-amber-900/90 border-amber-500 text-amber-200" :
      "bg-slate-900/90 border-slate-500 text-slate-200"}`}>
    {msg}
  </div>
);

const GemmeCounter = ({ gemme }) => (
  <div className="flex items-center gap-1 bg-slate-800/80 border border-amber-500/30 rounded-full px-3 py-1">
    <span className="text-amber-400 text-sm">💎</span>
    <span className="text-amber-300 font-bold text-sm">{gemme.toLocaleString()}</span>
  </div>
);

const RarityBadge = ({ rarità }) => (
  <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${rarità === "UUP" ? "animate-pulse" : ""}`}
    style={{ color: RARITY_COLORS[rarità] || "#fff", border: `1px solid ${RARITY_COLORS[rarità] || "#fff"}50`,
             background: rarità === "UUP" ? "linear-gradient(90deg,#78350f55,#92400e55,#78350f55)" : "transparent",
             boxShadow: rarità === "UUP" ? "0 0 8px #ffd70080" : undefined }}>
    {rarità === "UUP" ? "✦ UUP" : rarità}
  </span>
);

const CharCard = ({ char, onClick, selected, showLock }) => (
  <div onClick={onClick} className={`relative cursor-pointer rounded-xl border transition-all duration-200 p-3 text-center
    ${selected ? "border-amber-400 bg-amber-900/30 scale-105" : char.rarità === "UUP" ? "border-yellow-400/60 bg-yellow-950/30 hover:bg-yellow-900/30" : "border-slate-700/50 bg-slate-800/60 hover:border-slate-500"}
    ${char.ottenuto ? "" : "opacity-40 grayscale"}
    shadow-lg ${RARITY_GLOW[char.rarità]}`}>
    <div className="text-3xl mb-1">{char.imgEmoji}</div>
    <div className="text-xs text-slate-200 font-medium truncate">{char.nome}</div>
    <div className="mt-1"><RarityBadge rarità={char.rarità} /></div>
    <div className="text-xs text-slate-400 mt-0.5">{char.affinità}</div>
    {!char.ottenuto && showLock && <div className="absolute inset-0 flex items-center justify-center text-xl">🔒</div>}
  </div>
);

const ProgressBar = ({ valore, max, colore = "bg-emerald-500" }) => (
  <div className="w-full bg-slate-700/50 rounded-full h-2">
    <div className={`h-2 rounded-full transition-all duration-500 ${colore}`} style={{ width: `${Math.min(100, (valore / max) * 100)}%` }} />
  </div>
);

const HPBar = ({ hp, maxHp }) => (
  <div className="w-full bg-slate-700/50 rounded-full h-3">
    <div className="h-3 rounded-full transition-all duration-300 bg-gradient-to-r from-emerald-600 to-emerald-400"
      style={{ width: `${Math.max(0, Math.min(100, (hp / maxHp) * 100))}%` }} />
  </div>
);

const MPBar = ({ mp, maxMp }) => (
  <div className="w-full bg-slate-700/50 rounded-full h-2">
    <div className="h-2 rounded-full transition-all duration-300 bg-gradient-to-r from-blue-600 to-blue-400"
      style={{ width: `${Math.max(0, Math.min(100, (mp / maxMp) * 100))}%` }} />
  </div>
);

// ============================================================
// COMPONENTE BATTAGLIA
// ============================================================
const BattleScreen = ({ state, dispatch, addToast }) => {
  const [nemico, setNemico]               = useState(null);
  const [teamBattaglia, setTeamBattaglia] = useState([]);  // tutti e 4 (active[0-1] + bench[2-3])
  const [ordine, setOrdine]               = useState([]);  // solo active ids + "nemico"
  const [indiceTurno, setIndiceTurno]     = useState(0);
  const [log, setLog]                     = useState([]);
  const [turnoNum, setTurnoNum]           = useState(0);
  const [fase, setFase]                   = useState("selezione");
  const [nemicoHp, setNemicoHp]           = useState(0);
  const [nemicoCorrente, setNemicoCorrente] = useState(null);
  const [risultato, setRisultato]         = useState(null);
  const [isProcessing, setIsProcessing]   = useState(false);
  const [dropMateriali, setDropMateriali] = useState({});
  const [dropExp, setDropExp]             = useState(0);
  // Field Effect attivo
  const [activeField, setActiveField]     = useState(null); // id del field o null
  // Cognitive Load — aumenta usando CDCD/UUP, Brain Burn a >100%
  const [teamCL, setTeamCL]               = useState(0);
  // MP Burn UI state
  const [mpBurnMode, setMpBurnMode]       = useState(null); // null | "dmg" | "crit"
  const [mpBurnChar, setMpBurnChar]       = useState(null);
  // Switch mode: l'active sta scegliendo chi far entrare dalla bench
  const [switchMode, setSwitchMode]       = useState(false);
  const [switchSourceId, setSwitchSourceId] = useState(null);
  const logRef = useRef(null);
  // ── Wave Mode state ──
  const [waveMode, setWaveMode]           = useState(false);
  const [waveQueue, setWaveQueue]         = useState([]);   // array di nemicoId
  const [waveIndex, setWaveIndex]         = useState(0);    // ondata corrente (0-based)
  const [waveTotale, setWaveTotale]       = useState(0);    // totale ondate
  const [waveLootTot, setWaveLootTot]     = useState(0);    // gemme accumulate
  const [nemicoMulti, setNemicoMulti]     = useState([]);   // nemici simultanei in campo
  const [targetSelIdx, setTargetSelIdx]   = useState(0);    // indice nemico bersaglio
  const [pendingMossa, setPendingMossa]   = useState(null); // {personaggio,mossaIdx,mpBurnOpt}
  // Multi-target: se più nemici in campo contemporaneamente

  // Ref per avere sempre valori aggiornati dentro callback async
  const teamRef         = useRef([]);
  const nemicoHpRef     = useRef(0);
  const nemicoRef       = useRef(null);
  const fieldRef        = useRef(null);
  const nemicoMultiRef  = useRef([]);   // ref sincrona per nemici simultanei

  // Helper: slot 0-1 = Active, 2-3 = Bench
  const getActive = (team) => team.slice(0, 2).filter(p => p.stats.hp > 0);
  const getBench  = (team) => team.slice(2, 4);

  const setField = (fieldId) => {
    const fd = FIELD_EFFECTS_DB[fieldId];
    if (!fd) return;
    fieldRef.current = fieldId;
    setActiveField(fieldId);
    addLog(`🌍 The battlefield shifts into a ${fd.nome}! ${fd.emoji} [${fd.affinità} +${Math.round((fd.atkBonus-1)*100)}% ATK]`, "special");
  };

  // Field bonus for a given affinity
  const getFieldBonus = (affinità, tipo) => {
    const fid = fieldRef.current;
    if (!fid) return 1.0;
    const fd = FIELD_EFFECTS_DB[fid];
    if (!fd || fd.affinità !== affinità) return 1.0;
    return tipo === "atk" ? fd.atkBonus : fd.defBonus;
  };

  const addLog = useCallback((msg, tipo = "normal") => {
    setLog(prev => [...prev.slice(-60), { msg, tipo, id: Date.now() + Math.random() }]);
    setTimeout(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, 50);
  }, []);

  // calcolaOrdine moved inside iniziaBattaglia

  // Calcola ordine turni — SOLO active (slot 0-1) + nemico
  const calcolaOrdine = (team, n) => {
    const active = team.slice(0, 2);
    return [...active.map(p => ({ id: p.id, spd: p.stats.spd })), { id: "nemico", spd: n.spd }]
      .sort((a, b) => b.spd - a.spd).map(p => p.id);
  };

  // Applica passive di tipo "trigger" all'entrata di un personaggio
  const applicaPassiveSwitchIn = (membro, currentTeam, currentNemico) => {
    let team = [...currentTeam];
    let nemico = { ...currentNemico };
    const passives = EXTENDED_PASSIVES[membro.id]?.length ? EXTENDED_PASSIVES[membro.id] : (membro._extra?.passives || (membro.passiva ? [membro.passiva] : []));
    for (const pass of passives.filter(p => p.trigger === "entry" || p.trigger === "switch_in")) {
      try {
        const res = pass.applica(team, nemico, membro, 0, setField);
        team = res.team;
        nemico = res.nemico;
        addLog(`${pass.icona} [PASSIVE — Switch-In] ${membro.nome}: ${pass.nome} — ${pass.desc}`, "special");
      } catch(e) {}
    }
    // Check link abilities — _extra.linkAbility (EM, PD) e EXTENDED_PASSIVES legacy
    const la = membro._extra?.linkAbility;
    if (la) {
      try {
        const res = la.applica(team, nemico);
        if (res && (JSON.stringify(res.team) !== JSON.stringify(team))) {
          team = res.team; nemico = res.nemico;
          addLog(la.logMsg || `🔗 ${membro.nome} — ${la.nome}`, "special");
        }
      } catch(e) {}
    }
    const linkPass = (EXTENDED_PASSIVES[membro.id]||[]).filter(p=>p.trigger==="passive"&&p.desc.startsWith("If"));
    for (const lp of linkPass) {
      try {
        const res = lp.applica(team, nemico, membro, 0, setField);
        if (res.team !== team || res.nemico !== nemico) {
          team = res.team; nemico = res.nemico;
          addLog(lp.logMsg || `🔗 The bond ignites! [${membro.nome}] — ${lp.nome}`, "special");
        }
      } catch(e) {}
    }
    return { team, nemico };
  };

  const iniziaBattaglia = useCallback((nemicoId) => {
    const n = NEMICI_DB.find(e => e.id === nemicoId);
    if (!n) return;
    const fullTeam = state.team.slice(0, 4).map(id => {
      const p = state.personaggi.find(p => p.id === id);
      if (!p) return null;
      const statsLv = calcStatsConLivello(p);
      let statsFinali = { ...statsLv, hp: statsLv.maxHp, mp: statsLv.maxMp, ultimateCharge: 0 };
      const bondId = state.bond_items?.[id];
      const bondItem = bondId ? BOND_ITEMS_DB.find(b => b.id === bondId) : null;
      if (bondItem) {
        statsFinali = bondItem.effetto(statsFinali);
        if (bondItem.fullMpOnStart) statsFinali.mp = statsFinali.maxMp;
        if (bondItem.infiniteMp) statsFinali._infiniteMp = true;
      }
      // reset primordial used flag
      return { ...p, stats: statsFinali, _bondItem: bondItem || null, primordialUsed: false };
    }).filter(Boolean);
    if (fullTeam.length === 0) { addToast("Nessun personaggio nel team!", "error"); return; }

    const newNemico = { ...n };
    teamRef.current = fullTeam;
    nemicoHpRef.current = n.hp;
    nemicoRef.current = newNemico;
    fieldRef.current = null;
    setTeamBattaglia(fullTeam);
    setNemico(newNemico);
    setNemicoCorrente(newNemico);
    setNemicoHp(n.hp);
    setLog([]);
    setTurnoNum(0);
    setFase("battaglia");
    setRisultato(null);
    setActiveField(null);
    setSwitchMode(false);
    setMpBurnMode(null);
    dispatch({ type: "UPDATE_STAT", key: "battaglie_giocate", val: 1 });

    // Ordine basato solo sui 2 active
    const ord = calcolaOrdine(fullTeam, n);
    setOrdine(ord);
    setIndiceTurno(0);

    addLog(`⚔️ Battle: ${n.nome}! [${n.affinità} — ${n.livello}]`, "system");
    addLog(`⚡ Active: ${fullTeam.slice(0,2).map(p=>p.nome).join(" & ")} | Bench: ${fullTeam.slice(2).map(p=>p.nome).join(", ")||"—"}`, "system");

    // Applica passive "entry" + "passive" di tutti i membri (inclusa bench)
    let teamCP = [...fullTeam];
    let nemicoCP = { ...newNemico };
    for (const membro of teamCP) {
      // Legge passives da EXTENDED_PASSIVES o da _extra.passives (EM, PD e futuri)
      const extP = EXTENDED_PASSIVES[membro.id]?.length ? EXTENDED_PASSIVES[membro.id] : (membro._extra?.passives || []);
      const baseP = extP.length === 0 && membro.passiva ? [membro.passiva] : extP;
      const entryPass = baseP.filter(p => p.trigger === "entry" || p.trigger === "passive");
      for (const pass of entryPass) {
        try {
          const isActive = teamCP.indexOf(membro) < 2;
          const res = pass.applica(teamCP, nemicoCP, membro, 0, setField);
          if (res) { teamCP = res.team || teamCP; nemicoCP = res.nemico || nemicoCP; }
          const slotLabel = isActive ? "[Active]" : "[Bench]";
          addLog(`${pass.icona || "⚡"} ${slotLabel} PASSIVE [${membro.nome}] — ${pass.nome}: ${pass.desc}`, "special");
        } catch(e) {}
      }
    }
    // Link Abilities — da EXTENDED_PASSIVES linkPassives O da _extra.linkAbility
    for (const membro of teamCP) {
      // Prima: linkAbility da _extra (EM, PD)
      const la = membro._extra?.linkAbility;
      if (la) {
        try {
          const res = la.applica(teamCP, nemicoCP);
          if (res) {
            const changed = JSON.stringify(res.team) !== JSON.stringify(teamCP) || JSON.stringify(res.nemico) !== JSON.stringify(nemicoCP);
            if (changed) {
              teamCP = res.team; nemicoCP = res.nemico;
              addLog(la.logMsg || `🔗 [LINK] ${membro.nome} — ${la.nome}`, "special");
            }
          }
        } catch(e) {}
      }
      // Poi: linkPassives standard da EXTENDED_PASSIVES
      const stdPassives = (EXTENDED_PASSIVES[membro.id] || []).filter(p => p.trigger === "passive" && p.desc.includes("If "));
      for (const lp of stdPassives) {
        try {
          const res = lp.applica(teamCP, nemicoCP, membro, 0, setField);
          if (res) {
            const changed = JSON.stringify(res.team) !== JSON.stringify(teamCP);
            if (changed) {
              teamCP = res.team; nemicoCP = res.nemico;
              addLog(lp.logMsg || `🔗 [LINK ABILITY] ${membro.nome} — ${lp.nome}`, "special");
            }
          }
        } catch(e) {}
      }
    }
        // Bond item debuffs
    let nemicoBond = { ...nemicoCP };
    for (const membro of teamCP.slice(0,2)) {
      const bond = membro._bondItem;
      if (bond?.debuffNemico) {
        for (const [stat, val] of Object.entries(bond.debuffNemico)) {
          nemicoBond[stat] = typeof val === "number" && val < 1
            ? Math.floor((nemicoBond[stat]||0)*val)
            : Math.max(0,(nemicoBond[stat]||0)+val);
        }
        addLog(`🔻 Bond [${membro.nome}] — ${bond.nome}: ${bond.desc}`, "debuff");
      }
    }
    teamRef.current = teamCP;
    nemicoRef.current = nemicoBond;
    setTeamBattaglia([...teamCP]);
    setNemicoCorrente(nemicoBond);

    if (ord[0] === "nemico") {
      setTimeout(() => eseguiTurnoNemico(teamCP, nemicoBond, nemicoBond.hp, ord, 0), 800);
    }
  }, [state, addLog]);

  // ── Avanza all'ondata successiva ──────────────────────
  const avanzaOndata = useCallback((teamCorrente, lootParziale) => {
    const nextIdx = waveIndex + 1;
    if (nextIdx >= waveQueue.length) {
      // Fine ondate — vittoria completa
      setWaveMode(false);
      setWaveLootTot(prev => {
        const tot = prev + lootParziale;
        return tot;
      });
      const nextN = null;
      return false; // segnale: usa fineVittoria normale
    }
    // Ondata successiva
    const nextNemicoId = waveQueue[nextIdx];
    const nextN = NEMICI_DB.find(e => e.id === nextNemicoId);
    if (!nextN) return false;
    setWaveIndex(nextIdx);
    setWaveLootTot(prev => prev + lootParziale);
    // Ripristina 20% HP al team prima dell'ondata successiva
    const teamRiposato = teamCorrente.map(p => ({
      ...p, stats: { ...p.stats, hp: Math.min(p.stats.maxHp, Math.floor(p.stats.hp + p.stats.maxHp * 0.20)) }
    }));
    const newNemico = { ...nextN };
    teamRef.current = teamRiposato;
    nemicoHpRef.current = nextN.hp;
    nemicoRef.current = newNemico;
    fieldRef.current = null;
    setTeamBattaglia(teamRiposato);
    setNemico(newNemico);
    setNemicoCorrente(newNemico);
    setNemicoHp(nextN.hp);
    setActiveField(null);
    setFase("battaglia");
    setRisultato(null);
    const ord = calcolaOrdine(teamRiposato, newNemico);
    setOrdine(ord);
    setIndiceTurno(0);
    addLog(`🌊 ONDATA ${nextIdx + 1}/${waveQueue.length}: ${nextN.nome} si avvicina! [+20% HP ripristinato]`, "special");
    if (ord[0] === "nemico") setTimeout(() => eseguiTurnoNemico(teamRiposato, newNemico, nextN.hp, ord, 0), 800);
    return true;
  }, [waveIndex, waveQueue, addLog]);

  const fineVittoria = useCallback((teamCorrente, nLoot, nIsBoss, nemicoData) => {
    // ── Modalità Simultanea: segna nemico come KO, passa al prossimo vivo ──
    const multiCorrente = nemicoMultiRef.current;
    if (multiCorrente.length > 0) {
      // targetSelIdx potrebbe essere stale nei callback — usiamo nemicoRef per trovare l'indice
      const targetIdx = multiCorrente.findIndex(nm => nm.id === nemicoRef.current?.id && nm.hpCorrente > 0);
      const idxDaUccidere = targetIdx >= 0 ? targetIdx : multiCorrente.findIndex(nm => nm.hpCorrente > 0);
      const updated = multiCorrente.map((nm, i) =>
        i === idxDaUccidere ? { ...nm, hpCorrente: 0 } : nm
      );
      nemicoMultiRef.current = updated;
      setNemicoMulti([...updated]);
      const prossimoIdx = updated.findIndex(nm => nm.hpCorrente > 0);
      if (prossimoIdx !== -1) {
        // Ci sono ancora nemici vivi: cambia bersaglio automaticamente
        setTargetSelIdx(prossimoIdx);
        const tgt = { ...updated[prossimoIdx], maxHp: updated[prossimoIdx].hp, hp: updated[prossimoIdx].hpCorrente };
        setNemicoCorrente(tgt); setNemico(tgt);
        nemicoRef.current = tgt; nemicoHpRef.current = tgt.hp; setNemicoHp(tgt.hp);
        addLog(`✅ ${multiCorrente[idxDaUccidere]?.nome} sconfitto! → Bersaglio: ${tgt.nome}`, "success");
        const ord = calcolaOrdine(teamCorrente, tgt); setOrdine(ord); setIndiceTurno(0);
        if (ord[0] === "nemico") setTimeout(() => eseguiTurnoNemico(teamCorrente, tgt, tgt.hp, ord, 0), 600);
        return;
      }
      // Tutti i nemici simultanei sconfitti — vittoria ondata
      nemicoMultiRef.current = [];
      setNemicoMulti([]);
      addLog("⚡ TUTTI I NEMICI SCONFITTI!", "special");
    }
    // Wave mode sequenziale: prova ad avanzare prima di concludere
    if (waveMode) {
      const continuato = avanzaOndata(teamCorrente, nLoot || 50);
      if (continuato) return;
    }
    setFase("fine");
    setRisultato("vittoria");
    const nemRef = nemicoData || nemicoRef.current;
    const livNemico = nemRef?.livello || "Comune";
    const expDrop = nemRef?.exp || 100;

    // Calcola drop materiali qui per mostrarli in UI
    const dropConfig = MATERIALI_DROP[livNemico] || MATERIALI_DROP["Comune"];
    const dropCalcolato = {};
    const dropCount = Math.floor(Math.random() * (dropConfig.max + 1));
    for (let i = 0; i < dropCount; i++) {
      const mat = dropConfig.pool[Math.floor(Math.random() * dropConfig.pool.length)];
      dropCalcolato[mat] = (dropCalcolato[mat] || 0) + 1;
    }
    if (dropConfig.frammenti > 0 && Math.random() < 0.7) {
      const frag = dropConfig.pool[Math.floor(Math.random() * dropConfig.pool.length)];
      dropCalcolato[frag] = (dropCalcolato[frag] || 0) + dropConfig.frammenti;
    }

    setDropMateriali(dropCalcolato);
    setDropExp(expDrop);

    addLog(`🏆 VITTORIA!`, "special");
    const dropNomi = Object.entries(dropCalcolato).map(([id, qty]) => `${MATERIALI_DB[id]?.emoji || "📦"} ×${qty}`).join(" ");
    addLog(`📦 Drop: ${dropNomi || "nessuno"} | ✨ +${expDrop} EXP`, "buff");

    dispatch({
      type: "BATTLE_WIN",
      isBoss: nIsBoss,
      loot: nLoot || 50,
      teamVivo: teamCorrente.every(p => p.stats.hp > 0),
      livelloNemico: livNemico,
      dropMateriali: dropCalcolato,
      expDrop,
      teamIds: teamCorrente.map(p => p.id),
    });
    addToast(`Vittoria! +${nLoot || 50} 💎`, "success");
  }, [dispatch, addToast, addLog]);

  const fineSconfitta = useCallback(() => {
    setFase("fine");
    setRisultato("sconfitta");
    addLog(`💀 SCONFITTA... Il team è caduto.`, "error");
    dispatch({ type: "BATTLE_LOSE" });
    addToast("Sconfitta... Riprova!", "error");
  }, [dispatch, addToast, addLog]);

  // Turno nemico
  const eseguiTurnoNemico = useCallback(async (team, n, currentNemicoHp, ord, idx) => {
    // Freeze check — enemy skips turn if frozen
    if (n._frozenTurns > 0) {
      const thawN = { ...n, _frozenTurns: n._frozenTurns - 1 };
      nemicoRef.current = thawN;
      setNemicoCorrente(thawN);
      addLog(`🧊 ${n.nome} is FROZEN — turn skipped! (${thawN._frozenTurns} turns remaining)`, "debuff");
      avanzaTurno(team, thawN, currentNemicoHp, ord, idx);
      return;
    }
    // Crit lock countdown
    if (n._critLockTurns > 0) {
      const unlockN = { ...n, _critLockTurns: n._critLockTurns - 1, critRate: n._critLockTurns === 1 ? (n._savedCritRate || 50) : 0 };
      nemicoRef.current = unlockN;
      setNemicoCorrente(unlockN);
    }
    // Only active slots (0-1) can be targeted
    const activeTeam = team.slice(0, 2).filter(p => p.stats.hp > 0);
    if (activeTeam.length === 0) {
      // Try to promote bench
      const benchAlive = team.slice(2).filter(p => p.stats.hp > 0);
      if (benchAlive.length === 0) { fineSconfitta(); return; }
      // Auto-promote first bench survivor
      let newTeam = [...team];
      const benchIdx = team.findIndex((p, i) => i >= 2 && p.stats.hp > 0);
      if (benchIdx !== -1) {
        const firstEmpty = team.findIndex((p, i) => i < 2 && p.stats.hp <= 0);
        if (firstEmpty !== -1) {
          [newTeam[firstEmpty], newTeam[benchIdx]] = [newTeam[benchIdx], newTeam[firstEmpty]];
          const promoted = newTeam[firstEmpty];
          addLog(`📥 ${promoted.nome} enters Active from Bench (KO promotion)!`, "system");
          // Trigger switch-in passives
          const res = applicaPassiveSwitchIn(promoted, newTeam, nemicoRef.current);
          newTeam = res.team;
          nemicoRef.current = res.nemico;
          setNemicoCorrente(res.nemico);
          // Recalculate turn order with new actives
          const newOrd = calcolaOrdine(newTeam, res.nemico);
          setOrdine(newOrd);
          teamRef.current = newTeam;
          setTeamBattaglia([...newTeam]);
        }
      }
      return;
    }
    // Redirect: se un membro ha tauntAttivo O _tauntRedirect, tutti gli attacchi vanno su di lui
    const tauntTarget = activeTeam.find(p => p.tauntAttivo || p._tauntActive > 0);
    const target = tauntTarget || activeTeam[Math.floor(Math.random() * activeTeam.length)];
    // Evade check
    if (target._evadeChance && Math.random() < target._evadeChance) {
      addLog(`💨 ${target.nome} evades ${n.nome}'s attack!`, "buff");
      avanzaTurno(team, n, currentNemicoHp, ord, idx);
      return;
    }
    // Team immunity check
    if (target._immunityTurns > 0) {
      const newTeam = team.map(p => p.id === target.id ? { ...p, _immunityTurns: p._immunityTurns - 1 } : p);
      teamRef.current = newTeam; setTeamBattaglia([...newTeam]);
      addLog(`🛡️ ${target.nome} is IMMUNE — attack blocked! (${target._immunityTurns - 1} turns left)`, "buff");
      avanzaTurno(newTeam, n, currentNemicoHp, ord, idx);
      return;
    }
    // Enslaved: il nemico si colpisce da solo invece di attaccare
    if (n._enslaved) {
      const selfDmg = Math.floor(n.physAtk * 0.5);
      const newNemicoHp = Math.max(0, nemicoHpRef.current - selfDmg);
      nemicoHpRef.current = newNemicoHp;
      setNemicoHp(newNemicoHp);
      setNemicoCorrente(prev => ({...prev, hp: newNemicoHp}));
      nemicoRef.current = {...nemicoRef.current, hp: newNemicoHp};
      addLog(`⛓️ ENSLAVED! ${n.nome} si colpisce da solo: ${formatNum(selfDmg)} DMG!`, "special");
      if (newNemicoHp <= 0) { fineVittoria(teamRef.current, nemicoRef.current.loot, nemicoRef.current.isBoss, nemicoRef.current); return; }
      avanzaTurno(teamRef.current, nemicoRef.current, nemicoHpRef.current, ord, idx);
      return;
    }
    // Enemy picks best ATK type
    const bestAtkType = n.primAtk > n.imagAtk && n.primAtk > n.physAtk ? "prim"
      : n.imagAtk > n.physAtk ? "imag" : "phys";
    const nAtk  = bestAtkType === "prim" ? n.primAtk  : bestAtkType === "imag" ? n.imagAtk  : n.physAtk;
    const tDef  = bestAtkType === "prim" ? target.stats.primDef : bestAtkType === "imag" ? target.stats.imagDef : target.stats.physDef;
    const tipoIco = bestAtkType === "prim" ? "💫[PRIM]" : bestAtkType === "imag" ? "🔮[IMAG]" : "⚔️[PHYS]";
    // Field bonus for enemy affinity
    const eFieldBonus = getFieldBonus(n.affinità, "atk");
    const dmgReduction = target._dmgReduction || 0;
    const danno = Math.max(1, Math.floor((nAtk * 1.1 - tDef * 0.35) * eFieldBonus * (1 - dmgReduction)) + Math.floor(Math.random() * 150 - 75));
    // First hit nullify — Guardial:PD passive
    if (target._firstHitNullify) {
      const newTeamNullify = team.map(p => p.id === target.id ? { ...p, _firstHitNullify: false } : p);
      teamRef.current = newTeamNullify; setTeamBattaglia([...newTeamNullify]);
      addLog(`🚫 ${target.nome} — First Impact Nullifier: danno annullato completamente!`, "buff");
      avanzaTurno(newTeamNullify, n, currentNemicoHp, ord, idx);
      return;
    }
    const nuovoHpTarget = Math.max(0, target.stats.hp - danno);
    // Counter Defense Double — Guardial:PD on_hit
    const hasCounterDbl = target.id === "guardial_perfect";
    let newTeam = team.map(p => {
      if (p.id === target.id) return { ...p, stats: { ...p.stats, hp: nuovoHpTarget } };
      if (hasCounterDbl) return { ...p, stats: { ...p.stats, physDef:Math.floor(p.stats.physDef*2), imagDef:Math.floor(p.stats.imagDef*2), primDef:Math.floor(p.stats.primDef*2) } };
      return p;
    });
    // Applica Counter Defense Double anche su se stessa
    if (hasCounterDbl) {
      newTeam = newTeam.map(p=>p.id==="guardial_perfect"?{...p,stats:{...p.stats,physDef:Math.floor(p.stats.physDef*2),imagDef:Math.floor(p.stats.imagDef*2),primDef:Math.floor(p.stats.primDef*2)}}:p);
      addLog(`⚡ Guardial:PD — Counter Defense Double: tutte le DEF del team ×2!`, "buff");
    }
    // Decrementa _tauntActive
    newTeam = newTeam.map(p => p._tauntActive > 0 ? { ...p, _tauntActive: p._tauntActive - 1, tauntAttivo: p._tauntActive - 1 > 0 } : p);
    teamRef.current = newTeam;
    setTeamBattaglia([...newTeam]);
    const tauntTxt = tauntTarget ? " [TAUNT→GPD]" : "";
    const fieldTxt = eFieldBonus > 1 ? ` ⚡Field` : "";
    addLog(`👹 ${tipoIco} ${n.nome} → ${target.nome}: ${formatNum(danno)} dmg${tauntTxt}${fieldTxt}`, "enemy");
    // Check KO — if active dies, bench promotion will happen next avanzaTurno cycle
    if (newTeam.every(p => p.stats.hp <= 0)) { setTimeout(() => fineSconfitta(), 500); return; }
    avanzaTurno(newTeam, n, currentNemicoHp, ord, idx);
  }, [addLog, fineSconfitta]);

  // Rigenerazione MP di fine/inizio turno
  const rigenera = useCallback((team, charId) => {
    const char = team.find(p => p.id === charId);
    if (!char) return team;
    const bondBonus = char._bondItem?.mpRegenBonus || 0;
    const regenRate = 0.10 + bondBonus;
    const regen = Math.floor(char.stats.maxMp * regenRate);
    const newMp = Math.min(char.stats.maxMp, char.stats.mp + regen);
    if (regen > 0 && newMp !== char.stats.mp) {
      const bondTxt = bondBonus > 0 ? ` (+${Math.round(bondBonus*100)}% bond)` : "";
      addLog(`🔵 ${char.nome}: +${regen} MP${bondTxt} (MP Regen)`, "buff");
    }
    return team.map(p => p.id === charId ? { ...p, stats: { ...p.stats, mp: newMp } } : p);
  }, [addLog]);

  // Avanza all'indice di turno successivo (ordine: active[0-1] + nemico)
  const avanzaTurno = useCallback((team, n, currentNemicoHp, ord, currentIdx) => {
    const nextIdx = (currentIdx + 1) % ord.length;
    setIndiceTurno(nextIdx);
    setTurnoNum(prev => prev + (nextIdx === 0 ? 1 : 0));
    const nextId = ord[nextIdx];
    if (nextId === "nemico") {
      setTimeout(() => eseguiTurnoNemico(team, n, currentNemicoHp, ord, nextIdx), 800);
    } else {
      const ally = team.find(p => p.id === nextId);
      const allyIsAlive = ally?.stats?.hp > 0;
      if (!allyIsAlive) {
        // Slot morto — salta (bench promotion è gestita da eseguiTurnoNemico)
        avanzaTurno(team, n, currentNemicoHp, ord, nextIdx);
      } else {
        // HP regen per Life Weave passive (bench non rigenera)
        const isActiveSlot = team.indexOf(ally) < 2;
        let updTeam = team;
        if (isActiveSlot && ally._hpRegenRate) {
          const regen = Math.floor(ally.stats.maxHp * ally._hpRegenRate);
          updTeam = team.map(p => p.id === nextId ? { ...p, stats: { ...p.stats, hp: Math.min(p.stats.maxHp, p.stats.hp + regen) } } : p);
          addLog(`🌱 ${ally.nome}: +${formatNum(regen)} HP (Life Weave)`, "heal");
        }
        // MP regen — solo active
        if (isActiveSlot) {
          updTeam = rigenera(updTeam, nextId);
        }
        teamRef.current = updTeam;
        setTeamBattaglia([...updTeam]);
        const char = updTeam.find(p => p.id === nextId);
        const mosseDanno = char?.mosse?.filter(m => !TIPO_NO_DANNO.has(m.tipo)) || [];
        const tutteAPagamento = mosseDanno.length > 0 && mosseDanno.every(m => m.mp > 0);
        const minMp = tutteAPagamento ? Math.min(...mosseDanno.map(m => m.mp)) : 0;
        if (tutteAPagamento && char.stats.mp < minMp) {
          const bonus = Math.floor(char.stats.maxMp * 0.50);
          const mpDopoSkip = Math.min(char.stats.maxMp, char.stats.mp + bonus);
          addLog(`⏭️ ${char.nome} skips turn: insufficient MP → +${bonus} MP (reserve)`, "debuff");
          const skipTeam = updTeam.map(p => p.id === nextId ? { ...p, stats: { ...p.stats, mp: mpDopoSkip } } : p);
          teamRef.current = skipTeam;
          setTeamBattaglia([...skipTeam]);
          avanzaTurno(skipTeam, n, currentNemicoHp, ord, nextIdx);
        }
      }
    }
  }, [eseguiTurnoNemico, rigenera, addLog]);


  // ─── Switch: scambia active con bench ────────────────────────
  // eseguiSwitch(activeId, benchId, consumeTurn)
  // consumeTurn=true → avanza il turno (switch durante il proprio turno)
  // consumeTurn=false → switch libero fuori turno (non consuma l'azione)
  const eseguiSwitch = useCallback((activeId, benchId, consumeTurn = true) => {
    let currentTeam = [...teamRef.current];
    const activeIdx = currentTeam.findIndex(p => p.id === activeId);
    const benchIdx  = currentTeam.findIndex(p => p.id === benchId);
    if (activeIdx === -1 || benchIdx === -1) return;
    // swap posizioni
    [currentTeam[activeIdx], currentTeam[benchIdx]] = [currentTeam[benchIdx], currentTeam[activeIdx]];
    // Applica switch-in passives per chi entra in Active
    const entering = currentTeam[activeIdx];
    let nemicoCP = { ...nemicoRef.current };
    const res = applicaPassiveSwitchIn(entering, currentTeam, nemicoCP);
    currentTeam = res.team;
    nemicoCP = res.nemico;
    teamRef.current = currentTeam;
    nemicoRef.current = nemicoCP;
    setTeamBattaglia([...currentTeam]);
    setNemicoCorrente(nemicoCP);
    const exiting = currentTeam[benchIdx];
    const turnTxt = consumeTurn ? " [uses action]" : " [free swap]";
    addLog(`🔄 [SWITCH${turnTxt}] ${entering.nome} → Active | ${exiting.nome} → Bench`, "system");
    setSwitchMode(false);
    setSwitchSourceId(null);
    if (consumeTurn) {
      // Switch consuma il turno: ricalcola ordine e avanza
      const newOrd = [...currentTeam.slice(0,2).map(p=>p.id), "nemico"]
        .sort((a,b)=>{
          const sA = a==="nemico" ? nemicoCP.spd : (currentTeam.find(p=>p.id===a)?.stats.spd||0);
          const sB = b==="nemico" ? nemicoCP.spd : (currentTeam.find(p=>p.id===b)?.stats.spd||0);
          return sB-sA;
        });
      setOrdine(newOrd);
      avanzaTurno(currentTeam, nemicoCP, nemicoHpRef.current, newOrd, newOrd.indexOf(activeId));
    } else {
      // Free switch: ricalcola solo l'ordine mantenendo l'indice corrente
      setOrdine(prev => {
        const newOrd = [...currentTeam.slice(0,2).map(p=>p.id), "nemico"]
          .sort((a,b)=>{
            const sA = a==="nemico" ? nemicoCP.spd : (currentTeam.find(p=>p.id===a)?.stats.spd||0);
            const sB = b==="nemico" ? nemicoCP.spd : (currentTeam.find(p=>p.id===b)?.stats.spd||0);
            return sB-sA;
          });
        return newOrd;
      });
    }
  }, [addLog]);

  // ─── Primordial Ability ───────────────────────────────────────
  const eseguiPrimordialAbility = useCallback(async (personaggio) => {
    if (isProcessing || fase !== "battaglia") return;
    if (personaggio.primordialUsed) { addLog("❌ Primordial Ability already used this battle!", "error"); return; }
    const pa = PRIMORDIAL_ABILITIES[personaggio.id];
    if (!pa) return;
    setIsProcessing(true);
    addLog(`🌠 ═══ PRIMORDIAL ABILITY: ${pa.nome} ═══`, "special");
    addLog(`💠 ${pa.desc}`, "special");
    let currentTeam = [...teamRef.current];
    let currentNemicoHp = nemicoHpRef.current;
    const currentNemico = { ...nemicoRef.current };
    // calc damage
    const mossaPA = { ...pa, moltiplicatore: pa.moltiplicatore, ignoresDef: true };
    const fieldBonus = getFieldBonus(personaggio.affinità, "atk");
    const { danno, critico } = calcDanno(personaggio, currentNemico, mossaPA, { fieldBonus });
    currentNemicoHp = Math.max(0, currentNemicoHp - danno);
    nemicoHpRef.current = currentNemicoHp;
    setNemicoHp(currentNemicoHp);
    if (nemicoMultiRef.current.length > 0) { const sm=nemicoMultiRef.current.map(nm=>nm.id===currentNemico.id?{...nm,hpCorrente:currentNemicoHp}:nm); nemicoMultiRef.current=sm; setNemicoMulti([...sm]); }
    addLog(`💥 [PRIMORDIAL — IGNORES DEF] ${personaggio.nome}: ${formatNum(danno)} primordial damage${critico?" 💥CRITICAL!":""}`, "damage");
    // Extra effects
    if (pa.teamHeal) {
      currentTeam = currentTeam.map(p=>({...p,stats:{...p.stats,hp:p.stats.maxHp}}));
      addLog(`💚 Team fully restored!`, "heal");
    }
    if (pa.enemyDebuff) {
      const nd = { ...nemicoRef.current, physAtk:Math.floor(currentNemico.physAtk*pa.enemyDebuff), imagAtk:Math.floor(currentNemico.imagAtk*pa.enemyDebuff), primAtk:Math.floor(currentNemico.primAtk*pa.enemyDebuff) };
      nemicoRef.current = nd; setNemicoCorrente(nd);
      addLog(`☠️ Enemy all stats devastated!`, "debuff");
    }
    if (pa.fieldEffect) { setField(pa.fieldEffect); }
    if (pa.freezeEnemy) {
      const nd2 = { ...nemicoRef.current, _frozenTurns: pa.freezeEnemy };
      nemicoRef.current = nd2; setNemicoCorrente(nd2);
      addLog(`🧊 Enemy FROZEN for ${pa.freezeEnemy} turns!`, "debuff");
    }
    if (pa.teamImmunity) {
      currentTeam = currentTeam.map(p=>({...p,_immunityTurns:pa.teamImmunity}));
      addLog(`🛡️ Team granted Sovereign Immunity (${pa.teamImmunity} turn)!`, "buff");
    }
    if (pa.selfCost) {
      currentTeam = currentTeam.map(p=>p.id===personaggio.id?{...p,stats:{...p.stats,
        physAtk:pa.selfCost.physAtk?Math.floor(p.stats.physAtk*pa.selfCost.physAtk):p.stats.physAtk,
        imagAtk:pa.selfCost.imagAtk?Math.floor(p.stats.imagAtk*pa.selfCost.imagAtk):p.stats.imagAtk,
      }}:p);
      addLog(`⚠️ ${personaggio.nome} self-weakened as cost.`, "debuff");
    }
    // Mark used
    currentTeam = currentTeam.map(p=>p.id===personaggio.id?{...p,primordialUsed:true}:p);
    teamRef.current = currentTeam;
    setTeamBattaglia([...currentTeam]);
    if (currentNemicoHp <= 0) {
      await new Promise(r=>setTimeout(r,400));
      fineVittoria(currentTeam, nemicoRef.current.loot, nemicoRef.current.isBoss);
      setIsProcessing(false);
      return;
    }
    setIsProcessing(false);
    setOrdine(prev => { avanzaTurno(currentTeam, nemicoRef.current, currentNemicoHp, prev, indiceTurno); return prev; });
  }, [isProcessing, fase, indiceTurno, addLog, fineVittoria]);

  // Mossa personaggio giocatore
  const eseguiMossa = useCallback(async (personaggio, mossaIdx, mpBurnOpt = null) => {
    if (isProcessing || fase !== "battaglia") return;
    const mossa = personaggio.mosse[mossaIdx];
    if (!mossa) return;
    // Cognitive Load — CDCD/UUP aumentano il CL di 15 per mossa usata
    if (UP_IDS.includes(personaggio.id) || UUP_IDS.includes(personaggio.id)) {
      const newCL = Math.min(200, teamCL + 15);
      setTeamCL(newCL);
      if (newCL > 100) {
        addLog(`🧠 COGNITIVE OVERLOAD! Brain Burn — il team perde 15% HP!`, "error");
        setTeamBattaglia(prev => prev.map(p => ({...p, stats: {...p.stats, hp: Math.max(1, Math.floor(p.stats.hp * 0.85))}})));
      }
    }
    // MP Burn: costo doppio per +50%DMG o Crit garantito
    const useMpBurn = mpBurnOpt !== null;
    const mpCosto = useMpBurn ? mossa.mp * 2 : mossa.mp;
    if (mpCosto > 0 && personaggio.stats.mp < mpCosto) {
      addLog(`❌ ${personaggio.nome}: Not enough MP! (need ${mpCosto})`, "error");
      return;
    }
    setMpBurnMode(null); setMpBurnChar(null);
    setIsProcessing(true);
    let currentTeam = [...teamRef.current];
    let currentNemicoHp = nemicoHpRef.current;
    const currentNemico = nemicoRef.current;

    // Per-turn effects: bleed, regen, immunity countdown
    if (currentNemico._bleedStacks > 0) {
      const bleedDmg = Math.floor(currentNemico.maxHp * 0.02 * currentNemico._bleedStacks);
      currentNemicoHp = Math.max(0, currentNemicoHp - bleedDmg);
      nemicoHpRef.current = currentNemicoHp;
      setNemicoHp(currentNemicoHp);
      if (nemicoMultiRef.current.length > 0) { const sm=nemicoMultiRef.current.map(nm=>nm.id===currentNemico.id?{...nm,hpCorrente:currentNemicoHp}:nm); nemicoMultiRef.current=sm; setNemicoMulti([...sm]); }
      addLog(`🩸 BLEED: Enemy suffers ${formatNum(bleedDmg)} bleed damage (×${currentNemico._bleedStacks} stacks)`, "damage");
      if (currentNemicoHp <= 0) { fineVittoria(currentTeam, currentNemico.loot, currentNemico.isBoss); setIsProcessing(false); return; }
    }
    currentTeam = currentTeam.map(p => {
      if (p._hpRegenRate && p.stats.hp > 0) {
        const regen = Math.floor(p.stats.maxHp * p._hpRegenRate);
        return { ...p, stats: { ...p.stats, hp: Math.min(p.stats.maxHp, p.stats.hp + regen) } };
      }
      return p;
    });

    // Scala MP
    if (mpCosto > 0 && !personaggio.stats._infiniteMp) {
      currentTeam = currentTeam.map(p => p.id === personaggio.id ? { ...p, stats: { ...p.stats, mp: p.stats.mp - mpCosto } } : p);
      teamRef.current = currentTeam;
      setTeamBattaglia([...currentTeam]);
      if (useMpBurn) addLog(`🔥 MP BURN activated! (${mpBurnOpt === "dmg" ? "+50% DMG" : "Guaranteed CRIT"})`, "buff");
    }

    if (mossa.tipo === "special" && mossa.nome === "Summon System") {
      addLog(`✨ ${personaggio.nome} activates the Summon System Pact!`, "special");
      await new Promise(r => setTimeout(r, 500));
      if (Math.random() < 0.25) {
        const cdcdIds = ["hyperion","guardial","nemona","xeratius","obsidia"];
        const cdcd = PERSONAGGI_DB.find(p => p.id === cdcdIds[Math.floor(Math.random() * cdcdIds.length)]);
        addLog(`🌟 SUCCESS! ${cdcd.nome} answers the call!`, "special");
        const dannoBonus = Math.floor(currentNemico.maxHp * 0.4);
        currentNemicoHp = Math.max(0, currentNemicoHp - dannoBonus);
        nemicoHpRef.current = currentNemicoHp;
        setNemicoHp(currentNemicoHp);
        if (nemicoMultiRef.current.length > 0) { const sm=nemicoMultiRef.current.map(nm=>nm.id===currentNemico.id?{...nm,hpCorrente:currentNemicoHp}:nm); nemicoMultiRef.current=sm; setNemicoMulti([...sm]); }
        addLog(`💥 ${cdcd.nome} deals ${formatNum(dannoBonus)} primordial damage!`, "damage");
        dispatch({ type: "UPDATE_STAT", key: "cdcd_evocati", val: 1 });
        if (currentNemicoHp <= 0) { fineVittoria(currentTeam, currentNemico.loot, currentNemico.isBoss); setIsProcessing(false); return; }
      } else {
        addLog(`💨 The Summon System does not respond...`, "info");
      }
    } else if (mossa.tipo === "heal") {
      // moltiplicatore 0 = cura assoluta al 100% MaxHP (es. Absolute Mending, Reverse Life)
      const isFullHeal = mossa.moltiplicatore === 0;
      const curaBase    = isFullHeal ? Infinity : Math.floor(personaggio.stats.imagAtk * mossa.moltiplicatore);
      const curaPerMembro = isFullHeal ? null : Math.floor(curaBase / currentTeam.length);
      currentTeam = currentTeam.map(p => ({ ...p, stats: { ...p.stats,
        hp: isFullHeal ? p.stats.maxHp : Math.min(p.stats.maxHp, p.stats.hp + curaPerMembro)
      }}));
      teamRef.current = currentTeam;
      setTeamBattaglia([...currentTeam]);
      addLog(`💚 ${personaggio.nome} → ${mossa.nome}: ${isFullHeal ? "Full team HP restored!" : `heals ${formatNum(curaPerMembro)} HP`}`, "heal");
    } else if (mossa.tipo === "buff") {
      currentTeam = currentTeam.map(p => ({ ...p, stats: { ...p.stats, physAtk: Math.floor(p.stats.physAtk * 1.3) } }));
      teamRef.current = currentTeam;
      setTeamBattaglia([...currentTeam]);
      addLog(`⬆️ ${personaggio.nome} → ${mossa.nome}: Team PhysATK +30%`, "buff");
    } else if (mossa.tipo === "buff_all") {
      const isHyperionAura = personaggio.id === "hyperion" && mossa.nome === "Aura Crown";
      if (isHyperionAura) {
        // Aura Crown: PrimATK +50%, SPD +2, CRIT +20%
        currentTeam = currentTeam.map(p => ({ ...p, stats: {
          ...p.stats,
          primAtk: Math.floor(p.stats.primAtk * 1.5),
          spd: p.stats.spd + 2,
          critRate: Math.min(100, p.stats.critRate + 20),
        }}));
        addLog(`👑 ${personaggio.nome} → Aura Crown: Team PrimATK ×1.5, SPD+2, CRIT+20%!`, "buff");
      } else {
        // Buff generico per altri personaggi
        currentTeam = currentTeam.map(p => ({ ...p, stats: {
          ...p.stats,
          physAtk: Math.floor(p.stats.physAtk * 1.6),
          imagAtk: Math.floor(p.stats.imagAtk * 1.5),
          primAtk: Math.floor(p.stats.primAtk * 1.4),
          spd: p.stats.spd + 2,
          critRate: Math.min(100, p.stats.critRate + 15),
        }}));
        addLog(`✨ ${personaggio.nome} → ${mossa.nome}: ATK ×1.6, PrimATK ×1.4, CRIT+15%, SPD+2 — full team buff!`, "buff");
      }
      teamRef.current = currentTeam;
      setTeamBattaglia([...currentTeam]);
    } else if (mossa.tipo === "prim_atk_double") {
      // Monarch's Edict — PrimATK di tutto il team ×2
      currentTeam = currentTeam.map(p => ({ ...p, stats: { ...p.stats, primAtk: Math.floor(p.stats.primAtk * 2) }}));
      teamRef.current = currentTeam; setTeamBattaglia([...currentTeam]);
      addLog(`👑 ${personaggio.nome} → ${mossa.nome}: Team PrimATK ×2! (formula: PrimATK × 2.0)`, "buff");
    } else if (mossa.tipo === "prim_atk_self_x3") {
      // Eternal Dominion — PrimATK proprio ×3
      currentTeam = currentTeam.map(p => p.id === personaggio.id ? { ...p, stats: { ...p.stats, primAtk: Math.floor(p.stats.primAtk * 3) }} : p);
      teamRef.current = currentTeam; setTeamBattaglia([...currentTeam]);
      addLog(`🌌 ${personaggio.nome} → ${mossa.nome}: PrimATK proprio ×3! (${formatNum(Math.floor(personaggio.stats.primAtk*3))})`, "buff");
    } else if (mossa.tipo === "first_nullify") {
      // Perfect Shield — attiva lo scudo di annullamento primo danno
      currentTeam = currentTeam.map(p => p.id === personaggio.id ? { ...p, _firstHitNullify: true } : p);
      teamRef.current = currentTeam; setTeamBattaglia([...currentTeam]);
      addLog(`🚫 ${personaggio.nome} → ${mossa.nome}: SCUDO ATTIVO — il prossimo danno è annullato completamente!`, "buff");
    } else if (mossa.tipo === "buff_def") {
      // Buff difensivo: tutte le DEF +70%
      currentTeam = currentTeam.map(p => ({ ...p, stats: {
        ...p.stats,
        physDef: Math.floor(p.stats.physDef * 1.7),
        imagDef: Math.floor(p.stats.imagDef * 1.7),
        primDef: Math.floor(p.stats.primDef * 1.7),
      }}));
      teamRef.current = currentTeam;
      setTeamBattaglia([...currentTeam]);
      addLog(`🛡️ ${personaggio.nome} → ${mossa.nome}: All team DEF +70%!`, "buff");
    } else if (mossa.tipo === "heal_buff") {
      // Cura + Buff — effetti variano per personaggio (Nemona, Hyperion, Nina, Thalirira, PGG)
      const isHyperion = personaggio.id === "hyperion";
      const isNina     = personaggio.id === "nina";
      const isPggH     = personaggio.id === "pgg_guardial";
      const curaPerc   = isHyperion ? 0.50 : isPggH ? 1.00 : 0.40;
      const defMult    = isHyperion ? 1.60 : isNina  ? 1.70 : isPggH ? 2.00 : 1.50;
      const critBonus  = isPggH ? 50 : 0;
      currentTeam = currentTeam.map(p => ({ ...p, stats: { ...p.stats,
        hp:       Math.min(p.stats.maxHp, Math.floor(p.stats.hp + p.stats.maxHp * curaPerc)),
        physDef:  Math.floor(p.stats.physDef * defMult),
        imagDef:  Math.floor(p.stats.imagDef * defMult),
        primDef:  Math.floor(p.stats.primDef * defMult),
        mp:       isNina || isPggH ? p.stats.maxMp : p.stats.mp,
        critRate: Math.min(100, p.stats.critRate + critBonus),
        imagAtk:  mossa.nome === "Demon's Embrace" ? Math.floor(p.stats.imagAtk * 1.7) : p.stats.imagAtk,
        physAtk:  mossa.nome === "Solar Blessing"  ? (p.id === "thalirira" ? Math.floor(p.stats.physAtk * 1.8) : p.stats.physAtk) : p.stats.physAtk,
      }}));
      teamRef.current = currentTeam;
      setTeamBattaglia([...currentTeam]);
      const percTxt = Math.round(curaPerc * 100);
      addLog(`💚✨ ${personaggio.nome} → ${mossa.nome}: Heal ${percTxt}% MaxHP, DEF ×${defMult}${critBonus > 0 ? `, CRIT +${critBonus}%` : ""}!`, "heal");
    } else if (mossa.tipo === "debuff") {
      const updNemico = { ...currentNemico, physDef: Math.floor(currentNemico.physDef * 0.75), imagDef: Math.floor(currentNemico.imagDef * 0.75) };
      nemicoRef.current = updNemico;
      setNemicoCorrente(updNemico);
      addLog(`⬇️ ${personaggio.nome} → ${mossa.nome}: Enemy DEF -25%`, "debuff");
    } else if (mossa.tipo === "debuff_atk") {
      // Riduce ATK fisico e immaginario del nemico del 50%
      const updN = { ...currentNemico,
        physAtk: Math.floor(currentNemico.physAtk * 0.5),
        imagAtk: Math.floor(currentNemico.imagAtk * 0.5),
      };
      nemicoRef.current = updN;
      setNemicoCorrente(updN);
      addLog(`☠️ ${personaggio.nome} → ${mossa.nome}: Enemy ATK halved!`, "debuff");
    } else if (mossa.tipo === "debuff_def") {
      // Riduce TUTTE le DEF del nemico del 60%
      const updN = { ...currentNemico,
        physDef: Math.floor(currentNemico.physDef * 0.4),
        imagDef: Math.floor(currentNemico.imagDef * 0.4),
        primDef: Math.floor(currentNemico.primDef * 0.4),
      };
      nemicoRef.current = updN;
      setNemicoCorrente(updN);
      addLog(`💀 ${personaggio.nome} → ${mossa.nome}: All enemy DEF -60%!`, "debuff");
    } else if (mossa.tipo === "debuff_full") {
      // Riduce TUTTO del nemico del 35-40%
      const mult = 0.60; // rimane 60% (riduzione 40%)
      const updN = { ...currentNemico,
        physAtk: Math.floor(currentNemico.physAtk * mult),
        imagAtk: Math.floor(currentNemico.imagAtk * mult),
        primAtk: Math.floor(currentNemico.primAtk * mult),
        physDef: Math.floor(currentNemico.physDef * mult),
        imagDef: Math.floor(currentNemico.imagDef * mult),
        primDef: Math.floor(currentNemico.primDef * mult),
        spd: Math.max(1, Math.floor(currentNemico.spd * 0.7)),
        critRate: Math.max(0, currentNemico.critRate - 20),
      };
      nemicoRef.current = updN;
      setNemicoCorrente(updN);
      addLog(`💥☠️ ${personaggio.nome} → ${mossa.nome}: All enemy stats -40%!`, "debuff");
    } else if (mossa.tipo === "taunt") {
      // Taunt: il personaggio attira su di sé tutti gli attacchi nemici, DEF ×3
      currentTeam = currentTeam.map(p => p.id === personaggio.id
        ? { ...p, tauntAttivo: true, stats: { ...p.stats,
            physDef: Math.floor(p.stats.physDef * 3),
            imagDef: Math.floor(p.stats.imagDef * 3),
            primDef: Math.floor(p.stats.primDef * 3),
          }}
        : { ...p, tauntAttivo: false }
      );
      teamRef.current = currentTeam;
      setTeamBattaglia([...currentTeam]);
      addLog(`🛡️ ${personaggio.nome} → ${mossa.nome}: TAUNT ACTIVE — absorbs all attacks! DEF ×3`, "buff");
    } else if (mossa.tipo === "fortify") {
      // Fortify: potenziamento personale estremo + buff difensivo team
      // Effetti variano per personaggio — definiti nella desc ma applicati uniformemente
      const isXeratius = personaggio.id === "xeratius";
      const isObsidia  = personaggio.id === "obsidia";
      const isSaph     = personaggio.id === "sapphiria";
      const isPgg      = personaggio.id === "pgg_guardial";
      currentTeam = currentTeam.map(p => {
        if (p.id === personaggio.id) {
          // Chi usa la mossa: boost offensivo personale
          return { ...p, stats: { ...p.stats,
            primAtk:  isXeratius ? Math.floor(p.stats.primAtk * 2)   : isSaph ? Math.floor(p.stats.primAtk * 2) : isPgg ? Math.floor(p.stats.primAtk * 3) : Math.floor(p.stats.primAtk * 1.8),
            primDef:  isXeratius ? Math.floor(p.stats.primDef * 3)   : Math.floor(p.stats.primDef * 2),
            physAtk:  isPgg      ? Math.floor(p.stats.physAtk * 3)   : p.stats.physAtk,
            imagAtk:  isPgg      ? Math.floor(p.stats.imagAtk * 3)   : p.stats.imagAtk,
            critRate: Math.min(100, p.stats.critRate + (isSaph ? 25 : isPgg ? 50 : 15)),
          }};
        }
        // Tutto il team: buff difensivo + ATK
        return { ...p, stats: { ...p.stats,
          physDef:  isObsidia ? Math.floor(p.stats.physDef * 2.5) : isSaph ? Math.floor(p.stats.physDef * 1.5) : Math.floor(p.stats.physDef * 1.6),
          imagDef:  isObsidia ? Math.floor(p.stats.imagDef * 2.5) : isSaph ? Math.floor(p.stats.imagDef * 1.5) : Math.floor(p.stats.imagDef * 1.6),
          primDef:  isObsidia ? Math.floor(p.stats.primDef * 2.5) : Math.floor(p.stats.primDef * 1.4),
          primAtk:  isObsidia ? Math.floor(p.stats.primAtk * 1.8) : isSaph ? Math.floor(p.stats.primAtk * 1.4) : isPgg ? Math.floor(p.stats.primAtk * 2) : p.stats.primAtk,
          hp: isPgg ? p.stats.maxHp : p.stats.hp,
        }};
      });
      // Xeratius: azzera anche DEF nemiche aggiuntivamente
      if (isXeratius) {
        const updN = { ...currentNemico,
          physDef: Math.floor(currentNemico.physDef * 0.3),
          imagDef: Math.floor(currentNemico.imagDef * 0.3),
          primDef: Math.floor(currentNemico.primDef * 0.3),
        };
        nemicoRef.current = updN;
        setNemicoCorrente(updN);
      }
      if (isPgg) {
        // PGG azzera completamente le difese e la velocità del nemico
        const updN = { ...currentNemico, physDef: 0, imagDef: 0, primDef: 0, spd: 0, critRate: 0 };
        nemicoRef.current = updN;
        setNemicoCorrente(updN);
      }
      teamRef.current = currentTeam;
      setTeamBattaglia([...currentTeam]);
      addLog(`💠 ${personaggio.nome} → ${mossa.nome}: ${mossa.desc}`, "buff");
    } else if (mossa.tipo === "oblige") {
      // Oblige Spell: raddoppia stat proprie (×2), dimezza stat nemico (÷2)
      // Per Guardial:PD — Absolute: effetto potenziato (×2 proprie, nemico ÷2 e PrimDEF nemico = 0)
      const isPerfectDom = personaggio.id === "guardial_perfect";
      const selfMult = isPerfectDom ? 2.0 : 2.0;
      currentTeam = currentTeam.map(p => p.id === personaggio.id ? {
        ...p, stats: { ...p.stats,
          physAtk: Math.floor(p.stats.physAtk * selfMult), physDef: Math.floor(p.stats.physDef * selfMult),
          imagAtk: Math.floor(p.stats.imagAtk * selfMult), imagDef: Math.floor(p.stats.imagDef * selfMult),
          primAtk: Math.floor(p.stats.primAtk * selfMult), primDef: Math.floor(p.stats.primDef * selfMult),
          critRate: Math.min(100, p.stats.critRate + (isPerfectDom ? 30 : 15)),
        }
      } : p);
      teamRef.current = currentTeam;
      setTeamBattaglia([...currentTeam]);
      const updNemicoOblige = { ...currentNemico,
        physAtk: Math.floor(currentNemico.physAtk / 2), physDef: Math.floor(currentNemico.physDef / 2),
        imagAtk: Math.floor(currentNemico.imagAtk / 2), imagDef: Math.floor(currentNemico.imagDef / 2),
        primAtk: Math.floor(currentNemico.primAtk / 2), primDef: isPerfectDom ? 0 : Math.floor(currentNemico.primDef / 2),
        spd: isPerfectDom ? Math.max(0, Math.floor(currentNemico.spd * 0.5)) : currentNemico.spd,
        critRate: isPerfectDom ? 0 : currentNemico.critRate,
      };
      // Enslaved: se è GPD, il nemico si colpisce al suo turno
      const enslavedNemico = isPerfectDom ? {...updNemicoOblige, _enslaved: true} : updNemicoOblige;
      nemicoRef.current = enslavedNemico;
      setNemicoCorrente(enslavedNemico);
      const logOblige = isPerfectDom
        ? `💜 ${personaggio.nome} → Oblige Spell — Absolute: STAT ×2, CRIT+30%, nemico ÷2, PrimDEF=0, SPD−50%, CRIT=0 ⛓️ ENSLAVED!`
        : `👑 ${personaggio.nome} → Oblige Spell: Own STAT ×2, enemy stats ÷2!`;
      addLog(logOblige, "special");
    } else {
      const fieldBonus = getFieldBonus(personaggio.affinità, "atk");
      const isUlt = personaggio.stats.ultimateCharge >= 100;
      if (isUlt) {
        currentTeam = currentTeam.map(p=>p.id===personaggio.id?{...p,stats:{...p.stats,ultimateCharge:0}}:p);
        addLog(`⚡ ULTIMATE RELEASED — ignoring all defenses!`, "special");
      }
      const { danno, critico, resonance } = calcDanno(personaggio, currentNemico, mossa, { fieldBonus, mpBurn: useMpBurn, mpBurnType: mpBurnOpt, ultimate: isUlt });
      // Void Hunger drain
      if (personaggio._voidHunger && danno > 0) {
        const drain = Math.floor(danno * 0.10);
        currentTeam = currentTeam.map(p=>p.id===personaggio.id?{...p,stats:{...p.stats,hp:Math.min(p.stats.maxHp,p.stats.hp+drain)}}:p);
        addLog(`⬛ Void Hunger: drained ${formatNum(drain)} HP`, "heal");
      }
      // Ultimate charge accumulation on hit
      currentTeam = currentTeam.map(p=>p.id===personaggio.id?{...p,stats:{...p.stats,ultimateCharge:Math.min(100,(p.stats.ultimateCharge||0)+8)}}:p);
      currentNemicoHp = Math.max(0, currentNemicoHp - danno);
      nemicoHpRef.current = currentNemicoHp;
      setNemicoHp(currentNemicoHp);
      // Sincronizzo hpCorrente nel array nemici simultanei (se attivo)
      if (nemicoMultiRef.current.length > 0) {
        const syncedMulti = nemicoMultiRef.current.map(nm =>
          nm.id === currentNemico.id ? { ...nm, hpCorrente: currentNemicoHp } : nm
        );
        nemicoMultiRef.current = syncedMulti;
        setNemicoMulti([...syncedMulti]);
      }
      const critTxt = critico ? " 💥CRITICAL!" : "";
      const resTxt = resonance > 1.0 ? " 🔥Effective!" : resonance < 1.0 ? " ❄️Resisted" : "";
      const fieldTxt = fieldBonus > 1.0 ? ` ⚡+${Math.round((fieldBonus-1)*100)}%Field` : "";
      const tipoIcona = mossa.tipo === "physical" ? "⚔️" : mossa.tipo === "imaginary" ? "🔮" : "💫";
      const tipoLabel = mossa.tipo === "physical" ? "[PHYS]" : mossa.tipo === "imaginary" ? "[IMAG]" : "[PRIM]";
      // Stability damage: danni critici o primordiali riducono la Stability del nemico
      if (danno > 0 && (critico || mossa.tipo === "primordial")) {
        const staDmg = mossa.tipo === "primordial" ? 25 : 15;
        const newSta = Math.max(0, (currentNemico.sta || 100) - staDmg);
        const wasBreak = currentNemico._mentalBreak;
        if (newSta <= 0 && !wasBreak) {
          nemicoRef.current = {...nemicoRef.current, _mentalBreak: true, sta: 0};
          setNemicoCorrente(prev => ({...prev, _mentalBreak: true, sta: 0}));
          addLog(`💥 MENTAL BREAK! ${currentNemico.nome} — difese dimezzate!`, "special");
        } else if (!wasBreak) {
          nemicoRef.current = {...nemicoRef.current, sta: newSta};
          setNemicoCorrente(prev => ({...prev, sta: newSta}));
        }
      }
      addLog(`${tipoIcona} ${tipoLabel} ${personaggio.nome} → ${mossa.nome}: ${formatNum(danno)} dmg${critTxt}${resTxt}${fieldTxt}`, "damage");
      // Trigger on_hit passives da _extra (EM, PD e altri)
      const onHitPassives = (personaggio._extra?.passives || []).filter(p => p.trigger === "on_hit");
      for (const ohp of onHitPassives) {
        try {
          const res = ohp.applica(currentTeam, currentNemico, personaggio, danno);
          if (res) { currentTeam = res.team || currentTeam; }
        } catch(e) {}
      }
      // Traccia uso mosse supreme (primordiali) dei CDCD — per sblocco forme
      const CDCD_SUPREME = {
        "nemona": "Vuoto Incontrollato",
        "hyperion_eternal": "Infinito Eterno — Eternal",
        "guardial_perfect": "Supernova Astrale — Perfect",
      };
      if (CDCD_SUPREME[personaggio.id] && mossa.nome === CDCD_SUPREME[personaggio.id]) {
        dispatch({ type: "SUPREMO_CON_CHAR", charId: personaggio.id });
      }
      if (currentNemicoHp <= 0) {
        await new Promise(r => setTimeout(r, 400));
        fineVittoria(currentTeam, currentNemico.loot, currentNemico.isBoss);
        setIsProcessing(false);
        return;
      }
      teamRef.current = currentTeam;
      setTeamBattaglia([...currentTeam]);
    }

    setIsProcessing(false);
    // Avanza turno
    setOrdine(prev => {
      avanzaTurno(currentTeam, nemicoRef.current, nemicoHpRef.current, prev, indiceTurno);
      return prev;
    });
  }, [isProcessing, fase, indiceTurno, addLog, fineVittoria, fineSconfitta, dispatch]);

  // Chi deve agire adesso
  const attivoId = ordine[indiceTurno];
  const personaggioAttivo = attivoId !== "nemico" ? teamBattaglia.find(p => p.id === attivoId && p.stats.hp > 0) : null;

  if (fase === "selezione") {
    // Preset ondate
    // Ondata: nemici sequenziali (1 alla volta) oppure simultanei (tutti in campo)
    // simultanei:true → tutti i nemici entrano assieme, il giocatore sceglie chi colpire
    const WAVE_PRESETS = [
      { nome:"Ondata Comune",      emoji:"⚔️",  desc:"4 nemici Comuni in sequenza — uno alla volta",
        nemici:["void_soldier","shadow_imp","iron_pup","chaos_runt"], simultanei:false },
      { nome:"Ondata Élite",       emoji:"🔷",  desc:"Comune → Élite → Boss → Epico — in sequenza",
        nemici:["void_soldier","shadow_demon","chaos_beast","primordial_golem"], simultanei:false },
      { nome:"Orda di 3",          emoji:"⚡",  desc:"3 nemici Élite tutti in campo insieme — scegli chi colpire!",
        nemici:["shadow_demon","hex_knight","void_reaper"], simultanei:true },
      { nome:"Invasione Boss",     emoji:"💢",  desc:"2 Boss simultanei — obiettivo multiplo!",
        nemici:["chaos_beast","inferno_hydra"], simultanei:true },
      { nome:"Ondata Inferno",     emoji:"💀",  desc:"Boss → Epico → Leggendario → Impossibile",
        nemici:["inferno_hydra","void_titan","nemesis_prime","oblivion_herald"], simultanei:false },
      { nome:"Ondata CDCD",        emoji:"👑",  desc:"3 avversari CDCD uno alla volta",
        nemici:["corrupted_hyperion","inverted_guardial","nemona_true_form"], simultanei:false },
      { nome:"Assalto CDCD x2",    emoji:"🔱",  desc:"2 CDCD simultanei — massima difficoltà!",
        nemici:["corrupted_hyperion","creation_destroyer"], simultanei:true },
      { nome:"Ondata Leggendaria", emoji:"🌟",  desc:"5 Leggendari consecutivi",
        nemici:["nemesis_prime","astral_titan","void_god","stellar_sovereign","chaos_sovereign"], simultanei:false },
    ];
    const avviaWave = (preset) => {
      const validIds = preset.nemici.filter(id => NEMICI_DB.find(n=>n.id===id));
      if (validIds.length === 0) { addToast("Nessun nemico trovato per questa ondata!", "error"); return; }

      // Costruisci team
      const fullTeam = state.team.slice(0, 4).map(id => {
        const p = state.personaggi.find(p => p.id === id); if (!p) return null;
        const statsLv = calcStatsConLivello(p);
        let statsFinali = { ...statsLv, hp: statsLv.maxHp, mp: statsLv.maxMp, ultimateCharge: 0 };
        const bondId = state.bond_items?.[id];
        const bondItem = bondId ? BOND_ITEMS_DB.find(b => b.id === bondId) : null;
        if (bondItem) { statsFinali = bondItem.effetto(statsFinali); if (bondItem.fullMpOnStart) statsFinali.mp = statsFinali.maxMp; if (bondItem.infiniteMp) statsFinali._infiniteMp = true; }
        return { ...p, stats: statsFinali, _bondItem: bondItem || null, primordialUsed: false };
      }).filter(Boolean);
      if (fullTeam.length === 0) { addToast("Nessun personaggio nel team!", "error"); return; }

      setLog([]); setTurnoNum(0); setFase("battaglia"); setRisultato(null);
      setActiveField(null); setSwitchMode(false); setMpBurnMode(null);
      setWaveMode(true); setWaveTotale(validIds.length); setWaveLootTot(0);
      dispatch({ type: "UPDATE_STAT", key: "battaglie_giocate", val: 1 });
      teamRef.current = fullTeam; fieldRef.current = null;
      setTeamBattaglia(fullTeam);

      if (preset.simultanei) {
        // ── SIMULTANEO: tutti i nemici in campo, il giocatore sceglie il bersaglio ──
        const nemiciVivi = validIds.map(id => {
          const n = NEMICI_DB.find(e => e.id === id);
          return n ? { ...n, hpCorrente: n.hp } : null;
        }).filter(Boolean);
        nemicoMultiRef.current = nemiciVivi;   // ref sincrona — disponibile subito
        setNemicoMulti(nemiciVivi);
        setTargetSelIdx(0);
        setWaveQueue([]); setWaveIndex(0);
        const tgt = { ...nemiciVivi[0], maxHp: nemiciVivi[0].hp, hp: nemiciVivi[0].hp };
        nemicoRef.current = tgt; nemicoHpRef.current = tgt.hp;
        setNemico(tgt); setNemicoCorrente(tgt); setNemicoHp(tgt.hp);
        const ord = calcolaOrdine(fullTeam, tgt); setOrdine(ord); setIndiceTurno(0);
        addLog(`⚡ ORDA SIMULTANEA — ${preset.nome}: ${nemiciVivi.length} nemici in campo [${nemiciVivi.map(n=>n.nome).join(" · ")}] — Scegli il bersaglio!`, "special");
        if (ord[0] === "nemico") setTimeout(() => eseguiTurnoNemico(fullTeam, tgt, tgt.hp, ord, 0), 800);
      } else {
        // ── SEQUENZIALE: un nemico alla volta, ondate ──
        const firstN = NEMICI_DB.find(n => n.id === validIds[0]);
        if (!firstN) return;
        setNemicoMulti([]);
        nemicoMultiRef.current = [];
        setTargetSelIdx(0);
        setWaveQueue(validIds); setWaveIndex(0);
        const newNemico = { ...firstN };
        nemicoHpRef.current = firstN.hp; nemicoRef.current = newNemico;
        setNemico(newNemico); setNemicoCorrente(newNemico); setNemicoHp(firstN.hp);
        const ord = calcolaOrdine(fullTeam, newNemico); setOrdine(ord); setIndiceTurno(0);
        // Mostra coda nemici rimanenti nel log
        const codaNomi = validIds.map((id,i) => {
          const n = NEMICI_DB.find(e=>e.id===id);
          return n ? `${i===0?"▶":i+1+"."} ${n.nome}` : null;
        }).filter(Boolean).join("  ");
        addLog(`🌊 ONDATA: ${preset.nome} | ${validIds.length} nemici in fila: ${codaNomi}`, "special");
        if (ord[0] === "nemico") setTimeout(() => eseguiTurnoNemico(fullTeam, newNemico, firstN.hp, ord, 0), 800);
      }

      // Applica passive/entry per tutto il team
      let teamCP = [...fullTeam]; let nemicoCP = { ...nemicoRef.current };
      for (const membro of teamCP) {
        const passives = EXTENDED_PASSIVES[membro.id]?.length ? EXTENDED_PASSIVES[membro.id] : (membro._extra?.passives || []);
        for (const pass of passives.filter(p => p.trigger === "entry" || p.trigger === "passive")) {
          try { const res = pass.applica(teamCP, nemicoCP, membro, 0, (f)=>setActiveField(f)); if(res){if(res.team)teamCP=res.team;if(res.nemico)nemicoCP=res.nemico;} } catch(e){}
        }
      }
      for (const membro of teamCP) {
        const la = EXTENDED_PASSIVES[membro.id]?.find(p => p.id?.includes("link"));
        if (la) { try { const res=la.applica(teamCP,nemicoCP); if(res&&JSON.stringify(res.team)!==JSON.stringify(teamCP)){teamCP=res.team;nemicoCP=res.nemico;addLog(la.logMsg||("🔗 "+membro.nome+" — "+la.nome),"special");} } catch(e){} }
      }
      teamRef.current = teamCP; nemicoRef.current = nemicoCP;
      setTeamBattaglia([...teamCP]); setNemicoCorrente(nemicoCP);
    };
    return (
      <div className="space-y-6">
        <h2 className="text-2xl font-bold text-amber-300 flex items-center gap-2">⚔️ Seleziona Battaglia</h2>
        {/* Sezione Ondate */}
        <div className="bg-slate-800/60 border border-purple-500/30 rounded-2xl p-4">
          <h3 className="text-purple-300 font-bold text-sm mb-3 flex items-center gap-2">🌊 Modalità Ondate — sfida sequenze di nemici</h3>
          <div className="grid grid-cols-2 gap-2">
            {WAVE_PRESETS.map((wp,i) => {
              const validCount = wp.nemici.filter(id=>NEMICI_DB.find(n=>n.id===id)).length;
              return (
                <div key={i} onClick={() => avviaWave(wp)}
                  className="cursor-pointer rounded-xl border border-purple-500/40 bg-purple-900/20 p-3 hover:bg-purple-900/40 hover:scale-105 transition-all">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xl">{wp.emoji}</span>
                    <span className="text-sm font-bold text-purple-200">{wp.nome}</span>
                  </div>
                  <p className="text-xs text-slate-400">{wp.desc}</p>
                  <p className="text-xs text-purple-300 mt-1">{validCount} nemici disponibili</p>
                </div>
              );
            })}
          </div>
        </div>
        {/* Filtro per livello */}
        {(() => {
          const tiers = ["Comune","Élite","Boss","Epico","Leggendario","Impossibile","Quasi-Impossibile","CDCD"];
          const tierColor = { "Comune":"border-slate-600/50 bg-slate-800/50","Élite":"border-blue-500/40 bg-blue-900/15","Boss":"border-red-500/40 bg-red-900/15","Epico":"border-purple-500/50 bg-purple-900/20","Leggendario":"border-amber-500/60 bg-amber-900/25","Impossibile":"border-rose-500/80 bg-rose-950/40","Quasi-Impossibile":"border-orange-500/90 bg-orange-950/50","CDCD":"border-cyan-400/70 bg-cyan-900/30" };
          const tierLabel = { "Comune":"⚔️ Comuni","Élite":"🔷 Élite","Boss":"👑 Boss","Epico":"💥 Epici","Leggendario":"⚡ Leggendari","Impossibile":"💀 AI LIMITI DELL'IMPOSSIBILE","Quasi-Impossibile":"🔺 QUASI IMPOSSIBILI","CDCD":"∞ Livello CDCD" };
          const tierTextColor = { "Comune":"text-slate-300","Élite":"text-blue-300","Boss":"text-red-300","Epico":"text-purple-300","Leggendario":"text-amber-300","Impossibile":"text-rose-300","Quasi-Impossibile":"text-orange-300","CDCD":"text-cyan-300" };
          return tiers.map(tier => {
            const nemiciTier = NEMICI_DB.filter(n => n.livello === tier);
            if (nemiciTier.length === 0) return null;
            return (
              <div key={tier}>
                <h3 className={`text-sm font-bold mb-2 mt-4 ${tierTextColor[tier]}`}>{tierLabel[tier]}</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {nemiciTier.map(n => (
                    <div key={n.id} onClick={() => iniziaBattaglia(n.id)}
                      className={`cursor-pointer rounded-xl border p-3 transition-all hover:scale-105 ${tierColor[tier]}`}>
                      <div className="flex items-center gap-3">
                        <span className="text-2xl">{n.emoji}</span>
                        <div className="flex-1 min-w-0">
                          <div className={`font-bold text-sm ${tierTextColor[tier]}`}>{n.nome}</div>
                          <div className="text-xs text-slate-400">{n.affinità} {n.isCDCDLevel ? "• ⚠️ SFIDA ASSOLUTA" : n.isLegend ? "• 🌟 Leggendario" : n.isBoss ? "• 👑 Boss" : ""}</div>
                          {/* Materiali farmabili */}
                          {(() => {
                            const dropCfg = MATERIALI_DROP[n.livello];
                            if (!dropCfg) return null;
                            return (
                              <div className="flex flex-wrap gap-1 mt-1.5">
                                {dropCfg.pool.slice(0,3).map(matId => {
                                  const mat = MATERIALI_DB[matId];
                                  return mat ? (
                                    <span key={matId} title={mat.nome}
                                      className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900/60 border border-slate-600/40 text-slate-300 flex items-center gap-0.5">
                                      {mat.emoji} <span className="hidden sm:inline truncate max-w-16">{mat.nome.split(" ").slice(0,2).join(" ")}</span>
                                    </span>
                                  ) : null;
                                })}
                                {dropCfg.pool.length > 3 && <span className="text-[10px] text-slate-500">+{dropCfg.pool.length-3}</span>}
                              </div>
                            );
                          })()}
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs text-red-400">❤️ {formatNum(n.hp)}</div>
                          <div className="text-xs text-amber-400">+{n.loot} 💎</div>
                          <div className="text-xs text-slate-500">+{n.exp} EXP</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          });
        })()}
      </div>
    );
  }

  if (fase === "fine") {
    const hasDrop = Object.keys(dropMateriali).length > 0;
    return (
      <div className="flex flex-col items-center gap-5 py-8 px-4">
        <div className="text-7xl">{risultato === "vittoria" ? "🏆" : "💀"}</div>
        <div className={`text-3xl font-bold ${risultato === "vittoria" ? "text-amber-300" : "text-red-400"}`}>
          {risultato === "vittoria" ? "VITTORIA!" : "SCONFITTA"}
        </div>

        {risultato === "vittoria" && (
          <div className="w-full max-w-sm space-y-3">
            {/* Gemme */}
            <div className="flex items-center justify-center gap-2 bg-amber-900/30 border border-amber-500/40 rounded-xl px-4 py-3">
              <span className="text-2xl">💎</span>
              <span className="text-amber-300 font-bold text-lg">+{nemico?.loot} Gemme</span>
            </div>

            {/* EXP */}
            <div className="flex items-center justify-center gap-2 bg-emerald-900/30 border border-emerald-500/40 rounded-xl px-4 py-3">
              <span className="text-2xl">✨</span>
              <span className="text-emerald-300 font-bold text-lg">+{dropExp} EXP al team</span>
            </div>

            {/* Materiali drop */}
            <div className="bg-slate-800/60 border border-slate-600/50 rounded-xl p-4">
              <div className="text-xs font-bold text-slate-400 mb-3 flex items-center gap-1">
                <span>📦</span><span>MATERIALI OTTENUTI</span>
              </div>
              {hasDrop ? (
                <div className="grid grid-cols-2 gap-2">
                  {Object.entries(dropMateriali).map(([matId, qty]) => {
                    const mat = MATERIALI_DB[matId];
                    if (!mat) return null;
                    const raritàCol = mat.rarità === "Leggendaria" ? "border-amber-500/50 bg-amber-900/20 text-amber-200"
                      : mat.rarità === "Epica" ? "border-purple-500/40 bg-purple-900/20 text-purple-200"
                      : mat.rarità === "Rara" ? "border-blue-500/40 bg-blue-900/20 text-blue-200"
                      : "border-slate-600/40 bg-slate-800/40 text-slate-300";
                    return (
                      <div key={matId} className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${raritàCol}`}>
                        <span className="text-xl">{mat.emoji}</span>
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{mat.nome}</div>
                          <div className="text-xs opacity-70">{mat.rarità}</div>
                        </div>
                        <span className="ml-auto font-bold text-lg shrink-0">×{qty}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center text-slate-500 text-sm py-2">Nessun materiale questa volta...</div>
              )}
            </div>
          </div>
        )}

        <button onClick={() => { setFase("selezione"); setLog([]); setDropMateriali({}); setDropExp(0); setTeamCL(0); setNemicoMulti([]); setTargetSelIdx(0); setWaveMode(false); setWaveQueue([]); setWaveIndex(0); setWaveTotale(0); setWaveLootTot(0); }}
          className="px-8 py-3 bg-amber-600 hover:bg-amber-500 rounded-xl font-bold text-white transition-colors">
          Torna alla Selezione
        </button>
      </div>
    );
  }

  // Ordine visuale
  const ordineVisuale = ordine.map((id, i) => {
    if (id === "nemico") return { id, nome: nemico?.nome, emoji: nemico?.emoji, isNemico: true, hp: nemicoHp, maxHp: nemico?.maxHp, attivo: i === indiceTurno };
    const p = teamBattaglia.find(p => p.id === id);
    return p ? { id, nome: p.nome, emoji: p.imgEmoji, isNemico: false, hp: p.stats.hp, maxHp: p.stats.maxHp, attivo: i === indiceTurno } : null;
  }).filter(Boolean);

  return (
    <div className="space-y-3">
      {/* Ordine turni */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <span className="text-xs text-slate-400 shrink-0">⚡ Turno:</span>
        {ordineVisuale.map((e, i) => (
          <div key={i} className={`flex-shrink-0 flex items-center gap-1 px-2 py-1 rounded-lg text-xs border transition-all
            ${e.attivo ? (e.isNemico ? "border-red-400 bg-red-900/40 text-red-200 scale-110 font-bold" : "border-amber-400 bg-amber-900/40 text-amber-200 scale-110 font-bold") : "border-slate-600/30 bg-slate-800/40 text-slate-400"}
            ${e.hp <= 0 ? "opacity-30 line-through" : ""}`}>
            <span>{e.emoji}</span>
            <span className="max-w-12 truncate">{e.nome?.split(" ")[0]}</span>
            {e.attivo && <span className="ml-1">▶</span>}
          </div>
        ))}
        <span className="text-xs text-slate-500 ml-2 shrink-0">Turno #{turnoNum + 1}</span>
        {waveMode && (
          <span className="text-xs font-bold text-purple-300 ml-2 shrink-0 bg-purple-900/40 px-2 py-0.5 rounded-full">
            🌊 {waveIndex+1}/{waveTotale}
          </span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3 min-h-80">
        {/* TEAM LEFT: Active only (slot 0-1) */}
        <div className="space-y-2">
          <h3 className="text-xs font-bold text-emerald-400 mb-1">⚔️ Active</h3>
          {teamBattaglia.slice(0,2).map((p) => {
            const isAttivo = p.id === attivoId && p.stats.hp > 0;
            return (
              <div key={p.id} className={`rounded-lg p-2 border transition-all
                ${p.stats.hp <= 0 ? "border-red-800/30 opacity-40" : isAttivo ? "border-amber-400/80 bg-amber-900/20" : "border-slate-700/50 bg-slate-800/50"}`}>
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="text-base">{p.imgEmoji}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium text-white truncate flex items-center gap-1">
                      {p.nome.split(" ")[0]}
                      {p.passiva && <span title={p.passiva.nome} className="text-xs opacity-80">{p.passiva.icona}</span>}
                      {p.tauntAttivo && <span title="Taunt attivo" className="text-xs text-amber-500">🛡️</span>}
                      {isAttivo && <span className="text-amber-400 text-xs">▶</span>}
                    </div>
                    <div className="text-xs text-slate-400">{formatNum(p.stats.hp)}</div>
                  </div>
                </div>
                <HPBar hp={p.stats.hp} maxHp={p.stats.maxHp} />
                <div className="mt-0.5"><MPBar mp={p.stats.mp} maxMp={p.stats.maxMp} /></div>
                {isAttivo && !isProcessing && (
                  <div className="mt-2 space-y-1">
                    {/* Field Effect banner */}
                    {activeField && (() => {
                      const fd = FIELD_EFFECTS_DB[activeField];
                      return fd ? (
                        <div className={`text-[9px] font-bold px-2 py-0.5 rounded text-center ${fd.col} bg-slate-900/60 border border-slate-600/30`}>
                          {fd.emoji} {fd.nome} active
                        </div>
                      ) : null;
                    })()}
                    {/* Primordial Ability button (UP only, once per battle) */}
                    {UP_IDS.includes(p.id) && PRIMORDIAL_ABILITIES[p.id] && (
                      <button onClick={() => eseguiPrimordialAbility(p)}
                        disabled={p.primordialUsed || isProcessing}
                        className={`w-full text-[10px] px-2 py-1.5 rounded border font-bold transition-all flex items-center gap-1.5
                          ${p.primordialUsed ? "bg-slate-800/30 border-slate-700/20 text-slate-600 cursor-not-allowed" : "bg-gradient-to-r from-cyan-900/60 to-violet-900/60 border-cyan-400/50 hover:border-cyan-300 text-cyan-200 cursor-pointer animate-pulse"}`}>
                        <span>🌠</span>
                        <span className="truncate">{PRIMORDIAL_ABILITIES[p.id].nome}</span>
                        <span className="ml-auto shrink-0 text-[8px]">{p.primordialUsed ? "USED" : "PRIMORDIAL"}</span>
                      </button>
                    )}
                    {/* Ultimate indicator */}
                    {(p.stats.ultimateCharge || 0) >= 100 && (
                      <div className="text-[9px] text-amber-300 font-bold text-center animate-pulse bg-amber-900/30 border border-amber-500/40 rounded px-2 py-0.5">
                        ⚡ ULTIMATE READY — next damage move ignores DEF!
                      </div>
                    )}
                    {/* Ultimate bar */}
                    {p.stats.ultimateCharge !== undefined && (
                      <div className="flex items-center gap-1">
                        <span className="text-[8px] text-amber-400 shrink-0">ULT</span>
                        <div className="flex-1 bg-slate-700/50 rounded-full h-1.5">
                          <div className="h-1.5 rounded-full bg-gradient-to-r from-amber-600 to-amber-300 transition-all"
                            style={{ width: `${Math.min(100, p.stats.ultimateCharge || 0)}%` }} />
                        </div>
                        <span className="text-[8px] text-amber-400 shrink-0">{Math.floor(p.stats.ultimateCharge || 0)}%</span>
                      </div>
                    )}
                    {/* MP Burn selector */}
                    {p.stats.mp > 0 && (
                      <div className="flex gap-1 items-center">
                        <span className="text-[8px] text-slate-400 shrink-0">MP Burn:</span>
                        {["dmg","crit"].map(bt => (
                          <button key={bt} onClick={() => { setMpBurnMode(mpBurnMode===bt&&mpBurnChar===p.id?null:bt); setMpBurnChar(p.id); }}
                            className={`text-[8px] px-1.5 py-0.5 rounded border transition-colors
                            ${mpBurnMode===bt&&mpBurnChar===p.id ? "bg-orange-700/60 border-orange-400/60 text-orange-200" : "bg-slate-800/40 border-slate-600/40 text-slate-400 hover:border-orange-500/40"}`}>
                            {bt==="dmg" ? "+50%DMG" : "CRIT✓"}
                          </button>
                        ))}
                        {mpBurnMode && mpBurnChar===p.id && <span className="text-[8px] text-orange-400">×2 MP cost</span>}
                      </div>
                    )}
                    {/* Switch button — sempre visibile se c'è bench viva */}
                    {teamBattaglia.slice(2).some(b=>b.stats.hp>0) && (
                      <button onClick={() => { setSwitchMode(switchMode&&switchSourceId===p.id?false:true); setSwitchSourceId(p.id); }}
                        className={`w-full text-[10px] px-2 py-1 rounded border transition-colors
                        ${switchMode&&switchSourceId===p.id ? "bg-blue-800/50 border-blue-400/60 text-blue-200" : "bg-slate-800/40 border-slate-600/40 text-slate-400 hover:border-blue-500/40"}`}>
                        🔄 {isAttivo ? "Switch [uses action]" : "Free Swap ↔"}
                      </button>
                    )}
                    {/* Bench selection panel */}
                    {switchMode && switchSourceId === p.id && (
                      <div className="space-y-1">
                        <div className="text-[9px] text-blue-400">
                          {isAttivo ? "Select who enters (costs your action):" : "Free swap — select bench member:"}
                        </div>
                        {teamBattaglia.slice(2).filter(b=>b.stats.hp>0).map(bench => (
                          <button key={bench.id}
                            onClick={() => eseguiSwitch(p.id, bench.id, isAttivo)}
                            className="w-full text-[10px] px-2 py-1 rounded border border-blue-500/50 bg-blue-900/30 text-blue-200 hover:bg-blue-800/40 flex items-center gap-1.5">
                            <span>{bench.imgEmoji}</span>
                            <span>{bench.nome}</span>
                            <span className="ml-auto text-[8px] opacity-60">{bench.rarità}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="text-xs text-amber-400 font-bold mb-0.5">Choose move:</div>
                    {p.mosse.map((m, mi) => {
                      const burnCost = mpBurnMode && mpBurnChar===p.id ? m.mp * 2 : m.mp;
                      const noMp = burnCost > 0 && p.stats.mp < burnCost;
                      const tipoMeta = {
                        physical:    { label:"PHY",  col:"text-orange-400" },
                        imaginary:   { label:"IMG",  col:"text-purple-400" },
                        primordial:  { label:"PRM",  col:"text-cyan-300"   },
                        heal:        { label:"HEAL", col:"text-green-400"  },
                        buff:        { label:"BUFF", col:"text-yellow-400" },
                        buff_all:    { label:"BUFF+",col:"text-yellow-300" },
                        buff_def:    { label:"DEF+", col:"text-blue-300"   },
                        heal_buff:   { label:"H+B",  col:"text-emerald-300"},
                        debuff:      { label:"DBF",  col:"text-red-400"    },
                        debuff_atk:  { label:"DATK", col:"text-red-400"    },
                        debuff_def:  { label:"DDEF", col:"text-red-500"    },
                        debuff_full: { label:"DBF!",  col:"text-rose-400"  },
                        taunt:       { label:"TUNT", col:"text-amber-500"  },
                        oblige:      { label:"OBL",  col:"text-violet-300" },
                        fortify:     { label:"FORT", col:"text-amber-300"  },
                        special:     { label:"SPC",  col:"text-pink-400"   },
                        shield:      { label:"SHD",  col:"text-sky-300"    },
                        drain_field: { label:"DRN",  col:"text-teal-300"   },
                        null_zone:   { label:"NULL", col:"text-slate-300"  },
                      }[m.tipo] || { label: m.tipo.slice(0,3).toUpperCase(), col:"text-slate-300" };
                      return (
                        <button key={mi}
                          onClick={() => eseguiMossa(p, mi, mpBurnMode&&mpBurnChar===p.id?mpBurnMode:null)}
                          disabled={isProcessing || noMp}
                          className={`w-full text-xs px-2 py-1.5 rounded border text-left transition-all
                            ${noMp ? "bg-slate-800/40 border-slate-700/30 text-slate-600 cursor-not-allowed"
                                   : mpBurnMode&&mpBurnChar===p.id ? "bg-orange-900/30 hover:bg-orange-800/40 border-orange-600/50 hover:border-orange-400/60 text-white cursor-pointer"
                                   : "bg-slate-700/80 hover:bg-amber-900/40 border-slate-600/50 hover:border-amber-500/50 text-white cursor-pointer"}`}>
                          <div className="flex items-center gap-1.5">
                            <span className={`text-[9px] font-bold shrink-0 ${tipoMeta.col}`}>[{tipoMeta.label}]</span>
                            <span className="font-medium text-amber-200 truncate">{m.nome}</span>
                            {burnCost > 0 && <span className={`ml-auto shrink-0 text-[9px] ${noMp ? "text-red-400" : mpBurnMode&&mpBurnChar===p.id ? "text-orange-400" : "text-blue-400"}`}>({burnCost}MP)</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
                {isAttivo && isProcessing && (
                  <div className="mt-2 text-xs text-amber-400 animate-pulse text-center">⚡ Azione...</div>
                )}
              </div>
            );
          })}
        </div>

        {/* LOG CENTER */}
        <div className="flex flex-col">
          <h3 className="text-xs font-bold text-slate-300 mb-1">📜 Log</h3>
          <div ref={logRef} className="flex-1 bg-slate-900/60 rounded-xl border border-slate-700/50 p-2 overflow-y-auto max-h-72 space-y-0.5 text-xs">
            {log.map(entry => (
              <div key={entry.id} className={`leading-relaxed
                ${entry.tipo === "damage" ? "text-red-300" : entry.tipo === "heal" ? "text-emerald-300" : entry.tipo === "special" ? "text-amber-300 font-bold" : entry.tipo === "enemy" ? "text-orange-300" : entry.tipo === "buff" ? "text-blue-300" : entry.tipo === "debuff" ? "text-yellow-300" : entry.tipo === "system" ? "text-purple-300" : "text-slate-300"}`}>
                {entry.msg}
              </div>
            ))}
          </div>
        </div>

        {/* NEMICO RIGHT */}
        <div className="text-center space-y-2">
          {nemicoMulti.length > 0 ? (
            /* ── SIMULTANEA: slot per ogni nemico, click per scegliere bersaglio ── */
            <>
              <h3 className="text-xs font-bold text-red-400 mb-1">
                ⚡ {nemicoMulti.filter(n=>n.hpCorrente>0).length}/{nemicoMulti.length} in campo
              </h3>
              {nemicoMulti.map((nm, idx) => {
                const vivo = nm.hpCorrente > 0;
                const isTarget = targetSelIdx === idx && vivo;
                return (
                  <div key={nm.id + idx}
                    onClick={() => {
                      if (!vivo || isProcessing) return;
                      setTargetSelIdx(idx);
                      const tgt = { ...nm, maxHp: nm.hp, hp: nm.hpCorrente };
                      setNemicoCorrente(tgt); setNemico(tgt);
                      nemicoRef.current = tgt; nemicoHpRef.current = nm.hpCorrente;
                      setNemicoHp(nm.hpCorrente);
                    }}                    className={`rounded-xl border p-2 transition-all
                      ${!vivo
                        ? "opacity-25 grayscale border-slate-700/20 cursor-not-allowed"
                        : isTarget
                          ? "border-red-400 bg-red-900/30 shadow-red-500/40 shadow-md cursor-pointer scale-105"
                          : "border-slate-600/50 bg-slate-800/50 hover:border-red-400/60 cursor-pointer"}`}>
                    {isTarget && <div className="text-[9px] text-red-300 font-bold animate-pulse">🎯 BERSAGLIO</div>}
                    {!vivo  && <div className="text-[9px] text-slate-500 font-bold">💀 KO</div>}
                    <div className="text-2xl">{nm.emoji}</div>
                    <div className="text-[10px] font-bold text-white truncate">{nm.nome}</div>
                    <div className="text-[9px] text-slate-400">{nm.affinità}</div>
                    <div className="text-[9px] text-slate-300">{formatNum(nm.hpCorrente)}/{formatNum(nm.hp)}</div>
                    <HPBar hp={Math.max(0,nm.hpCorrente)} maxHp={nm.hp} />
                  </div>
                );
              })}
              {nemicoCorrente && (
                <div className="text-[9px] text-slate-400 bg-slate-800/40 rounded-lg p-1.5 space-y-0.5">
                  <div className="text-orange-300">⚔️ {formatNum(nemicoCorrente.physAtk)}</div>
                  <div className="text-cyan-300">💫 {formatNum(nemicoCorrente.primAtk)}</div>
                  <div>⚡ {nemicoCorrente.spd}</div>
                </div>
              )}
            </>
          ) : nemicoCorrente ? (
            /* ── SEQUENZIALE / SINGOLO ── */
            <>
              <h3 className="text-xs font-bold text-slate-300 mb-1">
                👹 Nemico{waveMode && waveQueue.length > 0 && (
                  <span className="ml-1 text-purple-400 font-normal">({waveIndex+1}/{waveQueue.length})</span>
                )}
              </h3>
              <div className={`bg-slate-800/60 rounded-xl border p-3
                ${attivoId === "nemico" ? "border-red-400/70 bg-red-900/20" : nemicoCorrente.isBoss ? "border-red-500/50" : "border-slate-700/50"}`}>
                {attivoId === "nemico" && <div className="text-xs text-red-400 font-bold mb-1 animate-pulse">▶ TURNO NEMICO</div>}
                <div className="text-4xl mb-1">{nemicoCorrente.emoji}</div>
                <div className="font-bold text-white text-xs mb-0.5">{nemicoCorrente.nome}</div>
                <div className="text-xs text-slate-400 mb-1">{nemicoCorrente.affinità}{nemicoCorrente.isBoss ? " 👑" : ""}</div>
                <div className="text-xs text-slate-300 mb-1">{formatNum(nemicoHp)}/{formatNum(nemicoCorrente.maxHp)}</div>
                <HPBar hp={nemicoHp} maxHp={nemicoCorrente.maxHp} />
                <div className="mt-1 w-full bg-slate-700/50 rounded-full h-1">
                <div className="h-1 rounded-full bg-cyan-400 transition-all" style={{width:`${Math.max(0,nemicoCorrente.sta||100)}%`}}/>
              </div>
              <div className="text-[9px] text-cyan-400 mt-0.5">STA: {nemicoCorrente.sta||100}%</div>
              {nemicoCorrente._enslaved && <div className="text-[9px] text-violet-400 font-bold animate-pulse">⛓️ ENSLAVED</div>}
              {nemicoCorrente._mentalBreak && <div className="text-[9px] text-rose-400 font-bold">💥 MENTAL BREAK</div>}
              <div className="mt-2 text-xs text-slate-400 space-y-0.5">
                  <div className="text-orange-300">⚔️ {formatNum(nemicoCorrente.physAtk)} <span className="text-purple-300">🔮 {formatNum(nemicoCorrente.imagAtk)}</span></div>
                  <div className="text-cyan-300">💫 {formatNum(nemicoCorrente.primAtk)}</div>
                  <div>⚡ VEL: {nemicoCorrente.spd}</div>
                </div>
              </div>
              {/* Coda nemici rimanenti */}
              {waveMode && waveQueue.length > 1 && waveIndex < waveQueue.length - 1 && (
                <div className="bg-slate-900/60 rounded-lg p-1.5 border border-purple-800/30">
                  <div className="text-[9px] text-purple-400 font-bold mb-1">🌊 In arrivo:</div>
                  {waveQueue.slice(waveIndex + 1).map((id) => {
                    const n = NEMICI_DB.find(e => e.id === id);
                    return n ? (
                      <div key={id} className="flex items-center gap-1 text-[9px] text-slate-400 py-0.5">
                        <span>{n.emoji}</span><span className="truncate">{n.nome}</span>
                        <span className="ml-auto text-slate-600">{n.livello}</span>
                      </div>
                    ) : null;
                  })}
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>

      {/* BENCH PANEL — slot 2-3. Free swap disponibile sempre */}
      {teamBattaglia.slice(2).some(p => p) && (
        <div className="mt-2">
          <div className="text-xs font-bold text-slate-500 mb-1">🪑 Bench — click to swap</div>
          <div className="grid grid-cols-2 gap-2">
            {teamBattaglia.slice(2).map((benchChar, i) => {
              const benchIdx = i + 2;
              if (!benchChar) return null;
              const isKO = benchChar.stats.hp <= 0;
              // Trova active con cui scambiare (entrambi gli slot active vivi)
              const activeAlive = teamBattaglia.slice(0,2).filter(a => a.stats.hp > 0);
              const showSwapMenu = switchMode && switchSourceId === benchChar.id;
              return (
                <div key={benchChar.id} className={`rounded-lg p-2 border transition-all
                  ${isKO ? "border-red-900/20 opacity-30" : showSwapMenu ? "border-blue-400/60 bg-blue-900/20" : "border-slate-700/30 bg-slate-800/30 hover:border-slate-500/50 cursor-pointer"}`}
                  onClick={() => { if (!isKO && activeAlive.length > 0) { setSwitchMode(!showSwapMenu); setSwitchSourceId(showSwapMenu ? null : benchChar.id); } }}>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm opacity-80">{benchChar.imgEmoji}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-[10px] text-slate-400 truncate">{benchChar.nome.split(" ")[0]}</div>
                      <div className="text-[9px] text-slate-500">{formatNum(benchChar.stats.hp)}/{formatNum(benchChar.stats.maxHp)}</div>
                    </div>
                    {isKO
                      ? <span className="text-[9px] text-red-500">KO</span>
                      : <span className="text-[9px] text-blue-400 opacity-70">↔</span>}
                    {benchChar.rarità === "UP" && <span className="text-[8px] text-cyan-400 font-bold ml-0.5">UP</span>}
                  </div>
                  <div className="mt-0.5 w-full bg-slate-700/30 rounded-full h-1">
                    <div className="h-1 rounded-full bg-slate-500/60 transition-all"
                      style={{ width: `${Math.max(0, (benchChar.stats.hp/benchChar.stats.maxHp)*100)}%` }} />
                  </div>
                  {/* Active selection panel */}
                  {showSwapMenu && activeAlive.length > 0 && (
                    <div className="mt-1.5 space-y-1">
                      <div className="text-[9px] text-blue-400">Swap with:</div>
                      {activeAlive.map(activeChar => {
                        const isTurn = attivoId === activeChar.id;
                        return (
                          <button key={activeChar.id}
                            onClick={e => { e.stopPropagation(); eseguiSwitch(activeChar.id, benchChar.id, isTurn); }}
                            className="w-full text-[10px] px-1.5 py-0.5 rounded border border-blue-500/50 bg-blue-900/30 text-blue-200 hover:bg-blue-800/40 flex items-center gap-1">
                            <span>{activeChar.imgEmoji}</span>
                            <span className="truncate">{activeChar.nome.split(" ")[0]}</span>
                            <span className="ml-auto text-[8px] opacity-60">{isTurn ? "→ uses action" : "free"}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================
// GACHA SCREEN
// ============================================================
const GachaScreen = ({ state, dispatch, addToast }) => {
  const [bannerAttivo, setBannerAttivo] = useState("standard");
  const [risultatiPull, setRisultatiPull] = useState([]);
  const [mostraRisultati, setMostraRisultati] = useState(false);
  const [duplicatiGemme, setDuplicatiGemme] = useState(0);

  const CDCD_LIST = ["hyperion","guardial","nemona","xeratius","obsidia"];
  const BANNER_INFO = {
    standard:    { nome: "Banner Standard",   desc: "Pool completo", colore: "blue",   chars: PERSONAGGI_DB.filter(p => p.id !== "pgg_guardial" && !CDCD_LIST.includes(p.id)) },
    speciale:    { nome: "Banner Speciale",    desc: "Tasso SSR aumentato! Featured: Thalirira, Sapphiria", colore: "purple", chars: PERSONAGGI_DB.filter(p => ["thalirira","sapphiria","solitaria","vespera","nina"].includes(p.id) || (p.rarità === "SSR" && !CDCD_LIST.includes(p.id))) },
    morgana:     { nome: "Banner Morgana",     desc: "Pool completo UR + SSR", colore: "amber", chars: PERSONAGGI_DB.filter(p => p.rarità === "UR" || p.rarità === "SSR") },
    primordiale: { nome: "🎊 Banner Anniversario", desc: "FEATURED: Hyperion: Eternal Monarch & Guardial: Perfect Dominatrix! Drop rate doppi — al Pity 1000: 50% ✦UUP | 50% UP. Ogni pull dà +10 Punti Anniversario!", colore: "cyan", chars: PERSONAGGI_DB.filter(p => !CDCD_LIST.includes(p.id) && p.id !== "pgg_guardial") },
  };

  // UP escono SOLO al pity primordiale (1000). Mai prima.
  // UR e SSR escono normalmente anche prima del pity.
  // Al pity UR (100) → garantito 1 UR. Al pity SSR (50) → garantito 1 SSR.
  // calcolaRarità accetta un override del pity locale (per multi-pull)
  const calcolaRarità = (banner, pityOverride) => {
    const b = state.gacha_banner[banner];
    const isPrimordiale = banner === "primordiale";
    const pUR  = pityOverride ? pityOverride.pity_ur  : (b.pity_ur  || 0);
    const pSSR = pityOverride ? pityOverride.pity_ssr : (b.pity_ssr || 0);
    const pSR  = pityOverride ? pityOverride.pity_sr  : (b.pity_sr  || 0);
    const pUP  = pityOverride ? pityOverride.pity_up  : (b.pity_up  || 0);
    // Al pity UP sul banner anniversario/primordiale: 50% UUP, 50% UP
    if (isPrimordiale && pUP >= PITY_UP_PRIMORDIALE - 1) return Math.random() < 0.5 ? "UUP" : "UP";
    // Pity UR (100): garantito UR
    if (pUR >= PITY_UR - 1) return "UR";
    // Pity SSR (50): garantito SSR
    if (pSSR >= PITY_SSR - 1) return "SSR";
    // Pity SR (10): garantito SR
    if (pSR >= PITY_SR - 1) return "SR";
    // Drop casuale — SSR e UR escono normalmente prima del pity
    const r = Math.random() * 100;
    if (isPrimordiale) {
      if (r < 3.0)  return "UR";   // 3% (doppio)
      if (r < 12.0) return "SSR";  // 9%
      if (r < 40.0) return "SR";   // 28%
      if (r < 65.0) return "R";
      return "C";
    }
    if (r < 1.5) return "UR";   // 1.5%
    if (r < 6.0) return "SSR";  // 4.5%
    if (r < 26.0) return "SR";  // 20%
    if (r < 61.0) return "R";   // 35%
    return "C";                 // 39%
  };
  const isCDCDPull = (banner) => {
    if (banner === "morgana") return Math.random() < 0.0005;
    return Math.random() < 0.00001;
  };

  const eseguiPullSingolo = (banner, pityOverride) => {
    const rarità = calcolaRarità(banner, pityOverride);
    // UP pull — 0.01% at UR pity on banner speciale only
    if (rarità === "UUP") {
      // Ultra Ultra Premium: pool solo EM e PD
      const uupPool = PERSONAGGI_DB.filter(p => UUP_IDS.includes(p.id));
      return uupPool[Math.floor(Math.random() * uupPool.length)];
    }
    if (rarità === "UP") {
      // UP normale: pool UP escludendo UUP (i normali CDCD)
      const upPool = PERSONAGGI_DB.filter(p => UP_IDS.includes(p.id) && !UUP_IDS.includes(p.id));
      return upPool.length > 0 ? upPool[Math.floor(Math.random() * upPool.length)] : PERSONAGGI_DB.filter(p=>UP_IDS.includes(p.id))[0];
    }
    // UR normale: pool senza UP/UUP
    const pool = BANNER_INFO[banner].chars.filter(p => p.rarità === rarità && !UP_IDS.includes(p.id) && !UUP_IDS.includes(p.id));
    const fallback = PERSONAGGI_DB.filter(p => p.rarità === "UR" && !UP_IDS.includes(p.id));
    const src = pool.length > 0 ? pool : fallback;
    return src[Math.floor(Math.random() * src.length)];
  };

  const eseguiPull = (quantità) => {
    const costiB = BANNER_COSTI[bannerAttivo] || { singolo: COSTO_PULL, multi: COSTO_MULTI_PULL };
    const costo = quantità === 1 ? costiB.singolo : costiB.multi;
    if (state.gemme < costo) { addToast("Gemme insufficienti!", "error"); return; }
    const numPull = quantità === 1 ? 1 : 10;
    const risultati = [];
    // Pity locale aggiornato pull per pull — evita che tutti vedano lo stesso pity
    const bCur = state.gacha_banner[bannerAttivo] || {};
    const localPity = {
      pity_ur:  bCur.pity_ur  || 0,
      pity_ssr: bCur.pity_ssr || 0,
      pity_sr:  bCur.pity_sr  || 0,
      pity_up:  bCur.pity_up  || 0,
    };
    for (let i = 0; i < numPull; i++) {
      const r = eseguiPullSingolo(bannerAttivo, localPity);
      if (r) {
        risultati.push(r);
        // Aggiorna pity locale dopo ogni pull
        const gotUP  = r.rarità === "UP" || r.rarità === "UUP";
        const gotUR  = r.rarità === "UR" || gotUP;
        const gotSSR = r.rarità === "SSR" || gotUR;
        const gotSR  = r.rarità === "SR"  || gotSSR;
        localPity.pity_up  = gotUP  ? 0 : localPity.pity_up  + 1;
        localPity.pity_ur  = gotUR  ? 0 : localPity.pity_ur  + 1;
        localPity.pity_ssr = gotSSR ? 0 : localPity.pity_ssr + 1;
        localPity.pity_sr  = gotSR  ? 0 : localPity.pity_sr  + 1;
      }
    }
    if (risultati.length === 0) { addToast("Errore pool vuoto!", "error"); return; }
    const hasUP  = risultati.some(r => r.rarità === "UP" || r.rarità === "UUP");
    const hasUR  = risultati.some(r => r.rarità === "UR" || r.rarità === "UP");
    const hasSSR = risultati.some(r => r.rarità === "SSR");
    const idCounts = {};
    risultati.forEach(r => { idCounts[r.id] = (idCounts[r.id] || 0) + 1; });
    let dupBonus = 0;
    risultati.forEach(r => {
      if (state.personaggi.find(p => p.id === r.id)?.ottenuto) dupBonus += 50;
    });
    Object.entries(idCounts).forEach(([id, cnt]) => { if (cnt > 1) dupBonus += (cnt - 1) * 50; });
    setDuplicatiGemme(dupBonus);
    setRisultatiPull(risultati);
    setMostraRisultati(true);
    dispatch({ type: "GACHA_PULL", risultati, banner: bannerAttivo, costo });
    dispatch({ type: "SPEND_GEMME", amount: costo });
    const UP_IDS_CDCD = ["hyperion","guardial","nemona","xeratius","obsidia","hyperion_eternal","guardial_perfect"];
    const cdcdNuoviPull = risultati.filter(r =>
      UP_IDS_CDCD.includes(r.id) && !state.personaggi.find(p => p.id === r.id)?.ottenuto
    );
    if (hasUP)  addToast("🌌 UP OTTENUTO!!! 🌌", "success");
    else if (hasUR)  addToast("✨✨ UR OTTENUTO!! ✨✨", "success");
    else if (hasSSR) addToast("🌟 SSR ottenuto!", "success");
    if (cdcdNuoviPull.length > 0) {
      const hasUUP = cdcdNuoviPull.some(r => r.rarità === "UUP" || UUP_IDS.includes(r.id));
      addToast(hasUUP ? "✦ UUP ANNIVERSARIO! +100.000 💎" : "💫 CDCD NUOVO! +100.000 💎", "success");
    }
    if (dupBonus > 0) addToast("🔁 Duplicati! +" + dupBonus + " 💎", "warning");
  };

  useEffect(() => {
    dispatch({ type: "UPDATE_STAT", key: "banner_visitati", val: 1 });
  }, []);

  if (mostraRisultati) {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-amber-300">✨ Risultati Pull</h2>
        <div className="grid grid-cols-3 md:grid-cols-5 gap-3">
          {risultatiPull.map((char, i) => (
            <div key={i} className={`rounded-xl p-3 text-center border transition-all shadow-lg ${RARITY_GLOW[char.rarità]}`}
              style={{ borderColor: RARITY_COLORS[char.rarità], backgroundColor: `${RARITY_COLORS[char.rarità]}15` }}>
              <div className="text-4xl mb-2">{char.imgEmoji}</div>
              <div className="text-xs font-bold text-white truncate">{char.nome}</div>
              <div className="mt-1"><RarityBadge rarità={char.rarità} /></div>
              <div className="text-xs text-slate-400 mt-0.5">{char.affinità}</div>
              {char.rarità === "UR" && <div className="text-xs text-amber-400 mt-1 animate-pulse">★ NUOVO! ★</div>}
            </div>
          ))}
        </div>
        {duplicatiGemme > 0 && (
          <div className="bg-amber-900/30 border border-amber-600/40 rounded-xl px-4 py-2 text-sm text-amber-300 text-center">
            🔁 Personaggi duplicati convertiti: <span className="font-bold">+{duplicatiGemme} 💎</span>
          </div>
        )}
        <button onClick={() => { setMostraRisultati(false); setDuplicatiGemme(0); }} className="px-6 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-white transition-colors">
          ← Torna ai Banner
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-amber-300">🎲 Gacha</h2>
        <GemmeCounter gemme={state.gemme} />
      </div>

      {/* Banner selector */}
      <div className="flex gap-2">
        {Object.entries(BANNER_INFO).map(([id, b]) => (
          <button key={id} onClick={() => setBannerAttivo(id)}
            className={`flex-1 py-2 px-3 rounded-xl text-sm font-medium transition-all
            ${bannerAttivo === id ? "bg-amber-600 text-white border border-amber-400" : "bg-slate-800 text-slate-300 border border-slate-600 hover:border-slate-400"}`}>
            {b.nome}
          </button>
        ))}
      </div>

      {/* Banner display */}
      <div className={`rounded-2xl border p-6 relative overflow-hidden
        ${bannerAttivo === "standard" ? "border-blue-500/40 bg-blue-900/10" : bannerAttivo === "speciale" ? "border-purple-500/40 bg-purple-900/10" : "border-amber-500/40 bg-amber-900/10"}`}>
        <div className="absolute inset-0 opacity-5 pointer-events-none" style={{ backgroundImage: "radial-gradient(circle at 50% 50%, white, transparent 70%)" }} />
        <h3 className="text-xl font-bold text-white mb-1">{BANNER_INFO[bannerAttivo].nome}</h3>
        <p className="text-slate-400 text-sm mb-4">{BANNER_INFO[bannerAttivo].desc}</p>

        {/* Pity display */}
        <div className="flex flex-wrap gap-2 mb-4 text-xs">
          <div className="bg-slate-900/60 rounded-lg px-3 py-2">
            <span className="text-slate-400">Pity SR:</span>
            <span className="text-purple-400 ml-1 font-bold">{state.gacha_banner[bannerAttivo]?.pity_sr || 0}/{PITY_SR}</span>
          </div>
          <div className="bg-slate-900/60 rounded-lg px-3 py-2">
            <span className="text-slate-400">Pity SSR:</span>
            <span className="text-amber-400 ml-1 font-bold">{state.gacha_banner[bannerAttivo]?.pity_ssr || 0}/{PITY_SSR}</span>
          </div>
          <div className="bg-slate-900/60 rounded-lg px-3 py-2">
            <span className="text-slate-400">Pity UR:</span>
            <span className="text-red-400 ml-1 font-bold">{state.gacha_banner[bannerAttivo]?.pity_ur || 0}/{PITY_UR}</span>
          </div>
          {bannerAttivo === "primordiale" && (
            <div className="bg-cyan-900/40 border border-cyan-500/30 rounded-lg px-3 py-2">
              <span className="text-cyan-400">Pity UP:</span>
              <span className="text-cyan-300 ml-1 font-bold">{state.gacha_banner.primordiale?.pity_up || 0}/{PITY_UP_PRIMORDIALE}</span>
            </div>
          )}
        </div>

        {/* Punti Anniversario — solo nel banner anniversario */}
        {bannerAttivo === "primordiale" && (
          <div className="mb-4 rounded-xl border border-yellow-500/40 bg-yellow-950/30 p-3">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className="text-lg">🎊</span>
                <span className="text-sm font-bold text-yellow-300">Punti Anniversario</span>
              </div>
              <span className="text-lg font-bold text-yellow-200">{(state.punti_anniversario||0).toLocaleString()}<span className="text-xs text-yellow-500 ml-1">/ 10.000</span></span>
            </div>
            <div className="w-full bg-slate-700/50 rounded-full h-2 mb-2">
              <div className="h-2 rounded-full bg-gradient-to-r from-yellow-500 to-yellow-300 transition-all"
                style={{width:`${Math.min(100,((state.punti_anniversario||0)/10000)*100)}%`}} />
            </div>
            <p className="text-[10px] text-yellow-600 mb-2">+10 punti per ogni pull · A 10.000 puoi acquistare un ✦UUP a scelta</p>
            {/* Negozio UUP */}
            {(state.punti_anniversario||0) >= 10000 && (
              <div className="mt-2 border-t border-yellow-700/40 pt-2">
                <p className="text-xs font-bold text-yellow-300 mb-2">✦ NEGOZIO UUP — Scegli il tuo personaggio:</p>
                <div className="flex gap-2">
                  {["hyperion_eternal","guardial_perfect"].map(uid => {
                    const pc = state.personaggi.find(p=>p.id===uid);
                    if (!pc) return null;
                    const giàOttenuto = pc.ottenuto;
                    return (
                      <button key={uid}
                        onClick={() => {
                          if (giàOttenuto) { addToast(`${pc.nome} già ottenuto — ricevi 500💎 bonus!`,"info"); dispatch({type:"UPDATE_STAT",key:"gemme",val:500}); }
                          dispatch({type:"GACHA_PULL", banner:"primordiale", risultati:[pc]});
                          dispatch({type:"UPDATE_STAT",key:"punti_anniversario",val:-10000});
                          addToast(`✦ ${pc.nome} ottenuto dal Negozio Anniversario!`,"success");
                        }}
                        className="flex-1 rounded-lg border border-yellow-500/60 bg-yellow-900/30 hover:bg-yellow-800/40 p-2 text-center transition-all">
                        <div className="text-2xl">{pc.imgEmoji}</div>
                        <div className="text-[10px] font-bold text-yellow-200 truncate">{pc.nome.split(":")[1]?.trim()||pc.nome}</div>
                        <div className="text-[9px] text-yellow-500 mt-0.5">10.000 🎊</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {/* Scritta 50% UUP */}
            <div className="mt-2 flex items-center gap-1.5 bg-yellow-900/20 rounded-lg px-2 py-1">
              <span className="text-yellow-400 font-bold text-xs">✦ 50%</span>
              <span className="text-[10px] text-yellow-300">Al Pity 1000: metà delle volte ottieni un UUP invece di UP</span>
            </div>
          </div>
        )}

        {/* Featured chars */}
        <div className="flex gap-2 mb-6 overflow-x-auto pb-1">
          {BANNER_INFO[bannerAttivo].chars.filter(c => ["UR","SSR"].includes(c.rarità)).slice(0, 6).map(c => (
            <div key={c.id} className="flex-shrink-0 text-center w-16">
              <div className="text-2xl">{c.imgEmoji}</div>
              <div className="text-xs text-slate-300 truncate">{c.nome.split(" ")[0]}</div>
              <RarityBadge rarità={c.rarità} />
            </div>
          ))}
        </div>

        <div className="flex gap-3">
          {(() => {
            const bc = BANNER_COSTI[bannerAttivo] || { singolo: COSTO_PULL, multi: COSTO_MULTI_PULL };
            return (<>
              <button onClick={() => eseguiPull(1)} className="flex-1 py-3 bg-slate-700 hover:bg-slate-600 rounded-xl font-bold text-white border border-slate-500 transition-all hover:scale-105">
                1x Pull <span className="text-amber-400 ml-1">{bc.singolo} 💎</span>
              </button>
              <button onClick={() => eseguiPull(10)} className="flex-1 py-3 bg-gradient-to-r from-amber-700 to-amber-500 hover:from-amber-600 hover:to-amber-400 rounded-xl font-bold text-white transition-all hover:scale-105">
                10x Pull <span className="text-amber-200 ml-1">{bc.multi} 💎</span>
              </button>
            </>);
          })()}
        </div>
      </div>

      {/* Tassi */}
      <div className="bg-slate-800/60 rounded-xl border border-slate-700/50 p-4">
        <h4 className="font-bold text-slate-300 mb-3 text-sm">📊 Tassi di Evocazione</h4>
        {bannerAttivo === "primordiale" ? (
          <div className="space-y-2">
            {[["UP","0.02%✦",RARITY_COLORS.UP],["UR","3.0%",RARITY_COLORS.UR],["SSR","9.0%",RARITY_COLORS.SSR],["SR","28%",RARITY_COLORS.SR],["R","25%",RARITY_COLORS.R],["C","35%",RARITY_COLORS.C]].map(([r,p,col]) => (
              <div key={r} className="flex items-center gap-3">
                <span className="w-8 text-xs font-bold" style={{color:col}}>{r}</span>
                <div className="flex-1 bg-slate-700/50 rounded-full h-2">
                  <div className="h-2 rounded-full" style={{width:p,backgroundColor:col}} />
                </div>
                <span className="text-xs text-cyan-300 font-bold">{p}</span>
              </div>
            ))}
            <p className="text-[10px] text-cyan-400/70 mt-2">✦ Tutti i drop rate sono doppi rispetto al banner Standard. UP (5 CDCD) garantito alla 1000ª estrazione.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {[["UP","0.01%*",RARITY_COLORS.UP],["UR","1.5%",RARITY_COLORS.UR],["SSR","4.5%",RARITY_COLORS.SSR],["SR","20%",RARITY_COLORS.SR],["R","34%",RARITY_COLORS.R],["C","40%",RARITY_COLORS.C]].map(([r,p,col]) => (
              <div key={r} className="flex items-center gap-3">
                <span className="w-8 text-xs font-bold" style={{color:col}}>{r}</span>
                <div className="flex-1 bg-slate-700/50 rounded-full h-2">
                  <div className="h-2 rounded-full" style={{width:p,backgroundColor:col}} />
                </div>
                <span className="text-xs text-slate-400">{p}</span>
              </div>
            ))}
            <p className="text-[10px] text-cyan-400/60 mt-2">* UP (Ultra Premium) — only at Pity UR on Special Banner. 5 CDCD Primordials only.</p>
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================
// COLLEZIONE SCREEN
// ============================================================
const CollezioneScreen = ({ state, dispatch, addToast }) => {
  const [filtroRarità, setFiltroRarità] = useState("ALL");
  const [filtroAffinità, setFiltroAffinità] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCharId, setSelectedCharId] = useState(null);
  // selectedChar sempre aggiornato dallo state (riflette ottenuto/inTeam in tempo reale)
  const selectedChar = selectedCharId ? (state.personaggi.find(p => p.id === selectedCharId) || null) : null;
  const [formaSelezionata, setFormaSelezionata] = useState(null);

  const [soloOttenuti, setSoloOttenuti] = useState(true); // Default: mostra solo ottenuti

  const charsFiltrati = useMemo(() => {
    return state.personaggi
      .filter(p => {
        if (soloOttenuti && !p.ottenuto) return false;
        if (filtroRarità !== "ALL" && p.rarità !== filtroRarità) return false;
        if (filtroAffinità !== "ALL" && p.affinità !== filtroAffinità) return false;
        if (searchQuery && !p.nome.toLowerCase().includes(searchQuery.toLowerCase())) return false;
        return true;
      })
      // Ottenuti prima, poi non ottenuti
      .sort((a, b) => {
        if (a.ottenuto && !b.ottenuto) return -1;
        if (!a.ottenuto && b.ottenuto) return 1;
        // Poi per rarità (UR > SSR > SR > R > C)
        const rOrd = { UR: 5, SSR: 4, SR: 3, R: 2, C: 1 };
        return (rOrd[b.rarità] || 0) - (rOrd[a.rarità] || 0);
      });
  }, [state.personaggi, filtroRarità, filtroAffinità, searchQuery, soloOttenuti]);

  const teamChars = state.team.map(id => state.personaggi.find(p => p.id === id)).filter(Boolean);
  const toggleTeam = (charId) => {
    dispatch({ type: "TOGGLE_TEAM", charId });
  };

  const pgg = state.personaggi.find(p => p.id === "pgg_guardial");
  const missioniLeggendarie = state.missioni.filter(m => m.tipo === "leggendaria");
  const tutteLeggendarie = missioniLeggendarie.every(m => m.completata);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-amber-300">📚 Collezione</h2>
        <span className="text-slate-400 text-sm">{state.personaggi.filter(p => p.ottenuto).length}/{state.personaggi.length}</span>
      </div>

      {/* Team Builder */}
      <div className="bg-slate-800/60 rounded-xl border border-amber-500/30 p-4">
        <h3 className="text-sm font-bold text-amber-300 mb-2">👥 Team (max 4)</h3>
        <div className="grid grid-cols-2 gap-3">
          {/* Active slots */}
          <div>
            <div className="text-xs text-emerald-400 font-bold mb-1">⚔️ Active (slot 1-2)</div>
            <div className="flex gap-2">
              {Array.from({length: 2}, (_, i) => {
                const char = teamChars[i];
                return (
                  <div key={i} className={`flex-1 h-16 rounded-lg border-2 border-dashed flex items-center justify-center text-center
                    ${char ? "border-emerald-500/60 bg-emerald-900/20" : "border-slate-600/50 bg-slate-900/30"}`}>
                    {char ? (
                      <div className="text-center cursor-pointer" onClick={() => toggleTeam(char.id)}>
                        <div className="text-xl">{char.imgEmoji}</div>
                        <div className="text-xs text-slate-300 truncate px-1">{char.nome.split(" ")[0]}</div>
                        {char.rarità === "UP" && <div className="text-[9px] text-cyan-400 font-bold">UP</div>}
                      </div>
                    ) : <span className="text-slate-600 text-lg">+</span>}
                  </div>
                );
              })}
            </div>
          </div>
          {/* Bench slots */}
          <div>
            <div className="text-xs text-slate-400 font-bold mb-1">🪑 Bench (slot 3-4)</div>
            <div className="flex gap-2">
              {Array.from({length: 2}, (_, i) => {
                const char = teamChars[i + 2];
                return (
                  <div key={i+2} className={`flex-1 h-16 rounded-lg border-2 border-dashed flex items-center justify-center text-center
                    ${char ? "border-slate-500/50 bg-slate-800/40" : "border-slate-600/30 bg-slate-900/20"}`}>
                    {char ? (
                      <div className="text-center cursor-pointer opacity-70 hover:opacity-100" onClick={() => toggleTeam(char.id)}>
                        <div className="text-xl">{char.imgEmoji}</div>
                        <div className="text-xs text-slate-400 truncate px-1">{char.nome.split(" ")[0]}</div>
                      </div>
                    ) : <span className="text-slate-700 text-lg">+</span>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className="text-xs text-slate-500 mt-2">Active: can act & be targeted. Bench: protected, switches in on KO or manual swap.</div>
      </div>

      {/* Filtri */}
      <div className="flex flex-wrap gap-2">
        <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Cerca personaggio..."
          className="bg-slate-800/60 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white placeholder-slate-500 flex-1 min-w-32" />
        <button onClick={() => setSoloOttenuti(!soloOttenuti)}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors border
          ${soloOttenuti ? "bg-emerald-700 border-emerald-500 text-emerald-100" : "bg-slate-800 border-slate-600 text-slate-400 hover:border-emerald-500"}`}>
          {soloOttenuti ? "✅ Solo Ottenuti" : "👁 Solo Ottenuti"}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="flex gap-1">
          {["ALL", "C", "R", "SR", "SSR", "UR"].map(r => (
            <button key={r} onClick={() => setFiltroRarità(r)}
              className={`px-2 py-1 rounded text-xs font-bold transition-colors
              ${filtroRarità === r ? "bg-amber-600 text-white" : "bg-slate-800 text-slate-400 border border-slate-600 hover:border-slate-400"}`}>
              {r}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1">
          {["ALL", ...Object.values(AFFINITA).filter((v,i,a)=>a.indexOf(v)===i&&!["Esistenza","Etere"].includes(v))].map(a => (
            <button key={a} onClick={() => setFiltroAffinità(a)}
              className={`px-2 py-1 rounded text-xs transition-colors
              ${filtroAffinità === a ? "bg-slate-600 text-white" : "bg-slate-800 text-slate-400 border border-slate-600 hover:border-slate-400"}`}>
              {a === "ALL" ? "All" : a}
            </button>
          ))}
        </div>
      </div>

      {/* PGG Teaser */}
      {!pgg?.ottenuto && (
        <div className={`rounded-xl border p-4 ${tutteLeggendarie ? "border-amber-500 bg-amber-900/30" : "border-slate-700/50 bg-slate-900/40"}`}>
          <div className="flex items-center gap-3">
            <span className="text-4xl">{tutteLeggendarie ? "🌠" : "❓"}</span>
            <div>
              <div className="font-bold text-amber-300">{tutteLeggendarie ? "Primordial Goddess Guardial" : "??? Entità Misteriosa"}</div>
              <div className="text-xs text-slate-400">
                {tutteLeggendarie ? "✨ Completa la Missione Leggendaria per sbloccarla!" : "Completa le 5 Missioni Leggendarie per rivelare questo personaggio..."}
              </div>
            </div>
          </div>
          {tutteLeggendarie && (
            <button onClick={() => dispatch({ type: "SBLOCCA_PGG" })} className="mt-3 w-full py-2 bg-gradient-to-r from-amber-600 to-amber-400 rounded-lg font-bold text-white hover:opacity-90 transition-opacity">
              ✨ Sblocca Primordial Goddess Guardial ✨
            </button>
          )}
        </div>
      )}

      {/* Griglia personaggi */}
      <p className="text-xs text-slate-500">{charsFiltrati.length} personaggi{charsFiltrati.length > 200 ? " — mostrati i primi 200, usa i filtri per cercare" : ""}</p>
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
        {charsFiltrati.slice(0, 200).map(char => (
          <CharCard key={char.id} char={char} showLock
            selected={selectedCharId === char.id}
            onClick={() => { setSelectedCharId(prev => prev === char.id ? null : char.id); setFormaSelezionata(null); }}
          />
        ))}
      </div>

      {/* Dettaglio personaggio */}
      {selectedChar && (
        <div className="bg-slate-800/80 rounded-2xl border border-slate-600/50 p-5">
          <div className="flex items-start gap-4">
            <div className="text-5xl">{selectedChar.imgEmoji}</div>
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1">
                <h3 className="text-xl font-bold text-white">{selectedChar.nome}</h3>
                <RarityBadge rarità={selectedChar.rarità} />
              </div>
              <div className="text-sm text-slate-400 mb-2">{selectedChar.ruolo} • {selectedChar.affinità}</div>
              <p className="text-sm text-slate-300 mb-3">{selectedChar.lore}</p>

              {/* Carta speciale Guardial:PD / Hyperion:EM */}
              {(selectedChar.id === "guardial_perfect" || selectedChar.id === "hyperion_eternal") && (
                <div className={`rounded-xl p-3 mb-3 border text-center ${selectedChar.id === "guardial_perfect"
                  ? "bg-gradient-to-br from-violet-900/60 to-pink-900/40 border-violet-400/50"
                  : "bg-gradient-to-br from-amber-900/60 to-yellow-900/40 border-amber-400/50"}`}>
                  <div className="text-3xl mb-1">{selectedChar.imgEmoji}</div>
                  <div className={`text-sm font-bold ${selectedChar.id === "guardial_perfect" ? "text-violet-200" : "text-amber-200"}`}>{selectedChar.nome}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{selectedChar.lore?.substring(0,80)}...</div>
                  <div className={`mt-2 inline-block text-[10px] font-bold px-3 py-1 rounded-full ${selectedChar.id === "guardial_perfect" ? "bg-violet-600/50 text-violet-100" : "bg-amber-600/50 text-amber-100"}`}>
                    {selectedChar.id === "guardial_perfect" ? "🛡️ MASSIMA DIFESA • 💜 DPS PRIMORDIALE" : "⚡ DPS DEFINITIVO • 👑 ETERNAL MONARCH"}
                  </div>
                </div>
              )}
              {/* Statistiche */}
              <div className="grid grid-cols-3 gap-2 text-xs mb-3">
                {[["❤️ HP", selectedChar.stats.maxHp], ["⚔️ PhyATK", selectedChar.stats.physAtk], ["🛡️ PhyDEF", selectedChar.stats.physDef], ["🔮 ImaATK", selectedChar.stats.imagAtk], ["🛡️ ImaDEF", selectedChar.stats.imagDef], ["💫 PrimATK", selectedChar.stats.primAtk], ["🛡️ PrimDEF", selectedChar.stats.primDef], ["⚡ VEL", selectedChar.stats.spd], ["🎯 CRIT", `${selectedChar.stats.critRate}%`]].map(([label, val]) => (
                  <div key={label} className="bg-slate-900/50 rounded-lg px-2 py-1">
                    <div className="text-slate-400">{label}</div>
                    <div className="font-bold text-white">{formatNum(val)}</div>
                  </div>
                ))}
              </div>

              {/* Mosse */}
              <div className="space-y-1 mb-3">
                <div className="text-xs font-bold text-amber-300 mb-1">🗡️ Mosse:</div>
                {selectedChar.mosse.map((m, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs bg-slate-900/40 rounded px-2 py-1.5">
                    <div className="shrink-0 flex flex-col items-center gap-0.5 pt-0.5">
                      <span className={`text-[9px] font-bold px-1 rounded ${
                        ["heal","heal_buff","buff_all","buff","buff_def","fortify","oblige"].includes(m.tipo)
                          ? "bg-emerald-900/50 text-emerald-300 border border-emerald-600/30"
                          : ["debuff","debuff_atk","debuff_def","debuff_full"].includes(m.tipo)
                          ? "bg-red-900/50 text-red-300 border border-red-600/30"
                          : ["physical","imaginary","primordial"].includes(m.tipo)
                          ? "bg-orange-900/40 text-orange-300 border border-orange-600/30"
                          : "bg-slate-800 text-slate-400 border border-slate-600/30"
                      }`}>
                        {["prim_atk_double","prim_atk_self_x3","first_nullify","buff_all","buff","buff_def","heal","heal_buff","fortify","oblige","taunt","debuff","debuff_atk","debuff_def","debuff_full"].includes(m.tipo) ? "★ STATO" : m.tipo === "physical" ? "PHYS" : m.tipo === "imaginary" ? "IMG" : m.tipo === "primordial" ? "PRIM" : m.tipo.toUpperCase().slice(0,4)}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className="font-medium text-amber-200">{m.nome}</span>
                      <span className="text-slate-500 mx-1">—</span>
                      <span className="text-slate-400 leading-relaxed">{m.desc}</span>
                    </div>
                    <div className="shrink-0 flex flex-col items-end gap-0.5">
                      {m.moltiplicatore > 0 && <span className="text-red-400 font-mono">×{m.moltiplicatore}</span>}
                      {m.mp > 0 && <span className="text-blue-400">{m.mp}MP</span>}
                      {m.mp === 0 && m.moltiplicatore === 0 && <span className="text-emerald-500 text-[9px]">FREE</span>}
                    </div>
                  </div>
                ))}
              </div>

              {/* Passive & Link Abilities — da EXTENDED_PASSIVES o _extra.passives */}
              {(() => {
                const extPassives = EXTENDED_PASSIVES[selectedChar.id]?.length
                  ? EXTENDED_PASSIVES[selectedChar.id]
                  : (selectedChar._extra?.passives || []);
                const linkAbility = selectedChar._extra?.linkAbility || null;
                const isUP = UP_IDS.includes(selectedChar.id);
                const isPD = selectedChar.id === "guardial_perfect";
                const isEM = selectedChar.id === "hyperion_eternal";
                const isUR = selectedChar.rarità === "UR" || selectedChar.rarità === "UP";
                if (extPassives.length === 0 && !selectedChar.passiva && !linkAbility) return null;
                const allPassives = extPassives.length > 0 ? extPassives : (selectedChar.passiva ? [selectedChar.passiva] : []);
                const linkPassives = allPassives.filter(p => p.trigger === "passive" && p.desc.includes("If "));
                const purePassives = allPassives.filter(p => !(p.trigger === "passive" && p.desc.includes("If ")));
                const triggerColor = { entry:"text-emerald-400", passive:"text-cyan-400", on_hit:"text-orange-400", on_attack:"text-yellow-400", on_kill:"text-red-400", switch_in:"text-sky-400" };
                const triggerLabel = { entry:"ON ENTRY", passive:"PASSIVE", on_hit:"ON HIT", on_attack:"ON ATTACK", on_kill:"ON KILL", switch_in:"ON SWITCH-IN" };
                return (
                  <div className="mb-3 space-y-2">
                    {purePassives.length > 0 && (
                      <div>
                        <div className="text-xs font-bold text-amber-300 mb-1.5 flex items-center gap-2">
                          {isUP ? <span className="text-cyan-400">⬡</span> : <span className="text-amber-400">◆</span>}
                          <span>PASSIVE ABILITIES</span>
                          <span className="ml-auto text-[10px] bg-slate-700 px-1.5 py-0.5 rounded text-slate-300">{purePassives.length} skills</span>
                        </div>
                        <div className="space-y-1.5">
                          {purePassives.map((p, pi) => (
                            <div key={pi} className={`p-2.5 rounded-lg border ${isUP ? "bg-gradient-to-r from-cyan-950/40 to-violet-950/30 border-cyan-500/30" : "bg-gradient-to-r from-amber-950/40 to-purple-950/20 border-amber-500/25"}`}>
                              <div className="flex items-center gap-2 mb-1">
                                <span className="text-sm">{p.icona}</span>
                                <span className={`text-xs font-bold ${isUP ? "text-cyan-200" : "text-amber-200"}`}>{p.nome}</span>
                                <span className={`ml-auto text-[9px] font-bold ${triggerColor[p.trigger] || "text-slate-400"}`}>[{triggerLabel[p.trigger] || p.trigger.toUpperCase()}]</span>
                              </div>
                              <p className="text-xs text-slate-300 leading-relaxed">{p.desc}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {linkPassives.length > 0 && (
                      <div>
                        <div className="text-xs font-bold text-pink-300 mb-1.5 flex items-center gap-2">
                          <span>🔗</span><span>LINK ABILITY</span>
                        </div>
                        <div className="space-y-1.5">
                          {linkPassives.map((lp, li) => (
                            <div key={li} className="p-2.5 rounded-lg border bg-gradient-to-r from-pink-950/40 to-rose-950/20 border-pink-500/30">
                              <div className="flex items-center gap-2 mb-1">
                                <span className="text-sm">{lp.icona}</span>
                                <span className="text-xs font-bold text-pink-200">{lp.nome}</span>
                                <span className="ml-auto text-[9px] font-bold text-pink-400">[LINK]</span>
                              </div>
                              <p className="text-xs text-pink-100/80 leading-relaxed">{lp.desc}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {/* Link Ability da _extra.linkAbility */}
                    {linkAbility && (
                      <div className="mt-2">
                        <div className="text-xs font-bold text-pink-300 mb-1.5 flex items-center gap-2">
                          <span>🔗</span><span>LINK ABILITY</span>
                        </div>
                        <div className="p-3 rounded-xl border bg-gradient-to-r from-pink-950/50 to-violet-950/50 border-pink-500/40">
                          <div className="flex items-center gap-2 mb-1.5">
                            <span className="text-base">{linkAbility.icona}</span>
                            <span className="text-sm font-bold text-pink-200">{linkAbility.nome}</span>
                            <span className="ml-auto text-[9px] font-bold text-pink-400 bg-pink-900/40 px-1.5 py-0.5 rounded">[LINK]</span>
                          </div>
                          <p className="text-xs text-pink-100/80 leading-relaxed">{linkAbility.desc}</p>
                          <p className="text-[10px] text-pink-300/70 mt-2 italic">Partner: {linkAbility.partnerId}</p>
                        </div>
                      </div>
                    )}
                    {/* Legacy fallback: mostra passiva solo se nessuna EXTENDED */}
                    {extPassives.length === 0 && !linkAbility && selectedChar.passiva && (
                      <div className="p-2.5 rounded-lg border bg-amber-950/40 border-amber-500/25">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-sm">{selectedChar.passiva.icona}</span>
                          <span className="text-xs font-bold text-amber-200">{selectedChar.passiva.nome}</span>
                          <span className="ml-auto text-[9px] text-emerald-400">[ENTRY]</span>
                        </div>
                        <p className="text-xs text-slate-300">{selectedChar.passiva.desc}</p>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Forme avanzate */}
              {selectedChar.forme && selectedChar.forme.length > 0 && (
                <div className="space-y-2 mb-3">
                  <div className="text-xs font-bold text-purple-300">🌀 Forme Avanzate:</div>
                  {selectedChar.forme.map(forma => {
                    const sbloccata = state.forme_sbloccate[`${selectedChar.id}_${forma.id}`];
                    return (
                      <div key={forma.id} className={`rounded-lg border p-2 text-xs ${sbloccata ? "border-purple-500/50 bg-purple-900/20" : "border-slate-600/30 bg-slate-900/30"}`}>
                        <div className="flex items-center justify-between">
                          <span className={`font-bold ${sbloccata ? "text-purple-300" : "text-slate-500"}`}>{sbloccata ? forma.nome : "???"}</span>
                          {sbloccata ? <span className="text-emerald-400">✓ Sbloccata</span> : <span className="text-slate-500">🔒 {forma.req}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Azioni */}
              <div className="flex gap-2">
                {selectedChar.ottenuto && (
                  <button onClick={() => toggleTeam(selectedChar.id)}
                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors
                    ${state.team.includes(selectedChar.id) ? "bg-red-700 hover:bg-red-600 text-white" : "bg-emerald-700 hover:bg-emerald-600 text-white"}`}>
                    {state.team.includes(selectedChar.id) ? "Rimuovi dal Team" : "Aggiungi al Team"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================
// MISSIONI SCREEN
// ============================================================
const MissioniScreen = ({ state, dispatch, addToast }) => {
  const [filtroTipo, setFiltroTipo] = useState("tutte");

  const missioniFiltrate = state.missioni.filter(m => filtroTipo === "tutte" || m.tipo === filtroTipo);

  const calcolaProgresso = (missione) => {
    const { tipo, amount, chars } = missione.req;
    if (tipo === "chars_specifici") {
      const count = chars.filter(id => state.personaggi.find(p => p.id === id)?.ottenuto).length;
      return { val: count, max: chars.length };
    }
    const statVal = state[tipo] || 0;
    return { val: Math.min(statVal, amount), max: amount };
  };

  const riscuotiRicompensa = (missione) => {
    if (missione.completata) return;
    const { val, max } = calcolaProgresso(missione);
    if (val < max) { addToast("Missione non ancora completata!", "warning"); return; }
    dispatch({ type: "COMPLETA_MISSIONE", missioneId: missione.id });
    addToast(`+${missione.ricompensa.gemme} 💎 ottenute!`, "success");
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-amber-300">📋 Missioni</h2>
        <span className="text-slate-400 text-sm">{state.missioni.filter(m => m.completata).length}/{state.missioni.length}</span>
      </div>

      <div className="flex gap-2 flex-wrap">
        {["tutte","giornaliera","settimanale","unica","leggendaria"].map(t => (
          <button key={t} onClick={() => setFiltroTipo(t)}
            className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors capitalize
            ${filtroTipo === t ? "bg-amber-600 text-white" : "bg-slate-800 text-slate-400 border border-slate-600"}`}>
            {t}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {missioniFiltrate.map(missione => {
          const { val, max } = calcolaProgresso(missione);
          const completabile = val >= max && !missione.completata;
          const isLeggendaria = missione.tipo === "leggendaria";

          return (
            <div key={missione.id} className={`rounded-xl border p-4 transition-all
              ${missione.completata ? "border-slate-700/30 bg-slate-900/20 opacity-60" :
                isLeggendaria ? "border-amber-500/40 bg-amber-900/10" :
                completabile ? "border-emerald-500/40 bg-emerald-900/10" :
                "border-slate-700/50 bg-slate-800/40"}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className={`text-xs px-1.5 py-0.5 rounded font-bold
                      ${missione.tipo === "giornaliera" ? "bg-blue-800 text-blue-200" :
                        missione.tipo === "settimanale" ? "bg-purple-800 text-purple-200" :
                        missione.tipo === "leggendaria" ? "bg-amber-800 text-amber-200" :
                        "bg-slate-700 text-slate-300"}`}>
                      {missione.tipo.toUpperCase()}
                    </span>
                    <span className={`font-bold ${isLeggendaria ? "text-amber-300" : "text-white"} text-sm`}>{missione.titolo}</span>
                  </div>
                  <p className="text-xs text-slate-400">{missione.desc}</p>
                  <div className="mt-2">
                    <ProgressBar valore={val} max={max} colore={isLeggendaria ? "bg-amber-500" : "bg-emerald-500"} />
                    <div className="flex justify-between text-xs text-slate-400 mt-0.5">
                      <span>{val}/{max}</span>
                      <span className="text-amber-400">+{missione.ricompensa.gemme} 💎</span>
                    </div>
                  </div>
                </div>
                {missione.completata ? (
                  <span className="text-emerald-400 text-sm shrink-0">✓ Completata</span>
                ) : (
                  <button onClick={() => riscuotiRicompensa(missione)} disabled={!completabile}
                    className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors
                    ${completabile ? "bg-emerald-600 hover:bg-emerald-500 text-white" : "bg-slate-700 text-slate-500 cursor-not-allowed"}`}>
                    {completabile ? "Riscuoti" : "In corso"}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ============================================================
// CHAT AI SCREEN
// ============================================================
const ChatAIScreen = ({ state, addToast }) => {
  const [charSelezionato, setCharSelezionato] = useState(null);
  const [messaggi, setMessaggi] = useState([]);
  const [inputMsg, setInputMsg] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const chatRef = useRef(null);

  const charsDisponibili = state.personaggi.filter(p => p.ottenuto && p.rarità !== "C" && p.rarità !== "R");

  const inviaMessaggio = async () => {
    if (!inputMsg.trim() || !charSelezionato || isLoading) return;
    const userMsg = inputMsg.trim();
    setInputMsg("");
    setMessaggi(prev => [...prev, { ruolo: "user", testo: userMsg }]);
    setIsLoading(true);

    const ottenuto = charSelezionato.ottenuto;
    const isCDCD = ["hyperion","guardial","nemona","xeratius","obsidia"].includes(charSelezionato.id);

    const systemPrompt = `Sei ${charSelezionato.nome}, un personaggio dell'universo CDCD - Multiverso degli Increati. 
${charSelezionato.lore}
Personalità: ${charSelezionato.ruolo}. Affinità: ${charSelezionato.affinità}.
${isCDCD && !ottenuto ? "L'utente non ti ha ancora ottenuto. Rispondi con tono distaccato, divino e misterioso, come se l'umano fosse insignificante." : ottenuto ? "L'utente ti ha nel team. Rispondi in modo amichevole ma fedele alla tua personalità." : "Rispondi in modo neutro."}
Rispondi SEMPRE in italiano. Mantieni i nomi delle mosse in inglese. Rispondi in max 3-4 frasi, in carattere.`;

    try {
      const history = messaggi
        .filter(m => m.ruolo === "user" || m.ruolo === "assistant")
        .slice(-6)
        .map(m => ({ role: m.ruolo === "user" ? "user" : "assistant", content: m.testo }));
      const risposta = await geminiGenerateContent({
        systemInstruction: systemPrompt,
        messages: [...history, { role: "user", content: userMsg }],
        maxOutputTokens: 1000,
        temperature: 0.85,
      });
      setMessaggi(prev => [...prev, { ruolo: "assistant", testo: risposta }]);
    } catch (e) {
      setMessaggi(prev => [...prev, { ruolo: "assistant", testo: "Il Multiverso interferisce con la comunicazione..." }]);
    }
    setIsLoading(false);
    setTimeout(() => { if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight; }, 100);
  };

  useEffect(() => {
    if (charSelezionato) setMessaggi([{ ruolo: "system", testo: `Chat con ${charSelezionato.nome} iniziata.` }]);
  }, [charSelezionato]);

  return (
    <div className="space-y-4 h-full flex flex-col">
      <h2 className="text-2xl font-bold text-amber-300">💬 Chat AI</h2>

      {/* Selezione personaggio */}
      <div className="flex gap-2 overflow-x-auto pb-2">
        {charsDisponibili.map(char => (
          <div key={char.id} onClick={() => setCharSelezionato(char)}
            className={`flex-shrink-0 cursor-pointer text-center p-2 rounded-lg border transition-all w-16
            ${charSelezionato?.id === char.id ? "border-amber-400 bg-amber-900/30" : "border-slate-700/50 bg-slate-800/60 hover:border-slate-500"}
`}>
            <div className="text-2xl">{char.imgEmoji}</div>
            <div className="text-xs text-slate-300 truncate">{char.nome.split(" ")[0]}</div>
            <RarityBadge rarità={char.rarità} />
          </div>
        ))}
      </div>

      {charsDisponibili.length === 0 && (
        <div className="text-center py-12 bg-slate-800/40 rounded-2xl border border-slate-700/40">
          <div className="text-5xl mb-3">🔒</div>
          <p className="text-slate-300 font-medium">Nessun personaggio SR+ sbloccato</p>
          <p className="text-slate-500 text-sm mt-1">Ottieni personaggi dal Gacha per sbloccare la Chat AI</p>
        </div>
      )}
      {charSelezionato ? (
        <>
          <div className="flex items-center gap-2 bg-slate-800/60 rounded-xl p-3 border border-slate-700/50">
            <span className="text-3xl">{charSelezionato.imgEmoji}</span>
            <div>
              <div className="font-bold text-white">{charSelezionato.nome}</div>
              <div className="text-xs text-slate-400">{charSelezionato.ruolo} • {charSelezionato.affinità}</div>
            </div>
            {!charSelezionato.ottenuto && <span className="ml-auto text-xs text-red-400 bg-red-900/30 border border-red-800/50 rounded px-2 py-1">Non ottenuto</span>}
          </div>

          <div ref={chatRef} className="flex-1 min-h-48 max-h-72 overflow-y-auto bg-slate-900/60 rounded-xl border border-slate-700/50 p-3 space-y-3">
            {messaggi.map((m, i) => (
              <div key={i} className={`flex ${m.ruolo === "user" ? "justify-end" : "justify-start"}`}>
                {m.ruolo === "system" ? (
                  <div className="text-xs text-slate-500 italic">{m.testo}</div>
                ) : (
                  <div className={`max-w-xs rounded-2xl px-4 py-2 text-sm
                    ${m.ruolo === "user" ? "bg-amber-700/60 text-amber-100" : "bg-slate-700/80 text-slate-200"}`}>
                    {m.testo}
                  </div>
                )}
              </div>
            ))}
            {isLoading && (
              <div className="flex justify-start">
                <div className="bg-slate-700/80 rounded-2xl px-4 py-2 text-sm text-slate-400 animate-pulse">
                  {charSelezionato.nome} sta scrivendo...
                </div>
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <input value={inputMsg} onChange={e => setInputMsg(e.target.value)}
              onKeyDown={e => e.key === "Enter" && inviaMessaggio()}
              placeholder={`Scrivi a ${charSelezionato.nome}...`}
              className="flex-1 bg-slate-800/60 border border-slate-600 rounded-xl px-4 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50" />
            <button onClick={inviaMessaggio} disabled={isLoading || !inputMsg.trim()}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 rounded-xl text-white font-medium transition-colors">
              →
            </button>
          </div>
        </>
      ) : (
        <div className="text-center py-12 text-slate-400">
          <div className="text-5xl mb-3">💬</div>
          <p>Seleziona un personaggio per iniziare la chat</p>
        </div>
      )}
    </div>
  );
};

// ============================================================
// STORY MODE SCREEN — Chat narrativa interattiva
// ============================================================
// Capitoli Storia — ogni capitolo ha: narrazione AI + sequenza battaglie reali
// battaglie: [{nemicoId, intro}] — vengono combattute in ordine prima/dopo la narrazione
// tipo: fascia di difficoltà per UI
// gemme_reward: ricompensa extra al completamento
const CAPITOLI_DB = [
  // ═══════════════ ARCO I — ORIGINI (Cap. 1-10, Normale/Boss) ═══════════════
  { id:1,  tipo:"normale",    gemme_reward:200,
    titolo:"L'Origine del Multiverso",
    desc:"Hyperion e Guardial tessono il primo filo dell'esistenza nel silenzio eterno",
    chars:["hyperion","guardial"],
    battaglie:[
      { nemicoId:"void_soldier",   intro:"Le prime crepe nel vuoto primordiale si animano..." },
      { nemicoId:"chaos_pawn",     intro:"Il caos resiste all'ordine nascente..." },
      { nemicoId:"chaos_beast",    intro:"⚔️ BOSS — La Bestia del Caos emerge dall'abisso!" },
    ],
    sbloccato:()=>true },

  { id:2,  tipo:"normale",    gemme_reward:200,
    titolo:"La Caduta di Nemona",
    desc:"La Regina degli Inferi precipita nell'abisso del Caos",
    chars:["nemona","xeratius"],
    battaglie:[
      { nemicoId:"shadow_imp",     intro:"Demoni minori ostacolano la caduta..." },
      { nemicoId:"shadow_demon",   intro:"Un guardiano degli abissi si fa avanti..." },
      { nemicoId:"inferno_hydra",  intro:"⚔️ BOSS — L'Idra dell'Inferno blocca la strada!" },
    ],
    sbloccato:()=>true },

  { id:3,  tipo:"normale",    gemme_reward:200,
    titolo:"Il Risveglio di Morgana",
    desc:"Una giovane maga scopre il Summon System e il suo destino",
    chars:["morgana"],
    battaglie:[
      { nemicoId:"etere_wisp",     intro:"I fuochi fatui eterici turbano il sonno di Morgana..." },
      { nemicoId:"steel_golem_sm", intro:"Un golem antico si risveglia nel tempio..." },
      { nemicoId:"crystal_guardian",intro:"⚔️ BOSS — Il Guardiano Cristallino protegge il sigillo!" },
    ],
    sbloccato:()=>true },

  { id:4,  tipo:"normale",    gemme_reward:300,
    titolo:"La Sovrana Assoluta",
    desc:"Obsidia riscrive le leggi del Multiverso con mano di ferro",
    chars:["obsidia"],
    battaglie:[
      { nemicoId:"void_stalker",   intro:"Cacciatori del vuoto tentano di opporsi alla Sovrana..." },
      { nemicoId:"iron_sentinel",  intro:"La sentinella di ferro difende il trono..." },
      { nemicoId:"eternal_sphinx", intro:"⚔️ BOSS — La Sfinge Eterna pone il suo enigma finale!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="obsidia")?.ottenuto },

  { id:5,  tipo:"normale",    gemme_reward:300,
    titolo:"Thalirira: La Regina di Solaria",
    desc:"La Sword Queen rivendica il suo trono immortale",
    chars:["thalirira"],
    battaglie:[
      { nemicoId:"etere_hunter",   intro:"Cacciatori eterici invadono Solaria..." },
      { nemicoId:"star_wraith",    intro:"Uno spettro stellare minaccia il castello..." },
      { nemicoId:"void_colossus",  intro:"⚔️ BOSS — Il Colosso del Vuoto assedia le mura di Solaria!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="thalirira")?.ottenuto },

  { id:6,  tipo:"normale",    gemme_reward:400,
    titolo:"L'Ultima Stellarius",
    desc:"Guardial svela la verità sul suo sacrificio e il prezzo dell'immortalità",
    chars:["guardial","vespera"],
    battaglie:[
      { nemicoId:"shadow_demon",   intro:"Le ombre del passato prendono forma..." },
      { nemicoId:"void_stalker",   intro:"Un predatore del vuoto insegue Vespera..." },
      { nemicoId:"chaos_beast",    intro:"⚔️ BOSS — La Bestia del Caos reclama il Sigillo Astrale!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="vespera")?.ottenuto },

  { id:7,  tipo:"normale",    gemme_reward:400,
    titolo:"Cole e Aurora",
    desc:"I figli del caos trovano la propria strada tra luce e distruzione",
    chars:["cole","aurora"],
    battaglie:[
      { nemicoId:"chaos_pawn",     intro:"Pedine del caos ostacolano i due fratelli..." },
      { nemicoId:"shadow_demon",   intro:"Un demone riconosce il sangue di Nemona..." },
      { nemicoId:"chaos_emperor",  intro:"⚔️ BOSS — L'Imperatore del Caos rivendica i figli!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="cole")?.ottenuto },

  { id:8,  tipo:"normale",    gemme_reward:400,
    titolo:"Nina: La Guaritrice Universale",
    desc:"Nina scopre la profondità inesplorata del suo potere",
    chars:["nina"],
    battaglie:[
      { nemicoId:"etere_wisp",     intro:"Fuochi fatui eterici drenano l'energia di Nina..." },
      { nemicoId:"etere_hunter",   intro:"Un cacciatore attacca il campo medico..." },
      { nemicoId:"inferno_hydra",  intro:"⚔️ BOSS — L'Idra dell'Inferno avvelena le sorgenti!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="nina")?.ottenuto },

  { id:9,  tipo:"normale",    gemme_reward:500,
    titolo:"Solitaria e il Confine",
    desc:"Al confine tra luce e oscurità, Solitaria deve scegliere",
    chars:["solitaria","nemona"],
    battaglie:[
      { nemicoId:"void_soldier",   intro:"Soldati del vuoto pattugliano il confine..." },
      { nemicoId:"star_wraith",    intro:"Uno spettro del confine blocca il passaggio..." },
      { nemicoId:"sovereign_wraith",intro:"⚔️ BOSS — Lo Spettro Sovrano custodisce il varco!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="solitaria")?.ottenuto },

  { id:10, tipo:"boss",       gemme_reward:1000,
    titolo:"La Dea Primordiale",
    desc:"???",
    chars:["pgg_guardial"],
    battaglie:[
      { nemicoId:"primordial_golem",intro:"Il Golem Primordiale si erge a guardia del sanctum..." },
      { nemicoId:"etere_leviathan", intro:"Il Leviatano Eterico difende l'accesso alla Dea..." },
      { nemicoId:"chaos_emperor",   intro:"⚔️ BOSS — L'Imperatore del Caos osa sfidare la Dea!" },
    ],
    sbloccato:(s)=>s.pgg_sbloccata },

  // ═══════════════ ARCO II — CONFLITTO (Cap. 11-20, Boss/Epico) ═══════════════
  { id:11, tipo:"boss",       gemme_reward:600,
    titolo:"Il Prezzo della Creazione",
    desc:"Hyperion scopre il costo oscuro del tessere l'esistenza",
    chars:["hyperion","thalirira"],
    battaglie:[
      { nemicoId:"etere_hunter",   intro:"Le conseguenze della creazione prendono vita..." },
      { nemicoId:"void_titan",     intro:"Un titano del vuoto si oppone alla creazione..." },
      { nemicoId:"etere_leviathan",intro:"⚔️ BOSS — Il Leviatano Eterico chiede il prezzo del potere!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="thalirira")?.ottenuto&&s.personaggi.find(p=>p.id==="hyperion")?.ottenuto },

  { id:12, tipo:"boss",       gemme_reward:700,
    titolo:"L'Alleanza Impossibile",
    desc:"Obsidia e Guardial uniscono le forze contro una minaccia cosmica",
    chars:["obsidia","guardial"],
    battaglie:[
      { nemicoId:"void_stalker",   intro:"Avanguardie nemiche testano la nuova alleanza..." },
      { nemicoId:"sovereign_wraith",intro:"Lo Spettro Sovrano nega l'alleanza..." },
      { nemicoId:"void_titan",     intro:"⚔️ BOSS — Il Titano del Vuoto sfida le due sovrane!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="obsidia")?.ottenuto },

  { id:13, tipo:"boss",       gemme_reward:700,
    titolo:"Sangue di Caos",
    desc:"Cole scopre la vera natura del suo potere oscuro ereditato",
    chars:["cole","nemona","xeratius"],
    battaglie:[
      { nemicoId:"shadow_demon",   intro:"Il sangue di Nemona attira i demoni..." },
      { nemicoId:"chaos_emperor",  intro:"L'Imperatore reclama Cole come proprio successore..." },
      { nemicoId:"astral_titan",   intro:"⚔️ BOSS — Il Titano Astrale testa la vera forza di Cole!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="cole")?.ottenuto&&s.battaglie_vinte>=10 },

  { id:14, tipo:"boss",       gemme_reward:800,
    titolo:"La Guaritrice e la Distruzione",
    desc:"Nina affronta Xeratius in un duello di creazione e annientamento",
    chars:["nina","xeratius"],
    battaglie:[
      { nemicoId:"iron_sentinel",  intro:"Sentinelle di ferro separano i due primordiali..." },
      { nemicoId:"void_colossus",  intro:"Il colosso del vuoto incarna la distruzione pura..." },
      { nemicoId:"nemesis_prime",  intro:"⚔️ BOSS — La Nemesi Primordiale emerge dal duello!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="nina")?.ottenuto&&s.personaggi.find(p=>p.id==="xeratius")?.ottenuto },

  { id:15, tipo:"boss",       gemme_reward:900,
    titolo:"Sapphiria: L'Eredità di Hyperion",
    desc:"Sapphiria scopre la verità sul DNA che porta nelle vene",
    chars:["sapphiria","hyperion"],
    battaglie:[
      { nemicoId:"etere_hunter",   intro:"Cacciatori eterici vogliono il DNA di Hyperion..." },
      { nemicoId:"primordial_golem",intro:"Il Golem Primordiale blocca la verità..." },
      { nemicoId:"void_god",       intro:"⚔️ BOSS — Il Dio del Vuoto sfida l'eredità divina!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="sapphiria")?.ottenuto },

  { id:16, tipo:"boss_epico", gemme_reward:1200,
    titolo:"Il Vespro dell'Ultimo Sigillo",
    desc:"Vespera rivela il suo patto segreto con Guardial",
    chars:["vespera","guardial","solitaria"],
    battaglie:[
      { nemicoId:"star_wraith",    intro:"Spettri stellari cercano di spezzare il sigillo..." },
      { nemicoId:"void_titan",     intro:"Un titano del vuoto assedia il luogo del patto..." },
      { nemicoId:"fallen_increato",intro:"⚔️ BOSS EPICO — Un Increato Caduto reclama il Sigillo!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="vespera")?.ottenuto&&s.personaggi.find(p=>p.id==="solitaria")?.ottenuto },

  { id:17, tipo:"boss_epico", gemme_reward:1500,
    titolo:"Morgana e i Cinque Troni",
    desc:"Morgana Rivelata affronta simultaneamente tutti e cinque gli Increati",
    chars:["morgana_rivelata","hyperion","guardial","nemona","xeratius","obsidia"],
    battaglie:[
      { nemicoId:"chaos_sovereign", intro:"Il Sovrano del Caos difende il primo trono..." },
      { nemicoId:"stellar_sovereign",intro:"Il Sovrano Stellare protegge il secondo trono..." },
      { nemicoId:"anti_guardian",   intro:"⚔️ BOSS EPICO — L'Anti-Guardial custodisce il trono finale!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="morgana_rivelata")?.ottenuto&&s.battaglie_vinte>=30 },

  { id:18, tipo:"cdcd",       gemme_reward:5000,
    titolo:"∞ La Fine Che Non Finisce",
    desc:"L'epilogo segreto — solo per chi ha visto tutto",
    chars:["pgg_guardial","morgana_rivelata"],
    battaglie:[
      { nemicoId:"null_emperor",    intro:"L'Imperatore del Nulla apre le porte dell'oblio..." },
      { nemicoId:"anti_guardian",   intro:"L'Anti-Guardial tenta di cancellare la storia..." },
      { nemicoId:"primordial_void", intro:"⚔️ BOSS FINALE — Il Vuoto Primordiale minaccia l'esistenza!" },
    ],
    sbloccato:(s)=>s.pgg_sbloccata&&s.personaggi.find(p=>p.id==="morgana_rivelata")?.ottenuto&&s.battaglie_vinte>=50 },

  // ═══════════════ ARCO III — OMBRE DEL MULTIVERSO (Cap. 19-28, Boss/Élite) ═══════════════
  { id:19, tipo:"normale",    gemme_reward:350,
    titolo:"L'Ombra di Solaria",
    desc:"Un'oscurità sconosciuta minaccia il regno di Thalirira dall'interno",
    chars:["thalirira","solitaria"],
    battaglie:[
      { nemicoId:"shadow_imp",     intro:"Diavoletti d'ombra infiltrano il palazzo reale..." },
      { nemicoId:"hex_knight",     intro:"Un cavaliere maledetto blocca la sala del trono..." },
      { nemicoId:"shadow_queen",   intro:"⚔️ BOSS — La Regina delle Ombre rivendica Solaria!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="thalirira")?.ottenuto&&s.personaggi.find(p=>p.id==="solitaria")?.ottenuto },

  { id:20, tipo:"normale",    gemme_reward:350,
    titolo:"Il Cacciatore Celeste",
    desc:"Vespera insegue un bersaglio misterioso attraverso le stelle",
    chars:["vespera"],
    battaglie:[
      { nemicoId:"etere_moth",     intro:"Falene eteriche ostacolano il percorso..." },
      { nemicoId:"rune_archer",    intro:"Un arciere runico tende un'imboscata stellare..." },
      { nemicoId:"storm_emperor",  intro:"⚔️ BOSS — L'Imperatore della Tempesta blocca i cieli!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="vespera")?.ottenuto },

  { id:21, tipo:"normale",    gemme_reward:400,
    titolo:"Radici di Ferro",
    desc:"Nina deve guarire una terra avvelenata dalle energie di Xeratius",
    chars:["nina","sapphiria"],
    battaglie:[
      { nemicoId:"iron_pup",       intro:"Creature di ferro corrotte attaccano..." },
      { nemicoId:"obsidian_golem_sm",intro:"Un golem ossidiana blocca la fonte del veleno..." },
      { nemicoId:"iron_citadel",   intro:"⚔️ BOSS — La Cittadella di Ferro è il cuore del contagio!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="nina")?.ottenuto&&s.personaggi.find(p=>p.id==="sapphiria")?.ottenuto },

  { id:22, tipo:"boss",       gemme_reward:600,
    titolo:"La Frattura del Caos",
    desc:"Una frattura nel tessuto del Multiverso minaccia di inghiottire tutto",
    chars:["nemona","cole"],
    battaglie:[
      { nemicoId:"chaos_runt",     intro:"Frammenti di caos prendono vita dalla frattura..." },
      { nemicoId:"chaos_knight",   intro:"Un cavaliere del caos emerge dalla crepa..." },
      { nemicoId:"chaos_hydra",    intro:"⚔️ BOSS — L'Idra del Caos dimora nel cuore della frattura!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="nemona")?.ottenuto&&s.battaglie_vinte>=15 },

  { id:23, tipo:"boss",       gemme_reward:700,
    titolo:"Tempesta Eterea",
    desc:"Hyperion deve fronteggiare una tempesta che corrode la realtà stessa",
    chars:["hyperion","kael"],
    battaglie:[
      { nemicoId:"static_orb",     intro:"Orbe statici interrompono il flusso eterico..." },
      { nemicoId:"storm_elemental",intro:"Un elementale della tempesta si scatena..." },
      { nemicoId:"magma_titan",    intro:"⚔️ BOSS — Il Titano di Magma potenziato dalla tempesta attacca!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="hyperion")?.ottenuto&&s.battaglie_vinte>=20 },

  { id:24, tipo:"boss",       gemme_reward:800,
    titolo:"Il Palazzo di Ossidiana",
    desc:"Obsidia scopre un'entità che tenta di usurpare il Trono Nero",
    chars:["obsidia","guardial"],
    battaglie:[
      { nemicoId:"void_sprite",    intro:"Spiriti del vuoto infestano le sale del palazzo..." },
      { nemicoId:"prism_guardian", intro:"Un guardiano prismatico difende il trono usurpato..." },
      { nemicoId:"ancient_golem",  intro:"⚔️ BOSS — Il Golem Antico è stato rianimato dall'usurpatore!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="obsidia")?.ottenuto&&s.battaglie_vinte>=25 },

  { id:25, tipo:"boss",       gemme_reward:900,
    titolo:"Aurora: La Luce che Brucia",
    desc:"Aurora scopre che la sua luce può anche distruggere ciò che ama",
    chars:["aurora","cole","nemona"],
    battaglie:[
      { nemicoId:"dust_wraith",    intro:"Spettri di polvere vengono attratti dalla luce di Aurora..." },
      { nemicoId:"ash_phoenix",    intro:"La Fenice di Cenere sfida la luce con il fuoco..." },
      { nemicoId:"blood_phoenix",  intro:"⚔️ BOSS — La Fenice di Sangue vuole assorbire Aurora!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="aurora")?.ottenuto&&s.battaglie_vinte>=20 },

  { id:26, tipo:"boss",       gemme_reward:1000,
    titolo:"La Memoria dei Perduti",
    desc:"Solitaria affronta i fantasmi del suo passato al confine dell'oblio",
    chars:["solitaria","vespera"],
    battaglie:[
      { nemicoId:"bone_crawler",   intro:"Ricordi d'osso striscianti emergono dal passato..." },
      { nemicoId:"spectral_wolf",  intro:"Il lupo spettrale custodisce i segreti sepolti..." },
      { nemicoId:"frost_wyrm",     intro:"⚔️ BOSS — La Viverna di Ghiaccio congela i ricordi nel tempo!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="solitaria")?.ottenuto&&s.battaglie_vinte>=25 },

  { id:27, tipo:"boss_epico", gemme_reward:1500,
    titolo:"Convergenza Primordiale",
    desc:"I cinque CDCD avvertono una presenza che precede anche loro",
    chars:["hyperion","guardial","nemona","xeratius","obsidia"],
    battaglie:[
      { nemicoId:"void_archon",    intro:"L'Arconte del Vuoto nega la convergenza..." },
      { nemicoId:"stellar_demon",  intro:"Il Demone Stellare attacca la riunione dei Cinque..." },
      { nemicoId:"iron_behemoth",  intro:"⚔️ BOSS EPICO — Il Behemoth di Ferro è il guardiano della soglia!" },
    ],
    sbloccato:(s)=>["hyperion","guardial","nemona","xeratius","obsidia"].every(id=>s.personaggi.find(p=>p.id===id)?.ottenuto)&&s.battaglie_vinte>=40 },

  { id:28, tipo:"boss_epico", gemme_reward:2000,
    titolo:"Il Trono Oltre il Multiverso",
    desc:"Morgana e PGG Guardial raggiungono una dimensione oltre l'esistenza",
    chars:["pgg_guardial","morgana_rivelata"],
    battaglie:[
      { nemicoId:"shadow_emperor", intro:"L'Imperatore delle Ombre blocca il varco dimensionale..." },
      { nemicoId:"ancient_titan",  intro:"Il Titano Antico regna sulla soglia del Trono..." },
      { nemicoId:"obsidia_wrath",  intro:"⚔️ BOSS EPICO — L'Ira di Obsidia nega l'accesso al Trono!" },
    ],
    sbloccato:(s)=>s.pgg_sbloccata&&s.personaggi.find(p=>p.id==="morgana_rivelata")?.ottenuto&&s.battaglie_vinte>=45 },

  // ═══════════════ ARCO IV — ABISSO (Cap. 29-38, Boss Epico/Leggendario) ═══════════════
  { id:29, tipo:"boss_epico", gemme_reward:1800,
    titolo:"L'Abisso Risvegliato",
    desc:"Una forza dormiente nell'abisso del Multiverso apre gli occhi",
    chars:["xeratius","nemona"],
    battaglie:[
      { nemicoId:"chaos_herald",   intro:"L'Araldo del Caos annuncia il risveglio..." },
      { nemicoId:"void_archon",    intro:"L'Arconte del Vuoto emerge dalle profondità..." },
      { nemicoId:"void_archon_prime",intro:"⚔️ BOSS EPICO — L'Arconte Primordiale del Vuoto si rivela!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="xeratius")?.ottenuto&&s.battaglie_vinte>=35 },

  { id:30, tipo:"boss_epico", gemme_reward:2000,
    titolo:"Battaglia per le Stelle",
    desc:"Thalirira e Sapphiria difendono il firmamento da un'invasione cosmica",
    chars:["thalirira","sapphiria"],
    battaglie:[
      { nemicoId:"storm_elemental",intro:"Elementali cosmici invadono il cielo stellare..." },
      { nemicoId:"stellar_demon",  intro:"Un demone stellare comanda l'invasione..." },
      { nemicoId:"stellar_dragon", intro:"⚔️ BOSS EPICO — Il Drago Stellare guida la flotta nemica!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="thalirira")?.ottenuto&&s.personaggi.find(p=>p.id==="sapphiria")?.ottenuto&&s.battaglie_vinte>=35 },

  { id:31, tipo:"boss_epico", gemme_reward:2200,
    titolo:"Il Codice dell'Entropia",
    desc:"Xeratius scopre che la distruzione ha un ordine nascosto",
    chars:["xeratius","obsidia"],
    battaglie:[
      { nemicoId:"rune_hydra",     intro:"L'Idra Runica cerca di codificare l'entropia..." },
      { nemicoId:"ancient_titan",  intro:"Il Titano Antico custodisce il codice segreto..." },
      { nemicoId:"chaos_herald",   intro:"⚔️ BOSS EPICO — L'Araldo del Caos difende il Codice dell'Entropia!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="xeratius")?.ottenuto&&s.personaggi.find(p=>p.id==="obsidia")?.ottenuto&&s.battaglie_vinte>=40 },

  { id:32, tipo:"leggendario", gemme_reward:3000,
    titolo:"La Guerra dei Primordiali",
    desc:"Il conflitto tra Assoluto e Negazione raggiunge il suo apice",
    chars:["hyperion","guardial","nemona","xeratius"],
    battaglie:[
      { nemicoId:"chaos_sovereign",intro:"Il Sovrano del Caos apre le ostilità..." },
      { nemicoId:"void_god",       intro:"Il Dio del Vuoto scende in campo..." },
      { nemicoId:"chaos_god_minor",intro:"⚔️ BOSS LEGGENDARIO — Il Dio Minore del Caos guida le forze della Negazione!" },
    ],
    sbloccato:(s)=>["hyperion","guardial","nemona","xeratius"].every(id=>s.personaggi.find(p=>p.id===id)?.ottenuto)&&s.battaglie_vinte>=50 },

  { id:33, tipo:"leggendario", gemme_reward:3500,
    titolo:"Il Sigillo Spezzato",
    desc:"L'Astral Seal di Vespera si frantuma — le conseguenze sono catastrofiche",
    chars:["vespera","guardial","solitaria"],
    battaglie:[
      { nemicoId:"astral_sovereign",intro:"La rottura del sigillo libera energie astrali..." },
      { nemicoId:"nemesis_prime",   intro:"La Nemesi Primordiale si nutre della frattura..." },
      { nemicoId:"astral_titan",    intro:"⚔️ BOSS LEGGENDARIO — Il Titano Astrale comanda l'energia liberata!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="vespera")?.ottenuto&&s.battaglie_vinte>=50 },

  { id:34, tipo:"leggendario", gemme_reward:4000,
    titolo:"Figli della Rovina",
    desc:"Cole e Aurora scoprono che la loro esistenza è una profezia di distruzione",
    chars:["cole","aurora","nemona","hyperion"],
    battaglie:[
      { nemicoId:"stellar_sovereign",intro:"Il Sovrano Stellare teme la profezia..." },
      { nemicoId:"astral_titan",     intro:"Il Titano Astrale vuole sigillare i due figli..." },
      { nemicoId:"nemona_true_form", intro:"⚔️ BOSS LEGGENDARIO — La Vera Forma di Nemona emerge dalla disperazione!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="cole")?.ottenuto&&s.personaggi.find(p=>p.id==="aurora")?.ottenuto&&s.battaglie_vinte>=55 },

  { id:35, tipo:"leggendario", gemme_reward:4500,
    titolo:"L'Ultima Cura",
    desc:"Nina affronta la malattia che minaccia l'esistenza del Multiverso stesso",
    chars:["nina","pgg_guardial"],
    battaglie:[
      { nemicoId:"rune_dragon",     intro:"Il Drago Runico trasmette il contagio cosmico..." },
      { nemicoId:"primordial_titan",intro:"Il Titano Primordiale è il vettore della malattia..." },
      { nemicoId:"etere_titan",     intro:"⚔️ BOSS LEGGENDARIO — Il Titano Eterico porta l'infezione finale!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="nina")?.ottenuto&&s.pgg_sbloccata&&s.battaglie_vinte>=55 },

  { id:36, tipo:"leggendario", gemme_reward:5000,
    titolo:"Il Trono di Obsidia",
    desc:"La Sovrana Assoluta rivela il vero scopo del suo potere al Multiverso",
    chars:["obsidia"],
    battaglie:[
      { nemicoId:"shadow_sovereign",intro:"Lo Spettro delle Ombre nega il potere di Obsidia..." },
      { nemicoId:"void_archon_prime",intro:"L'Arconte Primordiale sfida la Sovranità..." },
      { nemicoId:"iron_sovereign",  intro:"⚔️ BOSS LEGGENDARIO — Il Sovrano di Ferro è il guardiano del Trono Finale!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="obsidia")?.ottenuto&&s.battaglie_vinte>=60 },

  { id:37, tipo:"leggendario", gemme_reward:5500,
    titolo:"Sapphiria e il DNA Primordiale",
    desc:"Sapphiria risveglia il pieno potere del DNA di Hyperion — a un costo terribile",
    chars:["sapphiria","hyperion","thalirira"],
    battaglie:[
      { nemicoId:"etere_titan",     intro:"Energia eterica incontrollata prende forma..." },
      { nemicoId:"stellar_dragon",  intro:"Il Drago Stellare è attratto dal DNA di Hyperion..." },
      { nemicoId:"corrupted_hyperion",intro:"⚔️ BOSS LEGGENDARIO — Hyperion Corrotto emerge dalla frattura del DNA!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="sapphiria")?.ottenuto&&s.personaggi.find(p=>p.id==="hyperion")?.ottenuto&&s.battaglie_vinte>=60 },

  { id:38, tipo:"leggendario", gemme_reward:6000,
    titolo:"La Frontiera dell'Impossibile",
    desc:"Morgana Rivelata spinge il Summon System oltre ogni limite concepibile",
    chars:["morgana_rivelata"],
    battaglie:[
      { nemicoId:"primordial_titan",intro:"Un titano si oppone all'ascesa di Morgana..." },
      { nemicoId:"void_archon_prime",intro:"L'Arconte Primordiale teme il potere di Morgana..." },
      { nemicoId:"star_devourer",   intro:"⚔️ BOSS LEGGENDARIO — Il Divoratore di Stelle vuole assorbire Morgana!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="morgana_rivelata")?.ottenuto&&s.battaglie_vinte>=65 },

  // ═══════════════ ARCO V — FINE DELL'ESISTENZA (Cap. 39-48, Impossibile/CDCD) ═══════════════
  { id:39, tipo:"impossibile", gemme_reward:8000,
    titolo:"Il Vuoto Comincia a Parlare",
    desc:"Un'entità oltre i cinque Increati si fa sentire per la prima volta",
    chars:["hyperion","guardial","obsidia"],
    battaglie:[
      { nemicoId:"void_overmind",   intro:"La Supermente del Vuoto parla attraverso i nemici..." },
      { nemicoId:"null_emperor",    intro:"L'Imperatore del Nulla porta il suo messaggio..." },
      { nemicoId:"void_sovereign_abs",intro:"⚔️ BOSS IMPOSSIBILE — Il Sovrano Assoluto del Vuoto manifesta la sua voce!" },
    ],
    sbloccato:(s)=>["hyperion","guardial","obsidia"].every(id=>s.personaggi.find(p=>p.id===id)?.ottenuto)&&s.battaglie_vinte>=70 },

  { id:40, tipo:"impossibile", gemme_reward:9000,
    titolo:"Caduta di un Increato",
    desc:"Xeratius sente la sua essenza distruttiva rivolgersi contro se stesso",
    chars:["xeratius","nemona","guardial"],
    battaglie:[
      { nemicoId:"chaos_incarnate", intro:"Il caos incarnato divora l'energia di Xeratius..." },
      { nemicoId:"entropy_god",     intro:"Il Dio dell'Entropia consuma il Primordiale..." },
      { nemicoId:"xeratius_reborn", intro:"⚔️ BOSS IMPOSSIBILE — Xeratius Rinato, corrotto dall'entropia!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="xeratius")?.ottenuto&&s.battaglie_vinte>=70 },

  { id:41, tipo:"impossibile", gemme_reward:10000,
    titolo:"Guardial: L'Ultimo Sacrificio",
    desc:"La Dea Primordiale deve scegliere tra il Multiverso e la propria esistenza",
    chars:["pgg_guardial","thalirira"],
    battaglie:[
      { nemicoId:"stellar_annihilator",intro:"L'Annientatore Stellare mira direttamente a Guardial..." },
      { nemicoId:"primordial_shadow",  intro:"L'Ombra Primordiale vuole cancellare la Dea..." },
      { nemicoId:"inverted_guardial",  intro:"⚔️ BOSS IMPOSSIBILE — Guardial Invertita, il riflesso oscuro della Dea!" },
    ],
    sbloccato:(s)=>s.pgg_sbloccata&&s.battaglie_vinte>=75 },

  { id:42, tipo:"impossibile", gemme_reward:12000,
    titolo:"Il Prezzo dell'Assoluto",
    desc:"Tutto ciò per cui i CDCD hanno combattuto viene messo alla prova finale",
    chars:["hyperion","guardial","nemona","xeratius","obsidia","pgg_guardial"],
    battaglie:[
      { nemicoId:"chaos_absolute",  intro:"Il Caos Assoluto manifesta la sfida finale..." },
      { nemicoId:"rune_apocalypse", intro:"L'Apocalisse Runica si abbatte sui Cinque..." },
      { nemicoId:"absolute_entropy",intro:"⚔️ BOSS IMPOSSIBILE — L'Entropia Assoluta minaccia i Cinque Troni!" },
    ],
    sbloccato:(s)=>["hyperion","guardial","nemona","xeratius","obsidia"].every(id=>s.personaggi.find(p=>p.id===id)?.ottenuto)&&s.pgg_sbloccata&&s.battaglie_vinte>=80 },

  { id:43, tipo:"impossibile", gemme_reward:15000,
    titolo:"La Nascita del Sesto Increato",
    desc:"Morgana trascende il Summon System — qualcosa di inimmaginabile sta per nascere",
    chars:["morgana_rivelata","pgg_guardial","hyperion"],
    battaglie:[
      { nemicoId:"etere_apocalypse",intro:"L'Apocalisse Eterica rifiuta la nascita del Sesto..." },
      { nemicoId:"iron_god",        intro:"Il Dio di Ferro vuole impedire la trascendenza..." },
      { nemicoId:"creation_destroyer",intro:"⚔️ BOSS IMPOSSIBILE — Il Distruttore della Creazione nega il Sesto!" },
    ],
    sbloccato:(s)=>s.pgg_sbloccata&&s.personaggi.find(p=>p.id==="morgana_rivelata")?.ottenuto&&s.battaglie_vinte>=85 },

  { id:44, tipo:"cdcd",       gemme_reward:20000,
    titolo:"Il Giorno in cui il Multiverso Pianse",
    desc:"Una catastrofe senza nome minaccia di cancellare ogni realtà mai esistita",
    chars:["pgg_guardial","morgana_rivelata","hyperion","guardial"],
    battaglie:[
      { nemicoId:"obsidia_wrath",   intro:"Persino l'Ira di Obsidia non basta a fermare la catastrofe..." },
      { nemicoId:"the_first_void",  intro:"⚠️ Il Primo Vuoto emerge dall'al di là dell'esistenza..." },
      { nemicoId:"primordial_end",  intro:"⚔️ BOSS CDCD — La Fine Primordiale inizia il suo canto!" },
    ],
    sbloccato:(s)=>s.pgg_sbloccata&&s.personaggi.find(p=>p.id==="morgana_rivelata")?.ottenuto&&s.battaglie_vinte>=90 },

  { id:45, tipo:"cdcd",       gemme_reward:25000,
    titolo:"Hyperion Contro Se Stesso",
    desc:"Il Primordiale della Creazione deve affrontare la versione di sé che non volle mai essere",
    chars:["hyperion","pgg_guardial"],
    battaglie:[
      { nemicoId:"corrupted_hyperion",intro:"L'ombra della creazione si erge contro Hyperion..." },
      { nemicoId:"star_devourer",     intro:"Il Divoratore di Stelle vuole consumare la creazione stessa..." },
      { nemicoId:"the_first_void",    intro:"⚔️ BOSS CDCD — Il Primo Vuoto è la risposta alla creazione!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="hyperion")?.ottenuto&&s.pgg_sbloccata&&s.battaglie_vinte>=90 },

  { id:46, tipo:"cdcd",       gemme_reward:30000,
    titolo:"L'Ira Finale di Nemona",
    desc:"Nemona scatena un potere che minaccia di inghiottire sia la creazione che la distruzione",
    chars:["nemona","xeratius","cole","aurora"],
    battaglie:[
      { nemicoId:"nemona_true_form", intro:"La Vera Forma di Nemona non si trattiene più..." },
      { nemicoId:"chaos_incarnate",  intro:"Il Caos si incarna nella famiglia stessa..." },
      { nemicoId:"absolute_entropy", intro:"⚔️ BOSS CDCD — L'Entropia Assoluta è il destino della famiglia del Caos!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="nemona")?.ottenuto&&s.battaglie_vinte>=95 },

  { id:47, tipo:"cdcd",       gemme_reward:40000,
    titolo:"Obsidia: La Riscrittura",
    desc:"La Sovrana Assoluta tenta di riscrivere le leggi del Multiverso per salvarlo — o distruggerlo",
    chars:["obsidia","pgg_guardial","morgana_rivelata"],
    battaglie:[
      { nemicoId:"sovereign_null",   intro:"Il Sovrano del Nulla si oppone alla Riscrittura..." },
      { nemicoId:"creation_destroyer",intro:"Il Distruttore della Creazione vuole il vuoto assoluto..." },
      { nemicoId:"primordial_end",    intro:"⚔️ BOSS CDCD — La Fine Primordiale è la conseguenza della Riscrittura!" },
    ],
    sbloccato:(s)=>s.personaggi.find(p=>p.id==="obsidia")?.ottenuto&&s.pgg_sbloccata&&s.battaglie_vinte>=95 },

  { id:48, tipo:"cdcd",       gemme_reward:99999,
    titolo:"∞∞ Oltre la Fine",
    desc:"Il capitolo che non dovrebbe esistere — dopo la fine, cosa rimane?",
    chars:["pgg_guardial","morgana_rivelata","hyperion","guardial","nemona","xeratius","obsidia"],
    battaglie:[
      { nemicoId:"absolute_entropy", intro:"Tutto ciò che è stato inizia a dissolversi..." },
      { nemicoId:"the_first_void",   intro:"Il Primo Vuoto torna a reclamare ciò che gli appartiene..." },
      { nemicoId:"primordial_end",   intro:"⚔️ BOSS ASSOLUTO — La Fine Primordiale. Non c'è altro dopo questo." },
    ],
    sbloccato:(s)=>s.pgg_sbloccata&&s.personaggi.find(p=>p.id==="morgana_rivelata")?.ottenuto&&["hyperion","guardial","nemona","xeratius","obsidia"].every(id=>s.personaggi.find(p=>p.id===id)?.ottenuto)&&s.battaglie_vinte>=100 },
];

const CDCD_LORE = `Universo CDCD — Multiverso degli Increati.
I 5 Increati primordiali sono: Hyperion (Creazione/Etere), Guardial (Dominio/Etere, ultima Stellarius, Dea Primordiale con occhi viola/rosa e tre rombi viola sulla schiena), Nemona (Caos/Vuoto, ex regina degli Inferi), Xeratius (Distruzione/Vuoto), Obsidia (Sovranità Assoluta, ali rosso-scuro, occhi cremisi).
Personaggi rilevanti: Thalirira (figlia immortale di Guardial e Hyperion, Regina di Solaria), Cole e Aurora (figli di Nemona e Hyperion), Nina (comanda tutte le energie eccetto Eterea e Astrale), Sapphiria (porta il DNA di Hyperion), Solitaria (sorella adottiva di Nemona), Vespera (ex amica di Guardial, custode dell'Astral Seal).
Dualità fondamentale: Assoluto (Hyperion+Guardial) vs Negazione (Nemona+Xeratius). Obsidia è neutrale.`;

// Badge colori per tipo capitolo
const TIPO_COLORI = {
  normale:     { bg:"bg-slate-700",   text:"text-slate-200",  label:"⚔️ Normale" },
  boss:        { bg:"bg-orange-800/80",text:"text-orange-200", label:"💀 Boss" },
  boss_epico:  { bg:"bg-purple-800/80",text:"text-purple-200", label:"🔥 Boss Epico" },
  leggendario: { bg:"bg-amber-800/80", text:"text-amber-200",  label:"⭐ Leggendario" },
  impossibile: { bg:"bg-red-900/80",   text:"text-red-200",    label:"💥 Impossibile" },
  cdcd:        { bg:"bg-violet-900/80",text:"text-violet-200", label:"∞ CDCD" },
};

const StoryModeScreen = ({ state, dispatch, addToast }) => {
  // Stato locale (UI only) — la storia reale vive nel global state
  const [inputMsg, setInputMsg]   = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [battagliaPendente, setBattagliaPendente] = useState(null);
  const chatRef = useRef(null);

  // Dati persistiti nel global state
  const messaggi      = state.story_messaggi    || [];
  const iniziata      = state.story_iniziata    || false;
  const freeChatTarget = state.story_free_target || null;

  const setMessaggi = (fn) => {
    const nuovi = typeof fn === "function" ? fn(messaggi) : fn;
    dispatch({ type: "STORY_SAVE", messaggi: nuovi });
  };
  const setInizata = (v) => dispatch({ type: "STORY_SAVE", iniziata: v });
  const setFreeTarget = (v) => dispatch({ type: "STORY_SAVE", freeTarget: v });

  // Scroll automatico
  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [messaggi, isLoading]);

  // ── Cerca nemico per nome ─────────────────────────────────
  const trovaNemico = (nome) => {
    const n = nome.toLowerCase().trim();
    return NEMICI_DB.find(e =>
      e.nome.toLowerCase().includes(n) || n.includes(e.nome.toLowerCase().split(" ")[0].toLowerCase())
    ) || null;
  };

  // ── Rileva "Appare [qualcosa]" ────────────────────────────
  const rilevaBattaglia = (testo) => {
    const match = testo.match(/Appare\s+([^\n.!?,]+)/i);
    if (!match) return null;
    const nomeCreatura = match[1].trim().replace(/["""'']/g, "");
    const nemico = trovaNemico(nomeCreatura);
    return { nomeCreatura, nemicoId: nemico?.id || null, nemico };
  };

  // ── System prompt narratore ───────────────────────────────
  const SYSTEM_STORIA = () => {
    const cdcdOttenuti = state.personaggi.filter(p => ["hyperion","guardial","nemona","xeratius","obsidia"].includes(p.id) && p.ottenuto).map(p=>p.nome).join(", ") || "nessuno";
    return `Sei il Narratore onnisciente del Multiverso degli Increati. Il protagonista è ANTONY, giovane adepto della maga Morgana — il suo discepolo fedele, legato a lei da un patto arcano. Morgana è la sua maestra, guida e Padrona (in senso magico-spirituale). Insieme esplorano il Multiverso cercando di avvicinarsi agli Increati: Guardial (Dominio), Hyperion (Creazione), Nemona (Caos), Xeratius (Distruzione), Obsidia (Sovranità). Increati già incontrati: ${cdcdOttenuti}. REGOLE: scrivi in italiano, tono dark-fantasy epico, massimo 3 paragrafi. Le tecniche di combattimento sono in inglese. Antony agisce sempre CON Morgana al suo fianco. Quando appare un nemico scrivi su riga separata: Appare [NomeNemico]. Termina SEMPRE con tre scelte numerate: [SCELTA_1: azione] [SCELTA_2: azione] [SCELTA_3: azione].`;
  };

  const SYSTEM_PERSONAGGIO = (charId, isPadrona = false) => {
    const char = PERSONAGGI_DB.find(p => p.id === charId);
    if (!char) return "";
    if (isPadrona || charId === "morgana" || charId === "pgg_guardial") {
      return `Sei Morgana, la Padrona di Antony — la sua maestra arcana, guida e protettrice. Con Antony parli in modo caldo ma autorevole, come una mentore che lo chiama semplicemente "mio adepto" o per nome. Sei misteriosa, saggia, potente. In questa chat privata Antony può confidarti pensieri, paure, domande sul Multiverso. Rispondi in italiano, max 3 frasi, tono intimo e arcano. Non menzionare battaglie o gameplay. Se Antony ti chiede del Multiverso o degli Increati, rispondi con frammenti di lore poetici.`;
    }
    return `Sei ${char.nome} (${char.ruolo}) del Multiverso degli Increati. Rispondi in prima persona, in italiano, tono coerente col tuo personaggio, max 2 frasi. Se sfidato a combattere scrivi: "Appare ${char.nome}".`;
  };

  // ── Parse scelte ──────────────────────────────────────────
  const parseRisposta = (testo) => {
    const re = /\[SCELTA_\d+:\s*([^\]]+)\]/g;
    const scelte = [];
    let m;
    while ((m = re.exec(testo)) !== null) scelte.push(m[1].trim());
    const narrazione = testo.replace(/\[SCELTA_\d+:[^\]]+\]/g, "").trim();
    return { narrazione, scelte };
  };

  // ── Chiamata API (Google Gemini) ───────────────────────────
  const chiamaAI = async (systemPrompt, history) => {
    return geminiGenerateContent({
      systemInstruction: systemPrompt,
      messages: history,
      maxOutputTokens: 400,
      temperature: 0.85,
    });
  };

  // ── Avvia storia ──────────────────────────────────────────
  const avviaStoria = async () => {
    dispatch({ type: "STORY_SAVE", iniziata: true });
    dispatch({ type: "UPDATE_STAT", key: "storie_lette", val: 1 });
    setIsLoading(true);
    // Messaggio streaming vuoto iniziale
    dispatch({ type: "STORY_SAVE", messaggi: [{ ruolo: "narratore", testo: "...", scelte: [] }], iniziata: true });
    try {
      const testo = await chiamaAI(
        SYSTEM_STORIA(),
        [{ role: "user", content: "Inizia la storia. Antony si sveglia nell'accademia arcana di Morgana — la sua maestra lo chiama per un'urgenza. Nel cielo compaiono crepe nel tessuto del Multiverso. Scrivi un'apertura epica in prima persona plurale (Antony e Morgana), con la prima minaccia e tre scelte." }]
      );
      const { narrazione, scelte } = parseRisposta(testo);
      const bat = rilevaBattaglia(narrazione);
      if (bat) setBattagliaPendente(bat);
      dispatch({ type: "STORY_SAVE", messaggi: [{ ruolo: "narratore", testo: narrazione, scelte }] });
    } catch(e) {
      const errMsg = e.message || "Errore connessione";
      dispatch({ type: "STORY_SAVE", messaggi: [{ ruolo: "narratore", testo: "Il Multiverso tace... (" + errMsg + ")", scelte: [] }] });
    }
    setIsLoading(false);
  };

  // ── Invia messaggio ───────────────────────────────────────
  const invia = async (testoInput) => {
    if (!testoInput?.trim() || isLoading) return;
    const msg = testoInput.trim();
    setInputMsg("");
    const nuoviMsg = [...messaggi, { ruolo: "player", testo: msg }];
    dispatch({ type: "STORY_SAVE", messaggi: nuoviMsg });
    setIsLoading(true);
    try {
      const history = nuoviMsg.slice(-10).map(m => ({
        role: m.ruolo === "player" ? "user" : "assistant",
        content: m.ruolo !== "player"
          ? (m.testo + (m.scelte?.length ? "\n" + m.scelte.map((s,i) => `[SCELTA_${i+1}: ${s}]`).join("\n") : ""))
          : m.testo
      }));
      const sys = freeChatTarget ? SYSTEM_PERSONAGGIO(freeChatTarget) : SYSTEM_STORIA();
      const ruolo = freeChatTarget ? "personaggio" : "narratore";
      const testo = await chiamaAI(sys, history);
      const { narrazione, scelte } = parseRisposta(testo);
      const bat = rilevaBattaglia(narrazione);
      if (bat) setBattagliaPendente(bat);
      dispatch({ type: "STORY_SAVE", messaggi: [...nuoviMsg, { ruolo, testo: narrazione, scelte, charId: freeChatTarget }] });
    } catch(e) {
      const errMsg = e.message || "Errore connessione";
      dispatch({ type: "STORY_SAVE", messaggi: [...nuoviMsg, { ruolo: "narratore", testo: "Il Multiverso interferisce... (" + errMsg + ")", scelte: [] }]});
    }
    setIsLoading(false);
  };

  // ── Avvia battaglia ───────────────────────────────────────
  const avviaBattagliaStory = () => {
    if (!battagliaPendente) return;
    const fallback = NEMICI_DB.find(e => e.tier === "Comune") || NEMICI_DB[0];
    const nemicoId = battagliaPendente.nemicoId || fallback.id;
    dispatch({ type: "STORY_SET_NEMICO", nemicoId, capId: 0, batIdx: 0 });
    addToast(`⚔️ Battaglia: ${battagliaPendente.nomeCreatura}!`, "warning");
    setBattagliaPendente(null);
    dispatch({ type: "STORY_SAVE", messaggi: [...messaggi, {
      ruolo: "narratore",
      testo: `⚔️ La battaglia ha inizio! Vai alla schermata Battaglia per affrontare ${battagliaPendente.nomeCreatura}.`,
      scelte: []
    }]});
  };

  // ── Personaggi ottenuti per free chat ─────────────────────
  const personaggiOttenuti = state.personaggi
    .filter(p => p.ottenuto && p.id !== "morgana" && p.id !== "pgg_guardial")
    .slice(0, 8);

  // ── Schermata iniziale ────────────────────────────────────
  if (!iniziata) {
    return (
      <div className="flex flex-col items-center justify-center space-y-8 py-8 min-h-96">
        <div className="text-center space-y-3">
          <div className="text-6xl mb-2">📖</div>
          <h2 className="text-3xl font-bold text-amber-300">Il Patto dell'Adepto</h2>
          <p className="text-slate-400 text-sm max-w-sm mx-auto leading-relaxed">
            Sei Antony, adepto della maga Morgana nel Multiverso degli Increati. Al fianco della tua Padrona, esplori un cosmo governato dagli Increati — entità oltre la comprensione umana.
          </p>
        </div>
        <div className="space-y-3 w-full max-w-sm">
          <div className="bg-slate-800/80 border border-amber-500/20 rounded-2xl p-4 text-sm text-slate-300 space-y-2">
            <div className="flex items-center gap-2 text-amber-300 font-bold"><span>🔮</span><span>Antony &amp; Morgana — Adepto &amp; Padrona</span></div>
            <div className="flex flex-wrap gap-1 mt-2">
              <span className="text-xs bg-slate-700 px-2 py-0.5 rounded text-cyan-300">Narrazione AI dinamica</span>
              <span className="text-xs bg-slate-700 px-2 py-0.5 rounded text-pink-300">Chat con i personaggi</span>
              <span className="text-xs bg-slate-700 px-2 py-0.5 rounded text-red-300">Battaglie epiche</span>
            </div>
          </div>
          <button onClick={avviaStoria} disabled={isLoading}
            className="w-full py-4 bg-gradient-to-r from-amber-700 to-amber-500 hover:from-amber-600 hover:to-amber-400 disabled:opacity-60 rounded-2xl font-bold text-white text-lg transition-all hover:scale-105 active:scale-95">
            {isLoading ? "⏳ Il Multiverso si sveglia..." : "✨ Inizia il Patto"}
          </button>
        </div>
      </div>
    );
  }

  // ── Chat ──────────────────────────────────────────────────
  const speakerInfo = freeChatTarget ? PERSONAGGI_DB.find(p => p.id === freeChatTarget) : null;

  return (
    <div className="flex flex-col h-full space-y-3">

      {/* Header */}
      <div className="flex items-center gap-2 bg-slate-800/80 rounded-xl border border-amber-500/30 px-3 py-2">
        <span className="text-xl">📖</span>
        <div className="flex-1 min-w-0">
          <div className="text-xs text-amber-400 font-bold">Il Patto dell'Adepto</div>
          <div className="text-xs text-slate-400">{freeChatTarget ? `${speakerInfo?.nome}` : "Narratore del Multiverso"}</div>
        </div>
        <button onClick={() => dispatch({ type: "STORY_RESET" })}
          className="text-xs text-slate-500 hover:text-white px-2 py-1 border border-slate-700 rounded-lg">↩ Reset</button>
      </div>

      {/* Selettore speaker */}
      <div className="flex gap-1.5 flex-wrap">
        <button onClick={() => setFreeTarget(null)}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors
          ${!freeChatTarget ? "bg-amber-700 border-amber-500 text-white" : "bg-slate-800 border-slate-600 text-slate-400 hover:border-amber-500/50"}`}>
          📜 Narratore
        </button>
        {personaggiOttenuti.map(p => (
          <button key={p.id} onClick={() => setFreeTarget(p.id)}
            title={`Chat con ${p.nome}`}
            className={`px-2 py-1.5 rounded-lg text-xs border transition-colors flex items-center gap-1
            ${freeChatTarget === p.id ? "bg-cyan-900/60 border-cyan-400/60 text-cyan-200" : "bg-slate-800 border-slate-600 text-slate-400 hover:border-slate-400"}`}>
            <span>{p.imgEmoji}</span>
            <span className="hidden sm:inline">{p.nome.split(" ")[0]}</span>
          </button>
        ))}
        {personaggiOttenuti.length === 0 &&
          <span className="text-xs text-slate-600 self-center">Ottieni personaggi per parlare con loro</span>}
      </div>

      {/* Banner battaglia pendente */}
      {battagliaPendente && (
        <div className="bg-red-950/60 border border-red-500/50 rounded-xl p-3 flex items-center gap-3 animate-pulse">
          <span className="text-2xl">{battagliaPendente.nemico?.emoji || "⚔️"}</span>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-bold text-red-200">{battagliaPendente.nomeCreatura} è apparso!</div>
            <div className="text-xs text-red-400/80">
              {battagliaPendente.nemico
                ? `${battagliaPendente.nemico.livello} • HP ${battagliaPendente.nemico.hp.toLocaleString()}`
                : "Entità sconosciuta"}
            </div>
          </div>
          <button onClick={avviaBattagliaStory}
            className="px-4 py-2 bg-red-600 hover:bg-red-500 active:scale-95 rounded-xl text-white font-bold text-sm transition-all shrink-0">
            ⚔️ Combatti!
          </button>
        </div>
      )}

      {/* Chat messages */}
      <div ref={chatRef} className="flex-1 min-h-48 max-h-96 overflow-y-auto space-y-3 pr-1">
        {isLoading && messaggi.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-3 py-12">
            <div className="text-4xl animate-spin">📖</div>
            <div className="text-amber-300 font-bold animate-pulse">Il Narratore tesse la storia...</div>
          </div>
        )}
        {messaggi.map((m, i) => {
          const isLast = i === messaggi.length - 1;
          const charInfo = m.charId ? PERSONAGGI_DB.find(p => p.id === m.charId) : null;
          if (m.ruolo === "player") return (
            <div key={i} className="flex justify-end">
              <div className="max-w-xs bg-amber-800/60 border border-amber-600/30 rounded-2xl rounded-tr-sm px-4 py-3">
                <p className="text-amber-100 text-sm">{m.testo}</p>
              </div>
            </div>
          );
          const isChar = m.ruolo === "personaggio";
          return (
            <div key={i} className="flex justify-start">
              <div className="max-w-full w-full space-y-2">
                <div className={`rounded-2xl rounded-tl-sm px-4 py-3 border ${isChar ? "bg-cyan-900/30 border-cyan-500/25" : "bg-slate-800/90 border-amber-500/20"}`}>
                  <div className={`text-xs font-bold mb-1.5 flex items-center gap-1.5 ${isChar ? "text-cyan-400/80" : "text-amber-400/70"}`}>
                    <span>{isChar ? (charInfo?.imgEmoji || "💬") : "📜"}</span>
                    <span>{isChar ? (charInfo?.nome || "Personaggio") : "THE NARRATOR"}</span>
                  </div>
                  <p className={`text-sm leading-relaxed whitespace-pre-wrap ${isChar ? "text-cyan-100" : "text-slate-200"}`}>{m.testo}</p>
                </div>
                {m.scelte?.length > 0 && isLast && !isLoading && (
                  <div className="space-y-1.5">
                    {m.scelte.map((s, si) => (
                      <button key={si} onClick={() => invia(s)}
                        className={`w-full text-left px-4 py-2.5 rounded-xl text-sm transition-all flex items-center gap-2 border
                        ${isChar ? "bg-cyan-900/20 border-cyan-600/30 hover:border-cyan-400/60 text-cyan-200"
                                 : "bg-slate-900/70 border-amber-600/30 hover:border-amber-400/60 hover:bg-amber-900/20 text-amber-200"}`}>
                        <span className={`font-bold shrink-0 ${isChar ? "text-cyan-500" : "text-amber-500"}`}>{["▶","◆","✦"][si]}</span>
                        <span>{s}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {isLoading && messaggi.length > 0 && (
          <div className="flex justify-start">
            <div className="bg-slate-800/90 border border-amber-500/20 rounded-2xl px-4 py-3 w-full">
              <div className={`text-xs font-bold mb-1.5 flex items-center gap-1 ${freeChatTarget ? "text-cyan-400/80" : "text-amber-400/70"}`}>
                {freeChatTarget
                  ? <><span>{PERSONAGGI_DB.find(p=>p.id===freeChatTarget)?.imgEmoji}</span><span>{PERSONAGGI_DB.find(p=>p.id===freeChatTarget)?.nome}</span></>
                  : <><span>📜</span><span>THE NARRATOR</span></>}
              </div>
              <div className="flex gap-1">
                {[0,1,2].map(i => <div key={i} className="w-2 h-2 bg-amber-400/60 rounded-full animate-bounce" style={{animationDelay:`${i*0.15}s`}} />)}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Input */}
      <div className="flex gap-2">
        <input value={inputMsg} onChange={e => setInputMsg(e.target.value)}
          onKeyDown={e => e.key === "Enter" && !e.shiftKey && invia(inputMsg)}
          placeholder={freeChatTarget ? `Parla con ${speakerInfo?.nome || "il personaggio"}...` : "Parla col narratore, esplora, agisci..."}
          className="flex-1 bg-slate-800/60 border border-slate-600 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50" />
        <button onClick={() => invia(inputMsg)} disabled={isLoading || !inputMsg.trim()}
          className="px-4 py-2.5 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 rounded-xl text-white font-bold transition-colors">
          →
        </button>
      </div>
    </div>
  );
};

// ============================================================
// FORME AVANZATE SCREEN
// ============================================================
const FormeScreen = ({ state, dispatch }) => {
  const cdcdConForme = state.personaggi.filter(p => p.forme && p.forme.length > 0);

  return (
    <div className="space-y-4">
      <h2 className="text-2xl font-bold text-amber-300">🌀 Forme Avanzate</h2>
      <p className="text-slate-400 text-sm">Sblocca le trasformazioni speciali dei CDCD completando obiettivi specifici.</p>
      <div className="space-y-4">
        {cdcdConForme.map(char => (
          <div key={char.id} className="bg-slate-800/60 rounded-2xl border border-slate-700/50 p-4">
            <div className="flex items-center gap-3 mb-3">
              <span className="text-3xl">{char.imgEmoji}</span>
              <div>
                <div className="font-bold text-white">{char.nome}</div>
                <div className="text-xs text-slate-400">{char.forme.length} forme disponibili</div>
              </div>
              {!char.ottenuto && <span className="ml-auto text-xs text-red-400 bg-red-900/30 border border-red-800/50 rounded px-2 py-1">Non ottenuto</span>}
            </div>
            <div className="space-y-2">
              {char.forme.map(forma => {
                const key = `${char.id}_${forma.id}`;
                const sbloccata = state.forme_sbloccate[key];
                return (
                  <div key={forma.id} className={`rounded-xl border p-3 ${sbloccata ? "border-purple-500/40 bg-purple-900/20" : "border-slate-600/30 bg-slate-900/30"}`}>
                    <div className="flex items-center justify-between mb-2">
                      <span className={`font-bold text-sm ${sbloccata ? "text-purple-300" : "text-slate-400"}`}>
                        {sbloccata ? forma.nome : "??? Forma Sconosciuta"}
                      </span>
                      {sbloccata ? (
                        <button onClick={() => dispatch({ type: "ATTIVA_FORMA", charId: char.id, formaId: forma.id })}
                          className="text-xs px-3 py-1 bg-purple-700 hover:bg-purple-600 rounded-lg text-white transition-colors">
                          Trasforma
                        </button>
                      ) : (
                        <div className="text-right">
                          <span className="text-xs text-slate-500 block">🔒 {forma.req}</span>
                          {(() => {
                            const missioneForma = state.missioni.find(m => m.id === `forma_${char.id}_${forma.id}`);
                            if (!missioneForma) return null;
                            const pct = Math.min(100, Math.round((missioneForma.progresso / missioneForma.req.amount) * 100));
                            return (
                              <div className="mt-1">
                                <div className="flex items-center gap-1">
                                  <div className="flex-1 bg-slate-700 rounded-full h-1.5">
                                    <div className="bg-purple-500 h-1.5 rounded-full transition-all" style={{ width: pct + "%" }} />
                                  </div>
                                  <span className="text-[10px] text-slate-400">{missioneForma.progresso}/{missioneForma.req.amount}</span>
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                    {sbloccata && forma.stats && (
                      <div className="mt-2">
                        <div className="text-xs font-bold text-red-400 mb-1 flex items-center gap-1">
                          <span>⚠️</span><span>STATISTICHE BROKEN</span>
                        </div>
                        <div className="grid grid-cols-3 gap-1 text-xs">
                          {[["HP", formatNum(forma.stats.maxHp||forma.stats.hp)],["PhysATK",formatNum(forma.stats.physAtk)],["PrimATK",formatNum(forma.stats.primAtk)],["PhysDEF",formatNum(forma.stats.physDef)],["PrimDEF",formatNum(forma.stats.primDef)],["CRIT",`${forma.stats.critRate}%`]].map(([l,v])=>(
                            <div key={l} className="bg-red-950/60 border border-red-500/40 rounded px-1 py-0.5 text-center">
                              <div className="text-red-300/60 text-xs">{l}</div>
                              <div className="text-red-200 font-bold">{v}</div>
                            </div>
                          ))}
                        </div>
                        <div className="text-xs text-slate-500 mt-1 italic">Questa forma trascende i limiti normali del Multiverso</div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// ============================================================
// SAVE MENU
// ============================================================
const SaveMenu = ({ state, dispatch, addToast, onClose }) => {
  const salvaManualeLS = () => {
    try {
      localStorage.setItem("cdcd_save", JSON.stringify(state));
      addToast("💾 Partita salvata!", "success");
      dispatch({ type: "UPDATE_STAT", key: "salvataggi_manuali", val: 1 });
    } catch(e) {
      addToast("Errore nel salvataggio", "error");
    }
  };

  const esportaPartita = () => {
    const dataStr = JSON.stringify(state, null, 2);
    const blob = new Blob([dataStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `CDCD_save_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addToast("Partita esportata!", "success");
    dispatch({ type: "UPDATE_STAT", key: "salvataggi_manuali", val: 1 });
  };

  const importaPartita = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data = JSON.parse(ev.target.result);
          dispatch({ type: "IMPORT_STATE", state: data });
          addToast("Partita importata con successo!", "success");
          onClose();
        } catch {
          addToast("File non valido!", "error");
        }
      };
      reader.readAsText(file);
    };
    input.click();
  };

  const resetPartita = () => {
    if (window.confirm("Sei sicuro di voler azzerare la partita? Questa azione è irreversibile!")) {
      dispatch({ type: "RESET_STATE" });
      addToast("Partita azzerata.", "warning");
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4">
      <div className="bg-slate-900 rounded-2xl border border-slate-700 p-6 max-w-sm w-full space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xl font-bold text-amber-300">💾 Gestione Salvataggio</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xl">✕</button>
        </div>
        <div className="space-y-2">
          <div className="bg-slate-800/60 rounded-xl p-3 text-sm">
            <div className="text-slate-300 font-medium mb-1">Statistiche Partita</div>
            <div className="text-xs text-slate-400 space-y-0.5">
              <div>💎 Gemme: {state.gemme.toLocaleString()}</div>
              <div>👥 Personaggi: {state.personaggi.filter(p=>p.ottenuto).length}/{state.personaggi.length}</div>
              <div>⚔️ Battaglie vinte: {state.battaglie_vinte}</div>
              <div>🎲 Pull totali: {state.pull_totali}</div>
            </div>
          </div>
          <button onClick={salvaManualeLS}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 rounded-xl font-bold text-white border border-emerald-400/40 transition-all hover:scale-105">
            💾 Salva Partita
          </button>
          <button onClick={esportaPartita} className="w-full py-3 bg-slate-700 hover:bg-slate-600 rounded-xl font-medium text-slate-200 transition-colors">
            📤 Esporta .json
          </button>
          <button onClick={importaPartita} className="w-full py-3 bg-slate-700 hover:bg-slate-600 rounded-xl font-medium text-slate-200 transition-colors">
            📥 Importa .json
          </button>
          <button onClick={() => {
            if(window.confirm("Questo sincronizzerà il database personaggi mantenendo gemme e statistiche. Continuare?")) {
              // Sincronizza: usa mosse/stats fresche dal DB, preserva progressione
              const savedMap2 = {};
              state.personaggi.forEach(p => { savedMap2[p.id] = p; });
              const syncedPersonaggi = PERSONAGGI_DB.map(dbChar => {
                const sv = savedMap2[dbChar.id];
                if (!sv) return { ...dbChar };
                return {
                  ...dbChar,
                  ottenuto:    sv.ottenuto    ?? false,
                  livello:     sv.livello     ?? 1,
                  stelle:      sv.stelle      ?? 1,
                  formaAttiva: sv.formaAttiva ?? null,
                };
              });
              dispatch({ type: "IMPORT_STATE", state: { ...state, personaggi: syncedPersonaggi } });
              addToast("✅ Database sincronizzato!", "success");
            }
          }} className="w-full py-2 bg-blue-900 hover:bg-blue-800 rounded-xl font-medium text-blue-200 border border-blue-700 transition-colors text-sm">
            🔄 Sincronizza Database
          </button>
          <button onClick={resetPartita} className="w-full py-3 bg-red-900 hover:bg-red-800 rounded-xl font-bold text-red-200 border border-red-700 transition-colors">
            🗑️ Azzera Partita
          </button>
        </div>
        <p className="text-xs text-slate-500 text-center">Auto-salvataggio attivo ogni 2 secondi</p>
      </div>
    </div>
  );
};

// ============================================================
// REDUCER
// ============================================================
const reducer = (state, action) => {
  switch (action.type) {
    case "SPEND_GEMME":
      return { ...state, gemme: Math.max(0, state.gemme - action.amount) };

    case "ADD_GEMME":
      return { ...state, gemme: state.gemme + action.amount };

    case "GACHA_PULL": {
      let gemmeBonus = 0;
      const nuoviPersonaggi = state.personaggi.map(p => {
        const pulled = action.risultati.find(r => r.id === p.id);
        if (pulled) {
          const dupBonus = p.ottenuto ? (pulled.rarità === "UUP" ? 1000 : pulled.rarità === "UP" ? 500 : pulled.rarità === "UR" ? 200 : 50) : 0;
          gemmeBonus += dupBonus;
          return { ...p, ottenuto: true };
        }
        return p;
      });
      // Conta duplicati multipli nello stesso pull
      const idCounts = {};
      action.risultati.forEach(r => { idCounts[r.id] = (idCounts[r.id] || 0) + 1; });
      Object.entries(idCounts).forEach(([id, count]) => {
        if (count > 1) gemmeBonus += (count - 1) * 50;
      });
      const ssrCount = action.risultati.filter(r => r.rarità === "SSR" || r.rarità === "UR").length;
      const urCount = action.risultati.filter(r => r.rarità === "UR").length;
      const cdcdCount = action.risultati.filter(r => ["hyperion","guardial","nemona","xeratius","obsidia"].includes(r.id)).length;
      const etereUrCount = action.risultati.filter(r => r.rarità === "UR" && r.affinità === AFFINITA.ETERE).length;
      const bOld = state.gacha_banner[action.banner] || {};
      const gotUP  = action.risultati.some(r => r.rarità === "UP" || r.rarità === "UUP");
      const gotUR  = action.risultati.some(r => r.rarità === "UR");
      const gotSSR = action.risultati.some(r => r.rarità === "SSR" || r.rarità === "UR");
      const gotSR  = action.risultati.some(r => r.rarità === "SR"  || r.rarità === "SSR" || r.rarità === "UR");
      const n = action.risultati.length;
      const newBannerEntry = {
        // pity_ur: si resetta su UR o UP; NON su SSR
        pity_ur:  (gotUR || gotUP) ? 0 : (bOld.pity_ur  || 0) + n,
        // pity_ssr: si resetta su SSR o UR o UP; NON si azzera su UR per pity_ssr
        pity_ssr: gotSSR ? 0 : (bOld.pity_ssr || 0) + n,
        // pity_sr: si resetta su SR o superiori
        pity_sr:  gotSR  ? 0 : (bOld.pity_sr  || 0) + n,
        // pity_up: si resetta SOLO su UP, mai su UR
        pity_up:  gotUP  ? 0 : (bOld.pity_up  || 0) + n, // reset su UP e UUP
      };
      const newBanner = {
        ...state.gacha_banner,
        [action.banner]: newBannerEntry,
      };
      // Bonus 100.000 gemme se esce un CDCD nuovo (non già ottenuto) tramite pity UP
      const UP_IDS_CDCD = ["hyperion","guardial","nemona","xeratius","obsidia","hyperion_eternal","guardial_perfect"];
      const cdcdNuovi = action.risultati.filter(r =>
        UP_IDS_CDCD.includes(r.id) && !state.personaggi.find(p => p.id === r.id)?.ottenuto
      );
      const bonusCDCDNuovi = cdcdNuovi.length * 100000;
      // Punti Anniversario: +10 per ogni pull sul banner primordiale
      const puntiAnni = action.banner === "primordiale" ? action.risultati.length * 10 : 0;
      return {
        ...state,
        personaggi: nuoviPersonaggi,
        pull_totali: state.pull_totali + action.risultati.length,
        ssr_ottenuti: state.ssr_ottenuti + ssrCount,
        ur_ottenuti: state.ur_ottenuti + urCount,
        cdcd_ottenuti: state.cdcd_ottenuti + cdcdCount,
        ur_etere: state.ur_etere + etereUrCount,
        personaggi_ottenuti: nuoviPersonaggi.filter(p => p.ottenuto).length,
        gacha_banner: newBanner,
        gemme: state.gemme + gemmeBonus + bonusCDCDNuovi,
        gemme_bonus_duplicati: (state.gemme_bonus_duplicati || 0) + gemmeBonus,
        punti_anniversario: (state.punti_anniversario || 0) + puntiAnni,
      };
    }

    case "BATTLE_WIN": {
      // Story chapter avanza sconfiggendo Boss non-CDCD
      const newChapter = action.isBoss && !action.isCDCDLevel
        ? Math.min((state.story_chapter||1)+1, 50)
        : (state.story_chapter||1);
      const nuoviMateriali = { ...state.materiali };
      Object.entries(action.dropMateriali || {}).forEach(([mat, qty]) => {
        nuoviMateriali[mat] = (nuoviMateriali[mat] || 0) + qty;
      });
      const nuovaCharExp = { ...state.char_exp };
      (action.teamIds || []).forEach(id => {
        nuovaCharExp[id] = (nuovaCharExp[id] || 0) + (action.expDrop || 0);
      });
      // Traccia vittorie e boss per ogni char nel team — serve per sblocco forme
      const nuovoVittorie = { ...state.vittorie_con_char };
      const nuovoBoss = { ...state.boss_con_char };
      (action.teamIds || []).forEach(id => {
        nuovoVittorie[id] = (nuovoVittorie[id] || 0) + 1;
        if (action.isBoss) nuovoBoss[id] = (nuovoBoss[id] || 0) + 1;
      });
      // Verifica sblocco forme — controlla ogni missione forma
      const nuoveForme = { ...state.forme_sbloccate };
      const nuoveMissioni = state.missioni.map(m => {
        if (m.completata) return m;
        if (m.req.tipo === "vittorie_con_char") {
          const cnt = nuovoVittorie[m.req.charId] || 0;
          const prog = Math.min(cnt, m.req.amount);
          if (cnt >= m.req.amount) {
            // sblocca la forma corrispondente
            const [, charId, formaId] = m.id.match(/forma_(\w+)_(\w+)/) || [];
            if (charId && formaId) nuoveForme[`${charId}_${formaId}`] = true;
            return { ...m, progresso: prog, completata: true };
          }
          return { ...m, progresso: prog };
        }
        if (m.req.tipo === "boss_con_char") {
          const cnt = nuovoBoss[m.req.charId] || 0;
          const prog = Math.min(cnt, m.req.amount);
          if (cnt >= m.req.amount) {
            const [, charId, formaId] = m.id.match(/forma_(\w+)_(\w+)/) || [];
            if (charId && formaId) nuoveForme[`${charId}_${formaId}`] = true;
            return { ...m, progresso: prog, completata: true };
          }
          return { ...m, progresso: prog };
        }
        return m;
      });
      return {
        ...state,
        battaglie_vinte: state.battaglie_vinte + 1,
        battaglie_giocate: state.battaglie_giocate + 1,
        boss_sconfitti: action.isBoss ? state.boss_sconfitti + 1 : state.boss_sconfitti,
        vittorie_perfette: action.teamVivo ? state.vittorie_perfette + 1 : state.vittorie_perfette,
        gemme: state.gemme + (action.loot || 50),
        materiali: nuoviMateriali,
        char_exp: nuovaCharExp,
        vittorie_con_char: nuovoVittorie,
        boss_con_char: nuovoBoss,
        forme_sbloccate: nuoveForme,
        missioni: nuoveMissioni,
        story_chapter: newChapter,
      };
    }

    case "BATTLE_LOSE":
      return { ...state, battaglie_giocate: state.battaglie_giocate + 1 };

    case "SUPREMO_CON_CHAR": {
      const nuovoSupremo = { ...state.supremo_con_char };
      nuovoSupremo[action.charId] = (nuovoSupremo[action.charId] || 0) + 1;
      // Verifica missioni tipo supremo_con_char
      const nuoveForme9 = { ...state.forme_sbloccate };
      const nuoveMissioni9 = state.missioni.map(m => {
        if (m.completata || m.req.tipo !== "supremo_con_char" || m.req.charId !== action.charId) return m;
        const cnt = nuovoSupremo[action.charId];
        const prog = Math.min(cnt, m.req.amount);
        if (cnt >= m.req.amount) {
          const match = m.id.match(/forma_(\w+)_(\w+)/);
          if (match) nuoveForme9[`${match[1]}_${match[2]}`] = true;
          return { ...m, progresso: prog, completata: true };
        }
        return { ...m, progresso: prog };
      });
      return { ...state, supremo_con_char: nuovoSupremo, forme_sbloccate: nuoveForme9, missioni: nuoveMissioni9 };
    }

    case "ADD_MATERIALI": {
      const nm = { ...state.materiali };
      Object.entries(action.materiali || {}).forEach(([k, v]) => { nm[k] = (nm[k] || 0) + v; });
      return { ...state, materiali: nm };
    }

    case "LEVEL_UP": {
      const char = state.personaggi.find(p => p.id === action.charId);
      if (!char) return state;
      const maxLv = LEVEL_MAX[char.rarità] || 50;
      const lv = char.livello || 1;
      const nuovoLv = Math.min(maxLv, lv + 1);
      if (nuovoLv <= lv) return state;
      const costBase = { ...(LEVEL_COST[char.rarità]?.base || {}) };
      // Dal livello 50 in su: UR e UP richiedono anche essenza_increata
      const extraCost = nuovoLv >= 50 && (char.rarità === "UR" || char.rarità === "UP") ? { essenza_increata: 1 } : {};
      const costoTot = { ...costBase, ...extraCost };
      // Rimuovi voci con qty 0
      Object.keys(costoTot).forEach(k => { if (!costoTot[k]) delete costoTot[k]; });
      const nm = { ...state.materiali };
      for (const [mat, qty] of Object.entries(costoTot)) {
        if ((nm[mat] || 0) < qty) return state; // materiali insufficienti — blocca
        nm[mat] -= qty;
      }
      const newPersonaggi = state.personaggi.map(p =>
        p.id === action.charId ? { ...p, livello: nuovoLv } : p
      );
      return { ...state, personaggi: newPersonaggi, materiali: nm };
    }

    case "EQUIP_BOND": {
      const newBond = { ...state.bond_items, [action.charId]: action.itemId };
      return { ...state, bond_items: newBond };
    }

    case "UNEQUIP_BOND": {
      const nb = { ...state.bond_items };
      delete nb[action.charId];
      return { ...state, bond_items: nb };
    }

    case "TOGGLE_TEAM": {
      const inTeam = state.team.includes(action.charId);
      if (inTeam) return { ...state, team: state.team.filter(id => id !== action.charId) };
      if (state.team.length >= 4) return state;
      return { ...state, team: [...state.team, action.charId] };
    }

    case "TORRE_RECORD":
      return { ...state,
        torre_piano_max: Math.max(state.torre_piano_max||0, action.piano),
        gemme: (state.gemme||0) + action.loot };

    case "ASSALTO_SCORE": {
      const top = [...(state.assalto_top3||[]), action.score].sort((a,b)=>b-a).slice(0,3);
      return { ...state, assalto_top3: top, gemme: (state.gemme||0)+action.loot };
    }

    case "INCURSIONE_WIN":
      return { ...state,
        incursione_vittorie: (state.incursione_vittorie||0)+1,
        gemme: (state.gemme||0)+action.loot,
        materiali: { ...state.materiali, [action.mat]: (state.materiali?.[action.mat]||0)+action.matQty } };

    case "CACCIA_USE":
      return { ...state,
        caccia_uses_today: { ...state.caccia_uses_today, [action.tier]: Date.now() },
        gemme: (state.gemme||0)+action.loot,
        materiali: { ...state.materiali, [action.mat]: (state.materiali?.[action.mat]||0)+action.qty } };

    case "DUELLO_WIN":
      return { ...state,
        duello_vittorie: (state.duello_vittorie||0)+1,
        gemme: (state.gemme||0)+action.loot };

    case "UPDATE_STAT":
      return { ...state, [action.key]: (state[action.key] || 0) + action.val };

    case "STORY_SAVE":
      return {
        ...state,
        story_messaggi:   action.messaggi   ?? state.story_messaggi,
        story_iniziata:   action.iniziata   ?? state.story_iniziata,
        story_free_target: action.freeTarget ?? state.story_free_target,
      };

    case "STORY_RESET":
      return { ...state, story_messaggi: [], story_iniziata: false, story_free_target: null };

    case "COMPLETA_MISSIONE": {
      const missione = state.missioni.find(m => m.id === action.missioneId);
      if (!missione || missione.completata) return state;
      return {
        ...state,
        missioni: state.missioni.map(m => m.id === action.missioneId ? { ...m, completata: true } : m),
        gemme: state.gemme + missione.ricompensa.gemme,
      };
    }

    case "SBLOCCA_PGG": {
      return {
        ...state,
        personaggi: state.personaggi.map(p => p.id === "pgg_guardial" ? { ...p, ottenuto: true } : p),
        pgg_sbloccata: true,
      };
    }

    case "ATTIVA_FORMA": {
      return { ...state, forme_sbloccate: { ...state.forme_sbloccate, [`${action.charId}_${action.formaId}`]: true } };
    }

    case "IMPORT_STATE": {
      const importedIds = new Set((action.state.personaggi || []).map(p => p.id));
      const missingOnImport = PERSONAGGI_DB
        .filter(p => !importedIds.has(p.id))
        .map(p => ({...p, stats: {...p.stats}, ottenuto: false, inTeam: false}));
      return {
        ...action.state,
        personaggi: missingOnImport.length > 0
          ? [...(action.state.personaggi || []), ...missingOnImport]
          : action.state.personaggi,
      };
    }

    case "RESET_STATE":
      return getInitialState();

    default:
      return state;
  }
};

// ============================================================
// CRESCITA SCREEN — Leveling + Bond Items
// ============================================================
const CrescitaScreen = ({ state, dispatch, addToast }) => {
  const [tab, setTab] = useState("leveling");
  const [charSelId, setCharSelId] = useState(null);
  const [bondFilter, setBondFilter] = useState("tutti");

  const personaggiOttenuti = state.personaggi
    .filter(p => p.ottenuto && p.rarità !== "C")
    .sort((a, b) => { const r={UR:4,SSR:3,SR:2,R:1}; return (r[b.rarità]||0)-(r[a.rarità]||0); });

  const charSel = charSelId ? state.personaggi.find(p => p.id === charSelId) : null;
  const charLv = charSel ? (charSel.livello || 1) : 1;
  const maxLv = charSel ? (LEVEL_MAX[charSel.rarità] || 50) : 50;

  const canLevelUp = (char) => {
    if (!char) return false;
    const lv = char.livello || 1;
    if (lv >= (LEVEL_MAX[char.rarità] || 50)) return false;
    const cBase = { ...(LEVEL_COST[char.rarità]?.base || {}) };
    const extra = lv >= 50 && (char.rarità === "UR" || char.rarità === "UP") ? { essenza_increata: 1 } : {};
    const tot = { ...cBase, ...extra };
    Object.keys(tot).forEach(k => { if (!tot[k]) delete tot[k]; });
    return Object.entries(tot).every(([m, q]) => (state.materiali?.[m] || 0) >= q);
  };

  const getCosto = (char) => {
    if (!char) return {};
    const lv = char.livello || 1;
    const extra = lv >= 50 && (char.rarità === "UR" || char.rarità === "UP") ? { essenza_increata: 1 } : {};
    const tot = { ...(LEVEL_COST[char.rarità]?.base || {}), ...extra };
    Object.keys(tot).forEach(k => { if (!tot[k]) delete tot[k]; });
    return tot;
  };

  const rarGrad = { UR:"from-amber-900/40 to-yellow-900/20 border-amber-500/50", SSR:"from-purple-900/40 to-violet-900/20 border-purple-500/40", SR:"from-blue-900/30 to-blue-900/10 border-blue-500/30", R:"from-slate-800/50 to-slate-800/20 border-slate-600/30" };

  const bondFiltrati = BOND_ITEMS_DB.filter(b => bondFilter === "tutti" || b.categoria === bondFilter);

  return (
    <div className="space-y-4">
      <h2 className="text-2xl font-bold text-amber-300">⚗️ Crescita</h2>
      <div className="flex gap-1 bg-slate-800/50 rounded-xl p-1">
        {[["leveling","⬆️ Livelli"],["bond","💎 Bond Items"],["materiali","🧪 Materiali"]].map(([k,l]) => (
          <button key={k} onClick={()=>setTab(k)}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-colors ${tab===k?"bg-amber-600 text-white":"text-slate-400 hover:text-white"}`}>{l}</button>
        ))}
      </div>

      {/* ── LEVELING ── */}
      {tab === "leveling" && (
        <div className="space-y-3">
          <p className="text-xs text-slate-400">Potenzia i tuoi personaggi con i materiali ottenuti in battaglia e nella storia.</p>
          <div className="grid grid-cols-4 gap-2 max-h-52 overflow-y-auto">
            {personaggiOttenuti.map(p => (
              <div key={p.id} onClick={() => setCharSelId(p.id === charSelId ? null : p.id)}
                className={`cursor-pointer rounded-xl border p-2 text-center transition-all
                  ${charSelId===p.id?"border-amber-400 bg-amber-900/30":"border-slate-700/50 bg-slate-800/50 hover:border-slate-500/60"}
                  ${canLevelUp(p)?"ring-1 ring-emerald-500/50":""}`}>
                <div className="text-2xl">{p.imgEmoji}</div>
                <div className="text-[10px] text-slate-300 truncate">{p.nome.split(" ")[0]}</div>
                <div className="text-[10px] font-bold" style={{color:RARITY_COLORS[p.rarità]}}>Lv {p.livello||1}/{LEVEL_MAX[p.rarità]||50}</div>
                {canLevelUp(p) && <div className="text-[9px] text-emerald-400 animate-pulse">▲ UP</div>}
              </div>
            ))}
          </div>

          {charSel && (
            <div className={`rounded-2xl border p-4 bg-gradient-to-br ${rarGrad[charSel.rarità] || rarGrad.R}`}>
              <div className="flex items-start gap-4 mb-3">
                <div className="text-5xl">{charSel.imgEmoji}</div>
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-white">{charSel.nome}</span>
                    <RarityBadge rarità={charSel.rarità} />
                  </div>
                  <div className="text-xs text-slate-400">{charSel.ruolo}</div>
                  <div className="mt-1.5">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-amber-300 font-bold">Livello {charLv} / {maxLv}</span>
                      <span className="text-slate-400">+{Math.round((STAT_GROWTH[charSel.rarità]||0.02)*100)}% stat/lv</span>
                    </div>
                    <ProgressBar valore={charLv} max={maxLv} colore={charSel.rarità==="UR"?"bg-amber-500":charSel.rarità==="SSR"?"bg-purple-500":"bg-blue-500"} />
                  </div>
                </div>
              </div>

              {/* Stat ora vs prossimo livello */}
              {(() => {
                const sOra = calcStatsConLivello(charSel);
                const sNext = calcStatsConLivello({ ...charSel, livello: Math.min(maxLv, charLv+1) });
                return (
                  <div className="grid grid-cols-3 gap-1.5 text-xs mb-3">
                    {[["❤️","HP",sOra.maxHp,sNext.maxHp],["⚔️","PhyATK",sOra.physAtk,sNext.physAtk],["🔮","ImaATK",sOra.imagAtk,sNext.imagAtk],["💫","PrimATK",sOra.primAtk,sNext.primAtk],["🛡️","PhyDEF",sOra.physDef,sNext.physDef],["⚡","VEL",sOra.spd,sNext.spd]].map(([ico,k,ora,next]) => (
                      <div key={k} className="bg-slate-900/50 rounded-lg px-2 py-1.5">
                        <div className="text-slate-400">{ico} {k}</div>
                        <div className="font-bold text-white text-xs">{formatNum(ora)}</div>
                        {charLv < maxLv && <div className="text-emerald-400 text-[10px]">→ {formatNum(next)}</div>}
                      </div>
                    ))}
                  </div>
                );
              })()}

              {charLv < maxLv ? (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-amber-300">📦 Costo Lv {charLv+1}:</div>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(getCosto(charSel)).filter(([,qty])=>qty>0).map(([mId,qty]) => {
                      const mat = MATERIALI_DB[mId]; const hai = state.materiali?.[mId]||0;
                      return mat ? (
                        <div key={mId} className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs border ${hai>=qty?"border-emerald-500/40 bg-emerald-900/20 text-emerald-300":"border-red-500/40 bg-red-900/20 text-red-300"}`}>
                          {mat.emoji} {mat.nome} <span className="font-bold">{hai}/{qty}</span>
                        </div>
                      ) : null;
                    })}
                  </div>
                  <button onClick={() => {
                    if (canLevelUp(charSel)) { dispatch({type:"LEVEL_UP",charId:charSel.id}); addToast(`⬆️ ${charSel.nome} → Lv ${charLv+1}!`,"success"); }
                    else addToast("Materiali insufficienti!","error");
                  }} className={`w-full py-3 rounded-xl font-bold text-white transition-all ${canLevelUp(charSel)?"bg-amber-600 hover:bg-amber-500":"bg-slate-700 opacity-50 cursor-not-allowed"}`}>
                    {canLevelUp(charSel) ? `⬆️ Potenzia → Lv ${charLv+1}` : "❌ Materiali insufficienti"}
                  </button>
                </div>
              ) : <div className="text-center text-amber-400 font-bold py-2">🏆 Livello Massimo! ({maxLv})</div>}
            </div>
          )}
          {!charSel && <p className="text-center text-slate-500 text-sm py-4">← Seleziona un personaggio per potenziarlo</p>}
        </div>
      )}

      {/* ── BOND ITEMS ── */}
      {tab === "bond" && (
        <div className="space-y-3">
          <p className="text-xs text-slate-400">Crafta e equippa un Bond Item per personaggio. Effetti attivi in battaglia.</p>
          <div className="grid grid-cols-4 gap-2 max-h-40 overflow-y-auto">
            {personaggiOttenuti.map(p => {
              const bId = state.bond_items?.[p.id];
              const bond = bId ? BOND_ITEMS_DB.find(b=>b.id===bId) : null;
              return (
                <div key={p.id} onClick={() => setCharSelId(p.id===charSelId?null:p.id)}
                  className={`cursor-pointer rounded-xl border p-2 text-center transition-all ${charSelId===p.id?"border-amber-400 bg-amber-900/30":"border-slate-700/50 bg-slate-800/50 hover:border-slate-500/60"}`}>
                  <div className="text-2xl relative inline-block">{p.imgEmoji}{bond&&<span className="absolute -top-1 -right-1 text-sm">{bond.emoji}</span>}</div>
                  <div className="text-[10px] text-slate-300 truncate">{p.nome.split(" ")[0]}</div>
                  {bond?<div className="text-[9px] text-amber-400 truncate">{bond.nome}</div>:<div className="text-[9px] text-slate-500">—</div>}
                </div>
              );
            })}
          </div>

          {charSel && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span>{charSel.imgEmoji}</span>
                <span className="font-bold text-white text-sm">{charSel.nome}</span>
                {state.bond_items?.[charSel.id] && (
                  <button onClick={() => {dispatch({type:"UNEQUIP_BOND",charId:charSel.id}); addToast("Bond rimosso","info");}}
                    className="ml-auto text-xs text-red-400 border border-red-500/30 px-2 py-0.5 rounded hover:bg-red-900/30">✕ Rimuovi</button>
                )}
              </div>
              <div className="flex gap-1 mb-3">
                {[["tutti","Tutti"],["stat","📊 Stat"],["energia","⚡ Energia"],["debuff","☠️ Debuff"]].map(([k,l]) => (
                  <button key={k} onClick={() => setBondFilter(k)}
                    className={`flex-1 text-xs py-1.5 rounded-lg transition-colors ${bondFilter===k?"bg-amber-600 text-white":"bg-slate-700/50 text-slate-400 hover:text-white"}`}>{l}</button>
                ))}
              </div>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {bondFiltrati.map(item => {
                  const eqSuMe = state.bond_items?.[charSel.id] === item.id;
                  const puoi = Object.entries(item.costo).every(([m,q]) => (state.materiali?.[m]||0) >= q);
                  const eqAltrove = !eqSuMe && Object.entries(state.bond_items||{}).find(([,v])=>v===item.id);
                  return (
                    <div key={item.id} className={`rounded-xl border p-3 transition-all ${eqSuMe?"border-amber-400/70 bg-amber-900/25":"border-slate-600/40 bg-slate-800/50"}`}>
                      <div className="flex items-start gap-3">
                        <span className="text-2xl shrink-0">{item.emoji}</span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                            <span className="font-bold text-sm text-white">{item.nome}</span>
                            <RarityBadge rarità={item.rarità} />
                            <span className={`text-[10px] px-1 rounded ${item.categoria==="debuff"?"text-red-400 bg-red-900/20":item.categoria==="energia"?"text-blue-400 bg-blue-900/20":"text-green-400 bg-green-900/20"}`}>{item.categoria}</span>
                          </div>
                          <p className="text-xs text-slate-300 leading-relaxed mb-1.5">{item.desc}</p>
                          <div className="flex flex-wrap gap-1">
                            {Object.entries(item.costo).map(([mId,qty]) => {
                              const mat = MATERIALI_DB[mId]; const hai = state.materiali?.[mId]||0;
                              return mat ? (
                                <span key={mId} className={`text-[10px] px-1.5 py-0.5 rounded border ${hai>=qty?"border-emerald-500/40 text-emerald-300":"border-red-500/30 text-red-300"}`}>
                                  {mat.emoji} {hai}/{qty}
                                </span>
                              ) : null;
                            })}
                          </div>
                          {eqAltrove && <div className="text-[10px] text-slate-500 mt-1">📌 Equippato su: {state.personaggi.find(p=>p.id===eqAltrove[0])?.nome}</div>}
                        </div>
                        <button onClick={() => {
                          if (eqSuMe) { dispatch({type:"UNEQUIP_BOND",charId:charSel.id}); addToast("Bond rimosso","info"); return; }
                          if (!puoi) { addToast("Materiali insufficienti!","error"); return; }
                          const nm = {}; Object.entries(item.costo).forEach(([m,q]) => { nm[m] = -q; });
                          dispatch({type:"ADD_MATERIALI",materiali:nm});
                          dispatch({type:"EQUIP_BOND",charId:charSel.id,itemId:item.id});
                          addToast(`💎 ${item.nome} equippato!`,"success");
                        }} className={`shrink-0 px-3 py-2 rounded-xl text-xs font-bold transition-all
                          ${eqSuMe?"bg-red-800/60 hover:bg-red-700 text-red-200 border border-red-600/40":puoi?"bg-amber-600 hover:bg-amber-500 text-white":"bg-slate-700/50 text-slate-500 cursor-not-allowed"}`}>
                          {eqSuMe?"✕ Rimuovi":"🔗 Crafta+Equip"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {!charSel && <p className="text-center text-slate-500 text-sm py-4">← Seleziona un personaggio</p>}
        </div>
      )}

      {/* ── MATERIALI ── */}
      {tab === "materiali" && (
        <div className="space-y-3">
          <p className="text-xs text-slate-400">Ottieni materiali battendo nemici (drop casuale per tier) e leggendo capitoli della storia.</p>
          <div className="space-y-1">
            {Object.entries(MATERIALI_DB).map(([id, mat]) => {
              const qty = state.materiali?.[id] || 0;
              return (
                <div key={id} className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${qty>0?"border-slate-600/50 bg-slate-800/50":"border-slate-700/20 bg-slate-900/20 opacity-40"}`}>
                  <span className="text-xl shrink-0">{mat.emoji}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-white">{mat.nome}</div>
                    <div className="text-xs text-slate-400">{mat.desc}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`text-lg font-bold ${qty>0?"text-amber-300":"text-slate-600"}`}>{qty}</div>
                    <div className={`text-[10px] ${mat.rarità==="Leggendaria"?"text-amber-400":mat.rarità==="Epica"?"text-purple-400":mat.rarità==="Rara"?"text-blue-400":mat.rarità==="Storica"?"text-emerald-400":"text-slate-400"}`}>{mat.rarità}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================
// MAIN APP
// ============================================================
// ============================================================
// MODALITÀ SCREEN — Hub delle 5 modalità speciali
// ============================================================

// ─── Dati condivisi ──────────────────────────────────────────
const TORRE_RICOMPENSE = [
  { piano:5,  gemme:200,  mat:"frammento_vuoto",    qty:3  },
  { piano:10, gemme:500,  mat:"essenza_caos",        qty:2  },
  { piano:15, gemme:800,  mat:"essenza_caos",        qty:4  },
  { piano:20, gemme:1500, mat:"nucleo_nemesi",       qty:2  },
  { piano:25, gemme:2500, mat:"nucleo_nemesi",       qty:4  },
  { piano:30, gemme:4000, mat:"essenza_increata",    qty:1  },
  { piano:35, gemme:6000, mat:"essenza_increata",    qty:2  },
  { piano:40, gemme:9000, mat:"essenza_increata",    qty:3  },
  { piano:45, gemme:13000,mat:"essenza_increata",    qty:5  },
  { piano:50, gemme:20000,mat:"essenza_increata",    qty:10 },
];

const POTENZIAMENTI_INCURSIONE = [
  { id:"atk_boost",    nome:"Furia Primordiale",  desc:"PrimATK team ×2 per questa battaglia",        emoji:"⚡",
    applica: team => team.map(p=>({...p,stats:{...p.stats,primAtk:Math.floor(p.stats.primAtk*2)}})) },
  { id:"crit_lock",    nome:"Occhio del Critico",  desc:"CRIT garantito per le prossime 3 mosse",      emoji:"🎯",
    applica: team => team.map(p=>({...p,_critGuaranteed:3})) },
  { id:"hp_restore",   nome:"Rigenerazione Astrale",desc:"HP pieno a tutto il team",                   emoji:"💚",
    applica: team => team.map(p=>({...p,stats:{...p.stats,hp:p.stats.maxHp}})) },
  { id:"shield",       nome:"Scudo dell'Efimero",  desc:"Il primo danno è annullato",                  emoji:"🛡️",
    applica: team => team.map(p=>({...p,_firstHitNullify:true})) },
  { id:"speed_boost",  nome:"Cronoscatto",          desc:"SPD team +5 per questa battaglia",            emoji:"💨",
    applica: team => team.map(p=>({...p,stats:{...p.stats,spd:p.stats.spd+5}})) },
  { id:"def_break",    nome:"Collasso Difensivo",   desc:"Tutte le DEF nemiche −80% all'inizio",        emoji:"💥",
    applica: (team,nemico) => ({team, nemico:{...nemico,physDef:Math.floor(nemico.physDef*0.2),imagDef:Math.floor(nemico.imagDef*0.2),primDef:Math.floor(nemico.primDef*0.2)}}) },
  { id:"mp_full",      nome:"Canale Arcano",         desc:"MP pieno e rigenerazione doppia",             emoji:"🔵",
    applica: team => team.map(p=>({...p,stats:{...p.stats,mp:p.stats.maxMp}})) },
  { id:"double_loot",  nome:"Fortuna del Vuoto",    desc:"Loot ×2 da questa vittoria",                  emoji:"💎",
    applica: team => team },
];

const DUELLO_COPPIE = [
  { id:"hyp_vs_guard", nome:"Creazione vs Dominio",   a:"hyperion",  b:"guardial",  lore:"Il Monarca affronta la Dea. Chi governa davvero?",           emoji:"⚡🌟", gemme:3000 },
  { id:"nem_vs_obs",   nome:"Caos vs Sovranità",       a:"nemona",    b:"obsidia",   lore:"La Regina del Caos sfida la Legge Assoluta.",                emoji:"🌑👑", gemme:3000 },
  { id:"xer_vs_nem",   nome:"Distruzione vs Caos",     a:"xeratius",  b:"nemona",    lore:"La distruzione pura incontra il caos primordiale.",          emoji:"🕳️🌑", gemme:3000 },
  { id:"hyp_vs_obs",   nome:"Creazione vs Assoluto",   a:"hyperion",  b:"obsidia",   lore:"Il Primordiale affronta la Sovrana che riscrive le regole.", emoji:"⚡👑", gemme:4000 },
  { id:"em_vs_gpd",    nome:"Monarchia vs Perfezione", a:"hyperion_eternal", b:"guardial_perfect", lore:"Le due forme supreme si scontrano nell'Assoluto.", emoji:"✦⚡💜✦", gemme:8000 },
];

// ─── Torre dell'Assoluto ─────────────────────────────────────
const TorreScreen = ({ state, dispatch, addToast, onBack }) => {
  const [piano, setPiano]               = useState(1);
  const [inBattaglia, setInBattaglia]   = useState(false);
  const [teamBattaglia, setTeamBattaglia] = useState([]);
  const [nemico, setNemico]             = useState(null);
  const [nemicoHp, setNemicoHp]         = useState(0);
  const [log, setLog]                   = useState([]);
  const [fase, setFase]                 = useState("idle"); // idle|battaglia|fine
  const [risultato, setRisultato]       = useState(null);
  const logRef = useRef(null);

  const addLog = useCallback((msg,tipo="normal") => {
    setLog(prev=>[...prev.slice(-40),{msg,tipo,id:Date.now()+Math.random()}]);
    setTimeout(()=>{ if(logRef.current) logRef.current.scrollTop=logRef.current.scrollHeight; },50);
  },[]);

  const getNemicoTorre = (p) => {
    const tier = p<=10?"Comune":p<=20?"Élite":p<=25?"Boss":p<=30?"Epico":p<=35?"Leggendario":p<=40?"Impossibile":p<=45?"Quasi-Impossibile":"CDCD";
    const pool = NEMICI_DB.filter(n=>n.livello===tier);
    const base = pool[Math.floor(Math.random()*pool.length)] || NEMICI_DB[0];
    const mult = 1 + (p-1)*0.15;
    return { ...base,
      hp:Math.floor(base.hp*mult), maxHp:Math.floor(base.hp*mult),
      physAtk:Math.floor(base.physAtk*mult), physDef:Math.floor(base.physDef*mult),
      primAtk:Math.floor(base.primAtk*mult), primDef:Math.floor(base.primDef*mult),
      nome:`${base.nome} [P.${p}]`,
      _torreMultiplier: mult,
    };
  };

  const iniziaPiano = () => {
    const fullTeam = state.team.slice(0,4).map(id=>{
      const p = state.personaggi.find(c=>c.id===id); if(!p) return null;
      let stats = calcStatsConLivello(p);
      // Ripristino parziale tra piani: +15% HP ogni 5 piani
      const heal = Math.floor(stats.maxHp * (piano%5===0?0.15:0));
      stats = {...stats, mp:stats.maxMp, hp:Math.min(stats.maxHp, stats.hp+heal), ultimateCharge:0};
      return {...p, stats, primordialUsed:false};
    }).filter(Boolean);
    if(!fullTeam.length) { addToast("Nessun personaggio nel team!","error"); return; }
    const n = getNemicoTorre(piano);
    setTeamBattaglia(fullTeam); setNemico(n); setNemicoHp(n.hp);
    setFase("battaglia"); setLog([]); setRisultato(null);
    addLog(`🏰 PIANO ${piano} — ${n.nome}  HP:${formatNum(n.hp)}  ATK:${formatNum(n.primAtk)}`, "system");
  };

  const eseguiMossaTorre = (personaggio, mossaIdx) => {
    const mossa = personaggio.mosse[mossaIdx];
    if (!mossa || !nemico) return;
    const {danno, critico} = calcDanno(personaggio, nemico, mossa, {});
    const newHp = Math.max(0, nemicoHp-danno);
    setNemicoHp(newHp);
    if (danno>0) addLog(`⚔️ ${personaggio.nome} → ${mossa.nome}: ${formatNum(danno)} DMG${critico?" 💥CRIT!":""}`, "damage");
    else addLog(`✦ ${personaggio.nome} → ${mossa.nome}`, "buff");
    if (newHp<=0) {
      const lootPiano = 50 + piano*30;
      const milestone = TORRE_RICOMPENSE.find(r=>r.piano===piano);
      addLog(`🏆 Piano ${piano} superato! +${lootPiano}💎${milestone?` +${milestone.gemme}💎 MILESTONE!`:""}`, "success");
      dispatch({type:"TORRE_RECORD", piano, loot: lootPiano + (milestone?.gemme||0)});
      if (piano>=50) { setFase("fine"); setRisultato("vittoria_finale"); return; }
      setPiano(p=>p+1); setFase("idle");
    }
  };

  const nemicoCombatte = () => {
    if (!nemico||!teamBattaglia.length) return;
    const actives = teamBattaglia.slice(0,2).filter(p=>p.stats.hp>0);
    if (!actives.length) { setFase("fine"); setRisultato("sconfitta"); return; }
    const target = actives[Math.floor(Math.random()*actives.length)];
    const danno = Math.max(1, Math.floor(nemico.physAtk*1.1 - target.stats.physDef*0.35));
    const newHp = Math.max(0, target.stats.hp-danno);
    setTeamBattaglia(prev=>prev.map(p=>p.id===target.id?{...p,stats:{...p.stats,hp:newHp}}:p));
    addLog(`👹 ${nemico.nome} → ${target.nome}: ${formatNum(danno)} DMG`, "enemy");
    if (teamBattaglia.every(p=>p.id===target.id?newHp<=0:p.stats.hp<=0)) {
      setFase("fine"); setRisultato("sconfitta");
      addLog(`💀 Sconfitta al piano ${piano}. Record: ${state.torre_piano_max||0}`, "error");
    }
  };

  const HPBar2 = ({hp,maxHp,col="bg-emerald-500"}) => (
    <div className="w-full bg-slate-700/40 rounded-full h-1.5">
      <div className={`h-1.5 rounded-full ${col}`} style={{width:`${Math.max(0,(hp/maxHp)*100)}%`}}/>
    </div>
  );

  if (fase==="idle") return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={onBack} className="text-slate-400 hover:text-white">←</button>
        <h3 className="text-lg font-bold text-amber-300">🏰 Torre dell'Assoluto</h3>
      </div>
      <div className="bg-gradient-to-br from-amber-950/40 to-slate-900/60 border border-amber-500/30 rounded-2xl p-4 space-y-3">
        <div className="flex justify-between text-sm">
          <span className="text-amber-300 font-bold">Piano attuale: <span className="text-2xl">{piano}</span>/50</span>
          <span className="text-slate-400">Record: {state.torre_piano_max||0}</span>
        </div>
        <div className="w-full bg-slate-700/40 rounded-full h-3">
          <div className="h-3 rounded-full bg-gradient-to-r from-amber-600 to-amber-400" style={{width:`${(piano/50)*100}%`}}/>
        </div>
        {/* Milestone prossima */}
        {(() => { const next=TORRE_RICOMPENSE.find(r=>r.piano>=piano); return next?(
          <div className="text-xs text-amber-400/70">Prossima milestone: Piano {next.piano} → +{next.gemme}💎</div>
        ):null; })()}
        <div className="grid grid-cols-2 gap-2 text-xs mt-2">
          {[10,20,30,40,50].map(p=>(
            <div key={p} className={`p-2 rounded-lg border text-center ${piano>p?"border-emerald-500/50 bg-emerald-950/20":piano===p?"border-amber-400/60 bg-amber-950/30":"border-slate-700/30 bg-slate-900/20"}`}>
              <div className={`font-bold ${piano>p?"text-emerald-400":piano===p?"text-amber-300":"text-slate-500"}`}>
                {piano>p?"✓":piano===p?"▶":""} Piano {p}
              </div>
              <div className="text-slate-500">{TORRE_RICOMPENSE.find(r=>r.piano===p)?.gemme||0}💎</div>
            </div>
          ))}
        </div>
        <button onClick={iniziaPiano} className="w-full py-3 bg-amber-700 hover:bg-amber-600 rounded-xl font-bold text-white">
          ⚔️ Affronta Piano {piano}
        </button>
        <button onClick={()=>{setPiano(1);}} className="w-full py-2 text-xs text-slate-500 hover:text-slate-300">↩ Ricomincia dall'inizio</button>
      </div>
    </div>
  );

  if (fase==="fine") return (
    <div className="text-center py-8 space-y-4">
      {risultato==="vittoria_finale"
        ? <><div className="text-5xl">🏆</div><h3 className="text-2xl font-bold text-amber-300">Torre Conquistata!</h3><p className="text-slate-400 text-sm">Hai raggiunto il piano 50 — sei l'Assoluto.</p></>
        : <><div className="text-5xl">💀</div><h3 className="text-xl font-bold text-red-400">Sconfitta al piano {piano}</h3><p className="text-slate-400 text-sm">Record personale: {state.torre_piano_max||0}</p></>
      }
      <div className="flex gap-2">
        <button onClick={()=>{setFase("idle");}} className="flex-1 py-2 bg-amber-700 hover:bg-amber-600 rounded-xl text-white font-bold text-sm">Continua</button>
        <button onClick={()=>{setPiano(1);setFase("idle");}} className="flex-1 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-white text-sm">Ricomincia</button>
      </div>
    </div>
  );

  // Fase battaglia
  const attivoId = teamBattaglia.find(p=>p.stats.hp>0)?.id;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs bg-slate-900/60 border border-slate-700 rounded-xl p-2">
        <span className="text-amber-400 font-bold">🏰 Piano {piano}/50</span>
        <span className="text-slate-400">Record: {state.torre_piano_max||0}</span>
      </div>
      <div className="grid grid-cols-3 gap-2 min-h-48">
        <div className="col-span-2 space-y-2">
          {teamBattaglia.slice(0,2).map(p=>(
            <div key={p.id} className={`p-2 rounded-xl border ${p.id===attivoId?"border-amber-400 bg-amber-900/20":"border-slate-700 bg-slate-800/60"} ${p.stats.hp<=0?"opacity-40":""}`}>
              <div className="flex items-center gap-1.5 mb-1">
                <span>{p.imgEmoji}</span>
                <span className="text-xs font-bold text-white truncate">{p.nome.split(" ")[0]}</span>
                <span className="text-[9px] text-slate-400 ml-auto">{formatNum(p.stats.hp)}/{formatNum(p.stats.maxHp)}</span>
              </div>
              <HPBar2 hp={p.stats.hp} maxHp={p.stats.maxHp}/>
              {p.id===attivoId&&p.stats.hp>0&&(
                <div className="mt-1.5 space-y-1">
                  {p.mosse.map((m,i)=>(
                    <button key={i} onClick={()=>{ eseguiMossaTorre(p,i); nemicoCombatte(); }}
                      className="w-full text-[10px] px-2 py-1 rounded border border-slate-600 bg-slate-700/70 hover:bg-amber-900/40 text-left truncate">
                      <span className="text-amber-200 font-bold">{m.nome}</span>
                      {m.moltiplicatore>0&&<span className="text-slate-500 ml-1">×{m.moltiplicatore}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="space-y-2">
          {nemico&&(
            <div className="p-2 rounded-xl border border-red-700/60 bg-red-950/30 text-center">
              <div className="text-2xl">{nemico.emoji}</div>
              <div className="text-[10px] font-bold text-white truncate">{nemico.nome}</div>
              <div className="text-[9px] text-slate-400">{formatNum(nemicoHp)}/{formatNum(nemico.maxHp)}</div>
              <HPBar2 hp={nemicoHp} maxHp={nemico.maxHp} col="bg-red-500"/>
            </div>
          )}
          <div ref={logRef} className="h-36 overflow-y-auto bg-slate-900/60 border border-slate-700 rounded-xl p-1.5 space-y-0.5">
            {log.map(l=>(
              <div key={l.id} className={`text-[9px] ${l.tipo==="damage"?"text-orange-300":l.tipo==="enemy"?"text-rose-300":l.tipo==="success"?"text-emerald-400":l.tipo==="error"?"text-red-400":l.tipo==="system"?"text-slate-500":"text-blue-300"}`}>{l.msg}</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── Assalto Cronometrato ────────────────────────────────────
const AssaltoCronometrato = ({ state, dispatch, addToast, onBack }) => {
  const TEMPO_BASE = 30;
  const [attivo, setAttivo]       = useState(false);
  const [secondi, setSecondi]     = useState(TEMPO_BASE);
  const [dannoTot, setDannoTot]   = useState(0);
  const [team, setTeam]           = useState([]);
  const [log, setLog]             = useState([]);
  const [fine, setFine]           = useState(false);
  const timerRef = useRef(null);
  const logRef   = useRef(null);

  // Nemico con HP infiniti
  const NEMICO_ASSALTO = { id:"assalto_target", nome:"Dummy dell'Assoluto", emoji:"🎯",
    hp:999999999, maxHp:999999999, physAtk:0, physDef:0, imagAtk:0, imagDef:0,
    primAtk:0, primDef:0, spd:0, critRate:0, affinità:AFFINITA.CDCD, _mentalBreak:false };

  const addLog = (msg,tipo="normal") => {
    setLog(prev=>[...prev.slice(-30),{msg,tipo,id:Date.now()+Math.random()}]);
    setTimeout(()=>{ if(logRef.current) logRef.current.scrollTop=logRef.current.scrollHeight; },30);
  };

  const inizia = () => {
    const t = state.team.slice(0,4).map(id=>{
      const p=state.personaggi.find(c=>c.id===id); if(!p) return null;
      const stats={...calcStatsConLivello(p),mp:1000,maxMp:1000,hp:999999,maxHp:999999,ultimateCharge:0};
      return {...p,stats,primordialUsed:false};
    }).filter(Boolean);
    if(!t.length){addToast("Nessun personaggio!","error");return;}
    setTeam(t); setDannoTot(0); setSecondi(TEMPO_BASE); setLog([]); setFine(false); setAttivo(true);
    addLog("⚡ VIA! Colpisci il più forte possibile!","system");
    timerRef.current = setInterval(()=>{
      setSecondi(s=>{
        if(s<=1){ clearInterval(timerRef.current); setAttivo(false); setFine(true); return 0; }
        return s-1;
      });
    },1000);
  };

  useEffect(()=>()=>clearInterval(timerRef.current),[]);

  const eseguiColpo = (personaggio, mossaIdx) => {
    if(!attivo||secondi<=0) return;
    const mossa = personaggio.mosse[mossaIdx];
    if(!mossa) return;
    const {danno,critico} = calcDanno(personaggio, NEMICO_ASSALTO, mossa, {});
    if(danno>0){
      setDannoTot(d=>d+danno);
      // Bonus tempo
      const bonusTempo = mossa.tipo==="primordial"?6:3;
      setSecondi(s=>Math.min(s+bonusTempo,60));
      addLog(`💥 ${personaggio.nome}: ${formatNum(danno)} DMG${critico?" CRIT!":""} +${bonusTempo}s`,"damage");
    } else {
      addLog(`✦ ${personaggio.nome}: ${mossa.nome}`,"buff");
    }
  };

  const lootAssalto = (danno) => {
    if(danno>=100000000) return 5000;
    if(danno>=10000000)  return 2000;
    if(danno>=1000000)   return 800;
    if(danno>=100000)    return 300;
    if(danno>=10000)     return 100;
    return 30;
  };

  const salvaScore = () => {
    const loot = lootAssalto(dannoTot);
    dispatch({type:"ASSALTO_SCORE", score:dannoTot, loot});
    addToast(`Punteggio salvato! +${loot}💎`, "success");
  };

  const SOGLIE = [
    {label:"Danno Base",    req:10000,     gemme:30},
    {label:"Sfidante",      req:100000,    gemme:100},
    {label:"Distruttore",   req:1000000,   gemme:300},
    {label:"Annientatore",  req:10000000,  gemme:800},
    {label:"Assoluto",      req:100000000, gemme:2000},
  ];

  if(!attivo && !fine) return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={onBack} className="text-slate-400 hover:text-white">←</button>
        <h3 className="text-lg font-bold text-amber-300">⚡ Assalto Cronometrato</h3>
      </div>
      <div className="bg-slate-800/60 border border-amber-500/30 rounded-2xl p-4 space-y-3">
        <p className="text-sm text-slate-400">Hai {TEMPO_BASE}s per infliggere il massimo danno possibile. Ogni mossa aggiunge tempo (+3s normale, +6s primordiale).</p>
        <div className="space-y-1">
          {SOGLIE.map(s=>(
            <div key={s.req} className="flex justify-between text-xs py-1 border-b border-slate-700/30">
              <span className="text-slate-300">{s.label}</span>
              <span className="text-slate-500">{formatNum(s.req)} DMG → +{s.gemme}💎</span>
            </div>
          ))}
        </div>
        <div className="text-xs text-slate-500">Top 3 personali: {(state.assalto_top3||[]).map(s=>formatNum(s)).join(", ")||"—"}</div>
        <button onClick={inizia} className="w-full py-3 bg-amber-700 hover:bg-amber-600 rounded-xl font-bold text-white">⚡ INIZIA</button>
      </div>
    </div>
  );

  if(fine) return (
    <div className="space-y-4 text-center">
      <div className="text-5xl">⚡</div>
      <h3 className="text-2xl font-bold text-amber-300">{formatNum(dannoTot)} DMG</h3>
      {SOGLIE.filter(s=>dannoTot>=s.req).map(s=>(
        <div key={s.req} className="text-xs text-emerald-400">✓ {s.label} +{s.gemme}💎</div>
      ))}
      <div className="text-xs text-slate-400">Top 3: {(state.assalto_top3||[]).map(s=>formatNum(s)).join(" · ")||"—"}</div>
      <div className="flex gap-2">
        <button onClick={salvaScore} className="flex-1 py-2 bg-emerald-700 hover:bg-emerald-600 rounded-xl text-white font-bold text-sm">💾 Salva</button>
        <button onClick={()=>{setFine(false);}} className="flex-1 py-2 bg-amber-700 hover:bg-amber-600 rounded-xl text-white text-sm">🔄 Ritenta</button>
        <button onClick={onBack} className="flex-1 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-white text-sm">←</button>
      </div>
    </div>
  );

  // Modalità attiva
  return (
    <div className="space-y-3">
      <div className={`flex justify-between items-center p-3 rounded-xl border ${secondi<=10?"border-red-500 bg-red-950/40 animate-pulse":"border-amber-500 bg-amber-950/30"}`}>
        <span className="text-3xl font-black text-amber-300">{secondi}s</span>
        <span className="text-xl font-bold text-white">{formatNum(dannoTot)} <span className="text-sm text-slate-400">DMG</span></span>
      </div>
      <div className="space-y-2">
        {team.map(p=>(
          <div key={p.id} className="p-2 rounded-xl border border-slate-700 bg-slate-800/60">
            <div className="flex items-center gap-1.5 mb-1">
              <span>{p.imgEmoji}</span>
              <span className="text-xs font-bold text-white">{p.nome.split(" ")[0]}</span>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {p.mosse.map((m,i)=>(
                <button key={i} onClick={()=>eseguiColpo(p,i)}
                  className="text-[10px] px-2 py-1.5 rounded border border-slate-600 bg-slate-700/70 hover:bg-amber-900/50 text-left">
                  <span className="text-amber-200 font-bold truncate block">{m.nome}</span>
                  {m.moltiplicatore>0&&<span className="text-slate-500">×{m.moltiplicatore}</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div ref={logRef} className="h-24 overflow-y-auto bg-slate-900/60 border border-slate-700 rounded-xl p-1.5 space-y-0.5">
        {log.map(l=><div key={l.id} className={`text-[9px] ${l.tipo==="damage"?"text-orange-300":l.tipo==="buff"?"text-blue-300":"text-slate-500"}`}>{l.msg}</div>)}
      </div>
    </div>
  );
};

// ─── Incursione Oscura ───────────────────────────────────────
const IncursioneOscura = ({ state, dispatch, addToast, onBack }) => {
  const [fase, setFase]         = useState("intro"); // intro|potenziamento|battaglia|fine
  const [ondata, setOndata]     = useState(0);       // 0,1,2
  const [nemici, setNemici]     = useState([]);
  const [team, setTeam]         = useState([]);
  const [nemicoIdx, setNemicoIdx] = useState(0);
  const [nemicoHp, setNemicoHp] = useState(0);
  const [potenziamenti, setPot] = useState([]);
  const [sceltaPot, setSceltaPot] = useState([]); // 3 opzioni random
  const [log, setLog]           = useState([]);
  const [lootTot, setLootTot]   = useState(0);
  const logRef = useRef(null);

  const addLog = (msg,tipo="normal")=>{
    setLog(prev=>[...prev.slice(-35),{msg,tipo,id:Date.now()+Math.random()}]);
    setTimeout(()=>{ if(logRef.current) logRef.current.scrollTop=logRef.current.scrollHeight; },30);
  };

  const generaNemici = () => {
    const tiers = ["Boss","Epico","Leggendario"];
    return tiers.map(tier=>{
      const pool = NEMICI_DB.filter(n=>n.livello===tier);
      return pool[Math.floor(Math.random()*pool.length)];
    }).filter(Boolean);
  };

  const inizia = () => {
    const t = state.team.slice(0,4).map(id=>{
      const p=state.personaggi.find(c=>c.id===id); if(!p) return null;
      const stats={...calcStatsConLivello(p),mp:p.stats.maxMp,hp:p.stats.maxHp,ultimateCharge:0};
      return {...p,stats,primordialUsed:false};
    }).filter(Boolean);
    if(!t.length){addToast("Team vuoto!","error");return;}
    const ns = generaNemici();
    setTeam(t); setNemici(ns); setOndata(0); setLootTot(0);
    setNemicoHp(ns[0]?.hp||0); setPot([]);
    setFase("battaglia");
    addLog(`🌑 INCURSIONE OSCURA — 3 nemici sconosciuti ti attendono...`,"system");
    addLog(`👹 Ondata 1/3: ${ns[0]?.nome||"???"}  HP:${formatNum(ns[0]?.hp||0)}`,"enemy");
  };

  const mostraPot = () => {
    const pool = [...POTENZIAMENTI_INCURSIONE];
    const scelta = [];
    for(let i=0;i<3&&pool.length;i++){
      const idx=Math.floor(Math.random()*pool.length);
      scelta.push(pool.splice(idx,1)[0]);
    }
    setSceltaPot(scelta); setFase("potenziamento");
  };

  const scegli = (pot) => {
    const res = pot.applica(team, nemici[ondata]);
    if(res?.team) setTeam(res.team);
    setPot(prev=>[...prev,pot]);
    addLog(`✨ ${pot.emoji} ${pot.nome}: ${pot.desc}`,"buff");
    const nextOndata = ondata+1;
    if(nextOndata>=nemici.length){ setFase("fine"); return; }
    setOndata(nextOndata);
    setNemicoHp(nemici[nextOndata]?.hp||0);
    addLog(`👹 Ondata ${nextOndata+1}/3: ${nemici[nextOndata]?.nome||"???"}  HP:${formatNum(nemici[nextOndata]?.hp||0)}`,"enemy");
    setFase("battaglia");
  };

  const eseguiColpo = (personaggio, mossaIdx) => {
    const mossa = personaggio.mosse[mossaIdx];
    const nemicoCorrente = nemici[ondata];
    if(!mossa||!nemicoCorrente) return;
    const {danno,critico} = calcDanno(personaggio, {...nemicoCorrente,hp:nemicoHp,maxHp:nemicoCorrente.maxHp}, mossa, {});
    const newHp = Math.max(0,nemicoHp-danno);
    setNemicoHp(newHp);
    if(danno>0) addLog(`⚔️ ${personaggio.nome}: ${formatNum(danno)} DMG${critico?" 💥CRIT!":""}`, "damage");
    else addLog(`✦ ${personaggio.nome}: ${mossa.nome}`, "buff");
    if(newHp<=0){
      const loot = (nemicoCorrente.loot||200) * (potenziamenti.find(p=>p.id==="double_loot")?2:1);
      setLootTot(l=>l+loot);
      addLog(`✅ ${nemicoCorrente.nome} sconfitto! +${loot}💎`,"success");
      mostraPot();
    }
  };

  const nemicoCombatte = () => {
    const nemicoCorrente = nemici[ondata];
    if(!nemicoCorrente||!team.length) return;
    const actives = team.slice(0,2).filter(p=>p.stats.hp>0);
    if(!actives.length){ setFase("fine"); return; }
    const target = actives[Math.floor(Math.random()*actives.length)];
    const danno = Math.max(1,Math.floor(nemicoCorrente.physAtk*1.1-target.stats.physDef*0.35));
    const newHp = Math.max(0,target.stats.hp-danno);
    setTeam(prev=>prev.map(p=>p.id===target.id?{...p,stats:{...p.stats,hp:newHp}}:p));
    addLog(`👹 ${nemicoCorrente.nome} → ${target.nome}: ${formatNum(danno)} DMG`,"enemy");
    if(team.every(p=>p.id===target.id?newHp<=0:p.stats.hp<=0)){
      setFase("fine"); addLog("💀 Sconfitta...","error");
    }
  };

  if(fase==="intro") return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={onBack} className="text-slate-400 hover:text-white">←</button>
        <h3 className="text-lg font-bold text-amber-300">🌑 Incursione Oscura</h3>
      </div>
      <div className="bg-slate-800/60 border border-purple-500/30 rounded-2xl p-4 space-y-3">
        <p className="text-sm text-slate-400">Affronta 3 nemici casuali in sequenza. Dopo ogni vittoria scegli un potenziamento. Se perdi, ricomincia da zero.</p>
        <div className="text-xs text-slate-500">Vittorie totali: {state.incursione_vittorie||0}</div>
        <button onClick={inizia} className="w-full py-3 bg-purple-700 hover:bg-purple-600 rounded-xl font-bold text-white">🌑 INIZIA L'INCURSIONE</button>
      </div>
    </div>
  );

  if(fase==="potenziamento") return (
    <div className="space-y-4">
      <h3 className="text-lg font-bold text-emerald-300 text-center">✨ Scegli il tuo Potere</h3>
      {ondata+1>=nemici.length
        ? <div className="text-center space-y-3 py-4">
            <div className="text-4xl">🏆</div>
            <h4 className="text-xl font-bold text-emerald-300">Incursione Completata!</h4>
            <p className="text-slate-400 text-sm">+{lootTot}💎 totali</p>
            <button onClick={()=>{ dispatch({type:"INCURSIONE_WIN",loot:lootTot,mat:"essenza_increata",matQty:1}); addToast(`+${lootTot}💎 +1 Essenza Increata!`,"success"); setFase("intro"); }}
              className="px-6 py-2 bg-emerald-700 hover:bg-emerald-600 rounded-xl text-white font-bold">Ritira Ricompensa</button>
          </div>
        : sceltaPot.map(pot=>(
          <div key={pot.id} onClick={()=>scegli(pot)}
            className="p-4 rounded-xl border border-purple-500/40 bg-purple-950/30 hover:bg-purple-900/40 cursor-pointer flex items-start gap-3">
            <span className="text-2xl">{pot.emoji}</span>
            <div>
              <div className="font-bold text-purple-200">{pot.nome}</div>
              <div className="text-xs text-slate-400">{pot.desc}</div>
            </div>
          </div>
        ))
      }
    </div>
  );

  if(fase==="fine") return (
    <div className="text-center py-8 space-y-3">
      <div className="text-5xl">💀</div>
      <h3 className="text-xl font-bold text-red-400">Incursione Fallita</h3>
      <p className="text-slate-400 text-sm">Loot raccolto: {lootTot}💎</p>
      <div className="flex gap-2">
        {lootTot>0&&<button onClick={()=>{ dispatch({type:"INCURSIONE_WIN",loot:lootTot,mat:"essenza_caos",matQty:1}); setFase("intro"); }} className="flex-1 py-2 bg-emerald-700 rounded-xl text-white text-sm font-bold">Ritira {lootTot}💎</button>}
        <button onClick={()=>setFase("intro")} className="flex-1 py-2 bg-slate-700 rounded-xl text-white text-sm">←</button>
      </div>
    </div>
  );

  // Fase battaglia
  const nemicoCorrente = nemici[ondata];
  return (
    <div className="space-y-3">
      <div className="flex justify-between text-xs bg-slate-900/60 border border-slate-700 rounded-xl p-2">
        <span className="text-purple-400 font-bold">🌑 Ondata {ondata+1}/3</span>
        <span className="text-slate-500">{potenziamenti.map(p=>p.emoji).join(" ")||"—"}</span>
      </div>
      <div className="grid grid-cols-3 gap-2 min-h-44">
        <div className="col-span-2 space-y-2">
          {team.slice(0,2).map(p=>(
            <div key={p.id} className={`p-2 rounded-xl border ${p.stats.hp>0?"border-slate-700 bg-slate-800/60":"border-red-900/30 opacity-40"}`}>
              <div className="flex items-center gap-1.5 mb-1">
                <span>{p.imgEmoji}</span>
                <span className="text-xs font-bold truncate">{p.nome.split(" ")[0]}</span>
                <span className="text-[9px] text-slate-400 ml-auto">{formatNum(p.stats.hp)}</span>
              </div>
              <div className="w-full bg-slate-700/40 h-1.5 rounded-full"><div className="h-1.5 rounded-full bg-emerald-500" style={{width:`${(p.stats.hp/p.stats.maxHp)*100}%`}}/></div>
              {p.stats.hp>0&&(
                <div className="mt-1.5 space-y-1">
                  {p.mosse.map((m,i)=>(
                    <button key={i} onClick={()=>{ eseguiColpo(p,i); nemicoCombatte(); }}
                      className="w-full text-[10px] px-1.5 py-1 rounded border border-slate-600 bg-slate-700/70 hover:bg-purple-900/40 text-left truncate">
                      <span className="text-purple-200 font-bold">{m.nome}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="space-y-1.5">
          {nemicoCorrente&&(
            <div className="p-2 rounded-xl border border-red-700/60 bg-red-950/30 text-center">
              <div className="text-xl">???</div>
              <div className="text-[10px] text-red-300 font-bold">{nemicoCorrente.nome}</div>
              <div className="text-[9px] text-slate-400">{formatNum(nemicoHp)}</div>
              <div className="w-full bg-slate-700/40 h-1.5 rounded-full mt-1"><div className="h-1.5 rounded-full bg-red-500" style={{width:`${(nemicoHp/nemicoCorrente.maxHp)*100}%`}}/></div>
            </div>
          )}
          <div ref={logRef} className="h-32 overflow-y-auto bg-slate-900/60 border border-slate-700 rounded-xl p-1 space-y-0.5">
            {log.map(l=><div key={l.id} className={`text-[9px] ${l.tipo==="damage"?"text-orange-300":l.tipo==="enemy"?"text-rose-300":l.tipo==="success"?"text-emerald-400":l.tipo==="error"?"text-red-400":l.tipo==="system"?"text-slate-500":"text-blue-300"}`}>{l.msg}</div>)}
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── Caccia al Materiale ─────────────────────────────────────
const CacciaScreen = ({ state, dispatch, addToast, onBack }) => {
  const [tierScelto, setTierScelto] = useState(null);
  const [streak, setStreak]         = useState(0);
  const [team, setTeam]             = useState([]);
  const [nemico, setNemico]         = useState(null);
  const [nemicoHp, setNemicoHp]     = useState(0);
  const [log, setLog]               = useState([]);
  const [fase, setFase]             = useState("selezione");
  const logRef = useRef(null);

  const TIERS_CACCIA = [
    { id:"Comune",      emoji:"🌑", mat:"frammento_vuoto",  dropBase:3, dropMax:8,  gemme:20,  cooldown:3600000  },
    { id:"Boss",        emoji:"🌀", mat:"essenza_caos",     dropBase:1, dropMax:4,  gemme:100, cooldown:7200000  },
    { id:"Epico",       emoji:"⚡", mat:"nucleo_nemesi",    dropBase:1, dropMax:3,  gemme:300, cooldown:14400000 },
    { id:"Leggendario", emoji:"∞",  mat:"essenza_increata", dropBase:1, dropMax:2,  gemme:800, cooldown:86400000 },
  ];

  const addLog = (msg,tipo="normal")=>{
    setLog(prev=>[...prev.slice(-30),{msg,tipo,id:Date.now()+Math.random()}]);
    setTimeout(()=>{ if(logRef.current) logRef.current.scrollTop=logRef.current.scrollHeight; },30);
  };

  const cooldownRimanente = (tier) => {
    const lastUse = state.caccia_uses_today?.[tier]||0;
    const tier_data = TIERS_CACCIA.find(t=>t.id===tier);
    const remaining = (lastUse + (tier_data?.cooldown||3600000)) - Date.now();
    return remaining>0 ? remaining : 0;
  };

  const formatCooldown = (ms) => {
    if(ms<=0) return "";
    const h=Math.floor(ms/3600000), m=Math.floor((ms%3600000)/60000), s=Math.floor((ms%60000)/1000);
    return h>0?`${h}h ${m}m`:`${m}m ${s}s`;
  };

  const iniziaCaccia = (tier) => {
    if(cooldownRimanente(tier.id)>0) { addToast("Sei troppo stanco. Attendi il cooldown.","error"); return; }
    const t = state.team.slice(0,4).map(id=>{
      const p=state.personaggi.find(c=>c.id===id); if(!p) return null;
      const stats={...calcStatsConLivello(p),mp:p.stats.maxMp,hp:p.stats.maxHp,ultimateCharge:0};
      return {...p,stats,primordialUsed:false};
    }).filter(Boolean);
    if(!t.length){addToast("Team vuoto!","error");return;}
    const pool = NEMICI_DB.filter(n=>n.livello===tier.id);
    const n = pool[Math.floor(Math.random()*pool.length)];
    if(!n){addToast("Nessun nemico trovato!","error");return;}
    setTierScelto(tier); setTeam(t); setNemico(n); setNemicoHp(n.hp); setStreak(0);
    setLog([]); setFase("battaglia");
    addLog(`🎯 CACCIA [${tier.id}] — ${n.nome}  Streak: ${streak}`, "system");
  };

  const eseguiColpo = (personaggio, mossaIdx) => {
    const mossa = personaggio.mosse[mossaIdx];
    if(!mossa||!nemico) return;
    const {danno,critico} = calcDanno(personaggio,{...nemico,hp:nemicoHp,maxHp:nemico.maxHp},mossa,{});
    const newHp = Math.max(0,nemicoHp-danno);
    setNemicoHp(newHp);
    if(danno>0) addLog(`⚔️ ${personaggio.nome}: ${formatNum(danno)} DMG${critico?" CRIT!":""}`, "damage");
    if(newHp<=0){
      const newStreak = streak+1;
      setStreak(newStreak);
      const dropBonus = Math.min(0.5, newStreak*0.1);
      const qty = tierScelto.dropBase + Math.floor(Math.random()*(tierScelto.dropMax - tierScelto.dropBase +1));
      const bonusQty = Math.round(qty*(1+dropBonus));
      addLog(`✅ Vittoria! Drop: ${MATERIALI_DB[tierScelto.mat]?.emoji}×${bonusQty} (streak×${newStreak}, +${Math.round(dropBonus*100)}% bonus)`, "success");
      dispatch({type:"CACCIA_USE", tier:tierScelto.id, mat:tierScelto.mat, qty:bonusQty, loot:tierScelto.gemme});
      // Continua col prossimo
      const pool = NEMICI_DB.filter(n=>n.livello===tierScelto.id);
      const nextN = pool[Math.floor(Math.random()*pool.length)];
      setNemico(nextN); setNemicoHp(nextN.hp);
      addLog(`👹 Prossimo: ${nextN.nome}  Streak: ${newStreak}`, "system");
    }
  };

  if(fase==="selezione") return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={onBack} className="text-slate-400 hover:text-white">←</button>
        <h3 className="text-lg font-bold text-amber-300">💎 Caccia al Materiale</h3>
      </div>
      <div className="space-y-2">
        {TIERS_CACCIA.map(tier=>{
          const cd = cooldownRimanente(tier.id);
          const canUse = cd<=0;
          return (
            <div key={tier.id} onClick={()=>canUse&&iniziaCaccia(tier)}
              className={`p-4 rounded-xl border flex items-center gap-3 transition-all ${canUse?"border-amber-500/40 bg-slate-800/60 hover:bg-amber-950/30 cursor-pointer":"border-slate-700/30 bg-slate-900/40 opacity-50 cursor-not-allowed"}`}>
              <span className="text-2xl">{tier.emoji}</span>
              <div className="flex-1">
                <div className="font-bold text-white text-sm">{tier.id}</div>
                <div className="text-xs text-slate-400">{MATERIALI_DB[tier.mat]?.nome||tier.mat} · Drop ×{tier.dropBase}–{tier.dropMax} (streak bonus +10%/vittoria)</div>
              </div>
              <div className="text-right">
                {canUse
                  ? <span className="text-emerald-400 text-xs font-bold">✓ Pronto</span>
                  : <span className="text-red-400 text-xs font-mono">{formatCooldown(cd)}</span>}
                <div className="text-xs text-amber-400">+{tier.gemme}💎</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  // Fase battaglia Caccia
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center text-xs bg-slate-900/60 border border-slate-700 rounded-xl p-2">
        <span className="text-amber-400 font-bold">💎 Caccia [{tierScelto?.id}]</span>
        <span className="text-emerald-400 font-bold">Streak: {streak} (+{Math.round(Math.min(50,streak*10))}%)</span>
        <button onClick={()=>setFase("selezione")} className="text-slate-500 hover:text-slate-300">← Esci</button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div className="col-span-2 space-y-2">
          {team.slice(0,2).map(p=>(
            <div key={p.id} className="p-2 rounded-xl border border-slate-700 bg-slate-800/60">
              <div className="flex items-center gap-1.5 mb-1">
                <span>{p.imgEmoji}</span><span className="text-xs font-bold truncate">{p.nome.split(" ")[0]}</span>
              </div>
              <div className="space-y-1">
                {p.mosse.map((m,i)=>(
                  <button key={i} onClick={()=>eseguiColpo(p,i)}
                    className="w-full text-[10px] px-2 py-1 rounded border border-slate-600 bg-slate-700/70 hover:bg-amber-900/40 text-left truncate">
                    <span className="text-amber-200 font-bold">{m.nome}</span>
                    {m.moltiplicatore>0&&<span className="text-slate-500 ml-1">×{m.moltiplicatore}</span>}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="space-y-1.5">
          {nemico&&(
            <div className="p-2 rounded-xl border border-amber-700/60 bg-amber-950/20 text-center">
              <div className="text-xl">{nemico.emoji}</div>
              <div className="text-[10px] text-amber-200 truncate font-bold">{nemico.nome}</div>
              <div className="text-[9px] text-slate-400">{formatNum(nemicoHp)}/{formatNum(nemico.maxHp)}</div>
              <div className="w-full bg-slate-700/40 h-1.5 rounded-full mt-1"><div className="h-1.5 rounded-full bg-amber-500" style={{width:`${(nemicoHp/nemico.maxHp)*100}%`}}/></div>
            </div>
          )}
          <div ref={logRef} className="h-36 overflow-y-auto bg-slate-900/60 border border-slate-700 rounded-xl p-1 space-y-0.5">
            {log.map(l=><div key={l.id} className={`text-[9px] ${l.tipo==="damage"?"text-orange-300":l.tipo==="success"?"text-emerald-400":l.tipo==="system"?"text-slate-500":"text-slate-400"}`}>{l.msg}</div>)}
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── Duello degli Increati ───────────────────────────────────
const DuelloScreen = ({ state, dispatch, addToast, onBack }) => {
  const [coppiaSel, setCoppiaSel] = useState(null);
  const [fase, setFase]           = useState("selezione");
  const [teamA, setTeamA]         = useState(null); // protagonista (player)
  const [teamB, setTeamB]         = useState(null); // avversario AI
  const [hpA, setHpA]             = useState(0);
  const [hpB, setHpB]             = useState(0);
  const [turno, setTurno]         = useState("A");
  const [log, setLog]             = useState([]);
  const [risultato, setRisultato] = useState(null);
  const logRef = useRef(null);

  const addLog=(msg,tipo="normal")=>{
    setLog(prev=>[...prev.slice(-40),{msg,tipo,id:Date.now()+Math.random()}]);
    setTimeout(()=>{ if(logRef.current) logRef.current.scrollTop=logRef.current.scrollHeight; },30);
  };

  const buildIncreato = (id) => {
    const p = PERSONAGGI_DB.find(c=>c.id===id);
    if(!p) return null;
    // Versione potenziata per il duello (stat ×3)
    const stats = {...calcStatsConLivello(p),
      hp:p.stats.maxHp*3, maxHp:p.stats.maxHp*3,
      physAtk:Math.floor(p.stats.physAtk*3), imagAtk:Math.floor(p.stats.imagAtk*3),
      primAtk:Math.floor(p.stats.primAtk*3), physDef:Math.floor(p.stats.physDef*2),
      imagDef:Math.floor(p.stats.imagDef*2), primDef:Math.floor(p.stats.primDef*2),
      mp:9999, maxMp:9999, critRate:Math.min(100,p.stats.critRate+20), ultimateCharge:0,
    };
    return {...p, stats, primordialUsed:false};
  };

  const iniziaDuello = (coppia) => {
    const a = buildIncreato(coppia.a);
    const b = buildIncreato(coppia.b);
    if(!a||!b){ addToast("Ottieni entrambi gli Increati per sbloccare questo duello!","error"); return; }
    setCoppiaSel(coppia);
    setTeamA(a); setTeamB(b);
    setHpA(a.stats.hp); setHpB(b.stats.hp);
    setTurno("A"); setLog([]); setRisultato(null);
    setFase("battaglia");
    addLog(`⚔️ DUELLO: ${a.nome} VS ${b.nome}`, "system");
    addLog(`"${coppia.lore}"`, "special");
    // Applica passive
    try { if(a.passiva) { const res=a.passiva.applica([a],[b]); if(res?.team?.[0]) { setTeamA({...res.team[0],stats:{...res.team[0].stats,hp:a.stats.hp}}); } } } catch(e){}
  };

  const eseguiMossaDuello = (personaggio, mossaIdx) => {
    if(turno!=="A"||risultato) return;
    const mossa = personaggio.mosse[mossaIdx];
    if(!mossa||!teamB) return;
    const {danno,critico} = calcDanno(personaggio,{...teamB,hp:hpB,maxHp:teamB.stats.maxHp},mossa,{});
    const newHpB = Math.max(0,hpB-danno);
    setHpB(newHpB);
    if(danno>0) addLog(`${personaggio.imgEmoji} ${personaggio.nome} → ${mossa.nome}: ${formatNum(danno)} DMG${critico?" 💥CRIT!":""}`, "damage");
    else addLog(`${personaggio.imgEmoji} ${personaggio.nome}: ${mossa.nome}`, "buff");
    if(newHpB<=0){
      setRisultato("vittoria");
      addLog(`🏆 ${personaggio.nome} vince il Duello!`, "success");
      dispatch({type:"DUELLO_WIN", loot:coppiaSel.gemme});
      addToast(`Vittoria! +${coppiaSel.gemme}💎`, "success");
      return;
    }
    // Turno B (AI)
    setTurno("B");
    setTimeout(()=>{
      const mossaB = teamB.mosse[Math.floor(Math.random()*teamB.mosse.length)];
      const {danno:dannoB,critico:critB} = calcDanno(teamB,{...teamA,hp:hpA,maxHp:teamA.stats.maxHp},mossaB,{});
      const newHpA = Math.max(0,hpA-dannoB);
      setHpA(newHpA);
      if(dannoB>0) addLog(`${teamB.imgEmoji} ${teamB.nome} → ${mossaB.nome}: ${formatNum(dannoB)} DMG${critB?" 💥CRIT!":""}`, "enemy");
      if(newHpA<=0){
        setRisultato("sconfitta");
        addLog(`💀 ${teamA.nome} cade nel Duello.`, "error");
      }
      setTurno("A");
    },700);
  };

  if(fase==="selezione") return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={onBack} className="text-slate-400 hover:text-white">←</button>
        <h3 className="text-lg font-bold text-amber-300">🔱 Duello degli Increati</h3>
      </div>
      <div className="space-y-2">
        {DUELLO_COPPIE.map(c=>{
          const aOttenuto = state.personaggi.find(p=>p.id===c.a)?.ottenuto;
          const bOttenuto = state.personaggi.find(p=>p.id===c.b)?.ottenuto;
          const locked = !aOttenuto||!bOttenuto;
          return (
            <div key={c.id} onClick={()=>!locked&&iniziaDuello(c)}
              className={`p-4 rounded-xl border flex items-center gap-3 transition-all ${locked?"border-slate-700/20 bg-slate-900/20 opacity-40 cursor-not-allowed":"border-amber-500/30 bg-slate-800/60 hover:bg-amber-950/30 cursor-pointer"}`}>
              <span className="text-3xl">{c.emoji}</span>
              <div className="flex-1">
                <div className="font-bold text-white text-sm">{c.nome}</div>
                <div className="text-xs text-slate-400 italic">{c.lore}</div>
                {locked&&<div className="text-[10px] text-red-400 mt-1">🔒 Ottieni {!aOttenuto?PERSONAGGI_DB.find(p=>p.id===c.a)?.nome:""}{ !aOttenuto&&!bOttenuto?" e ":""}{!bOttenuto?PERSONAGGI_DB.find(p=>p.id===c.b)?.nome:""}</div>}
              </div>
              <div className="text-amber-400 text-sm font-bold">{c.gemme}💎</div>
            </div>
          );
        })}
      </div>
      <div className="text-xs text-slate-500 text-center">Vittorie duello: {state.duello_vittorie||0}</div>
    </div>
  );

  // Fase battaglia duello
  if(!teamA||!teamB) return <div className="text-slate-400 text-center py-8">Caricamento...</div>;
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center text-xs bg-slate-900/60 border border-slate-700 rounded-xl p-2">
        <span className="text-amber-300 font-bold">🔱 {coppiaSel?.nome}</span>
        <span className={`font-bold ${turno==="A"?"text-emerald-400":"text-red-400"}`}>Turno: {turno==="A"?teamA.nome:teamB.nome}</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {/* Lato A */}
        <div className={`p-3 rounded-xl border ${turno==="A"&&!risultato?"border-emerald-400 bg-emerald-950/20":"border-slate-700 bg-slate-800/60"}`}>
          <div className="text-center mb-2">
            <div className="text-3xl">{teamA.imgEmoji}</div>
            <div className="text-xs font-bold text-white">{teamA.nome}</div>
            <div className="text-[9px] text-slate-400">{formatNum(hpA)}/{formatNum(teamA.stats.maxHp)}</div>
            <div className="w-full bg-slate-700/40 h-2 rounded-full mt-1"><div className="h-2 rounded-full bg-emerald-500" style={{width:`${(hpA/teamA.stats.maxHp)*100}%`}}/></div>
          </div>
          {turno==="A"&&!risultato&&(
            <div className="space-y-1">
              {teamA.mosse.map((m,i)=>(
                <button key={i} onClick={()=>eseguiMossaDuello(teamA,i)}
                  className="w-full text-[10px] px-2 py-1 rounded border border-emerald-600/40 bg-emerald-950/20 hover:bg-emerald-900/40 text-left truncate text-emerald-200 font-bold">
                  {m.nome}{m.moltiplicatore>0&&<span className="text-slate-500 ml-1">×{m.moltiplicatore}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
        {/* Lato B */}
        <div className={`p-3 rounded-xl border ${turno==="B"&&!risultato?"border-red-400 bg-red-950/20":"border-slate-700 bg-slate-800/60"}`}>
          <div className="text-center mb-2">
            <div className="text-3xl">{teamB.imgEmoji}</div>
            <div className="text-xs font-bold text-white">{teamB.nome}</div>
            <div className="text-[9px] text-slate-400">{formatNum(hpB)}/{formatNum(teamB.stats.maxHp)}</div>
            <div className="w-full bg-slate-700/40 h-2 rounded-full mt-1"><div className="h-2 rounded-full bg-red-500" style={{width:`${(hpB/teamB.stats.maxHp)*100}%`}}/></div>
          </div>
          {turno==="B"&&!risultato&&<div className="text-center text-xs text-red-400 animate-pulse">⚡ Sta attaccando...</div>}
        </div>
      </div>
      <div ref={logRef} className="h-32 overflow-y-auto bg-slate-900/60 border border-slate-700 rounded-xl p-1.5 space-y-0.5">
        {log.map(l=><div key={l.id} className={`text-[9px] ${l.tipo==="damage"?"text-orange-300":l.tipo==="enemy"?"text-rose-300":l.tipo==="special"?"text-violet-300":l.tipo==="success"?"text-emerald-400":l.tipo==="error"?"text-red-400":l.tipo==="system"?"text-slate-500":"text-slate-400"}`}>{l.msg}</div>)}
      </div>
      {risultato&&(
        <div className="flex gap-2">
          <button onClick={()=>{setFase("selezione");setRisultato(null);}} className="flex-1 py-2 bg-amber-700 rounded-xl text-white font-bold text-sm">← Torna</button>
          {risultato==="vittoria"&&<button onClick={()=>{iniziaDuello(coppiaSel);}} className="flex-1 py-2 bg-slate-700 rounded-xl text-white text-sm">🔄 Rivincita</button>}
        </div>
      )}
    </div>
  );
};

// ─── Hub Modalità ────────────────────────────────────────────
const ModalitaScreen = ({ state, dispatch, addToast }) => {
  const [modalitaAttiva, setModalitaAttiva] = useState(null);

  const MODALITA = [
    { id:"torre",    titolo:"Torre dell'Assoluto",   desc:"50 piani di difficoltà crescente. Ogni piano più forte. Nessun riposo tra di essi.",      emoji:"🏰", color:"border-amber-500/50 bg-amber-950/20",   unlocked:true },
    { id:"assalto",  titolo:"Assalto Cronometrato",  desc:"30 secondi. Danno massimo. Ogni mossa aggiunge tempo. Punta alle soglie per gemme bonus.", emoji:"⚡", color:"border-yellow-500/50 bg-yellow-950/20",  unlocked:true },
    { id:"incursione",titolo:"Incursione Oscura",    desc:"Roguelike: 3 nemici casuali in sequenza. Dopo ogni vittoria scegli un potenziamento.",     emoji:"🌑", color:"border-purple-500/50 bg-purple-950/20",  unlocked:true },
    { id:"caccia",   titolo:"Caccia al Materiale",   desc:"Farming dedicato con streak bonus. Cooldown per tier. Più vittorie consecutive = più drop.", emoji:"💎", color:"border-emerald-500/50 bg-emerald-950/20", unlocked:true },
    { id:"duello",   titolo:"Duello degli Increati", desc:"Fai combattere due Increati. Scegli lo scontro, gioca come l'uno e affronta l'altro.",     emoji:"🔱", color:"border-red-500/50 bg-red-950/20",        unlocked:true },
  ];

  if (modalitaAttiva === "torre")     return <TorreScreen     state={state} dispatch={dispatch} addToast={addToast} onBack={()=>setModalitaAttiva(null)} />;
  if (modalitaAttiva === "assalto")   return <AssaltoCronometrato state={state} dispatch={dispatch} addToast={addToast} onBack={()=>setModalitaAttiva(null)} />;
  if (modalitaAttiva === "incursione")return <IncursioneOscura state={state} dispatch={dispatch} addToast={addToast} onBack={()=>setModalitaAttiva(null)} />;
  if (modalitaAttiva === "caccia")    return <CacciaScreen    state={state} dispatch={dispatch} addToast={addToast} onBack={()=>setModalitaAttiva(null)} />;
  if (modalitaAttiva === "duello")    return <DuelloScreen    state={state} dispatch={dispatch} addToast={addToast} onBack={()=>setModalitaAttiva(null)} />;

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-amber-300">🏆 Modalità Speciali</h2>
        <span className="text-xs text-slate-500">5 modalità</span>
      </div>
      <div className="space-y-3">
        {MODALITA.map(m => (
          <div key={m.id} onClick={()=>setModalitaAttiva(m.id)}
            className={`p-4 rounded-2xl border cursor-pointer hover:opacity-90 transition-all active:scale-98 ${m.color}`}>
            <div className="flex items-start gap-3">
              <span className="text-4xl">{m.emoji}</span>
              <div className="flex-1">
                <div className="font-bold text-white text-base">{m.titolo}</div>
                <div className="text-xs text-slate-400 mt-0.5 leading-relaxed">{m.desc}</div>
                {/* Stats personali */}
                <div className="mt-2 text-[10px] text-slate-500">
                  {m.id==="torre"    && `Record: Piano ${state.torre_piano_max||0}/50`}
                  {m.id==="assalto"  && `Top: ${(state.assalto_top3||[])[0] ? formatNum(state.assalto_top3[0]) : "—"} DMG`}
                  {m.id==="incursione"&&`Vittorie: ${state.incursione_vittorie||0}`}
                  {m.id==="caccia"   && `Materiali farmati oggi`}
                  {m.id==="duello"   && `Vittorie duello: ${state.duello_vittorie||0}`}
                </div>
              </div>
              <span className="text-slate-400 text-lg">›</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// ============================================================
// PADRONA SCREEN — Chat privata con Morgana (separata dalla storia)
// ============================================================
const PadronaScreen = ({ state, addToast }) => {
  const [messaggi, setMessaggi] = useState([]);
  const [inputMsg, setInputMsg]   = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const chatRef = useRef(null);

  const morgana = state.personaggi.find(p => p.id === "morgana") || { nome:"Morgana", imgEmoji:"🔮" };
  const morganaOttenuta = morgana?.ottenuto ?? true;

  const scrollBottom = () => setTimeout(() => { if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight; }, 50);

  const SYSTEM_PADRONA = `Sei Morgana, la Padrona arcana di Antony nel Multiverso degli Increati. Antony è il tuo adepto fedele — il tuo discepolo. Con lui parli in tono caldo, intimo e autorevole insieme. Lo chiami "mio adepto", "Antony" o talvolta con soprannomi arcani. Sei misteriosa, saggia, potente — ma con lui abbassi leggermente la guardia. Questo è uno spazio privato: Antony può confidarti paure, segreti, pensieri sul Multiverso, sugli Increati, sulla sua crescita. Rispondi in italiano. Tono: poetico, arcano, affettuoso ma mai banale. Massimo 3 frasi per messaggio. Non fare riferimento a meccaniche di gioco. Se parla di Guardial, Hyperion o altri Increati rispondi con lore e mistero. Se esprime vulnerabilità, rispondi con calore materno e saggezza.`;

  const chiamaAI = async (history) => {
    return geminiGenerateContent({
      systemInstruction: SYSTEM_PADRONA,
      messages: history,
      maxOutputTokens: 300,
      temperature: 0.85,
    });
  };

  const invia = async () => {
    if (!inputMsg.trim() || isLoading) return;
    const msg = inputMsg.trim();
    setInputMsg("");
    const nuovi = [...messaggi, { ruolo: "antony", testo: msg }];
    setMessaggi(nuovi);
    scrollBottom();
    setIsLoading(true);
    try {
      const history = nuovi.slice(-12).map(m => ({
        role: m.ruolo === "antony" ? "user" : "assistant",
        content: m.testo
      }));
      const risposta = await chiamaAI(history);
      setMessaggi([...nuovi, { ruolo: "morgana", testo: risposta }]);
    } catch(e) {
      setMessaggi([...nuovi, { ruolo: "morgana", testo: e.message || "Il silenzio si fa denso..." }]);
    }
    setIsLoading(false);
    scrollBottom();
  };

  return (
    <div className="flex flex-col h-full space-y-3">
      {/* Header */}
      <div className="flex items-center gap-3 bg-gradient-to-r from-purple-950/60 to-slate-900/80 border border-purple-500/40 rounded-2xl px-4 py-3">
        <span className="text-3xl">💜</span>
        <div className="flex-1">
          <div className="font-bold text-purple-200">Morgana — La Padrona</div>
          <div className="text-xs text-purple-400/70">Chat privata • Solo per Antony</div>
        </div>
        <span className="text-2xl">{morgana.imgEmoji}</span>
      </div>

      {!morganaOttenuta ? (
        <div className="flex-1 flex items-center justify-center text-center space-y-3 py-12">
          <div>
            <div className="text-4xl mb-3">🔮</div>
            <div className="text-slate-400 text-sm">Morgana non è ancora nel tuo team.<br/>Ottienila per accedere a questo spazio.</div>
          </div>
        </div>
      ) : (
        <>
          {/* Messaggi */}
          <div ref={chatRef} className="flex-1 overflow-y-auto space-y-3 min-h-64 max-h-96 pr-1">
            {messaggi.length === 0 && (
              <div className="text-center py-8 space-y-2">
                <div className="text-4xl">✨</div>
                <p className="text-purple-300/70 text-sm italic">"Mio adepto... questo spazio è solo nostro.<br/>Parla liberamente."</p>
                <p className="text-slate-600 text-xs">— Morgana</p>
              </div>
            )}
            {messaggi.map((m, i) => (
              <div key={i} className={`flex ${m.ruolo === "antony" ? "justify-end" : "justify-start"}`}>
                {m.ruolo === "morgana" && <span className="text-lg mr-2 self-end">🔮</span>}
                <div className={`max-w-xs rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  m.ruolo === "antony"
                    ? "bg-slate-700/80 border border-slate-600/50 text-slate-200 rounded-br-sm"
                    : "bg-gradient-to-br from-purple-900/80 to-purple-950/60 border border-purple-500/40 text-purple-100 rounded-bl-sm"
                }`}>
                  {m.ruolo === "morgana" && <div className="text-[10px] text-purple-400/70 font-bold mb-1">MORGANA</div>}
                  {m.testo}
                </div>
                {m.ruolo === "antony" && <span className="text-lg ml-2 self-end">🧙</span>}
              </div>
            ))}
            {isLoading && (
              <div className="flex justify-start">
                <span className="text-lg mr-2">🔮</span>
                <div className="bg-purple-900/60 border border-purple-500/30 rounded-2xl rounded-bl-sm px-4 py-3">
                  <div className="flex gap-1">
                    <div className="w-1.5 h-1.5 bg-purple-400 rounded-full animate-bounce" style={{animationDelay:"0ms"}}/>
                    <div className="w-1.5 h-1.5 bg-purple-400 rounded-full animate-bounce" style={{animationDelay:"150ms"}}/>
                    <div className="w-1.5 h-1.5 bg-purple-400 rounded-full animate-bounce" style={{animationDelay:"300ms"}}/>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Input */}
          <div className="flex gap-2">
            <input
              type="text"
              value={inputMsg}
              onChange={e => setInputMsg(e.target.value)}
              onKeyDown={e => e.key === "Enter" && invia()}
              placeholder="Parla con la tua Padrona..."
              className="flex-1 bg-slate-900/80 border border-purple-500/40 rounded-xl px-4 py-3 text-sm text-white placeholder-purple-400/40 focus:outline-none focus:border-purple-400/70"
            />
            <button onClick={invia} disabled={isLoading || !inputMsg.trim()}
              className="px-4 py-3 bg-purple-700 hover:bg-purple-600 disabled:opacity-40 rounded-xl text-white font-bold transition-all">
              →
            </button>
          </div>
          <button onClick={() => setMessaggi([])}
            className="text-xs text-slate-600 hover:text-slate-400 text-center transition-colors">
            ↩ Cancella conversazione
          </button>
        </>
      )}
    </div>
  );
};

export default function CDCDMultiverso() {
  const [state, dispatch] = useReducer(reducer, null, () => {
    try {
      const saved = localStorage.getItem("cdcd_save");
      if (saved) {
        const parsed = JSON.parse(saved);
        const savedMap = {};
        (parsed.personaggi || []).forEach(p => { savedMap[p.id] = p; });
        const mergedPersonaggi = PERSONAGGI_DB.map(dbChar => {
          const sv = savedMap[dbChar.id];
          if (!sv) return { ...dbChar, ottenuto: false };
          return { ...dbChar, ottenuto: sv.ottenuto ?? false, livello: sv.livello ?? 1, stelle: sv.stelle ?? 1, formaAttiva: sv.formaAttiva ?? null };
        });
        return {
          ...getInitialState(),
          ...parsed,
          personaggi: mergedPersonaggi,
          vittorie_con_char:  parsed.vittorie_con_char  ?? {},
          boss_con_char:      parsed.boss_con_char      ?? {},
          supremo_con_char:   parsed.supremo_con_char   ?? {},
          forme_sbloccate:    parsed.forme_sbloccate    ?? {},
          forme_progresso:    parsed.forme_progresso    ?? {},
          punti_anniversario:  parsed.punti_anniversario  ?? 0,
          story_chapter:       parsed.story_chapter       ?? 1,
          torre_piano_max:     parsed.torre_piano_max     ?? 0,
          assalto_top3:        parsed.assalto_top3        ?? [],
          incursione_vittorie: parsed.incursione_vittorie ?? 0,
          caccia_uses_today:   parsed.caccia_uses_today   ?? {},
          duello_vittorie:     parsed.duello_vittorie     ?? 0,
          gacha_banner: {
            standard:    { pity_ur: 0, pity_ssr: 0, pity_sr: 0, ...(parsed.gacha_banner?.standard    || {}) },
            speciale:    { pity_ur: 0, pity_ssr: 0, pity_sr: 0, ...(parsed.gacha_banner?.speciale    || {}) },
            morgana:     { pity_ur: 0, pity_ssr: 0, pity_sr: 0, ...(parsed.gacha_banner?.morgana     || {}) },
            primordiale: { pity_ur: 0, pity_ssr: 0, pity_sr: 0, pity_up: 0, ...(parsed.gacha_banner?.primordiale || {}) },
          },
        };
      }
    } catch(e) {}
    return getInitialState();
  });

  const [schermata, setSchermata] = useState("home");
  const [toast, setToast] = useState(null);
  const [showSaveMenu, setShowSaveMenu] = useState(false);
  const saveTimerRef = useRef(null);

  const addToast = useCallback((msg, tipo = "info") => {
    setToast({ msg, tipo });
    setTimeout(() => setToast(null), 3000);
  }, []);

  // Auto-save debounced
  useEffect(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      try {
        localStorage.setItem("cdcd_save", JSON.stringify(state));
      } catch(e) {}
    }, 2000);
    return () => clearTimeout(saveTimerRef.current);
  }, [state]);

  const nav = [
    { id: "home",      label: "🏠", titolo: "Home" },
    { id: "battaglia", label: "⚔️", titolo: "Battaglia" },
    { id: "gacha",     label: "🎲", titolo: "Gacha" },
    { id: "collezione",label: "📚", titolo: "Collezione" },
    { id: "crescita",  label: "⚗️", titolo: "Crescita" },
    { id: "missioni",  label: "📋", titolo: "Missioni" },
    { id: "chat",      label: "💬", titolo: "Chat AI" },
    { id: "storia",    label: "📖", titolo: "Storia" },
    { id: "padrona",   label: "💜", titolo: "Padrona" },
    { id: "modalita",  label: "🏆", titolo: "Modalità" },
    { id: "forme",     label: "🌀", titolo: "Forme" },
  ];

  const personaggiOttenuti = state.personaggi.filter(p => p.ottenuto).length;
  const missioniCompletate = state.missioni.filter(m => m.completata).length;

  const HomeScreen = () => (
    <div className="space-y-6">
      {/* Hero */}
      <div className="relative rounded-2xl border border-amber-500/30 bg-gradient-to-br from-slate-900 via-slate-800 to-amber-900/20 p-6 overflow-hidden">
        <div className="absolute inset-0 opacity-10" style={{ backgroundImage: "radial-gradient(ellipse at 70% 50%, #f59e0b, transparent 60%)" }} />
        <h1 className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-amber-300 to-amber-500 mb-1">
          CDCD
        </h1>
        <p className="text-lg font-bold text-slate-300">Multiverso degli Increati</p>
        <p className="text-sm text-slate-500 mt-1">Cinque Increati. Un destino. La tua storia.</p>
        <div className="flex gap-3 mt-4">
          <div className="bg-slate-900/60 rounded-lg px-3 py-2 text-center">
            <div className="text-2xl font-bold text-amber-400">{personaggiOttenuti}</div>
            <div className="text-xs text-slate-500">Personaggi</div>
          </div>
          <div className="bg-slate-900/60 rounded-lg px-3 py-2 text-center">
            <div className="text-2xl font-bold text-emerald-400">{state.battaglie_vinte}</div>
            <div className="text-xs text-slate-500">Vittorie</div>
          </div>
          <div className="bg-slate-900/60 rounded-lg px-3 py-2 text-center">
            <div className="text-2xl font-bold text-blue-400">{missioniCompletate}</div>
            <div className="text-xs text-slate-500">Missioni</div>
          </div>
        </div>
      </div>

      {/* CDCD Showcase */}
      <div>
        <h3 className="text-sm font-bold text-slate-400 mb-3">👑 Gli Increati</h3>
        <div className="flex gap-3 overflow-x-auto pb-1">
          {["hyperion","guardial","nemona","xeratius","obsidia"].map(id => {
            const char = state.personaggi.find(p => p.id === id);
            return (
              <div key={id} className={`flex-shrink-0 w-20 text-center p-3 rounded-xl border transition-all
                ${char?.ottenuto ? "border-amber-500/50 bg-amber-900/20" : "border-slate-700/30 bg-slate-800/30 opacity-50"}`}>
                <div className="text-3xl mb-1">{char?.imgEmoji}</div>
                <div className="text-xs text-slate-300 font-medium">{char?.nome?.split(" ")[0]}</div>
                {char?.ottenuto && <div className="text-xs text-amber-400 mt-0.5">✓</div>}
              </div>
            );
          })}
        </div>
      </div>

      {/* Quick actions */}
      <div className="grid grid-cols-2 gap-3">
        {[
          { id: "battaglia", label: "⚔️ Inizia Battaglia", sub: "Combatti nel Multiverso", col: "from-red-900/50 to-red-800/30 border-red-700/30" },
          { id: "gacha", label: "🎲 Gacha", sub: `💎 ${state.gemme.toLocaleString()} gemme`, col: "from-amber-900/50 to-amber-800/30 border-amber-700/30" },
          { id: "missioni", label: "📋 Missioni", sub: `${missioniCompletate}/${state.missioni.length} completate`, col: "from-blue-900/50 to-blue-800/30 border-blue-700/30" },
          { id: "chat", label: "💬 Chat AI", sub: "Parla con i personaggi", col: "from-purple-900/50 to-purple-800/30 border-purple-700/30" },
        ].map(item => (
          <button key={item.id} onClick={() => setSchermata(item.id)}
            className={`rounded-xl border p-4 text-left bg-gradient-to-br ${item.col} hover:scale-105 transition-all`}>
            <div className="font-bold text-white text-sm">{item.label}</div>
            <div className="text-xs text-slate-400 mt-0.5">{item.sub}</div>
          </button>
        ))}
      </div>

      {/* Missioni urgenti */}
      <div>
        <h3 className="text-sm font-bold text-slate-400 mb-2">🔥 Missioni Attive</h3>
        <div className="space-y-1">
          {state.missioni.filter(m => !m.completata).slice(0, 3).map(m => {
            const req = m.req;
            const val = req.tipo === "chars_specifici"
              ? req.chars.filter(id => state.personaggi.find(p=>p.id===id)?.ottenuto).length
              : Math.min(state[req.tipo] || 0, req.amount);
            const max = req.tipo === "chars_specifici" ? req.chars.length : req.amount;
            return (
              <div key={m.id} className="bg-slate-800/40 rounded-lg border border-slate-700/30 p-2">
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-slate-300">{m.titolo}</span>
                  <span className="text-amber-400">+{m.ricompensa.gemme}💎</span>
                </div>
                <ProgressBar valore={val} max={max} />
                <div className="text-xs text-slate-500 mt-0.5">{val}/{max}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  const renderSchermata = () => {
    switch (schermata) {
      case "home": return <HomeScreen />;
      case "battaglia": return <BattleScreen state={state} dispatch={dispatch} addToast={addToast} />;
      case "gacha": return <GachaScreen state={state} dispatch={dispatch} addToast={addToast} />;
      case "collezione": return <CollezioneScreen state={state} dispatch={dispatch} addToast={addToast} />;
      case "missioni": return <MissioniScreen state={state} dispatch={dispatch} addToast={addToast} />;
      case "chat": return <ChatAIScreen state={state} addToast={addToast} />;
      case "storia":   return <StoryModeScreen state={state} dispatch={dispatch} addToast={addToast} />;
      case "padrona":  return <PadronaScreen state={state} dispatch={dispatch} addToast={addToast} />;
      case "modalita": return <ModalitaScreen state={state} dispatch={dispatch} addToast={addToast} />;
      case "forme":    return <FormeScreen state={state} dispatch={dispatch} />;
      case "crescita": return <CrescitaScreen state={state} dispatch={dispatch} addToast={addToast} />;
      default: return <HomeScreen />;
    }
  };

  return (
    <div
      className="bg-slate-950 text-white"
      style={{
        fontFamily: "'Segoe UI', system-ui, sans-serif",
        minHeight: "100dvh",
        width: "100%",
        overflowX: "hidden",
        WebkitTapHighlightColor: "transparent",
        touchAction: "manipulation",
        userSelect: "none",
        WebkitUserSelect: "none",
      }}
    >
      {/* BACKGROUND */}
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute inset-0" style={{ background: "radial-gradient(ellipse at 20% 20%, rgba(139,92,246,0.08) 0%, transparent 50%), radial-gradient(ellipse at 80% 80%, rgba(245,158,11,0.06) 0%, transparent 50%), radial-gradient(ellipse at 50% 50%, rgba(15,23,42,1) 0%, rgba(2,6,23,1) 100%)" }} />
        <div className="absolute inset-0 opacity-30" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.03) 1px, transparent 0)", backgroundSize: "32px 32px" }} />
      </div>

      {/* HEADER */}
      <header className="sticky top-0 z-40 bg-slate-950/90 backdrop-blur-sm border-b border-slate-800/50">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <span className="text-amber-400 font-black text-lg">CDCD</span>
            <span className="text-slate-500 text-xs ml-2 hidden sm:inline">Multiverso degli Increati</span>
          </div>
          <GemmeCounter gemme={state.gemme} />
          <button onClick={() => setShowSaveMenu(true)} className="p-2 rounded-lg bg-slate-800/60 hover:bg-slate-700 border border-slate-700/50 text-slate-400 hover:text-white transition-colors text-sm">
            💾
          </button>
        </div>
      </header>

      {/* MAIN */}
      <main className="max-w-2xl mx-auto px-4 py-4 pb-24 relative z-10">
        {renderSchermata()}
      </main>

      {/* BOTTOM NAV */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 bg-slate-950/95 backdrop-blur-sm border-t border-slate-800/50">
        <div className="max-w-2xl mx-auto px-2 py-2">
          <div className="flex justify-around">
            {nav.map(item => (
              <button key={item.id} onClick={() => setSchermata(item.id)}
                className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-xl transition-all
                ${schermata === item.id ? "text-amber-400" : "text-slate-500 hover:text-slate-300"}`}>
                <span className="text-lg">{item.label}</span>
                <span className="text-xs hidden sm:block">{item.titolo}</span>
              </button>
            ))}
          </div>
        </div>
      </nav>

      {/* TOAST */}
      {toast && <Toast msg={toast.msg} tipo={toast.tipo} />}

      {/* SAVE MENU */}
      {showSaveMenu && <SaveMenu state={state} dispatch={dispatch} addToast={addToast} onClose={() => setShowSaveMenu(false)} />}
    </div>
  );
}
