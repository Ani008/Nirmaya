# Nirmaya

**A voice-first patient guide for hospital OPDs in Maharashtra.**
The patient speaks their problem in Marathi, Hindi or English. Nirmaya tells them which
department to visit and walks them through every step: registration counter, case paper fee,
OPD room, doctor, and finally the hospital medical store.

| | |
|---|---|
| Live app | https://nirmaya08.vercel.app/ |
| Demo video (3 min) | https://youtu.be/S9VfBHkFgvc?si=jfjgVYttu45oY4-8 |
| Team | Team Diet Code |

---

## The problem

In a busy government hospital, a first-time patient does not know where to go. Which counter?
How much is the case paper? Which OPD room? Which department even handles "fever and stomach
pain"? Signs are in one language, staff are overloaded, and many patients are elderly or
cannot read comfortably. Nirmaya replaces that confusion with a short voice conversation and a
step-by-step roadmap, read aloud in the patient's own language.

---

## What is in the app

**Working today**

- Voice input in **Marathi, Hindi and English** (mixed speech is fine), with a language switcher.
- Gemini listens to the recording and extracts name, age, gender, symptoms, duration and the
  right department. It does **not** diagnose and does not suggest medicines.
- A soft, one-line "this may be related to..." message plus a disclaimer. Never a diagnosis.
- A **hospital roadmap** as tappable step cards (counter, case paper fee, OPD room, doctor, file
  submission). The steps come from our own rules file, never from the AI.
- **Narration** of every step in Hindi and Marathi through Gemini text-to-speech, with fixed
  sentences cached on the server. If TTS fails, the app falls back to the phone's own voice.
- **Emergency detection**: chest pain, breathing trouble, heavy bleeding, fainting, seizure,
  stroke signs trigger a full-screen red alert. This works two ways, the model flag **and** a
  keyword list in English, Hindi and Marathi, so it does not depend on the AI alone.
- **Medicine walkthrough** after the last step: the patient speaks what the doctor said, or adds a
  prescription photo. Gemini reads the medicine list, the app shows pharmacy steps (medical store
  counter) and a morning / afternoon / night **medicine timetable**.
- **Demo mode** when no Gemini key is set, so anyone (including judges) can try the full flow
  with one `docker compose up`.
- 8 departments in the sample data: General Medicine, Pediatrics, Orthopedics, Gynecology, ENT,
  Eye, Skin, Dental.

**Not in the app yet (honest list)**

- No real hospital data. `backend/data/hospital-rules.json` is **sample data** (placeholder
  building letters, OPD numbers, doctors, fees).
- No live token / queue numbers from a hospital system.
- No login, patient history, or database. Nothing is stored per patient.
- "Report" and "Medicines" items in the side menu are placeholders ("coming soon").
- No automated tests (only two manual scripts, see below).
- Recordings are saved to `backend/uploads/` **for the demo only**. A real deployment should
  process audio in memory and store nothing.
- English narration uses the phone's built-in voice by default (Gemini TTS is enabled for Hindi
  and Marathi only, unless `GEMINI_TTS_ENGLISH=true`).

---

## How it works

```
 Patient speaks                                         hospital-rules.json
      |                                                 (counters, fees, rooms,
      v                                                  doctors, wording x3 langs)
 React app (browser mic)                                          ^
      |  POST /api/voice  (audio + language)                      |
      v                                                           |
 nginx (Docker) / Vite proxy (dev) --/api--> Express API ---------+
                                                |
                                                |  audio
                                                v
                                         Gemini (listen + extract JSON)
                                                |
                       { transcript, symptoms, department id, emergency, summary }
                                                |
                          emergency?  --yes-->  red alert (model flag OR keyword list)
                                                |no
                                                v
                              rules engine: department id -> numbered steps
                                                |
                                                v
                     chat bubbles + step cards + narration (Gemini TTS, cached)
                                                |
                                                v
                  medicine walkthrough (doctor's voice or prescription photo)
                                      -> pharmacy steps + timetable
```

**Why the AI does not write the steps.** Gemini only does what it is good at: listening and
turning messy speech into structured data (and picking a department id from a fixed list). The
actual instructions a patient follows (which counter, how many rupees, which room) come from a
rules file the hospital controls. That keeps the guidance predictable and editable, and a model
mistake cannot invent a wrong room number.

