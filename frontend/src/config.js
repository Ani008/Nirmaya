// Settings the owner can change without touching any component.

// Link shown under the "API key not configured" notice. Replace with your real demo video link.
export const DEMO_LINK = "https://youtu.be/S9VfBHkFgvc?si=jfjgVYttu45oY4-8";

// Sample recording played in the "Demo recording" tab. The file lives in frontend/public/demo/.
// MP3 plays in every browser (Safari/iPhone cannot play the .webm files Chrome records).
export const DEMO_AUDIO_SRC = "/demo/demo-recording.mp3";

// Reference prescription photo for the medicine step in demo mode. The file lives in frontend/public/demo/.
export const DEMO_PRESCRIPTION_SRC = "/demo/demo-prescription.jpg";

// Your deployed app (Vercel). When the app runs anywhere else (for example the judges'
// `docker compose up`, which has no Gemini key), tapping "Live app" in the yellow notice opens
// this link instead, and the app starts in "Demo recording" mode. Leave "" to turn this off.
export const LIVE_APP_URL = "https://nirmaya08.vercel.app/";

// true when LIVE_APP_URL is set and points to a different site than the one open now
export function liveAppIsElsewhere() {
  if (!LIVE_APP_URL) return false;
  try {
    return new URL(LIVE_APP_URL).origin !== window.location.origin;
  } catch {
    return false;
  }
}
