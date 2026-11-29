// Predefined result for the medicine step in "Demo recording" mode (no Gemini key).
// Same shape as the backend's /api/medicines reply, so MedicineModule shows it with the
// same code path as a live result. Nothing is sent to the server.
//
// Reference photo: frontend/public/demo/demo-prescription.jpg (see DEMO_PRESCRIPTION_SRC in config.js).
// Write these two medicines on that photo so it matches what the app shows:
//   1. Tab Paracetamol 650 mg   1-0-1   after food   x 3 days
//   2. Tab Ibuprofen 400 mg     SOS (only for pain)   after food   x 3 days
//
// The pharmacy steps mirror backend/data/hospital-rules.json ("pharmacy" + "medicineSteps", count = 2).
// If you change that file, update the values below too.

const MEDICINES = {
  hi: [
    { name: "Tab Paracetamol 650 mg", dosage: "1 गोली", notes: "बुखार के लिए" },
    { name: "Tab Ibuprofen 400 mg", dosage: "1 गोली", notes: "दर्द होने पर ही लें" },
  ],
  mr: [
    { name: "Tab Paracetamol 650 mg", dosage: "1 गोळी", notes: "तापासाठी" },
    { name: "Tab Ibuprofen 400 mg", dosage: "1 गोळी", notes: "दुखत असल्यासच घ्या" },
  ],
  en: [
    { name: "Tab Paracetamol 650 mg", dosage: "1 tablet", notes: "For fever" },
    { name: "Tab Ibuprofen 400 mg", dosage: "1 tablet", notes: "Take only when in pain" },
  ],
};

// Timing is the same in every language: Paracetamol morning + night, Ibuprofen only when needed.
const TIMING = [
  { morning: true, afternoon: false, night: true, food: "after", days: 3, asNeeded: false },
  { morning: false, afternoon: false, night: false, food: "after", days: 3, asNeeded: true },
];

const TRANSCRIPT = "Tab Paracetamol 650 mg 1-0-1 PC x 3 days. Tab Ibuprofen 400 mg SOS PC x 3 days.";

const PHARMACY = {
  hi: {
    pharmacy: "अस्पताल मेडिकल स्टोर",
    counter: "2",
    steps: [
      "ग्राउंड फ्लोर पर, मुख्य गेट के पास अस्पताल मेडिकल स्टोर, काउंटर नंबर 2 पर जाएं। अपना पर्चा और केस पेपर तैयार रखें।",
      "केमिस्ट को अपना पर्चा दिखाएं और उस पर लिखी सभी 2 दवाइयाँ मांगें।",
      "काउंटर छोड़ने से पहले जांच लें कि हर दवा का नाम और मात्रा पर्चे से मेल खाती है।",
      "अगर पैसे लगते हैं तो काउंटर पर भुगतान करें और बिल या रसीद संभाल कर रखें।",
      "केमिस्ट से समझें कि हर दवा कब और कैसे लेनी है। आपकी दवाइयों की समय-सारणी आगे तैयार है।",
    ],
    disclaimer: "यह समय-सारणी आपके पर्चे से बनाई गई है। हमेशा डॉक्टर और केमिस्ट की सलाह मानें।",
  },
  mr: {
    pharmacy: "हॉस्पिटल मेडिकल स्टोअर",
    counter: "२",
    steps: [
      "तळमजल्यावर, मुख्य गेटजवळ असलेल्या हॉस्पिटल मेडिकल स्टोअर, काउंटर क्रमांक २ वर जा. तुमचे प्रिस्क्रिप्शन आणि केस पेपर तयार ठेवा.",
      "केमिस्टला तुमचे प्रिस्क्रिप्शन दाखवा आणि त्यावर लिहिलेली सर्व २ औषधे मागा.",
      "काउंटर सोडण्यापूर्वी प्रत्येक औषधाचे नाव आणि संख्या प्रिस्क्रिप्शनशी जुळते का ते तपासा.",
      "पैसे लागत असल्यास काउंटरवर भरा आणि बिल किंवा पावती जपून ठेवा.",
      "प्रत्येक औषध कधी आणि कसे घ्यायचे ते केमिस्टकडून समजून घ्या. तुमचे औषधांचे वेळापत्रक पुढे तयार आहे.",
    ],
    disclaimer: "हे वेळापत्रक तुमच्या प्रिस्क्रिप्शनवरून बनवले आहे. नेहमी डॉक्टर आणि केमिस्ट यांच्या सूचनांचे पालन करा.",
  },
  en: {
    pharmacy: "Hospital Medical Store",
    counter: "2",
    steps: [
      "Go to the Hospital Medical Store, counter No. 2, on the ground floor, near the main gate. Keep your prescription and case paper ready.",
      "Show your prescription to the chemist and ask for the 2 medicines written on it.",
      "Before leaving the counter, check that every medicine name and quantity matches the prescription.",
      "Pay at the counter if there is a charge, and keep the bill or receipt safely.",
      "Ask the chemist to explain when and how to take each medicine. Your medicine timetable is ready next.",
    ],
    disclaimer: "This timetable is made from your prescription. Always follow your doctor's and chemist's instructions.",
  },
};

// Returns the predefined "ok" medicine result in the chosen language (falls back to English).
export function getDemoMedicineResponse(lang) {
  const key = MEDICINES[lang] ? lang : "en";
  return {
    status: "ok",
    source: "image",
    transcript: TRANSCRIPT,
    medicines: MEDICINES[key].map((m, i) => ({ ...m, ...TIMING[i] })),
    ...PHARMACY[key],
  };
}
