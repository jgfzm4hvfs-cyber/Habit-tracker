(() => {
  "use strict";

  // Train builds one gym session at a time from what each muscle still needs
  // this week. It reads the Exercise tab's logs (estimated) and its own
  // finished sessions (exact), and never asks for weights or reps.

  const DAY_MS = 86400000;
  const TIME_CHOICES = [30, 45, 60, 75, 90];
  const DEFAULT_MINUTES = 60;
  const DEFAULT_PACE = 1.1;
  const SESSION_CAP = 10; // fractional sets per muscle per session
  const DIRECT_CAP = 8; // direct sets per muscle per session
  const KEEP_DAYS = 400;

  // Weekly targets are fractional hard sets: a direct set counts 1, a set
  // where the muscle only assists counts 0.5 (Pelland 2026). Priority is
  // higher for legs and the V-taper muscles; passive muscles are tracked but
  // never chosen on their own (pressing already trains the front delts).
  // Big muscles add the most size per set, so they weigh more, and legs and
  // the V-taper muscles (lats, side delts) get extra weight for Mike's goals.
  const MUSCLES = {
    quads: { label: "Quads", target: 14, priority: 1.5, small: false, group: "legs" },
    hamstrings: { label: "Hamstrings", target: 10, priority: 1.3, small: false, group: "legs" },
    chest: { label: "Chest", target: 12, priority: 1.35, small: false, group: "pecs" },
    lats: { label: "Lats", target: 13, priority: 1.4, small: false, group: "back" },
    upperBack: { label: "Upper back", target: 9, priority: 1, small: false, group: "back" },
    sideDelts: { label: "Side delts", target: 15, priority: 1.3, small: true, group: "shoulders" },
    rearDelts: { label: "Rear delts", target: 9, priority: 0.8, small: true, group: "shoulders" },
    biceps: { label: "Biceps", target: 12, priority: 1, small: true, group: "biceps" },
    triceps: { label: "Triceps", target: 12, priority: 1, small: true, group: "triceps" },
    abs: { label: "Abs", target: 6, priority: 0.6, small: true, group: "abs" },
    glutes: { label: "Glutes", target: 8, priority: 0.6, small: false, group: "legs", passive: true },
    frontDelts: { label: "Front delts", target: 6, priority: 0.3, small: true, group: "shoulders", passive: true },
  };
  const MUSCLE_KEYS = Object.keys(MUSCLES);
  const SHOWN_MUSCLES = MUSCLE_KEYS.filter(key => !MUSCLES[key].passive);

  // A muscle group logged in the Exercise tab is counted as a typical session
  // for that group, spread over the muscles it usually trains.
  const LOG_ESTIMATE = {
    legs: { quads: 6, glutes: 3, hamstrings: 2 },
    marklift: { hamstrings: 4, glutes: 3 },
    back: { lats: 4, upperBack: 3, biceps: 3, rearDelts: 1.5 },
    shoulders: { sideDelts: 4, frontDelts: 3, rearDelts: 2, triceps: 1.5 },
    pecs: { chest: 6, triceps: 3, frontDelts: 3 },
    triceps: { triceps: 5 },
    biceps: { biceps: 5 },
    abs: { abs: 4 },
  };
  const APP_GROUP_ORDER = ["legs", "marklift", "back", "shoulders", "triceps", "biceps", "pecs", "abs"];

  const SORE_CHOICES = [
    { id: "chest", label: "Chest", muscles: ["chest"] },
    { id: "lats", label: "Lats", muscles: ["lats"] },
    { id: "upperBack", label: "Upper back", muscles: ["upperBack"] },
    { id: "shoulders", label: "Shoulders", muscles: ["sideDelts", "rearDelts", "frontDelts"] },
    { id: "biceps", label: "Biceps", muscles: ["biceps"] },
    { id: "triceps", label: "Triceps", muscles: ["triceps"] },
    { id: "quads", label: "Quads", muscles: ["quads"] },
    { id: "hamstrings", label: "Hamstrings", muscles: ["hamstrings", "glutes"] },
    { id: "lowerBack", label: "Lower back", muscles: [] },
    { id: "abs", label: "Abs", muscles: ["abs"] },
  ];

  const EFFORT = {
    big: "Stop 1–2 reps short of failure",
    bench: "Stop 1 rep short, 2 without safety bars",
    rdl: "Stop 2 reps short of failure",
    iso: "To failure or 1 rep short",
  };
  const EFFORT_SHORT = { big: "stop 1–2 reps short", bench: "stop 1 rep short", rdl: "stop 2 reps short", iso: "to failure or 1 short" };

  // Timing model in seconds. Rest is between the two exercises of a pair, so
  // each muscle still gets 3–4 minutes before its next set.
  const WORK = { heavy: 50, compound: 45, isolation: 40 };
  const REST_SOLO = { heavy: 180, compound: 120, isolation: 75 };
  const REST_PAIR = { heavy: 75, compound: 60, isolation: 50 };
  const SETUP = { heavy: 90, compound: 60, isolation: 50 };
  const WARM_SET_SECONDS = 75;
  const TRANSITION = 45;

  // Exercise library: muscles (1 = direct, 0.5 = assists), timing kind,
  // movement pattern (no repeats within a session except curls and laterals),
  // warm-up profile, and preferences from Mike's training doc.
  const EXERCISES = [
    { id: "bench", name: "Bench press", muscles: { chest: 1, triceps: 0.5, frontDelts: 0.5 }, kind: "heavy", pattern: "flatPress", reps: [4, 6], effort: "bench", warm: "heavyUpper", load: "barbell", pref: 1.1, swaps: ["inclineDb"], log: "^(?!.*(incline|skr)).*(benk|bench)", fig: "bench",
      cues: ["Shoulder blades pinned back and down", "Bar to the lower chest, 2–3 s on the way down", "Use safety bars or a spotter"],
      why: "Heavy pressing builds chest size and the strength you track in the Exercise tab." },
    { id: "inclineDb", name: "Incline dumbbell press", muscles: { chest: 1, triceps: 0.5, frontDelts: 0.5 }, kind: "heavy", pattern: "inclinePress", reps: [6, 10], effort: "big", warm: "heavyUpper", load: "dumbbell", pref: 1, swaps: ["bench"], log: "(incline|skr).*(press|benk|db|manual)", fig: "inclineDb",
      cues: ["Bench at about 30°", "Lower until the dumbbells are level with your chest", "Press up and slightly in"],
      why: "A 30° incline puts more of the work on the upper chest than flat pressing." },
    { id: "cableFly", name: "Cable fly", muscles: { chest: 1 }, kind: "isolation", pattern: "fly", reps: [10, 15], effort: "iso", warm: "iso", load: "cable", pref: 1, swaps: ["pecDeck"], fig: "cableFly",
      cues: ["Let the arms open wide for a deep stretch", "Soft elbows, bring the hands together in an arc"],
      why: "Keeps tension on the chest where it is most stretched." },
    { id: "pecDeck", name: "Pec deck", muscles: { chest: 1 }, kind: "isolation", pattern: "fly", reps: [10, 15], effort: "iso", warm: "iso", load: "machine", pref: 1, swaps: ["cableFly"], fig: "pecDeck",
      cues: ["Let the handles open wide", "Squeeze together for 1 s"],
      why: "Same job as the cable fly, on a machine." },
    { id: "latPulldown", name: "Lat pulldown, wide grip", muscles: { lats: 1, biceps: 0.5 }, kind: "compound", pattern: "verticalPull", reps: [6, 10], effort: "big", warm: "compound", load: "cable", pref: 1, swaps: ["machinePulldown"], log: "(pull ?down|nedtrekk)", fig: "latPulldown",
      cues: ["Drive the elbows down to your sides", "Let the arms go all the way up between reps"],
      why: "Vertical pulling builds lat width, the base of the V-taper." },
    { id: "machinePulldown", name: "Machine pulldown", muscles: { lats: 1, biceps: 0.5 }, kind: "compound", pattern: "verticalPull", reps: [8, 12], effort: "big", warm: "compound", load: "machine", pref: 1, swaps: ["latPulldown"], fig: "machinePulldown",
      cues: ["The narrow-to-wide machine or a neutral grip", "Pull to the upper chest, full stretch at the top"],
      why: "Lat width with a different grip, so the weekly pulling isn't all one angle." },
    { id: "chestRow", name: "Chest-supported row", muscles: { upperBack: 1, lats: 0.5, biceps: 0.5, rearDelts: 0.5 }, kind: "compound", pattern: "row", reps: [10, 15], effort: "big", warm: "compound", load: "machine", pref: 0.9, swaps: ["cableRow"], fig: "chestRow",
      cues: ["Chest on the pad, so the lower back stays out of it", "Squeeze the shoulder blades together for 1 s", "Straps if your grip gives out first"],
      why: "Rows build mid-back thickness and balance all the pressing. Losing power around rep 10 means the set worked." },
    { id: "cableRow", name: "Seated cable row", muscles: { upperBack: 1, lats: 0.5, biceps: 0.5, rearDelts: 0.5 }, kind: "compound", pattern: "row", reps: [10, 15], effort: "big", warm: "compound", load: "cable", pref: 0.85, swaps: ["chestRow"], fig: "cableRow",
      cues: ["Chest up, pull towards the belly button", "Let the shoulders reach forward for the stretch"],
      why: "Mid-back thickness when the chest-supported row is taken." },
    { id: "cableLateral", name: "Cable lateral raise", muscles: { sideDelts: 1 }, kind: "isolation", pattern: "lateral", reps: [12, 20], effort: "iso", warm: "iso", load: "cable", pref: 1.1, swaps: ["machineLateral", "dbLateral"], fig: "cableLateral",
      cues: ["Cable from low, starting behind your body", "Lead with the elbow, stop at shoulder height"],
      why: "Side delts make the shoulders wider. Cable and dumbbell raises grew them equally in trained lifters (Larsen 2025)." },
    { id: "machineLateral", name: "Lateral raise machine", muscles: { sideDelts: 1 }, kind: "isolation", pattern: "lateral", reps: [12, 20], effort: "iso", warm: "iso", load: "machine", pref: 1, swaps: ["cableLateral", "dbLateral"], fig: "machineLateral",
      cues: ["Pads on the outside of the elbows", "Control the bottom of every rep"],
      why: "Keeps tension through the whole rep. A shoulder press machine is not a substitute: it mostly trains the front delts." },
    { id: "dbLateral", name: "Dumbbell lateral raise", muscles: { sideDelts: 1 }, kind: "isolation", pattern: "lateral", reps: [12, 20], effort: "iso", warm: "iso", load: "dumbbell", pref: 1, swaps: ["cableLateral", "machineLateral"], fig: "dbLateral",
      cues: ["Lead with the elbows", "Slow on the way down"],
      why: "Side delts for width, with only a pair of dumbbells." },
    { id: "facePull", name: "Face pull", muscles: { rearDelts: 1, upperBack: 0.5 }, kind: "isolation", pattern: "rearDelt", reps: [12, 20], effort: "iso", warm: "iso", load: "cable", pref: 1, swaps: ["reverseDeck"], fig: "facePull",
      cues: ["Rope towards the forehead, elbows high", "Pull the rope apart at the end"],
      why: "Rear delts and upper back: rounder shoulders from the side and back." },
    { id: "reverseDeck", name: "Reverse pec deck", muscles: { rearDelts: 1, upperBack: 0.5 }, kind: "isolation", pattern: "rearDelt", reps: [12, 20], effort: "iso", warm: "iso", load: "machine", pref: 1, swaps: ["facePull"], fig: "reverseDeck",
      cues: ["Arms almost straight", "Think: push the handles apart"],
      why: "Rear delts with a stable machine." },
    { id: "dbShoulderPress", name: "Seated dumbbell shoulder press", muscles: { frontDelts: 1, triceps: 0.5 }, kind: "compound", pattern: "overheadPress", reps: [6, 10], effort: "big", warm: "heavyUpper", load: "dumbbell", pref: 0.8, swaps: [], log: "(skulder ?press|shoulder ?press)", fig: "dbShoulderPress",
      cues: ["Lower to ear level", "Press without arching the back"],
      why: "Front delts already get most of what they need from bench and incline pressing." },
    { id: "inclineCurl", name: "Incline dumbbell curl", muscles: { biceps: 1 }, kind: "isolation", pattern: "curl", reps: [8, 12], effort: "iso", warm: "iso", load: "dumbbell", pref: 1.15, swaps: ["bayesianCurl", "preacherCurl", "hammerCurl"], fig: "inclineCurl",
      cues: ["Arms hang straight down behind you", "Full stretch at the bottom, no swinging"],
      why: "Trains the biceps from a long length. Incline and preacher curls grew different parts of the biceps (Kassiano 2025), so the app rotates them." },
    { id: "bayesianCurl", name: "Bayesian cable curl", muscles: { biceps: 1 }, kind: "isolation", pattern: "curl", reps: [8, 12], effort: "iso", warm: "iso", load: "cable", pref: 1, swaps: ["inclineCurl", "preacherCurl"], fig: "bayesianCurl",
      cues: ["Face away from a low cable, arm behind you", "Curl without letting the elbow drift forward"],
      why: "The incline-curl stretch on a cable, with tension all the way through." },
    { id: "preacherCurl", name: "Preacher curl", muscles: { biceps: 1 }, kind: "isolation", pattern: "curl", reps: [8, 12], effort: "iso", warm: "iso", load: "dumbbell", pref: 0.95, swaps: ["inclineCurl", "bayesianCurl"], fig: "preacherCurl",
      cues: ["Back of the arm flat on the pad", "Lower all the way and control the bottom"],
      why: "Hardest at the bottom. Grew the lower part of the biceps more than incline curls (Kassiano 2025)." },
    { id: "hammerCurl", name: "Hammer curl", muscles: { biceps: 1 }, kind: "isolation", pattern: "curl", reps: [8, 12], effort: "iso", warm: "iso", load: "dumbbell", pref: 0.95, swaps: ["inclineCurl"], fig: "hammerCurl",
      cues: ["Thumbs up the whole way", "Elbows still at your sides"],
      why: "The neutral grip adds the brachialis and forearms for thicker arms." },
    { id: "overheadExt", name: "Overhead cable triceps extension", muscles: { triceps: 1 }, kind: "isolation", pattern: "tricepsOverhead", reps: [8, 12], effort: "iso", warm: "elbow", load: "cable", pref: 1.15, swaps: ["pushdown"], flag: "elbow", fig: "overheadExt",
      cues: ["Elbows by your ears", "Deep stretch behind the head", "Elbow aches? Do pushdowns instead today"],
      why: "Overhead extensions grew the triceps about 40% more than pushdowns, even with lighter weights (Maeo 2023)." },
    { id: "pushdown", name: "Triceps pushdown", muscles: { triceps: 1 }, kind: "isolation", pattern: "tricepsPushdown", reps: [8, 12], effort: "iso", warm: "iso", load: "cable", pref: 1, swaps: ["overheadExt"], fig: "pushdown",
      cues: ["Elbows pinned to your sides", "Straight bar or rope"],
      why: "Extra triceps volume, and it warms the elbow before overhead work." },
    { id: "pendulum", name: "Pendulum squat", muscles: { quads: 1, glutes: 0.5 }, kind: "heavy", pattern: "squat", reps: [6, 10], effort: "big", warm: "heavyLower", load: "machine", pref: 1.1, swaps: ["hackSquat", "legPress"], flag: "knee", log: "pendul", fig: "pendulum",
      cues: ["Full depth", "Knees travel forward freely", "Knee aches? Go slightly less deep today"],
      why: "Deep squats grew the quads, glutes and adductors (Kubo 2019)." },
    { id: "hackSquat", name: "Hack squat", muscles: { quads: 1, glutes: 0.5 }, kind: "heavy", pattern: "squat", reps: [6, 10], effort: "big", warm: "heavyLower", load: "machine", pref: 1, swaps: ["pendulum", "legPress"], flag: "knee", log: "hack", fig: "pendulum",
      cues: ["Full depth", "Feet mid-platform"],
      why: "Same squat pattern when the pendulum is taken." },
    { id: "legPress", name: "Leg press", muscles: { quads: 1, glutes: 0.5 }, kind: "heavy", pattern: "squat", reps: [8, 12], effort: "big", warm: "heavyLower", load: "machine", pref: 0.95, swaps: ["pendulum", "hackSquat"], flag: "knee", log: "(leg ?press|beinpress)", fig: "legPress",
      cues: ["Lower until the knees are well bent", "Lower back stays on the pad"],
      why: "A solid squat substitute when the pendulum and hack squat are taken." },
    { id: "legExtension", name: "Leg extension", muscles: { quads: 1 }, kind: "isolation", pattern: "kneeExtension", reps: [10, 15], effort: "iso", warm: "knee", load: "machine", pref: 1, swaps: [], flag: "knee", fig: "legExtension",
      cues: ["Control the bottom, no swinging", "Knee aches? 15–20 lighter reps"],
      why: "Squats barely grow the rectus femoris (the middle quad). Leg extensions do (Zabaleta-Korta 2021)." },
    { id: "seatedCurl", name: "Seated leg curl", muscles: { hamstrings: 1 }, kind: "isolation", pattern: "kneeFlexion", reps: [8, 12], effort: "iso", warm: "iso", load: "machine", pref: 1.05, swaps: ["lyingCurl"], fig: "seatedCurl",
      cues: ["Sit tall or lean slightly forward, never back", "Full stretch with the legs straight"],
      why: "Seated curls grew the hamstrings more than lying curls: +14% vs +9% in 12 weeks (Maeo 2021)." },
    { id: "lyingCurl", name: "Lying leg curl", muscles: { hamstrings: 1 }, kind: "isolation", pattern: "kneeFlexion", reps: [8, 12], effort: "iso", warm: "iso", load: "machine", pref: 0.85, swaps: ["seatedCurl"], fig: "lyingCurl",
      cues: ["Hips pressed into the pad", "Lower slowly"],
      why: "Backup for when the seated curl is taken." },
    { id: "rdl", name: "Romanian deadlift", muscles: { hamstrings: 1, glutes: 0.5 }, kind: "heavy", pattern: "hinge", reps: [6, 10], effort: "rdl", warm: "heavyLower", load: "barbell", pref: 1, swaps: ["seatedCurl"], flag: "back", log: "(rdl|romanian|rumensk|stiff)", fig: "rdl",
      cues: ["Hips back, bar close to the legs", "Flat back, stop when the hips stop moving back", "Back sore in a non-muscle way? Do leg curls for a few weeks"],
      why: "Squats hardly train the hamstrings. The hip hinge trains them and the glutes." },
    { id: "cableCrunch", name: "Cable crunch", muscles: { abs: 1 }, kind: "isolation", pattern: "abs", reps: [10, 15], effort: "iso", warm: "iso", load: "cable", pref: 1.1, swaps: ["legRaise"], fig: "cableCrunch",
      cues: ["Kneeling, round the spine down", "Don't just bow at the hips"],
      why: "A weighted crunch, so abs progress like any other muscle." },
    { id: "legRaise", name: "Hanging leg raise", muscles: { abs: 1 }, kind: "isolation", pattern: "abs", reps: [6, 12], effort: "iso", warm: "iso", load: "body", pref: 1, swaps: ["cableCrunch"], fig: "legRaise",
      cues: ["Curl the pelvis up, toes towards the hands", "Lower slowly, no swinging"],
      why: "Curling the pelvis trains the abs, not just the hip flexors." },
  ];
  const LIBRARY = Object.fromEntries(EXERCISES.map(ex => [ex.id, ex]));
  const REPEATABLE_PATTERNS = new Set(["curl", "lateral"]);
  const PRESS_PATTERNS = new Set(["flatPress", "inclinePress", "overheadPress"]);

  // Warm-up ramps as [percent of working weight, reps]. A heavier last ramp set
  // helped squat output, and a progressive ramp helped bench (Ribeiro 2020).
  const RAMPS = {
    heavyLower: { cold: [[40, 8], [60, 5], [80, 3]], warm: [[60, 5], [80, 3]] },
    heavyUpper: { cold: [[50, 8], [70, 4], [85, 2]], warm: [[75, 3]] },
    compound: { cold: [[50, 10], [75, 5]], warm: [] },
    knee: { cold: [[40, 12], [65, 6]], warm: [] },
    iso: { cold: [[50, 12]], warm: [] },
    elbow: { cold: [[50, 12]], warm: [] },
  };

  const SOURCES = [
    { key: "Pelland 2026", url: "https://doi.org/10.1007/s40279-025-02344-w", text: "Weekly sets and frequency meta-regressions, Sports Medicine" },
    { key: "Remmert 2025", url: "https://sportrxiv.org/index.php/server/preprint/view/537", text: "Sets per session meta-regressions (preprint)" },
    { key: "Robinson 2024", url: "https://rke.abertay.ac.uk/en/publications/exploring-the-dose-response-relationship-between-estimated-resist/", text: "Proximity to failure meta-regressions, Sports Medicine" },
    { key: "Refalo 2024", url: "https://doi.org/10.1080/02640414.2024.2321021", text: "Failure vs 1–2 reps in reserve in trained lifters" },
    { key: "Singer 2024", url: "https://doi.org/10.3389/fspor.2024.1429789", text: "Rest interval meta-analysis" },
    { key: "Zhang 2025", url: "https://doi.org/10.1007/s40279-025-02176-8", text: "Supersets vs traditional sets meta-analysis, Sports Medicine" },
    { key: "Nunes 2021", url: "https://pubmed.ncbi.nlm.nih.gov/32077380/", text: "Exercise order meta-analysis" },
    { key: "Pareja-Blanco 2020", url: "https://pubmed.ncbi.nlm.nih.gov/30036284/", text: "Recovery time after sets to failure" },
    { key: "Ribeiro 2020", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC7558980/", text: "Specific warm-ups for squat and bench" },
    { key: "Maeo 2023", url: "https://pubmed.ncbi.nlm.nih.gov/35819335/", text: "Overhead vs neutral triceps extensions" },
    { key: "Maeo 2021", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC7969179", text: "Seated vs lying leg curls" },
    { key: "Kubo 2019", url: "https://pubmed.ncbi.nlm.nih.gov/31230110/", text: "Squat depth and leg muscle growth" },
    { key: "Zabaleta-Korta 2021", url: "https://pubmed.ncbi.nlm.nih.gov/34743671/", text: "Squats vs leg extensions" },
    { key: "Kassiano 2025", url: "https://pubmed.ncbi.nlm.nih.gov/39809454/", text: "Preacher vs incline curls" },
    { key: "Larsen 2025", url: "https://doi.org/10.3389/fphys.2025.1611468", text: "Cable vs dumbbell lateral raises" },
    { key: "Plotkin 2023", url: "https://doi.org/10.3389/fphys.2023.1279170", text: "Squats vs hip thrusts for the glutes" },
  ];

  // ---------------------------------------------------------------------------
  // Dates
  // ---------------------------------------------------------------------------
  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function validDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [y, m, d] = value.split("-").map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }
  function dayIndex(value) {
    const [y, m, d] = value.split("-").map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
  }
  function daysBetween(from, to) { return dayIndex(to) - dayIndex(from); }
  function shiftDate(value, count) {
    const [y, m, d] = value.split("-").map(Number);
    const date = new Date(Date.UTC(y, m - 1, d + count));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
  }
  function uid(prefix) {
    return `${prefix}_${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`}`;
  }
  function safeId(value) { return typeof value === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(value) ? value : ""; }
  function isoOrEmpty(value) { return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : ""; }

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  function defaultState() {
    return { minutes: DEFAULT_MINUTES, pace: DEFAULT_PACE, current: null, sessions: [] };
  }

  function normalizeItem(raw) {
    if (!raw || typeof raw !== "object" || !LIBRARY[raw.ex]) return null;
    const sets = Math.max(1, Math.min(6, Math.round(Number(raw.sets) || 3)));
    return { id: safeId(raw.id) || uid("ti"), ex: raw.ex, sets, done: raw.done === true };
  }

  function normalizeCurrent(raw) {
    if (!raw || typeof raw !== "object" || !validDate(raw.date) || !Array.isArray(raw.blocks)) return null;
    const blocks = raw.blocks
      .filter(block => block && typeof block === "object" && Array.isArray(block.items))
      .map(block => ({ id: safeId(block.id) || uid("tb"), items: block.items.map(normalizeItem).filter(Boolean).slice(0, 2) }))
      .filter(block => block.items.length);
    if (!blocks.length) return null;
    return {
      id: safeId(raw.id) || uid("tw"),
      date: raw.date,
      minutes: TIME_CHOICES.includes(Number(raw.minutes)) ? Number(raw.minutes) : DEFAULT_MINUTES,
      sore: Array.isArray(raw.sore) ? raw.sore.filter(id => SORE_CHOICES.some(c => c.id === id)) : [],
      createdAt: isoOrEmpty(raw.createdAt) || new Date().toISOString(),
      startedAt: isoOrEmpty(raw.startedAt),
      blocks,
    };
  }

  function normalizeSession(raw) {
    if (!raw || typeof raw !== "object" || !validDate(raw.date) || !Array.isArray(raw.items)) return null;
    const items = raw.items
      .filter(item => item && LIBRARY[item.ex])
      .map(item => ({ ex: item.ex, sets: Math.max(1, Math.min(6, Math.round(Number(item.sets) || 0))) }));
    if (!items.length) return null;
    return {
      id: safeId(raw.id) || uid("ts"),
      date: raw.date,
      minutes: Math.max(0, Math.min(240, Math.round(Number(raw.minutes) || 0))),
      startedAt: isoOrEmpty(raw.startedAt),
      finishedAt: isoOrEmpty(raw.finishedAt),
      items,
    };
  }

  function normalize(raw) {
    const base = defaultState();
    const value = raw && typeof raw === "object" ? raw : {};
    const minutes = Number(value.minutes);
    const pace = Number(value.pace);
    const seen = new Set();
    const sessions = (Array.isArray(value.sessions) ? value.sessions : [])
      .map(normalizeSession)
      .filter(session => session && !seen.has(session.id) && seen.add(session.id))
      .sort((a, b) => a.date.localeCompare(b.date) || a.finishedAt.localeCompare(b.finishedAt));
    const cutoff = shiftDate(today(), -KEEP_DAYS);
    return {
      minutes: TIME_CHOICES.includes(minutes) ? minutes : base.minutes,
      pace: Number.isFinite(pace) ? Math.min(1.5, Math.max(0.8, Math.round(pace * 100) / 100)) : base.pace,
      current: normalizeCurrent(value.current),
      sessions: sessions.filter(session => session.date >= cutoff),
    };
  }

  function hasData(slice) {
    return Boolean(slice && ((Array.isArray(slice.sessions) && slice.sessions.length) || slice.current));
  }

  // ---------------------------------------------------------------------------
  // What each muscle has had
  // ---------------------------------------------------------------------------
  function appGroupsFor(items) {
    const groups = new Set();
    for (const item of items) {
      const ex = LIBRARY[item.ex];
      if (!ex) continue;
      for (const [muscle, share] of Object.entries(ex.muscles)) {
        if (share >= 1) groups.add(MUSCLES[muscle].group);
      }
      if (ex.pattern === "hinge") groups.add("marklift");
    }
    return APP_GROUP_ORDER.filter(group => groups.has(group));
  }

  function muscleLoads(training, exercise, refDate) {
    const byDate = new Map();
    const add = (date, muscle, sets, estimated) => {
      if (!MUSCLES[muscle] || !(sets > 0)) return;
      if (!byDate.has(date)) byDate.set(date, {});
      const day = byDate.get(date);
      const entry = day[muscle] || (day[muscle] = { sets: 0, estimated: false });
      entry.sets += sets;
      entry.estimated = entry.estimated || Boolean(estimated);
    };
    const covered = new Map();
    for (const session of training?.sessions || []) {
      if (!validDate(session.date) || session.date > refDate) continue;
      for (const item of session.items || []) {
        const ex = LIBRARY[item.ex];
        if (!ex) continue;
        for (const [muscle, share] of Object.entries(ex.muscles)) add(session.date, muscle, share * item.sets, false);
      }
      const groups = covered.get(session.date) || new Set();
      appGroupsFor(session.items || []).forEach(group => groups.add(group));
      covered.set(session.date, groups);
    }
    const workouts = exercise && typeof exercise.workouts === "object" ? exercise.workouts : {};
    for (const date of Object.keys(workouts)) {
      if (!validDate(date) || date > refDate || !Array.isArray(workouts[date])) continue;
      const already = covered.get(date) || new Set();
      const groups = new Set();
      for (const workout of workouts[date]) {
        // Sessions finished here are counted exactly above. A lift logged on
        // the same day as a Train session is a record from that workout.
        if (!workout || workout.trainId || (already.size && workout.weight > 0)) continue;
        (workout.muscleGroups || []).forEach(group => { if (!already.has(group)) groups.add(group); });
      }
      for (const group of groups) {
        for (const [muscle, sets] of Object.entries(LOG_ESTIMATE[group] || {})) add(date, muscle, sets, true);
      }
    }
    return byDate;
  }

  function muscleStatus(training, exercise, refDate = today()) {
    const status = Object.fromEntries(MUSCLE_KEYS.map(key => [key, { week: 0, today: 0, last: null, days: null, estimated: false }]));
    for (const [date, muscles] of muscleLoads(training, exercise, refDate)) {
      const age = daysBetween(date, refDate);
      for (const [muscle, entry] of Object.entries(muscles)) {
        const item = status[muscle];
        if (age >= 0 && age <= 6) {
          item.week += entry.sets;
          if (entry.estimated) item.estimated = true;
        }
        if (age === 0) item.today += entry.sets;
        if (entry.sets >= 2 && (!item.last || date > item.last)) item.last = date;
      }
    }
    for (const item of Object.values(status)) {
      item.week = Math.round(item.week * 2) / 2;
      item.days = item.last ? daysBetween(item.last, refDate) : null;
    }
    return status;
  }

  // Failure training can leave a muscle weaker for up to about 48 hours
  // (Pareja-Blanco 2020). Small, low-damage muscles come back sooner.
  function readiness(muscle, item, sore) {
    if (sore.has(muscle)) return 0;
    if (item.days === null) return 1;
    if (item.days <= 0) return item.today >= 2 ? 0 : 1;
    const small = MUSCLES[muscle].small;
    if (item.days === 1) return small ? 0.6 : 0.25;
    if (item.days === 2) return small ? 1 : 0.85;
    return 1;
  }
  function urgency(item) {
    if (item.days === null) return 1.15;
    return Math.min(1.4, 1 + Math.max(0, item.days - 3) * 0.08);
  }

  // ---------------------------------------------------------------------------
  // Building a session
  // ---------------------------------------------------------------------------
  function primaryOf(ex) {
    return Object.entries(ex.muscles).find(([, share]) => share >= 1)?.[0] || Object.keys(ex.muscles)[0];
  }
  function shares(a, b) {
    return Object.entries(a.muscles).some(([muscle, share]) => share >= 0.5 && (b.muscles[muscle] || 0) >= 0.5);
  }
  function setValue(muscle, weekSoFar, sessionSoFar) {
    const info = MUSCLES[muscle];
    if (!info.priority || sessionSoFar >= SESSION_CAP) return 0;
    // Growth keeps rising with weekly sets but with diminishing returns, and
    // per-session benefit flattens around 11 fractional sets (Remmert 2025).
    const weekly = weekSoFar < info.target ? 1 : 0.45 * Math.exp(-(weekSoFar - info.target) / 6);
    const session = sessionSoFar < 5 ? 1 : sessionSoFar < 8 ? 0.7 : 0.35;
    return info.priority * weekly * session;
  }

  function buildContext(options) {
    const status = options.status;
    const sore = new Set();
    (options.sore || []).forEach(id => SORE_CHOICES.find(choice => choice.id === id)?.muscles.forEach(m => sore.add(m)));
    const ready = {};
    const urge = {};
    for (const muscle of MUSCLE_KEYS) {
      ready[muscle] = readiness(muscle, status[muscle], sore);
      urge[muscle] = urgency(status[muscle]);
    }
    const lowerBackSore = (options.sore || []).includes("lowerBack");
    const avoid = new Set(options.avoid || []);
    const pool = EXERCISES.filter(ex => {
      if (lowerBackSore && ex.flag === "back") return false;
      return Object.entries(ex.muscles).every(([muscle, share]) => share < 0.5 || ready[muscle] > 0);
    });
    return {
      status, ready, urge, pool, avoid,
      minutes: options.minutes,
      lastUsed: options.lastUsed || {},
      plan: Object.fromEntries(MUSCLE_KEYS.map(m => [m, 0])),
      direct: Object.fromEntries(MUSCLE_KEYS.map(m => [m, 0])),
      warm: new Set(),
    };
  }

  function exerciseValue(ex, sets, ctx) {
    let total = 0;
    for (const [muscle, share] of Object.entries(ex.muscles)) {
      let week = ctx.status[muscle].week + ctx.plan[muscle];
      let session = ctx.plan[muscle];
      for (let i = 0; i < sets; i += 1) {
        total += share * setValue(muscle, week, session) * ctx.ready[muscle] * ctx.urge[muscle];
        week += share;
        session += share;
      }
    }
    // Alternate between close variants so each muscle is trained at more than
    // one angle across the week. Rebuilding steers away from the last plan.
    const primary = primaryOf(ex);
    const lastForMuscle = ctx.lastUsed[`muscle:${primary}`];
    const variety = lastForMuscle && lastForMuscle === ex.id ? 0.85 : 1;
    const rebuild = ctx.avoid.has(ex.id) ? 0.6 : 1;
    return total * ex.pref * variety * rebuild;
  }

  function estimateCost(ex, sets, ctx) {
    const primary = primaryOf(ex);
    const ramp = RAMPS[ex.warm] || RAMPS.iso;
    const warmSets = (ctx.warm.has(primary) ? ramp.warm : ramp.cold).length;
    const perSet = WORK[ex.kind] + REST_PAIR[ex.kind] + 15;
    return SETUP[ex.kind] + TRANSITION + warmSets * WARM_SET_SECONDS + sets * perSet;
  }

  function setOptions(ex, ctx) {
    const primary = primaryOf(ex);
    const info = MUSCLES[primary];
    const deficit = info.target - ctx.status[primary].week;
    const options = [3];
    if (ctx.minutes >= 60 && ["sideDelts", "lats", "quads"].includes(primary) && deficit >= 8 && ctx.direct[primary] === 0) options.push(4);
    options.push(2);
    return options;
  }

  function capOk(ex, sets, ctx) {
    return Object.entries(ex.muscles).every(([muscle, share]) => {
      if (ctx.plan[muscle] + share * sets > SESSION_CAP + 1e-9) return false;
      return share < 1 || ctx.direct[muscle] + sets <= DIRECT_CAP;
    });
  }

  // Quads and chest start with a compound: deep squats also grow the glutes
  // and adductors (Kubo 2019) and pressing is the strength lift you track.
  // Leg extensions and flys then add what the compound misses.
  const ANCHORED = new Set(["quads", "chest"]);
  function heavyLimit(ctx) { return ctx.minutes <= 30 ? 1 : ctx.minutes <= 75 ? 2 : 3; }
  function anchorOk(ex, chosen, ctx) {
    const primary = primaryOf(ex);
    if (ex.kind !== "isolation" || !ANCHORED.has(primary)) return true;
    if (chosen.some(item => item.ex.kind !== "isolation" && primaryOf(item.ex) === primary)) return true;
    if (chosen.filter(item => item.ex.kind === "heavy").length >= heavyLimit(ctx)) return true;
    return !ctx.pool.some(other => other.kind !== "isolation" && primaryOf(other) === primary);
  }

  function patternOk(ex, chosen, ctx) {
    const same = chosen.filter(item => item.ex.pattern === ex.pattern).length;
    if (same >= (REPEATABLE_PATTERNS.has(ex.pattern) ? 2 : 1)) return false;
    if (ex.kind === "heavy") {
      const heavy = chosen.filter(item => item.ex.kind === "heavy");
      if (heavy.length >= heavyLimit(ctx)) return false;
      // Two heavy presses or squats for one muscle only in long sessions.
      if (ctx.minutes < 90 && heavy.some(item => primaryOf(item.ex) === primaryOf(ex))) return false;
    }
    return true;
  }

  function addChoice(chosen, choice, ctx) {
    chosen.push(choice);
    for (const [muscle, share] of Object.entries(choice.ex.muscles)) {
      ctx.plan[muscle] += share * choice.sets;
      if (share >= 1) ctx.direct[muscle] += choice.sets;
      if (share >= 0.5) ctx.warm.add(muscle);
    }
  }

  function removeChoice(chosen, index, ctx) {
    const [choice] = chosen.splice(index, 1);
    for (const [muscle, share] of Object.entries(choice.ex.muscles)) {
      ctx.plan[muscle] -= share * choice.sets;
      if (share >= 1) ctx.direct[muscle] -= choice.sets;
    }
    ctx.warm = new Set();
    chosen.forEach(item => Object.entries(item.ex.muscles).forEach(([muscle, share]) => { if (share >= 0.5) ctx.warm.add(muscle); }));
  }

  function pickNext(chosen, ctx, budget, used) {
    let best = null;
    for (const ex of ctx.pool) {
      if (chosen.some(item => item.ex.id === ex.id) || !patternOk(ex, chosen, ctx) || !anchorOk(ex, chosen, ctx)) continue;
      for (const sets of setOptions(ex, ctx)) {
        if (!capOk(ex, sets, ctx)) continue;
        const value = exerciseValue(ex, sets, ctx);
        if (!(value > 0.05)) continue;
        const cost = estimateCost(ex, sets, ctx);
        if (used + cost > budget * 1.04) continue;
        // Value per minute, softened so a big lift's warm-up time doesn't
        // always lose to cheap isolation work.
        const score = (value / Math.pow(cost, 0.8)) * (sets === 2 ? 0.85 : 1);
        if (!best || score > best.score + 1e-12) best = { ex, sets, value, cost, score };
      }
    }
    return best;
  }

  function arrange(chosen) {
    const rank = item => (item.ex.pattern === "abs" ? 3 : { heavy: 0, compound: 1, isolation: 2 }[item.ex.kind]);
    const ordered = chosen.slice().sort((a, b) => rank(a) - rank(b) || b.value - a.value || a.ex.id.localeCompare(b.ex.id));
    const blocks = [];
    const used = new Set();
    for (let i = 0; i < ordered.length; i += 1) {
      if (used.has(i)) continue;
      used.add(i);
      const a = ordered[i];
      // Overhead triceps work may move later for a warm elbow, so it never
      // pairs with a heavy lift that has to stay at the start.
      const fits = j => {
        const b = ordered[j];
        if (used.has(j) || shares(a.ex, b.ex) || (a.ex.kind === "heavy" && b.ex.kind === "heavy")) return false;
        return !((a.ex.flag === "elbow" && b.ex.kind === "heavy") || (b.ex.flag === "elbow" && a.ex.kind === "heavy"));
      };
      let partner = -1;
      if (a.ex.kind === "heavy") {
        // A heavy lift pairs best with a small, low-fatigue exercise.
        for (let j = i + 1; j < ordered.length; j += 1) if (fits(j) && ordered[j].ex.kind === "isolation") { partner = j; break; }
      }
      if (partner < 0) for (let j = i + 1; j < ordered.length; j += 1) if (fits(j)) { partner = j; break; }
      if (partner >= 0) {
        used.add(partner);
        blocks.push([a, ordered[partner]]);
      } else blocks.push([a]);
    }
    // Overhead triceps work only once the elbow is warm: after pressing or
    // pushdowns. Move the block after the first one that warms the elbow.
    const warmsElbow = block => block.some(item => PRESS_PATTERNS.has(item.ex.pattern) || item.ex.pattern === "tricepsPushdown");
    const overheadIndex = blocks.findIndex(block => block.some(item => item.ex.flag === "elbow"));
    const warmerIndex = blocks.findIndex(warmsElbow);
    if (overheadIndex >= 0 && warmerIndex > overheadIndex) {
      const [moved] = blocks.splice(overheadIndex, 1);
      blocks.splice(warmerIndex, 0, moved);
    }
    return blocks;
  }

  function annotate(blocks) {
    // Warm-ups follow the session order: the first exercise to load a muscle
    // gets the full ramp, later ones need little or none.
    const warm = new Set();
    let elbow = "cold";
    return blocks.map((block, blockIndex) => ({
      label: String(blockIndex + 1),
      items: block.map((item, index) => {
        const ex = item.ex || LIBRARY[item.exId];
        const primary = primaryOf(ex);
        let ramp;
        if (ex.flag === "elbow") {
          ramp = elbow === "pushdown" ? [] : elbow === "press" ? [[50, 12]] : [["pushdown", 15], [50, 12]];
        } else {
          const profile = RAMPS[ex.warm] || RAMPS.iso;
          ramp = warm.has(primary) ? profile.warm : profile.cold;
        }
        return { ...item, tag: block.length > 1 ? `${blockIndex + 1}${"ab"[index]}` : String(blockIndex + 1), ramp };
      }).map((item, index, list) => {
        if (index === list.length - 1) {
          for (const entry of list) {
            const ex = entry.ex;
            Object.entries(ex.muscles).forEach(([muscle, share]) => { if (share >= 0.5) warm.add(muscle); });
            if (ex.pattern === "tricepsPushdown") elbow = "pushdown";
            else if (PRESS_PATTERNS.has(ex.pattern) && elbow === "cold") elbow = "press";
          }
        }
        return item;
      }),
    }));
  }

  function blockSeconds(items) {
    let seconds = TRANSITION;
    for (const item of items) seconds += SETUP[item.ex.kind] + item.ramp.length * WARM_SET_SECONDS;
    if (items.length === 1) {
      const [item] = items;
      seconds += item.sets * WORK[item.ex.kind] + (item.sets - 1) * REST_SOLO[item.ex.kind];
      return seconds;
    }
    const [a, b] = items;
    const rounds = Math.min(a.sets, b.sets);
    const rest = Math.max(REST_PAIR[a.ex.kind], REST_PAIR[b.ex.kind]);
    seconds += rounds * (WORK[a.ex.kind] + WORK[b.ex.kind]) + (2 * rounds - 1) * rest;
    const longer = a.sets > b.sets ? a : b;
    seconds += Math.abs(a.sets - b.sets) * (REST_SOLO[longer.ex.kind] + WORK[longer.ex.kind]);
    return seconds;
  }

  function planSeconds(annotated, pace = 1) {
    return Math.round(annotated.reduce((sum, block) => sum + blockSeconds(block.items), 0) * pace);
  }

  function lastUsedMap(training) {
    const map = {};
    for (const session of (training?.sessions || []).slice().sort((a, b) => a.date.localeCompare(b.date))) {
      for (const item of session.items) {
        const ex = LIBRARY[item.ex];
        if (!ex) continue;
        map[item.ex] = session.date;
        map[`muscle:${primaryOf(ex)}`] = ex.id;
      }
    }
    return map;
  }

  // Builds the session: greedily adds the exercise with the most growth value
  // per minute, then pairs, orders and times it, trimming or topping up until
  // the estimate lands inside the time available.
  function generate(options) {
    const minutes = TIME_CHOICES.includes(Number(options.minutes)) ? Number(options.minutes) : DEFAULT_MINUTES;
    const pace = Number(options.pace) > 0 ? Number(options.pace) : DEFAULT_PACE;
    const ctx = buildContext({ ...options, minutes });
    const budget = (minutes * 60) / pace;
    // At most about two minutes over the time chosen, whatever the pace.
    const limit = budget + 100 / pace;
    const chosen = [];
    let used = 0;
    for (let guard = 0; guard < 16; guard += 1) {
      const next = pickNext(chosen, ctx, budget, used);
      if (!next) break;
      addChoice(chosen, next, ctx);
      used += next.cost;
    }
    let annotated = annotate(arrange(chosen));
    for (let guard = 0; guard < 12 && chosen.length; guard += 1) {
      const seconds = planSeconds(annotated);
      if (seconds > limit && chosen.length > 1) {
        // Trim the least valuable set first, then whole exercises.
        const weakest = chosen.reduce((low, item, index) => (item.value / item.sets < chosen[low].value / chosen[low].sets ? index : low), 0);
        if (chosen[weakest].sets > 2) {
          const item = chosen[weakest];
          removeChoice(chosen, weakest, ctx);
          addChoice(chosen, { ...item, sets: item.sets - 1, value: item.value * (item.sets - 1) / item.sets }, ctx);
        } else removeChoice(chosen, weakest, ctx);
      } else if (seconds < budget - 300) {
        const next = pickNext(chosen, ctx, budget, seconds);
        if (!next) break;
        addChoice(chosen, next, ctx);
      } else break;
      annotated = annotate(arrange(chosen));
    }
    // Never hand over a plan that runs past the time chosen.
    while (planSeconds(annotated) > limit && chosen.length > 1) {
      const weakest = chosen.reduce((low, item, index) => (item.value / item.sets < chosen[low].value / chosen[low].sets ? index : low), 0);
      const item = chosen[weakest];
      removeChoice(chosen, weakest, ctx);
      if (item.sets > 2) addChoice(chosen, { ...item, sets: item.sets - 1, value: item.value * (item.sets - 1) / item.sets }, ctx);
      annotated = annotate(arrange(chosen));
    }
    const blocks = annotated.map(block => ({
      id: uid("tb"),
      items: block.items.map(item => ({ id: uid("ti"), ex: item.ex.id, sets: item.sets, done: false })),
    }));
    return {
      id: uid("tw"),
      date: options.date || today(),
      minutes,
      sore: (options.sore || []).slice(),
      createdAt: new Date().toISOString(),
      startedAt: "",
      blocks,
    };
  }

  // Derived view of a stored plan: labels, warm-ups and time estimate.
  function describe(plan, pace = DEFAULT_PACE) {
    const blocks = (plan?.blocks || []).map(block => block.items.map(item => ({ ...item, ex: LIBRARY[item.ex] })).filter(item => item.ex));
    const annotated = annotate(blocks.filter(items => items.length));
    const totals = {};
    const direct = {};
    for (const block of annotated) {
      for (const item of block.items) {
        for (const [muscle, share] of Object.entries(item.ex.muscles)) {
          totals[muscle] = (totals[muscle] || 0) + share * item.sets;
          if (share >= 1) direct[muscle] = (direct[muscle] || 0) + item.sets;
        }
      }
    }
    const focus = Object.entries(direct)
      .filter(([muscle]) => !MUSCLES[muscle].passive)
      .sort((a, b) => b[1] - a[1] || MUSCLES[b[0]].priority - MUSCLES[a[0]].priority)
      .slice(0, 3)
      .map(([muscle]) => MUSCLES[muscle].label);
    const sets = annotated.reduce((sum, block) => sum + block.items.reduce((n, item) => n + item.sets, 0), 0);
    const count = annotated.reduce((sum, block) => sum + block.items.length, 0);
    return { blocks: annotated, seconds: planSeconds(annotated, pace), totals, focus, sets, count };
  }

  function swapOptions(plan, itemId, sore = []) {
    const items = (plan?.blocks || []).flatMap(block => block.items);
    const item = items.find(entry => entry.id === itemId);
    const ex = item && LIBRARY[item.ex];
    if (!ex) return [];
    const inPlan = new Set(items.map(entry => entry.ex));
    const soreMuscles = new Set();
    sore.forEach(id => SORE_CHOICES.find(choice => choice.id === id)?.muscles.forEach(m => soreMuscles.add(m)));
    const lowerBackSore = sore.includes("lowerBack");
    const primary = primaryOf(ex);
    const usable = ids => [...new Set(ids)]
      .filter(id => id !== ex.id && !inPlan.has(id) && LIBRARY[id])
      .map(id => LIBRARY[id])
      .filter(other => !(lowerBackSore && other.flag === "back"))
      .filter(other => Object.entries(other.muscles).every(([muscle, share]) => share < 0.5 || !soreMuscles.has(muscle)));
    // Same movement first; any exercise for the same muscle only as a fallback.
    const close = usable([...ex.swaps, ...EXERCISES.filter(other => other.pattern === ex.pattern).map(other => other.id)]);
    return close.length ? close : usable(EXERCISES.filter(other => primaryOf(other) === primary).map(other => other.id));
  }

  // The Exercise tab may hold a logged working weight for the same lift.
  function loggedWeight(exercise, exId) {
    const ex = LIBRARY[exId];
    if (!ex?.log || !exercise) return null;
    let pattern;
    try { pattern = new RegExp(ex.log, "i"); } catch (_) { return null; }
    const ids = new Set((exercise.exercises || []).filter(entry => pattern.test(String(entry.name || ""))).map(entry => entry.id));
    if (!ids.size) return null;
    let best = null;
    for (const [date, list] of Object.entries(exercise.workouts || {})) {
      if (!validDate(date) || !Array.isArray(list)) continue;
      for (const workout of list) {
        if (!ids.has(workout.exerciseId) || !(workout.weight > 0) || !(workout.reps > 0)) continue;
        const stamp = `${date}|${workout.createdAt || ""}`;
        if (!best || stamp > best.stamp) best = { stamp, date, weight: workout.weight, reps: workout.reps };
      }
    }
    return best && { date: best.date, weight: best.weight, reps: best.reps };
  }

  function roundLoad(kg, load) {
    if (!(kg > 0)) return 0;
    if (load === "dumbbell") return Math.max(2, Math.round(kg / 2) * 2);
    const rounded = Math.round(kg / 2.5) * 2.5;
    return load === "barbell" ? Math.max(20, rounded) : Math.max(2.5, rounded);
  }

  function rampText(ex, ramp, working) {
    return ramp.map(([pct, reps]) => {
      if (pct === "pushdown") return `light pushdowns × ${reps}`;
      if (working && ex.load !== "body") return `${formatKg(roundLoad(working * pct / 100, ex.load))} × ${reps}`;
      return `${pct}% × ${reps}`;
    }).join(" · ");
  }

  function formatKg(value) {
    return `${Number.isInteger(value) ? value : value.toFixed(1)} kg`;
  }

  function finishSession(training, plan, options = {}) {
    const doneOnly = options.mode === "done";
    const items = plan.blocks.flatMap(block => block.items).filter(item => !doneOnly || item.done).map(item => ({ ex: item.ex, sets: item.sets }));
    if (!items.length) return null;
    const finishedAt = options.now || new Date().toISOString();
    const startedAt = plan.startedAt || "";
    const minutes = startedAt ? Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 60000) : 0;
    const session = { id: plan.id, date: plan.date, minutes: minutes > 0 && minutes < 240 ? minutes : 0, startedAt, finishedAt, items };
    // Learn how long sessions really take compared with the estimate.
    if (session.minutes >= 10 && !doneOnly) {
      const estimate = describe(plan, 1).seconds / 60;
      const ratio = session.minutes / estimate;
      if (estimate > 0 && ratio > 0.6 && ratio < 1.8) {
        training.pace = Math.min(1.5, Math.max(0.8, Math.round((training.pace * 0.7 + ratio * 0.3) * 100) / 100));
      }
    }
    training.sessions = training.sessions.filter(existing => existing.id !== session.id).concat(session);
    training.current = null;
    return session;
  }

  // ---------------------------------------------------------------------------
  // Drawings: simple stick figures, as in the training doc.
  // ---------------------------------------------------------------------------
  const INK = "#17181c";
  const PAD = "#cfcbc0";
  const LINE = "#c4c0b3";
  const FIGURES = {
    bench: [["g"], ["e", 46, 86, 154, 86], ["c", 62, 86, 62, 112], ["c", 140, 86, 140, 112], ["b", 61, 79, 112, 79, 135, 92, 140, 111], ["b", 71, 79, 77, 59, 76, 42], ["h", 53, 78], ["o", 76, 34, 10.5]],
    inclineDb: [["g"], ["e", 56, 50, 82, 93], ["e", 82, 93, 118, 93], ["c", 98, 93, 98, 112], ["b", 66, 56, 87, 88, 117, 88, 123, 111], ["b", 71, 64, 77, 45, 77, 28], ["h", 60, 48], ["db", 77, 23, 20]],
    cableFly: [["g"], ["c", 22, 24, 22, 112], ["c", 178, 24, 178, 112], ["c", 22, 40, 50, 58], ["c", 178, 40, 150, 58], ["pu", 22, 40], ["pu", 178, 40], ["b", 50, 58, 75, 43, 100, 38, 125, 43, 150, 58], ["b", 100, 30, 100, 70], ["b", 94, 111, 95, 90, 100, 70, 105, 90, 106, 111], ["h", 100, 22]],
    pecDeck: [["g"], ["c", 64, 14, 136, 14], ["c", 64, 14, 60, 46], ["c", 136, 14, 140, 46], ["e", 82, 90, 118, 90], ["c", 100, 90, 100, 112], ["b", 58, 46, 79, 49, 100, 47, 121, 49, 142, 46], ["b", 100, 40, 100, 84], ["b", 92, 111, 92, 96, 100, 84, 108, 96, 108, 111], ["h", 100, 32], ["ar", 32, 68, 48, 68], ["ar", 168, 68, 152, 68]],
    reverseDeck: [["g"], ["c", 64, 14, 136, 14], ["c", 64, 14, 60, 46], ["c", 136, 14, 140, 46], ["e", 82, 90, 118, 90], ["c", 100, 90, 100, 112], ["b", 56, 47, 79, 49, 100, 47, 121, 49, 144, 47], ["b", 100, 40, 100, 84], ["b", 92, 111, 92, 96, 100, 84, 108, 96, 108, 111], ["h", 100, 32], ["ar", 46, 68, 30, 68], ["ar", 154, 68, 170, 68]],
    latPulldown: [["g"], ["c", 100, 8, 100, 18], ["e", 54, 18, 146, 18], ["e", 82, 92, 118, 92], ["c", 100, 92, 100, 112], ["b", 70, 20, 80, 46, 100, 53, 120, 46, 130, 20], ["b", 100, 53, 100, 86], ["b", 92, 111, 92, 97, 100, 86, 108, 97, 108, 111], ["h", 100, 45]],
    machinePulldown: [["g"], ["c", 60, 12, 74, 22], ["c", 140, 12, 126, 22], ["d", 76, 24, 5], ["d", 124, 24, 5], ["e", 82, 92, 118, 92], ["c", 100, 92, 100, 112], ["b", 77, 28, 82, 48, 100, 54, 118, 48, 123, 28], ["b", 100, 54, 100, 86], ["b", 92, 111, 92, 97, 100, 86, 108, 97, 108, 111], ["h", 100, 46]],
    chestRow: [["g"], ["e", 70, 102, 126, 66], ["c", 100, 84, 100, 112], ["b", 127, 67, 80, 96, 69, 111], ["b", 120, 71, 123, 100], ["c", 114, 102, 132, 102], ["h", 134, 60]],
    cableRow: [["g"], ["e", 30, 97, 68, 97], ["c", 46, 97, 46, 112], ["e", 111, 80, 107, 104], ["c", 136, 46, 136, 112], ["c", 136, 92, 99, 77], ["pu", 136, 92], ["b", 56, 91, 64, 61], ["b", 56, 91, 82, 82, 104, 93], ["b", 64, 68, 99, 77], ["h", 67, 53]],
    dbShoulderPress: [["g"], ["e", 82, 92, 118, 92], ["c", 100, 92, 100, 112], ["b", 77, 24, 77, 47, 100, 47, 123, 47, 123, 24], ["b", 100, 47, 100, 86], ["b", 92, 111, 92, 97, 100, 86, 108, 97, 108, 111], ["h", 100, 38], ["db", 77, 19, 22], ["db", 123, 19, 22]],
    cableLateral: [["g"], ["c", 166, 28, 166, 112], ["c", 166, 104, 50, 42], ["pu", 166, 104], ["b", 50, 42, 75, 38, 100, 36, 113, 40, 116, 64], ["b", 100, 30, 100, 70], ["b", 94, 111, 95, 90, 100, 70, 105, 90, 106, 111], ["h", 100, 22]],
    dbLateral: [["g"], ["b", 57, 44, 79, 40, 100, 36, 121, 40, 143, 44], ["b", 100, 30, 100, 70], ["b", 94, 111, 95, 90, 100, 70, 105, 90, 106, 111], ["h", 100, 22], ["d", 52, 45, 5.5], ["d", 148, 45, 5.5]],
    machineLateral: [["g"], ["e", 82, 92, 118, 92], ["c", 100, 92, 100, 112], ["e", 70, 38, 70, 56], ["e", 130, 38, 130, 56], ["b", 72, 62, 76, 46, 100, 50, 124, 46, 128, 62], ["b", 100, 50, 100, 86], ["b", 92, 111, 92, 97, 100, 86, 108, 97, 108, 111], ["h", 100, 42]],
    facePull: [["g"], ["c", 172, 30, 172, 112], ["c", 172, 40, 104, 22], ["pu", 172, 40], ["b", 104, 40, 91, 31, 104, 22], ["b", 104, 32, 103, 70], ["b", 97, 111, 100, 90, 103, 70, 108, 90, 111, 111], ["h", 108, 26]],
    inclineCurl: [["g"], ["e", 46, 38, 67, 92], ["e", 67, 92, 108, 92], ["c", 73, 92, 73, 112], ["c", 102, 92, 102, 112], ["b", 54, 44, 72, 88, 106, 88, 110, 111], ["b", 58, 52, 62, 97], ["h", 48, 38], ["db", 62, 102, 18]],
    hammerCurl: [["g"], ["b", 88, 64, 88, 49, 91, 35, 109, 35, 113, 51, 117, 38], ["b", 100, 30, 100, 70], ["b", 94, 111, 95, 90, 100, 70, 105, 90, 106, 111], ["h", 100, 22], ["dbv", 83, 64, 18], ["dbv", 122, 36, 18]],
    bayesianCurl: [["g"], ["c", 24, 30, 24, 112], ["c", 24, 64, 80, 73], ["pu", 24, 64], ["b", 104, 40, 94, 58, 80, 73], ["b", 104, 32, 101, 70], ["b", 92, 111, 96, 90, 101, 70, 109, 90, 114, 111], ["h", 105, 24]],
    preacherCurl: [["g"], ["e", 106, 58, 132, 84], ["c", 132, 84, 132, 112], ["e", 70, 92, 98, 92], ["c", 84, 92, 84, 112], ["b", 93, 52, 87, 89, 109, 91, 111, 111], ["b", 96, 60, 117, 71, 129, 51], ["h", 95, 44], ["d", 131, 46, 4.8]],
    overheadExt: [["g"], ["c", 22, 28, 22, 112], ["c", 22, 52, 105, 37], ["pu", 22, 52], ["b", 113, 57, 121, 35, 105, 37], ["b", 113, 56, 93, 86], ["b", 81, 111, 93, 86, 104, 97, 108, 111], ["h", 119, 48]],
    pushdown: [["g"], ["c", 170, 32, 170, 112], ["c", 170, 42, 122, 80], ["pu", 170, 42], ["b", 104, 40, 103, 62, 120, 80], ["c", 113, 81, 129, 81], ["b", 104, 32, 102, 70], ["b", 95, 111, 98, 90, 102, 70, 106, 90, 108, 111], ["h", 105, 24]],
    pendulum: [["g"], ["c", 34, 112, 49, 30], ["pu", 49, 30], ["c", 49, 30, 70, 46], ["e", 59, 46, 79, 84], ["e", 118, 105, 152, 99], ["b", 66, 52, 90, 87, 122, 73, 128, 103], ["b", 70, 58, 79, 70, 84, 59], ["h", 63, 44]],
    legPress: [["g"], ["e", 32, 64, 60, 96], ["e", 60, 96, 82, 96], ["c", 52, 96, 52, 112], ["c", 92, 108, 166, 40], ["e", 120, 50, 137, 79], ["b", 42, 69, 66, 92, 97, 66, 124, 68], ["b", 48, 76, 57, 90, 68, 95], ["h", 35, 61]],
    legExtension: [["g"], ["e", 50, 38, 56, 92], ["e", 56, 92, 98, 92], ["c", 77, 92, 77, 112], ["b", 58, 44, 62, 88, 99, 88, 133, 73], ["b", 60, 52, 68, 71, 79, 78], ["h", 58, 35], ["d", 137, 72, 6]],
    seatedCurl: [["g"], ["e", 45, 34, 53, 92], ["e", 53, 92, 97, 92], ["c", 76, 92, 76, 112], ["e", 76, 78, 101, 78], ["b", 60, 39, 58, 88, 96, 88, 119, 107], ["b", 60, 47, 70, 65, 84, 70], ["h", 62, 30], ["d", 124, 109, 5.5]],
    lyingCurl: [["g"], ["e", 38, 86, 134, 82], ["c", 56, 86, 56, 112], ["c", 118, 83, 118, 112], ["b", 49, 77, 96, 77, 125, 75, 119, 47], ["b", 56, 79, 47, 93], ["h", 40, 73], ["d", 117, 42, 5.5]],
    rdl: [["g"], ["b", 114, 48, 70, 63, 86, 88, 90, 111], ["b", 108, 51, 106, 84], ["h", 122, 44], ["o", 104, 92, 11]],
    cableCrunch: [["g"], ["c", 24, 26, 24, 112], ["c", 24, 36, 72, 64], ["pu", 24, 36], ["q", 110, 78, 100, 46, 82, 64], ["b", 110, 78, 111, 108, 140, 110], ["b", 82, 64, 75, 57, 72, 64], ["h", 77, 76]],
    legRaise: [["e", 54, 14, 146, 14], ["b", 100, 16, 97, 40, 104, 65, 129, 20], ["h", 89, 41]],
  };

  function figure(id, label = "") {
    const shapes = FIGURES[id] || FIGURES.bench;
    const parts = [];
    const pts = values => values.join(" ");
    for (const shape of shapes) {
      const [type, ...v] = shape;
      if (type === "g") parts.push(`<line x1="14" y1="112.5" x2="186" y2="112.5" stroke="#e6e3dc" stroke-width="1.6"/>`);
      else if (type === "b") parts.push(`<polyline points="${pts(v)}" fill="none" stroke="${INK}" stroke-width="6.6" stroke-linecap="round" stroke-linejoin="round"/>`);
      else if (type === "e") parts.push(`<polyline points="${pts(v)}" fill="none" stroke="${PAD}" stroke-width="6.6" stroke-linecap="round" stroke-linejoin="round"/>`);
      else if (type === "c") parts.push(`<polyline points="${pts(v)}" fill="none" stroke="${LINE}" stroke-width="2" stroke-linecap="round"/>`);
      else if (type === "h") parts.push(`<circle cx="${v[0]}" cy="${v[1]}" r="7.6" fill="${INK}"/>`);
      else if (type === "o") parts.push(`<circle cx="${v[0]}" cy="${v[1]}" r="${v[2]}" fill="none" stroke="${LINE}" stroke-width="2.6"/>`);
      else if (type === "d") parts.push(`<circle cx="${v[0]}" cy="${v[1]}" r="${v[2]}" fill="${PAD}"/>`);
      else if (type === "pu") parts.push(`<circle cx="${v[0]}" cy="${v[1]}" r="3.4" fill="#fff" stroke="${LINE}" stroke-width="2"/>`);
      else if (type === "q") parts.push(`<path d="M${v[0]} ${v[1]} Q${v[2]} ${v[3]} ${v[4]} ${v[5]}" fill="none" stroke="${INK}" stroke-width="6.6" stroke-linecap="round"/>`);
      else if (type === "ar") {
        const [x1, y1, x2, y2] = v;
        const dir = Math.sign(x2 - x1) || 1;
        parts.push(`<polyline points="${x1} ${y1} ${x2} ${y2}" fill="none" stroke="${LINE}" stroke-width="2.4" stroke-linecap="round"/><polyline points="${x2 - dir * 6} ${y2 - 5} ${x2} ${y2} ${x2 - dir * 6} ${y2 + 5}" fill="none" stroke="${LINE}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`);
      } else if (type === "db") {
        const [x, y, len] = v;
        parts.push(`<line x1="${x - len / 2}" y1="${y}" x2="${x + len / 2}" y2="${y}" stroke="${PAD}" stroke-width="3" stroke-linecap="round"/><line x1="${x - len / 2}" y1="${y - 4.5}" x2="${x - len / 2}" y2="${y + 4.5}" stroke="${PAD}" stroke-width="4.5" stroke-linecap="round"/><line x1="${x + len / 2}" y1="${y - 4.5}" x2="${x + len / 2}" y2="${y + 4.5}" stroke="${PAD}" stroke-width="4.5" stroke-linecap="round"/>`);
      } else if (type === "dbv") {
        const [x, y, len] = v;
        parts.push(`<line x1="${x}" y1="${y - len / 2}" x2="${x}" y2="${y + len / 2}" stroke="${PAD}" stroke-width="3" stroke-linecap="round"/><line x1="${x - 4.5}" y1="${y - len / 2}" x2="${x + 4.5}" y2="${y - len / 2}" stroke="${PAD}" stroke-width="4.5" stroke-linecap="round"/><line x1="${x - 4.5}" y1="${y + len / 2}" x2="${x + 4.5}" y2="${y + len / 2}" stroke="${PAD}" stroke-width="4.5" stroke-linecap="round"/>`);
      }
    }
    const title = label ? `<title>${escapeHTML(label)}</title>` : "";
    return `<svg viewBox="12 4 176 112" role="img"${label ? "" : ' aria-hidden="true"'} focusable="false">${title}${parts.join("")}</svg>`;
  }

  // ---------------------------------------------------------------------------
  // View
  // ---------------------------------------------------------------------------
  let host = null;
  let ui = { soreOpen: false, sore: [], undo: null, confirmFinish: false, confirm: "", detailId: "", notice: "" };
  let tickTimer = 0;

  const icons = {
    check: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12 4 4L19 6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    rebuild: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 9 6 6 6-6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    swap: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 7h12m-3-3 3 3-3 3M17 17H5m3 3-3-3 3-3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function state() { return host.getState(); }
  function $(id) { return document.getElementById(id); }
  function commit(message) {
    host.commit();
    render();
    if (message && typeof host.toast === "function") host.toast(message);
  }
  function minutesText(seconds) { return `${Math.max(1, Math.round(seconds / 60))} min`; }
  function dateLabel(value) {
    const [y, m, d] = value.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  }
  function clock(iso) {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  function restText(item, block) {
    if (block.items.length > 1) {
      const rest = Math.max(...block.items.map(entry => REST_PAIR[entry.ex.kind]));
      return `Alternate ${block.items.map(entry => entry.tag).join(" and ")}, ${rest} s rest between`;
    }
    const rest = REST_SOLO[item.ex.kind];
    return `Rest ${rest >= 120 ? `${rest / 60} min` : `${rest} s`} between sets`;
  }

  function buildMarkup() {
    return `
      <div class="tr-shell">
        <div id="tr-main"></div>
        <section class="tr-card tr-week" aria-labelledby="tr-week-title">
          <div class="tr-card-head"><h3 id="tr-week-title">Last 7 days</h3><span class="tr-muted">hard sets</span></div>
          <div id="tr-week-list" class="tr-week-list"></div>
          <p id="tr-week-note" class="tr-muted tr-week-note"></p>
        </section>
        <details class="tr-card tr-science">
          <summary><span>How workouts are built</span>${icons.chevron}</summary>
          <div class="tr-science-body">
            <ul>
              <li><strong>Weekly sets drive growth.</strong> More hard sets per muscle per week gave more growth, with diminishing returns. Spreading the same sets over more days made little difference to size (Pelland 2026). The app fills each muscle towards a weekly target and keeps adding to legs and V-taper muscles when there is time.</li>
              <li><strong>Up to about 8 sets per muscle per session.</strong> Benefit per session flattened at around 11 sets, counting assisting sets as half (Remmert 2025).</li>
              <li><strong>Close to failure.</strong> Growth rose as sets ended closer to failure (Robinson 2024). In trained lifters, stopping 1–2 reps short grew the quads as much as failure with less fatigue (Refalo 2024). So big lifts stop 1–2 short and isolation lifts go to failure.</li>
              <li><strong>Pairs save time.</strong> Supersets cut session time with similar strength and growth (Zhang 2025). Paired exercises never share a muscle, so each muscle still rests 3 minutes or more. Resting over 60 s helped growth slightly, with nothing extra beyond about 90 s (Singer 2024).</li>
              <li><strong>Heavy lifts first.</strong> The first exercises gain the most strength, while growth is similar whatever the order (Nunes 2021).</li>
              <li><strong>Recovery.</strong> Sets to failure can leave a muscle weaker for up to about 48 hours (Pareja-Blanco 2020), so big muscles wait two days and small ones one.</li>
              <li><strong>Warm-up.</strong> Specific warm-up sets improved performance, while one light set was the weakest option. A heavier last ramp set helped squats and a progressive ramp helped bench (Ribeiro 2020). The first exercise for a muscle gets the full ramp. Later ones need less.</li>
              <li><strong>Exercise choice.</strong> Long-length exercises where the evidence is strongest: overhead triceps (Maeo 2023), seated leg curls (Maeo 2021), deep squats (Kubo 2019) plus leg extensions for the middle quad (Zabaleta-Korta 2021), and rotating curl types (Kassiano 2025). Squats already cover the glutes (Plotkin 2023), and calves are left out as you asked.</li>
            </ul>
            <p class="tr-sources-title">Sources</p>
            <ol class="tr-sources">${SOURCES.map(s => `<li><a href="${s.url}" target="_blank" rel="noopener">${escapeHTML(s.key)}</a>: ${escapeHTML(s.text)}</li>`).join("")}</ol>
          </div>
        </details>
      </div>
      <dialog class="am-dialog tr-dialog" id="tr-dialog" aria-labelledby="tr-dialog-title"><div class="am-dialog-content"><div class="am-dialog-head"><h3 id="tr-dialog-title"></h3><button type="button" class="am-dialog-close" data-dialog-dismiss aria-label="Close">${icons.close}</button></div><div id="tr-dialog-body"></div></div></dialog>`;
  }

  function mount(config) {
    host = config;
    if (typeof config.root === "string") host.root = document.querySelector(config.root);
    if (!host.root) throw new Error("Train mount root is missing");
    host.root.innerHTML = buildMarkup();
    host.root.addEventListener("click", onClick);
    $("tr-dialog").addEventListener("close", () => { ui.detailId = ""; ui.confirmFinish = false; ui.confirm = ""; });
    if (!host.root.hidden) render();
  }

  function render() {
    if (!host?.root) return;
    const slice = state();
    const exercise = typeof host.getExercise === "function" ? host.getExercise() : null;
    const date = today();
    const status = muscleStatus(slice, exercise, date);
    const whyOpen = Boolean(host.root.querySelector(".tr-why[open]"));
    $("tr-main").innerHTML = slice.current ? (slice.current.date === date || slice.current.startedAt || slice.current.blocks.some(b => b.items.some(i => i.done)) ? planMarkup(slice, exercise, status) : buildCardMarkup(slice)) : buildCardMarkup(slice);
    if (whyOpen) host.root.querySelector(".tr-why")?.setAttribute("open", "");
    renderWeek(status);
    clearInterval(tickTimer);
    if (slice.current?.startedAt && typeof setInterval === "function") {
      tickTimer = setInterval(() => {
        const el = host.root.querySelector("[data-tr-elapsed]");
        if (!el || host.root.hidden || !state().current?.startedAt) { clearInterval(tickTimer); return; }
        el.textContent = elapsedText(state().current.startedAt);
      }, 30000);
    }
  }

  function elapsedText(startedAt) {
    const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / 60000));
    return `Started ${clock(startedAt)} · ${minutes} min`;
  }

  function buildCardMarkup(slice) {
    const minutes = slice.minutes;
    const undo = ui.undo && slice.sessions.some(s => s.id === ui.undo) ? `<div class="tr-undo"><span>Workout logged.</span><button type="button" class="am-text-button" data-tr-action="undo">Undo</button></div>` : "";
    const sore = ui.sore;
    const notice = ui.notice ? `<p class="tr-notice" role="status">${escapeHTML(ui.notice)}</p>` : "";
    return `
      <section class="tr-card tr-build" aria-labelledby="tr-build-title">
        ${undo}
        <div class="tr-card-head"><h3 id="tr-build-title">New workout</h3></div>
        <p class="tr-label" id="tr-time-label">Time</p>
        <div class="tr-time" role="radiogroup" aria-labelledby="tr-time-label">
          ${TIME_CHOICES.map(value => `<button type="button" role="radio" aria-checked="${value === minutes}" data-tr-minutes="${value}"><strong>${value}</strong><span>min</span></button>`).join("")}
        </div>
        <button type="button" class="tr-sore-toggle" data-tr-action="toggle-sore" aria-expanded="${ui.soreOpen}" aria-controls="tr-sore">
          <span>Sore muscles${sore.length ? ` <b>${sore.length}</b>` : ' <span class="tr-optional">optional</span>'}</span>${icons.chevron}
        </button>
        <div id="tr-sore" class="tr-sore" ${ui.soreOpen ? "" : "hidden"}>
          ${SORE_CHOICES.map(choice => `<button type="button" class="tr-chip" aria-pressed="${sore.includes(choice.id)}" data-tr-sore="${choice.id}">${escapeHTML(choice.label)}</button>`).join("")}
        </div>
        ${notice}
        <button type="button" class="am-button am-button-primary tr-build-btn" data-tr-action="build">Build workout</button>
      </section>`;
  }

  function planMarkup(slice, exercise, status) {
    const plan = slice.current;
    const view = describe(plan, slice.pace);
    const stale = plan.date !== today();
    const done = plan.blocks.reduce((n, block) => n + block.items.filter(item => item.done).length, 0);
    const head = stale
      ? `<p class="tr-eyebrow">Unfinished · ${escapeHTML(dateLabel(plan.date))}</p>`
      : `<p class="tr-eyebrow">Today · ${plan.minutes} min</p>`;
    const blocks = view.blocks.map(block => `
      <li class="tr-block${block.items.length > 1 ? " is-pair" : ""}">
        ${block.items.map(item => exerciseRow(item, exercise)).join("")}
        <p class="tr-rest">${escapeHTML(restText(block.items[0], block))}</p>
      </li>`).join("");
    const started = plan.startedAt
      ? `<p class="tr-elapsed" data-tr-elapsed>${escapeHTML(elapsedText(plan.startedAt))}</p>`
      : `<button type="button" class="am-button am-button-secondary" data-tr-action="start">Start</button>`;
    const why = SHOWN_MUSCLES
      .filter(muscle => (view.totals[muscle] || 0) >= 1)
      .sort((a, b) => (view.totals[b] || 0) - (view.totals[a] || 0))
      .map(muscle => {
        const item = status[muscle];
        const last = item.days === null ? "no record" : item.days === 0 ? "trained today" : item.days === 1 ? "trained yesterday" : `${item.days} days ago`;
        return `<li><span>${MUSCLES[muscle].label}</span><span>${formatSets(view.totals[muscle])} sets planned · ${formatSets(item.week)}/${MUSCLES[muscle].target} this week · ${last}</span></li>`;
      }).join("");
    return `
      <section class="tr-card tr-plan" aria-labelledby="tr-plan-title">
        <div class="tr-plan-head">
          <div class="tr-plan-copy">
            ${head}
            <h3 id="tr-plan-title" tabindex="-1">${escapeHTML(view.focus.join(", ") || "Workout")}</h3>
            <p class="tr-plan-meta">${view.count} exercises · ${view.sets} sets · about ${minutesText(view.seconds)}</p>
          </div>
          <button type="button" class="am-icon-button tr-rebuild" data-tr-action="rebuild" aria-label="Build a different workout">${icons.rebuild}</button>
        </div>
        <ol class="tr-blocks">${blocks}</ol>
        <details class="tr-why"><summary><span>Why these muscles</span>${icons.chevron}</summary><ul>${why}</ul></details>
        <div class="tr-plan-actions">
          ${started}
          <button type="button" class="am-button am-button-primary" data-tr-action="finish">${done ? `Finish · ${done} done` : "Finish workout"}</button>
        </div>
        <button type="button" class="tr-discard" data-tr-action="cancel">Cancel workout</button>
      </section>`;
  }

  function formatSets(value) { return Number.isInteger(value) ? String(value) : value.toFixed(1); }

  function exerciseRow(item, exercise) {
    const ex = item.ex;
    const logged = loggedWeight(exercise, ex.id);
    const warm = item.ramp.length ? `Warm-up ${escapeHTML(rampText(ex, item.ramp, logged?.weight))}` : "No warm-up needed";
    return `
      <article class="tr-ex${item.done ? " is-done" : ""}">
        <button type="button" class="tr-ex-open" data-tr-action="open" data-tr-item="${item.id}" aria-label="${escapeHTML(ex.name)}: details">
          <span class="tr-fig">${figure(ex.fig)}</span>
          <span class="tr-ex-copy">
            <span class="tr-ex-title"><span class="tr-tag">${item.tag}</span><span class="tr-ex-name">${escapeHTML(ex.name)}</span></span>
            <span class="tr-ex-dose">${item.sets} × ${ex.reps[0]}–${ex.reps[1]} · ${escapeHTML(EFFORT_SHORT[ex.effort])}</span>
            <span class="tr-ex-warm">${warm}</span>
          </span>
        </button>
        <button type="button" class="tr-done" data-tr-action="done" data-tr-item="${item.id}" aria-pressed="${item.done}" aria-label="${escapeHTML(ex.name)} done">${icons.check}</button>
      </article>`;
  }

  function renderWeek(status) {
    const list = $("tr-week-list");
    if (!list) return;
    const rows = SHOWN_MUSCLES
      .map(muscle => ({ muscle, ...status[muscle], target: MUSCLES[muscle].target }))
      .sort((a, b) => a.week / a.target - b.week / b.target);
    list.innerHTML = rows.map(row => {
      const pct = Math.min(100, Math.round((row.week / row.target) * 100));
      const last = row.days === null ? "–" : row.days === 0 ? "today" : `${row.days}d`;
      return `<div class="tr-week-row${row.week >= row.target ? " is-met" : ""}">
        <span class="tr-week-name">${MUSCLES[row.muscle].label}</span>
        <span class="tr-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
        <span class="tr-week-val">${row.estimated ? "≈" : ""}${formatSets(row.week)}<span>/${row.target}</span></span>
        <span class="tr-week-days">${last}</span>
      </div>`;
    }).join("");
    $("tr-week-note").textContent = rows.some(row => row.estimated)
      ? "≈ includes sessions logged in the Exercise tab, counted as a typical session for each muscle group."
      : "Counted from finished workouts. Assisting sets count as half.";
  }

  function findItem(plan, id) {
    for (const block of plan?.blocks || []) for (const item of block.items) if (item.id === id) return item;
    return null;
  }

  function openDetail(itemId) {
    const slice = state();
    const plan = slice.current;
    const view = describe(plan, slice.pace);
    const item = view.blocks.flatMap(block => block.items).find(entry => entry.id === itemId);
    if (!item) return;
    const ex = item.ex;
    const exercise = typeof host.getExercise === "function" ? host.getExercise() : null;
    const logged = loggedWeight(exercise, ex.id);
    ui.detailId = itemId;
    const swaps = swapOptions(plan, itemId, plan.sore);
    const muscles = Object.entries(ex.muscles)
      .sort((a, b) => b[1] - a[1])
      .map(([muscle, share]) => `${MUSCLES[muscle].label}${share < 1 ? " (assists)" : ""}`).join(", ");
    const warm = item.ramp.length
      ? `<p>${escapeHTML(rampText(ex, item.ramp, logged?.weight))}</p><p class="tr-muted">${logged ? `From your last logged ${formatKg(logged.weight)} × ${logged.reps} (${escapeHTML(dateLabel(logged.date))}).` : "Percent of the weight you'll use for your working sets."}</p>`
      : "<p>None needed: the muscle is already warm from earlier in the session.</p>";
    $("tr-dialog-title").textContent = ex.name;
    $("tr-dialog-body").innerHTML = `
      <div class="tr-detail">
        <div class="tr-detail-fig">${figure(ex.fig, ex.name)}</div>
        <dl class="tr-facts">
          <div><dt>Sets</dt><dd>${item.sets} × ${ex.reps[0]}–${ex.reps[1]} reps</dd></div>
          <div><dt>Effort</dt><dd>${escapeHTML(EFFORT[ex.effort])}</dd></div>
          <div><dt>Muscles</dt><dd>${escapeHTML(muscles)}</dd></div>
        </dl>
        <h4>Warm-up</h4>${warm}
        <h4>How</h4><ul>${ex.cues.map(cue => `<li>${escapeHTML(cue)}</li>`).join("")}<li>Lower over 2–3 s. When every set hits ${ex.reps[1]} reps, go up a step next time.</li></ul>
        <h4>Why</h4><p>${escapeHTML(ex.why)}</p>
        ${swaps.length ? `<h4>Machine taken? Swap for</h4><div class="tr-swaps">${swaps.slice(0, 4).map(other => `<button type="button" class="tr-swap" data-tr-action="swap" data-tr-item="${item.id}" data-tr-ex="${other.id}"><span class="tr-swap-fig">${figure(other.fig)}</span><span>${escapeHTML(other.name)}</span>${icons.swap}</button>`).join("")}</div>` : ""}
      </div>`;
    const dialog = $("tr-dialog");
    if (!dialog.open) dialog.showModal();
  }

  function openFinishChoice(done, total) {
    ui.confirmFinish = true;
    $("tr-dialog-title").textContent = "Finish workout";
    $("tr-dialog-body").innerHTML = `
      <div class="tr-finish">
        <p class="am-dialog-intro">You ticked ${done} of ${total} exercises.</p>
        <div class="am-form-actions">
          <button type="button" class="am-button am-button-secondary" data-tr-action="finish-all">Log all ${total}</button>
          <button type="button" class="am-button am-button-primary" data-tr-action="finish-done">Log the ${done} ticked</button>
        </div>
      </div>`;
    const dialog = $("tr-dialog");
    if (!dialog.open) dialog.showModal();
  }

  function hasBegun(plan) {
    return Boolean(plan && (plan.startedAt || plan.blocks.some(block => block.items.some(item => item.done))));
  }

  function openConfirm(kind) {
    const plan = state().current;
    if (!plan) return;
    const copy = kind === "rebuild"
      ? { title: "Build a different workout?", text: "This one hasn't been logged. It will be replaced.", yes: "Build new", no: "Keep this one" }
      : { title: "Cancel workout?", text: hasBegun(plan) ? "Nothing gets logged. You go back to picking how much time you have." : "You go back to picking how much time you have.", yes: "Cancel workout", no: "Keep workout" };
    ui.confirm = kind;
    $("tr-dialog-title").textContent = copy.title;
    $("tr-dialog-body").innerHTML = `
      <div class="tr-finish">
        <p class="am-dialog-intro">${copy.text}</p>
        <div class="am-form-actions">
          <button type="button" class="am-button am-button-secondary" data-tr-action="confirm-no">${copy.no}</button>
          <button type="button" class="am-button ${kind === "rebuild" ? "am-button-primary" : "am-button-danger"}" data-tr-action="confirm-yes" data-tr-kind="${kind}">${copy.yes}</button>
        </div>
      </div>`;
    const dialog = $("tr-dialog");
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('[data-tr-action="confirm-no"]')?.focus();
  }

  function rebuild() {
    const slice = state();
    const plan = slice.current;
    if (!plan) return;
    const exercise = typeof host.getExercise === "function" ? host.getExercise() : null;
    const avoid = plan.blocks.flatMap(block => block.items.map(item => item.ex));
    const next = generate({ minutes: plan.minutes, pace: slice.pace, sore: plan.sore, status: muscleStatus(slice, exercise, today()), lastUsed: lastUsedMap(slice), avoid, date: today() });
    if (!next.blocks.length) return;
    slice.current = next;
    commit("New workout built.");
  }

  function cancelWorkout() {
    const slice = state();
    const plan = slice.current;
    if (!plan) return;
    ui.sore = (plan.sore || []).slice();
    ui.soreOpen = ui.sore.length > 0;
    ui.notice = "";
    slice.current = null;
    commit("Workout cancelled. Nothing was logged.");
    // The shared dialog code restores the old scroll position when the dialog
    // closes, so scroll back to the time choices just after that.
    if (typeof window.setTimeout === "function" && typeof window.scrollTo === "function") window.setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 60);
    host.root.querySelector('[data-tr-action="build"]')?.focus({ preventScroll: true });
  }

  function closeDialog() {
    const dialog = $("tr-dialog");
    if (dialog?.open) dialog.close();
  }

  function finish(mode) {
    const slice = state();
    const plan = slice.current;
    if (!plan) return;
    const session = finishSession(slice, plan, { mode });
    closeDialog();
    if (!session) return;
    if (typeof host.logWorkout === "function") host.logWorkout(session.date, appGroupsFor(session.items), session.id);
    ui.undo = session.id;
    ui.sore = [];
    commit(`Workout logged · ${appGroupsFor(session.items).length ? "Exercise tab updated" : "saved"}`);
  }

  function onClick(event) {
    const minutesButton = event.target.closest("[data-tr-minutes]");
    if (minutesButton) {
      state().minutes = Number(minutesButton.dataset.trMinutes);
      host.commit();
      render();
      host.root.querySelector(`[data-tr-minutes="${state().minutes}"]`)?.focus({ preventScroll: true });
      return;
    }
    const soreButton = event.target.closest("[data-tr-sore]");
    if (soreButton) {
      const id = soreButton.dataset.trSore;
      ui.sore = ui.sore.includes(id) ? ui.sore.filter(value => value !== id) : [...ui.sore, id];
      ui.notice = "";
      render();
      host.root.querySelector(`[data-tr-sore="${id}"]`)?.focus({ preventScroll: true });
      return;
    }
    const button = event.target.closest("[data-tr-action]");
    if (!button) return;
    const action = button.dataset.trAction;
    const slice = state();
    if (action === "toggle-sore") {
      ui.soreOpen = !ui.soreOpen;
      render();
      host.root.querySelector('[data-tr-action="toggle-sore"]')?.focus({ preventScroll: true });
    } else if (action === "build") {
      const exercise = typeof host.getExercise === "function" ? host.getExercise() : null;
      const date = today();
      const plan = generate({ minutes: slice.minutes, pace: slice.pace, sore: ui.sore, status: muscleStatus(slice, exercise, date), lastUsed: lastUsedMap(slice), date });
      if (!plan.blocks.length) {
        ui.notice = "Everything has been trained today or is marked sore. Rest, or untick a sore muscle.";
        render();
        return;
      }
      slice.current = plan;
      ui.undo = null;
      ui.notice = "";
      commit();
      host.root.querySelector(".tr-plan h3")?.focus?.({ preventScroll: true });
    } else if (action === "rebuild") {
      if (!slice.current) return;
      if (hasBegun(slice.current)) openConfirm("rebuild");
      else rebuild();
    } else if (action === "open") {
      openDetail(button.dataset.trItem);
    } else if (action === "done") {
      const item = findItem(slice.current, button.dataset.trItem);
      if (!item) return;
      item.done = !item.done;
      host.commit();
      render();
      host.root.querySelector(`.tr-done[data-tr-item="${item.id}"]`)?.focus({ preventScroll: true });
    } else if (action === "start") {
      if (!slice.current) return;
      slice.current.startedAt = new Date().toISOString();
      commit();
    } else if (action === "finish") {
      const plan = slice.current;
      if (!plan) return;
      const items = plan.blocks.flatMap(block => block.items);
      const done = items.filter(item => item.done).length;
      if (done > 0 && done < items.length) openFinishChoice(done, items.length);
      else finish("all");
    } else if (action === "finish-all") {
      finish("all");
    } else if (action === "finish-done") {
      finish("done");
    } else if (action === "cancel") {
      openConfirm("cancel");
    } else if (action === "confirm-no") {
      closeDialog();
    } else if (action === "confirm-yes") {
      const kind = button.dataset.trKind;
      closeDialog();
      if (kind === "rebuild") rebuild();
      else cancelWorkout();
    } else if (action === "swap") {
      const item = findItem(slice.current, button.dataset.trItem);
      if (!item || !LIBRARY[button.dataset.trEx]) return;
      item.ex = button.dataset.trEx;
      item.done = false;
      closeDialog();
      commit(`Swapped to ${LIBRARY[item.ex].name}.`);
    } else if (action === "undo") {
      const id = ui.undo;
      const session = slice.sessions.find(entry => entry.id === id);
      if (!session) return;
      slice.sessions = slice.sessions.filter(entry => entry.id !== id);
      if (typeof host.removeWorkout === "function") host.removeWorkout(id);
      ui.undo = null;
      commit("Workout removed.");
    }
  }

  window.Train = {
    buildTemplate: defaultState,
    normalize,
    mount,
    render,
    hasData,
    model: {
      EXERCISES, LIBRARY, MUSCLES, TIME_CHOICES, SORE_CHOICES, FIGURES,
      generate, describe, muscleStatus, muscleLoads, lastUsedMap, swapOptions, appGroupsFor,
      finishSession, loggedWeight, roundLoad, rampText, figure, planSeconds, today, shiftDate,
    },
  };
})();
