// Checks that Gemini text-to-speech works with YOUR key, in Marathi and Hindi.
// Run:  cd backend && npm run test:tts
// It saves tts-test-mr.wav and tts-test-hi.wav. Open them: you should hear natural speech.
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const tts = require("../services/tts");

const SAMPLES = {
  mr: "नमस्कार. कृपया नोंदणी काउंटरवर जा आणि तुमचे आधार कार्ड दाखवा.",
  hi: "नमस्कार. कृपया पंजीकरण काउंटर पर जाएं और अपना आधार कार्ड दिखाएं.",
};

(async () => {
  console.log("Models:", tts.info().models.join(", "));
  let failed = false;
  for (const [lang, text] of Object.entries(SAMPLES)) {
    try {
      const started = Date.now();
      const audio = await tts.getSpeech({ text, lang, persist: false });
      const file = path.join(__dirname, "..", `tts-test-${lang}.${audio.ext}`);
      fs.writeFileSync(file, audio.buffer);
      console.log(`OK  ${lang}: ${(audio.buffer.length / 1024).toFixed(0)} KB in ${((Date.now() - started) / 1000).toFixed(1)}s -> ${file}`);
    } catch (err) {
      failed = true;
      console.log(`FAIL ${lang}: [${err.code || "ERROR"}] ${err.message}`);
    }
  }
  process.exit(failed ? 1 : 0);
})();
