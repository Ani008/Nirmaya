// Helpers for the medicine timetable (labels, digits, read-aloud text).

const DEVANAGARI_DIGITS = ["०", "१", "२", "३", "४", "५", "६", "७", "८", "९"];
export const localDigits = (value, lang) =>
  lang === "mr" ? String(value).replace(/\d/g, (d) => DEVANAGARI_DIGITS[d]) : String(value);

export const TIMES = [
  { key: "morning", icon: "☀️", label: "medMorning" },
  { key: "afternoon", icon: "🌤️", label: "medAfternoon" },
  { key: "night", icon: "🌙", label: "medNight" },
];

export const FOOD_LABEL = { before: "medBefore", after: "medAfter", with: "medWith" };

export function timesOf(m, strings) {
  return TIMES.filter((t) => m[t.key]).map((t) => ({ ...t, text: strings[t.label] }));
}

export function daysText(m, strings, lang) {
  return m.days ? strings.medDays.replace("{n}", localDigits(m.days, lang)) : "—";
}

// One sentence per medicine, for "Speak again"
export function timetableSpeech(medicines, strings, lang) {
  const rows = medicines.map((m) => {
    const times = timesOf(m, strings).map((t) => t.text);
    const parts = [
      m.name,
      m.dosage,
      times.length ? times.join(", ") : m.asNeeded ? strings.medAsNeeded : strings.medAsAdvised,
      m.food ? strings[FOOD_LABEL[m.food]] : null,
      m.days ? daysText(m, strings, lang) : null,
    ];
    return parts.filter(Boolean).join(", ") + ".";
  });
  return [strings.medTimetableReady, ...rows].join(" ");
}
