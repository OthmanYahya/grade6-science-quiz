/* ==========================================================================
   SCIENCE FIELD NOTEBOOK · APPLICATION JAVASCRIPT
   Single-page static app for Grade 6 Science exam review.
   No backend, offline capable, localStorage saved, accessible, mobile-first.
   ========================================================================== */

(function () {
  'use strict';

  // --- Constants & Storage Keys ---
  const STORAGE_KEY = 'science_notebook_progress_v3';
  const LEGACY_STORAGE_KEY = 'science_notebook_progress_v2';
  const PRACTICE_SESSION_KEY = 'science_notebook_practice_session_v1';
  const SEC_12_TITLE = 'Classifying Organisms';
  const SEC_13_TITLE = 'Heredity and Inheritance';
  const SEC_21_TITLE = 'The Nervous System';
  const SEC_22_TITLE = 'The Immune System';
  const SEC_23_TITLE = 'The Excretory System';
  const SEC_31_TITLE = 'Atoms, Elements, and Molecules';
  const SEC_32_TITLE = 'The Periodic Table';
  const SEC_33_TITLE = 'Compounds';
  const SECTION_IDS = ['1.2', '1.3', '2.1', '2.2', '2.3', '3.1', '3.2', '3.3'];

  // --- App State ---
  const state = {
    allQuestions: [],
    questionsById: {},
    currentView: 'home', // 'home' | 'practice-setup' | 'practice' | 'mock-setup' | 'mock' | 'mock-results' | 'mistakes'
    userProgress: {
      answered: {},    // qid -> { answered: bool, correct: bool, score: number, status: string, date: number }
      mistakes: [],    // array of qids needing review
      hintsUsed: 0,
      mockHistory: []
    },
    // Practice session state
    practice: {
      questions: [],
      currentIndex: 0,
      sessionAnswers: {}, // qid -> { answered, selected, studentText, revealed, status, hintOpened }
      section: 'all',
      type: 'all',
      level: 'all'
    },
    // Mock exam state
    mock: {
      questions: [],
      currentIndex: 0,
      sessionAnswers: {}, // qid -> { answered, selected, studentText, selfGrade }
      section: 'all',
      count: 20,
      timerDuration: 0, // seconds, 0 = no timer
      secondsRemaining: 0,
      timerInterval: null,
      isSubmitted: false,
      startTime: null,
      endTime: null
    },
    // Filter for mistakes view
    mistakesFilter: 'all'
  };

  // Section preselected when opening practice setup from a home section card
  let pendingPracticeSections = null;

  // --- DOM Elements ---
  const appRoot = document.getElementById('app-root');
  const srAnnouncer = document.getElementById('sr-announcer');
  const topMistakeCount = document.getElementById('top-mistake-count');
  const imageModal = document.getElementById('image-modal');
  const modalImg = document.getElementById('modal-img');
  const modalCaption = document.getElementById('modal-fig-caption');
  const modalCloseBtn = document.getElementById('modal-close-btn');

  // --- Utilities ---
  function announce(message) {
    if (srAnnouncer) {
      srAnnouncer.textContent = '';
      setTimeout(() => { srAnnouncer.textContent = message; }, 50);
    }
  }

  function loadProgress() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) {
        // One-time carry-over from v2. Section 3.1 was replaced, so its old
        // question IDs must be dropped instead of attaching to the new bank.
        const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (legacy) {
          const old = JSON.parse(legacy);
          const answered = {};
          Object.keys(old.answered || {}).forEach((qid) => {
            if (!qid.startsWith('s31_')) answered[qid] = old.answered[qid];
          });
          state.userProgress = {
            answered,
            mistakes: (Array.isArray(old.mistakes) ? old.mistakes : []).filter((qid) => !qid.startsWith('s31_')),
            hintsUsed: typeof old.hintsUsed === 'number' ? old.hintsUsed : 0,
            mockHistory: Array.isArray(old.mockHistory) ? old.mockHistory : []
          };
          saveProgress();
          return;
        }
      }
      if (saved) {
        const parsed = JSON.parse(saved);
        state.userProgress = {
          answered: parsed.answered || {},
          mistakes: Array.isArray(parsed.mistakes) ? parsed.mistakes : [],
          hintsUsed: typeof parsed.hintsUsed === 'number' ? parsed.hintsUsed : 0,
          mockHistory: Array.isArray(parsed.mockHistory) ? parsed.mockHistory : []
        };
      }
    } catch (e) {
      console.warn('Failed to load progress from localStorage:', e);
    }
    updateTopMistakeCount();
  }

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.userProgress));
    } catch (e) {
      console.warn('Failed to save progress to localStorage:', e);
    }
    updateTopMistakeCount();
  }

  // --- Practice Session Snapshot (survives reloads / Safari tab reloads) ---
  function savePracticeSnapshot() {
    if (!state.practice || !Array.isArray(state.practice.questions)) return;
    try {
      sessionStorage.setItem(PRACTICE_SESSION_KEY, JSON.stringify({
        ids: state.practice.questions.map(q => q.id),
        currentIndex: state.practice.currentIndex,
        sessionAnswers: state.practice.sessionAnswers || {},
        sections: state.practice.sections || [],
        section: state.practice.section,
        type: state.practice.type,
        level: state.practice.level,
        isRandom: state.practice.isRandom
      }));
    } catch (e) {
      // Storage unavailable (private mode / restricted file://): restore is best-effort.
    }
  }

  function clearPracticeSnapshot() {
    try {
      sessionStorage.removeItem(PRACTICE_SESSION_KEY);
    } catch (e) {}
  }

  function restorePracticeSnapshot() {
    try {
      const raw = sessionStorage.getItem(PRACTICE_SESSION_KEY);
      if (!raw) return false;
      const snap = JSON.parse(raw);
      if (!snap || !Array.isArray(snap.ids) || snap.ids.length === 0) return false;
      const questions = snap.ids.map(id => state.questionsById[id]).filter(Boolean);
      if (questions.length !== snap.ids.length) {
        clearPracticeSnapshot();
        return false;
      }
      const idx = Math.min(Math.max(parseInt(snap.currentIndex, 10) || 0, 0), questions.length - 1);
      const sections = Array.isArray(snap.sections) ? snap.sections : [];
      state.practice = {
        questions,
        currentIndex: idx,
        sessionAnswers: snap.sessionAnswers && typeof snap.sessionAnswers === 'object' ? snap.sessionAnswers : {},
        sections,
        section: snap.section || (sections.length === 1 ? sections[0] : 'multi'),
        type: snap.type || 'all',
        level: snap.level || 'all',
        count: questions.length,
        isRandom: snap.isRandom !== false
      };
      return true;
    } catch (e) {
      return false;
    }
  }

  function updateTopMistakeCount() {
    if (topMistakeCount) {
      topMistakeCount.textContent = state.userProgress.mistakes.length;
    }
  }

  function addMistake(qid) {
    if (!state.userProgress.mistakes.includes(qid)) {
      state.userProgress.mistakes.push(qid);
      saveProgress();
    }
  }

  function removeMistake(qid) {
    const idx = state.userProgress.mistakes.indexOf(qid);
    if (idx > -1) {
      state.userProgress.mistakes.splice(idx, 1);
      saveProgress();
    }
  }

  // Converts inline markdown (scientific italics, bold, code)
  function renderMarkdown(text) {
    if (!text) return '';
    let out = String(text);
    // Bold: **text**
    out = out.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    // Italic: *text* (used for scientific names e.g. *Panthera tigris*)
    out = out.replace(/\*([^*]+?)\*/g, '<em class="scientific-name">$1</em>');
    // Inline code: `text`
    out = out.replace(/`([^`]+?)`/g, '<code>$1</code>');
    return out;
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Makes a clickable card/div behave like a native button for keyboard users.
  function bindCardActivation(el, handler) {
    if (!el) return;
    el.addEventListener('click', handler);
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        handler(e);
      }
    });
  }

  function shuffle(array) {
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // MCQ answers are a single key string, or an array of keys for select-all questions.
  function selectedKeys(ansState) {
    if (!ansState || !ansState.selected) return [];
    return Array.isArray(ansState.selected) ? ansState.selected : [ansState.selected];
  }

  // Balanced sampling across selected sections (random or sequential)
  function sampleBalanced(pool, sections, count, isRandom = true) {
    if (!count || count === 'all' || count >= pool.length) {
      return isRandom ? shuffle(pool) : [...pool];
    }

    const secList = (Array.isArray(sections) && sections.length > 0)
      ? sections
      : SECTION_IDS;

    const secMap = {};
    secList.forEach(sec => {
      const secPool = pool.filter(q => q.section === sec);
      secMap[sec] = isRandom ? shuffle(secPool) : secPool;
    });

    const chosen = [];
    let added = true;
    while (chosen.length < count && added) {
      added = false;
      for (const sec of secList) {
        if (chosen.length >= count) break;
        if (secMap[sec] && secMap[sec].length > 0) {
          chosen.push(secMap[sec].shift());
          added = true;
        }
      }
    }

    if (chosen.length < count) {
      const chosenIds = new Set(chosen.map(q => q.id));
      const remainingPool = pool.filter(q => !chosenIds.has(q.id));
      const remaining = isRandom ? shuffle(remainingPool) : remainingPool;
      for (const q of remaining) {
        if (chosen.length >= count) break;
        chosen.push(q);
      }
    }

    return isRandom ? shuffle(chosen) : chosen;
  }

  // --- Modal Lightbox ---
  function openImageModal(src, alt, caption) {
    if (!imageModal || !modalImg) return;
    modalImg.src = src;
    modalImg.alt = alt || 'Science figure';
    modalCaption.textContent = caption || alt || 'Figure diagram';
    imageModal.hidden = false;
    modalCloseBtn.focus();
    document.body.style.overflow = 'hidden';
  }

  function closeImageModal() {
    if (!imageModal) return;
    imageModal.hidden = true;
    modalImg.src = '';
    document.body.style.overflow = '';
  }

  if (modalCloseBtn) {
    modalCloseBtn.addEventListener('click', closeImageModal);
  }
  if (imageModal) {
    imageModal.addEventListener('click', (e) => {
      if (e.target === imageModal) closeImageModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && imageModal && !imageModal.hidden) {
      closeImageModal();
    }
  });

  // --- Router / Navigation ---
  function updateRouteHash(hash) {
    // replaceState keeps the URL accurate without adding history entries, so
    // Safari's edge-swipe Back cannot silently drop a student onto the home view.
    try {
      const url = window.location.pathname + window.location.search + (hash ? '#' + hash : '');
      window.history.replaceState(null, '', url);
    } catch (e) {
      // Restricted history (some file:// contexts): keep routing in-memory only.
    }
  }

  function setView(viewName) {
    if (viewName !== 'practice') clearPracticeSnapshot();
    // Leaving an in-progress mock exam must stop its countdown; otherwise the
    // timer keeps ticking and can fire alert()/submitMockExam() from another view.
    if (state.currentView === 'mock' && viewName !== 'mock' && state.mock && state.mock.timerInterval) {
      clearInterval(state.mock.timerInterval);
      state.mock.timerInterval = null;
    }
    state.currentView = viewName;
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Update active top tab
    document.querySelectorAll('.nav-tab').forEach((tab) => {
      const matches = tab.getAttribute('data-view') === viewName ||
        (tab.getAttribute('data-view') === 'practice-setup' && viewName === 'practice') ||
        (tab.getAttribute('data-view') === 'mock-setup' && (viewName === 'mock' || viewName === 'mock-results'));
      tab.classList.toggle('active', matches);
    });

    renderCurrentView();
  }

  function renderCurrentView() {
    switch (state.currentView) {
      case 'home':
        renderHomeView();
        break;
      case 'practice-setup':
        renderPracticeSetupView();
        break;
      case 'practice':
        renderPracticeQuestionView();
        break;
      case 'mock-setup':
        renderMockSetupView();
        break;
      case 'mock':
        renderMockQuestionView();
        break;
      case 'mock-results':
        renderMockResultsView();
        break;
      case 'mistakes':
        renderMistakesView();
        break;
      default:
        renderHomeView();
    }
  }

  // =========================================================================
  // VIEW: HOME / LEDGER INDEX
  // =========================================================================
  function renderHomeView() {
    const totalAnswered = Object.keys(state.userProgress.answered).length;
    let correctCount = 0;
    for (const k in state.userProgress.answered) {
      if (state.userProgress.answered[k].correct) correctCount++;
    }
    const mistakesCount = state.userProgress.mistakes.length;
    const hintsCount = state.userProgress.hintsUsed || 0;

    appRoot.innerHTML = `
      <div class="home-workspace">
        <!-- Section Selection Cards -->
        <section aria-labelledby="sections-heading">
          <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:14px; padding-bottom:8px; border-bottom:1px dashed var(--ink-border);">
            <h2 id="sections-heading" style="font-family:var(--font-serif); font-size:1.15rem; color:var(--ink-secondary); margin:0;">
              Exam Curriculum: ${SECTION_IDS.length} Sections (${state.allQuestions.length} Questions Total)
            </h2>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">
              <span class="specimen-tag sec-12">1.2 Classifying</span>
              <span class="specimen-tag sec-13">1.3 Heredity</span>
              <span class="specimen-tag sec-21">2.1 Nervous</span>
              <span class="specimen-tag sec-22">2.2 Immune</span>
              <span class="specimen-tag sec-23">2.3 Excretory</span>
              <span class="specimen-tag sec-31">3.1 Matter &amp; Atoms</span>
              <span class="specimen-tag sec-32">3.2 Periodic Table</span>
              <span class="specimen-tag sec-33">3.3 Compounds</span>
            </div>
          </div>
          <div class="section-choice-row">
            <!-- Section 1.2 -->
            <div class="section-choice-card section-card-12" id="card-sec-12" tabindex="0" role="button">
              <div>
                <div class="section-card-header">
                  <span class="specimen-tag sec-12">SECTION 1.2</span>
                  <span class="specimen-tag">100 QUESTIONS</span>
                </div>
                <h3 class="section-card-title">${SEC_12_TITLE}</h3>
                <p class="section-card-desc">
                  Classification levels (Kingdom to Species), Scientific Naming (<em>Panthera tigris</em>), Dichotomous Keys, Vascular/Nonvascular Plants, Vertebrates and Invertebrates.
                </p>
              </div>
              <div>
                <div class="section-stats-list">
                  <span>36 MCQ</span> · <span>24 True/False</span> · <span>20 Find Mistake</span> · <span>20 Written</span>
                </div>
                <button type="button" class="btn-action btn-primary" style="margin-top:14px; width:100%;">
                  Practice Section 1.2
                </button>
              </div>
            </div>

            <!-- Section 1.3 -->
            <div class="section-choice-card section-card-13" id="card-sec-13" tabindex="0" role="button">
              <div>
                <div class="section-card-header">
                  <span class="specimen-tag sec-13">SECTION 1.3</span>
                  <span class="specimen-tag">100 QUESTIONS</span>
                </div>
                <h3 class="section-card-title">${SEC_13_TITLE}</h3>
                <p class="section-card-desc">
                  Inherited vs. Acquired Traits, Physical &amp; Behavioral Adaptations, Darwin's Finches, Natural Selection, and Fossils &amp; Extinction.
                </p>
              </div>
              <div>
                <div class="section-stats-list">
                  <span>36 MCQ</span> · <span>24 True/False</span> · <span>20 Find Mistake</span> · <span>20 Written</span>
                </div>
                <button type="button" class="btn-action btn-primary" style="margin-top:14px; width:100%;">
                  Practice Section 1.3
                </button>
              </div>
            </div>

            <!-- Section 2.1 -->
            <div class="section-choice-card section-card-21" id="card-sec-21" tabindex="0" role="button">
              <div>
                <div class="section-card-header">
                  <span class="specimen-tag sec-21">SECTION 2.1</span>
                  <span class="specimen-tag">100 QUESTIONS</span>
                </div>
                <h3 class="section-card-title">${SEC_21_TITLE}</h3>
                <p class="section-card-desc">
                  Central vs. Peripheral Nervous System, Neurons &amp; Nerves (Sensory vs. Motor), Sense Organs (Eyes, Ears, Skin Receptors), Reflexes, and Reaction Time Ruler-Drop.
                </p>
              </div>
              <div>
                <div class="section-stats-list">
                  <span>30 MCQ</span> · <span>20 True/False</span> · <span>15 Find Mistake</span> · <span>35 Written</span>
                </div>
                <button type="button" class="btn-action btn-primary" style="margin-top:14px; width:100%;">
                  Practice Section 2.1
                </button>
              </div>
            </div>

            <!-- Section 2.2 -->
            <div class="section-choice-card section-card-22" id="card-sec-22" tabindex="0" role="button">
              <div>
                <div class="section-card-header">
                  <span class="specimen-tag sec-22">SECTION 2.2</span>
                  <span class="specimen-tag">100 QUESTIONS</span>
                </div>
                <h3 class="section-card-title">${SEC_22_TITLE}</h3>
                <p class="section-card-desc">
                  Pathogens (Bacteria, Viruses, Fungi, Parasites), Natural Barriers (Skin, Respiratory, Digestive), Inflammation &amp; White Blood Cells, Active vs. Passive Immunity, Vaccines, and Hygiene.
                </p>
              </div>
              <div>
                <div class="section-stats-list">
                  <span>30 MCQ</span> · <span>20 True/False</span> · <span>15 Find Mistake</span> · <span>35 Written</span>
                </div>
                <button type="button" class="btn-action btn-primary" style="margin-top:14px; width:100%;">
                  Practice Section 2.2
                </button>
              </div>
            </div>

            <!-- Section 2.3 -->
            <div class="section-choice-card section-card-23" id="card-sec-23" tabindex="0" role="button">
              <div>
                <div class="section-card-header">
                  <span class="specimen-tag sec-23">SECTION 2.3</span>
                  <span class="specimen-tag">100 QUESTIONS</span>
                </div>
                <h3 class="section-card-title">${SEC_23_TITLE}</h3>
                <p class="section-card-desc">
                  Lungs &amp; Exhaled Wastes, Skin &amp; Perspiration (Sweat Glands &amp; Pores), Urinary System (Kidneys, Ureters, Bladder, Urethra), Blood Filtration, Urine Formation &amp; Healthy Organ Habits.
                </p>
              </div>
              <div>
                <div class="section-stats-list">
                  <span>30 MCQ</span> · <span>20 True/False</span> · <span>15 Find Mistake</span> · <span>35 Written</span>
                </div>
                <button type="button" class="btn-action btn-primary" style="margin-top:14px; width:100%;">
                  Practice Section 2.3
                </button>
              </div>
            </div>

            <!-- Section 3.1 -->
            <div class="section-choice-card section-card-31" id="card-sec-31" tabindex="0" role="button">
              <div>
                <div class="section-card-header">
                  <span class="specimen-tag sec-31">SECTION 3.1</span>
                  <span class="specimen-tag">100 QUESTIONS</span>
                </div>
                <h3 class="section-card-title">${SEC_31_TITLE}</h3>
                <p class="section-card-desc">
                  Structure of Matter, Atoms &amp; Electron Cloud Model, Protons, Neutrons, Electrons, Electrical Charges, Ions &amp; Molecules with Chemical Bonds.
                </p>
              </div>
              <div>
                <div class="section-stats-list">
                  <span>40 MCQ</span> · <span>20 True/False</span> · <span>20 Find Mistake</span> · <span>20 Written</span>
                </div>
                <button type="button" class="btn-action btn-primary" style="margin-top:14px; width:100%;">
                  Practice Section 3.1
                </button>
              </div>
            </div>

            <!-- Section 3.2 -->
            <div class="section-choice-card section-card-32" id="card-sec-32" tabindex="0" role="button">
              <div>
                <div class="section-card-header">
                  <span class="specimen-tag sec-32">SECTION 3.2</span>
                  <span class="specimen-tag">100 QUESTIONS</span>
                </div>
                <h3 class="section-card-title">${SEC_32_TITLE}</h3>
                <p class="section-card-desc">
                  Chemical Symbols &amp; Atomic Numbers, Groups &amp; Periods, Metals, Nonmetals &amp; Semimetals, and Periodic Table Patterns.
                </p>
              </div>
              <div>
                <div class="section-stats-list">
                  <span>40 MCQ</span> · <span>20 True/False</span> · <span>20 Find Mistake</span> · <span>20 Written</span>
                </div>
                <button type="button" class="btn-action btn-primary" style="margin-top:14px; width:100%;">
                  Practice Section 3.2
                </button>
              </div>
            </div>

            <!-- Section 3.3 -->
            <div class="section-choice-card section-card-33" id="card-sec-33" tabindex="0" role="button">
              <div>
                <div class="section-card-header">
                  <span class="specimen-tag sec-33">SECTION 3.3</span>
                  <span class="specimen-tag">100 QUESTIONS</span>
                </div>
                <h3 class="section-card-title">${SEC_33_TITLE}</h3>
                <p class="section-card-desc">
                  Elements Combining into Compounds, Chemical Formulas &amp; Subscripts, Atom Ratios, Properties of Compounds, and Breaking Compounds Down.
                </p>
              </div>
              <div>
                <div class="section-stats-list">
                  <span>40 MCQ</span> · <span>20 True/False</span> · <span>20 Find Mistake</span> · <span>20 Written</span>
                </div>
                <button type="button" class="btn-action btn-primary" style="margin-top:14px; width:100%;">
                  Practice Section 3.3
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- Mode Selection Deck -->
        <section aria-labelledby="modes-heading">
          <h2 id="modes-heading" class="sr-only">Study Modes</h2>
          <div class="mode-selection-deck">
            <!-- Practice Mode -->
            <div class="mode-action-card" id="card-mode-practice" tabindex="0" role="button">
              <div>
                <span class="specimen-tag">MODE 1</span>
                <h3 class="mode-card-title">Practice Mode</h3>
                <p class="mode-card-desc">
                  Step-by-step questions with instant feedback, model explanations, free hints, and custom random sets (20, 40, 60, or 100 questions from your chosen sections).
                </p>
              </div>
              <button type="button" class="btn-action btn-secondary" style="width:100%;">
                Configure Practice →
              </button>
            </div>

            <!-- Mock Exam -->
            <div class="mode-action-card" id="card-mode-mock" tabindex="0" role="button">
              <div>
                <span class="specimen-tag">MODE 2</span>
                <h3 class="mode-card-title">Mock Exam</h3>
                <p class="mode-card-desc">
                  Timed or untimed exam test (20, 40, 60, or 100 questions). Hints off, answers scored at the end with a full breakdown.
                </p>
              </div>
              <button type="button" class="btn-action btn-secondary" style="width:100%;">
                Start Mock Exam →
              </button>
            </div>

            <!-- My Mistakes -->
            <div class="mode-action-card" id="card-mode-mistakes" tabindex="0" role="button">
              <div>
                <span class="specimen-tag">MODE 3</span>
                <h3 class="mode-card-title">My Mistakes</h3>
                <p class="mode-card-desc">
                  Targeted retry notebook of every question answered incorrectly or marked "not yet".
                </p>
              </div>
              <button type="button" class="btn-action btn-secondary" style="width:100%;">
                Review Mistakes (${mistakesCount}) →
              </button>
            </div>
          </div>
        </section>

        <!-- Progress Summary Ledger -->
        <section class="progress-ledger" aria-labelledby="ledger-title">
          <div class="ledger-header">
            <span id="ledger-title">STUDENT PROGRESS LEDGER</span>
            <button type="button" id="btn-reset-progress" style="background:none; border:none; font-family:var(--font-body); font-size:0.8rem; color:var(--ink-muted); cursor:pointer; text-decoration:underline;">
              Reset Saved Progress
            </button>
          </div>
          <div class="ledger-grid">
            <div class="ledger-cell">
              <div class="ledger-cell-num">${totalAnswered} / ${state.allQuestions.length}</div>
              <div class="ledger-cell-label">Questions Attempted</div>
            </div>
            <div class="ledger-cell">
              <div class="ledger-cell-num">${correctCount}</div>
              <div class="ledger-cell-label">Questions Mastered</div>
            </div>
            <div class="ledger-cell">
              <div class="ledger-cell-num" style="color:var(--sec-13-accent);">${mistakesCount}</div>
              <div class="ledger-cell-label">Mistakes To Retry</div>
            </div>
            <div class="ledger-cell">
              <div class="ledger-cell-num">${hintsCount}</div>
              <div class="ledger-cell-label">Hints Consulted</div>
            </div>
          </div>
        </section>
      </div>
    `;

    // Event listeners (click + Enter/Space for keyboard users)
    bindCardActivation(document.getElementById('card-sec-12'), () => openPracticeSetup('1.2'));
    bindCardActivation(document.getElementById('card-sec-13'), () => openPracticeSetup('1.3'));
    bindCardActivation(document.getElementById('card-sec-21'), () => openPracticeSetup('2.1'));
    bindCardActivation(document.getElementById('card-sec-22'), () => openPracticeSetup('2.2'));
    bindCardActivation(document.getElementById('card-sec-23'), () => openPracticeSetup('2.3'));
    bindCardActivation(document.getElementById('card-sec-31'), () => openPracticeSetup('3.1'));
    bindCardActivation(document.getElementById('card-sec-32'), () => openPracticeSetup('3.2'));
    bindCardActivation(document.getElementById('card-sec-33'), () => openPracticeSetup('3.3'));
    bindCardActivation(document.getElementById('card-mode-practice'), () => setView('practice-setup'));
    bindCardActivation(document.getElementById('card-mode-mock'), () => setView('mock-setup'));
    bindCardActivation(document.getElementById('card-mode-mistakes'), () => setView('mistakes'));

    const resetBtn = document.getElementById('btn-reset-progress');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (confirm('Are you sure you want to reset all saved practice and mistake records?')) {
          state.userProgress = { answered: {}, mistakes: [], hintsUsed: 0, mockHistory: [] };
          saveProgress();
          renderHomeView();
          announce('Saved progress has been reset.');
        }
      });
    }
  }

  // =========================================================================
  // VIEW: PRACTICE SETUP
  // =========================================================================
  function openPracticeSetup(sec) {
    pendingPracticeSections = sec ? [sec] : null;
    updateRouteHash('practice');
    setView('practice-setup');
  }

  function renderPracticeSetupView() {
    const preselect = pendingPracticeSections;
    pendingPracticeSections = null;
    let selSections = preselect || [...SECTION_IDS]; // all 7 initially selected
    let selCount = preselect ? 'all' : 20; // 20 | 40 | 60 | 100 | 'all'
    let selType = 'all';
    let selLevel = 'all';
    let selOrder = 'random'; // 'random' | 'sequential'

    appRoot.innerHTML = `
      <div class="setup-form-card">
        <span class="specimen-tag">MODE 1 CONFIGURATION</span>
        <h2 class="setup-title" style="margin-top:6px;">Practice Session Setup</h2>
        <p class="setup-desc">
          Choose which sections to include, pick your set length, and test your knowledge with free hints and instant feedback.
        </p>

        <!-- Section Multi-Select Picker -->
        <div class="form-group">
          <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:8px; flex-wrap:wrap; gap:6px;">
            <label class="form-label" style="margin-bottom:0;">1. Choose Sections to Include</label>
            <div style="font-size:0.85rem; display:flex; gap:10px; align-items:center;">
              <button type="button" id="practice-select-all-secs" class="subtle-link-btn">
                Select All
              </button>
              <span style="color:var(--ink-border-dark);">|</span>
              <button type="button" id="practice-clear-all-secs" class="subtle-link-btn">
                Clear
              </button>
            </div>
          </div>
          <p style="font-size:0.85rem; color:var(--ink-secondary); margin-top:0; margin-bottom:10px;">
            Tap sections to toggle them into your practice session:
          </p>
          <div class="option-pill-group" id="practice-group-sec">
            <button type="button" class="pill-option active" data-sec="1.2">
              <span class="pill-check">✓</span> 1.2 Classifying (100)
            </button>
            <button type="button" class="pill-option active" data-sec="1.3">
              <span class="pill-check">✓</span> 1.3 Heredity (100)
            </button>
            <button type="button" class="pill-option active" data-sec="2.1">
              <span class="pill-check">✓</span> 2.1 Nervous System (100)
            </button>
            <button type="button" class="pill-option active" data-sec="2.2">
              <span class="pill-check">✓</span> 2.2 Immune System (100)
            </button>
            <button type="button" class="pill-option active" data-sec="2.3">
              <span class="pill-check">✓</span> 2.3 Excretory System (100)
            </button>
            <button type="button" class="pill-option active" data-sec="3.1">
              <span class="pill-check">✓</span> 3.1 Atoms &amp; Molecules (100)
            </button>
            <button type="button" class="pill-option active" data-sec="3.2">
              <span class="pill-check">✓</span> 3.2 Periodic Table (100)
            </button>
            <button type="button" class="pill-option active" data-sec="3.3">
              <span class="pill-check">✓</span> 3.3 Compounds (100)
            </button>
          </div>
          <div id="practice-sec-error" style="color:var(--feedback-wrong-ink); font-size:0.85rem; margin-top:6px; display:none; font-weight:700;">
            Please select at least one section.
          </div>
        </div>

        <!-- Practice Set Length (Count Picker) -->
        <div class="form-group">
          <label class="form-label">2. Practice Set Length</label>
          <div class="option-pill-group" id="practice-group-count">
            <button type="button" class="pill-option active" data-val="20">20 Questions (Quick)</button>
            <button type="button" class="pill-option" data-val="40">40 Questions (Standard)</button>
            <button type="button" class="pill-option" data-val="60">60 Questions (Comprehensive)</button>
            <button type="button" class="pill-option" data-val="100">100 Questions (Mastery Set)</button>
            <button type="button" class="pill-option" data-val="all">All Matching Questions</button>
          </div>
        </div>

        <!-- Question Type Picker -->
        <div class="form-group">
          <label class="form-label">3. Question Format</label>
          <div class="option-pill-group" id="practice-group-type">
            <button type="button" class="pill-option active" data-val="all">All Formats</button>
            <button type="button" class="pill-option" data-val="MCQ">Multiple Choice</button>
            <button type="button" class="pill-option" data-val="True/False">True / False</button>
            <button type="button" class="pill-option" data-val="Find the Mistake">Find Mistake</button>
            <button type="button" class="pill-option" data-val="Written">Written</button>
          </div>
        </div>

        <!-- Level Picker -->
        <div class="form-group">
          <label class="form-label">4. Difficulty Level</label>
          <div class="option-pill-group" id="practice-group-level">
            <button type="button" class="pill-option active" data-val="all">All Levels</button>
            <button type="button" class="pill-option" data-val="Medium">Medium</button>
            <button type="button" class="pill-option" data-val="Hard">Hard</button>
          </div>
        </div>

        <!-- Question Order -->
        <div class="form-group">
          <label class="form-label">5. Question Order</label>
          <div class="option-pill-group" id="practice-group-order">
            <button type="button" class="pill-option active" data-val="random">Randomized Shuffle (Recommended)</button>
            <button type="button" class="pill-option" data-val="sequential">Sequential (Topic Order)</button>
          </div>
        </div>

        <div style="margin-top:30px; display:flex; gap:12px;">
          <button type="button" id="btn-start-practice" class="btn-action btn-primary" style="flex:1;">
            Begin Practice Session →
          </button>
          <button type="button" id="btn-cancel-setup" class="btn-action btn-secondary">
            Cancel
          </button>
        </div>
      </div>
    `;

    // Multi-select sections handling
    const secButtons = document.querySelectorAll('#practice-group-sec .pill-option');
    const secError = document.getElementById('practice-sec-error');

    function updateSectionPillUI() {
      secButtons.forEach(btn => {
        const sec = btn.getAttribute('data-sec');
        const isSelected = selSections.includes(sec);
        btn.classList.toggle('active', isSelected);
        let check = btn.querySelector('.pill-check');
        if (isSelected) {
          if (!check) {
            check = document.createElement('span');
            check.className = 'pill-check';
            check.textContent = '✓ ';
            btn.prepend(check);
          }
        } else {
          if (check) check.remove();
        }
      });
      if (selSections.length > 0 && secError) {
        secError.style.display = 'none';
      }
    }

    updateSectionPillUI();
    if (selCount === 'all') {
      document.querySelectorAll('#practice-group-count .pill-option').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-val') === 'all');
      });
    }

    secButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        const sec = btn.getAttribute('data-sec');
        const idx = selSections.indexOf(sec);
        if (idx > -1) {
          selSections.splice(idx, 1);
        } else {
          selSections.push(sec);
        }
        updateSectionPillUI();
      });
    });

    document.getElementById('practice-select-all-secs').addEventListener('click', () => {
      selSections = [...SECTION_IDS];
      updateSectionPillUI();
    });

    document.getElementById('practice-clear-all-secs').addEventListener('click', () => {
      selSections = [];
      updateSectionPillUI();
      if (secError) secError.style.display = 'block';
    });

    // Single-select pill groups handling
    function setupSinglePillGroup(groupId, onChange) {
      const group = document.getElementById(groupId);
      if (!group) return;
      group.querySelectorAll('.pill-option').forEach((btn) => {
        btn.addEventListener('click', () => {
          group.querySelectorAll('.pill-option').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          onChange(btn.getAttribute('data-val'));
        });
      });
    }

    setupSinglePillGroup('practice-group-count', val => {
      selCount = val === 'all' ? 'all' : parseInt(val, 10);
    });
    setupSinglePillGroup('practice-group-type', val => { selType = val; });
    setupSinglePillGroup('practice-group-level', val => { selLevel = val; });
    setupSinglePillGroup('practice-group-order', val => { selOrder = val; });

    document.getElementById('btn-cancel-setup').addEventListener('click', () => setView('home'));
    document.getElementById('btn-start-practice').addEventListener('click', () => {
      if (selSections.length === 0) {
        if (secError) secError.style.display = 'block';
        alert('Please select at least one section to include in your practice session.');
        return;
      }
      startPracticeSession(selSections, selType, selLevel, selCount, selOrder === 'random');
    });
  }

  function startPracticeSession(sections, type = 'all', level = 'all', count = 'all', isRandom = true, customQuestions = null) {
    let filtered = [];
    if (customQuestions && Array.isArray(customQuestions)) {
      filtered = customQuestions;
    } else {
      const secList = typeof sections === 'string'
        ? (sections === 'all' ? SECTION_IDS : [sections])
        : (Array.isArray(sections) && sections.length > 0 ? sections : SECTION_IDS);

      filtered = state.allQuestions.filter((q) => {
        if (!secList.includes(q.section)) return false;
        if (type !== 'all' && q.type !== type) return false;
        if (level !== 'all' && q.level !== level) return false;
        return true;
      });
    }

    if (filtered.length === 0) {
      alert('No questions match this filter combination. Try selecting more sections or All Levels.');
      return;
    }

    const secList = typeof sections === 'string'
      ? (sections === 'all' ? SECTION_IDS : [sections])
      : (Array.isArray(sections) && sections.length > 0 ? sections : SECTION_IDS);

    let chosen = [];
    if (customQuestions && Array.isArray(customQuestions)) {
      chosen = customQuestions;
    } else if (count === 'all' || count >= filtered.length) {
      chosen = isRandom ? shuffle(filtered) : filtered;
    } else {
      const targetCount = parseInt(count, 10);
      if (isRandom) {
        chosen = sampleBalanced(filtered, secList, targetCount);
      } else {
        chosen = filtered.slice(0, targetCount);
      }
    }

    state.practice = {
      questions: chosen,
      currentIndex: 0,
      sessionAnswers: {},
      sections: secList,
      section: secList.length === 1 ? secList[0] : 'multi',
      type: type,
      level: level,
      count: chosen.length,
      isRandom: isRandom
    };

    setView('practice');
  }

  // =========================================================================
  // VIEW: PRACTICE QUESTIONS (One at a time, interactive)
  // =========================================================================
  function renderPracticeQuestionView() {
    const qList = state.practice.questions;
    const idx = state.practice.currentIndex;
    const q = qList[idx];

    if (!q) {
      setView('home');
      return;
    }

    // Initialize answer state for this question in this practice session if not exists
    if (!state.practice.sessionAnswers[q.id]) {
      state.practice.sessionAnswers[q.id] = {
        answered: false,
        selected: null,
        studentText: '',
        revealed: false,
        status: null,
        hintOpened: false
      };
    }

    const ansState = state.practice.sessionAnswers[q.id];
    const secTagClass = `sec-${q.section.replace('.', '')}`;
    const isHard = q.level === 'Hard';

    // Save scroll position of the question picker before re-rendering
    const prevNavGrid = document.getElementById('practice-nav-grid');
    const savedNavScrollTop = prevNavGrid ? prevNavGrid.scrollTop : null;

    // Desktop dual column: main card + side question list
    appRoot.innerHTML = `
      <div class="two-column-workspace">
        <!-- Main Column: Question Plate -->
        <div class="field-plate" id="practice-card">
          <!-- Numeral & Specimen Metadata Row -->
          <div class="numeral-row">
            <div class="question-big-num">Q${idx + 1}</div>
            <div class="question-tags-group">
              <span class="specimen-tag ${secTagClass}">SEC ${q.section}</span>
              <span class="specimen-tag">${q.type.toUpperCase()}</span>
              <span class="specimen-tag">${q.lp}</span>
              <span class="specimen-tag ${isHard ? 'level-hard' : ''}">${q.level.toUpperCase()}</span>
              <span class="specimen-tag" style="background:var(--paper-sheet);">ITEM #${q.number}</span>
            </div>
          </div>

          <!-- Question Prompt / Figure / Table -->
          <div class="question-body-section">
            ${renderQuestionCore(q, ansState, 'practice')}
          </div>

          <!-- Inline Taped Field Note (Hint) -->
          <div class="taped-note-container" id="hint-wrapper">
            ${renderHintSection(q, ansState)}
          </div>

          <!-- Answer & Solution Reveal Plate -->
          <div id="solution-area">
            ${renderSolutionArea(q, ansState)}
          </div>
        </div>

        <!-- Side Rail: Progress & Question Navigation (Desktop) -->
        <aside class="journal-side-rail" aria-label="Question Navigation">
          <div class="side-rail-title">
            <span>PRACTICE QUESTIONS</span>
            <span>${idx + 1} / ${qList.length}</span>
          </div>
          <div class="progress-rail-container" style="margin-bottom:14px;">
            <div class="progress-rail">
              <div class="progress-fill" style="width: ${((idx + 1) / qList.length) * 100}%;"></div>
            </div>
          </div>
          <div class="question-nav-grid" id="practice-nav-grid">
            ${qList.map((item, i) => {
              const itemAns = state.practice.sessionAnswers[item.id];
              let statusClass = '';
              if (i === idx) statusClass = 'current';
              else if (itemAns && itemAns.answered) {
                statusClass = itemAns.status === 'wrong' || itemAns.status === 'not_yet' ? 'answered-wrong' : 'answered-correct';
              }
              return `
                <button type="button" class="nav-dot-btn ${statusClass}" data-index="${i}" title="Question ${i + 1} (Bank Sec ${item.section} #${item.number})">
                  ${i + 1}
                </button>
              `;
            }).join('')}
          </div>

          <div style="margin-top:20px; border-top:1px dashed var(--ink-border); padding-top:14px;">
            <button type="button" id="btn-exit-practice" class="btn-action btn-secondary" style="width:100%;">
              ← Finish Session
            </button>
          </div>
        </aside>
      </div>

      <!-- Sticky Bottom Action Bar (Mobile First) -->
      <nav class="bottom-action-bar" aria-label="Question Actions">
        <div class="action-bar-inner">
          <div class="action-bar-left">
            <button type="button" id="btn-prev-q" class="btn-action btn-secondary" ${idx === 0 ? 'disabled' : ''}>
              ← Previous
            </button>
          </div>
          <div class="progress-rail-container" style="text-align:center;">
            <span class="progress-text">${idx + 1} of ${qList.length}</span>
          </div>
          <div class="action-bar-right">
            <button type="button" id="btn-next-q" class="btn-action btn-primary">
              ${idx === qList.length - 1 ? 'Finish →' : 'Next Question →'}
            </button>
          </div>
        </div>
      </nav>
    `;

    // Restore and adjust question picker scroll position
    const newNavGrid = document.getElementById('practice-nav-grid');
    if (newNavGrid) {
      if (savedNavScrollTop !== null) {
        newNavGrid.scrollTop = savedNavScrollTop;
      }
      const currentBtn = newNavGrid.querySelector('.nav-dot-btn.current');
      if (currentBtn) {
        const gridRect = newNavGrid.getBoundingClientRect();
        const btnRect = currentBtn.getBoundingClientRect();
        if (btnRect.top < gridRect.top) {
          newNavGrid.scrollTop -= (gridRect.top - btnRect.top + 8);
        } else if (btnRect.bottom > gridRect.bottom) {
          newNavGrid.scrollTop += (btnRect.bottom - gridRect.bottom + 8);
        }
      }
    }

    // Keep typed answers in state so opening a hint, switching questions, or
    // reloading the tab does not discard the student's draft.
    const practiceMistakeInput = document.getElementById(`mistake-input-${q.id}`);
    if (practiceMistakeInput) {
      practiceMistakeInput.addEventListener('input', (e) => {
        ansState.studentText = e.target.value;
        savePracticeSnapshot();
      });
    }
    const practiceWrittenInput = document.getElementById(`written-input-${q.id}`);
    if (practiceWrittenInput) {
      practiceWrittenInput.addEventListener('input', (e) => {
        ansState.studentText = e.target.value;
        savePracticeSnapshot();
      });
    }

    // Bind question interactions
    bindQuestionInteractions(q, ansState, 'practice');

    // Navigation buttons
    document.getElementById('btn-prev-q').addEventListener('click', () => {
      if (state.practice.currentIndex > 0) {
        state.practice.currentIndex--;
        renderPracticeQuestionView();
      }
    });

    document.getElementById('btn-next-q').addEventListener('click', () => {
      if (state.practice.currentIndex < state.practice.questions.length - 1) {
        state.practice.currentIndex++;
        renderPracticeQuestionView();
      } else {
        alert('You have completed all questions in this practice set!');
        setView('home');
      }
    });

    const exitBtn = document.getElementById('btn-exit-practice');
    if (exitBtn) {
      exitBtn.addEventListener('click', () => setView('home'));
    }

    // Side rail dots
    document.querySelectorAll('#practice-nav-grid .nav-dot-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetIdx = parseInt(btn.getAttribute('data-index'), 10);
        state.practice.currentIndex = targetIdx;
        renderPracticeQuestionView();
      });
    });

    savePracticeSnapshot();
  }

  // --- Core Question Renderer (Figure, Table, Prompt, Options/Inputs) ---
  function renderQuestionCore(q, ansState, mode) {
    let html = '';

    // 1. Archival Figure / Diagram (if question contains an image)
    if (q.image) {
      const imageDims = q.image.width && q.image.height
        ? ` width="${q.image.width}" height="${q.image.height}"`
        : '';
      html += `
        <figure class="archival-figure-frame">
          <div class="archival-figure-interactive" data-src="${q.image.src}" data-alt="${q.image.alt}">
            <img src="${q.image.src}" alt="${q.image.alt}" class="archival-figure-img" loading="lazy" decoding="async"${imageDims}>
            <span class="figure-inspect-hint">Tap to enlarge</span>
          </div>
          <figcaption class="figure-plate-caption">
            Fig. ${q.number} — ${q.image.alt}
          </figcaption>
        </figure>
      `;
    }

    // 2. Specimen Table (if question contains a table)
    if (q.table_html) {
      html += q.table_html;
    }

    // 3. Question Prompt / Statement / Student's Attempt based on type
    if (q.type === 'MCQ') {
      const pickedKeys = selectedKeys(ansState);
      html += `
        <div class="question-prompt-text">
          ${renderMarkdown(q.prompt)}
        </div>
        <div class="mcq-options-list" role="${q.multi ? 'group' : 'radiogroup'}" aria-label="${q.multi ? 'Select all that apply' : 'Multiple choice options'}">
          ${q.options.map((opt) => {
            let stateClass = '';
            let statusBadge = '';
            const isSelected = pickedKeys.includes(opt.key);
            if (mode === 'practice' && ansState.answered) {
              const isCorrectOpt = q.multi ? (q.answerKeys || []).includes(opt.key) : opt.key === q.answer;
              if (isCorrectOpt) {
                stateClass = 'state-correct';
                statusBadge = '<span class="mcq-feedback-status" style="color:var(--feedback-correct-ink);">[✓] Correct</span>';
              } else if (isSelected) {
                stateClass = 'state-wrong';
                statusBadge = '<span class="mcq-feedback-status" style="color:var(--feedback-wrong-ink);">[✗] Incorrect</span>';
              } else {
                stateClass = 'state-dimmed';
              }
            } else if (isSelected) {
              stateClass = 'state-selected'; // active selection in mock or pending multi-select
            }

            return `
              <button type="button" class="mcq-option-btn ${stateClass}" data-key="${opt.key}" ${q.multi ? `aria-pressed="${isSelected}"` : ''}>
                <span class="mcq-key-pill">${opt.key}</span>
                <span class="mcq-text-content">${renderMarkdown(opt.text)}</span>
                ${statusBadge}
              </button>
            `;
          }).join('')}
        </div>
        ${q.multi && mode === 'practice' && !ansState.answered ? `
          <div style="margin-top:14px;">
            <button type="button" id="btn-check-multi" class="btn-action btn-primary" ${pickedKeys.length === 0 ? 'disabled' : ''}>
              Check Selected Answers →
            </button>
          </div>
        ` : ''}
      `;
    } else if (q.type === 'True/False') {
      const isAnswered = mode === 'practice' && ansState.answered;
      let trueClass = '';
      let falseClass = '';
      if (isAnswered) {
        if (q.is_true) {
          trueClass = 'state-correct';
          if (ansState.selected === 'False') falseClass = 'state-wrong';
        } else {
          falseClass = 'state-correct';
          if (ansState.selected === 'True') trueClass = 'state-wrong';
        }
      } else if (mode === 'mock') {
        if (ansState.selected === 'True') trueClass = 'state-selected';
        if (ansState.selected === 'False') falseClass = 'state-selected';
      }

      html += `
        <div class="question-prompt-text" style="font-weight:400; font-family:var(--font-serif); font-size:1.25rem;">
          <span class="prompt-lead-in">Statement to Evaluate:</span>
          "${renderMarkdown(q.statement)}"
        </div>
        <div class="tf-buttons-row">
          <button type="button" class="tf-choice-btn ${trueClass}" data-choice="True">
            <span>TRUE</span>
            ${isAnswered && q.is_true ? '<span style="font-size:0.75rem; color:var(--feedback-correct-ink);">[✓] Correct Answer</span>' : ''}
            ${isAnswered && !q.is_true && ansState.selected === 'True' ? '<span style="font-size:0.75rem; color:var(--feedback-wrong-ink);">[✗] Incorrect</span>' : ''}
          </button>
          <button type="button" class="tf-choice-btn ${falseClass}" data-choice="False">
            <span>FALSE</span>
            ${isAnswered && !q.is_true ? '<span style="font-size:0.75rem; color:var(--feedback-correct-ink);">[✓] Correct Answer</span>' : ''}
            ${isAnswered && q.is_true && ansState.selected === 'False' ? '<span style="font-size:0.75rem; color:var(--feedback-wrong-ink);">[✗] Incorrect</span>' : ''}
          </button>
        </div>
      `;
    } else if (q.type === 'Find the Mistake') {
      html += `
        ${q.student_answer ? `
          <div class="student-attempt-box">
            <div class="student-attempt-header">
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <circle cx="10" cy="10" r="8"/>
                <path d="M10 6v4m0 4h.01"/>
              </svg>
              <span>Student's Work (Contains a Mistake):</span>
            </div>
            <div class="student-attempt-text">
              "${renderMarkdown(q.student_answer)}"
            </div>
          </div>
        ` : ''}

        ${q.question ? `
          <div class="question-prompt-text">
            ${renderMarkdown(q.question)}
          </div>
        ` : ''}

        <div class="student-input-container">
          <label class="form-label" for="mistake-input-${q.id}">Your Correction (Identify the mistake and write what is correct):</label>
          <textarea id="mistake-input-${q.id}" class="student-textarea" placeholder="Type what was wrong and how to fix it...">${escapeHtml(ansState.studentText || '')}</textarea>
        </div>

        ${mode === 'practice' && !ansState.revealed ? `
          <button type="button" id="btn-reveal-mistake" class="btn-action btn-primary" style="margin-top:6px;">
            Check My Correction &amp; Reveal Solution →
          </button>
        ` : ''}
      `;
    } else if (q.type === 'Written') {
      html += `
        <div class="question-prompt-text">
          <span class="prompt-lead-in">Written Question:</span>
          ${renderMarkdown(q.prompt)}
        </div>

        <div class="student-input-container">
          <label class="form-label" for="written-input-${q.id}">Your Written Answer:</label>
          <textarea id="written-input-${q.id}" class="student-textarea" placeholder="Write your full explanation here before checking the model answer...">${escapeHtml(ansState.studentText || '')}</textarea>
        </div>

        ${mode === 'practice' && !ansState.revealed ? `
          <button type="button" id="btn-reveal-written" class="btn-action btn-primary" style="margin-top:6px;">
            Compare with Model Answer →
          </button>
        ` : ''}
      `;
    }

    return html;
  }

  // --- Taped Hint Section ---
  function renderHintSection(q, ansState) {
    if (!q.hint) return '';

    if (!ansState.hintOpened) {
      return `
        <button type="button" class="hint-trigger-btn" id="btn-open-hint">
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M7 10h6m-3-3v6"/>
            <rect x="3" y="3" width="14" height="14" rx="2"/>
          </svg>
          <span>Consult Field Note (Hint)</span>
        </button>
      `;
    }

    return `
      <div class="taped-field-note" role="region" aria-label="Field Note Hint">
        <div class="taped-note-header">
          <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <circle cx="10" cy="10" r="7"/>
            <path d="M10 8v5M10 5.5h.01"/>
          </svg>
          <span>OBSERVATION HINT · FIELD NOTE</span>
        </div>
        <div class="taped-note-content">
          ${renderMarkdown(q.hint)}
        </div>
      </div>
    `;
  }

  // --- Solution & Explanation Reveal Area ---
  function renderSolutionArea(q, ansState) {
    if (!ansState.revealed && !ansState.answered) return '';

    let html = '';

    if (q.type === 'MCQ') {
      html += `
        <div class="solution-reveal-plate">
          <div class="solution-section-title">
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path d="M4 10l4 4L16 6"/>
            </svg>
            <span>${q.multi ? `Correct Answers: Options ${q.answer}` : `Correct Answer: Option ${q.answer}`}</span>
          </div>
          <p class="solution-explanation-text">
            <strong>Explanation:</strong> ${renderMarkdown(q.explanation)}
          </p>
        </div>
      `;
    } else if (q.type === 'True/False') {
      const isFalse = !q.is_true;
      html += `
        <div class="solution-reveal-plate ${isFalse ? 'for-false' : ''}">
          <div class="solution-section-title">
            <span>Statement is: <strong>${q.is_true ? 'TRUE' : 'FALSE'}</strong></span>
          </div>
          ${isFalse ? `
            <div class="solution-correction-highlight">
              <strong>Corrected Statement:</strong> ${renderMarkdown(q.correction || q.explanation)}
            </div>
          ` : ''}
          <p class="solution-explanation-text">
            <strong>Scientific Explanation:</strong> ${renderMarkdown(q.explanation)}
          </p>
        </div>
      `;
    } else if (q.type === 'Find the Mistake') {
      html += `
        <div class="solution-reveal-plate">
          <div class="solution-section-title">
            <span>Solution &amp; Scientific Review</span>
          </div>
          <div style="margin-bottom:10px;">
            <strong>The Mistake:</strong> ${renderMarkdown(q.mistake)}
          </div>
          <div style="margin-bottom:10px; color:var(--feedback-correct-ink);">
            <strong>Correct Answer:</strong> ${renderMarkdown(q.correct_answer)}
          </div>
          <p class="solution-explanation-text">
            <strong>Scientific Explanation:</strong> ${renderMarkdown(q.explanation)}
          </p>
          ${renderSelfCheckButtons(q, ansState)}
        </div>
      `;
    } else if (q.type === 'Written') {
      html += `
        <div class="solution-reveal-plate">
          <div class="solution-section-title">
            <span>Model Science Answer</span>
          </div>
          <div style="margin-bottom:12px; font-size:1.05rem; line-height:1.5;">
            ${renderMarkdown(q.model_answer)}
          </div>
          <p class="solution-explanation-text">
            <strong>Scientific Explanation:</strong> ${renderMarkdown(q.explanation)}
          </p>
          ${renderSelfCheckButtons(q, ansState)}
        </div>
      `;
    }

    return html;
  }

  function renderSelfCheckButtons(q, ansState) {
    const sel = ansState.status;
    return `
      <div class="self-check-container">
        <div class="self-check-prompt">Rate Your Answer:</div>
        <div class="self-check-buttons-row">
          <button type="button" class="self-btn got-it ${sel === 'got_it' ? 'selected' : ''}" data-grade="got_it">
            <span>[✓] I got it</span>
            <small style="font-size:0.75rem; font-weight:400;">Full understanding</small>
          </button>
          <button type="button" class="self-btn partly ${sel === 'partly' ? 'selected' : ''}" data-grade="partly">
            <span>[〜] Partly</span>
            <small style="font-size:0.75rem; font-weight:400;">Needs review</small>
          </button>
          <button type="button" class="self-btn not-yet ${sel === 'not_yet' ? 'selected' : ''}" data-grade="not_yet">
            <span>[✗] Not yet</span>
            <small style="font-size:0.75rem; font-weight:400;">Save to mistakes</small>
          </button>
        </div>
      </div>
    `;
  }

  // --- Bind Interactivity for Question Elements ---
  function bindQuestionInteractions(q, ansState, mode) {
    // 1. Figures Tap to enlarge
    document.querySelectorAll('.archival-figure-interactive').forEach((fig) => {
      fig.addEventListener('click', () => {
        openImageModal(fig.getAttribute('data-src'), fig.getAttribute('data-alt'), fig.nextElementSibling ? fig.nextElementSibling.textContent : '');
      });
    });

    // 2. Hint Toggle (Practice only)
    const hintBtn = document.getElementById('btn-open-hint');
    if (hintBtn) {
      hintBtn.addEventListener('click', () => {
        ansState.hintOpened = true;
        state.userProgress.hintsUsed = (state.userProgress.hintsUsed || 0) + 1;
        saveProgress();
        renderPracticeQuestionView();
        announce('Hint note opened.');
      });
    }

    // 3. MCQ Options
    document.querySelectorAll('.mcq-option-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-key');

        if (q.multi) {
          if (mode === 'practice' && (ansState.answered || ansState.revealed)) return;
          const current = selectedKeys(ansState);
          const next = current.includes(key) ? current.filter(k => k !== key) : [...current, key].sort();
          ansState.selected = next;
          if (mode === 'mock') {
            renderMockQuestionView();
            announce(`Selected ${next.join(', ') || 'none'}.`);
            return;
          }
          ansState.answered = false;
          ansState.revealed = false;
          renderPracticeQuestionView();
          return;
        }

        ansState.selected = key;
        ansState.answered = true;

        if (mode === 'mock') {
          renderMockQuestionView();
          announce(`Selected option ${key}.`);
          return;
        }

        ansState.revealed = true;
        const isCorrect = key === q.answer;
        ansState.status = isCorrect ? 'correct' : 'wrong';

        // Save progress
        state.userProgress.answered[q.id] = {
          lastAnswer: key,
          correct: isCorrect,
          status: ansState.status,
          date: Date.now()
        };

        if (isCorrect) {
          removeMistake(q.id);
          announce(`Correct! Option ${key}. Explanation revealed.`);
        } else {
          addMistake(q.id);
          announce(`Incorrect. Option ${key}. Correct answer is ${q.answer}. Explanation revealed.`);
        }
        saveProgress();
        renderPracticeQuestionView();
      });
    });

    const checkMultiBtn = document.getElementById('btn-check-multi');
    if (checkMultiBtn) {
      checkMultiBtn.addEventListener('click', () => {
        const picked = selectedKeys(ansState);
        if (picked.length === 0) return;
        const correctKeys = q.answerKeys || [];
        const isCorrect = picked.length === correctKeys.length && correctKeys.every(k => picked.includes(k));
        ansState.answered = true;
        ansState.revealed = true;
        ansState.status = isCorrect ? 'correct' : 'wrong';

        state.userProgress.answered[q.id] = {
          lastAnswer: picked.join(', '),
          correct: isCorrect,
          status: ansState.status,
          date: Date.now()
        };

        if (isCorrect) {
          removeMistake(q.id);
          announce(`Correct! Options ${q.answer}. Explanation revealed.`);
        } else {
          addMistake(q.id);
          announce(`Incorrect. Correct answers are ${q.answer}. Explanation revealed.`);
        }
        saveProgress();
        renderPracticeQuestionView();
      });
    }

    // 4. True / False Buttons
    document.querySelectorAll('.tf-choice-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const choice = btn.getAttribute('data-choice');
        ansState.selected = choice;
        ansState.answered = true;

        if (mode === 'mock') {
          renderMockQuestionView();
          announce(`Selected ${choice}.`);
          return;
        }

        ansState.revealed = true;
        const choiceBool = choice === 'True';
        const isCorrect = choiceBool === q.is_true;
        ansState.status = isCorrect ? 'correct' : 'wrong';

        state.userProgress.answered[q.id] = {
          lastAnswer: choice,
          correct: isCorrect,
          status: ansState.status,
          date: Date.now()
        };

        if (isCorrect) {
          removeMistake(q.id);
          announce(`Correct! Statement is ${choice}.`);
        } else {
          addMistake(q.id);
          announce(`Incorrect. Statement is ${q.is_true ? 'True' : 'False'}.`);
        }
        saveProgress();
        renderPracticeQuestionView();
      });
    });

    // 5. Find the Mistake reveal
    const revealMistakeBtn = document.getElementById('btn-reveal-mistake');
    if (revealMistakeBtn) {
      revealMistakeBtn.addEventListener('click', () => {
        const textarea = document.getElementById(`mistake-input-${q.id}`);
        ansState.studentText = textarea ? textarea.value : '';
        ansState.revealed = true;
        renderPracticeQuestionView();
        announce('Solution revealed. Please rate your answer.');
      });
    }

    // 6. Written reveal
    const revealWrittenBtn = document.getElementById('btn-reveal-written');
    if (revealWrittenBtn) {
      revealWrittenBtn.addEventListener('click', () => {
        const textarea = document.getElementById(`written-input-${q.id}`);
        ansState.studentText = textarea ? textarea.value : '';
        ansState.revealed = true;
        renderPracticeQuestionView();
        announce('Model answer revealed. Please rate your answer.');
      });
    }

    // 7. Self-Check Rating Buttons
    document.querySelectorAll('.self-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const grade = btn.getAttribute('data-grade');
        ansState.status = grade;
        ansState.answered = true;

        const isCorrect = grade === 'got_it';
        state.userProgress.answered[q.id] = {
          lastAnswer: ansState.studentText,
          correct: isCorrect,
          status: grade,
          date: Date.now()
        };

        if (grade === 'not_yet' || grade === 'partly') {
          addMistake(q.id);
          announce(`Marked as ${grade}. Added to My Mistakes.`);
        } else {
          removeMistake(q.id);
          announce('Marked as understood!');
        }
        saveProgress();
        renderPracticeQuestionView();
      });
    });
  }

  // =========================================================================
  // VIEW: MOCK EXAM SETUP
  // =========================================================================
  function renderMockSetupView() {
    let selSection = 'all';
    let selCount = 20;
    let selTimerMode = 'standard'; // 'standard' | 'none'
    let selOrder = 'random'; // 'random' | 'sequential'

    function getRecommendedMinutes(count) {
      if (count === 20) return 15;
      if (count === 40) return 30;
      if (count === 60) return 45;
      if (count === 100) return 75;
      return Math.round(count * 0.75);
    }

    function formatTimerLabel(mins) {
      if (mins >= 60) {
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        return `${h}h${m ? ' ' + m + 'm' : ''}`;
      }
      return `${mins} min`;
    }

    appRoot.innerHTML = `
      <div class="setup-form-card">
        <span class="specimen-tag">MODE 2 CONFIGURATION</span>
        <h2 class="setup-title" style="margin-top:6px;">Mock Science Exam Setup</h2>
        <p class="setup-desc">
          Test conditions: hints are disabled, answers are hidden during the exam, and a full score breakdown is provided upon submission.
        </p>

        <!-- Section Picker -->
        <div class="form-group">
          <label class="form-label">1. Choose Section</label>
          <div class="option-pill-group" id="mock-group-sec">
            <button type="button" class="pill-option active" data-val="all">All Sections (Balanced)</button>
            <button type="button" class="pill-option" data-val="1.2">1.2 Classifying Only</button>
            <button type="button" class="pill-option" data-val="1.3">1.3 Heredity Only</button>
            <button type="button" class="pill-option" data-val="2.1">2.1 Nervous System Only</button>
            <button type="button" class="pill-option" data-val="2.2">2.2 Immune System Only</button>
            <button type="button" class="pill-option" data-val="2.3">2.3 Excretory System Only</button>
            <button type="button" class="pill-option" data-val="3.1">3.1 Atoms &amp; Molecules Only</button>
            <button type="button" class="pill-option" data-val="3.2">3.2 Periodic Table Only</button>
            <button type="button" class="pill-option" data-val="3.3">3.3 Compounds Only</button>
          </div>
        </div>

        <!-- Question Count Picker -->
        <div class="form-group">
          <label class="form-label">2. Exam Length</label>
          <div class="option-pill-group" id="mock-group-count">
            <button type="button" class="pill-option active" data-val="20">20 Questions (Standard)</button>
            <button type="button" class="pill-option" data-val="40">40 Questions (Deep Review)</button>
            <button type="button" class="pill-option" data-val="60">60 Questions (Full Simulation)</button>
            <button type="button" class="pill-option" data-val="100">100 Questions (Mastery Exam)</button>
          </div>
        </div>

        <!-- Timer Picker -->
        <div class="form-group">
          <label class="form-label">3. Exam Timer</label>
          <div class="option-pill-group" id="mock-group-timer">
            <button type="button" class="pill-option active" data-val="standard" id="mock-pill-timer-std">
              Timed (Recommended: 15 min)
            </button>
            <button type="button" class="pill-option" data-val="none">No Timer (Untimed)</button>
          </div>
        </div>

        <!-- Question Order -->
        <div class="form-group">
          <label class="form-label">4. Question Order</label>
          <div class="option-pill-group" id="mock-group-order">
            <button type="button" class="pill-option active" data-val="random">Randomized Shuffle (Recommended)</button>
            <button type="button" class="pill-option" data-val="sequential">Sequential (Topic Order)</button>
          </div>
        </div>

        <div style="margin-top:30px; display:flex; gap:12px;">
          <button type="button" id="btn-start-mock" class="btn-action btn-primary" style="flex:1;">
            Begin Mock Exam →
          </button>
          <button type="button" id="btn-cancel-mock" class="btn-action btn-secondary">
            Cancel
          </button>
        </div>
      </div>
    `;

    function setupPillGroup(groupId, onChange) {
      const group = document.getElementById(groupId);
      group.querySelectorAll('.pill-option').forEach((btn) => {
        btn.addEventListener('click', () => {
          group.querySelectorAll('.pill-option').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          onChange(btn.getAttribute('data-val'));
        });
      });
    }

    setupPillGroup('mock-group-sec', val => { selSection = val; });
    setupPillGroup('mock-group-count', val => {
      selCount = parseInt(val, 10);
      const stdPill = document.getElementById('mock-pill-timer-std');
      if (stdPill) {
        const mins = getRecommendedMinutes(selCount);
        stdPill.textContent = `Timed (Recommended: ${formatTimerLabel(mins)})`;
      }
    });
    setupPillGroup('mock-group-timer', val => {
      selTimerMode = val;
    });
    setupPillGroup('mock-group-order', val => {
      selOrder = val;
    });

    document.getElementById('btn-cancel-mock').addEventListener('click', () => setView('home'));
    document.getElementById('btn-start-mock').addEventListener('click', () => {
      const timerMinutes = selTimerMode === 'none' ? 0 : getRecommendedMinutes(selCount);
      startMockExam(selSection, selCount, timerMinutes, selOrder === 'random');
    });
  }

  function startMockExam(section, count, timerMinutes, isRandom = true) {
    const secList = section === 'all'
      ? SECTION_IDS
      : [section];
    const pool = state.allQuestions.filter(q => secList.includes(q.section));
    const chosen = sampleBalanced(pool, secList, count, isRandom);

    // Clear previous timer
    if (state.mock.timerInterval) {
      clearInterval(state.mock.timerInterval);
      state.mock.timerInterval = null;
    }

    const durationSeconds = timerMinutes * 60;

    state.mock = {
      questions: chosen,
      currentIndex: 0,
      sessionAnswers: {},
      section: section,
      count: chosen.length,
      timerDuration: durationSeconds,
      secondsRemaining: durationSeconds,
      timerInterval: null,
      isSubmitted: false,
      startTime: Date.now(),
      endTime: null
    };

    if (durationSeconds > 0) {
      state.mock.timerInterval = setInterval(() => {
        state.mock.secondsRemaining--;
        updateTimerDisplay();
        if (state.mock.secondsRemaining <= 0) {
          clearInterval(state.mock.timerInterval);
          state.mock.timerInterval = null;
          alert('Time is up for this mock exam! Submitting your answers now.');
          submitMockExam();
        }
      }, 1000);
    }

    setView('mock');
  }

  function updateTimerDisplay() {
    const timerElem = document.getElementById('exam-timer-text');
    if (!timerElem) return;
    const s = Math.max(0, state.mock.secondsRemaining);
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    if (hrs > 0) {
      timerElem.textContent = `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    } else {
      timerElem.textContent = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    if (s <= 120) {
      timerElem.classList.add('timer-warning');
    } else {
      timerElem.classList.remove('timer-warning');
    }
  }

  // =========================================================================
  // VIEW: MOCK EXAM IN PROGRESS
  // =========================================================================
  function renderMockQuestionView() {
    const qList = state.mock.questions;
    const idx = state.mock.currentIndex;
    const q = qList[idx];

    if (!q) {
      setView('home');
      return;
    }

    if (!state.mock.sessionAnswers[q.id]) {
      state.mock.sessionAnswers[q.id] = {
        answered: false,
        selected: null,
        studentText: '',
        selfGrade: null
      };
    }

    const ansState = state.mock.sessionAnswers[q.id];
    const secTagClass = `sec-${q.section.replace('.', '')}`;

    // Count how many answered so far
    let answeredTotal = 0;
    for (const item of qList) {
      const a = state.mock.sessionAnswers[item.id];
      if (a && (selectedKeys(a).length || (a.studentText && a.studentText.trim().length > 0))) {
        answeredTotal++;
      }
    }

    // Save scroll position of the question picker before re-rendering
    const prevNavGrid = document.getElementById('mock-nav-grid');
    const savedNavScrollTop = prevNavGrid ? prevNavGrid.scrollTop : null;

    appRoot.innerHTML = `
      <!-- Exam Masthead Bar with Timer -->
      <div class="exam-masthead-bar">
        <div>
          <span class="specimen-tag" style="background:#FFFFFF;">MOCK EXAM · HINTS OFF</span>
          <span style="margin-left:8px; font-weight:700; font-size:0.95rem;">Answered: ${answeredTotal} / ${qList.length}</span>
        </div>
        ${state.mock.timerDuration > 0 ? `
          <div class="timer-display" aria-label="Time remaining">
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <circle cx="10" cy="10" r="7"/>
              <path d="M10 6v4l3 2"/>
            </svg>
            <span id="exam-timer-text">--:--</span>
          </div>
        ` : `
          <div style="font-size:0.85rem; color:var(--ink-secondary); font-weight:700;">UNTIMED EXAM</div>
        `}
      </div>

      <div class="two-column-workspace">
        <!-- Main Question Plate -->
        <div class="field-plate">
          <div class="numeral-row">
            <div class="question-big-num">Q${idx + 1}</div>
            <div class="question-tags-group">
              <span class="specimen-tag ${secTagClass}">SEC ${q.section}</span>
              <span class="specimen-tag">${q.type.toUpperCase()}</span>
              <span class="specimen-tag">${q.lp}</span>
              <span class="specimen-tag" style="background:var(--paper-sheet);">ITEM #${q.number}</span>
            </div>
          </div>

          <div class="question-body-section">
            ${renderQuestionCore(q, ansState, 'mock')}
          </div>
        </div>

        <!-- Side Rail: Exam Navigator -->
        <aside class="journal-side-rail" aria-label="Exam Question Navigator">
          <div class="side-rail-title">
            <span>EXAM QUESTIONS</span>
            <span>${idx + 1} / ${qList.length}</span>
          </div>
          <div class="progress-rail-container" style="margin-bottom:14px;">
            <div class="progress-rail">
              <div class="progress-fill" style="width: ${((idx + 1) / qList.length) * 100}%;"></div>
            </div>
          </div>
          <div class="question-nav-grid" id="mock-nav-grid">
            ${qList.map((item, i) => {
              const itemAns = state.mock.sessionAnswers[item.id];
              let isAnswered = itemAns && (selectedKeys(itemAns).length || (itemAns.studentText && itemAns.studentText.trim().length > 0));
              let statusClass = '';
              if (i === idx) statusClass = 'current';
              else if (isAnswered) statusClass = 'answered-correct';
              return `
                <button type="button" class="nav-dot-btn ${statusClass}" data-index="${i}" title="Question ${i + 1} (Bank Sec ${item.section} #${item.number})">
                  ${i + 1}
                </button>
              `;
            }).join('')}
          </div>

          <div style="margin-top:20px; border-top:1px dashed var(--ink-border); padding-top:14px;">
            <button type="button" id="btn-finish-mock" class="btn-action btn-primary" style="width:100%;">
              Submit Exam Now →
            </button>
          </div>
        </aside>
      </div>

      <!-- Sticky Bottom Action Bar -->
      <nav class="bottom-action-bar">
        <div class="action-bar-inner">
          <div class="action-bar-left">
            <button type="button" id="mock-btn-prev" class="btn-action btn-secondary" ${idx === 0 ? 'disabled' : ''}>
              ← Previous
            </button>
          </div>
          <div class="progress-rail-container" style="text-align:center;">
            <span class="progress-text">${idx + 1} of ${qList.length}</span>
          </div>
          <div class="action-bar-right">
            ${idx === qList.length - 1 ? `
              <button type="button" id="mock-btn-submit" class="btn-action btn-primary">
                Review &amp; Submit →
              </button>
            ` : `
              <button type="button" id="mock-btn-next" class="btn-action btn-primary">
                Next →
              </button>
            `}
          </div>
        </div>
      </nav>
    `;

    // Restore and adjust question picker scroll position
    const newNavGrid = document.getElementById('mock-nav-grid');
    if (newNavGrid) {
      if (savedNavScrollTop !== null) {
        newNavGrid.scrollTop = savedNavScrollTop;
      }
      const currentBtn = newNavGrid.querySelector('.nav-dot-btn.current');
      if (currentBtn) {
        const gridRect = newNavGrid.getBoundingClientRect();
        const btnRect = currentBtn.getBoundingClientRect();
        if (btnRect.top < gridRect.top) {
          newNavGrid.scrollTop -= (gridRect.top - btnRect.top + 8);
        } else if (btnRect.bottom > gridRect.bottom) {
          newNavGrid.scrollTop += (btnRect.bottom - gridRect.bottom + 8);
        }
      }
    }

    updateTimerDisplay();

    // Auto-save textarea input on change
    const mistakeInput = document.getElementById(`mistake-input-${q.id}`);
    if (mistakeInput) {
      mistakeInput.addEventListener('input', (e) => {
        ansState.studentText = e.target.value;
      });
    }
    const writtenInput = document.getElementById(`written-input-${q.id}`);
    if (writtenInput) {
      writtenInput.addEventListener('input', (e) => {
        ansState.studentText = e.target.value;
      });
    }

    // Bind core interactions (MCQ / TF / Images)
    bindQuestionInteractions(q, ansState, 'mock');

    // Navigation
    document.getElementById('mock-btn-prev').addEventListener('click', () => {
      if (state.mock.currentIndex > 0) {
        state.mock.currentIndex--;
        renderMockQuestionView();
      }
    });

    const nextBtn = document.getElementById('mock-btn-next');
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        if (state.mock.currentIndex < state.mock.questions.length - 1) {
          state.mock.currentIndex++;
          renderMockQuestionView();
        }
      });
    }

    const submitBtn = document.getElementById('mock-btn-submit');
    if (submitBtn) {
      submitBtn.addEventListener('click', promptMockSubmit);
    }

    const finishBtn = document.getElementById('btn-finish-mock');
    if (finishBtn) {
      finishBtn.addEventListener('click', promptMockSubmit);
    }

    document.querySelectorAll('#mock-nav-grid .nav-dot-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mock.currentIndex = parseInt(btn.getAttribute('data-index'), 10);
        renderMockQuestionView();
      });
    });
  }

  function promptMockSubmit() {
    let answered = 0;
    const total = state.mock.questions.length;
    for (const q of state.mock.questions) {
      const a = state.mock.sessionAnswers[q.id];
      if (a && (selectedKeys(a).length || (a.studentText && a.studentText.trim().length > 0))) {
        answered++;
      }
    }

    const msg = answered < total
      ? `You have answered ${answered} of ${total} questions.\nAre you sure you want to finish and submit the exam?`
      : `You have answered all ${total} questions!\nReady to submit and view your score breakdown?`;

    if (confirm(msg)) {
      submitMockExam();
    }
  }

  function submitMockExam() {
    if (state.mock.timerInterval) {
      clearInterval(state.mock.timerInterval);
      state.mock.timerInterval = null;
    }
    state.mock.isSubmitted = true;
    state.mock.endTime = Date.now();
    setView('mock-results');
  }

  // =========================================================================
  // VIEW: MOCK EXAM RESULTS & SCORE BREAKDOWN
  // =========================================================================
  function renderMockResultsView() {
    const qList = state.mock.questions;
    let autoScore = 0;
    let autoTotal = 0;

    const breakdown = {
      MCQ: { correct: 0, total: 0 },
      'True/False': { correct: 0, total: 0 },
      'Find the Mistake': { correct: 0, partly: 0, wrong: 0, total: 0 },
      Written: { correct: 0, partly: 0, wrong: 0, total: 0 }
    };

    const secBreakdown = {
      '1.2': { correct: 0, total: 0 },
      '1.3': { correct: 0, total: 0 },
      '2.1': { correct: 0, total: 0 },
      '2.2': { correct: 0, total: 0 },
      '2.3': { correct: 0, total: 0 },
      '3.1': { correct: 0, total: 0 },
      '3.2': { correct: 0, total: 0 },
      '3.3': { correct: 0, total: 0 }
    };

    // Grade objective questions automatically, gather self-checks for subjective
    qList.forEach((q) => {
      const ans = state.mock.sessionAnswers[q.id] || {};
      const type = q.type;
      breakdown[type].total++;
      secBreakdown[q.section].total++;

      if (type === 'MCQ') {
        autoTotal++;
        const picked = selectedKeys(ans);
        const isCorrect = q.multi
          ? picked.length === (q.answerKeys || []).length && (q.answerKeys || []).every(k => picked.includes(k))
          : ans.selected === q.answer;
        if (isCorrect) {
          autoScore++;
          breakdown.MCQ.correct++;
          secBreakdown[q.section].correct++;
          removeMistake(q.id);
        } else {
          addMistake(q.id);
        }
      } else if (type === 'True/False') {
        autoTotal++;
        const isCorrect = (ans.selected === 'True' || ans.selected === 'False') && ((ans.selected === 'True') === q.is_true);
        if (isCorrect) {
          autoScore++;
          breakdown['True/False'].correct++;
          secBreakdown[q.section].correct++;
          removeMistake(q.id);
        } else {
          addMistake(q.id);
        }
      } else {
        // Find the Mistake / Written: self grade
        const selfGrade = ans.selfGrade || 'not_yet';
        if (selfGrade === 'got_it') {
          breakdown[type].correct++;
          secBreakdown[q.section].correct += 1;
          removeMistake(q.id);
        } else if (selfGrade === 'partly') {
          breakdown[type].partly = (breakdown[type].partly || 0) + 1;
          secBreakdown[q.section].correct += 0.5;
          addMistake(q.id);
        } else {
          breakdown[type].wrong = (breakdown[type].wrong || 0) + 1;
          addMistake(q.id);
        }
      }
    });

    // Total points calculation (including self checks)
    let totalPoints = 0;
    totalPoints += breakdown.MCQ.correct;
    totalPoints += breakdown['True/False'].correct;
    totalPoints += breakdown['Find the Mistake'].correct + (breakdown['Find the Mistake'].partly || 0) * 0.5;
    totalPoints += breakdown.Written.correct + (breakdown.Written.partly || 0) * 0.5;

    const percentage = Math.round((totalPoints / qList.length) * 100);

    let assessmentBand = 'Excellent Field Mastery';
    if (percentage < 60) assessmentBand = 'Needs Targeted Review';
    else if (percentage < 75) assessmentBand = 'Good Foundation - Practice Mistakes';
    else if (percentage < 90) assessmentBand = 'Very Strong Performance';

    const subjectiveList = qList
      .map((q, i) => ({ q, i }))
      .filter(({ q }) => q.type === 'Find the Mistake' || q.type === 'Written');

    appRoot.innerHTML = `
      <div class="results-card">
        <span class="specimen-tag">OFFICIAL MOCK EXAM SCORE REPORT</span>
        <h2 style="font-family:var(--font-serif); font-size:1.85rem; margin-top:8px;">
          Assessment Summary
        </h2>
        <p style="color:var(--ink-secondary); font-size:0.95rem;">
          Grade 6 Science · ${state.mock.section === 'all' ? `Comprehensive Exam (All ${SECTION_IDS.length} Sections)` : `Section ${state.mock.section} Review`}
        </p>

        <!-- Big Score Hero -->
        <div class="score-hero-box">
          <div class="score-big-num">${percentage}%</div>
          <div class="score-grade-text">${assessmentBand}</div>
          <p style="font-size:0.9rem; color:var(--ink-muted); margin-top:6px;">
            ${totalPoints} points out of ${qList.length} total questions
          </p>
        </div>

        <!-- Breakdown by Question Type -->
        <h3 style="font-family:var(--font-serif); font-size:1.25rem; margin-top:20px;">
          Breakdown by Question Type
        </h3>
        <table class="results-breakdown-table">
          <thead>
            <tr>
              <th>Format</th>
              <th>Your Score</th>
              <th>Percentage</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Multiple Choice (MCQ)</strong></td>
              <td>${breakdown.MCQ.correct} / ${breakdown.MCQ.total}</td>
              <td>${breakdown.MCQ.total ? Math.round((breakdown.MCQ.correct / breakdown.MCQ.total) * 100) : 0}%</td>
            </tr>
            <tr>
              <td><strong>True / False</strong></td>
              <td>${breakdown['True/False'].correct} / ${breakdown['True/False'].total}</td>
              <td>${breakdown['True/False'].total ? Math.round((breakdown['True/False'].correct / breakdown['True/False'].total) * 100) : 0}%</td>
            </tr>
            <tr>
              <td><strong>Find the Mistake</strong></td>
              <td>${breakdown['Find the Mistake'].correct + (breakdown['Find the Mistake'].partly || 0) * 0.5} / ${breakdown['Find the Mistake'].total}</td>
              <td>${breakdown['Find the Mistake'].total ? Math.round(((breakdown['Find the Mistake'].correct + (breakdown['Find the Mistake'].partly || 0) * 0.5) / breakdown['Find the Mistake'].total) * 100) : 0}%</td>
            </tr>
            <tr>
              <td><strong>Written Questions</strong></td>
              <td>${breakdown.Written.correct + (breakdown.Written.partly || 0) * 0.5} / ${breakdown.Written.total}</td>
              <td>${breakdown.Written.total ? Math.round(((breakdown.Written.correct + (breakdown.Written.partly || 0) * 0.5) / breakdown.Written.total) * 100) : 0}%</td>
            </tr>
          </tbody>
        </table>

        <!-- Breakdown by Section -->
        <h3 style="font-family:var(--font-serif); font-size:1.25rem; margin-top:24px;">
          Breakdown by Section
        </h3>
        <table class="results-breakdown-table">
          <thead>
            <tr>
              <th>Section</th>
              <th>Score</th>
              <th>Percentage</th>
            </tr>
          </thead>
          <tbody>
            ${[
              { id: '1.2', title: SEC_12_TITLE },
              { id: '1.3', title: SEC_13_TITLE },
              { id: '2.1', title: SEC_21_TITLE },
              { id: '2.2', title: SEC_22_TITLE },
              { id: '2.3', title: SEC_23_TITLE },
              { id: '3.1', title: SEC_31_TITLE },
              { id: '3.2', title: SEC_32_TITLE },
              { id: '3.3', title: SEC_33_TITLE }
            ]
              .filter(sec => secBreakdown[sec.id].total > 0)
              .map(sec => `
                <tr>
                  <td><strong>Section ${sec.id} – ${sec.title}</strong></td>
                  <td>${secBreakdown[sec.id].correct} / ${secBreakdown[sec.id].total}</td>
                  <td>${secBreakdown[sec.id].total ? Math.round((secBreakdown[sec.id].correct / secBreakdown[sec.id].total) * 100) : 0}%</td>
                </tr>
              `).join('')}
          </tbody>
        </table>

        ${subjectiveList.length > 0 ? `
          <!-- Self-Check for Written & Find the Mistake questions -->
          <h3 style="font-family:var(--font-serif); font-size:1.25rem; margin-top:24px;">
            Self-Check: Written &amp; Find the Mistake
          </h3>
          <p style="color:var(--ink-secondary); font-size:0.92rem; margin-top:4px;">
            Current total: <strong>${totalPoints} / ${qList.length} points (${percentage}%)</strong>. Compare your responses with the answer key and rate each one. Ungraded responses count as "Not yet"; your score updates immediately.
          </p>
          ${subjectiveList.map(({ q, i }) => {
            const ans = state.mock.sessionAnswers[q.id] || {};
            const grade = ans.selfGrade || null;
            const studentText = (ans.studentText || '').trim();
            let contextHtml = '';
            if (q.type === 'Find the Mistake') {
              contextHtml = `
                ${q.table_html || ''}
                ${q.student_answer ? `<p style="margin:6px 0;"><strong>Student's Work:</strong> ${renderMarkdown(q.student_answer)}</p>` : ''}
                ${q.question ? `<p style="margin:6px 0;">${renderMarkdown(q.question)}</p>` : ''}
              `;
            } else {
              contextHtml = `
                ${q.table_html || ''}
                <p style="margin:6px 0;">${renderMarkdown(q.prompt)}</p>
              `;
            }
            const keyHtml = q.type === 'Find the Mistake'
              ? `
                <p style="margin:6px 0;"><strong>The Mistake:</strong> ${renderMarkdown(q.mistake)}</p>
                <p style="margin:6px 0;"><strong>Correct Answer:</strong> ${renderMarkdown(q.correct_answer)}</p>
              `
              : `<p style="margin:6px 0;"><strong>Model Answer:</strong> ${renderMarkdown(q.model_answer)}</p>`;
            return `
              <div class="solution-reveal-plate mock-selfcheck-item" data-qid="${q.id}" style="margin-top:14px;">
                <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:8px;">
                  <span class="specimen-tag">Q${i + 1}</span>
                  <span class="specimen-tag">${q.type.toUpperCase()}</span>
                  <span class="specimen-tag">SEC ${q.section}</span>
                  <span class="specimen-tag">ITEM #${q.number}</span>
                </div>
                ${contextHtml}
                <div style="margin:8px 0; padding:8px 10px; background:#FFFFFF; border:1px solid var(--ink-border);">
                  <strong>Your Answer:</strong>
                  ${studentText
                    ? `<span style="white-space:pre-wrap;">${escapeHtml(studentText)}</span>`
                    : '<em style="color:var(--ink-muted);">No answer written.</em>'}
                </div>
                ${keyHtml}
                <p class="solution-explanation-text"><strong>Explanation:</strong> ${renderMarkdown(q.explanation)}</p>
                ${renderSelfCheckButtons(q, { status: grade })}
              </div>
            `;
          }).join('')}
        ` : ''}

        <div style="margin-top:28px; display:flex; flex-direction:column; gap:10px;">
          <button type="button" id="btn-review-exam-mistakes" class="btn-action btn-primary" style="width:100%;">
            Practice Missed Questions in "My Mistakes" →
          </button>
          <button type="button" id="btn-return-home-from-mock" class="btn-action btn-secondary" style="width:100%;">
            Return to Notebook Index
          </button>
        </div>
      </div>
    `;

    document.querySelectorAll('.mock-selfcheck-item .self-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = btn.closest('.mock-selfcheck-item');
        const qid = item ? item.getAttribute('data-qid') : null;
        const grade = btn.getAttribute('data-grade');
        if (!qid) return;
        if (!state.mock.sessionAnswers[qid]) {
          state.mock.sessionAnswers[qid] = { answered: false, selected: null, studentText: '', selfGrade: null };
        }
        state.mock.sessionAnswers[qid].selfGrade = grade;
        const scrollY = window.scrollY;
        renderMockResultsView();
        window.scrollTo(0, scrollY);
        announce(`Self-check saved for ${qid}: ${grade.replace('_', ' ')}.`);
      });
    });

    document.getElementById('btn-review-exam-mistakes').addEventListener('click', () => {
      setView('mistakes');
    });
    document.getElementById('btn-return-home-from-mock').addEventListener('click', () => {
      setView('home');
    });
  }

  // =========================================================================
  // VIEW: MY MISTAKES (Targeted retry list)
  // =========================================================================
  function renderMistakesView() {
    const mistakeIds = state.userProgress.mistakes;
    const filter = state.mistakesFilter;

    let mistakeQuestions = mistakeIds
      .map(id => state.questionsById[id])
      .filter(Boolean);

    if (filter !== 'all') {
      mistakeQuestions = mistakeQuestions.filter(q => q.section === filter);
    }

    appRoot.innerHTML = `
      <div style="max-width:800px; margin:0 auto;">
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:12px;">
          <div>
            <span class="specimen-tag">MODE 3</span>
            <h2 style="font-family:var(--font-serif); font-size:1.85rem; margin-top:4px;">
              My Mistakes Notebook
            </h2>
          </div>
          ${mistakeQuestions.length > 0 ? `
            <button type="button" id="btn-clear-mistakes" style="font-size:0.85rem; background:none; border:none; text-decoration:underline; color:var(--ink-muted); cursor:pointer;">
              Clear All Mistakes
            </button>
          ` : ''}
        </div>
        <p style="color:var(--ink-secondary); font-size:1rem; margin-bottom:20px;">
          Every question answered incorrectly or marked "not yet" is saved here until you master it.
        </p>

        <!-- Filter Pills -->
        <div class="option-pill-group" style="margin-bottom:24px;">
          <button type="button" class="pill-option ${filter === 'all' ? 'active' : ''}" data-filter="all">
            All Sections (${mistakeIds.length})
          </button>
          <button type="button" class="pill-option ${filter === '1.2' ? 'active' : ''}" data-filter="1.2">
            Section 1.2 (${mistakeIds.filter(id => id.startsWith('s12')).length})
          </button>
          <button type="button" class="pill-option ${filter === '1.3' ? 'active' : ''}" data-filter="1.3">
            Section 1.3 (${mistakeIds.filter(id => id.startsWith('s13')).length})
          </button>
          <button type="button" class="pill-option ${filter === '2.1' ? 'active' : ''}" data-filter="2.1">
            Section 2.1 (${mistakeIds.filter(id => id.startsWith('s21')).length})
          </button>
          <button type="button" class="pill-option ${filter === '2.2' ? 'active' : ''}" data-filter="2.2">
            Section 2.2 (${mistakeIds.filter(id => id.startsWith('s22')).length})
          </button>
          <button type="button" class="pill-option ${filter === '2.3' ? 'active' : ''}" data-filter="2.3">
            Section 2.3 (${mistakeIds.filter(id => id.startsWith('s23')).length})
          </button>
          <button type="button" class="pill-option ${filter === '3.1' ? 'active' : ''}" data-filter="3.1">
            Section 3.1 (${mistakeIds.filter(id => id.startsWith('s31')).length})
          </button>
          <button type="button" class="pill-option ${filter === '3.2' ? 'active' : ''}" data-filter="3.2">
            Section 3.2 (${mistakeIds.filter(id => id.startsWith('s32')).length})
          </button>
          <button type="button" class="pill-option ${filter === '3.3' ? 'active' : ''}" data-filter="3.3">
            Section 3.3 (${mistakeIds.filter(id => id.startsWith('s33')).length})
          </button>
        </div>

        ${mistakeQuestions.length === 0 ? `
          <div class="field-plate" style="text-align:center; padding:48px 24px;">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="var(--sec-12-accent)" stroke-width="2" style="margin:0 auto 12px;" aria-hidden="true">
              <path d="M22 11.08V12a10 10 0 11-5.93-9.14"/>
              <path d="M22 4L12 14.01l-3-3"/>
            </svg>
            <h3 style="font-family:var(--font-serif); font-size:1.4rem; color:var(--ink-primary); margin-bottom:8px;">
              Your Field Notebook is Clear!
            </h3>
            <p style="color:var(--ink-secondary); max-width:440px; margin:0 auto 20px;">
              You have no active mistakes saved. As you practice or take mock exams, any questions you miss will be collected here for retry.
            </p>
            <button type="button" id="btn-goto-practice" class="btn-action btn-primary">
              Start a Practice Session →
            </button>
          </div>
        ` : `
          <div style="margin-bottom:20px;">
            <button type="button" id="btn-practice-all-mistakes" class="btn-action btn-primary" style="width:100%; min-height:52px; font-size:1.1rem;">
              Practice These ${mistakeQuestions.length} Mistakes Now →
            </button>
          </div>

          <div style="display:flex; flex-direction:column; gap:12px;">
            ${mistakeQuestions.map((q) => {
              const secClass = `sec-${q.section.replace('.', '')}`;
              return `
                <div class="field-plate-alt" style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
                  <div>
                    <div style="display:flex; gap:6px; margin-bottom:6px;">
                      <span class="specimen-tag ${secClass}">SEC ${q.section}</span>
                      <span class="specimen-tag">Q${q.number}</span>
                      <span class="specimen-tag">${q.type}</span>
                    </div>
                    <div style="font-size:0.95rem; font-weight:700; color:var(--ink-primary);">
                      ${renderMarkdown(q.prompt || q.statement || q.question || q.student_answer || 'Inspect question')}
                    </div>
                  </div>
                  <div style="display:flex; gap:8px; flex-shrink:0;">
                    <button type="button" class="btn-action btn-secondary btn-retry-single" data-qid="${q.id}">
                      Retry
                    </button>
                    <button type="button" class="btn-action btn-remove-mistake" data-qid="${q.id}" style="background:none; border:1px solid var(--ink-border-dark); color:var(--ink-muted);" title="Mark as mastered and remove">
                      ✓ Mastered
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;

    // Event bindings
    document.querySelectorAll('.pill-option[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mistakesFilter = btn.getAttribute('data-filter');
        renderMistakesView();
      });
    });

    const practiceAllBtn = document.getElementById('btn-practice-all-mistakes');
    if (practiceAllBtn) {
      practiceAllBtn.addEventListener('click', () => {
        startPracticeSession(state.mistakesFilter, 'all', 'all', 'all', false, mistakeQuestions);
      });
    }

    const gotoPracticeBtn = document.getElementById('btn-goto-practice');
    if (gotoPracticeBtn) {
      gotoPracticeBtn.addEventListener('click', () => setView('practice-setup'));
    }

    const clearBtn = document.getElementById('btn-clear-mistakes');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (confirm('Clear all saved questions from your mistakes notebook?')) {
          state.userProgress.mistakes = [];
          saveProgress();
          renderMistakesView();
        }
      });
    }

    document.querySelectorAll('.btn-retry-single').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qid = btn.getAttribute('data-qid');
        const q = state.questionsById[qid];
        if (q) {
          startPracticeSession(q.section, 'all', 'all', 'all', false, [q]);
        }
      });
    });

    document.querySelectorAll('.btn-remove-mistake').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qid = btn.getAttribute('data-qid');
        removeMistake(qid);
        renderMistakesView();
      });
    });
  }

  // =========================================================================
  // INITIALIZATION
  // =========================================================================
  async function init() {
    // 1. Load questions (either window.SCIENCE_QUESTIONS from questions-data.js or fetch questions.json)
    if (window.SCIENCE_QUESTIONS && Array.isArray(window.SCIENCE_QUESTIONS)) {
      state.allQuestions = window.SCIENCE_QUESTIONS;
    } else {
      try {
        const res = await fetch('questions.json');
        if (res.ok) {
          state.allQuestions = await res.json();
        } else {
          throw new Error(`HTTP ${res.status}`);
        }
      } catch (err) {
        console.error('Failed to load questions.json:', err);
        appRoot.innerHTML = `
          <div class="field-plate" style="text-align:center; padding:32px;">
            <h2 style="font-family:var(--font-serif); color:var(--sec-13-accent);">Error Loading Questions</h2>
            <p>Could not load the question bank. Please ensure questions.json or questions-data.js is present.</p>
          </div>
        `;
        return;
      }
    }

    // Index questions by id
    state.questionsById = {};
    state.allQuestions.forEach((q) => {
      state.questionsById[q.id] = q;
    });

    // 2. Load stored progress
    loadProgress();

    // 3. Bind Top Nav Tabs
    document.getElementById('tab-home').addEventListener('click', () => { updateRouteHash(''); setView('home'); });
    document.getElementById('tab-practice').addEventListener('click', () => { updateRouteHash('practice'); setView('practice-setup'); });
    document.getElementById('tab-mock').addEventListener('click', () => { updateRouteHash('mock'); setView('mock-setup'); });
    document.getElementById('tab-mistakes').addEventListener('click', () => { updateRouteHash('mistakes'); setView('mistakes'); });

    // Handle initial URL hash or question deep link (e.g. #practice?qid=s12_q15)
    function handleHashRouting() {
      const hash = window.location.hash.replace('#', '');
      if (!hash) {
        setView('home');
        return;
      }
      const [route, queryStr] = hash.split('?');
      const params = new URLSearchParams(queryStr || '');
      const qid = params.get('qid');
      const sec = params.get('sec');

      if (sec && SECTION_IDS.includes(sec)) {
        startPracticeSession(sec, 'all', 'all');
        return;
      }

      if (qid && state.questionsById[qid]) {
        const targetQ = state.questionsById[qid];
        const secQs = state.allQuestions.filter(q => q.section === targetQ.section);
        const targetIdx = secQs.findIndex(q => q.id === qid);
        state.practice = {
          questions: secQs,
          currentIndex: targetIdx >= 0 ? targetIdx : 0,
          sessionAnswers: {},
          section: targetQ.section,
          type: 'all',
          level: 'all'
        };
        setView('practice');
        return;
      }

      if (route === 'practice') setView('practice-setup');
      else if (route === 'mock') setView('mock-setup');
      else if (route === 'mistakes') setView('mistakes');
      else setView('home');
    }

    window.addEventListener('hashchange', handleHashRouting);
    const initialHash = window.location.hash.replace('#', '');
    const explicitRoute = initialHash.includes('?') || initialHash === 'mock' || initialHash === 'mistakes';
    if (!explicitRoute && restorePracticeSnapshot()) {
      setView('practice');
    } else {
      if (explicitRoute && !initialHash.startsWith('practice?')) clearPracticeSnapshot();
      handleHashRouting();
    }
  }

  // Start app on DOMContentLoaded
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
