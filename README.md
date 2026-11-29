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

## Run with Docker (one command)

```
docker compose up --build
```

Open http://localhost:8080. No `.env` file or secret key is needed. Without a Gemini key
the app opens normally and shows a yellow **"API key not configured"** notice:

- **Demo recording** (selected by default) plays a sample patient recording and walks through
  the full flow (hospital steps, prescription, medicine timetable) with a predefined answer.
- **Live app ↗** opens the deployed version of the app (set `LIVE_APP_URL` in
  `frontend/src/config.js`).

To enable live voice understanding in Docker, copy `.env.example` to `.env` (in the repo root),
paste your key after `GEMINI_API_KEY=`, and run `docker compose up --build` again.

Docker starts two containers: the web app (nginx, port 8080) and the API. Nothing needs to be configured.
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
