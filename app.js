(() => {
  "use strict";

  const APP_VERSION = "20261217c";
  const WEEK_STARTS_ON = 1;
  const CLOUD_SYNC_DEBOUNCE_MS = 450;
  const CLOUD_PULL_INTERVAL_MS = 45000;
  const CLOUD_PUSH_RETRY_MS = 1400;
  const CLOUD_PUSH_ERROR_RETRY_MS = 15000;
  const LOCAL_STATE_KEY = "discipline_os_state_v2";
  const LOCAL_PENDING_KEY = "discipline_os_pending_v1";
  const LOCAL_DRAFT_KEY = `discipline_os_draft_v1_${generateId()}`;
  const LOCAL_AUTH_KEY = "discipline_os_auth_v1";
  const LOCAL_PULL_BACKUPS_KEY = "discipline_os_pre_pull_backups_v1";
  const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const HABIT_TYPE_CORNERSTONE = "cornerstone";
  const HABIT_TYPE_REGULAR = "regular";
  const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
  const HABIT_COLOR_PALETTE = [
    "#2563d2",
    "#2f8b5d",
    "#d7842c",
    "#2f94bc",
    "#b1454f",
    "#6a5cb6",
    "#704b8d",
    "#8b6a35",
    "#4c7f95",
    "#4e8a54",
  ];
  const FALLBACK_CLOUD_BOOT_CONFIG = {
    enabled: false,
    webAppUrl: "",
    userId: "default",
  };
  const FALLBACK_AUTH_CONFIG = {
    googleClientId: "",
    allowedEmail: "",
  };
  const CLOUD_BOOT_CONFIG = readCloudBootConfig();
  const AUTH_CONFIG = readAuthConfig();

  const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"];
  const MEAL_COLORS = {
    breakfast: "#f1a34a",
    lunch: "#2f8b5d",
    dinner: "#2563d2",
    snack: "#a06ed1",
  };
  const MEAL_LABELS = {
    breakfast: "Breakfast",
    lunch: "Lunch",
    dinner: "Dinner",
    snack: "Snack",
  };
  const MEAL_ICONS = {
    breakfast: "🥞",
    lunch: "🥗",
    dinner: "🍽",
    snack: "🍎",
  };
  const MUSCLE_GROUPS = [
    "legs",
    "marklift",
    "back",
    "shoulders",
    "triceps",
    "biceps",
    "pecs",
    "abs",
    "running",
  ];
  const MUSCLE_GROUP_LABELS = {
    legs: "Legs",
    marklift: "Markløft",
    back: "Back",
    shoulders: "Shoulders",
    triceps: "Triceps",
    biceps: "Biceps",
    pecs: "Pecs",
    abs: "Abs",
    running: "Running",
  };
  const MUSCLE_GROUP_COLORS = {
    legs: "#d7842c",
    marklift: "#8b6a35",
    back: "#2563d2",
    shoulders: "#2f94bc",
    triceps: "#6a5cb6",
    biceps: "#b1454f",
    pecs: "#2f8b5d",
    abs: "#5b6173",
    running: "#c2478f",
  };
  // Maps the legacy single-type field to the new muscle-group array, so any
  // workouts the user logged before this change come across without manual edit.
  const LEGACY_TYPE_TO_GROUPS = {
    push: ["pecs", "triceps", "shoulders"],
    pull: ["back", "biceps"],
    upper: ["pecs", "back", "shoulders", "triceps", "biceps"],
    lower: ["legs", "marklift"],
    legs: ["legs"],
    other: [],
  };
  // Migration: any pre-existing workouts that used "lowerback" as a muscle
  // group should be remapped to "marklift" on load.
  const MUSCLE_GROUP_RENAMES = {
    lowerback: "marklift",
  };
  const DEFAULT_EXERCISES = [
    { id: "ex_benkpress", name: "Benkpress", builtin: true, defaultMuscleGroups: ["pecs", "triceps", "shoulders"] },
    { id: "ex_squat", name: "Squat", builtin: true, defaultMuscleGroups: ["legs"] },
    { id: "ex_marklift", name: "Markløft", builtin: true, defaultMuscleGroups: ["marklift", "legs", "back"] },
    { id: "ex_skulderpress_db", name: "Skulderpress dumbbells", builtin: true, defaultMuscleGroups: ["shoulders", "triceps"] },
    { id: "ex_pulldown_rygg", name: "Pull down rygg", builtin: true, defaultMuscleGroups: ["back", "biceps"] },
    { id: "ex_running", name: "Running", builtin: true, defaultMuscleGroups: ["running"] },
  ];
  // When the user taps a muscle group with an empty exercise selection, the
  // exercise dropdown auto-jumps to that group's canonical default lift.
  const MUSCLE_GROUP_DEFAULT_EXERCISE = {
    pecs: "ex_benkpress",
    triceps: "ex_benkpress",
    shoulders: "ex_skulderpress_db",
    legs: "ex_squat",
    marklift: "ex_marklift",
    back: "ex_pulldown_rygg",
    biceps: "ex_pulldown_rygg",
    abs: null, // no good default lift
    running: "ex_running",
  };
  const DEFAULT_GOAL_CALORIES = 2500;
  const DEFAULT_GOAL_PROTEIN = 180;
  const MAX_REPS_FOR_E1RM = 12;

  // Caffeine: a "cup" is the unit the user logs in (quarter / half / whole).
  // ~95 mg is the common figure for a 240 ml brewed coffee, used only to show
  // an informative mg number next to the cup count.
  const TOP_TABS = ["habits", "exercise", "train", "caffeine", "amulet"];
  // Folders added after launch start visible once; hiding them afterwards sticks.
  const INTRODUCED_TOP_TABS = ["train"];
  const Train = window.Train && typeof window.Train.mount === "function" ? window.Train : null;
  const CAFFEINE_MG_PER_CUP = 95;
  const DEFAULT_CAFFEINE_GOAL_CUPS = 4;
  const CAFFEINE_MAX_CUPS_PER_DAY = 40;

  // Transient UI state for the Exercise tab — declared early so that the
  // initial renderAll() at boot can safely read it. NOT persisted/synced.
  const exUi = {
    selectedMealType: "breakfast",
    // Multi-select muscle groups for the "log workout" form. Set of group keys.
    selectedMuscleGroups: new Set(),
    selectedProgressionExerciseId: "",
    progressionMode: "percent",
    weightRangeDays: 30,
    editingMealKey: "",
    editingWorkoutKey: "",
    dayWorkoutsModalDate: "",
  };

  // Transient UI state for the Caffeine tab. `pendingCups` is the not-yet-saved
  // basket the cup buttons add to; it is deliberately NOT persisted so a reload
  // never silently commits taps the user didn't send.
  const cafUi = {
    pendingCups: 0,
    rangeDays: 30,
  };

  const DEFAULT_HABITS = [
    {
      id: "habit_strength_training",
      name: "Strength Training",
      icon: "🏋️",
      color: "#2563d2",
      targetPerWeek: 3,
      scheduledDays: [1, 3, 5],
      type: HABIT_TYPE_CORNERSTONE,
      archived: false,
    },
    {
      id: "habit_sleep",
      name: "7-8 hrs Sleep",
      icon: "😴",
      color: "#5a6fc9",
      targetPerWeek: 7,
      scheduledDays: ALL_DAYS,
      type: HABIT_TYPE_CORNERSTONE,
      archived: false,
    },
    {
      id: "habit_meals",
      name: "Eat Healthy Meals",
      icon: "🥗",
      color: "#2f8b5d",
      targetPerWeek: 7,
      scheduledDays: ALL_DAYS,
      type: HABIT_TYPE_CORNERSTONE,
      archived: false,
    },
    {
      id: "habit_study",
      name: "Study",
      icon: "📚",
      color: "#d7842c",
      targetPerWeek: 6,
      scheduledDays: [0, 1, 2, 3, 4, 5],
      type: HABIT_TYPE_REGULAR,
      archived: false,
    },
    {
      id: "habit_hydration",
      name: "Drink 2L",
      icon: "💧",
      color: "#2f94bc",
      targetPerWeek: 7,
      scheduledDays: ALL_DAYS,
      type: HABIT_TYPE_REGULAR,
      archived: false,
    },
    {
      id: "habit_no_alcohol",
      name: "No Alcohol",
      icon: "🚫",
      color: "#b1454f",
      targetPerWeek: 7,
      scheduledDays: ALL_DAYS,
      type: HABIT_TYPE_REGULAR,
      archived: false,
    },
    {
      id: "habit_social",
      name: "Social Media < 90m",
      icon: "📵",
      color: "#6a5cb6",
      targetPerWeek: 7,
      scheduledDays: ALL_DAYS,
      type: HABIT_TYPE_REGULAR,
      archived: false,
    },
    {
      id: "habit_no_porn",
      name: "No Porn",
      icon: "🧠",
      color: "#704b8d",
      targetPerWeek: 7,
      scheduledDays: ALL_DAYS,
      type: HABIT_TYPE_REGULAR,
      archived: false,
    },
    {
      id: "habit_plan",
      name: "Plan Tomorrow",
      icon: "📝",
      color: "#69707d",
      targetPerWeek: 7,
      scheduledDays: ALL_DAYS,
      type: HABIT_TYPE_REGULAR,
      archived: false,
    },
    {
      id: "habit_mobility",
      name: "Mobility 15m",
      icon: "🤸",
      color: "#8b6a35",
      targetPerWeek: 5,
      scheduledDays: [1, 2, 3, 4, 5],
      type: HABIT_TYPE_REGULAR,
      archived: false,
    },
  ];

  const cloudRuntime = {
    inFlight: false,
    pushTimer: null,
    pullTimer: null,
    hasLocalChanges: readLocalPendingChanges(),
    changeRevision: 0,
    lastPullReason: "none",
    status: "local",
    message: "Local only",
  };

  let state = normalizeState(loadPersistedState());
  cloudRuntime.draftBase = !cloudRuntime.hasLocalChanges && state.cloud.lastSyncedAt
    ? { state: buildCloudPayload(), updatedAt: state.cloud.lastSyncedAt } : null;
  let weekCursor = startOfDay(new Date());
  let monthCursor = startOfMonth(new Date());
  let activeDayDetailsKey = "";
  let toastTimer = null;
  let progressRangeDays = 7;
  let hasRenderedProgressChart = false;
  let hasRenderedHeatmap = false;
  let hasPositionedHeatmap = false;
  let habitEditorSignature = "";
  let renderedCalendarDay = todayKey();
  const googleAuthRuntime = {
    initialized: false, pending: null, error: "", hooksBound: false,
    exchangePending: null, exchangeId: "", exchangeTimer: null,
    exchangeFailures: 0, nextExchangeAt: 0, authVersion: "", authEpoch: 0,
    explicitSignedOut: false, promptShown: false,
  };

  const refs = {
    todayLabel: byId("todayLabel"),
    periodLabel: byId("periodLabel"),
    syncBadge: byId("syncBadge"),
    authBadge: byId("authBadge"),

    viewButtons: Array.from(document.querySelectorAll(".view-btn")),

    todayChecklist: byId("todayChecklist"),
    todaySegmentTrack: byId("todaySegmentTrack"),
    todaySummaryLabel: byId("todaySummaryLabel"),

    prevPeriodBtn: byId("prevPeriodBtn"),
    nextPeriodBtn: byId("nextPeriodBtn"),
    todayBtn: byId("todayBtn"),

    weekView: byId("weekView"),
    weekCards: byId("weekCards"),
    heatmapView: byId("heatmapView"),
    weekTableHead: byId("weekTableHead"),
    weekTableBody: byId("weekTableBody"),
    habitHeatmap: byId("habitHeatmap"),

    // Sidebar drawer
    openSidebarBtn: byId("openSidebarBtn"),
    closeSidebarBtn: byId("closeSidebarBtn"),
    sidebarDrawer: byId("sidebarDrawer"),
    drawerBackdrop: byId("drawerBackdrop"),

    // Sign-in banner
    signInBanner: byId("signInBanner"),
    signInBannerBtn: byId("signInBannerBtn"),
    dismissSignInBannerBtn: byId("dismissSignInBannerBtn"),

    // Habits editor (now in drawer)
    habitEditorList: byId("habitEditorList"),
    newHabitName: byId("newHabitName"),
    newHabitEmoji: byId("newHabitEmoji"),
    newHabitType: byId("newHabitType"),
    newHabitTarget: byId("newHabitTarget"),
    addHabitBtn: byId("addHabitBtn"),

    // Sync modal
    openSyncBtn: byId("openSyncBtn"),
    syncModal: byId("syncModal"),
    closeSyncBtn: byId("closeSyncBtn"),

    // Day details modal
    dayDetailsModal: byId("dayDetailsModal"),
    closeDayDetailsBtn: byId("closeDayDetailsBtn"),
    saveDayDetailsBtn: byId("saveDayDetailsBtn"),
    dayDetailsTitle: byId("dayDetailsTitle"),
    dayDetailsSummary: byId("dayDetailsSummary"),
    dayDetailsTrack: byId("dayDetailsTrack"),
    dayDetailsRate: byId("dayDetailsRate"),
    dayDetailsNoteInput: byId("dayDetailsNoteInput"),
    dayDetailsHabitsList: byId("dayDetailsHabitsList"),

    // Sync fields
    cloudEnabled: byId("cloudEnabled"),
    cloudWebAppUrl: byId("cloudWebAppUrl"),
    cloudUserId: byId("cloudUserId"),
    saveSyncBtn: byId("saveSyncBtn"),
    testSyncBtn: byId("testSyncBtn"),
    pullSyncBtn: byId("pullSyncBtn"),
    pushSyncBtn: byId("pushSyncBtn"),
    syncStatusText: byId("syncStatusText"),
    syncLastText: byId("syncLastText"),
    authStatusText: byId("authStatusText"),
    googleSignInButton: byId("googleSignInButton"),
    googleSignInBannerButton: byId("googleSignInBannerButton"),
    googleSignInError: byId("googleSignInError"),
    drawerAccount: byId("drawerAccount"),
    habitManagerModal: byId("habitManagerModal"),
    openHabitManagerBtn: byId("openHabitManagerBtn"),
    closeHabitManagerBtn: byId("closeHabitManagerBtn"),
    signOutBtn: byId("signOutBtn"),

    toast: byId("toast"),

    progressTop: byId("progressTop"),
    progressGraphList: byId("progressGraphList"),
    progressTopSubheading: byId("progressTopSubheading"),
    progressRangeButtons: Array.from(document.querySelectorAll(".progress-range-btn")),

    // Top tab switcher
    topTabButtons: Array.from(document.querySelectorAll(".top-tab-btn")),
    habitsApp: byId("habitsApp"),
    exerciseApp: byId("exerciseApp"),
    caffeineApp: byId("caffeineApp"),
    amuletApp: byId("amuletApp"),
    trainApp: byId("trainApp"),
    folderToggles: Array.from(document.querySelectorAll("[data-folder-toggle]")),

    // Snapshot
    exSnapshotDateLabel: byId("exSnapshotDateLabel"),
    exEditGoalsBtn: byId("exEditGoalsBtn"),
    exTodayCalories: byId("exTodayCalories"),
    exTodayCaloriesGoal: byId("exTodayCaloriesGoal"),
    exTodayCaloriesBar: byId("exTodayCaloriesBar"),
    exTodayCaloriesRemain: byId("exTodayCaloriesRemain"),
    exTodayCaloriesCheck: byId("exTodayCaloriesCheck"),
    exTodayProtein: byId("exTodayProtein"),
    exTodayProteinGoal: byId("exTodayProteinGoal"),
    exTodayProteinBar: byId("exTodayProteinBar"),
    exTodayProteinRemain: byId("exTodayProteinRemain"),
    exTodayProteinCheck: byId("exTodayProteinCheck"),
    exWeekWorkouts: byId("exWeekWorkouts"),
    exWeekWorkoutsSub: byId("exWeekWorkoutsSub"),
    exCurrentWeight: byId("exCurrentWeight"),
    exWeightDelta: byId("exWeightDelta"),

    // Calories quick-add
    exCaloriesSection: byId("exCaloriesSection"),
    exMealTagButtons: Array.from(document.querySelectorAll("#exCaloriesSection .ex-tag-btn[data-meal-type]")),
    exMealCaloriesInput: byId("exMealCaloriesInput"),
    exMealProteinInput: byId("exMealProteinInput"),
    exMealDateInput: byId("exMealDateInput"),
    exMealNoteInput: byId("exMealNoteInput"),
    exAddMealBtn: byId("exAddMealBtn"),
    exMealsList: byId("exMealsList"),
    exMealsListTitle: byId("exMealsListTitle"),
    exMealsListTotals: byId("exMealsListTotals"),
    exCaloriesChart: byId("exCaloriesChart"),

    // Workouts
    exWorkoutsSection: byId("exWorkoutsSection"),
    exMuscleGroupButtons: Array.from(document.querySelectorAll("#exWorkoutsSection .ex-tag-btn[data-muscle-group]")),
    exWorkoutExerciseSelect: byId("exWorkoutExerciseSelect"),
    exNewExerciseName: byId("exNewExerciseName"),
    exSaveNewExerciseBtn: byId("exSaveNewExerciseBtn"),
    exAddExerciseDetails: byId("exAddExerciseDetails"),
    exCustomExerciseList: byId("exCustomExerciseList"),
    exWorkoutWeightInput: byId("exWorkoutWeightInput"),
    exWorkoutRepsInput: byId("exWorkoutRepsInput"),
    exWorkoutDateInput: byId("exWorkoutDateInput"),
    exWorkoutE1rmPreview: byId("exWorkoutE1rmPreview"),
    exAddWorkoutBtn: byId("exAddWorkoutBtn"),
    exStatWeekCount: byId("exStatWeekCount"),
    exStatMonthCount: byId("exStatMonthCount"),
    exStatExerciseCount: byId("exStatExerciseCount"),
    exWorkoutCalendar: byId("exWorkoutCalendar"),
    exMuscleFrequencyList: byId("exMuscleFrequencyList"),
    exMuscleFrequencyMeta: byId("exMuscleFrequencyMeta"),
    exWeeklyFreqValue: byId("exWeeklyFreqValue"),
    exWeeklyFreqMeta: byId("exWeeklyFreqMeta"),
    exDaysSinceList: byId("exDaysSinceList"),
    exProgressionChart: byId("exProgressionChart"),
    exProgressionLegend: byId("exProgressionLegend"),
    exProgressionMeta: byId("exProgressionMeta"),
    exProgressionModeButtons: Array.from(document.querySelectorAll(".ex-range-btn[data-progression-mode]")),

    // Weight
    exWeightInput: byId("exWeightInput"),
    exWeightDateInput: byId("exWeightDateInput"),
    exAddWeightBtn: byId("exAddWeightBtn"),
    exWeightChart: byId("exWeightChart"),
    exWeightHistory: byId("exWeightHistory"),
    exWeightRangeButtons: Array.from(document.querySelectorAll(".ex-range-btn[data-weight-range]")),

    // Caffeine tab
    cafSnapshotDateLabel: byId("cafSnapshotDateLabel"),
    cafDayCups: byId("cafDayCups"),
    cafGoalCups: byId("cafGoalCups"),
    cafDayBar: byId("cafDayBar"),
    cafDayMg: byId("cafDayMg"),
    cafEditGoalBtn: byId("cafEditGoalBtn"),
    cafGoalModal: byId("cafGoalModal"),
    cafGoalInput: byId("cafGoalInput"),
    cafSaveGoalBtn: byId("cafSaveGoalBtn"),
    cafCloseGoalBtn: byId("cafCloseGoalBtn"),
    cafDateInput: byId("cafDateInput"),
    cafCupButtons: Array.from(document.querySelectorAll("[data-caffeine-add]")),
    cafPendingCups: byId("cafPendingCups"),
    cafPendingMg: byId("cafPendingMg"),
    cafClearBtn: byId("cafClearBtn"),
    cafSubmitBtn: byId("cafSubmitBtn"),
    cafDayNote: byId("cafDayNote"),
    cafStatWeekAvg: byId("cafStatWeekAvg"),
    cafStatMonthAvg: byId("cafStatMonthAvg"),
    cafStatOverLimit: byId("cafStatOverLimit"),
    cafCalendar: byId("cafCalendar"),
    cafChart: byId("cafChart"),
    cafHistory: byId("cafHistory"),
    cafRangeButtons: Array.from(document.querySelectorAll(".ex-range-btn[data-caffeine-range]")),

    // Goals modal
    exGoalsModal: byId("exGoalsModal"),
    exGoalCaloriesInput: byId("exGoalCaloriesInput"),
    exGoalProteinInput: byId("exGoalProteinInput"),
    exSaveGoalsBtn: byId("exSaveGoalsBtn"),
    exCloseGoalsBtn: byId("exCloseGoalsBtn"),

    // Meal edit modal
    exMealEditModal: byId("exMealEditModal"),
    exMealEditTypeButtons: Array.from(document.querySelectorAll("#exMealEditModal .ex-tag-btn[data-edit-meal-type]")),
    exMealEditMeta: byId("exMealEditMeta"),
    exMealEditCalories: byId("exMealEditCalories"),
    exMealEditProtein: byId("exMealEditProtein"),
    exMealEditDate: byId("exMealEditDate"),
    exMealEditNote: byId("exMealEditNote"),
    exSaveMealEditBtn: byId("exSaveMealEditBtn"),
    exDeleteMealBtn: byId("exDeleteMealBtn"),
    exCloseMealEditBtn: byId("exCloseMealEditBtn"),

    // Day-workouts modal (multi-lift list)
    exDayWorkoutsModal: byId("exDayWorkoutsModal"),
    exDayWorkoutsTitle: byId("exDayWorkoutsTitle"),
    exDayWorkoutsMeta: byId("exDayWorkoutsMeta"),
    exDayWorkoutsList: byId("exDayWorkoutsList"),
    exAddAnotherLiftBtn: byId("exAddAnotherLiftBtn"),
    exCloseDayWorkoutsBtn: byId("exCloseDayWorkoutsBtn"),

    // Workout edit modal
    exWorkoutEditModal: byId("exWorkoutEditModal"),
    exWorkoutEditGroupButtons: Array.from(document.querySelectorAll("#exWorkoutEditModal .ex-tag-btn[data-edit-muscle-group]")),
    exWorkoutEditMeta: byId("exWorkoutEditMeta"),
    exWorkoutEditExercise: byId("exWorkoutEditExercise"),
    exWorkoutEditWeight: byId("exWorkoutEditWeight"),
    exWorkoutEditReps: byId("exWorkoutEditReps"),
    exWorkoutEditDate: byId("exWorkoutEditDate"),
    exWorkoutEditE1rm: byId("exWorkoutEditE1rm"),
    exSaveWorkoutEditBtn: byId("exSaveWorkoutEditBtn"),
    exDeleteWorkoutBtn: byId("exDeleteWorkoutBtn"),
    exCloseWorkoutEditBtn: byId("exCloseWorkoutEditBtn"),
  };

  window.Amulet.mount({
    root: refs.amuletApp,
    getState: () => state.amulet,
    commit: () => persistState(),
    toast: showToast,
  });

  if (Train && refs.trainApp) {
    Train.mount({
      root: refs.trainApp,
      getState: () => state.training,
      getExercise: () => state.exercise,
      commit: () => persistState(),
      toast: showToast,
      logWorkout: logTrainWorkout,
      removeWorkout: removeTrainWorkouts,
    });
  } else {
    document.querySelector('[data-top-tab="train"]')?.remove();
    document.querySelector('[data-folder-toggle="train"]')?.closest("label")?.remove();
  }

  initialize();

  function initialize() {
    // Mark loaded code so an offline-cache update can refresh only older pages.
    if (window.history?.replaceState && window.location?.href) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("v", APP_VERSION);
        window.history.replaceState(null, "", url.href);
      } catch (_) { /* Tracking remains available when history is restricted. */ }
    }
    bindEvents();
    // Show the saved state before authentication or any network requests.
    renderAll();
    persistState({ skipCloud: true, silent: true });
    initializeGoogleAuth();
    void initializeCloudSync();
  }

  function bindEvents() {
    bindExerciseEvents();
    bindCaffeineEvents();
    window.addEventListener("online", () => {
      if (cloudRuntime.hasLocalChanges && canUseCloudSync() && state.cloud.lastSyncedAt) {
        scheduleCloudPush({ delayMs: 100, statusMessage: "Saving offline changes..." });
      }
    });
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).catch(() => {
          // Online use still works when the browser disallows offline storage.
        });
      });
      // The new worker normally moves open pages to the new release itself.
      // Where the browser can't do that (some iPhone versions), reload here.
      const startedUnderWorker = Boolean(navigator.serviceWorker.controller);
      let updateReload = 0;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!startedUnderWorker || updateReload) return;
        updateReload = window.setTimeout(() => window.location.reload(), 1500);
      });
      // Phones usually resume the app instead of starting it again, which
      // skips the browser's own update check. Check when the app comes back.
      let lastUpdateCheck = Date.now();
      document.addEventListener("visibilitychange", () => {
        if (document.hidden || Date.now() - lastUpdateCheck < 60000) return;
        lastUpdateCheck = Date.now();
        navigator.serviceWorker.getRegistration()
          .then((registration) => registration?.update())
          .catch(() => { /* Offline: the next visit checks again. */ });
      });
    }
    refs.folderToggles.forEach((input) => {
      input.addEventListener("change", () => {
        const folder = input.dataset.folderToggle;
        const visible = new Set(state.visibleTopTabs);
        if (input.checked) visible.add(folder);
        else visible.delete(folder);
        if (!visible.size) {
          input.checked = true;
          showToast("Keep at least one folder visible.");
          return;
        }
        state.visibleTopTabs = TOP_TABS.filter((tab) => visible.has(tab));
        if (!state.visibleTopTabs.includes(state.activeTopTab)) {
          state.activeTopTab = state.visibleTopTabs[0];
        }
        persistState();
        renderTopTabs();
        renderActiveTopTab();
      });
    });
    document.querySelector(".top-tab-switch").addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      const buttons = refs.topTabButtons.filter((button) => !button.hidden);
      const current = buttons.indexOf(document.activeElement);
      if (current < 0) return;
      event.preventDefault();
      const index = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
        : (current + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
      buttons[index].focus();
      setTopTab(buttons[index].dataset.topTab);
    });
    // Refresh calendar dates after the phone returns from sleep or crosses midnight.
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) renderAll();
    });
    window.setInterval(() => {
      if (document.hidden) return;
      if (refreshCalendarDay()) renderAll();
      else if (state.activeTopTab === "amulet") window.Amulet.render();
      else if (state.activeTopTab === "train" && Train) Train.render();
    }, 60000);
    // Scroll-aware top bar (glass gets more opaque on scroll).
    const topBar = document.querySelector(".top-bar");
    if (topBar) {
      const updateScrolled = () => {
        topBar.classList.toggle("scrolled", window.scrollY > 8);
      };
      updateScrolled();
      window.addEventListener("scroll", updateScrolled, { passive: true });
    }

    // Sidebar drawer open/close
    if (refs.openSidebarBtn) {
      refs.openSidebarBtn.addEventListener("click", () => openSidebar());
    }
    if (refs.closeSidebarBtn) {
      refs.closeSidebarBtn.addEventListener("click", () => closeSidebar());
    }
    if (refs.drawerBackdrop) {
      refs.drawerBackdrop.addEventListener("click", () => closeSidebar());
    }
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && refs.sidebarDrawer && !refs.sidebarDrawer.hidden) {
        closeSidebar();
      }
    });

    refs.openHabitManagerBtn?.addEventListener("click", () => {
      closeSidebar();
      renderHabitEditor();
      refs.habitManagerModal?.showModal();
    });
    refs.closeHabitManagerBtn?.addEventListener("click", () => refs.habitManagerModal?.close());

    [refs.exMealDateInput, refs.exWorkoutDateInput, refs.exWeightDateInput, refs.cafDateInput].filter(Boolean).forEach((input) => {
      input.addEventListener("change", () => rememberDateSelection(input));
    });
    bindDialogSaveForms();

    // Sign-in banner actions
    if (refs.signInBannerBtn) {
      refs.signInBannerBtn.addEventListener("click", openGoogleSignIn);
    }
    if (refs.dismissSignInBannerBtn) {
      refs.dismissSignInBannerBtn.addEventListener("click", () => {
        dismissSignInBannerForToday_();
        renderSignInBanner();
      });
    }

    refs.progressRangeButtons.forEach((button) => {
      button.addEventListener("click", () => {
        const next = Number(button.dataset.progressRange) || 7;
        if (next === progressRangeDays) {
          return;
        }
        progressRangeDays = next === 30 ? 30 : 7;
        renderProgressTop();
      });
    });

    refs.viewButtons.forEach((button) => {
      button.addEventListener("click", () => {
        const mode = button.dataset.viewMode;
        state.viewMode = mode === "heatmap" ? "heatmap" : "week";
        persistState({ skipCloud: true });
        renderMainContent();
        renderHeader();
      });
    });

    refs.prevPeriodBtn.addEventListener("click", () => {
      if (state.viewMode === "week") {
        weekCursor = addDays(weekCursor, -15);
      } else {
        monthCursor = addMonths(monthCursor, -1);
      }
      renderMainContent();
    });

    refs.nextPeriodBtn.addEventListener("click", () => {
      if (state.viewMode === "week") {
        weekCursor = minDate(addDays(weekCursor, 15), startOfDay(new Date()));
      } else {
        monthCursor = addMonths(monthCursor, 1);
      }
      renderMainContent();
    });

    refs.todayBtn.addEventListener("click", () => {
      weekCursor = startOfDay(new Date());
      monthCursor = startOfMonth(new Date());
      renderMainContent();
    });

    refs.addHabitBtn.addEventListener("click", () => {
      addHabitFromInputs();
    });

    if (refs.newHabitType && refs.newHabitTarget) {
      refs.newHabitType.addEventListener("change", () => {
        const isCornerstone = refs.newHabitType.value === HABIT_TYPE_CORNERSTONE;
        refs.newHabitTarget.disabled = isCornerstone;
        refs.newHabitTarget.value = isCornerstone ? "7" : "3";
      });
    }

    refs.newHabitName.addEventListener("keydown", (event) => {
      if (!isPlainEnter(event)) return;
      event.preventDefault();
      addHabitFromInputs();
    });

    refs.habitEditorList.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action]");
      if (!button) {
        return;
      }

      const row = button.closest("[data-habit-id]");
      if (!row) {
        return;
      }

      const action = button.dataset.action;
      const habitId = row.dataset.habitId;
      if (!habitId) {
        return;
      }

      if (action === "save-habit") {
        saveHabitFromEditorRow(habitId, row);
      } else if (action === "delete-habit") {
        deleteHabit(habitId);
      }
    });

    refs.habitEditorList.addEventListener("change", (event) => {
      const select = event.target.closest("select[data-field='type']");
      if (!select) {
        return;
      }
      const row = select.closest("[data-habit-id]");
      const targetInput = row?.querySelector("input[data-field='targetPerWeek']");
      if (!targetInput) {
        return;
      }

      const isCornerstone = select.value === HABIT_TYPE_CORNERSTONE;
      targetInput.disabled = isCornerstone;
      targetInput.value = isCornerstone ? "7" : targetInput.value || "3";
    });

    refs.todayChecklist.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action]");
      if (!button) {
        return;
      }

      const action = button.dataset.action;
      const habitId = button.dataset.habitId;
      if (!habitId) {
        return;
      }

      if (action === "toggle") {
        toggleCompletion(habitId, todayKey());
      }
    });

    refs.weekTableBody.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action]");
      if (!button) {
        return;
      }

      const action = button.dataset.action;
      const dateKey = button.dataset.dateKey;
      if (!dateKey) {
        return;
      }

      if (action === "toggle") {
        const habitId = button.dataset.habitId;
        if (!habitId) {
          return;
        }
        toggleCompletion(habitId, dateKey);
        return;
      }

      if (action === "open-day-details") {
        openDayDetails(dateKey);
      }
    });

    refs.weekTableBody.addEventListener("change", (event) => {
      const input = event.target.closest("input[data-action='note']");
      if (!input) {
        return;
      }

      const dateKey = input.dataset.dateKey;
      if (!dateKey) {
        return;
      }

      state.dayNotes[dateKey] = String(input.value || "").trim();
      persistState();
    });

    refs.weekCards.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action='toggle']");
      if (!button) {
        return;
      }

      const habitId = button.dataset.habitId;
      const dateKey = button.dataset.dateKey;
      if (!habitId || !dateKey) {
        return;
      }

      toggleCompletion(habitId, dateKey);
    });

    refs.weekCards.addEventListener("change", (event) => {
      const input = event.target.closest("input[data-action='note']");
      if (!input) {
        return;
      }
      const dateKey = input.dataset.dateKey;
      if (!dateKey) {
        return;
      }

      state.dayNotes[dateKey] = String(input.value || "").trim();
      persistState();
    });

    refs.dayDetailsHabitsList.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action='toggle-day-detail-habit']");
      if (!button) {
        return;
      }

      const habitId = button.dataset.habitId;
      const dateKey = button.dataset.dateKey;
      if (!habitId || !dateKey) {
        return;
      }

      toggleCompletion(habitId, dateKey);
      renderDayDetails(dateKey, { preserveNote: true });
      animateHabitToggle(habitId, dateKey);
    });

    refs.saveDayDetailsBtn.addEventListener("click", () => {
      if (!activeDayDetailsKey) {
        return;
      }

      state.dayNotes[activeDayDetailsKey] = String(refs.dayDetailsNoteInput.value || "").trim();
      persistState();
      renderAll();
      refs.dayDetailsModal.close();
      showToast("Day details saved.");
    });

    refs.closeDayDetailsBtn.addEventListener("click", () => {
      refs.dayDetailsModal.close();
    });

    // Month heatmap is view-only now — no click handler.

    refs.openSyncBtn.addEventListener("click", () => {
      refs.syncModal.showModal();
      renderSyncPanel();
    });

    refs.closeSyncBtn.addEventListener("click", () => {
      refs.syncModal.close();
    });

    refs.cloudEnabled.addEventListener("change", () => {
      state.cloud.enabled = refs.cloudEnabled.checked;
      persistState({ skipCloud: true });
      renderSyncPanel();
      if (!state.cloud.enabled) {
        clearCloudTimers();
        updateSyncStatus("local", "Local only");
      } else {
        startCloudPullTicker();
        updateSyncStatus("local", "Cloud enabled, save config");
      }
      renderHeader();
    });

    refs.saveSyncBtn.addEventListener("click", () => {
      const config = readCloudInputs();
      state.cloud.webAppUrl = config.webAppUrl;
      state.cloud.userId = config.userId;
      persistState({ skipCloud: true });

      if (!canUseCloudSync()) {
        updateSyncStatus("error", "Missing URL or Google sign-in");
        renderSyncPanel();
        return;
      }

      updateSyncStatus("local", "Config saved");
      void bootstrapCloudSyncNow();
      renderSyncPanel();
      showToast("Cloud config saved.");
    });

    refs.testSyncBtn.addEventListener("click", async () => {
      const ok = await testCloudConnection();
      if (ok) {
        showToast("Cloud connection works.");
      }
    });

    refs.signOutBtn.addEventListener("click", () => {
      signOutGoogle();
    });

    refs.pullSyncBtn.addEventListener("click", async () => {
      const ok = await pullFromCloud({ interactive: true });
      if (ok) {
        showToast("Pulled cloud data.");
      }
    });

    refs.pushSyncBtn.addEventListener("click", async () => {
      const ok = await pushToCloud({ reason: "manual" });
      if (ok) {
        showToast("Pushed data to cloud.");
      }
    });
  }

  function bindDialogSaveForms() {
    // Native Enter/Done saves through the same handler as the visible Save
    // button, rather than method=dialog closing with an unsaved draft.
    const dialogSaves = {
      dayDetailsForm: refs.saveDayDetailsBtn,
      exMealEditForm: refs.exSaveMealEditBtn,
      exWorkoutEditForm: refs.exSaveWorkoutEditBtn,
      exGoalsForm: refs.exSaveGoalsBtn,
      cafGoalForm: refs.cafSaveGoalBtn,
      syncForm: refs.saveSyncBtn,
      exDayWorkoutsForm: null,
      habitManagerForm: null,
    };
    Object.entries(dialogSaves).forEach(([id, button]) => {
      const form = byId(id);
      if (!form) return;
      const save = (target) => {
        const row = id === "habitManagerForm" ? target?.closest?.("[data-habit-id]") : null;
        const creator = id === "habitManagerForm" ? target?.closest?.(".habit-create") : null;
        const action = button || row?.querySelector('[data-action="save-habit"]') || (creator ? refs.addHabitBtn : null);
        const scope = row || creator || form;
        if (action && validateInputs(...scope.querySelectorAll("input"))) action.click();
      };
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        save(document.activeElement);
      });
      form.addEventListener("keydown", (event) => {
        // With several inputs and type=button Save controls, browsers do not
        // produce an implicit submit. Route single-line Enter explicitly.
        if (event.defaultPrevented || !isPlainEnter(event)) return;
        const input = event.target;
        if (input?.tagName !== "INPUT" || !["text", "number", "email", "url", "search", "tel", "password"].includes(input.type || "text")) return;
        event.preventDefault();
        if (!event.repeat) save(input);
      });
    });
  }

  function renderAll() {
    refreshCalendarDay();
    renderHeader();
    renderSyncPanel();
    renderSignInBanner();
    renderTopTabs();
    renderActiveTopTab();
    if (refs.sidebarDrawer && !refs.sidebarDrawer.hidden) renderTodayPanel();
    if (refs.habitManagerModal?.open || (!refs.habitManagerModal && refs.sidebarDrawer && !refs.sidebarDrawer.hidden)) {
      renderHabitEditor();
    }
  }

  function renderActiveTopTab() {
    if (state.activeTopTab === "exercise") renderExerciseDashboard();
    else if (state.activeTopTab === "caffeine") renderCaffeineDashboard();
    else if (state.activeTopTab === "amulet") window.Amulet.render();
    else if (state.activeTopTab === "train" && Train) Train.render();
    else {
      renderProgressTop();
      renderMainContent();
    }
  }

  function openSidebar() {
    if (!refs.sidebarDrawer) {
      return;
    }
    refs.sidebarDrawer.hidden = false;
    if (refs.drawerBackdrop) {
      refs.drawerBackdrop.hidden = false;
    }
    // Re-render the drawer contents so they're current.
    renderTodayPanel();
    if (!refs.habitManagerModal) renderHabitEditor();
    renderAuthIndicators();
    renderGoogleSignInButton();
    document.body.classList.add("drawer-open");
  }

  function closeSidebar() {
    if (!refs.sidebarDrawer) {
      return;
    }
    refs.sidebarDrawer.hidden = true;
    if (refs.drawerBackdrop) {
      refs.drawerBackdrop.hidden = true;
    }
    document.body.classList.remove("drawer-open");
  }

  function renderSignInBanner() {
    if (!refs.signInBanner) {
      return;
    }
    const canSignIn = Boolean(AUTH_CONFIG.googleClientId);
    const idTokenValid =
      Boolean(state.auth?.idToken) && !isJwtExpired(state.auth.idToken, 45);
    const signedIn = idTokenValid || hasValidSessionToken_();
    const dismissed = isSignInBannerDismissedToday_();
    refs.signInBanner.hidden = !(canSignIn && !signedIn && !dismissed);
  }

  function isSignInBannerDismissedToday_() {
    try {
      const today = todayKey();
      return (
        window.localStorage &&
        window.localStorage.getItem("discipline_os_dismissed_signin_banner") === today
      );
    } catch (e) {
      return false;
    }
  }

  function dismissSignInBannerForToday_() {
    try {
      if (!window.localStorage) return;
      const today = todayKey();
      window.localStorage.setItem("discipline_os_dismissed_signin_banner", today);
    } catch (e) {
      // ignore
    }
  }

  function renderProgressTop() {
    if (!refs.progressGraphList) {
      return;
    }

    const habits = getActiveHabits();

    if (!habits.length) {
      refs.progressGraphList.innerHTML =
        '<p class="month-empty">Add a habit to see your progress.</p>';
      if (refs.progressTopSubheading) {
        refs.progressTopSubheading.textContent =
          "Completion by habit";
      }
      refs.progressRangeButtons.forEach((b) => (b.style.display = "none"));
      return;
    }

    // Hide the 7/30 toggle (both lines are shown now)
    refs.progressRangeButtons.forEach((b) => (b.style.display = "none"));

    const data = habits.map((h) => ({
      habit: h,
      rate7: getWeeklyGoalRate(h, 7),
      rate30: getWeeklyGoalRate(h, 30),
    }));

    const padT = 20;
    const padR = 22;
    const padB = 58;
    const padL = 52;
    const plotHeight = 180;
    const minSpacing = 58;
    const plotWidth = Math.max(260, Math.max(1, habits.length - 1) * minSpacing);
    const width = padL + plotWidth + padR;
    const height = padT + plotHeight + padB;

    // Auto-scale Y axis: at least 0-100%, extend in 25% steps if any habit exceeds 100%.
    const allRates = [];
    data.forEach((d) => {
      allRates.push(d.rate7, d.rate30);
    });
    const observedMax = allRates.length ? Math.max.apply(null, allRates) : 0;
    const yMax = Math.max(1, Math.ceil(observedMax * 4 + 0.0001) / 4);

    const xAt = (i) =>
      padL + (habits.length > 1 ? (i / (habits.length - 1)) * plotWidth : plotWidth / 2);
    const yAt = (rate) => padT + plotHeight - (Math.max(0, rate) / yMax) * plotHeight;

    const ticks = [];
    for (let t = 0; t <= yMax + 0.0001; t += 0.25) {
      ticks.push(Math.round(t * 100) / 100);
    }

    const gridlines = ticks
      .map((t) => {
        const y = yAt(t);
        const isHundred = Math.abs(t - 1) < 0.001;
        return (
          `<line x1="${padL}" y1="${y}" x2="${padL + plotWidth}" y2="${y}" class="chart-grid${
            isHundred ? " chart-grid-goal" : ""
          }"></line>` +
          `<text x="${padL - 10}" y="${y + 4}" class="chart-y-label" text-anchor="end">${Math.round(
            t * 100,
          )}%</text>`
        );
      })
      .join("");

    const axis =
      `<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotHeight}" class="chart-axis"></line>` +
      `<line x1="${padL}" y1="${padT + plotHeight}" x2="${padL + plotWidth}" y2="${padT + plotHeight}" class="chart-axis"></line>`;

    const points7 = data.map((d, i) => `${xAt(i)},${yAt(d.rate7)}`).join(" ");
    const points30 = data.map((d, i) => `${xAt(i)},${yAt(d.rate30)}`).join(" ");

    const dots30 = data
      .map(
        (d, i) =>
          `<circle cx="${xAt(i)}" cy="${yAt(d.rate30)}" r="3.8" class="chart-dot chart-dot-30"><title>${escapeHtml(
            d.habit.name,
          )} · 30-day: ${Math.round(d.rate30 * 100)}%</title></circle>`,
      )
      .join("");
    const dots7 = data
      .map(
        (d, i) =>
          `<circle cx="${xAt(i)}" cy="${yAt(d.rate7)}" r="3.8" class="chart-dot chart-dot-7"><title>${escapeHtml(
            d.habit.name,
          )} · 7-day: ${Math.round(d.rate7 * 100)}%</title></circle>`,
      )
      .join("");

    const xLabels = data
      .map((d, i) => {
        const x = xAt(i);
        const short =
          d.habit.name.length > 10 ? d.habit.name.slice(0, 10).trim() + "…" : d.habit.name;
        return (
          `<text x="${x}" y="${padT + plotHeight + 18}" class="chart-x-icon" text-anchor="middle">${d.habit.icon}</text>` +
          `<text x="${x}" y="${padT + plotHeight + 36}" class="chart-x-label" text-anchor="end" transform="rotate(-30, ${x}, ${padT +
            plotHeight +
            36})">${escapeHtml(short)}</text>`
        );
      })
      .join("");

    // Only animate on the very first render of this session. Re-renders
    // (after every habit toggle) skip animations so the chart doesn't spasm.
    const animateClass = hasRenderedProgressChart ? "" : " chart-animate-in";
    hasRenderedProgressChart = true;
    const svg = `
      <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" class="progress-chart-svg${animateClass}" role="img" aria-label="Weekly goal completion chart: 7-day and 30-day rolling averages per habit">
        ${gridlines}
        ${axis}
        <polyline points="${points30}" pathLength="100" class="chart-line chart-line-30" fill="none"></polyline>
        <polyline points="${points7}" pathLength="100" class="chart-line chart-line-7" fill="none"></polyline>
        ${dots30}
        ${dots7}
        ${xLabels}
      </svg>
      <div class="progress-chart-legend">
        <span class="chart-legend-item"><span class="chart-legend-swatch chart-legend-7"></span>7-day rolling</span>
        <span class="chart-legend-item"><span class="chart-legend-swatch chart-legend-30"></span>30-day rolling</span>
      </div>
    `;

    refs.progressGraphList.innerHTML = svg;

    if (refs.progressTopSubheading) {
      refs.progressTopSubheading.textContent =
        "Completion by habit";
    }
  }

  function countCompletionsInRange(habit, daysBack) {
    let completed = 0;
    for (let i = 0; i < daysBack; i += 1) {
      const date = addDays(new Date(), -i);
      if (isCompleted(habit.id, toDateKey(date))) {
        completed += 1;
      }
    }
    return completed;
  }

  function getWeeklyGoalRate(habit, daysBack) {
    const target = clampNumber(Number(habit.targetPerWeek || 3), 1, 7);
    const expected = daysBack === 7 ? target : (target * daysBack) / 7;
    if (expected <= 0) {
      return 0;
    }
    const completed = countCompletionsInRange(habit, daysBack);
    // No upper cap: beating your weekly goal can exceed 100% (e.g. target 4/wk, did 5 → 125%).
    return Math.max(0, completed / expected);
  }

  function renderHeader() {
    if (refs.todayLabel) {
      refs.todayLabel.textContent = formatDateReadable(new Date());
    }
    updateSyncIndicators();
    renderAuthIndicators();
  }

  function renderTodayPanel() {
    const today = new Date();
    const key = toDateKey(today);
    const fragment = document.createDocumentFragment();
    const cornerstoneHabits = getHabitsByType(HABIT_TYPE_CORNERSTONE);
    const regularHabits = getHabitsByType(HABIT_TYPE_REGULAR);

    if (!cornerstoneHabits.length && !regularHabits.length) {
      const empty = document.createElement("p");
      empty.className = "month-empty";
      empty.textContent = "No habits yet. Open the menu to add one.";
      refs.todayChecklist.replaceChildren(empty);
    } else {
      fragment.appendChild(renderTodayGroup("Cornerstone Habits", cornerstoneHabits, today, key));
      fragment.appendChild(renderTodayGroup("Regular Habits", regularHabits, today, key));
      refs.todayChecklist.replaceChildren(fragment);
    }

    const totals = getDayTotals(today);
    renderSegmentTrack(refs.todaySegmentTrack, totals.rate);
    refs.todaySummaryLabel.textContent = `${totals.completed}/${totals.scheduled} • ${Math.round(totals.rate * 100)}%`;
  }

  function renderTodayGroup(title, habits, today, dateKey) {
    const section = document.createElement("section");
    section.className = "today-group";

    const heading = document.createElement("p");
    heading.className = "today-group-title";
    heading.textContent = title;
    section.appendChild(heading);

    if (!habits.length) {
      const empty = document.createElement("p");
      empty.className = "month-empty";
      empty.textContent =
        title === "Cornerstone Habits" ? "No cornerstone habits yet." : "No regular habits yet.";
      section.appendChild(empty);
      return section;
    }

    const list = document.createElement("div");
    list.className = "today-group-list";
    habits.forEach((habit) => {
      list.appendChild(renderTodayHabitRow(habit, today, dateKey));
    });
    section.appendChild(list);
    return section;
  }

  function renderTodayHabitRow(habit, today, dateKey) {
    const isScheduled = isScheduledDay(habit, today);
    const isDone = isCompleted(habit.id, dateKey);

    const row = document.createElement("article");
    row.className = `today-item${isScheduled ? "" : " offday"}`;
    row.style.setProperty("--habit-color", habit.color);
    row.innerHTML = `
      <button type="button" data-action="toggle" data-habit-id="${escapeHtmlAttr(habit.id)}" aria-pressed="${isDone}">
        <span>${habit.icon}</span>
        <span>${escapeHtml(habit.name)}</span>
      </button>
      <button
        class="mark-btn ${isDone ? "done" : ""}"
        type="button"
        data-action="toggle"
        data-habit-id="${habit.id}"
        title="${isDone ? "Undo" : "Mark done"}"
        aria-label="${isDone ? "Undo" : "Complete"} ${escapeHtmlAttr(habit.name)}"
        aria-pressed="${isDone}"
      >✓</button>
    `;
    return row;
  }

  // Analytics panel was removed from the UI; the progress chart at the top
  // plus the habit list in the drawer cover this need.
  function renderAnalyticsPanel() {
    return;
  }

  function renderHabitEditor() {
    if (!refs.habitEditorList) return;
    const signature = JSON.stringify(getActiveHabits());
    // Ordinary sync/status redraws must not replace focused inputs or drafts.
    if (signature === habitEditorSignature && refs.habitEditorList.childElementCount) return;
    const drafts = new Map();
    const focused = document.activeElement;
    const focusRow = focused?.closest?.("[data-habit-id]");
    const focusId = refs.habitEditorList.contains(focused) ? focusRow?.dataset.habitId : "";
    const focusField = focusId ? focused.dataset.field : "";
    const selection = focusField && typeof focused.selectionStart === "number"
      ? [focused.selectionStart, focused.selectionEnd] : null;
    refs.habitEditorList.querySelectorAll("[data-habit-id]").forEach((row) => {
      const saved = JSON.parse(row.dataset.savedFields || "{}");
      const dirty = {};
      row.querySelectorAll("[data-field]").forEach((input) => {
        if (input.value !== saved[input.dataset.field]) dirty[input.dataset.field] = input.value;
      });
      if (Object.keys(dirty).length) drafts.set(row.dataset.habitId, dirty);
    });
    const fragment = document.createDocumentFragment();
    const cornerstoneHabits = getHabitsByType(HABIT_TYPE_CORNERSTONE);
    const regularHabits = getHabitsByType(HABIT_TYPE_REGULAR);

    if (!cornerstoneHabits.length && !regularHabits.length) {
      const empty = document.createElement("p");
      empty.className = "month-empty";
      empty.textContent = "No habits created yet.";
      fragment.appendChild(empty);
    } else {
      fragment.appendChild(renderHabitEditorGroup("Cornerstone Habits", cornerstoneHabits));
      fragment.appendChild(renderHabitEditorGroup("Regular Habits", regularHabits));
    }

    refs.habitEditorList.replaceChildren(fragment);
    habitEditorSignature = signature;
    refs.habitEditorList.querySelectorAll("[data-habit-id]").forEach((row) => {
      const draft = drafts.get(row.dataset.habitId);
      if (!draft) return;
      row.querySelectorAll("[data-field]").forEach((input) => {
        if (Object.hasOwn(draft, input.dataset.field)) input.value = draft[input.dataset.field];
      });
      const type = row.querySelector('[data-field="type"]');
      const target = row.querySelector('[data-field="targetPerWeek"]');
      if (target) target.disabled = type?.value === HABIT_TYPE_CORNERSTONE;
    });
    if (focusId && focusField) {
      const row = [...refs.habitEditorList.querySelectorAll("[data-habit-id]")].find((item) => item.dataset.habitId === focusId);
      const input = row?.querySelector(`[data-field="${focusField}"]`);
      input?.focus({ preventScroll: true });
      if (selection && input?.setSelectionRange) input.setSelectionRange(...selection);
    }
  }

  function renderHabitEditorGroup(title, habits) {
    const section = document.createElement("section");
    section.className = "habit-editor-group";

    const heading = document.createElement("p");
    heading.className = "habit-editor-group-title";
    heading.textContent = title;
    section.appendChild(heading);

    if (!habits.length) {
      const empty = document.createElement("p");
      empty.className = "month-empty";
      empty.textContent =
        title === "Cornerstone Habits" ? "No cornerstone habits yet." : "No regular habits yet.";
      section.appendChild(empty);
      return section;
    }

    habits.forEach((habit) => {
      const row = document.createElement("article");
      row.className = "habit-editor-item";
      row.dataset.habitId = habit.id;
      const isCornerstone = habit.type === HABIT_TYPE_CORNERSTONE;
      row.innerHTML = `
        <div class="habit-editor-heading">
        <input class="habit-editor-emoji" data-field="icon" type="text" value="${escapeHtmlAttr(habit.icon)}" maxlength="4" />
        <input class="habit-editor-name" data-field="name" type="text" value="${escapeHtmlAttr(habit.name)}" />
        </div>
        <div class="habit-editor-options">
        <label>Type<select data-field="type" class="habit-editor-type">
          <option value="${HABIT_TYPE_CORNERSTONE}"${isCornerstone ? " selected" : ""}>Cornerstone</option>
          <option value="${HABIT_TYPE_REGULAR}"${isCornerstone ? "" : " selected"}>Regular</option>
        </select></label>
        <label>Days / week<input
          class="habit-editor-target"
          data-field="targetPerWeek"
          type="number"
          min="1"
          max="7"
          value="${isCornerstone ? "7" : String(habit.targetPerWeek || 3)}"
          ${isCornerstone ? "disabled" : ""}
          title="Days per week"
        /></label>
        </div>
        <div class="habit-editor-actions">
          <button type="button" class="btn secondary" data-action="save-habit">Save</button>
          <button type="button" class="btn ghost" data-action="delete-habit">Delete</button>
        </div>
      `;
      const saved = {};
      row.querySelectorAll("[data-field]").forEach((input) => { saved[input.dataset.field] = input.value; });
      row.dataset.savedFields = JSON.stringify(saved);
      section.appendChild(row);
    });

    return section;
  }

  function renderMainContent() {
    // Normalize state.viewMode: we only support "week" and "heatmap" now.
    if (state.viewMode !== "week" && state.viewMode !== "heatmap") {
      state.viewMode = "week";
    }
    renderViewMode();
    if (state.viewMode === "week") {
      try {
        renderWeekTable();
      } catch (error) {
        refs.weekTableBody.innerHTML = `<tr><td colspan=\"99\">Could not render week table.</td></tr>`;
      }
    } else {
      try {
        renderHabitHeatmap();
      } catch (error) {
        refs.habitHeatmap.innerHTML = `<p class=\"month-empty\">Could not render heatmap. Please refresh.</p>`;
      }
    }
  }

  function renderViewMode() {
    const heatmap = state.viewMode === "heatmap";
    [refs.prevPeriodBtn, refs.todayBtn, refs.nextPeriodBtn].filter(Boolean).forEach((button) => { button.hidden = heatmap; });
    const toolbar = refs.periodLabel?.closest(".toolbar");
    if (toolbar) toolbar.dataset.viewMode = state.viewMode;
    refs.viewButtons.forEach((button) => {
      button.classList.toggle("active", button.dataset.viewMode === state.viewMode);
    });
    if (refs.weekView) {
      refs.weekView.classList.toggle("active", state.viewMode === "week");
    }
    if (refs.heatmapView) {
      refs.heatmapView.classList.toggle("active", state.viewMode === "heatmap");
    }
  }

  function renderWeekTable() {
    const topDate = startOfDay(weekCursor);
    const oldestDate = addDays(topDate, -14);
    refs.periodLabel.textContent = `${formatShortDate(topDate)} to ${formatShortDate(oldestDate)} (15 days)`;

    const habits = getActiveHabits();
    const compactDate = isCompactViewport();
    const headRow = document.createElement("tr");

    headRow.appendChild(makeTh("Date"));
    habits.forEach((habit) => {
      const th = makeTh(habit.icon);
      th.className = "habit-col-head";
      th.title = habit.name;
      headRow.appendChild(th);
    });
    if (!compactDate) {
      headRow.appendChild(makeTh("Progress"));
      headRow.appendChild(makeTh("Notes"));
    }
    refs.weekTableHead.replaceChildren(headRow);

    const bodyFragment = document.createDocumentFragment();

    for (let i = 0; i < 15; i += 1) {
      const date = addDays(topDate, -i);
      const dateKey = toDateKey(date);
      const row = document.createElement("tr");

      const dateCell = document.createElement("td");
      dateCell.className = "date-cell";
      dateCell.innerHTML = `
        <div class="date-cell-wrap">
          <strong>${compactDate ? formatDateCompact(date) : formatDateWithWeekday(date)}</strong>
          <button
            type="button"
            class="date-detail-btn"
            data-action="open-day-details"
            data-date-key="${dateKey}"
            aria-label="Open details for ${formatDateReadable(date)}"
            title="Open day details"
          >Details</button>
        </div>
      `;
      row.appendChild(dateCell);

      habits.forEach((habit) => {
        const scheduled = isScheduledDay(habit, date);
        const done = isCompleted(habit.id, dateKey);

        const td = document.createElement("td");
        td.className = "habit-cell";
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.action = "toggle";
        button.dataset.habitId = habit.id;
        button.dataset.dateKey = dateKey;
        button.className = `habit-toggle${done ? " done" : ""}${scheduled ? "" : " unscheduled"}${
          dateKey === todayKey() ? " today" : ""
        }`;
        button.style.setProperty("--habit-color", habit.color);
        button.textContent = done ? "✓" : "✓";
        button.title = `${habit.name} • ${formatDateReadable(date)}`;
        button.setAttribute("aria-label", `${done ? "Undo" : "Complete"} ${habit.name}, ${formatDateReadable(date)}`);
        button.setAttribute("aria-pressed", String(done));
        td.appendChild(button);
        row.appendChild(td);
      });

      if (!compactDate) {
        const totals = getDayTotals(date);
        const progressCell = document.createElement("td");
        progressCell.className = "row-progress";

        const track = document.createElement("div");
        track.className = "segment-track";
        renderSegmentTrack(track, totals.rate);
        const label = document.createElement("span");
        label.className = "row-progress-value";
        label.textContent = `${Math.round(totals.rate * 100)}%`;
        progressCell.append(track, label);
        row.appendChild(progressCell);

        const noteCell = document.createElement("td");
        const input = document.createElement("input");
        input.className = "day-note-input";
        input.type = "text";
        input.placeholder = "Notes";
        input.value = state.dayNotes[dateKey] || "";
        input.dataset.action = "note";
        input.dataset.dateKey = dateKey;
        noteCell.appendChild(input);
        row.appendChild(noteCell);
      }

      bodyFragment.appendChild(row);
    }

    refs.weekTableBody.replaceChildren(bodyFragment);
  }

  function openDayDetails(dateKey) {
    activeDayDetailsKey = String(dateKey || "");
    if (!activeDayDetailsKey) {
      return;
    }
    renderDayDetails(activeDayDetailsKey);
    refs.dayDetailsModal.showModal();
  }

  function renderDayDetails(dateKey, { preserveNote = false } = {}) {
    const date = fromDateKey(dateKey);
    if (!date) {
      return;
    }

    const totals = getDayTotals(date);
    refs.dayDetailsTitle.textContent = formatDateWithWeekday(date);
    refs.dayDetailsSummary.textContent = `${totals.completed}/${totals.scheduled} scheduled habits completed`;
    renderSegmentTrack(refs.dayDetailsTrack, totals.rate);
    refs.dayDetailsRate.textContent = `${Math.round(totals.rate * 100)}%`;
    if (!preserveNote) refs.dayDetailsNoteInput.value = state.dayNotes[dateKey] || "";

    const habits = getActiveHabits();
    const fragment = document.createDocumentFragment();
    habits.forEach((habit) => {
      const scheduled = isScheduledDay(habit, date);
      const done = isCompleted(habit.id, dateKey);
      const row = document.createElement("div");
      row.className = `day-detail-habit-row${scheduled ? "" : " offday"}`;
      row.style.setProperty("--habit-color", habit.color);
      row.innerHTML = `
        <span>${habit.icon} ${escapeHtml(habit.name)}${scheduled ? "" : ' <small class="day-habit-optional">Optional</small>'}</span>
        <button
          type="button"
          class="mark-btn ${done ? "done" : ""}"
          data-action="toggle-day-detail-habit"
          aria-label="${done ? "Undo" : "Complete"} ${escapeHtmlAttr(habit.name)}"
          aria-pressed="${done}"
          data-habit-id="${escapeHtmlAttr(habit.id)}"
          data-date-key="${dateKey}"
          title="${done ? "Undo" : "Mark done"}"
        >✓</button>
      `;
      fragment.appendChild(row);
    });

    refs.dayDetailsHabitsList.replaceChildren(fragment);
  }

  function renderWeekCards(weekStart, habits) {
    if (!refs.weekCards) {
      return;
    }

    const fragment = document.createDocumentFragment();

    for (let i = 0; i < 7; i += 1) {
      const date = addDays(weekStart, i);
      const dateKey = toDateKey(date);
      const totals = getDayTotals(date);

      const card = document.createElement("article");
      card.className = "week-card";
      if (dateKey === todayKey()) {
        card.classList.add("today");
      }

      const head = document.createElement("header");
      head.className = "week-card-head";
      head.innerHTML = `<strong>${formatDateWithWeekday(date)}</strong><span>${Math.round(totals.rate * 100)}%</span>`;
      card.appendChild(head);

      const list = document.createElement("div");
      list.className = "week-card-list";
      habits.forEach((habit) => {
        const done = isCompleted(habit.id, dateKey);
        const scheduled = isScheduledDay(habit, date);

        const item = document.createElement("div");
        item.className = `week-card-item${scheduled ? "" : " offday"}`;
        item.style.setProperty("--habit-color", habit.color);
        item.innerHTML = `
          <span>${habit.icon} ${escapeHtml(habit.name)}</span>
          <button
            type="button"
            class="mark-btn ${done ? "done" : ""}"
            data-action="toggle"
            data-habit-id="${habit.id}"
            data-date-key="${dateKey}"
            title="${done ? "Undo" : "Mark done"}"
          >✓</button>
        `;
        list.appendChild(item);
      });
      card.appendChild(list);

      const note = document.createElement("input");
      note.className = "day-note-input";
      note.type = "text";
      note.placeholder = "Notes";
      note.value = state.dayNotes[dateKey] || "";
      note.dataset.action = "note";
      note.dataset.dateKey = dateKey;
      card.appendChild(note);

      fragment.appendChild(card);
    }

    refs.weekCards.replaceChildren(fragment);
  }

  // The old calendar-style month grid (with swiping on mobile) was replaced
  // by the view-only heatmap. Kept as a no-op for safety in case any stale
  // reference survives.
  function renderMonthGrid() {
    return;
  }

  // GitHub-style year-long contribution heatmap.
  // 53 weeks × 7 days grid. Each cell's shade is based on that day's
  // overall completion rate (completed / scheduled across all habits).
  function renderHabitHeatmap() {
    if (!refs.habitHeatmap) {
      return;
    }

    const habits = getActiveHabits();
    if (!habits.length) {
      refs.habitHeatmap.innerHTML = `<p class="month-empty">No habits yet. Open the menu to add one.</p>`;
      if (refs.periodLabel) refs.periodLabel.textContent = "";
      return;
    }

    const today = startOfDay(new Date());
    const TOTAL_WEEKS = 53;

    // Align grid to Monday: find the Monday of today's week, then go back 52 weeks.
    const todayDow = today.getDay(); // 0=Sun..6=Sat
    const daysFromMonday = todayDow === 0 ? 6 : todayDow - 1;
    const thisMonday = addDays(today, -daysFromMonday);
    const gridStart = addDays(thisMonday, -(TOTAL_WEEKS - 1) * 7);

    // Aggregate totals over the whole range to drive the header metrics.
    let totalCompleted = 0;
    let totalScheduled = 0;
    let perfectDays = 0;
    let activeDays = 0;

    // Build cell data
    const cells = [];
    for (let i = 0; i < TOTAL_WEEKS * 7; i += 1) {
      const date = addDays(gridStart, i);
      if (date > today) {
        cells.push({ future: true, date });
        continue;
      }
      const totals = getDayTotals(date);
      if (totals.scheduled > 0) {
        totalScheduled += totals.scheduled;
        totalCompleted += totals.completed;
        activeDays += 1;
        if (totals.completed === totals.scheduled) {
          perfectDays += 1;
        }
      }
      cells.push({ date, totals });
    }

    const overallRate = totalScheduled > 0 ? totalCompleted / totalScheduled : 0;

    if (refs.periodLabel) {
      refs.periodLabel.textContent = `Last 365 days · ${perfectDays} perfect`;
    }

    // Cells HTML (column-first ordering matches CSS grid-auto-flow: column)
    const cellsHtml = cells
      .map((cell, i) => {
        // Stagger delay based on week-column index, so reveal sweeps
        // left-to-right like a wave.
        const colIdx = Math.floor(i / 7);
        const delayMs = colIdx * 7;
        const styleDelay = ` style="animation-delay:${delayMs}ms"`;
        if (cell.future) {
          return `<div class="heat-cell heat-future heat-reveal" aria-hidden="true"${styleDelay}></div>`;
        }
        const { totals, date } = cell;
        let level;
        if (totals.scheduled === 0) {
          level = "rest";
        } else if (totals.rate <= 0) {
          level = "0";
        } else if (totals.rate < 0.25) {
          level = "1";
        } else if (totals.rate < 0.5) {
          level = "2";
        } else if (totals.rate < 0.75) {
          level = "3";
        } else if (totals.rate < 1) {
          level = "4";
        } else {
          level = "5";
        }
        const isToday = toDateKey(date) === todayKey();
        const todayCls = isToday ? " heat-today" : "";
        const title =
          totals.scheduled === 0
            ? `${formatDateWithWeekday(date)} — rest day`
            : `${formatDateWithWeekday(date)} — ${totals.completed}/${totals.scheduled} (${Math.round(
                totals.rate * 100,
              )}%)`;
        return `<div class="heat-cell heat-level-${level} heat-reveal${todayCls}" title="${escapeHtmlAttr(
          title,
        )}"${styleDelay}></div>`;
      })
      .join("");

    // Month labels — first week that starts each month, skip duplicates too close together.
    const monthNames = [
      "Jan", "Feb", "Mar", "Apr", "May", "Jun",
      "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    const monthLabels = [];
    let lastMonthLabelAt = -99;
    for (let w = 0; w < TOTAL_WEEKS; w += 1) {
      const firstCell = cells[w * 7];
      if (!firstCell || !firstCell.date) continue;
      const m = firstCell.date.getMonth();
      // Label the week if it's the first week of a month AND far enough from the last label.
      if (firstCell.date.getDate() <= 7 && w - lastMonthLabelAt >= 3) {
        monthLabels.push({ col: w + 1, name: monthNames[m] });
        lastMonthLabelAt = w;
      }
    }
    const monthLabelsHtml = monthLabels
      .map(
        (ml) =>
          `<span class="heat-month" style="grid-column-start:${ml.col}">${ml.name}</span>`,
      )
      .join("");

    // Day labels on the left column: Mon, Wed, Fri (others empty for visual breathing room)
    const dayLabels = ["Mon", "", "Wed", "", "Fri", "", ""];
    const dayLabelsHtml = dayLabels
      .map((l) => `<span class="heat-day">${l}</span>`)
      .join("");

    // Animate only on first render of this session.
    const heatAnimateClass = hasRenderedHeatmap ? "" : " heat-animate-in";
    hasRenderedHeatmap = true;
    refs.habitHeatmap.innerHTML = `
      <div class="heatmap-new${heatAnimateClass}">
        <header class="heatmap-new-head">
          <div>
            <p class="heatmap-big-stat">${Math.round(overallRate * 100)}%</p>
            <p class="heatmap-stat-label">overall completion · ${activeDays} scheduled days</p>
          </div>
          <div class="heatmap-new-legend">
            <span class="muted">Less</span>
            <span class="heat-cell heat-level-0"></span>
            <span class="heat-cell heat-level-1"></span>
            <span class="heat-cell heat-level-2"></span>
            <span class="heat-cell heat-level-3"></span>
            <span class="heat-cell heat-level-4"></span>
            <span class="heat-cell heat-level-5"></span>
            <span class="muted">More</span>
          </div>
        </header>
        <div class="heatmap-months-row" style="grid-template-columns: repeat(${TOTAL_WEEKS}, var(--heat-cell-w, 13px));">
          ${monthLabelsHtml}
        </div>
        <div class="heatmap-body">
          <div class="heatmap-day-col">${dayLabelsHtml}</div>
          <div class="heatmap-cells">${cellsHtml}</div>
        </div>
      </div>
    `;
    positionHeatmapOnce();
  }

  function positionHeatmapOnce() {
    if (hasPositionedHeatmap || !isCompactViewport()) return;
    const scroller = refs.heatmapView?.querySelector(".heatmap-scroll");
    if (!scroller) return;
    window.requestAnimationFrame(() => {
      if (hasPositionedHeatmap || state.viewMode !== "heatmap" || state.activeTopTab !== "habits") return;
      scroller.scrollLeft = scroller.scrollWidth;
      hasPositionedHeatmap = true;
    });
  }

  function renderSyncPanel() {
    refs.cloudEnabled.checked = Boolean(state.cloud.enabled);
    refs.cloudWebAppUrl.value = state.cloud.webAppUrl || "";
    refs.cloudUserId.value = state.cloud.userId || "default";

    const canActions = canUseCloudSync();
    refs.testSyncBtn.disabled = !canActions;
    refs.pullSyncBtn.disabled = !canActions;
    refs.pushSyncBtn.disabled = !canActions;

    const lastDate = state.cloud.lastSyncedAt ? new Date(state.cloud.lastSyncedAt) : null;
    refs.syncLastText.textContent =
      lastDate && Number.isFinite(lastDate.getTime())
        ? `Last sync: ${formatDateTimeReadable(lastDate)}`
        : "Last sync: never";

    updateSyncIndicators();
    renderAuthIndicators();
    renderGoogleSignInButton();
  }

  function toggleCompletion(habitId, dateKey) {
    const current = getEntry(habitId, dateKey);
    const next = !Boolean(current.completed);
    upsertEntry(habitId, dateKey, {
      ...current,
      completed: next,
      updatedAt: new Date().toISOString(),
    });

    if (!next && !current.note && !current.duration && !current.intensity) {
      const byHabit = state.entries[habitId];
      if (byHabit) {
        delete byHabit[dateKey];
      }
    }

    persistState();
    renderAll();
    animateHabitToggle(habitId, dateKey);
  }

  function animateHabitToggle(habitId, dateKey) {
    document.querySelectorAll("button[data-habit-id]").forEach((button) => {
      if (button.dataset.habitId !== habitId || (button.dataset.dateKey || todayKey()) !== dateKey) return;
      button.classList.add("is-toggled");
      button.addEventListener("animationend", () => button.classList.remove("is-toggled"), { once: true });
    });
  }

  function addHabitFromInputs() {
    if (!validateInputs(refs.newHabitTarget)) return;
    const name = sanitizeHabitName(refs.newHabitName.value);
    const icon = sanitizeHabitIcon(refs.newHabitEmoji.value);
    const type = normalizeHabitType(refs.newHabitType?.value);
    const targetInput = clampNumber(Number(refs.newHabitTarget?.value || 3), 1, 7);
    const targetPerWeek = type === HABIT_TYPE_CORNERSTONE ? 7 : targetInput;

    if (!name) {
      showToast("Please enter a habit name.");
      refs.newHabitName.focus();
      return;
    }

    const newHabit = {
      id: `habit_${generateId()}`,
      name,
      icon,
      color: pickHabitColor(name),
      type,
      targetPerWeek,
      scheduledDays: buildScheduledDaysFromTarget(targetPerWeek, type),
      archived: false,
    };

    state.habits.push(newHabit);
    state.entries[newHabit.id] = {};

    refs.newHabitName.value = "";
    refs.newHabitEmoji.value = "";
    if (refs.newHabitType && refs.newHabitTarget) {
      refs.newHabitType.value = HABIT_TYPE_REGULAR;
      refs.newHabitTarget.value = "3";
      refs.newHabitTarget.disabled = false;
    }

    persistState();
    renderAll();
    renderHabitEditor();
    showToast("Habit added.");
  }

  function saveHabitFromEditorRow(habitId, row) {
    const index = findHabitIndexById(habitId);
    if (index < 0) {
      return;
    }

    const nameInput = row.querySelector("[data-field='name']");
    const iconInput = row.querySelector("[data-field='icon']");
    const typeInput = row.querySelector("[data-field='type']");
    const targetInput = row.querySelector("[data-field='targetPerWeek']");

    if (!validateInputs(targetInput)) return;
    const nextName = sanitizeHabitName(nameInput?.value);
    const nextIcon = sanitizeHabitIcon(iconInput?.value);
    const nextType = normalizeHabitType(typeInput?.value);
    const nextTarget = clampNumber(Number(targetInput?.value || 3), 1, 7);

    if (!nextName) {
      showToast("Habit name cannot be empty.");
      if (nameInput) {
        nameInput.focus();
      }
      return;
    }

    const prevHabit = state.habits[index];
    const isCornerstone = nextType === HABIT_TYPE_CORNERSTONE;
    const resolvedTarget = isCornerstone ? 7 : nextTarget;
    const shouldRebuildSchedule =
      prevHabit.type !== nextType || prevHabit.targetPerWeek !== resolvedTarget || isCornerstone;

    state.habits[index] = {
      ...prevHabit,
      name: nextName,
      icon: nextIcon,
      type: nextType,
      targetPerWeek: resolvedTarget,
      scheduledDays: shouldRebuildSchedule
        ? buildScheduledDaysFromTarget(resolvedTarget, nextType)
        : normalizeDays(prevHabit.scheduledDays),
    };

    // This row is now saved; retain drafts in the other editor rows only.
    const saved = {};
    row.querySelectorAll("[data-field]").forEach((input) => { saved[input.dataset.field] = input.value; });
    row.dataset.savedFields = JSON.stringify(saved);
    persistState();
    renderAll();
    renderHabitEditor();
    showToast("Habit updated.");
  }

  function deleteHabit(habitId) {
    const index = findHabitIndexById(habitId);
    if (index < 0) {
      return;
    }

    if (state.habits.length <= 1) {
      showToast("At least one habit is required.");
      return;
    }

    const habit = state.habits[index];
    const confirmed = window.confirm(`Delete "${habit.name}"?`);
    if (!confirmed) {
      return;
    }

    state.habits.splice(index, 1);
    delete state.entries[habitId];

    persistState();
    renderAll();
    renderHabitEditor();
    showToast("Habit deleted.");
  }

  function getActiveHabits() {
    return state.habits
      .filter((habit) => !habit.archived)
      .sort((a, b) => getHabitTypeRank(a.type) - getHabitTypeRank(b.type));
  }

  function getHabitsByType(type) {
    return getActiveHabits().filter((habit) => habit.type === type);
  }

  function findHabitIndexById(habitId) {
    return state.habits.findIndex((habit) => habit.id === habitId);
  }

  function getStrengthHabit() {
    const habits = getActiveHabits();
    const exact = habits.find((habit) => habit.id === "habit_strength_training");
    if (exact) {
      return exact;
    }
    return habits.find((habit) => habit.name.toLowerCase().includes("strength")) || null;
  }

  function getEntry(habitId, dateKey) {
    return state.entries[habitId]?.[dateKey] || {};
  }

  function upsertEntry(habitId, dateKey, patch) {
    if (!state.entries[habitId]) {
      state.entries[habitId] = {};
    }
    state.entries[habitId][dateKey] = {
      ...(state.entries[habitId][dateKey] || {}),
      ...patch,
    };
  }

  function isCompleted(habitId, dateKey) {
    return Boolean(state.entries[habitId]?.[dateKey]?.completed);
  }

  function getDayTotals(date) {
    const habits = getActiveHabits();
    const key = toDateKey(date);
    let scheduled = 0;
    let completed = 0;

    habits.forEach((habit) => {
      if (!isScheduledDay(habit, date)) {
        return;
      }
      scheduled += 1;
      if (isCompleted(habit.id, key)) {
        completed += 1;
      }
    });

    return {
      scheduled,
      completed,
      rate: scheduled ? completed / scheduled : 0,
    };
  }

  function getHabitCompletionRate(habit, daysBack) {
    let scheduled = 0;
    let completed = 0;

    for (let i = 0; i < daysBack; i += 1) {
      const date = addDays(new Date(), -i);
      if (!isScheduledDay(habit, date)) {
        continue;
      }

      scheduled += 1;
      if (isCompleted(habit.id, toDateKey(date))) {
        completed += 1;
      }
    }

    return scheduled ? completed / scheduled : 0;
  }

  function getHabitCompletionRateForMonth(habit, monthStart, daysInMonth) {
    let scheduled = 0;
    let completed = 0;

    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = new Date(monthStart.getFullYear(), monthStart.getMonth(), day);
      if (!isScheduledDay(habit, date)) {
        continue;
      }
      scheduled += 1;
      if (isCompleted(habit.id, toDateKey(date))) {
        completed += 1;
      }
    }

    return scheduled ? completed / scheduled : 0;
  }

  function getHabitHeatCell(habit, date, monthStart) {
    const scheduled = isScheduledDay(habit, date);
    if (!scheduled) {
      return {
        kind: "rest",
        level: 0,
        label: "Rest day",
      };
    }

    const done = isCompleted(habit.id, toDateKey(date));
    if (!done) {
      return {
        kind: "missed",
        level: 0,
        label: "Missed",
      };
    }

    let streak = 0;
    for (let i = 0; i < 31; i += 1) {
      const current = addDays(date, -i);
      if (current < monthStart) {
        break;
      }
      if (!isScheduledDay(habit, current)) {
        continue;
      }
      if (isCompleted(habit.id, toDateKey(current))) {
        streak += 1;
      } else {
        break;
      }
    }

    let level = 1;
    if (streak >= 7) {
      level = 4;
    } else if (streak >= 4) {
      level = 3;
    } else if (streak >= 2) {
      level = 2;
    }

    return {
      kind: "done",
      level,
      label: `Done • ${streak}-day streak`,
    };
  }

  function renderSegmentTrack(container, rate) {
    container.replaceChildren();
    const filled = Math.max(0, Math.min(10, Math.round(rate * 10)));

    for (let i = 0; i < 10; i += 1) {
      const seg = document.createElement("span");
      seg.className = `segment${i < filled ? " filled" : ""}`;
      container.appendChild(seg);
    }
  }

  function makeTh(text) {
    const th = document.createElement("th");
    th.textContent = text;
    return th;
  }

  function isScheduledDay(habit, date) {
    const schedule = normalizeDays(habit.scheduledDays);
    return schedule.includes(date.getDay());
  }

  function orderedDays() {
    return [1, 2, 3, 4, 5, 6, 0];
  }

  function readCloudInputs() {
    return {
      webAppUrl: normalizeCloudUrl(refs.cloudWebAppUrl.value),
      userId: normalizeCloudUserId(refs.cloudUserId.value),
    };
  }

  function initializeCloudSync() {
    startCloudPullTicker();
    if (!state.cloud.enabled) {
      updateSyncStatus("local", "Saved on this device");
      return Promise.resolve(false);
    }
    if (!canUseCloudSync()) {
      updateSyncStatus("local", "Sign in to sync. Changes are saved on this device.");
      return Promise.resolve(false);
    }
    return bootstrapCloudSyncNow();
  }

  function bootstrapCloudSyncNow() {
    return synchronizeCloud();
  }

  function startCloudPullTicker() {
    if (cloudRuntime.pullTimer) clearInterval(cloudRuntime.pullTimer);
    cloudRuntime.pullTimer = window.setInterval(() => {
      if (!document.hidden && canUseCloudSync()) void synchronizeCloud();
    }, CLOUD_PULL_INTERVAL_MS);
  }

  function clearCloudTimers() {
    if (cloudRuntime.pullTimer) clearInterval(cloudRuntime.pullTimer);
    if (cloudRuntime.pushTimer) clearTimeout(cloudRuntime.pushTimer);
    cloudRuntime.pullTimer = null;
    cloudRuntime.pushTimer = null;
  }

  function canUseCloudSync() {
    if (!state.cloud.enabled || !state.cloud.webAppUrl || !state.auth) return false;
    return hasValidSessionToken_() || Boolean(state.auth.idToken && !isJwtExpired(state.auth.idToken, 45));
  }

  function scheduleCloudPush(options = {}) {
    const { delayMs = CLOUD_SYNC_DEBOUNCE_MS, statusMessage = "Saving..." } = options;
    cloudRuntime.hasLocalChanges = true;
    if (!canUseCloudSync()) return;
    if (cloudRuntime.pushTimer) clearTimeout(cloudRuntime.pushTimer);
    if (cloudRuntime.walletConflict) {
      updateSyncStatus("offline", "Wallet changes need review. All changes are saved.");
      return;
    }
    updateSyncStatus("syncing", statusMessage);
    cloudRuntime.pushTimer = window.setTimeout(() => {
      cloudRuntime.pushTimer = null;
      void synchronizeCloud();
    }, Math.max(100, Number(delayMs) || CLOUD_SYNC_DEBOUNCE_MS));
  }

  function testCloudConnection() {
    return synchronizeCloud();
  }

  function pullFromCloud() {
    return synchronizeCloud();
  }

  function pushToCloud() {
    return synchronizeCloud();
  }

  function syncIdentity() {
    return `${state.cloud.webAppUrl}|${state.cloud.userId}`;
  }

  function syncDataSignature(snapshot) {
    const data = cloneData(snapshot);
    ["auth", "cloud", "activeTopTab", "viewMode", "sidebarMode"].forEach(key => delete data[key]);
    const stable = value => {
      if (Array.isArray(value)) return value.map(stable);
      if (!value || typeof value !== "object") return value;
      return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
    };
    return JSON.stringify(stable(data));
  }

  function readSyncBaseline() {
    try {
      const cached = JSON.parse(window.localStorage.getItem("discipline_os_sync_base_v1") || "null");
      return cached?.identity === syncIdentity() && cached.state && typeof cached.state === "object" ? cached : null;
    } catch (_) { return null; }
  }

  function writeSyncBaseline(snapshot, updatedAt) {
    const value = JSON.stringify({ identity: syncIdentity(), updatedAt, state: snapshot });
    window.localStorage.setItem("discipline_os_sync_base_v1", value);
    if (window.localStorage.getItem("discipline_os_sync_base_v1") !== value) {
      throw new Error("The sync backup could not be saved. Your existing data has been kept.");
    }
    cloudRuntime.draftBase = { state: cloneData(snapshot), updatedAt };
  }

  function backupSyncRecovery(local, remote, conflicts = []) {
    const key = "discipline_os_sync_recovery_v1";
    try {
      const previous = JSON.parse(window.localStorage.getItem(key) || "[]");
      if (!Array.isArray(previous)) throw new Error("Invalid backup history");
      const value = JSON.stringify([{ savedAt: new Date().toISOString(), local, remote, conflicts }, ...previous].slice(0, 3));
      window.localStorage.setItem(key, value);
      if (window.localStorage.getItem(key) !== value) throw new Error("Backup verification failed");
    } catch (_) {
      throw new Error("The sync backup could not be saved. Your existing data has been kept.");
    }
  }

  function applyCloudSnapshot(snapshot, updatedAt, pending) {
    const localCloud = { ...state.cloud };
    const localAuth = { ...state.auth };
    const localView = { activeTopTab: state.activeTopTab, viewMode: state.viewMode, sidebarMode: state.sidebarMode };
    state = normalizeState(snapshot);
    state.cloud = { ...localCloud, lastSyncedAt: updatedAt };
    state.auth = localAuth;
    Object.assign(state, localView);
    if (!state.visibleTopTabs.includes(state.activeTopTab)) state.activeTopTab = state.visibleTopTabs[0];
    cloudRuntime.hasLocalChanges = pending;
    saveStateLocally();
  }

  async function synchronizeCloud() {
    if (!canUseCloudSync()) return false;
    if (cloudRuntime.walletConflict) return false;
    if (cloudRuntime.inFlight) return false;
    cloudRuntime.inFlight = true;
    if (cloudRuntime.pushTimer) clearTimeout(cloudRuntime.pushTimer);
    cloudRuntime.pushTimer = null;
    updateSyncStatus("syncing", "Syncing...");
    renderSyncPanel();

    try {
      // Download, reconcile, and conditionally save in one path. A newer server
      // snapshot is a normal part of syncing between devices, not an error.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const response = await requestCloudApi("sync");
        const remote = response.state && typeof response.state === "object" ? response.state : null;
        const remoteUpdatedAt = String(response.updatedAt || "");
        let local = buildCloudPayload();
        const drafts = readPendingSyncDrafts();
        // Each tab has a separate journal, so a stale tab saving its view or
        // login cannot erase another tab's unacknowledged habit changes.
        for (const draft of drafts) {
          if (draft.key === LOCAL_DRAFT_KEY) continue;
          const combined = window.HabitSyncMerge.merge(draft.base, local, draft.state);
          if (!combined.ok) {
            backupSyncRecovery(local, draft.state, combined.conflicts);
            cloudRuntime.walletConflict = { ...combined, local, remote: draft.state, drafts,
              baseRemote: remote, updatedAt: remoteUpdatedAt };
            updateSyncStatus("offline", "Wallet changes need review. All changes are saved.");
            return false;
          }
          if (combined.conflicts.length) backupSyncRecovery(local, draft.state, combined.conflicts);
          local = combined.state;
        }
        const pending = cloudRuntime.hasLocalChanges || drafts.length > 0 || (!state.cloud.lastSyncedAt && hasMeaningfulLocalData());
        const cachedBase = [cloudRuntime.draftBase, readSyncBaseline()]
          .find(base => base?.updatedAt === state.cloud.lastSyncedAt);
        let candidate = local;
        if (remote) {
          if (!pending) candidate = remote;
          else {
            const base = cachedBase?.state ||
              (remoteUpdatedAt === state.cloud.lastSyncedAt ? remote : null);
            if (!window.HabitSyncMerge?.merge) throw new Error("Please reopen the app to finish updating sync.");
            const result = window.HabitSyncMerge.merge(base, local, remote);
            if (!result.ok) {
              backupSyncRecovery(local, remote, result.conflicts);
              cloudRuntime.walletConflict = { ...result, local, remote, drafts, updatedAt: remoteUpdatedAt };
              updateSyncStatus("offline", "Wallet changes need review. All changes are saved.");
              cloudRuntime.lastPullReason = "wallet_review";
              return false;
            }
            candidate = result.state;
            if (syncDataSignature(candidate) !== syncDataSignature(local) || result.conflicts.length) {
              backupSyncRecovery(local, remote, result.conflicts);
            }
          }
        }

        const normalizedCandidate = normalizeState(candidate);
        const needsUpload = !remote || syncDataSignature(normalizedCandidate) !== syncDataSignature(normalizeState(remote));
        // Save the actual downloaded base before applying a merge. If an upload
        // races another device, the next attempt rebases on this exact snapshot.
        if (remote) writeSyncBaseline(remote, remoteUpdatedAt);
        applyCloudSnapshot(normalizedCandidate, remoteUpdatedAt, needsUpload);
        if (!needsUpload) {
          acknowledgeSyncDrafts(drafts);
          saveStateLocally();
          cloudRuntime.lastPullReason = "synced";
          updateSyncStatus("synced", "Synced");
          return true;
        }

        const uploadedRevision = cloudRuntime.changeRevision;
        const uploadedState = buildCloudPayload();
        let result;
        try {
          result = await requestCloudApi("push", {
            state: uploadedState,
            expectedUpdatedAt: remoteUpdatedAt,
            clientUpdatedAt: new Date().toISOString(),
          });
        } catch (error) {
          if (error.code === "SYNC_CONFLICT") continue;
          throw error;
        }
        const updatedAt = String(result.updatedAt || new Date().toISOString());
        writeSyncBaseline(uploadedState, updatedAt);
        state.cloud.lastSyncedAt = updatedAt;
        cloudRuntime.hasLocalChanges = cloudRuntime.changeRevision !== uploadedRevision;
        acknowledgeSyncDrafts(drafts);
        saveStateLocally();
        cloudRuntime.lastPullReason = "synced";
        if (cloudRuntime.hasLocalChanges) scheduleCloudPush({ delayMs: CLOUD_PUSH_RETRY_MS });
        else updateSyncStatus("synced", "Synced");
        return true;
      }
      // A busy second device should cause a short background retry, not a
      // permanent stop or an unconditional overwrite.
      scheduleCloudPush({ delayMs: CLOUD_PUSH_RETRY_MS });
      updateSyncStatus("syncing", "Saving latest changes...");
      return false;
    } catch (error) {
      cloudRuntime.lastPullReason = "error";
      cloudRuntime.lastError = getErrorMessage(error);
      if (cloudRuntime.hasLocalChanges) {
        saveStateLocally();
        scheduleCloudPush({ delayMs: CLOUD_PUSH_ERROR_RETRY_MS });
      }
      updateSyncStatus("offline", error.code === "AUTH_REQUIRED"
        ? "Sign in to sync. Changes are saved on this device."
        : /backup|quota|storage/i.test(cloudRuntime.lastError)
          ? "A backup could not be saved on this device. Existing data has been kept."
          : "Saved on this device. Reconnecting...");
      return false;
    } finally {
      cloudRuntime.inFlight = false;
      renderAll();
    }
  }

  function backupLocalDataBeforePull() {
    backupSyncRecovery(buildCloudPayload(), null);
  }

  function reviewWalletSync() {
    const conflict = cloudRuntime.walletConflict;
    if (!conflict) return;
    const useLocal = window.confirm("Both devices changed the wallet, and combining them would lose a purchase or undo. Both copies are backed up.\n\nOK: keep this device's wallet.\nCancel: keep the other device's wallet.\n\nOther habits and workouts will still be combined.");
    const candidate = cloneData(conflict.candidateState);
    candidate.amulet = cloneData(useLocal ? conflict.local.amulet : conflict.remote.amulet);
    writeSyncBaseline(conflict.baseRemote || conflict.remote, conflict.updatedAt);
    applyCloudSnapshot(candidate, conflict.updatedAt, true);
    acknowledgeSyncDrafts(conflict.drafts || []);
    cloudRuntime.walletConflict = null;
    saveStateLocally();
    void synchronizeCloud();
  }

  async function requestCloudApi(action, payload = {}, authRetried = false) {
    adoptStoredAuth();
    const useSession = hasValidSessionToken_() && action !== "exchange-token";
    const submittedToken = useSession ? state.auth.sessionToken : state.auth.idToken;
    const requestBody = { action, userId: state.cloud.userId, ...payload };
    if (useSession) requestBody.sessionToken = submittedToken;
    else requestBody.idToken = submittedToken;

    let response;
    try {
      response = await fetch(state.cloud.webAppUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(requestBody),
      });
    } catch (_) { throw new Error("Network request failed"); }
    const text = await response.text();
    let parsed;
    try { parsed = JSON.parse(text); }
    catch (_) { throw new Error("Invalid response from Apps Script"); }
    if (!response.ok || !parsed || parsed.ok !== true) {
      const message = parsed?.error || `HTTP ${response.status}`;
      if (/unauthorized|session expired/i.test(String(message))) {
        // A slow response for an older credential must not sign out a newer
        // login or a session received from another open tab.
        adoptStoredAuth();
        const stillCurrent = submittedToken && submittedToken ===
          (useSession ? state.auth.sessionToken : state.auth.idToken);
        if (stillCurrent) {
          if (useSession) {
            state.auth.sessionToken = "";
            state.auth.sessionExpiresAt = "";
          } else state.auth.idToken = "";
          state.auth.signedIn = hasValidSessionToken_() ||
            Boolean(state.auth.idToken && !isJwtExpired(state.auth.idToken, 45));
          persistAuthState();
          renderAuthIndicators();
        }
        if (!authRetried) {
          if (!hasValidSessionToken_() && state.auth.idToken && !isJwtExpired(state.auth.idToken, 45)) {
            await exchangeIdTokenForSession();
          }
          if (canUseCloudSync()) return requestCloudApi(action, payload, true);
        }
        if (!canUseCloudSync()) {
          void initializeGoogleAuth();
          const error = new Error("Sign in with Google to resume syncing. Your changes are saved on this device.");
          error.code = "AUTH_REQUIRED";
          throw error;
        }
      }
      const error = new Error(message);
      if (parsed?.code) error.code = String(parsed.code);
      throw error;
    }
    return parsed;
  }

  function buildCloudPayload() {
    const snapshot = cloneData(state);
    snapshot.cloud = {
      enabled: state.cloud.enabled,
      userId: state.cloud.userId,
      lastSyncedAt: state.cloud.lastSyncedAt,
    };
    snapshot.auth = {
      email: "",
      idToken: "",
      signedIn: false,
    };
    return snapshot;
  }

  function hasMeaningfulLocalData() {
    return getTotalCompletions() > 0 || Object.keys(state.dayNotes).length > 0 || window.Amulet.hasData(state.amulet)
      || Boolean(Train && Train.hasData(state.training))
      || [state.exercise.meals, state.exercise.workouts, state.exercise.weights, state.caffeine.entries]
        .some(records => Object.values(records).some(value => Array.isArray(value) ? value.length > 0 : value != null));
  }

  function getTotalCompletions() {
    let count = 0;
    Object.values(state.entries).forEach((byDate) => {
      Object.values(byDate).forEach((entry) => {
        if (entry && entry.completed) {
          count += 1;
        }
      });
    });
    return count;
  }

  function updateSyncStatus(status, message) {
    cloudRuntime.status = status;
    cloudRuntime.message = message;
    if (refs.syncBadge && refs.syncStatusText) updateSyncIndicators();
  }

  function updateSyncIndicators() {
    refs.syncBadge.textContent = cloudRuntime.message;
    refs.syncBadge.className = `sync-badge ${cloudRuntime.status}`;

    refs.syncStatusText.textContent = cloudRuntime.message;
    refs.syncStatusText.className = `sync-badge ${cloudRuntime.status}`;

    let review = byId("walletSyncReview");
    if (cloudRuntime.walletConflict && !review) {
      review = document.createElement("button");
      review.id = "walletSyncReview";
      review.type = "button";
      review.className = "btn ghost small";
      review.textContent = "Review wallet changes";
      review.addEventListener("click", reviewWalletSync);
      refs.syncBadge.after(review);
    }
    if (review) review.hidden = !cloudRuntime.walletConflict;
  }

  function normalizeState(raw) {
    const template = buildStateTemplate();
    const next = {
      ...template,
      ...(raw && typeof raw === "object" ? raw : {}),
    };

    next.version = Number(next.version) || template.version;
    // Legacy field kept in state for compatibility with older clients, but unused.
    next.sidebarMode = next.sidebarMode === "analytics" ? "analytics" : "daily";
    next.viewMode = ["week", "heatmap"].includes(next.viewMode) ? next.viewMode : "week";
    next.activeTopTab = TOP_TABS.includes(next.activeTopTab) ? next.activeTopTab : "habits";
    const introduced = Array.isArray(next.introducedTopTabs) ? next.introducedTopTabs.filter((tab) => INTRODUCED_TOP_TABS.includes(tab)) : [];
    if (Array.isArray(next.visibleTopTabs)) {
      const savedVisible = next.visibleTopTabs.slice();
      INTRODUCED_TOP_TABS.forEach((tab) => { if (!introduced.includes(tab) && !savedVisible.includes(tab)) savedVisible.push(tab); });
      next.visibleTopTabs = TOP_TABS.filter((tab) => savedVisible.includes(tab));
    } else next.visibleTopTabs = [...TOP_TABS];
    next.introducedTopTabs = [...INTRODUCED_TOP_TABS];
    if (!Train) next.visibleTopTabs = next.visibleTopTabs.filter((tab) => tab !== "train");
    if (!next.visibleTopTabs.length) next.visibleTopTabs = [...TOP_TABS];
    if (!next.visibleTopTabs.includes(next.activeTopTab)) next.activeTopTab = next.visibleTopTabs[0];
    next.amulet = window.Amulet.normalize(next.amulet);
    if (Train) next.training = Train.normalize(next.training);
    next.exercise = normalizeExerciseSlice(next.exercise);
    next.caffeine = normalizeCaffeineSlice(next.caffeine);

    next.habits = Array.isArray(next.habits) ? next.habits : [];
    next.habits = next.habits
      .filter((habit) => habit && typeof habit === "object")
      .map((habit) => {
        const type = normalizeHabitType(habit.type);
        const targetPerWeek = type === HABIT_TYPE_CORNERSTONE ? 7 : clampNumber(Number(habit.targetPerWeek || 3), 1, 7);
        return {
          id: String(habit.id || `habit_${generateId()}`),
          name: String(habit.name || "Untitled Habit"),
          icon: String(habit.icon || "✅").slice(0, 4),
          color: normalizeHexColor(habit.color || "#2563d2"),
          type,
          targetPerWeek,
          scheduledDays: buildScheduledDaysFromTarget(targetPerWeek, type, habit.scheduledDays),
          archived: Boolean(habit.archived),
        };
      });

    seedDefaultHabits(next);

    next.entries = next.entries && typeof next.entries === "object" ? next.entries : {};
    next.habits.forEach((habit) => {
      if (!next.entries[habit.id] || typeof next.entries[habit.id] !== "object") {
        next.entries[habit.id] = {};
      }
    });

    next.dayNotes = next.dayNotes && typeof next.dayNotes === "object" ? next.dayNotes : {};

    next.cloud = {
      ...template.cloud,
      ...(next.cloud && typeof next.cloud === "object" ? next.cloud : {}),
    };
    next.cloud.enabled = Boolean(next.cloud.enabled);
    next.cloud.webAppUrl = normalizeCloudUrl(next.cloud.webAppUrl);
    next.cloud.userId = normalizeCloudUserId(next.cloud.userId);
    next.cloud.lastSyncedAt = String(next.cloud.lastSyncedAt || "");

    next.auth = normalizeAuthState(next.auth);

    return next;
  }

  function seedDefaultHabits(targetState) {
    if (targetState.habits.length > 0) {
      return;
    }
    targetState.habits = cloneData(DEFAULT_HABITS);
  }

  function buildStateTemplate() {
    return {
      version: 3,
      sidebarMode: "daily",
      viewMode: "week",
      activeTopTab: "habits",
      visibleTopTabs: [...TOP_TABS],
      amulet: window.Amulet.buildTemplate(),
      ...(Train ? { training: Train.buildTemplate() } : {}),
      habits: cloneData(DEFAULT_HABITS),
      entries: {},
      dayNotes: {},
      exercise: buildExerciseTemplate(),
      caffeine: buildCaffeineTemplate(),
      cloud: {
        enabled: Boolean(CLOUD_BOOT_CONFIG.enabled),
        webAppUrl: normalizeCloudUrl(CLOUD_BOOT_CONFIG.webAppUrl),
        userId: normalizeCloudUserId(CLOUD_BOOT_CONFIG.userId),
        lastSyncedAt: "",
      },
      auth: {
        email: "",
        idToken: "",
        sessionToken: "",
        sessionExpiresAt: "",
        signedIn: false,
      },
    };
  }

  function readCloudBootConfig() {
    const fromWindow =
      typeof window !== "undefined" &&
      window.DISCIPLINE_OS_CLOUD_CONFIG &&
      typeof window.DISCIPLINE_OS_CLOUD_CONFIG === "object"
        ? window.DISCIPLINE_OS_CLOUD_CONFIG
        : null;

    const merged = {
      ...FALLBACK_CLOUD_BOOT_CONFIG,
      ...(fromWindow || {}),
    };

    return {
      enabled: Boolean(merged.enabled),
      webAppUrl: normalizeCloudUrl(merged.webAppUrl),
      userId: normalizeCloudUserId(merged.userId),
    };
  }

  function readAuthConfig() {
    const fromWindow =
      typeof window !== "undefined" &&
      window.DISCIPLINE_OS_AUTH_CONFIG &&
      typeof window.DISCIPLINE_OS_AUTH_CONFIG === "object"
        ? window.DISCIPLINE_OS_AUTH_CONFIG
        : null;

    const merged = {
      ...FALLBACK_AUTH_CONFIG,
      ...(fromWindow || {}),
    };

    return {
      googleClientId: String(merged.googleClientId || "").trim(),
      allowedEmail: String(merged.allowedEmail || "").trim().toLowerCase(),
    };
  }

  function persistState(options = {}) {
    if (!options.skipCloud) {
      cloudRuntime.changeRevision += 1;
      cloudRuntime.hasLocalChanges = true;
    }
    saveStateLocally();
    if (!options.skipCloud) {
      scheduleCloudPush();
    }
  }

  function readLocalPendingChanges() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(LOCAL_STATE_KEY) || "null");
      if (saved && window.localStorage.getItem(LOCAL_PENDING_KEY) === "1") return true;
      const url = normalizeCloudUrl(saved?.cloud?.webAppUrl || CLOUD_BOOT_CONFIG.webAppUrl);
      const user = normalizeCloudUserId(saved?.cloud?.userId || CLOUD_BOOT_CONFIG.userId);
      return readPendingSyncDrafts(`${url}|${user}`).length > 0;
    } catch (_) {
      return false;
    }
  }

  function loadPersistedState() {
    if (typeof window === "undefined" || !window.localStorage) return null;
    try {
      const raw = window.localStorage.getItem(LOCAL_STATE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      const saved = parsed && typeof parsed === "object" ? parsed : null;
      const authCache = readAuthCache();
      // Authentication has its own record so an older tab cannot replace it
      // when saving its habit snapshot.
      return authCache ? { ...(saved || {}), auth: authCache.auth } : saved;
    } catch (_) {
      return null;
    }
  }

  function readPendingSyncDrafts(identity = syncIdentity()) {
    const result = [];
    try {
      const storage = window.localStorage;
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (!key?.startsWith("discipline_os_draft_v1_")) continue;
        const raw = storage.getItem(key);
        let draft;
        try { draft = JSON.parse(raw || "null"); } catch (_) { continue; }
        if (draft?.identity === identity && draft.state && typeof draft.state === "object") {
          result.push({ key, raw, ...draft });
        }
      }
    } catch (_) { /* The main cached state remains available if storage is blocked. */ }
    return result;
  }

  function savePendingSyncDraft() {
    const storage = window.localStorage;
    if (!cloudRuntime.hasLocalChanges) {
      storage.removeItem(LOCAL_DRAFT_KEY);
      return;
    }
    const payload = buildCloudPayload();
    // A reload can recover an older tab's journal directly, without adding an
    // identical orphan journal every time the offline app is reopened.
    if (!cloudRuntime.changeRevision && !storage.getItem(LOCAL_DRAFT_KEY) &&
        readPendingSyncDrafts().some(draft => syncDataSignature(draft.state) === syncDataSignature(payload))) return;
    const cached = cloudRuntime.draftBase || readSyncBaseline();
    const base = cached?.updatedAt === state.cloud.lastSyncedAt ? cached : null;
    const raw = JSON.stringify({
      identity: syncIdentity(),
      state: payload,
      base: base?.state || null,
      updatedAt: base?.updatedAt || state.cloud.lastSyncedAt,
    });
    storage.setItem(LOCAL_DRAFT_KEY, raw);
  }

  function acknowledgeSyncDrafts(drafts) {
    const storage = window.localStorage;
    for (const draft of drafts) {
      // Another open tab may have edited its draft during this upload. Only
      // remove the exact revision that the server has just acknowledged.
      if (storage.getItem(draft.key) === draft.raw) storage.removeItem(draft.key);
    }
  }

  function saveStateLocally() {
    if (typeof window === "undefined" || !window.localStorage) {
      return;
    }

    try {
      savePendingSyncDraft();
      window.localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
      if (cloudRuntime.hasLocalChanges || readPendingSyncDrafts().length) window.localStorage.setItem(LOCAL_PENDING_KEY, "1");
      else window.localStorage.removeItem(LOCAL_PENDING_KEY);
    } catch (error) {
      // Ignore storage failures (private mode / quota).
    }
  }

  function normalizeAuthState(raw) {
    const auth = raw && typeof raw === "object" ? raw : {};
    const next = {
      email: String(auth.email || "").toLowerCase(),
      idToken: String(auth.idToken || ""),
      sessionToken: String(auth.sessionToken || ""),
      sessionExpiresAt: String(auth.sessionExpiresAt || ""),
      signedIn: false,
    };
    if (isJwtExpired(next.idToken, 45)) next.idToken = "";
    if (isSessionTokenExpiredAt_(next.sessionExpiresAt, 60)) {
      next.sessionToken = "";
      next.sessionExpiresAt = "";
    }
    if (AUTH_CONFIG.allowedEmail && next.email && next.email !== AUTH_CONFIG.allowedEmail) {
      next.email = next.idToken = next.sessionToken = next.sessionExpiresAt = "";
    }
    next.signedIn = Boolean(next.idToken || next.sessionToken);
    return next;
  }

  function readAuthCache() {
    try {
      const raw = window.localStorage.getItem(LOCAL_AUTH_KEY);
      if (!raw) return null;
      const cached = JSON.parse(raw);
      if (!cached || typeof cached !== "object" || !cached.auth || !cached.version) return null;
      return { ...cached, auth: normalizeAuthState(cached.auth) };
    } catch (_) { return null; }
  }

  function persistAuthState({ signedOut = false } = {}) {
    googleAuthRuntime.explicitSignedOut = signedOut;
    const version = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    googleAuthRuntime.authVersion = version;
    try {
      window.localStorage.setItem(LOCAL_AUTH_KEY, JSON.stringify({
        version, signedOut, auth: state.auth,
      }));
    } catch (_) {
      // A full/private storage area must not make a later read restore an older
      // cached credential over the fresh one still available in this tab.
      googleAuthRuntime.authVersion = readAuthCache()?.version || "";
    }
    persistState({ skipCloud: true, silent: true });
  }

  function adoptStoredAuth({ resume = false, render = false } = {}) {
    const cached = readAuthCache();
    if (!cached || cached.version === googleAuthRuntime.authVersion) return false;
    state.auth = cached.auth;
    googleAuthRuntime.authVersion = cached.version;
    googleAuthRuntime.explicitSignedOut = Boolean(cached.signedOut);
    googleAuthRuntime.authEpoch += 1;
    googleAuthRuntime.promptShown = false;
    if (googleAuthRuntime.exchangeTimer) clearTimeout(googleAuthRuntime.exchangeTimer);
    googleAuthRuntime.exchangeTimer = null;
    googleAuthRuntime.nextExchangeAt = 0;
    googleAuthRuntime.exchangeFailures = 0;
    // Only adopt credentials. Habit records and pending changes belong to this
    // tab until the regular sync process has reconciled them.
    if (render) {
      renderAuthIndicators();
      renderGoogleSignInButton();
    }
    if (resume && canUseCloudSync()) void bootstrapCloudSyncNow();
    return true;
  }

  function installAuthRecoveryHooks() {
    if (googleAuthRuntime.hooksBound) return;
    googleAuthRuntime.hooksBound = true;
    if (readAuthCache()) adoptStoredAuth();
    else persistAuthState();
    window.addEventListener("storage", (event) => {
      if (event.key !== LOCAL_AUTH_KEY) return;
      if (adoptStoredAuth({ render: true, resume: true }) && googleAuthRuntime.explicitSignedOut) {
        updateSyncStatus("local", "Signed out");
      }
    });
    window.addEventListener("online", () => { void recoverCloudAuthentication(); });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) void recoverCloudAuthentication();
    });
    window.setInterval(() => {
      if (!document.hidden && !hasValidSessionToken_() && !googleAuthRuntime.explicitSignedOut) {
        void recoverCloudAuthentication();
      }
    }, 60000);
  }

  async function recoverCloudAuthentication() {
    adoptStoredAuth({ render: true });
    if (googleAuthRuntime.explicitSignedOut) return false;
    if (!hasValidSessionToken_() && state.auth.idToken && !isJwtExpired(state.auth.idToken, 45)) {
      await exchangeIdTokenForSession();
    }
    if (canUseCloudSync()) {
      void bootstrapCloudSyncNow();
      return true;
    }
    void initializeGoogleAuth();
    return false;
  }

  function promptGoogleRecovery() {
    if (googleAuthRuntime.explicitSignedOut || googleAuthRuntime.promptShown ||
        hasValidSessionToken_() || (state.auth.idToken && !isJwtExpired(state.auth.idToken, 45))) return;
    const identity = googleIdentity();
    if (!identity || !googleAuthRuntime.initialized) return;
    googleAuthRuntime.promptShown = true;
    try { identity.prompt(); } catch (_) { /* The visible Google button is also available. */ }
  }

  function scheduleSessionExchangeRetry() {
    if (googleAuthRuntime.explicitSignedOut || !state.auth.idToken || isJwtExpired(state.auth.idToken, 45)) return;
    googleAuthRuntime.exchangeFailures += 1;
    const delay = Math.min(300000, 1000 * 2 ** Math.min(googleAuthRuntime.exchangeFailures, 9));
    googleAuthRuntime.nextExchangeAt = Date.now() + delay;
    if (googleAuthRuntime.exchangeTimer) clearTimeout(googleAuthRuntime.exchangeTimer);
    googleAuthRuntime.exchangeTimer = window.setTimeout(() => {
      googleAuthRuntime.exchangeTimer = null;
      void exchangeIdTokenForSession();
    }, delay);
  }

  function googleIdentity() {
    return window.google?.accounts?.id || null;
  }

  function setGoogleSignInError(message) {
    googleAuthRuntime.error = message;
    if (refs.googleSignInError) {
      refs.googleSignInError.textContent = message;
      refs.googleSignInError.hidden = !message;
    }
  }

  function openGoogleSignIn() {
    googleAuthRuntime.explicitSignedOut = false;
    googleAuthRuntime.promptShown = true;
    openSidebar();
    (refs.drawerAccount || refs.googleSignInButton)?.scrollIntoView?.({
      block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
    void initializeGoogleAuth({ retry: true });
  }

  function initializeGoogleAuth({ retry = false } = {}) {
    renderAuthIndicators();
    if (!hasValidSessionToken_() && state.auth.idToken && !isJwtExpired(state.auth.idToken, 45)) {
      void exchangeIdTokenForSession();
    }
    if (!AUTH_CONFIG.googleClientId) {
      // The Account status already explains missing configuration.
      setGoogleSignInError("");
      return Promise.resolve(false);
    }
    installAuthRecoveryHooks();
    if (googleAuthRuntime.initialized && googleIdentity()) {
      renderGoogleSignInButton();
      promptGoogleRecovery();
      return Promise.resolve(true);
    }
    if (googleAuthRuntime.pending) return googleAuthRuntime.pending;
    setGoogleSignInError("");
    if (retry && !googleIdentity()) {
      // A blocked/failed first script load must be retryable without reloading data.
      document.querySelectorAll('script[src^="https://accounts.google.com/gsi/client"]').forEach((script) => script.remove());
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      document.head.appendChild(script);
    }
    googleAuthRuntime.pending = waitForGoogleIdentity(8000).then((ready) => {
      if (!ready) throw new Error("google_unavailable");
      const identity = googleIdentity();
      identity.initialize({
        client_id: AUTH_CONFIG.googleClientId,
        callback: handleGoogleCredential,
        ux_mode: "popup",
        auto_select: true,
        itp_support: true,
      });
      googleAuthRuntime.initialized = true;
      renderGoogleSignInButton();
      promptGoogleRecovery();
      return true;
    }).catch(() => {
      setGoogleSignInError("Google sign-in couldn't load. Check your connection and try again.");
      renderGoogleSignInButton();
      return false;
    }).finally(() => { googleAuthRuntime.pending = null; });
    renderGoogleSignInButton();
    return googleAuthRuntime.pending;
  }

  function waitForGoogleIdentity(timeoutMs) {
    if (googleIdentity()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const started = Date.now();
      const timer = window.setInterval(() => {
        if (googleIdentity() || Date.now() - started >= timeoutMs) {
          window.clearInterval(timer);
          resolve(Boolean(googleIdentity()));
        }
      }, 120);
    });
  }

  function renderGoogleSignInButton() {
    const signedIn = hasValidSessionToken_() || (Boolean(state.auth?.idToken) && !isJwtExpired(state.auth.idToken, 45));
    let bannerReady = false;
    [refs.googleSignInButton, refs.googleSignInBannerButton].filter(Boolean).forEach((container) => {
      container.hidden = signedIn;
      if (signedIn || !AUTH_CONFIG.googleClientId) return;
      if (googleAuthRuntime.initialized && googleIdentity()) {
        if (container.dataset.googleReady !== "1") {
          try {
            container.replaceChildren();
            googleIdentity().renderButton(container, {
              theme: "outline", size: "large", width: Math.max(200, Math.min(320, container.clientWidth || Math.min(280, (window.innerWidth || 400) - 96))),
              text: "signin_with",
            });
            container.dataset.googleReady = "1";
          } catch (_) {
            setGoogleSignInError("Google sign-in isn't available yet. Please try again.");
          }
        }
      }
      if (container.dataset.googleReady !== "1" && !container.querySelector("[data-google-retry]")) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn secondary";
        button.dataset.googleRetry = "true";
        button.textContent = googleAuthRuntime.error ? "Retry Google sign-in" : "Load Google sign-in";
        button.addEventListener("click", () => { void initializeGoogleAuth({ retry: true }); });
        container.replaceChildren(button);
      }
      if (container === refs.googleSignInBannerButton) bannerReady = container.dataset.googleReady === "1";
    });
    if (bannerReady && refs.googleSignInButton?.dataset.googleReady === "1") setGoogleSignInError("");
    if (refs.signInBannerBtn) refs.signInBannerBtn.hidden = bannerReady;
  }

  function handleGoogleCredential(response) {
    const idToken = String(response?.credential || "");
    const payload = decodeJwtPayload(idToken);
    const email = String(payload?.email || "").toLowerCase();
    if (!idToken || !email || isJwtExpired(idToken, 45)) {
      setGoogleSignInError("Google sign-in didn't complete. Please try again.");
      return;
    }
    setGoogleSignInError("");
    if (AUTH_CONFIG.allowedEmail && email !== AUTH_CONFIG.allowedEmail) {
      updateSyncStatus("error", "Wrong Google account");
      showToast("Please sign in with your allowed Google account.");
      renderAll();
      return;
    }
    adoptStoredAuth();
    // Refreshing a Google credential must not discard an existing durable
    // session before its replacement has actually reached this device.
    if (state.auth.email !== email) {
      state.auth.sessionToken = "";
      state.auth.sessionExpiresAt = "";
    }
    googleAuthRuntime.authEpoch += 1;
    googleAuthRuntime.explicitSignedOut = false;
    googleAuthRuntime.promptShown = false;
    googleAuthRuntime.exchangeFailures = 0;
    googleAuthRuntime.nextExchangeAt = 0;
    state.auth.idToken = idToken;
    state.auth.email = email;
    state.auth.signedIn = true;
    persistAuthState();
    renderAuthIndicators();
    void exchangeIdTokenForSession({ force: true });
    if (canUseCloudSync()) void bootstrapCloudSyncNow();
  }

  async function exchangeIdTokenForSession({ force = false } = {}) {
    adoptStoredAuth();
    if (googleAuthRuntime.explicitSignedOut || !state.auth.idToken ||
        isJwtExpired(state.auth.idToken, 45) || !state.cloud.webAppUrl) return false;
    if (!force && hasValidSessionToken_()) return true;
    const exchangedIdToken = state.auth.idToken;
    if (googleAuthRuntime.exchangePending) {
      if (googleAuthRuntime.exchangeId === exchangedIdToken) return googleAuthRuntime.exchangePending;
      await googleAuthRuntime.exchangePending;
      return exchangeIdTokenForSession({ force });
    }
    if (Date.now() < googleAuthRuntime.nextExchangeAt) return false;
    const epoch = googleAuthRuntime.authEpoch;
    googleAuthRuntime.exchangeId = exchangedIdToken;
    const pending = (async () => {
      try {
        const response = await fetch(state.cloud.webAppUrl, {
          method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ action: "exchange-token", idToken: exchangedIdToken, userId: state.cloud.userId }),
        });
        const data = await response.json();
        adoptStoredAuth();
        if (googleAuthRuntime.authEpoch !== epoch || state.auth.idToken !== exchangedIdToken ||
            googleAuthRuntime.explicitSignedOut) return false;
        if (!response.ok || !data?.ok || !data.sessionToken || isSessionTokenExpiredAt_(data.expiresAt, 60)) {
          if (/unauthorized|session expired/i.test(String(data?.error || ""))) {
            state.auth.idToken = "";
            state.auth.signedIn = hasValidSessionToken_();
            persistAuthState();
            renderAuthIndicators();
            if (!state.auth.signedIn) void initializeGoogleAuth();
          } else scheduleSessionExchangeRetry();
          return false;
        }
        state.auth.sessionToken = String(data.sessionToken);
        state.auth.sessionExpiresAt = String(data.expiresAt);
        state.auth.signedIn = true;
        googleAuthRuntime.exchangeFailures = 0;
        googleAuthRuntime.nextExchangeAt = 0;
        if (googleAuthRuntime.exchangeTimer) clearTimeout(googleAuthRuntime.exchangeTimer);
        googleAuthRuntime.exchangeTimer = null;
        persistAuthState();
        renderAuthIndicators();
        return true;
      } catch (_) {
        if (googleAuthRuntime.authEpoch === epoch && state.auth.idToken === exchangedIdToken &&
            !googleAuthRuntime.explicitSignedOut) scheduleSessionExchangeRetry();
        return false;
      } finally {
        if (googleAuthRuntime.exchangePending === pending) {
          googleAuthRuntime.exchangePending = null;
          googleAuthRuntime.exchangeId = "";
        }
      }
    })();
    googleAuthRuntime.exchangePending = pending;
    return pending;
  }

  function signOutGoogle() {
    googleAuthRuntime.authEpoch += 1;
    googleAuthRuntime.promptShown = false;
    if (googleAuthRuntime.exchangeTimer) clearTimeout(googleAuthRuntime.exchangeTimer);
    googleAuthRuntime.exchangeTimer = null;
    state.auth = { email: "", idToken: "", sessionToken: "", sessionExpiresAt: "", signedIn: false };
    if (googleIdentity()) {
      try { googleIdentity().disableAutoSelect(); } catch (_) { /* Local sign-out still succeeds. */ }
    }
    persistAuthState({ signedOut: true });
    renderAuthIndicators();
    renderGoogleSignInButton();
    updateSyncStatus("local", "Signed out");
    renderAll();
  }

  function renderAuthIndicators() {
    adoptStoredAuth();
    const hadToken = Boolean(state.auth?.idToken) || Boolean(state.auth?.sessionToken);
    const idTokenValid =
      Boolean(state.auth?.idToken) && !isJwtExpired(state.auth.idToken, 45);
    const sessionValid = hasValidSessionToken_();
    const signedIn = idTokenValid || sessionValid;
    if (state.auth) {
      state.auth.signedIn = signedIn;
      if (!idTokenValid && state.auth.idToken) {
        state.auth.idToken = "";
      }
      if (!sessionValid && state.auth.sessionToken) {
        state.auth.sessionToken = "";
        state.auth.sessionExpiresAt = "";
      }
      if (!signedIn && hadToken) persistAuthState();
    }
    const email = signedIn ? state.auth?.email || "" : "";
    const text = signedIn ? `Signed in${email ? `: ${email}` : ""}` : "Not signed in";

    if (refs.authBadge) {
      refs.authBadge.textContent = text;
      refs.authBadge.className = `sync-badge ${signedIn ? "synced" : "local"}`;
    }

    if (refs.authStatusText) {
      refs.authStatusText.textContent = AUTH_CONFIG.googleClientId
        ? text
        : "Google sign-in is not configured for this app.";
    }

    if (refs.signOutBtn) {
      refs.signOutBtn.disabled = !signedIn;
    }

    [refs.googleSignInButton, refs.googleSignInBannerButton].filter(Boolean).forEach((container) => { container.hidden = signedIn; });
    // Keep the sign-in banner in sync with auth state.
    renderSignInBanner();
  }

  function showToast(message) {
    refs.toast.textContent = message;
    refs.toast.classList.add("show");

    if (toastTimer) {
      clearTimeout(toastTimer);
    }

    toastTimer = setTimeout(() => {
      refs.toast.classList.remove("show");
    }, 1800);
  }

  function normalizeHabitType(value) {
    return String(value || "").toLowerCase() === HABIT_TYPE_CORNERSTONE
      ? HABIT_TYPE_CORNERSTONE
      : HABIT_TYPE_REGULAR;
  }

  function getHabitTypeRank(type) {
    return normalizeHabitType(type) === HABIT_TYPE_CORNERSTONE ? 0 : 1;
  }

  function buildScheduledDaysFromTarget(targetPerWeek, type, existingDays) {
    const habitType = normalizeHabitType(type);
    if (habitType === HABIT_TYPE_CORNERSTONE) {
      return [...ALL_DAYS];
    }

    const normalizedExisting = normalizeDays(existingDays);
    if (Array.isArray(existingDays) && normalizedExisting.length) {
      return normalizedExisting;
    }

    const target = clampNumber(Number(targetPerWeek || 3), 1, 7);
    const patterns = {
      1: [1],
      2: [1, 4],
      3: [1, 3, 5],
      4: [1, 2, 4, 6],
      5: [1, 2, 3, 5, 6],
      6: [1, 2, 3, 4, 5, 6],
      7: [...ALL_DAYS],
    };
    return patterns[target] ? [...patterns[target]] : [1, 3, 5];
  }

  function isJwtExpired(token, skewSeconds = 0) {
    const payload = decodeJwtPayload(token);
    const exp = Number(payload?.exp || 0);
    if (!Number.isFinite(exp) || exp <= 0) {
      return Boolean(token);
    }
    const now = Math.floor(Date.now() / 1000);
    return exp <= now + Math.max(0, Number(skewSeconds) || 0);
  }

  function isSessionTokenExpiredAt_(expiresAtIso, skewSeconds = 0) {
    if (!expiresAtIso) {
      return true;
    }
    const expMs = Date.parse(expiresAtIso);
    if (!Number.isFinite(expMs)) {
      return true;
    }
    return expMs <= Date.now() + Math.max(0, Number(skewSeconds) || 0) * 1000;
  }

  function hasValidSessionToken_() {
    return (
      Boolean(state.auth && state.auth.sessionToken) &&
      !isSessionTokenExpiredAt_(state.auth.sessionExpiresAt, 60)
    );
  }

  function normalizeDays(days) {
    if (!Array.isArray(days)) {
      return [1, 3, 5];
    }

    const valid = Array.from(
      new Set(
        days
          .map((day) => Number(day))
          .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
      ),
    );

    return valid.length ? valid.sort((a, b) => a - b) : [1, 3, 5];
  }

  function sanitizeHabitName(value) {
    return String(value || "").trim().slice(0, 64);
  }

  function sanitizeHabitIcon(value) {
    const text = String(value || "").trim();
    if (!text) {
      return "✅";
    }
    return text.slice(0, 4);
  }

  function pickHabitColor(seed) {
    const text = String(seed || "");
    if (!text) {
      return HABIT_COLOR_PALETTE[0];
    }

    let hash = 0;
    for (let i = 0; i < text.length; i += 1) {
      hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    }
    return HABIT_COLOR_PALETTE[hash % HABIT_COLOR_PALETTE.length];
  }

  function normalizeHexColor(value) {
    if (typeof value !== "string") {
      return "#2563d2";
    }
    const trimmed = value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
      return trimmed.toLowerCase();
    }
    return "#2563d2";
  }

  function normalizeCloudUrl(value) {
    const text = String(value || "").trim();
    if (!text) {
      return "";
    }

    try {
      return new URL(text).toString();
    } catch (error) {
      return "";
    }
  }

  function normalizeCloudUserId(value) {
    const cleaned = String(value || "")
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 40);
    return cleaned || "default";
  }

  function formatDateReadable(date) {
    return date.toLocaleDateString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  function formatDateWithWeekday(date) {
    return date.toLocaleDateString(undefined, {
      weekday: "short",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  }

  function formatDateCompact(date) {
    return date.toLocaleDateString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  }

  function formatShortDate(date) {
    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  }

  function formatDateTimeReadable(date) {
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function todayKey() {
    return toDateKey(new Date());
  }

  function toDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function fromDateKey(value) {
    const text = String(value || "");
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!match) {
      return null;
    }
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (!Number.isFinite(date.getTime())) {
      return null;
    }
    return date;
  }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function addDays(date, amount) {
    const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    copy.setDate(copy.getDate() + amount);
    return copy;
  }

  function addMonths(date, amount) {
    return new Date(date.getFullYear(), date.getMonth() + amount, 1);
  }

  function minDate(a, b) {
    return a.getTime() <= b.getTime() ? a : b;
  }

  function startOfWeek(date, weekStartsOn) {
    const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const diff = (copy.getDay() - weekStartsOn + 7) % 7;
    copy.setDate(copy.getDate() - diff);
    return copy;
  }

  function startOfMonth(date) {
    return new Date(date.getFullYear(), date.getMonth(), 1);
  }

  function isCompactViewport() {
    return typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches;
  }

  function clampNumber(value, min, max) {
    if (!Number.isFinite(value)) {
      return min;
    }
    return Math.min(max, Math.max(min, value));
  }

  function escapeHtml(value) {
    const map = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return String(value).replace(/[&<>"']/g, (ch) => map[ch]);
  }

  function escapeHtmlAttr(value) {
    return escapeHtml(value);
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function cloneData(value) {
    if (typeof structuredClone === "function") {
      return structuredClone(value);
    }
    return JSON.parse(JSON.stringify(value));
  }

  function generateId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }

  function decodeJwtPayload(token) {
    try {
      const parts = String(token || "").split(".");
      if (parts.length < 2) {
        return null;
      }
      const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
      const json = atob(padded);
      return JSON.parse(json);
    } catch (error) {
      return null;
    }
  }

  function getErrorMessage(error) {
    if (error instanceof Error) {
      return error.message;
    }
    return String(error || "Unknown error");
  }

  // ===========================================================================
  // Exercise module (calories, workouts, body weight)
  // ---------------------------------------------------------------------------
  // Adds three trackers under a top-level "Exercise" tab. Persists to the same
  // state JSON blob as the habits app, so existing Google Sign-In + Google
  // Sheet sync covers it for free. The Telegram reminder logic in Code.gs only
  // counts state.entries (habit completions), so logging meals/workouts/weight
  // does NOT suppress the daily reminder.
  // ===========================================================================

  // (exUi is declared near the top of the IIFE so the initial renderAll() at
  // boot can read it without hitting the const-TDZ.)

  function buildExerciseTemplate() {
    return {
      goals: {
        calories: DEFAULT_GOAL_CALORIES,
        protein: DEFAULT_GOAL_PROTEIN,
      },
      meals: {},
      workouts: {},
      exercises: cloneData(DEFAULT_EXERCISES),
      weights: {},
    };
  }

  function buildCaffeineTemplate() {
    return {
      goalCups: DEFAULT_CAFFEINE_GOAL_CUPS,
      // { dateKey: [ { id, cups, createdAt }, ... ] } — one record per "send",
      // so a day can hold several submissions and each stays individually
      // deletable, the same shape meals/workouts use.
      entries: {},
    };
  }

  function normalizeCaffeineSlice(raw) {
    const template = buildCaffeineTemplate();
    const next = {
      ...template,
      ...(raw && typeof raw === "object" ? raw : {}),
    };

    next.goalCups = clampNumber(
      roundTo(Number(next.goalCups) || DEFAULT_CAFFEINE_GOAL_CUPS, 2),
      1,
      20,
    );

    const cleanEntries = {};
    const rawEntries = next.entries && typeof next.entries === "object" ? next.entries : {};
    Object.keys(rawEntries).forEach((dateKey) => {
      if (!isValidDateKey(dateKey)) return;
      const list = Array.isArray(rawEntries[dateKey]) ? rawEntries[dateKey] : [];
      const cleanList = list
        .map((entry) => {
          if (!entry || typeof entry !== "object") return null;
          const cups = roundTo(Number(entry.cups), 2);
          if (!Number.isFinite(cups) || cups <= 0) return null;
          return {
            id: String(entry.id || `caf_${generateId()}`),
            cups: clampNumber(cups, 0.25, CAFFEINE_MAX_CUPS_PER_DAY),
            createdAt: String(entry.createdAt || new Date().toISOString()),
          };
        })
        .filter(Boolean);
      if (cleanList.length) cleanEntries[dateKey] = cleanList;
    });
    next.entries = cleanEntries;

    return next;
  }

  function normalizeExerciseSlice(raw) {
    const template = buildExerciseTemplate();
    const next = {
      ...template,
      ...(raw && typeof raw === "object" ? raw : {}),
    };

    // Goals
    next.goals = {
      ...template.goals,
      ...(next.goals && typeof next.goals === "object" ? next.goals : {}),
    };
    next.goals.calories = clampNumber(
      Math.round(Number(next.goals.calories) || DEFAULT_GOAL_CALORIES),
      500,
      10000,
    );
    next.goals.protein = clampNumber(
      Math.round(Number(next.goals.protein) || DEFAULT_GOAL_PROTEIN),
      20,
      500,
    );

    // Exercises (custom + builtin)
    const seen = new Set();
    const cleanExercises = [];
    const rawExercises = Array.isArray(next.exercises) ? next.exercises : [];
    rawExercises.forEach((ex) => {
      if (!ex || typeof ex !== "object") return;
      const name = String(ex.name || "").trim();
      if (!name) return;
      const id = String(ex.id || `ex_${generateId()}`).trim() || `ex_${generateId()}`;
      const lowerName = name.toLowerCase();
      if (seen.has(lowerName)) return;
      seen.add(lowerName);
      // Default muscle groups: keep what was persisted if any, otherwise
      // rehydrate built-ins from the constant. Used by the auto-link feature.
      const fromConst = DEFAULT_EXERCISES.find(
        (d) => d.id === id || d.name.toLowerCase() === lowerName,
      );
      const persisted = Array.isArray(ex.defaultMuscleGroups)
        ? ex.defaultMuscleGroups.filter((g) => MUSCLE_GROUPS.includes(g))
        : null;
      const defaultMuscleGroups =
        persisted && persisted.length ? persisted : fromConst ? fromConst.defaultMuscleGroups.slice() : [];
      cleanExercises.push({
        id,
        name: name.slice(0, 80),
        builtin: Boolean(ex.builtin),
        defaultMuscleGroups,
      });
    });
    DEFAULT_EXERCISES.forEach((d) => {
      if (!seen.has(d.name.toLowerCase())) {
        cleanExercises.push({ ...d, defaultMuscleGroups: d.defaultMuscleGroups.slice() });
        seen.add(d.name.toLowerCase());
      }
    });
    next.exercises = cleanExercises;
    const validExerciseIds = new Set(next.exercises.map((e) => e.id));

    // Meals: { dateKey: [meal, meal, ...] }
    const cleanMeals = {};
    const rawMeals = next.meals && typeof next.meals === "object" ? next.meals : {};
    Object.keys(rawMeals).forEach((dateKey) => {
      if (!isValidDateKey(dateKey)) return;
      const list = Array.isArray(rawMeals[dateKey]) ? rawMeals[dateKey] : [];
      const cleanList = list
        .map((m) => normalizeMealEntry(m))
        .filter(Boolean);
      if (cleanList.length) cleanMeals[dateKey] = cleanList;
    });
    next.meals = cleanMeals;

    // Workouts: { dateKey: [workout, workout, ...] }
    const cleanWorkouts = {};
    const rawWorkouts = next.workouts && typeof next.workouts === "object" ? next.workouts : {};
    Object.keys(rawWorkouts).forEach((dateKey) => {
      if (!isValidDateKey(dateKey)) return;
      const list = Array.isArray(rawWorkouts[dateKey]) ? rawWorkouts[dateKey] : [];
      const cleanList = list
        .map((w) => normalizeWorkoutEntry(w, validExerciseIds))
        .filter(Boolean);
      if (cleanList.length) cleanWorkouts[dateKey] = cleanList;
    });
    next.workouts = cleanWorkouts;

    // Weights: { dateKey: { kg, createdAt } } — at most one per day
    const cleanWeights = {};
    const rawWeights = next.weights && typeof next.weights === "object" ? next.weights : {};
    Object.keys(rawWeights).forEach((dateKey) => {
      if (!isValidDateKey(dateKey)) return;
      const entry = rawWeights[dateKey];
      if (!entry || typeof entry !== "object") return;
      const kg = Number(entry.kg);
      if (!Number.isFinite(kg) || kg < 20 || kg > 400) return;
      cleanWeights[dateKey] = {
        kg: roundTo(kg, 1),
        createdAt: String(entry.createdAt || new Date().toISOString()),
      };
    });
    next.weights = cleanWeights;

    return next;
  }

  function normalizeMealEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    const calories = clampNumber(Math.round(Number(raw.calories) || 0), 0, 20000);
    const protein = clampNumber(roundTo(Number(raw.protein) || 0, 1), 0, 1000);
    if (calories === 0 && protein === 0 && !raw.note) return null;
    const mealType = MEAL_TYPES.includes(raw.mealType) ? raw.mealType : "snack";
    return {
      id: String(raw.id || `meal_${generateId()}`),
      mealType,
      calories,
      protein,
      note: String(raw.note || "").trim().slice(0, 200),
      createdAt: String(raw.createdAt || new Date().toISOString()),
    };
  }

  function normalizeWorkoutEntry(raw, validExerciseIds) {
    if (!raw || typeof raw !== "object") return null;
    const weight = clampNumber(roundTo(Number(raw.weight) || 0, 1), 0, 1000);
    const reps = clampNumber(Math.floor(Number(raw.reps) || 0), 0, 100);

    // Muscle groups: prefer the new array; fall back to legacy `type` mapping
    // so workouts logged before this change keep their meaning.
    let muscleGroups;
    if (Array.isArray(raw.muscleGroups)) {
      muscleGroups = raw.muscleGroups
        .map((g) => MUSCLE_GROUP_RENAMES[g] || g)
        .filter((g) => MUSCLE_GROUPS.includes(g));
    } else if (raw.type && LEGACY_TYPE_TO_GROUPS[raw.type]) {
      muscleGroups = LEGACY_TYPE_TO_GROUPS[raw.type].slice();
    } else {
      muscleGroups = [];
    }
    // Dedupe + preserve canonical order from MUSCLE_GROUPS
    const seen = new Set(muscleGroups);
    muscleGroups = MUSCLE_GROUPS.filter((g) => seen.has(g));

    // Accept either a full PR (weight + reps) OR a session-only entry that
    // just records which muscle groups were trained. Reject if neither.
    const hasPR = weight > 0 && reps >= 1;
    if (!hasPR && muscleGroups.length === 0) return null;

    let exerciseId = String(raw.exerciseId || "").trim();
    if (!exerciseId || !validExerciseIds.has(exerciseId)) {
      exerciseId = DEFAULT_EXERCISES[0].id;
    }
    const entry = {
      id: String(raw.id || `wk_${generateId()}`),
      muscleGroups,
      exerciseId,
      weight: hasPR ? weight : 0,
      reps: hasPR ? reps : 0,
      e1rm: hasPR ? roundTo(calcE1rm(weight, reps), 1) : 0,
      createdAt: String(raw.createdAt || new Date().toISOString()),
    };
    // Sessions finished in the Train folder are marked so Train can count them
    // exactly and undo them; the Exercise folder shows them as normal sessions.
    if (typeof raw.trainId === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(raw.trainId)) entry.trainId = raw.trainId;
    return entry;
  }

  // ---------------------------------------------------------------------------
  // 1RM estimation — Epley formula.
  // 1RM = weight × (1 + reps / 30)   for reps > 1
  // 1RM = weight                     for reps = 1
  // Validated against direct 1RM testing in LeSuer et al. (1997) and Reynolds
  // et al. (2006) for rep ranges 1–10. Most accurate at lower reps; flagged
  // beyond MAX_REPS_FOR_E1RM since the rep-weight curve flattens at high reps.
  // ---------------------------------------------------------------------------
  function calcE1rm(weight, reps) {
    const w = Number(weight);
    const r = Math.max(1, Math.floor(Number(reps) || 0));
    if (!Number.isFinite(w) || w <= 0 || r < 1) return 0;
    if (r === 1) return w;
    return w * (1 + r / 30);
  }

  function isValidDateKey(value) {
    const date = fromDateKey(value);
    return typeof value === "string" && Boolean(date) && toDateKey(date) === value;
  }

  function entryDate(value, fallback = todayKey()) {
    const date = value || fallback;
    return isValidDateKey(date) && date <= todayKey() ? date : null;
  }

  function isPlainEnter(event) {
    return event.key === "Enter" && !event.isComposing && event.keyCode !== 229
      && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
  }

  function validateInputs(...inputs) {
    return inputs.filter(Boolean).every((input) => !input.reportValidity || input.reportValidity());
  }

  function roundTo(value, decimals) {
    const factor = Math.pow(10, decimals);
    return Math.round(Number(value) * factor) / factor;
  }

  function dateKeyDaysAgo(daysBack) {
    return toDateKey(addDays(new Date(), -daysBack));
  }

  function lastNDateKeys(n) {
    const arr = [];
    for (let i = n - 1; i >= 0; i -= 1) arr.push(dateKeyDaysAgo(i));
    return arr;
  }

  // ===========================================================================
  // Mutations (each calls persistState() so cloud sync picks them up)
  // ===========================================================================

  function exAddMeal({ mealType, calories, protein, note, dateKey }) {
    const ex = state.exercise;
    const date = entryDate(dateKey);
    if (!date) return null;
    const meal = normalizeMealEntry({
      mealType,
      calories,
      protein,
      note,
      createdAt: new Date().toISOString(),
    });
    if (!meal) return null;
    if (!ex.meals[date]) ex.meals[date] = [];
    ex.meals[date].push(meal);
    persistState();
    return { meal, dateKey: date };
  }

  function exUpdateMeal(dateKey, mealId, patch) {
    const ex = state.exercise;
    const targetDate = entryDate(patch.dateKey, dateKey);
    if (!targetDate) return false;
    const list = ex.meals[dateKey] || [];
    const idx = list.findIndex((m) => m.id === mealId);
    if (idx < 0) return false;
    const old = list[idx];
    const updated = normalizeMealEntry({
      ...old,
      mealType: patch.mealType ?? old.mealType,
      calories: patch.calories ?? old.calories,
      protein: patch.protein ?? old.protein,
      note: patch.note ?? old.note,
    });
    if (!updated) return false;
    if (targetDate !== dateKey) {
      list.splice(idx, 1);
      if (list.length === 0) delete ex.meals[dateKey];
      if (!ex.meals[targetDate]) ex.meals[targetDate] = [];
      ex.meals[targetDate].push(updated);
    } else {
      list[idx] = updated;
    }
    persistState();
    return true;
  }

  function exDeleteMeal(dateKey, mealId) {
    const ex = state.exercise;
    const list = ex.meals[dateKey] || [];
    const idx = list.findIndex((m) => m.id === mealId);
    if (idx < 0) return false;
    list.splice(idx, 1);
    if (list.length === 0) delete ex.meals[dateKey];
    persistState();
    return true;
  }

  function exDeleteExercise(exerciseId) {
    const ex = state.exercise;
    const idx = ex.exercises.findIndex((e) => e.id === exerciseId);
    if (idx < 0) return false;
    if (ex.exercises[idx].builtin) return false;
    ex.exercises.splice(idx, 1);
    persistState();
    return true;
  }

  function countWorkoutsForExercise(exerciseId) {
    let n = 0;
    Object.values(state.exercise.workouts).forEach((list) => {
      list.forEach((w) => {
        if (w.exerciseId === exerciseId) n += 1;
      });
    });
    return n;
  }

  function exAddExercise(name) {
    const ex = state.exercise;
    const trimmed = String(name || "").trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    const existing = ex.exercises.find((e) => e.name.toLowerCase() === lower);
    if (existing) return existing;
    const created = {
      id: `ex_${generateId()}`,
      name: trimmed.slice(0, 80),
      builtin: false,
    };
    ex.exercises.push(created);
    persistState();
    return created;
  }

  function exAddWorkout({ muscleGroups, exerciseId, weight, reps, dateKey }) {
    const ex = state.exercise;
    const date = entryDate(dateKey);
    if (!date) return null;
    const validIds = new Set(ex.exercises.map((e) => e.id));
    const workout = normalizeWorkoutEntry(
      { muscleGroups, exerciseId, weight, reps, createdAt: new Date().toISOString() },
      validIds,
    );
    if (!workout) return null;
    if (!ex.workouts[date]) ex.workouts[date] = [];
    ex.workouts[date].push(workout);
    persistState();
    return { workout, dateKey: date };
  }

  function logTrainWorkout(dateKey, muscleGroups, trainId) {
    const ex = state.exercise;
    const date = entryDate(dateKey);
    const groups = (muscleGroups || []).filter((g) => MUSCLE_GROUPS.includes(g));
    if (!date || !groups.length) return null;
    const validIds = new Set(ex.exercises.map((e) => e.id));
    const workout = normalizeWorkoutEntry(
      { muscleGroups: groups, exerciseId: DEFAULT_EXERCISES[0].id, weight: 0, reps: 0, createdAt: new Date().toISOString(), trainId },
      validIds,
    );
    if (!workout) return null;
    if (!ex.workouts[date]) ex.workouts[date] = [];
    ex.workouts[date].push(workout);
    return workout;
  }

  function removeTrainWorkouts(trainId) {
    const ex = state.exercise;
    Object.keys(ex.workouts).forEach((dateKey) => {
      const kept = (ex.workouts[dateKey] || []).filter((w) => w.trainId !== trainId);
      if (kept.length) ex.workouts[dateKey] = kept;
      else delete ex.workouts[dateKey];
    });
  }

  function exUpdateWorkout(dateKey, workoutId, patch) {
    const ex = state.exercise;
    const targetDate = entryDate(patch.dateKey, dateKey);
    if (!targetDate) return false;
    const list = ex.workouts[dateKey] || [];
    const idx = list.findIndex((w) => w.id === workoutId);
    if (idx < 0) return false;
    const old = list[idx];
    const validIds = new Set(ex.exercises.map((e) => e.id));
    const updated = normalizeWorkoutEntry(
      {
        ...old,
        muscleGroups: patch.muscleGroups ?? old.muscleGroups,
        exerciseId: patch.exerciseId ?? old.exerciseId,
        weight: patch.weight ?? old.weight,
        reps: patch.reps ?? old.reps,
      },
      validIds,
    );
    if (!updated) return false;
    if (targetDate !== dateKey) {
      list.splice(idx, 1);
      if (list.length === 0) delete ex.workouts[dateKey];
      if (!ex.workouts[targetDate]) ex.workouts[targetDate] = [];
      ex.workouts[targetDate].push(updated);
    } else {
      list[idx] = updated;
    }
    persistState();
    return true;
  }

  function exDeleteWorkout(dateKey, workoutId) {
    const ex = state.exercise;
    const list = ex.workouts[dateKey] || [];
    const idx = list.findIndex((w) => w.id === workoutId);
    if (idx < 0) return false;
    list.splice(idx, 1);
    if (list.length === 0) delete ex.workouts[dateKey];
    persistState();
    return true;
  }

  function exAddWeight({ kg, dateKey }) {
    const ex = state.exercise;
    if (!Number.isFinite(Number(kg)) || Number(kg) < 20 || Number(kg) > 400) return null;
    const date = entryDate(dateKey);
    if (!date) return null;
    const value = clampNumber(roundTo(Number(kg) || 0, 1), 20, 400);
    if (!Number.isFinite(value) || value <= 0) return null;
    ex.weights[date] = { kg: value, createdAt: new Date().toISOString() };
    persistState();
    return { kg: value, dateKey: date };
  }

  function exDeleteWeight(dateKey) {
    const ex = state.exercise;
    if (!ex.weights[dateKey]) return false;
    delete ex.weights[dateKey];
    persistState();
    return true;
  }

  // ---------------------------------------------------------------------------
  // Caffeine mutations + derived data
  // ---------------------------------------------------------------------------

  function cafAddEntry({ cups, dateKey }) {
    const caf = state.caffeine;
    const date = entryDate(dateKey);
    if (!date) return null;
    const value = roundTo(Number(cups) || 0, 2);
    if (!Number.isFinite(value) || value < 0.25 || value > CAFFEINE_MAX_CUPS_PER_DAY) return null;
    if (!caf.entries[date]) caf.entries[date] = [];
    caf.entries[date].push({
      id: `caf_${generateId()}`,
      cups: clampNumber(value, 0.25, CAFFEINE_MAX_CUPS_PER_DAY),
      createdAt: new Date().toISOString(),
    });
    persistState();
    return { cups: value, dateKey: date };
  }

  function cafDeleteEntry(dateKey, entryId) {
    const caf = state.caffeine;
    const list = caf.entries[dateKey] || [];
    const idx = list.findIndex((e) => e.id === entryId);
    if (idx < 0) return false;
    list.splice(idx, 1);
    if (list.length === 0) delete caf.entries[dateKey];
    persistState();
    return true;
  }

  function cafSetGoal(cups) {
    const caf = state.caffeine;
    caf.goalCups = clampNumber(roundTo(Number(cups) || DEFAULT_CAFFEINE_GOAL_CUPS, 2), 1, 20);
    persistState();
  }

  function cafDayTotal(dateKey) {
    const list = state.caffeine.entries[dateKey] || [];
    return roundTo(
      list.reduce((sum, e) => sum + e.cups, 0),
      2,
    );
  }

  // Average across every day in the window, including zero days — that's what
  // makes "cups / day" comparable between a heavy week and a quiet one.
  function cafAveragePerDay(days) {
    if (days <= 0) return 0;
    let total = 0;
    for (let i = 0; i < days; i += 1) {
      total += cafDayTotal(dateKeyDaysAgo(i));
    }
    return total / days;
  }

  function cafSelectedDate() {
    const raw = refs.cafDateInput?.value;
    return raw && isValidDateKey(raw) ? raw : todayKey();
  }

  function cafFormatCups(n) {
    const v = Number(n) || 0;
    // Quarter steps land on .25/.5/.75, so two decimals is the most we ever
    // need — trim the noise otherwise.
    return String(roundTo(v, 2)).replace(/\.0+$/, "");
  }

  function exSetGoals(calories, protein) {
    const ex = state.exercise;
    ex.goals.calories = clampNumber(Math.round(Number(calories) || DEFAULT_GOAL_CALORIES), 500, 10000);
    ex.goals.protein = clampNumber(Math.round(Number(protein) || DEFAULT_GOAL_PROTEIN), 20, 500);
    persistState();
  }

  // ===========================================================================
  // Top tab switcher (Habits | Exercise)
  // ===========================================================================

  function setTopTab(tab) {
    const next = state.visibleTopTabs.includes(tab) ? tab : state.visibleTopTabs[0];
    if (state.activeTopTab === next) return;
    state.activeTopTab = next;
    persistState({ skipCloud: true });
    renderTopTabs();
    renderActiveTopTab();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function renderTopTabs() {
    const visible = state.visibleTopTabs;
    const tab = visible.includes(state.activeTopTab) ? state.activeTopTab : visible[0];
    state.activeTopTab = tab;
    refs.topTabButtons.forEach((btn) => {
      const name = btn.dataset.topTab;
      const isActive = name === tab;
      btn.hidden = !visible.includes(name);
      btn.id = `top-tab-${name}`;
      btn.setAttribute("aria-controls", `${name}App`);
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
      btn.tabIndex = isActive ? 0 : -1;
      const pane = byId(`${name}App`);
      if (pane) {
        pane.hidden = !isActive;
        pane.setAttribute("role", "tabpanel");
        pane.setAttribute("aria-labelledby", btn.id);
      }
    });
    refs.folderToggles.forEach((input) => {
      input.checked = visible.includes(input.dataset.folderToggle);
      input.disabled = input.checked && visible.length === 1;
    });
    document.body.classList.toggle("amulet-active", tab === "amulet");
    document.body.classList.toggle("train-active", tab === "train");
    document.querySelector('meta[name="theme-color"]').content = tab === "amulet" || tab === "train" ? "#e8e9ee" : "#151515";
  }

  // ===========================================================================
  // Render orchestration
  // ===========================================================================

  function renderExerciseDashboard() {
    if (!refs.exerciseApp) return;
    renderExSnapshot();
    renderExCaloriesSection();
    renderExWorkoutsSection();
    renderExWeightSection();
  }

  // ---------------------------------------------------------------------------
  // Snapshot
  // ---------------------------------------------------------------------------
  function renderExSnapshot() {
    const ex = state.exercise;
    if (!ex || !refs.exTodayCalories) return;

    if (refs.exSnapshotDateLabel) {
      // "Sun, May 3" — the year is implicit; eyebrow already says "Today".
      refs.exSnapshotDateLabel.textContent = formatDateShort(new Date());
    }

    const today = todayKey();
    const meals = ex.meals[today] || [];
    const totals = sumMeals(meals);
    const goalCal = ex.goals.calories;
    const goalPro = ex.goals.protein;

    refs.exTodayCalories.textContent = formatNumber(totals.calories);
    refs.exTodayCaloriesGoal.textContent = formatNumber(goalCal);
    refs.exTodayCaloriesBar.style.width = `${Math.min(100, (totals.calories / goalCal) * 100)}%`;
    const calMet = totals.calories >= goalCal;
    refs.exTodayCaloriesBar.classList.toggle("goal-met", calMet);
    if (refs.exTodayCaloriesCheck) refs.exTodayCaloriesCheck.hidden = !calMet;
    const calRemain = goalCal - totals.calories;
    refs.exTodayCaloriesRemain.textContent =
      calRemain > 0
        ? `${formatNumber(calRemain)} kcal left`
        : calRemain === 0
          ? "Goal hit"
          : `${formatNumber(Math.abs(calRemain))} kcal over`;

    refs.exTodayProtein.textContent = formatNumber(totals.protein);
    refs.exTodayProteinGoal.textContent = formatNumber(goalPro);
    refs.exTodayProteinBar.style.width = `${Math.min(100, (totals.protein / goalPro) * 100)}%`;
    const proMet = totals.protein >= goalPro;
    refs.exTodayProteinBar.classList.toggle("goal-met", proMet);
    if (refs.exTodayProteinCheck) refs.exTodayProteinCheck.hidden = !proMet;
    const proRemain = goalPro - totals.protein;
    refs.exTodayProteinRemain.textContent =
      proRemain > 0
        ? `${formatNumber(roundTo(proRemain, 1))} g protein left`
        : proRemain === 0
          ? "Goal hit"
          : `${formatNumber(roundTo(Math.abs(proRemain), 1))} g over`;

    // Workouts in the last 7 days (rolling, matches the stats row).
    let weekCount = 0;
    let bestE1rmThisWeek = 0;
    let bestE1rmExercise = "";
    for (let i = 0; i < 7; i += 1) {
      const dKey = dateKeyDaysAgo(i);
      const list = ex.workouts[dKey] || [];
      weekCount += list.length;
      list.forEach((w) => {
        if (w.e1rm > bestE1rmThisWeek) {
          bestE1rmThisWeek = w.e1rm;
          const e = ex.exercises.find((x) => x.id === w.exerciseId);
          bestE1rmExercise = e ? e.name : "";
        }
      });
    }
    refs.exWeekWorkouts.textContent = String(weekCount);
    refs.exWeekWorkoutsSub.textContent = bestE1rmThisWeek
      ? `Top e1RM: ${formatNumber(roundTo(bestE1rmThisWeek, 1))} kg · ${bestE1rmExercise}`
      : weekCount
        ? `${weekCount} session${weekCount === 1 ? "" : "s"}`
        : "No workouts logged";

    // Weight + delta vs ~7 days ago.
    const weightEntries = Object.entries(ex.weights)
      .map(([dKey, v]) => ({ dateKey: dKey, kg: v.kg }))
      .sort((a, b) => (a.dateKey < b.dateKey ? -1 : 1));
    if (weightEntries.length === 0) {
      refs.exCurrentWeight.textContent = "—";
      refs.exWeightDelta.textContent = "No log yet";
    } else {
      const latest = weightEntries[weightEntries.length - 1];
      refs.exCurrentWeight.textContent = formatNumber(latest.kg);
      const cutoff = dateKeyDaysAgo(7);
      const earlier = [...weightEntries]
        .reverse()
        .find((e) => e.dateKey <= cutoff && e.dateKey !== latest.dateKey);
      if (earlier) {
        const delta = roundTo(latest.kg - earlier.kg, 1);
        const sign = delta > 0 ? "+" : "";
        refs.exWeightDelta.textContent = `${sign}${formatNumber(delta)} kg vs ${earlier.dateKey}`;
      } else {
        refs.exWeightDelta.textContent = `Logged ${latest.dateKey}`;
      }
    }
  }

  function sumMeals(meals) {
    let calories = 0;
    let protein = 0;
    meals.forEach((m) => {
      calories += m.calories;
      protein += m.protein;
    });
    return { calories, protein: roundTo(protein, 1) };
  }

  // ---------------------------------------------------------------------------
  // Calories section
  // ---------------------------------------------------------------------------
  function renderExCaloriesSection() {
    syncMealTagButtons();
    setDateInputDefault(refs.exMealDateInput);
    renderExMealsList();
    renderExCaloriesChart();
  }

  function syncMealTagButtons() {
    refs.exMealTagButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mealType === exUi.selectedMealType);
    });
  }

  function refreshCalendarDay() {
    const today = todayKey();
    if (today === renderedCalendarDay) return false;
    if (toDateKey(weekCursor) === renderedCalendarDay) weekCursor = startOfDay(new Date());
    const previous = fromDateKey(renderedCalendarDay);
    if (previous && toDateKey(monthCursor) === toDateKey(startOfMonth(previous))) monthCursor = startOfMonth(new Date());
    renderedCalendarDay = today;
    [refs.exMealDateInput, refs.exWorkoutDateInput, refs.exWeightDateInput, refs.cafDateInput].forEach(setDateInputDefault);
    return true;
  }

  function rememberDateSelection(input) {
    input.dataset.defaultDate = input.value === todayKey() ? todayKey() : "";
  }

  function setDateInputDefault(input) {
    if (!input) return;
    const today = todayKey();
    const previousDefault = input.dataset.defaultDate;
    if (!input.value || (previousDefault && input.value === previousDefault)) {
      input.value = today;
      input.dataset.defaultDate = today;
    }
    input.max = today;
  }

  function renderExMealsList() {
    if (!refs.exMealsList) return;
    const ex = state.exercise;
    const date = refs.exMealDateInput?.value && isValidDateKey(refs.exMealDateInput.value)
      ? refs.exMealDateInput.value
      : todayKey();
    const meals = (ex.meals[date] || []).slice().sort((a, b) => {
      const order = MEAL_TYPES.indexOf(a.mealType) - MEAL_TYPES.indexOf(b.mealType);
      if (order !== 0) return order;
      return a.createdAt < b.createdAt ? -1 : 1;
    });
    const totals = sumMeals(meals);

    if (refs.exMealsListTitle) {
      const isToday = date === todayKey();
      refs.exMealsListTitle.textContent = isToday ? "Today's meals" : `Meals on ${date}`;
    }
    if (refs.exMealsListTotals) {
      refs.exMealsListTotals.textContent = `${formatNumber(totals.calories)} kcal · ${formatNumber(totals.protein)} g protein`;
    }

    if (meals.length === 0) {
      refs.exMealsList.innerHTML =
        '<p class="ex-empty">No meals logged for this day yet. Add one above.</p>';
      return;
    }

    refs.exMealsList.innerHTML = meals
      .map((m) => {
        const color = MEAL_COLORS[m.mealType];
        const icon = MEAL_ICONS[m.mealType];
        const label = MEAL_LABELS[m.mealType];
        const note = m.note ? `<p class="ex-meal-note">${escapeHtml(m.note)}</p>` : "";
        const time = formatTimeOfDay(m.createdAt);
        const labelLine = time
          ? `${label}<span class="ex-meal-time"> · ${time}</span>`
          : label;
        return `
          <button class="ex-meal-row" type="button" data-edit-meal="${escapeHtmlAttr(date)}|${escapeHtmlAttr(m.id)}" style="--meal-color:${color}">
            <span class="ex-meal-icon" aria-hidden="true">${icon}</span>
            <span class="ex-meal-body">
              <span class="ex-meal-label">${labelLine}</span>
              ${note}
            </span>
            <span class="ex-meal-stats">
              <span class="ex-meal-cal">${formatNumber(m.calories)} <span class="ex-meal-unit">kcal</span></span>
              <span class="ex-meal-pro muted">${formatNumber(m.protein)} g protein</span>
            </span>
          </button>
        `;
      })
      .join("");
  }

  function renderExCaloriesChart() {
    if (!refs.exCaloriesChart) return;
    const ex = state.exercise;
    const days = lastNDateKeys(30);
    const goalCal = ex.goals.calories;
    const goalPro = ex.goals.protein;

    const dayData = days.map((dKey) => {
      const list = ex.meals[dKey] || [];
      const stack = { breakfast: 0, lunch: 0, dinner: 0, snack: 0 };
      let protein = 0;
      list.forEach((m) => {
        stack[m.mealType] = (stack[m.mealType] || 0) + m.calories;
        protein += m.protein;
      });
      const total = stack.breakfast + stack.lunch + stack.dinner + stack.snack;
      return { dateKey: dKey, stack, protein, total };
    });

    const maxCal = Math.max(goalCal * 1.1, ...dayData.map((d) => d.total), 100);
    const maxPro = Math.max(goalPro * 1.1, ...dayData.map((d) => d.protein), 50);

    const padT = 14;
    const padR = 36;
    const padB = 28;
    const padL = 38;
    const plotH = 160;
    const barGap = 2;
    const slotW = 14;
    const plotW = days.length * slotW;
    const width = padL + plotW + padR;
    const height = padT + plotH + padB;
    const yCal = (v) => padT + plotH - (v / maxCal) * plotH;
    const yPro = (v) => padT + plotH - (v / maxPro) * plotH;
    const xAt = (i) => padL + i * slotW + slotW / 2;

    const goalLineY = yCal(goalCal);
    const grids = `
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" class="chart-axis"></line>
      <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" class="chart-axis"></line>
      <line x1="${padL}" y1="${goalLineY}" x2="${padL + plotW}" y2="${goalLineY}" class="ex-chart-goalline"></line>
      <text x="${padL - 6}" y="${goalLineY + 3}" class="chart-y-label" text-anchor="end">${formatNumber(goalCal)}</text>
    `;

    const bars = dayData
      .map((d, i) => {
        const x = padL + i * slotW + barGap;
        const w = slotW - barGap * 2;
        let y = padT + plotH;
        const segments = [];
        MEAL_TYPES.forEach((mt) => {
          const v = d.stack[mt];
          if (v <= 0) return;
          const segH = (v / maxCal) * plotH;
          y -= segH;
          segments.push(
            `<rect x="${x}" y="${y}" width="${w}" height="${segH}" fill="${MEAL_COLORS[mt]}" class="ex-bar-seg"><title>${d.dateKey} · ${MEAL_LABELS[mt]}: ${formatNumber(v)} kcal</title></rect>`,
          );
        });
        return segments.join("");
      })
      .join("");

    // Protein line (right Y axis).
    const proteinPoints = dayData.map((d, i) => `${xAt(i)},${yPro(d.protein)}`).join(" ");
    const proteinLine = `<polyline points="${proteinPoints}" class="ex-chart-line ex-chart-line-protein" fill="none"></polyline>`;
    const proteinDots = dayData
      .map(
        (d, i) =>
          `<circle cx="${xAt(i)}" cy="${yPro(d.protein)}" r="2" class="ex-chart-dot ex-chart-dot-protein"><title>${d.dateKey}: ${formatNumber(d.protein)} g protein</title></circle>`,
      )
      .join("");

    // X labels (every 5th day for readability)
    const xLabels = dayData
      .map((d, i) => {
        if (i % 5 !== 0 && i !== days.length - 1) return "";
        const short = d.dateKey.slice(5);
        return `<text x="${xAt(i)}" y="${padT + plotH + 14}" class="chart-x-label" text-anchor="middle">${short}</text>`;
      })
      .join("");

    refs.exCaloriesChart.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" class="ex-chart-svg" role="img" aria-label="30-day calorie and protein chart">
        ${grids}
        ${bars}
        ${proteinLine}
        ${proteinDots}
        ${xLabels}
      </svg>
    `;
  }

  // ---------------------------------------------------------------------------
  // Workouts section
  // ---------------------------------------------------------------------------
  function renderExWorkoutsSection() {
    syncMuscleGroupButtons();
    setDateInputDefault(refs.exWorkoutDateInput);
    populateExerciseSelect(refs.exWorkoutExerciseSelect);
    populateExerciseSelect(refs.exWorkoutEditExercise);
    renderExCustomExerciseList();
    renderExE1rmPreview();
    renderExWorkoutStats();
    renderExWorkoutCalendar();
    renderExWeeklyWorkoutFrequency();
    renderExMuscleFrequency();
    renderExDaysSinceTrained();
    renderExProgressionChart();
    updateAddWorkoutButtonLabel();
  }

  // Switches the primary action label to "+ Add another PR" once at least one
  // lift has been logged for the form's selected date — makes it obvious you
  // can stack multiple PRs on the same session.
  function updateAddWorkoutButtonLabel() {
    if (!refs.exAddWorkoutBtn || !refs.exWorkoutDateInput) return;
    const dKey = refs.exWorkoutDateInput.value || todayKey();
    const count = isValidDateKey(dKey) ? (state.exercise.workouts[dKey] || []).length : 0;
    refs.exAddWorkoutBtn.textContent = count > 0 ? "＋ Add another PR" : "＋ Log workout";
  }

  function syncMuscleGroupButtons() {
    refs.exMuscleGroupButtons.forEach((btn) => {
      const g = btn.dataset.muscleGroup;
      btn.classList.toggle("active", exUi.selectedMuscleGroups.has(g));
      btn.style.setProperty("--type-color", MUSCLE_GROUP_COLORS[g]);
      btn.setAttribute("aria-pressed", exUi.selectedMuscleGroups.has(g) ? "true" : "false");
    });
  }

  function renderExCustomExerciseList() {
    if (!refs.exCustomExerciseList) return;
    const custom = state.exercise.exercises.filter((e) => !e.builtin);
    if (custom.length === 0) {
      refs.exCustomExerciseList.innerHTML = "";
      return;
    }
    refs.exCustomExerciseList.innerHTML = `
      <p class="ex-custom-list-head">Your custom exercises</p>
      ${custom
        .map((e) => {
          const used = countWorkoutsForExercise(e.id);
          const usedNote = used
            ? `<span class="ex-custom-used muted">${used} workout${used === 1 ? "" : "s"}</span>`
            : `<span class="ex-custom-used muted">unused</span>`;
          return `<div class="ex-custom-row">
            <span class="ex-custom-name">${escapeHtml(e.name)}</span>
            ${usedNote}
            <button type="button" class="ex-custom-del" data-delete-exercise="${escapeHtmlAttr(e.id)}" aria-label="Delete ${escapeHtmlAttr(e.name)}">✕</button>
          </div>`;
        })
        .join("")}
    `;
  }

  function populateExerciseSelect(select) {
    if (!select) return;
    const previous = select.value;
    const ex = state.exercise;
    select.innerHTML = ex.exercises
      .map((e) => `<option value="${escapeHtmlAttr(e.id)}">${escapeHtml(e.name)}</option>`)
      .join("");
    if (previous && ex.exercises.some((e) => e.id === previous)) {
      select.value = previous;
    } else if (ex.exercises.length) {
      select.value = ex.exercises[0].id;
    }
  }

  function renderExE1rmPreview() {
    if (!refs.exWorkoutE1rmPreview) return;
    const w = parseLocaleNumber(refs.exWorkoutWeightInput?.value);
    const r = Math.floor(parseLocaleNumber(refs.exWorkoutRepsInput?.value));
    if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(r) || r < 1) {
      refs.exWorkoutE1rmPreview.textContent = "Estimated 1RM appears here as you type.";
      refs.exWorkoutE1rmPreview.classList.add("muted");
      return;
    }
    const e1 = roundTo(calcE1rm(w, r), 1);
    const note = r > MAX_REPS_FOR_E1RM ? " (less accurate above 12 reps)" : "";
    refs.exWorkoutE1rmPreview.textContent = `Estimated 1RM: ${formatNumber(e1)} kg (Epley: ${formatNumber(w)} × ${r})${note}`;
    refs.exWorkoutE1rmPreview.classList.remove("muted");
  }

  function renderExWorkoutStats() {
    const ex = state.exercise;
    // Rolling windows so "Last 30d" is always >= "Last 7d", regardless of where
    // we are in the calendar month (avoids the "5 this week / 3 this month"
    // confusion that calendar-month windows produce early in the month).
    const week7 = countWorkoutsInLastNDays(ex, 7);
    const month30 = countWorkoutsInLastNDays(ex, 30);
    if (refs.exStatWeekCount) refs.exStatWeekCount.textContent = String(week7);
    if (refs.exStatMonthCount) refs.exStatMonthCount.textContent = String(month30);
    if (refs.exStatExerciseCount) refs.exStatExerciseCount.textContent = String(ex.exercises.length);
    setUnitText(refs.exStatWeekCount, week7 === 1 ? "workout" : "workouts");
    setUnitText(refs.exStatMonthCount, month30 === 1 ? "workout" : "workouts");
  }

  function countWorkoutsInLastNDays(ex, n) {
    let count = 0;
    for (let i = 0; i < n; i += 1) {
      const dKey = dateKeyDaysAgo(i);
      count += (ex.workouts[dKey] || []).length;
    }
    return count;
  }

  function setUnitText(valueEl, text) {
    if (!valueEl) return;
    const parent = valueEl.parentElement;
    if (!parent) return;
    const unit = parent.querySelector(".ex-stat-unit");
    if (unit) unit.textContent = text;
  }

  function renderExWorkoutCalendar() {
    if (!refs.exWorkoutCalendar) return;
    const ex = state.exercise;
    // Reverse-chronological so today sits top-left and 30-days-ago is at the
    // bottom — keeps the most relevant info above the fold.
    const days = lastNDateKeys(30).slice().reverse();
    const todayK = todayKey();
    const monthShort = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const cells = days
      .map((dKey, idx) => {
        // In reverse-chrono order we get a new month every time the previous
        // cell's month differs from this one — anchors the calendar to a real
        // calendar boundary regardless of which day-of-month falls there.
        const dayNum = dKey.slice(8);
        const monthIdx = Number(dKey.slice(5, 7)) - 1;
        const prevMonthIdx = idx > 0 ? Number(days[idx - 1].slice(5, 7)) - 1 : -1;
        const showMonthPill = idx === 0 || monthIdx !== prevMonthIdx;
        const monthPill = showMonthPill
          ? `<span class="ex-day-month-pill">${monthShort[monthIdx]}</span>`
          : "";
        const list = ex.workouts[dKey] || [];
        const todayClass = dKey === todayK ? " is-today" : "";
        if (list.length === 0) {
          return `<div class="ex-day-cell empty${todayClass}">${monthPill}<span class="ex-day-num">${dayNum}</span></div>`;
        }
        const best = list.reduce((a, b) => (b.e1rm > a.e1rm ? b : a), list[0]);
        const exercise = ex.exercises.find((e) => e.id === best.exerciseId);
        const exName = exercise ? exercise.name : "";
        // Color the cell with the first selected muscle group's color (falls
        // back to neutral if the workout has none, e.g. legacy "other").
        const groups = best.muscleGroups || [];
        const color = groups.length ? MUSCLE_GROUP_COLORS[groups[0]] : "#5b6173";
        const groupsLabel = groups.length
          ? groups.map((g) => MUSCLE_GROUP_LABELS[g]).join(" · ")
          : "—";
        // If there are multiple lifts on this day, route to a list modal that
        // shows them all. Single-lift days keep going straight to the edit form.
        const extra = list.length - 1;
        const moreBadge = extra > 0
          ? `<span class="ex-day-more-badge" title="${extra} more lift${extra === 1 ? "" : "s"} this day">+${extra}</span>`
          : "";
        const hasPR = best.e1rm > 0;
        const clickAttr = list.length > 1
          ? `data-open-day-workouts="${escapeHtmlAttr(dKey)}"`
          : `data-edit-workout="${escapeHtmlAttr(dKey)}|${escapeHtmlAttr(best.id)}"`;
        return `
          <button class="ex-day-cell filled${todayClass}" type="button" ${clickAttr} style="--type-color:${color}">
            ${monthPill}
            ${moreBadge}
            <span class="ex-day-num">${dayNum}</span>
            <span class="ex-day-type" title="${escapeHtmlAttr(groupsLabel)}">${escapeHtml(groupsLabel)}</span>
            ${hasPR ? `<span class="ex-day-pr">${formatNumber(best.weight)}×${best.reps}</span><span class="ex-day-e1rm">${formatNumber(roundTo(best.e1rm, 0))}kg e1RM</span><span class="ex-day-exname">${escapeHtml(truncate(exName, 14))}</span>` : '<span class="ex-day-pr">Session</span>'}
          </button>
        `;
      })
      .join("");
    refs.exWorkoutCalendar.innerHTML = cells;
  }

  function renderExWeeklyWorkoutFrequency() {
    if (!refs.exWeeklyFreqValue) return;
    const ex = state.exercise;

    // Same adaptive window as the muscle-group frequency counter below: 7-day
    // floor (meaningful numbers from day 1), 28-day cap (ancient history stops
    // diluting the rate), growing with the user's real logging history between.
    const FLOOR = 7;
    const CAP = 28;
    const firstKey = findFirstWorkoutDateKey(ex);
    const today = todayKey();
    const daysSinceFirst = firstKey ? daysBetween(firstKey, today) + 1 : 0;
    const effectiveDays = Math.max(FLOOR, Math.min(CAP, daysSinceFirst || FLOOR));
    const weeks = effectiveDays / 7;

    const days = lastNDateKeys(effectiveDays);

    // "Times worked out" = distinct days with at least one logged workout, so a
    // single gym day with five exercises counts once, not five times.
    let workoutDays = 0;
    days.forEach((dKey) => {
      if ((ex.workouts[dKey] || []).length > 0) workoutDays += 1;
    });

    const perWeek = workoutDays / weeks;
    refs.exWeeklyFreqValue.textContent = perWeek.toFixed(1);

    if (refs.exWeeklyFreqMeta) {
      const windowText = effectiveDays === 28 ? "Last 4 weeks" : `Last ${effectiveDays} days`;
      const sessionText = `${workoutDays} session${workoutDays === 1 ? "" : "s"}`;
      refs.exWeeklyFreqMeta.textContent = `${windowText} · ${sessionText}`;
    }
  }

  function countMuscleSessions(workouts, days) {
    const counts = Object.fromEntries(MUSCLE_GROUPS.map((group) => [group, 0]));
    days.forEach((date) => {
      const trained = new Set((workouts[date] || []).flatMap((workout) => workout.muscleGroups || []));
      trained.forEach((group) => { if (Object.hasOwn(counts, group)) counts[group] += 1; });
    });
    return counts;
  }

  function renderExMuscleFrequency() {
    if (!refs.exMuscleFrequencyList) return;
    const ex = state.exercise;

    // Adaptive window: 7-day floor (so brand-new users see meaningful numbers
    // from day 1), 28-day cap (so ancient history doesn't dilute the rate
    // forever), and in between we grow with the user's actual logging history.
    const FLOOR = 7;
    const CAP = 28;
    const firstKey = findFirstWorkoutDateKey(ex);
    const today = todayKey();
    const daysSinceFirst = firstKey ? daysBetween(firstKey, today) + 1 : 0;
    const effectiveDays = Math.max(FLOOR, Math.min(CAP, daysSinceFirst || FLOOR));
    const weeks = effectiveDays / 7;

    const days = lastNDateKeys(effectiveDays);

    const counts = countMuscleSessions(ex.workouts, days);
    const totalWorkouts = days.reduce((total, date) => total + (ex.workouts[date] || []).length, 0);

    // Subtitle reflects the actual window so the user knows what the rate is
    // based on (e.g. "Last 5 days · sessions / week" while they're new).
    if (refs.exMuscleFrequencyMeta) {
      refs.exMuscleFrequencyMeta.textContent =
        effectiveDays === 28
          ? "Last 4 weeks · sessions / week"
          : `Last ${effectiveDays} days · sessions / week`;
    }

    if (totalWorkouts === 0) {
      refs.exMuscleFrequencyList.innerHTML =
        '<p class="ex-empty">Log a workout to see how often each muscle group gets trained.</p>';
      return;
    }

    // Sort by count desc so neglected groups land at the bottom — easy to spot.
    const rows = MUSCLE_GROUPS
      .map((g) => ({ group: g, count: counts[g], perWeek: counts[g] / weeks }))
      .sort((a, b) => b.count - a.count);

    const maxCount = Math.max(1, ...rows.map((r) => r.count));

    refs.exMuscleFrequencyList.innerHTML = rows
      .map((r) => {
        const color = MUSCLE_GROUP_COLORS[r.group];
        const pct = (r.count / maxCount) * 100;
        const valueClass = r.count === 0 ? "ex-muscle-freq-val zero" : "ex-muscle-freq-val";
        return `
          <div class="ex-muscle-freq-row" style="--row-color:${color}">
            <span class="ex-muscle-freq-name">${MUSCLE_GROUP_LABELS[r.group]}</span>
            <div class="ex-muscle-freq-bar"><div class="ex-muscle-freq-fill" style="width:${pct}%;background:${color}"></div></div>
            <span class="${valueClass}"><strong>${r.perWeek.toFixed(1)}</strong> <span class="muted">/ wk</span></span>
          </div>
        `;
      })
      .join("");
  }

  function renderExDaysSinceTrained() {
    if (!refs.exDaysSinceList) return;
    const ex = state.exercise;
    const today = todayKey();

    // Find most-recent date per group.
    const lastTrained = Object.fromEntries(MUSCLE_GROUPS.map((g) => [g, null]));
    Object.keys(ex.workouts).forEach((dKey) => {
      const list = ex.workouts[dKey] || [];
      list.forEach((w) => {
        (w.muscleGroups || []).forEach((g) => {
          if (!lastTrained.hasOwnProperty(g)) return;
          if (!lastTrained[g] || dKey > lastTrained[g]) lastTrained[g] = dKey;
        });
      });
    });

    const rows = MUSCLE_GROUPS.map((g) => {
      const last = lastTrained[g];
      const days = last ? daysBetween(last, today) : Infinity;
      return { group: g, last, days };
    }).sort((a, b) => b.days - a.days);

    refs.exDaysSinceList.innerHTML = rows
      .map((r) => {
        const color = MUSCLE_GROUP_COLORS[r.group];
        let valueText;
        let valueClass = "ex-muscle-freq-val";
        if (r.last == null) {
          valueText = "Never";
          valueClass += " never";
        } else if (r.days === 0) {
          valueText = "Today";
        } else if (r.days === 1) {
          valueText = "Yesterday";
        } else {
          valueText = `${r.days} days ago`;
        }
        // Bar visualizes "how stale is it" — full bar = never trained, empty
        // bar = trained today.
        const maxDays = Math.max(1, ...rows.filter((x) => x.days !== Infinity).map((x) => x.days), 7);
        const pct = r.last == null ? 100 : Math.min(100, (r.days / maxDays) * 100);
        return `
          <div class="ex-muscle-freq-row" style="--row-color:${color}">
            <span class="ex-muscle-freq-name">${MUSCLE_GROUP_LABELS[r.group]}</span>
            <div class="ex-muscle-freq-bar"><div class="ex-muscle-freq-fill" style="width:${pct}%;background:${color}"></div></div>
            <span class="${valueClass}">${valueText}</span>
          </div>
        `;
      })
      .join("");
  }

  function findFirstWorkoutDateKey(ex) {
    const keys = Object.keys(ex.workouts).filter(
      (k) => Array.isArray(ex.workouts[k]) && ex.workouts[k].length > 0,
    );
    if (keys.length === 0) return null;
    keys.sort();
    return keys[0];
  }

  function renderExProgressionChart() {
    if (!refs.exProgressionChart) return;
    const ex = state.exercise;
    const mode = exUi.progressionMode === "kg" ? "kg" : "percent";

    // Group all workouts by exercise → ordered points. Session-only entries
    // (no weight/reps logged) are skipped — they don't represent a PR, so
    // including them as e1rm=0 would tank the baseline.
    const byExercise = {};
    Object.keys(ex.workouts).forEach((dKey) => {
      (ex.workouts[dKey] || []).forEach((w) => {
        if (!w.e1rm || w.e1rm <= 0) return;
        if (!byExercise[w.exerciseId]) byExercise[w.exerciseId] = [];
        byExercise[w.exerciseId].push({
          dateKey: dKey,
          e1rm: w.e1rm,
          weight: w.weight,
          reps: w.reps,
        });
      });
    });
    const exercisesWithData = ex.exercises.filter(
      (e) => byExercise[e.id] && byExercise[e.id].length > 0,
    );

    if (refs.exProgressionMeta) {
      refs.exProgressionMeta.textContent =
        mode === "percent"
          ? "All exercises · % of your first logged session"
          : "All exercises · estimated 1RM (kg)";
    }

    if (exercisesWithData.length === 0) {
      refs.exProgressionChart.innerHTML =
        '<p class="ex-empty">No workouts logged yet. Log one to start tracking strength.</p>';
      if (refs.exProgressionLegend) refs.exProgressionLegend.innerHTML = "";
      return;
    }

    exercisesWithData.forEach((e) => {
      byExercise[e.id].sort((a, b) => (a.dateKey < b.dateKey ? -1 : 1));
    });

    // Date span from earliest to latest workout (across ALL exercises).
    const allDates = new Set();
    Object.values(byExercise).forEach((pts) => pts.forEach((p) => allDates.add(p.dateKey)));
    const sortedDates = Array.from(allDates).sort();
    const minDate = sortedDates[0];
    const maxDate = sortedDates[sortedDates.length - 1];
    const totalDays = Math.max(1, daysBetween(minDate, maxDate));

    // For percent mode, each exercise's first logged e1RM is its 100% baseline,
    // so every line starts at 100 and exercises with vastly different absolute
    // weights become directly comparable.
    const yValueFor = (p, baseline) =>
      mode === "percent" ? (p.e1rm / baseline) * 100 : p.e1rm;

    const series = exercisesWithData.map((e) => {
      const pts = byExercise[e.id];
      const baseline = pts[0].e1rm || 1;
      return { exercise: e, points: pts, baseline };
    });

    // Y range across all series so lines share a common scale.
    const allValues = [];
    series.forEach((s) => s.points.forEach((p) => allValues.push(yValueFor(p, s.baseline))));
    let minV = Math.min(...allValues);
    let maxV = Math.max(...allValues);
    let yMin;
    let yMax;
    if (mode === "percent") {
      // Always keep the 100% baseline visible, with a minimum ±10% window so a
      // single-entry chart doesn't look weirdly flat or zoomed-in.
      minV = Math.min(minV, 90);
      maxV = Math.max(maxV, 110);
      const span = Math.max(20, maxV - minV);
      yMin = Math.floor((minV - span * 0.1) / 5) * 5;
      yMax = Math.ceil((maxV + span * 0.1) / 5) * 5;
    } else {
      const span = Math.max(2, maxV - minV);
      yMin = Math.floor((minV - span * 0.15) / 5) * 5;
      yMax = Math.ceil((maxV + span * 0.15) / 5) * 5;
    }

    const padT = 16;
    const padR = 14;
    const padB = 28;
    const padL = 44;
    const plotH = 200;
    const plotW = 520;
    const width = padL + plotW + padR;
    const height = padT + plotH + padB;
    const yAt = (v) => padT + plotH - ((v - yMin) / Math.max(1, yMax - yMin)) * plotH;
    const xAt = (dKey) =>
      totalDays === 0
        ? padL + plotW / 2
        : padL + (daysBetween(minDate, dKey) / totalDays) * plotW;

    const ticks = [];
    for (let t = 0; t <= 4; t += 1) ticks.push(yMin + ((yMax - yMin) * t) / 4);
    const yLabelSuffix = mode === "percent" ? "%" : "";
    const grid = ticks
      .map((v) => {
        const y = yAt(v);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" class="chart-grid"></line>
                <text x="${padL - 6}" y="${y + 3}" class="chart-y-label" text-anchor="end">${formatNumber(roundTo(v, 0))}${yLabelSuffix}</text>`;
      })
      .join("");

    // Dashed reference line at 100% so the baseline is unmistakable.
    const baselineLine =
      mode === "percent" && 100 >= yMin && 100 <= yMax
        ? `<line x1="${padL}" y1="${yAt(100)}" x2="${padL + plotW}" y2="${yAt(100)}" class="chart-grid" stroke-dasharray="4 4" stroke="#888" />`
        : "";

    const colorFor = (exId) => {
      const idx = ex.exercises.findIndex((e) => e.id === exId);
      return HABIT_COLOR_PALETTE[idx % HABIT_COLOR_PALETTE.length];
    };

    // One line + dots per exercise.
    const lines = series
      .map((s) => {
        const { exercise: e, points: pts, baseline } = s;
        const color = colorFor(e.id);
        const linePoints = pts.map((p) => `${xAt(p.dateKey)},${yAt(yValueFor(p, baseline))}`).join(" ");
        const linePart =
          pts.length > 1
            ? `<polyline points="${linePoints}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" />`
            : "";
        const dots = pts
          .map((p) => {
            const pct = (p.e1rm / baseline) * 100;
            const tooltip = `${e.name} · ${p.dateKey} · ${formatNumber(p.weight)}×${p.reps} → ${formatNumber(roundTo(p.e1rm, 1))} kg e1RM (${formatNumber(roundTo(pct, 0))}% of baseline)`;
            return `<circle cx="${xAt(p.dateKey)}" cy="${yAt(yValueFor(p, baseline))}" r="3.4" fill="${color}" stroke="#fff" stroke-width="1.4"><title>${escapeHtml(tooltip)}</title></circle>`;
          })
          .join("");
        return linePart + dots;
      })
      .join("");

    // X labels: first date, last date, and a midpoint or two if range is wide.
    const xLabelDates = new Set([minDate, maxDate]);
    if (totalDays > 14) {
      const mid = addDaysToKey(minDate, Math.floor(totalDays / 2));
      xLabelDates.add(mid);
    }
    const xLabels = Array.from(xLabelDates)
      .map(
        (d) =>
          `<text x="${xAt(d)}" y="${padT + plotH + 16}" class="chart-x-label" text-anchor="middle">${d.slice(5)}</text>`,
      )
      .join("");

    refs.exProgressionChart.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" class="ex-chart-svg" role="img" aria-label="Strength progression for all exercises">
        ${grid}
        ${baselineLine}
        <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" class="chart-axis"></line>
        <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" class="chart-axis"></line>
        ${lines}
        ${xLabels}
      </svg>
    `;

    if (refs.exProgressionLegend) {
      refs.exProgressionLegend.innerHTML = exercisesWithData
        .map(
          (e) =>
            `<span class="ex-legend-item"><span class="ex-legend-swatch" style="background:${colorFor(e.id)}"></span>${escapeHtml(e.name)}</span>`,
        )
        .join("");
    }
  }

  function daysBetween(aKey, bKey) {
    const ay = Number(aKey.slice(0, 4));
    const am = Number(aKey.slice(5, 7)) - 1;
    const ad = Number(aKey.slice(8, 10));
    const by = Number(bKey.slice(0, 4));
    const bm = Number(bKey.slice(5, 7)) - 1;
    const bd = Number(bKey.slice(8, 10));
    const a = Date.UTC(ay, am, ad);
    const b = Date.UTC(by, bm, bd);
    return Math.round((b - a) / (24 * 3600 * 1000));
  }

  function addDaysToKey(dKey, n) {
    const y = Number(dKey.slice(0, 4));
    const m = Number(dKey.slice(5, 7)) - 1;
    const d = Number(dKey.slice(8, 10));
    const dt = new Date(Date.UTC(y, m, d + n));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
  }

  // ---------------------------------------------------------------------------
  // Weight section
  // ---------------------------------------------------------------------------
  function renderExWeightSection() {
    setDateInputDefault(refs.exWeightDateInput);
    refs.exWeightRangeButtons?.forEach((btn) => {
      const isActive = String(btn.dataset.weightRange) === String(exUi.weightRangeDays);
      btn.classList.toggle("active", isActive);
    });
    renderExWeightChart();
    renderExWeightHistory();
  }

  function renderExWeightChart() {
    if (!refs.exWeightChart) return;
    const ex = state.exercise;
    const all = Object.entries(ex.weights)
      .map(([dKey, v]) => ({ dateKey: dKey, kg: v.kg }))
      .sort((a, b) => (a.dateKey < b.dateKey ? -1 : 1));

    let points = all;
    if (exUi.weightRangeDays !== "all") {
      const cutoff = dateKeyDaysAgo(Number(exUi.weightRangeDays) - 1);
      points = all.filter((p) => p.dateKey >= cutoff);
    }

    if (points.length === 0) {
      refs.exWeightChart.innerHTML =
        '<p class="ex-empty">No weight logged in this range yet.</p>';
      return;
    }

    const padT = 16;
    const padR = 16;
    const padB = 28;
    const padL = 48;
    const plotH = 180;
    const minPlotW = 300;
    const stepW = Math.max(20, Math.min(60, 600 / Math.max(1, points.length - 1)));
    const plotW = Math.max(minPlotW, (points.length - 1) * stepW || minPlotW);
    const width = padL + plotW + padR;
    const height = padT + plotH + padB;

    const values = points.map((p) => p.kg);
    const minV = Math.min(...values);
    const maxV = Math.max(...values);
    const span = Math.max(1, maxV - minV);
    const yMin = Math.floor((minV - span * 0.2) * 2) / 2;
    const yMax = Math.ceil((maxV + span * 0.2) * 2) / 2;
    const yAt = (v) => padT + plotH - ((v - yMin) / Math.max(0.5, yMax - yMin)) * plotH;
    const xAt = (i) => (points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW);

    const ticks = [];
    for (let t = 0; t <= 4; t += 1) {
      const v = yMin + ((yMax - yMin) * t) / 4;
      ticks.push(v);
    }
    const grid = ticks
      .map((v) => {
        const y = yAt(v);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" class="chart-grid"></line>
                <text x="${padL - 6}" y="${y + 3}" class="chart-y-label" text-anchor="end">${formatNumber(roundTo(v, 1))}</text>`;
      })
      .join("");

    const linePoints = points.map((p, i) => `${xAt(i)},${yAt(p.kg)}`).join(" ");
    const dots = points
      .map(
        (p, i) =>
          `<circle cx="${xAt(i)}" cy="${yAt(p.kg)}" r="3" class="ex-chart-dot ex-chart-dot-weight"><title>${p.dateKey}: ${formatNumber(p.kg)} kg</title></circle>`,
      )
      .join("");

    const labelIndexes = new Set([0, points.length - 1]);
    if (points.length > 4) {
      labelIndexes.add(Math.floor(points.length / 3));
      labelIndexes.add(Math.floor((points.length * 2) / 3));
    }
    const xLabels = points
      .map((p, i) => {
        if (!labelIndexes.has(i)) return "";
        return `<text x="${xAt(i)}" y="${padT + plotH + 16}" class="chart-x-label" text-anchor="middle">${p.dateKey.slice(5)}</text>`;
      })
      .join("");

    refs.exWeightChart.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" class="ex-chart-svg" role="img" aria-label="Body weight trend">
        ${grid}
        <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" class="chart-axis"></line>
        <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" class="chart-axis"></line>
        <polyline points="${linePoints}" class="ex-chart-line ex-chart-line-weight" fill="none"></polyline>
        ${dots}
        ${xLabels}
      </svg>
    `;
  }

  function renderExWeightHistory() {
    if (!refs.exWeightHistory) return;
    const ex = state.exercise;
    const all = Object.entries(ex.weights)
      .map(([dKey, v]) => ({ dateKey: dKey, kg: v.kg }))
      .sort((a, b) => (a.dateKey < b.dateKey ? 1 : -1)) // newest first
      .slice(0, 12);
    if (all.length === 0) {
      refs.exWeightHistory.innerHTML = "";
      return;
    }
    refs.exWeightHistory.innerHTML = all
      .map(
        (p) =>
          `<div class="ex-weight-row">
            <span class="ex-weight-date">${p.dateKey}</span>
            <span class="ex-weight-kg">${formatNumber(p.kg)} <span class="muted">kg</span></span>
            <button class="ex-weight-del" type="button" data-delete-weight="${escapeHtmlAttr(p.dateKey)}" aria-label="Delete">✕</button>
          </div>`,
      )
      .join("");
  }

  // ===========================================================================
  // Caffeine dashboard
  // ===========================================================================

  function renderCaffeineDashboard() {
    if (!refs.caffeineApp) return;
    setDateInputDefault(refs.cafDateInput);
    refs.cafRangeButtons?.forEach((btn) => {
      const isActive = String(btn.dataset.caffeineRange) === String(cafUi.rangeDays);
      btn.classList.toggle("active", isActive);
    });
    renderCafDaySnapshot();
    renderCafPending();
    renderCafStats();
    renderCafCalendar();
    renderCafChart();
    renderCafHistory();
  }

  function renderCafDaySnapshot() {
    const caf = state.caffeine;
    const date = cafSelectedDate();
    const total = cafDayTotal(date);
    const goal = caf.goalCups;

    if (refs.cafSnapshotDateLabel) {
      const d = fromDateKey(date);
      refs.cafSnapshotDateLabel.textContent =
        date === todayKey() ? "Today" : d ? formatDateShort(d) : date;
    }
    if (refs.cafDayCups) refs.cafDayCups.textContent = cafFormatCups(total);
    if (refs.cafGoalCups) refs.cafGoalCups.textContent = cafFormatCups(goal);
    if (refs.cafDayMg) {
      refs.cafDayMg.textContent = `${Math.round(total * CAFFEINE_MG_PER_CUP)} mg caffeine`;
    }
    if (refs.cafDayBar) {
      const pct = goal > 0 ? Math.min(100, (total / goal) * 100) : 0;
      refs.cafDayBar.style.width = `${pct}%`;
      // Over the limit flips the bar red rather than just pinning it at 100%,
      // so a bad day is visible at a glance.
      refs.cafDayBar.classList.toggle("over", total > goal);
    }
    if (refs.cafDayNote) {
      refs.cafDayNote.textContent =
        total > 0
          ? `${cafFormatCups(total)} ${total === 1 ? "cup" : "cups"} logged for this day.`
          : "Nothing logged for this day yet.";
    }
  }

  function renderCafPending() {
    const pending = cafUi.pendingCups;
    if (refs.cafPendingCups) refs.cafPendingCups.textContent = cafFormatCups(pending);
    if (refs.cafPendingMg) {
      refs.cafPendingMg.textContent = `${Math.round(pending * CAFFEINE_MG_PER_CUP)} mg`;
    }
    if (refs.cafSubmitBtn) {
      refs.cafSubmitBtn.disabled = pending <= 0;
      const date = cafSelectedDate();
      refs.cafSubmitBtn.textContent =
        date === todayKey() ? "＋ Add to today" : `＋ Add to ${date.slice(5)}`;
    }
    if (refs.cafClearBtn) refs.cafClearBtn.disabled = pending <= 0;
  }

  function renderCafStats() {
    const goal = state.caffeine.goalCups;
    if (refs.cafStatWeekAvg) {
      refs.cafStatWeekAvg.textContent = formatNumber(roundTo(cafAveragePerDay(7), 1));
    }
    if (refs.cafStatMonthAvg) {
      refs.cafStatMonthAvg.textContent = formatNumber(roundTo(cafAveragePerDay(30), 1));
    }
    if (refs.cafStatOverLimit) {
      let over = 0;
      for (let i = 0; i < 30; i += 1) {
        if (cafDayTotal(dateKeyDaysAgo(i)) > goal) over += 1;
      }
      refs.cafStatOverLimit.textContent = String(over);
    }
  }

  function renderCafCalendar() {
    if (!refs.cafCalendar) return;
    const goal = state.caffeine.goalCups;
    // Reverse-chronological so today sits top-left, matching the workout grid.
    const days = lastNDateKeys(30).slice().reverse();
    const todayK = todayKey();
    const selected = cafSelectedDate();
    const monthShort = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    refs.cafCalendar.innerHTML = days
      .map((dKey, idx) => {
        const dayNum = dKey.slice(8);
        const monthIdx = Number(dKey.slice(5, 7)) - 1;
        const prevMonthIdx = idx > 0 ? Number(days[idx - 1].slice(5, 7)) - 1 : -1;
        const showMonthPill = idx === 0 || monthIdx !== prevMonthIdx;
        const monthPill = showMonthPill
          ? `<span class="ex-day-month-pill">${monthShort[monthIdx]}</span>`
          : "";
        const total = cafDayTotal(dKey);
        const classes = ["ex-day-cell"];
        classes.push(total > 0 ? "filled" : "empty");
        if (dKey === todayK) classes.push("is-today");
        if (dKey === selected) classes.push("is-selected");
        const color = total > goal ? "#b53b4f" : "#6f4429";
        const body =
          total > 0
            ? `<span class="caf-day-cups">${cafFormatCups(total)}</span>
               <span class="caf-day-mg">${Math.round(total * CAFFEINE_MG_PER_CUP)} mg</span>`
            : "";
        // Every cell is tappable: it moves the date picker to that day, which
        // is how you backfill or review an earlier day.
        return `
          <button class="${classes.join(" ")}" type="button" data-caffeine-day="${escapeHtmlAttr(dKey)}" style="--type-color:${color}">
            ${monthPill}
            <span class="ex-day-num">${dayNum}</span>
            ${body}
          </button>
        `;
      })
      .join("");
  }

  function renderCafChart() {
    if (!refs.cafChart) return;
    const caf = state.caffeine;
    const goal = caf.goalCups;
    const logged = Object.keys(caf.entries).filter((k) => (caf.entries[k] || []).length > 0);

    if (logged.length === 0) {
      refs.cafChart.innerHTML = '<p class="ex-empty">Log a coffee to start building your history.</p>';
      return;
    }

    const todayK = todayKey();
    let startKey;
    if (cafUi.rangeDays === "all") {
      startKey = logged.slice().sort()[0];
    } else {
      startKey = dateKeyDaysAgo(Number(cafUi.rangeDays) - 1);
    }
    // Walk every calendar day in the window (not just logged ones) so gaps read
    // as real zero-caffeine days instead of being collapsed away.
    const span = Math.max(1, daysBetween(startKey, todayK) + 1);
    const days = [];
    for (let i = span - 1; i >= 0; i -= 1) {
      days.push(dateKeyDaysAgo(i));
    }

    const values = days.map((d) => cafDayTotal(d));
    if (values.every((v) => v === 0)) {
      refs.cafChart.innerHTML = '<p class="ex-empty">No caffeine logged in this range.</p>';
      return;
    }

    const padT = 14;
    const padR = 12;
    const padB = 26;
    const padL = 34;
    const plotH = 150;
    const plotW = Math.max(300, Math.min(760, days.length * 22));
    const width = padL + plotW + padR;
    const height = padT + plotH + padB;

    const maxV = Math.max(goal, ...values);
    const yMax = Math.max(1, Math.ceil(maxV * 1.15 * 2) / 2);
    const yAt = (v) => padT + plotH - (v / yMax) * plotH;

    const ticks = [0, yMax / 2, yMax];
    const grid = ticks
      .map((v) => {
        const y = yAt(v);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" class="chart-grid"></line>
                <text x="${padL - 6}" y="${y + 3}" class="chart-y-label" text-anchor="end">${cafFormatCups(roundTo(v, 1))}</text>`;
      })
      .join("");

    const slot = plotW / days.length;
    const barW = Math.max(1.5, Math.min(18, slot * 0.68));
    const bars = days
      .map((dKey, i) => {
        const v = values[i];
        if (v <= 0) return "";
        const x = padL + slot * i + (slot - barW) / 2;
        const y = yAt(v);
        const h = Math.max(1, padT + plotH - y);
        const cls = v > goal ? "caf-bar over" : "caf-bar";
        const r = Math.min(2.5, barW / 2);
        return `<rect class="${cls}" x="${x}" y="${y}" width="${barW}" height="${h}" rx="${r}"><title>${dKey}: ${cafFormatCups(v)} cups</title></rect>`;
      })
      .join("");

    const goalY = yAt(goal);
    const goalLine = `<line x1="${padL}" y1="${goalY}" x2="${padL + plotW}" y2="${goalY}" class="caf-goal-line"></line>`;

    const labelIdx = new Set([0, days.length - 1]);
    if (days.length > 4) {
      labelIdx.add(Math.floor(days.length / 3));
      labelIdx.add(Math.floor((days.length * 2) / 3));
    }
    const xLabels = days
      .map((dKey, i) => {
        if (!labelIdx.has(i)) return "";
        const x = padL + slot * i + slot / 2;
        return `<text x="${x}" y="${padT + plotH + 16}" class="chart-x-label" text-anchor="middle">${dKey.slice(5)}</text>`;
      })
      .join("");

    refs.cafChart.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" class="ex-chart-svg" role="img" aria-label="Caffeine per day">
        ${grid}
        <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" class="chart-axis"></line>
        <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" class="chart-axis"></line>
        ${bars}
        ${goalLine}
        ${xLabels}
      </svg>
    `;
  }

  function renderCafHistory() {
    if (!refs.cafHistory) return;
    const caf = state.caffeine;
    const rows = [];
    Object.keys(caf.entries).forEach((dKey) => {
      (caf.entries[dKey] || []).forEach((entry) => {
        rows.push({ dateKey: dKey, ...entry });
      });
    });
    if (rows.length === 0) {
      refs.cafHistory.innerHTML = '<p class="ex-empty">No entries yet.</p>';
      return;
    }
    rows.sort((a, b) => {
      if (a.dateKey !== b.dateKey) return a.dateKey < b.dateKey ? 1 : -1;
      return String(a.createdAt) < String(b.createdAt) ? 1 : -1;
    });

    refs.cafHistory.innerHTML = rows
      .slice(0, 14)
      .map((r) => {
        const time = formatTimeOfDay(r.createdAt);
        const when = time ? `${r.dateKey} · ${time}` : r.dateKey;
        return `<div class="ex-weight-row">
            <span class="ex-weight-date">${escapeHtml(when)}</span>
            <span class="ex-weight-kg">${cafFormatCups(r.cups)} <span class="muted">cups</span></span>
            <button class="ex-weight-del" type="button" data-delete-caffeine="${escapeHtmlAttr(r.dateKey)}|${escapeHtmlAttr(r.id)}" aria-label="Delete">✕</button>
          </div>`;
      })
      .join("");
  }

  // ===========================================================================
  // Event binding
  // ===========================================================================
  function bindExerciseEvents() {
    // Top tab switcher
    refs.topTabButtons.forEach((btn) => {
      btn.addEventListener("click", () => setTopTab(btn.dataset.topTab));
    });

    // Goals modal
    refs.exEditGoalsBtn?.addEventListener("click", () => openExGoalsModal());
    refs.exSaveGoalsBtn?.addEventListener("click", () => {
      if (!validateInputs(refs.exGoalCaloriesInput, refs.exGoalProteinInput)
        || !Number.isFinite(parseLocaleNumber(refs.exGoalCaloriesInput.value))
        || !Number.isFinite(parseLocaleNumber(refs.exGoalProteinInput.value))) {
        showToast("Enter both calorie and protein goals.");
        return;
      }
      exSetGoals(refs.exGoalCaloriesInput.value, refs.exGoalProteinInput.value);
      refs.exGoalsModal.close();
      renderExSnapshot();
      renderExCaloriesChart();
      showToast("Goals updated.");
    });
    refs.exCloseGoalsBtn?.addEventListener("click", () => refs.exGoalsModal.close());

    // -- CALORIES --
    refs.exMealTagButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        exUi.selectedMealType = btn.dataset.mealType;
        syncMealTagButtons();
      });
    });
    refs.exMealDateInput?.addEventListener("change", () => renderExMealsList());
    refs.exAddMealBtn?.addEventListener("click", () => handleAddMeal());
    [refs.exMealCaloriesInput, refs.exMealProteinInput, refs.exMealNoteInput].forEach((input) => {
      input?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handleAddMeal();
        }
      });
    });
    refs.exMealsList?.addEventListener("click", (e) => {
      const row = e.target.closest("[data-edit-meal]");
      if (!row) return;
      const [dKey, mealId] = row.dataset.editMeal.split("|");
      openExMealEditModal(dKey, mealId);
    });
    refs.exSaveMealEditBtn?.addEventListener("click", () => handleSaveMealEdit());
    refs.exDeleteMealBtn?.addEventListener("click", () => handleDeleteMeal());
    refs.exCloseMealEditBtn?.addEventListener("click", () => refs.exMealEditModal.close());
    refs.exMealEditTypeButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        refs.exMealEditTypeButtons.forEach((b) => b.classList.toggle("active", b === btn));
      });
    });

    // -- WORKOUTS --
    refs.exMuscleGroupButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const g = btn.dataset.muscleGroup;
        const wasSelected = exUi.selectedMuscleGroups.has(g);
        if (wasSelected) exUi.selectedMuscleGroups.delete(g);
        else exUi.selectedMuscleGroups.add(g);
        syncMuscleGroupButtons();
        // Auto-link: when a muscle is added, jump the exercise dropdown to its
        // canonical lift. Programmatic .value= does NOT fire 'change', so this
        // does not cascade back into another auto-add.
        if (!wasSelected) {
          const defaultEx = MUSCLE_GROUP_DEFAULT_EXERCISE[g];
          if (
            defaultEx &&
            refs.exWorkoutExerciseSelect &&
            refs.exWorkoutExerciseSelect.value !== defaultEx &&
            state.exercise.exercises.some((e) => e.id === defaultEx)
          ) {
            refs.exWorkoutExerciseSelect.value = defaultEx;
          }
        }
      });
    });
    refs.exWorkoutExerciseSelect?.addEventListener("change", () => {
      // Auto-link the other way: picking an exercise adds its primary muscle
      // group. Only the primary (defaultMuscleGroups[0]) so we don't surprise
      // the user by toggling several buttons at once.
      const exId = refs.exWorkoutExerciseSelect.value;
      const ex = state.exercise.exercises.find((e) => e.id === exId);
      const primary = ex && ex.defaultMuscleGroups && ex.defaultMuscleGroups[0];
      if (primary && !exUi.selectedMuscleGroups.has(primary)) {
        exUi.selectedMuscleGroups.add(primary);
        syncMuscleGroupButtons();
      }
    });
    refs.exWorkoutWeightInput?.addEventListener("input", renderExE1rmPreview);
    refs.exWorkoutRepsInput?.addEventListener("input", renderExE1rmPreview);
    refs.exWorkoutDateInput?.addEventListener("change", updateAddWorkoutButtonLabel);
    refs.exAddWorkoutBtn?.addEventListener("click", () => handleAddWorkout());
    refs.exSaveNewExerciseBtn?.addEventListener("click", () => handleSaveNewExercise());
    refs.exNewExerciseName?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleSaveNewExercise();
      }
    });
    refs.exCustomExerciseList?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-delete-exercise]");
      if (!btn) return;
      handleDeleteCustomExercise(btn.dataset.deleteExercise);
    });
    refs.exWorkoutCalendar?.addEventListener("click", (e) => {
      const dayCell = e.target.closest("[data-open-day-workouts]");
      if (dayCell) {
        openExDayWorkoutsModal(dayCell.dataset.openDayWorkouts);
        return;
      }
      const editCell = e.target.closest("[data-edit-workout]");
      if (editCell) {
        const [dKey, wId] = editCell.dataset.editWorkout.split("|");
        openExWorkoutEditModal(dKey, wId);
      }
    });
    refs.exCloseDayWorkoutsBtn?.addEventListener("click", () => refs.exDayWorkoutsModal.close());
    refs.exAddAnotherLiftBtn?.addEventListener("click", () => handleAddAnotherLift());
    refs.exDayWorkoutsList?.addEventListener("click", (e) => {
      const editBtn = e.target.closest("[data-edit-day-workout]");
      if (editBtn) {
        const [dKey, wId] = editBtn.dataset.editDayWorkout.split("|");
        refs.exDayWorkoutsModal.close();
        openExWorkoutEditModal(dKey, wId);
      }
    });

    refs.exSaveWorkoutEditBtn?.addEventListener("click", () => handleSaveWorkoutEdit());
    refs.exDeleteWorkoutBtn?.addEventListener("click", () => handleDeleteWorkout());
    refs.exCloseWorkoutEditBtn?.addEventListener("click", () => refs.exWorkoutEditModal.close());
    refs.exWorkoutEditGroupButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        btn.classList.toggle("active");
        btn.setAttribute(
          "aria-pressed",
          btn.classList.contains("active") ? "true" : "false",
        );
      });
    });
    [refs.exWorkoutEditWeight, refs.exWorkoutEditReps].forEach((input) => {
      input?.addEventListener("input", () => {
        const w = parseLocaleNumber(refs.exWorkoutEditWeight.value);
        const r = Math.floor(parseLocaleNumber(refs.exWorkoutEditReps.value));
        if (refs.exWorkoutEditE1rm) {
          if (Number.isFinite(w) && w > 0 && Number.isFinite(r) && r >= 1) {
            refs.exWorkoutEditE1rm.textContent = `Estimated 1RM: ${formatNumber(roundTo(calcE1rm(w, r), 1))} kg`;
          } else {
            refs.exWorkoutEditE1rm.textContent = "";
          }
        }
      });
    });

    // -- WEIGHT --
    refs.exAddWeightBtn?.addEventListener("click", () => handleAddWeight());
    refs.exWeightInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleAddWeight();
      }
    });
    refs.exWeightRangeButtons?.forEach((btn) => {
      btn.addEventListener("click", () => {
        const v = btn.dataset.weightRange;
        exUi.weightRangeDays = v === "all" ? "all" : Number(v);
        renderExWeightSection();
      });
    });
    refs.exProgressionModeButtons?.forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.progressionMode === "kg" ? "kg" : "percent";
        if (exUi.progressionMode === mode) return;
        exUi.progressionMode = mode;
        refs.exProgressionModeButtons.forEach((b) => {
          b.classList.toggle("active", b === btn);
          b.setAttribute("aria-pressed", b === btn ? "true" : "false");
        });
        renderExProgressionChart();
      });
    });
    refs.exWeightHistory?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-delete-weight]");
      if (!btn) return;
      const dKey = btn.dataset.deleteWeight;
      if (!dKey) return;
      if (window.confirm(`Delete weight log for ${dKey}?`)) {
        exDeleteWeight(dKey);
        renderExSnapshot();
        renderExWeightSection();
        showToast("Weight log deleted.");
      }
    });
  }

  function bindCaffeineEvents() {
    // Cup buttons build up a pending basket; nothing is saved until "Add to day".
    refs.cafCupButtons?.forEach((btn) => {
      btn.addEventListener("click", () => {
        const amount = Number(btn.dataset.caffeineAdd);
        if (!Number.isFinite(amount) || amount <= 0) return;
        cafUi.pendingCups = roundTo(cafUi.pendingCups + amount, 2);
        renderCafPending();
        // Re-trigger the pop by clearing the class before re-adding it.
        btn.classList.remove("just-added");
        void btn.offsetWidth;
        btn.classList.add("just-added");
      });
      btn.addEventListener("animationend", () => btn.classList.remove("just-added"));
    });

    refs.cafClearBtn?.addEventListener("click", () => {
      cafUi.pendingCups = 0;
      renderCafPending();
    });
    refs.cafSubmitBtn?.addEventListener("click", () => handleCafSubmit());

    refs.cafDateInput?.addEventListener("change", () => {
      renderCafDaySnapshot();
      renderCafPending();
      renderCafCalendar();
    });

    // Tapping any day in the grid moves the date picker there, which is how
    // you backfill or inspect an earlier day.
    refs.cafCalendar?.addEventListener("click", (e) => {
      const cell = e.target.closest("[data-caffeine-day]");
      if (!cell || !refs.cafDateInput) return;
      refs.cafDateInput.value = cell.dataset.caffeineDay;
      rememberDateSelection(refs.cafDateInput);
      renderCafDaySnapshot();
      renderCafPending();
      renderCafCalendar();
    });

    refs.cafRangeButtons?.forEach((btn) => {
      btn.addEventListener("click", () => {
        const v = btn.dataset.caffeineRange;
        cafUi.rangeDays = v === "all" ? "all" : Number(v);
        refs.cafRangeButtons.forEach((b) => b.classList.toggle("active", b === btn));
        renderCafChart();
      });
    });

    refs.cafHistory?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-delete-caffeine]");
      if (!btn) return;
      const [dKey, id] = btn.dataset.deleteCaffeine.split("|");
      if (!dKey || !id) return;
      if (window.confirm(`Delete this caffeine entry from ${dKey}?`)) {
        cafDeleteEntry(dKey, id);
        renderCaffeineDashboard();
        showToast("Entry deleted.");
      }
    });

    refs.cafEditGoalBtn?.addEventListener("click", () => {
      if (!refs.cafGoalModal || !refs.cafGoalInput) return;
      refs.cafGoalInput.value = state.caffeine.goalCups;
      refs.cafGoalModal.showModal();
    });
    refs.cafSaveGoalBtn?.addEventListener("click", () => {
      if (!validateInputs(refs.cafGoalInput) || !Number.isFinite(parseLocaleNumber(refs.cafGoalInput.value))) {
        showToast("Enter a cup limit between 1 and 20.");
        return;
      }
      cafSetGoal(parseLocaleNumber(refs.cafGoalInput.value));
      refs.cafGoalModal.close();
      renderCaffeineDashboard();
      showToast("Daily limit updated.");
    });
    refs.cafCloseGoalBtn?.addEventListener("click", () => refs.cafGoalModal.close());
  }

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------
  function handleCafSubmit() {
    const pending = cafUi.pendingCups;
    if (!Number.isFinite(pending) || pending <= 0) {
      showToast("Tap a cup first.");
      return;
    }
    const result = cafAddEntry({ cups: pending, dateKey: cafSelectedDate() });
    if (!result) {
      showToast("Couldn't log caffeine.");
      return;
    }
    cafUi.pendingCups = 0;
    renderCaffeineDashboard();
    const day = result.dateKey === todayKey() ? "today" : result.dateKey;
    showToast(`${cafFormatCups(result.cups)} cups logged (${day}).`);
  }

  function handleAddMeal() {
    if (!validateInputs(refs.exMealCaloriesInput, refs.exMealProteinInput, refs.exMealDateInput)) return;
    const calories = parseLocaleNumber(refs.exMealCaloriesInput.value);
    const protein = parseLocaleNumber(refs.exMealProteinInput.value);
    if ((!Number.isFinite(calories) || calories <= 0) && (!Number.isFinite(protein) || protein <= 0)) {
      showToast("Add at least calories or protein.");
      return;
    }
    const result = exAddMeal({
      mealType: exUi.selectedMealType,
      calories,
      protein,
      note: refs.exMealNoteInput.value,
      dateKey: refs.exMealDateInput.value,
    });
    if (!result) {
      showToast("Couldn't add meal.");
      return;
    }
    refs.exMealCaloriesInput.value = "";
    refs.exMealProteinInput.value = "";
    refs.exMealNoteInput.value = "";
    renderExSnapshot();
    renderExMealsList();
    renderExCaloriesChart();
    const day = result.dateKey === todayKey() ? "today" : result.dateKey;
    showToast(`Added ${MEAL_LABELS[result.meal.mealType]} (${day}).`);
  }

  function openExMealEditModal(dateKey, mealId) {
    const list = state.exercise.meals[dateKey] || [];
    const meal = list.find((m) => m.id === mealId);
    if (!meal) return;
    exUi.editingMealKey = `${dateKey}|${mealId}`;
    const time = formatTimeOfDay(meal.createdAt);
    refs.exMealEditMeta.textContent = time
      ? `Logged ${dateKey} at ${time}`
      : `Logged ${dateKey}`;
    refs.exMealEditCalories.value = meal.calories;
    refs.exMealEditProtein.value = meal.protein;
    refs.exMealEditDate.value = dateKey;
    refs.exMealEditDate.max = todayKey();
    refs.exMealEditNote.value = meal.note;
    refs.exMealEditTypeButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.editMealType === meal.mealType);
    });
    refs.exMealEditModal.showModal();
  }

  function handleSaveMealEdit() {
    if (!exUi.editingMealKey || !validateInputs(refs.exMealEditCalories, refs.exMealEditProtein, refs.exMealEditDate)) return;
    const [dateKey, mealId] = exUi.editingMealKey.split("|");
    const activeType = refs.exMealEditTypeButtons.find((b) => b.classList.contains("active"));
    const calories = parseLocaleNumber(refs.exMealEditCalories.value);
    const protein = parseLocaleNumber(refs.exMealEditProtein.value);
    if ((!Number.isFinite(calories) || calories <= 0) && (!Number.isFinite(protein) || protein <= 0)) {
      showToast("Add at least calories or protein.");
      return;
    }
    const ok = exUpdateMeal(dateKey, mealId, {
      mealType: activeType?.dataset.editMealType,
      calories: parseLocaleNumber(refs.exMealEditCalories.value),
      protein: parseLocaleNumber(refs.exMealEditProtein.value),
      note: refs.exMealEditNote.value,
      dateKey: refs.exMealEditDate.value,
    });
    if (!ok) {
      showToast("Couldn't update meal. Check the date and values.");
      return;
    }
    refs.exMealEditModal.close();
    exUi.editingMealKey = "";
    renderExSnapshot();
    renderExMealsList();
    renderExCaloriesChart();
    showToast("Meal updated.");
  }

  function handleDeleteMeal() {
    if (!exUi.editingMealKey) return;
    const [dateKey, mealId] = exUi.editingMealKey.split("|");
    if (!window.confirm("Delete this meal?")) return;
    exDeleteMeal(dateKey, mealId);
    refs.exMealEditModal.close();
    exUi.editingMealKey = "";
    renderExSnapshot();
    renderExMealsList();
    renderExCaloriesChart();
    showToast("Meal deleted.");
  }

  function handleSaveNewExercise() {
    const name = refs.exNewExerciseName.value;
    const created = exAddExercise(name);
    if (!created) {
      showToast("Enter a name for the exercise.");
      return;
    }
    refs.exNewExerciseName.value = "";
    populateExerciseSelect(refs.exWorkoutExerciseSelect);
    populateExerciseSelect(refs.exWorkoutEditExercise);
    refs.exWorkoutExerciseSelect.value = created.id;
    renderExCustomExerciseList();
    if (refs.exStatExerciseCount) {
      refs.exStatExerciseCount.textContent = String(state.exercise.exercises.length);
    }
    showToast(`Exercise "${created.name}" saved.`);
  }

  function handleDeleteCustomExercise(exerciseId) {
    const ex = state.exercise.exercises.find((e) => e.id === exerciseId);
    if (!ex || ex.builtin) return;
    const used = countWorkoutsForExercise(exerciseId);
    if (used > 0) {
      window.alert(
        `Can't delete "${ex.name}" — ${used} workout${used === 1 ? "" : "s"} use${used === 1 ? "s" : ""} it. Edit those workouts to use a different exercise first.`,
      );
      return;
    }
    if (!window.confirm(`Delete the exercise "${ex.name}"?`)) return;
    exDeleteExercise(exerciseId);
    populateExerciseSelect(refs.exWorkoutExerciseSelect);
    populateExerciseSelect(refs.exWorkoutEditExercise);
    renderExCustomExerciseList();
    if (refs.exStatExerciseCount) {
      refs.exStatExerciseCount.textContent = String(state.exercise.exercises.length);
    }
    renderExProgressionChart();
    showToast(`Exercise "${ex.name}" deleted.`);
  }

  function handleAddWorkout() {
    if (!validateInputs(refs.exWorkoutWeightInput, refs.exWorkoutRepsInput, refs.exWorkoutDateInput)) return;
    const rawWeight = parseLocaleNumber(refs.exWorkoutWeightInput.value);
    const rawReps = Math.floor(parseLocaleNumber(refs.exWorkoutRepsInput.value));
    const weightProvided = Number.isFinite(rawWeight) && rawWeight > 0;
    const repsProvided = Number.isFinite(rawReps) && rawReps >= 1;
    const hasPR = weightProvided && repsProvided;
    const hasMuscles = exUi.selectedMuscleGroups.size > 0;
    // Asymmetric input (only weight or only reps) is almost always a typo —
    // ask for both, or neither.
    if ((weightProvided || repsProvided) && !hasPR) {
      showToast("Enter both weight and reps, or leave both blank.");
      return;
    }
    // No PR is fine, but we need at least muscle groups so the entry records
    // *something* (the user trained X today, just no PR).
    if (!hasPR && !hasMuscles) {
      showToast("Pick muscle groups or enter weight + reps.");
      return;
    }
    const exerciseId = refs.exWorkoutExerciseSelect.value;
    const result = exAddWorkout({
      muscleGroups: Array.from(exUi.selectedMuscleGroups),
      exerciseId,
      weight: hasPR ? rawWeight : 0,
      reps: hasPR ? rawReps : 0,
      dateKey: refs.exWorkoutDateInput.value,
    });
    if (!result) {
      showToast("Couldn't log workout.");
      return;
    }
    refs.exWorkoutWeightInput.value = "";
    refs.exWorkoutRepsInput.value = "";
    // Reset muscle-group selection after each log so the next one starts fresh.
    exUi.selectedMuscleGroups.clear();
    syncMuscleGroupButtons();
    renderExE1rmPreview();
    renderExSnapshot();
    renderExWorkoutStats();
    renderExWorkoutCalendar();
    renderExWeeklyWorkoutFrequency();
    renderExMuscleFrequency();
    renderExDaysSinceTrained();
    renderExProgressionChart();
    updateAddWorkoutButtonLabel();
    const day = result.dateKey === todayKey() ? "today" : result.dateKey;
    if (hasPR) {
      showToast(`PR logged (${day}) · e1RM ${formatNumber(roundTo(result.workout.e1rm, 1))} kg.`);
    } else {
      const groupsLabel = (result.workout.muscleGroups || [])
        .map((g) => MUSCLE_GROUP_LABELS[g])
        .join(" · ");
      showToast(`Session logged (${day}) · ${groupsLabel}`);
    }
  }

  function openExDayWorkoutsModal(dateKey) {
    const list = (state.exercise.workouts[dateKey] || [])
      .slice()
      .sort((a, b) => b.e1rm - a.e1rm);
    if (!refs.exDayWorkoutsModal || !list.length) return;
    refs.exDayWorkoutsTitle.textContent =
      dateKey === todayKey() ? "Today's lifts" : "Lifts on " + dateKey;
    refs.exDayWorkoutsMeta.textContent = `${list.length} lift${list.length === 1 ? "" : "s"} logged`;
    const ex = state.exercise;
    refs.exDayWorkoutsList.innerHTML = list
      .map((w) => {
        const groups = w.muscleGroups || [];
        const color = groups.length ? MUSCLE_GROUP_COLORS[groups[0]] : "#5b6173";
        const groupsLabel = groups.length
          ? groups.map((g) => MUSCLE_GROUP_LABELS[g]).join(" · ")
          : "—";
        const exercise = ex.exercises.find((e) => e.id === w.exerciseId);
        const exName = exercise ? exercise.name : "(unknown exercise)";
        const hasPR = w.e1rm > 0;
        // For session-only entries the exerciseId was just whatever the
        // auto-link picked, so leading with muscle groups is more truthful.
        const titleText = hasPR ? exName : groupsLabel;
        const subtitleText = hasPR ? groupsLabel : "Session · no PR";
        const statsBlock = hasPR
          ? `<span class="ex-day-workout-stats">
              <span class="ex-day-workout-pr">${formatNumber(w.weight)} × ${w.reps}</span>
              <span class="ex-day-workout-e1rm muted">${formatNumber(roundTo(w.e1rm, 1))} kg e1RM</span>
            </span>`
          : "";
        return `
          <button class="ex-day-workout-row" type="button"
                  data-edit-day-workout="${escapeHtmlAttr(dateKey)}|${escapeHtmlAttr(w.id)}"
                  style="--row-color:${color}">
            <span class="ex-day-workout-main">
              <span class="ex-day-workout-exname">${escapeHtml(titleText)}</span>
              <span class="ex-day-workout-groups muted">${escapeHtml(subtitleText)}</span>
            </span>
            ${statsBlock}
          </button>
        `;
      })
      .join("");
    exUi.dayWorkoutsModalDate = dateKey;
    refs.exDayWorkoutsModal.showModal();
  }

  function handleAddAnotherLift() {
    const dateKey = exUi.dayWorkoutsModalDate;
    refs.exDayWorkoutsModal.close();
    if (dateKey && refs.exWorkoutDateInput) {
      refs.exWorkoutDateInput.value = dateKey;
    }
    // Clear inputs so the user starts fresh.
    if (refs.exWorkoutWeightInput) refs.exWorkoutWeightInput.value = "";
    if (refs.exWorkoutRepsInput) refs.exWorkoutRepsInput.value = "";
    exUi.selectedMuscleGroups.clear();
    syncMuscleGroupButtons();
    renderExE1rmPreview();
    // Scroll the form into view + briefly highlight it so the move is obvious.
    refs.exWorkoutsSection?.scrollIntoView({ behavior: "smooth", block: "start" });
    showToast(
      dateKey === todayKey()
        ? "Add another lift below."
        : `Adding a lift for ${dateKey} — fill the form below.`,
    );
  }

  function openExWorkoutEditModal(dateKey, workoutId) {
    const list = state.exercise.workouts[dateKey] || [];
    const w = list.find((x) => x.id === workoutId);
    if (!w) return;
    exUi.editingWorkoutKey = `${dateKey}|${workoutId}`;
    refs.exWorkoutEditMeta.textContent = `Logged ${dateKey}`;
    populateExerciseSelect(refs.exWorkoutEditExercise);
    refs.exWorkoutEditExercise.value = w.exerciseId;
    // Blank inputs for session-only entries so the user can leave them empty
    // or fill them in to convert the entry into a PR.
    refs.exWorkoutEditWeight.value = w.weight > 0 ? w.weight : "";
    refs.exWorkoutEditReps.value = w.reps > 0 ? w.reps : "";
    refs.exWorkoutEditDate.value = dateKey;
    refs.exWorkoutEditDate.max = todayKey();
    refs.exWorkoutEditE1rm.textContent =
      w.e1rm > 0
        ? `Estimated 1RM: ${formatNumber(roundTo(w.e1rm, 1))} kg`
        : "Session entry — leave blank for no PR.";
    const activeGroups = new Set(w.muscleGroups || []);
    refs.exWorkoutEditGroupButtons.forEach((btn) => {
      const g = btn.dataset.editMuscleGroup;
      btn.style.setProperty("--type-color", MUSCLE_GROUP_COLORS[g]);
      const isActive = activeGroups.has(g);
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
    refs.exWorkoutEditModal.showModal();
  }

  function handleSaveWorkoutEdit() {
    if (!exUi.editingWorkoutKey || !validateInputs(refs.exWorkoutEditWeight, refs.exWorkoutEditReps, refs.exWorkoutEditDate)) return;
    const [dateKey, workoutId] = exUi.editingWorkoutKey.split("|");
    const muscleGroups = refs.exWorkoutEditGroupButtons
      .filter((b) => b.classList.contains("active"))
      .map((b) => b.dataset.editMuscleGroup);
    const rawWeight = parseLocaleNumber(refs.exWorkoutEditWeight.value);
    const rawReps = Math.floor(parseLocaleNumber(refs.exWorkoutEditReps.value));
    const weightProvided = Number.isFinite(rawWeight) && rawWeight > 0;
    const repsProvided = Number.isFinite(rawReps) && rawReps >= 1;
    const hasPR = weightProvided && repsProvided;
    if ((weightProvided || repsProvided) && !hasPR) {
      showToast("Enter both weight and reps, or leave both blank.");
      return;
    }
    if (!hasPR && muscleGroups.length === 0) {
      showToast("Pick muscle groups or enter weight + reps.");
      return;
    }
    const ok = exUpdateWorkout(dateKey, workoutId, {
      muscleGroups,
      exerciseId: refs.exWorkoutEditExercise.value,
      weight: hasPR ? rawWeight : 0,
      reps: hasPR ? rawReps : 0,
      dateKey: refs.exWorkoutEditDate.value,
    });
    if (!ok) {
      showToast("Couldn't update workout.");
      return;
    }
    refs.exWorkoutEditModal.close();
    exUi.editingWorkoutKey = "";
    renderExSnapshot();
    renderExWorkoutStats();
    renderExWorkoutCalendar();
    renderExWeeklyWorkoutFrequency();
    renderExMuscleFrequency();
    renderExDaysSinceTrained();
    renderExProgressionChart();
    updateAddWorkoutButtonLabel();
    showToast("Workout updated.");
  }

  function handleDeleteWorkout() {
    if (!exUi.editingWorkoutKey) return;
    const [dateKey, workoutId] = exUi.editingWorkoutKey.split("|");
    if (!window.confirm("Delete this workout?")) return;
    exDeleteWorkout(dateKey, workoutId);
    refs.exWorkoutEditModal.close();
    exUi.editingWorkoutKey = "";
    renderExSnapshot();
    renderExWorkoutStats();
    renderExWorkoutCalendar();
    renderExWeeklyWorkoutFrequency();
    renderExMuscleFrequency();
    renderExDaysSinceTrained();
    renderExProgressionChart();
    updateAddWorkoutButtonLabel();
    showToast("Workout deleted.");
  }

  function handleAddWeight() {
    if (!validateInputs(refs.exWeightInput, refs.exWeightDateInput)) return;
    const kg = parseLocaleNumber(refs.exWeightInput.value);
    if (!Number.isFinite(kg) || kg < 20 || kg > 400) {
      showToast("Enter a weight between 20 and 400 kg.");
      return;
    }
    const result = exAddWeight({ kg, dateKey: refs.exWeightDateInput.value });
    if (!result) {
      showToast("Couldn't log weight.");
      return;
    }
    refs.exWeightInput.value = "";
    renderExSnapshot();
    renderExWeightSection();
    const day = result.dateKey === todayKey() ? "today" : result.dateKey;
    showToast(`Weight ${formatNumber(result.kg)} kg logged (${day}).`);
  }

  function openExGoalsModal() {
    refs.exGoalCaloriesInput.value = state.exercise.goals.calories;
    refs.exGoalProteinInput.value = state.exercise.goals.protein;
    refs.exGoalsModal.showModal();
  }

  // ---------------------------------------------------------------------------
  // Small formatting helpers
  // ---------------------------------------------------------------------------
  function formatNumber(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return "0";
    if (Math.abs(v) >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 1 });
    return String(roundTo(v, 1)).replace(/\.0$/, "");
  }

  function truncate(str, max) {
    const s = String(str || "");
    return s.length > max ? s.slice(0, max - 1) + "…" : s;
  }

  function formatDateShort(date) {
    return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  }

  function formatTimeOfDay(isoString) {
    if (!isoString) return "";
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  }

  // Accept both "22,5" (Norwegian) and "22.5" (English) decimal styles. Some
  // browsers reject comma in <input type="number"> so we normalize before
  // calling Number().
  function parseLocaleNumber(value) {
    if (value == null) return NaN;
    const s = String(value).trim().replace(",", ".");
    if (s === "") return NaN;
    return Number(s);
  }
})();
