// Generates Hindi and Marathi audio for every FIXED sentence the app speaks, once, and saves it in
// backend/tts-cache/. After that those sentences cost no Gemini quota and play instantly.
//
// Run:   cd backend && npm run tts:warm
//
// Safe to run many times: sentences that are already cached are skipped. If the free daily quota
// runs out the script stops with a message; run it again the next day and it carries on.
require("dotenv").config();
const path = require("path");
const { pathToFileURL } = require("url");
const { departmentIds, buildSlip, message } = require("../services/rules");
const tts = require("../services/tts");
const log = require("../services/log");

const LANGS = tts.info().languages.filter((l) => l === "hi" || l === "mr");
const PAUSE_MS = Number(process.env.TTS_WARM_PAUSE_MS) || 2500; // gentle on the per-minute limit
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// "All steps done!" lives in the frontend strings file. Load it if the frontend folder is here.
async function loadAllDone() {
  try {
    const file = path.join(__dirname, "..", "..", "frontend", "src", "i18n", "strings.js");
    const { STRINGS } = await import(pathToFileURL(file).href);
    return (lang) => STRINGS[lang] && STRINGS[lang].allDone;
  } catch (err) {
    log.warn(`Could not read frontend strings (${err.message}). The "all steps done" line will not be pre-generated.`);
    return () => null;
  }
}

async function collect() {
  const allDone = await loadAllDone();
  const items = new Map(); // "lang|text" -> { lang, text }
  const add = (lang, text) => {
    if (text) items.set(`${lang}|${text}`, { lang, text });
  };

  for (const lang of LANGS) {
    for (const id of departmentIds()) {
      for (const step of buildSlip(id, lang).steps) add(lang, step);
    }
    for (const key of ["noSpeech", "unrelated", "emergency"]) add(lang, message(key, lang));
    // SlipCard reads this exact combination at the end
    const done = allDone(lang);
    if (done) add(lang, `${done} ${message("disclaimer", lang)}`);
  }
  return [...items.values()];
}

(async () => {
  log.title("Pre-generating fixed Hindi / Marathi narration");
  if (!(process.env.GEMINI_API_KEY || "").trim()) {
    log.fail("GEMINI_API_KEY is not set in backend/.env.");
    process.exit(1);
  }

  const items = await collect();
  log.step(`${items.length} fixed sentences (${LANGS.join(", ")}). Already-cached ones are skipped.`);

  // Our own per-minute limiter can trip on a fast run: wait it out once instead of giving up.
  async function generate(text, lang) {
    try {
      return await tts.getSpeech({ text, lang, persist: true, clientId: "warm" });
    } catch (err) {
      if (err.code !== "TTS_RATE_LIMIT") throw err;
      log.step("Slowing down for the per-minute limit...");
      await sleep(20000);
      return tts.getSpeech({ text, lang, persist: true, clientId: "warm" });
    }
  }

  let made = 0;
  let skipped = 0;
  for (const [index, { lang, text }] of items.entries()) {
    try {
      const result = await generate(text, lang);
      if (result.cache === "hit") {
        skipped += 1;
        continue;
      }
      made += 1;
      log.detail(`${index + 1}/${items.length}`, `${lang}  ${text.slice(0, 60)}`);
      await sleep(PAUSE_MS);
    } catch (err) {
      if (err.code === "TTS_QUOTA") {
        log.warn("Free quota reached. Run `npm run tts:warm` again later; finished sentences are kept.");
        break;
      }
      log.fail(`Stopped: ${err.message}`);
      process.exit(1);
    }
  }
  log.ok(`Done. Generated ${made}, already cached ${skipped}, total ${items.length}.`);
})();