### API endpoints (backend)

| Method | Path | What it does |
|---|---|---|
| GET | `/` | Plain "Nirmaya API is running" check |
| GET | `/health` | `{ ok, geminiKeySet, model }`. The app uses this to decide whether to show the demo notice |
| POST | `/voice` | multipart: `audio` + `lang` (`mr`/`hi`/`en`). Returns `ok`, `emergency`, `no_speech` or `unrelated` |
| POST | `/medicines` | multipart: `image` (prescription photo) **or** `audio`, plus `lang`. Returns medicines + pharmacy steps |
| POST | `/tts` | JSON `{ text, lang, persist }`. Returns narration audio |

Through nginx or the Vite dev proxy these are reached under `/api/...` (for example
`/api/health`).

---

## Quick start for judges (Docker, no keys needed)

**Requirements:** Git and Docker (with Docker Compose v2).

```bash
git clone https://github.com/Ani008/Nirmaya.git
cd Nirmaya
docker compose up --build
```

Open **http://localhost:8080**.

No `.env` file and no secret key are needed. Without a Gemini key the app starts normally and
shows a yellow **"API key not configured"** notice with two options:

- **Demo recording** (selected by default): plays a sample patient recording and walks through
  the whole flow (hospital steps, prescription photo, medicine timetable) using a predefined
  answer. Nothing is sent to the server.
