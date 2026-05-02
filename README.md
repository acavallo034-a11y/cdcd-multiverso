# 👑 CDCD — Multiverso degli Increati

Gioco gacha RPG basato sull'universo CDCD degli Increati.  
Stack: **Vite + React + Tailwind CSS + Gemini AI**

---

## 🚀 Setup Locale

```bash
# 1. Installa le dipendenze
npm install

# 2. Crea il file .env
cp .env.example .env
# Apri .env e inserisci la tua chiave Gemini

# 3. Avvia il server di sviluppo
npm run dev
```

Apri `http://localhost:5173` nel browser.

---

## ☁️ Deploy su Vercel (passo per passo)

### 1. Carica su GitHub
- Crea un nuovo repository su [github.com](https://github.com) (es. `cdcd-multiverso`)
- Carica **tutti** i file di questa cartella (escluso `node_modules/` e `.env`)

### 2. Collega Vercel
- Vai su [vercel.com](https://vercel.com) → accedi con GitHub
- Clicca **"Add New" → "Project"**
- Seleziona il tuo repository `cdcd-multiverso`

### 3. ⚠️ Configura la variabile d'ambiente (IMPORTANTE)
Prima di cliccare Deploy, nella sezione **"Environment Variables"**:
| Nome | Valore |
|------|--------|
| `VITE_GEMINI_API_KEY` | `la_tua_chiave_gemini` |

### 4. Deploy!
- Clicca **"Deploy"** — Vercel costruirà il progetto automaticamente
- Riceverai un link tipo `https://cdcd-multiverso.vercel.app`

---

## 📱 Installare come App sul Telefono

**iPhone (Safari):**
1. Apri il link Vercel in Safari
2. Tocca l'icona **Condividi** (quadrato con freccia ↑)
3. Seleziona **"Aggiungi alla schermata Home"**

**Android (Chrome):**
1. Apri il link Vercel in Chrome
2. Tocca i **tre puntini** in alto a destra
3. Seleziona **"Installa app"** o **"Aggiungi a schermata Home"**

---

## 📁 Struttura del Progetto

```
cdcd-multiverso/
├── public/
│   └── favicon.svg
├── src/
│   ├── App.jsx          ← tutto il gioco
│   ├── main.jsx         ← entry point React
│   └── index.css        ← Tailwind + reset mobile
├── .env.example         ← template variabili d'ambiente
├── .gitignore
├── index.html
├── package.json
├── postcss.config.js
├── tailwind.config.js
└── vite.config.js
```
