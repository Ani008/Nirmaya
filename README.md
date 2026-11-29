# Nirmaya

A voice-first patient guide for hospital OPDs in Maharashtra. The patient speaks their
problem in Marathi, Hindi or English, and the app tells them which department to visit and
the exact steps: registration counter, case paper, OPD room and doctor.

## How it works

1. The browser records the patient's voice and sends it to the backend.
2. Gemini listens and extracts structured details (name, age, symptoms, duration, department).
   It does not write the hospital steps and it does not diagnose.
3. The backend looks up the steps in its own rules file, `backend/data/hospital-rules.json`
   (counter, fee, OPD room, doctor, wording in all three languages).
4. The app shows the roadmap in chat and reads it aloud. Emergency words trigger a full-screen
   red alert.

## Hindi and Marathi narration

English is read by the phone's own voice. Hindi and Marathi are read by **Gemini text-to-speech**
through the backend (`POST /tts`), because many phones have no Marathi voice installed.

- Uses the same `GEMINI_API_KEY`. Settings (models, voice, style, format) are in `backend/.env.example`.
- The hospital steps and system messages are fixed text, so their audio is generated once and kept in
  `backend/tts-cache/`. Fill it ahead of time with `cd backend && npm run tts:warm` (32 sentences; safe to
  re-run, it skips what is already cached and stops politely if the free quota runs out).
- The patient's own summary is read live and is **never saved** on the server.
- If the server voice is unavailable (no key, quota used up, offline, frontend-only deploy) the app
  silently uses the phone's voice instead, preferring a Hindi voice when no Marathi voice exists.
- If the first TTS model reaches its free daily quota, the next one in `GEMINI_TTS_MODELS` is used.

## Run with Docker (one command)

```
docker compose up --build
```

Open http://localhost:8080. The app starts without any secret keys. To enable voice
understanding, copy `backend/.env.example` to `backend/.env`, set `GEMINI_API_KEY`, and
restart. Without a key the app shows a "key not set" message when you try to speak.

Docker starts two containers: the web app (nginx) and the API. Nothing needs to be configured.
Every recording is saved as an audio file in `backend/uploads/`, even when no Gemini key is set.

**On a phone:** browsers only allow the microphone on `https://` or `localhost`. Put the phone on the
same Wi-Fi as the laptop and open `https://<laptop-ip>:8443`. The certificate is self-signed, so accept
the browser warning once. Opening `http://<laptop-ip>:8080` on a phone shows a "needs a secure link"
message instead of recording.

## Run without Docker

```
cd backend && npm install && npm start        # API on http://localhost:5000
cd frontend && npm install && npm run dev     # app on http://localhost:5173
```

To test Gemini without the phone or UI: `cd backend && npm run test:gemini` (uses `test.ogg`), or
`npm run test:gemini -- uploads/<your-recording>.webm`. The backend terminal prints each step and a
plain-language fix if something fails.

Run both, in two terminals. If the API is not running, the app shows "Could not reach the server".

## Demo notes

- Hospital data in `backend/data/hospital-rules.json` is sample data.
- Recordings are saved to `backend/uploads/` for the demo only (git-ignored).
- The microphone needs `localhost` or HTTPS.