- **Live app ↗**: opens the deployed version (https://nirmaya08.vercel.app/) where the real
  Gemini pipeline is running.

Use the language buttons to switch between Marathi, Hindi and English. Tap the menu (top left) and
choose **New** to restart the conversation.

Docker starts two containers:

| Container | What it runs | Port |
|---|---|---|
| `frontend` | React build served by nginx, also forwards `/api` to the backend | `8080` (http), `8443` (https) |
| `backend` | Node + Express API | `5000` (internal only) |

To stop: press `Ctrl+C`, then `docker compose down`.

To check the backend inside Docker: open http://localhost:8080/api/health. You should see
`"geminiKeySet": false` when no key is set.

### Trying it on a phone

Browsers only allow the microphone on `https://` or `localhost`. Put the phone on the same Wi-Fi
as the laptop and open `https://<laptop-ip>:8443`. The certificate is self-signed (created when the
image is built), so accept the browser warning once. Opening `http://<laptop-ip>:8080` on a phone
shows a "needs a secure link" message instead of recording.

---

## Environment variables (the `.env` file)

A `.env` file is **optional**. It is only needed to turn on live voice understanding with your own
Gemini key. Get a free key from [Google AI Studio](https://aistudio.google.com/apikey).

### What a `.env` file looks like

Minimal (this is all you need):

```env
GEMINI_API_KEY=paste_your_key_here
```

Full example with every optional setting:

```env
# Required for live mode. Leave empty (or delete the file) to run in demo mode.
GEMINI_API_KEY=paste_your_key_here

# Model that listens to the recording. Default shown below.
GEMINI_MODEL=gemini-flash-lite-latest

# Optional: comma-separated models tried if the first one is busy or out of quota
GEMINI_MODEL_FALLBACKS=

# Backend only (not Docker): port the API listens on
PORT=5000

# Backend only (not Docker): text-to-speech settings
GEMINI_TTS_MODELS=gemini-3.8-flash-lite-tts,gemini-3.8-flash-tts
GEMINI_TTS_VOICE=Kore
GEMINI_TTS_STYLE=
GEMINI_TTS_ENGLISH=false
TTS_CACHE_DIR=
```

Rules: no quotes around the key, no spaces around `=`, never commit this file (it is already in
`.gitignore`). Model names change over time, so check Google AI Studio if a model is rejected.

### Variable reference

| Variable | Default | Meaning |
|---|---|---|
| `GEMINI_API_KEY` | empty | Your Gemini key. Empty means demo mode and a "key not set" message when speaking |
| `GEMINI_MODEL` | `gemini-flash-lite-latest` | Model used to understand the recording and read prescriptions |
| `GEMINI_MODEL_FALLBACKS` | empty | Extra models tried in order if the first returns 503 (busy) or 429 (quota) |
| `PORT` | `5000` | Backend port. Fixed to 5000 inside Docker |
| `GEMINI_TTS_MODELS` | `gemini-3.8-flash-lite-tts,gemini-3.8-flash-tts` | TTS models, tried in order (quota is counted per model) |
| `GEMINI_TTS_VOICE` | `Kore` | Voice name for narration |
| `GEMINI_TTS_STYLE` | empty | Optional speaking-style instruction |
| `GEMINI_TTS_ENGLISH` | `false` | `true` also narrates English with Gemini (otherwise the phone's voice is used) |
| `TTS_CACHE_DIR` | `backend/tts-cache` | Where cached narration audio is kept |

### Where the file goes

| How you run it | Put the file here |
|---|---|
| Docker | `.env` in the **repo root**, next to `docker-compose.yml`. Compose reads it automatically |
| Without Docker | `backend/.env` |

Note: `docker-compose.yml` currently forwards `GEMINI_API_KEY`, `GEMINI_MODEL` and
`GEMINI_MODEL_FALLBACKS` to the backend. The TTS variables (`GEMINI_TTS_*`, `TTS_CACHE_DIR`) apply
when running without Docker, or after you add them under `backend.environment` in the compose file.

### Turn on live mode in Docker

```bash
cp .env.example .env
# open .env, paste your key after GEMINI_API_KEY=
docker compose up --build
```

If you only changed `.env` and nothing else, `docker compose up` (without `--build`) is enough;
use `--build` after changing any code or `frontend/src/config.js`.

Check it worked: http://localhost:8080/api/health should now show `"geminiKeySet": true`, and the
yellow notice disappears.

### Frontend settings (no `.env` needed)

Edit `frontend/src/config.js`, then rebuild (`docker compose up --build`):

| Setting | Purpose |
|---|---|
| `DEMO_LINK` | Link shown under the yellow notice. Set it to your YouTube demo video |
| `LIVE_APP_URL` | Deployed app opened by "Live app ↗" when this copy has no key. Empty turns it off |
| `DEMO_AUDIO_SRC` | Sample recording for demo mode (`frontend/public/demo/demo-recording.mp3`) |
| `DEMO_PRESCRIPTION_SRC` | Sample prescription photo for demo mode |

---

## Run without Docker

**Requirements:** Node.js 22 (the Docker images use it) and npm. Use two terminals.

```bash
# Terminal 1: API on http://localhost:5000
cd backend
echo "GEMINI_API_KEY=paste_your_key_here" > .env   # optional: skip for demo mode
npm install
npm start

# Terminal 2: app on http://localhost:5173
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The Vite dev server forwards `/api` to `localhost:5000`. If the API is
not running, the app shows "Could not reach the server".

Manual test scripts (backend):

```bash
cd backend
npm run test:gemini -- ../frontend/public/demo/demo-recording.webm   # sends one recording to Gemini, prints each step
npm run test:tts                                # tests text-to-speech
```

The backend terminal prints each step of every request, plus a plain-language fix when something
fails (bad key, no internet, quota, region, timeout).

---

## Customising the hospital

Everything a patient is told about counters, fees, rooms and doctors is in
`backend/data/hospital-rules.json`. Edit it and restart the backend:

- `hospital`: name, case paper fee, registration counter number and name
- `departments`: label, OPD room, building, doctor, and a `hint` that tells Gemini what the
  department covers (all in three languages where shown to patients)
- `steps`: the numbered roadmap text per language, with placeholders such as `{counter}`,
  `{counterNo}`, `{caseFee}`, `{department}`, `{opd}`, `{building}`, `{doctor}`
- `pharmacy` and `medicineSteps`: the medical store walkthrough
- `messages`: fixed system sentences (no speech heard, unrelated, emergency, disclaimers)
- `emergencyKeywords`: words that trigger the red alert regardless of the AI

Heads-up: demo mode (no key) shows a **predefined** answer from `frontend/src/lib/demoResponse.js`
and `demoMedicines.js`. If you change the rules file, update those two files too so demo mode
matches live mode.

---

## Deployment

The public demo runs as two parts:

- **Frontend** on Vercel. `frontend/vercel.json` rewrites `/api/*` to the backend and everything
  else to `index.html`.
- **Backend** on Render (Node). Set `GEMINI_API_KEY` in the service's environment settings.
  Free-tier hosts can sleep when idle, so the first request after a break may be slow.

---

## Dependencies and what happens if they fail

| Dependency | Used for | If it stops, gets costly, or has no key |
|---|---|---|
| Gemini API (audio understanding) | Turning speech into structured details, reading prescriptions | App shows a clear message (or demo mode when no key). Models are swappable through `GEMINI_MODEL` and `GEMINI_MODEL_FALLBACKS` |
| Gemini TTS | Hindi and Marathi narration | Fixed sentences are cached after the first use; next TTS model is tried on quota errors; finally the phone's own voice is used |
| Browser microphone (MediaRecorder) | Recording | Needs HTTPS or localhost. The app shows a clear message when blocked or unsupported |
| `hospital-rules.json` | All hospital instructions | Local file, no external service |
| Emergency keyword list | Safety net for the red alert | Local, works even if Gemini is down |

Cost design: cheap Flash-Lite model by default, cached narration for fixed sentences, and patient
specific sentences (the summary) are never written to disk.

---

## Project structure

```
Nirmaya/
├── docker-compose.yml          # frontend (nginx) + backend (Node)
├── .env.example                # copy to .env to add your Gemini key (optional)
├── backend/
│   ├── Server.js               # Express routes: /voice /medicines /tts /health
│   ├── Dockerfile
│   ├── data/hospital-rules.json   # hospital steps, departments, emergency words
│   ├── services/
│   │   ├── gemini.js           # audio + prescription understanding (structured JSON)
│   │   ├── rules.js            # department id -> numbered steps, emergency keywords
│   │   ├── tts.js              # Gemini text-to-speech with caching and fallbacks
│   │   └── log.js              # readable terminal logs
│   ├── scripts/                # gemini-test.js, tts-test.js
│   └── tts-cache/              # cached narration audio for fixed sentences
└── frontend/
    ├── Dockerfile, nginx.conf  # build, serve, forward /api, self-signed https
    ├── vercel.json
    ├── public/demo/            # sample recording + prescription photo for demo mode
    └── src/
        ├── Pages/Home.jsx      # main conversation flow
        ├── Components/         # voice button, step cards, slip, medicine module, alerts...
        ├── hooks/useRecorder.js
        ├── lib/                # api client, speech, demo responses
        ├── i18n/strings.js     # all UI text in Marathi, Hindi, English
        └── config.js           # demo link, live app URL, demo asset paths
```

**Stack:** React 19, Vite, Tailwind CSS 4 · Node 22, Express 5, Multer · Google Gemini
(`@google/genai`) · nginx · Docker Compose.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| Yellow "API key not configured" notice | Expected without a key. Use Demo recording, or add a key (see above) |
| "Could not reach the server" | Backend is not running (or, in Docker, the `backend` container stopped). Check `docker compose logs backend` |
| Microphone does nothing on a phone | Use `https://<laptop-ip>:8443` and accept the certificate warning |
| Port 8080 or 8443 already in use | Stop the other program, or change the left side of `"8080:80"` / `"8443:443"` in `docker-compose.yml` |
| Key set but still demo mode | The container did not pick it up. Check `.env` is in the repo root, then `docker compose up --build` and open `/api/health` |
| Bad key or quota errors | The backend terminal prints the exact problem and fix. Try `GEMINI_MODEL_FALLBACKS` |
| No narration in Hindi or Marathi | TTS quota may be used up. The app falls back to the phone's voice; install a Hindi / Marathi voice on the device |

---

## Roadmap

- Real token / queue integration with the hospital system
- Doctor-side view with English summaries
- Record what the doctor says and give the patient a plain-language summary
- Process audio in memory only (no storage) for production
- More hospitals: a rules file per hospital
- Automated tests

---

## Disclaimer

Nirmaya is a navigation guide, not a medical device. It does not diagnose, does not recommend
treatment, and always tells the patient that the doctor will examine them. In an emergency, go to the
emergency ward or call your local emergency number.
