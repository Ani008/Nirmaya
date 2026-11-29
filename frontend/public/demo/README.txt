DEMO RECORDING GOES HERE
========================

Put your sample patient recording in this folder and name it exactly:

    demo-recording.mp3

(Full path from the repo root: frontend/public/demo/demo-recording.mp3)

- The app plays it in the "Demo recording" tab, so judges can try the app without an API key.
- Keep it short (5 to 15 seconds), for example: "I have had a fever for two days".
- Use MP3. It plays in every browser. A .webm recorded in Chrome will not play on
  Safari/iPhone. To convert one:  ffmpeg -i demo-recording.webm -b:a 128k demo-recording.mp3
  If you use another name, change DEMO_AUDIO_SRC in frontend/src/config.js to match.
- Files in this folder are copied into the Docker image automatically, so nothing else is needed.

DEMO SCRIPT (what to say in the recording)
------------------------------------------
Hindi:   "मुझे दो दिन से बुखार है और पेट में दर्द हो रहा है।"
         (Mujhe do din se bukhar hai aur pet mein dard ho raha hai.)

When no Gemini key is set (or the backend can't be reached), "Analyse recording" does not
send anything to the server. It plays the normal Listening -> Understanding -> Extracting ->
Hospital map sequence and shows the predefined answer from frontend/src/lib/demoResponse.js
(General Medicine, OPD 3), in whichever language is selected. Edit that file to change it.

DEMO PRESCRIPTION PHOTO (medicine step)
---------------------------------------
After the last hospital step, demo mode asks for a prescription photo. Put the reference
photo in this folder and name it exactly:

    demo-prescription.jpg

(Full path from the repo root: frontend/public/demo/demo-prescription.jpg)

Write these two medicines on it so the photo matches what the app shows:
    1. Tab Paracetamol 650 mg   1-0-1   after food   x 3 days
    2. Tab Ibuprofen 400 mg     SOS (only for pain)   after food   x 3 days

"Analyse prescription" sends nothing to the server: it shows the predefined medicines from
frontend/src/lib/demoMedicines.js (pharmacy steps + timetable). Uploaded photos get the
same answer. If you use another file name or extension, change DEMO_PRESCRIPTION_SRC in
frontend/src/config.js to match.
