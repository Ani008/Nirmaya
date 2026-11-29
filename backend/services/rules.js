// Rules engine: turns a department id into the step-by-step hospital roadmap.
// Everything the patient is told about counters, fees, OPD rooms and doctors comes from
// data/hospital-rules.json, never from the AI model.
const rules = require("../data/hospital-rules.json");

const SUPPORTED_LANGS = ["mr", "hi", "en"];
const DEFAULT_DEPARTMENT = "general_medicine";

function normalizeLang(lang) {
  return SUPPORTED_LANGS.includes(lang) ? lang : "en";
}

function departmentIds() {
  return Object.keys(rules.departments);
}

// "id: what it covers" lines, used inside the Gemini prompt
function departmentHints() {
  return departmentIds()
    .map((id) => `- ${id}: ${rules.departments[id].hint}`)
    .join("\n");
}

function message(key, lang) {
  return rules.messages[normalizeLang(lang)][key];
}

const DEVANAGARI_DIGITS = ["०", "१", "२", "३", "४", "५", "६", "७", "८", "९"];
const toDevanagari = (text) => String(text).replace(/\d/g, (d) => DEVANAGARI_DIGITS[d]);

function fill(template, values, lang) {
  const text = template.replace(/\{(\w+)\}/g, (_, key) => {
    if (values[key] === undefined) console.warn(`hospital-rules.json: unknown placeholder {${key}}`);
    return values[key] ?? "";
  });
  return lang === "mr" ? toDevanagari(text) : text; // Marathi readers expect ३, not 3
}

// Build the numbered roadmap for one department in the patient's language.
function buildSlip(departmentId, langInput) {
  const lang = normalizeLang(langInput);
  const id = rules.departments[departmentId] ? departmentId : DEFAULT_DEPARTMENT;
  const dept = rules.departments[id];
  const hospital = rules.hospital;

  const values = {
    counter: hospital.counter[lang],
    counterNo: hospital.counterNo,
    caseFee: hospital.caseFee,
    department: dept.label[lang],
    opdWord: hospital.opdWord[lang],
    opd: `${hospital.opdWord[lang]} ${dept.opd}`, // already contains the word OPD, so templates must not add it again
    building: dept.building || "",
    doctor: dept.doctor[lang],
  };

  return {
    departmentId: id,
    department: dept.label[lang],
    opd: lang === "mr" ? toDevanagari(values.opd) : values.opd,
    doctor: values.doctor,
    counter: values.counter,
    steps: rules.steps[lang].map((step) => fill(step, values, lang)),
  };
}

// Steps for collecting medicines at the pharmacy, in the patient's language.
// count = how many medicines were read from the prescription.
function buildMedicineSteps(langInput, count) {
  const lang = normalizeLang(langInput);
  const pharmacy = rules.pharmacy;
  const values = {
    pharmacy: pharmacy.name[lang],
    pharmacyCounterNo: pharmacy.counterNo,
    pharmacyPlace: pharmacy.place[lang],
    count,
  };
  return {
    pharmacy: pharmacy.name[lang],
    counter: lang === "mr" ? toDevanagari(pharmacy.counterNo) : String(pharmacy.counterNo),
    steps: rules.medicineSteps[lang].map((step) => fill(step, values, lang)),
  };
}

// Safety net that does not depend on the AI: scan what the patient said for emergency words.
function hasEmergencyKeyword(...texts) {
  const haystack = texts.filter(Boolean).join(" ").toLowerCase();
  return rules.emergencyKeywords.some((word) => haystack.includes(word.toLowerCase()));
}

module.exports = {
  normalizeLang,
  departmentIds,
  departmentHints,
  message,
  buildSlip,
  buildMedicineSteps,
  hasEmergencyKeyword,
  DEFAULT_DEPARTMENT,
};
