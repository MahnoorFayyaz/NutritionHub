// NutritionHub - Full React Single Page Application
const { useState, useEffect, useRef } = React;

// API Base URL
const API_BASE = '/api';

const EMPTY_WELLNESS_DATA = {
  profile: { fullName: 'Member' },
  goals: { dailySteps: 9000, dailyCalories: 1900, dailyWaterMl: 2000, sleepHours: 8.0 },
  activity: { steps: 0, distanceKm: 0, activeMinutes: 0, caloriesBurned: 0 },
  nutrition: { calories: 0, protein: 0, carbs: 0, fat: 0 },
  water: { totalMl: 0, glasses: 0 },
  exercise: { minutes: 0, calories: 0, logs: [] },
  meals: [],
  habits: [],
  percentages: { steps: 0, calories: 0, water: 0 },
  chartData: { labels: [], steps: [], calories: [] },
  aiInsight: 'Log your meals, water, and activity today to receive personalized NutritionHub AI insights.'
};

const getBrowserTimezone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch (e) {
    return 'UTC';
  }
};

function App() {
  const [user, setUser] = useState(() => {
    try {
      const savedUser = localStorage.getItem('nutritionhub_user');
      const savedToken = localStorage.getItem('nutritionhub_token');
      if (!savedUser || !savedToken || savedToken === 'demo_jwt_token_2026') {
        localStorage.removeItem('nutrisync_user');
        localStorage.removeItem('nutrisync_token');
        return null;
      }
      return JSON.parse(savedUser);
    } catch (e) {
      return null;
    }
  });
  const [token, setToken] = useState(() => {
    const saved = localStorage.getItem('nutritionhub_token');
    return saved && saved !== 'demo_jwt_token_2026' ? saved : null;
  });
  const [currentView, setCurrentView] = useState(() => {
    if (!user || !token) return 'landing';
    try {
      const params = new URLSearchParams(window.location.search);
      const requested = params.get('view');
      if (requested && ['dashboard', 'wellness', 'activity', 'assistant', 'reports', 'profile'].includes(requested)) {
        return requested;
      }
    } catch (e) {}
    return 'dashboard';
  });
  const [dashboardData, setDashboardData] = useState(EMPTY_WELLNESS_DATA);
  const [loading, setLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);
  const [chatwootReady, setChatwootReady] = useState(false);

  // Modals state
  const [showMealModal, setShowMealModal] = useState(false);
  const [showExerciseModal, setShowExerciseModal] = useState(false);
  const [showHabitModal, setShowHabitModal] = useState(false);

  const showToast = (msg, type = 'success') => {
    setToastMessage({ msg, type });
    setTimeout(() => setToastMessage(null), 4000);
  };

  const handleLogin = (userData, userToken) => {
    setUser(userData);
    setToken(userToken);
    localStorage.setItem('nutritionhub_user', JSON.stringify(userData));
    localStorage.setItem('nutritionhub_token', userToken);
    localStorage.removeItem('nutrisync_user');
    localStorage.removeItem('nutrisync_token');
    setCurrentView(userData.onboardingCompleted ? 'dashboard' : 'onboarding');
    showToast(`Welcome back, ${userData.fullName}!`);
  };

  const handleLogout = (customMessage = 'Signed out successfully.') => {
    setUser(null);
    setToken(null);
    setDashboardData(EMPTY_WELLNESS_DATA);
    localStorage.removeItem('nutritionhub_user');
    localStorage.removeItem('nutritionhub_token');
    localStorage.removeItem('nutrisync_user');
    localStorage.removeItem('nutrisync_token');
    try {
      if (window.$chatwoot && typeof window.$chatwoot.reset === 'function') {
        window.$chatwoot.reset();
      }
    } catch (e) {}
    setCurrentView('landing');
    showToast(customMessage, 'info');
  };

  const apiFetch = async (path, options = {}) => {
    const headers = {
      ...(options.headers || {}),
      ...(token ? { 'Authorization': `Bearer ${token}` } : {})
    };
    const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
    if (res.status === 401 && token) {
      handleLogout('Your session has expired. Please sign in again.');
    }
    return res;
  };

  // Load Chatwoot Website Widget dynamically ONLY when validly configured
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/chatwoot/config`);
        if (!res.ok) return;
        const cfg = await res.json();
        if (cancelled || !cfg || !cfg.enabled || !cfg.baseUrl || !cfg.websiteToken) return;

        window.chatwootSettings = {
          position: 'right',
          type: 'standard',
          launcherTitle: 'Support'
        };

        const existing = document.getElementById('chatwoot-sdk-script');
        if (existing) {
          setChatwootReady(true);
          return;
        }

        const script = document.createElement('script');
        script.id = 'chatwoot-sdk-script';
        script.src = `${cfg.baseUrl}/packs/js/sdk.js`;
        script.defer = true;
        script.async = true;
        script.onload = () => {
          try {
            if (window.chatwootSDK) {
              window.chatwootSDK.run({
                websiteToken: cfg.websiteToken,
                baseUrl: cfg.baseUrl
              });
              setChatwootReady(true);
            }
          } catch (e) {}
        };
        script.onerror = () => {
          // Chatwoot unavailable; do not disrupt app
        };
        document.body.appendChild(script);
      } catch (e) {}
    })();
    return () => { cancelled = true; };
  }, []);

  // Identify authenticated NutritionHub user in Chatwoot widget (with server-computed HMAC if enabled)
  useEffect(() => {
    if (!chatwootReady || !token || !user) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/chatwoot/identity`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!res.ok || cancelled) return;
        const identity = await res.json();
        if (!identity.enabled || !window.$chatwoot) return;
        window.$chatwoot.setUser(identity.identifier, {
          email: identity.email,
          name: identity.name,
          phone_number: identity.phoneNumber || undefined,
          ...(identity.identifierHash ? { identifier_hash: identity.identifierHash } : {})
        });
      } catch (e) {}
    })();
    return () => { cancelled = true; };
  }, [chatwootReady, token, user]);

  // Fetch dashboard data
  const fetchDashboardData = async () => {
    if (!token) return;
    try {
      setLoading(true);
      const res = await apiFetch('/dashboard');
      if (res.ok) {
        const json = await res.json();
        if (json && json.success) {
          setDashboardData(json);
        }
      }
    } catch (err) {
      console.warn('Dashboard fetch notice:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user && (currentView === 'dashboard' || currentView === 'wellness')) {
      fetchDashboardData();
    }
  }, [user, currentView]);

  return (
    <div>
      {/* Navigation */}
      <nav className="navbar navbar-expand-lg nutri-navbar">
        <div className="container">
          <a className="nutri-brand" href="#" onClick={(e) => { e.preventDefault(); setCurrentView(user ? 'dashboard' : 'landing'); }}>
            <div className="brand-icon-leaf">
              <i className="bi bi-activity"></i>
            </div>
            <span>Nutrition<span style={{ color: 'var(--color-primary-light)' }}>Hub</span></span>
          </a>

          <div className="d-flex align-items-center gap-2">
            {user ? (
              <div className="d-flex align-items-center gap-2 flex-wrap">
                <button className={`btn btn-sm ${currentView === 'dashboard' ? 'btn-wellness-primary' : 'btn-wellness-outline'}`} onClick={() => setCurrentView('dashboard')}>
                  <i className="bi bi-grid-1x2 me-1"></i> Dashboard
                </button>
                <button className={`btn btn-sm ${currentView === 'wellness' ? 'btn-wellness-primary' : 'btn-wellness-outline'}`} onClick={() => setCurrentView('wellness')}>
                  <i className="bi bi-heart-pulse me-1"></i> Wellness Hub
                </button>
                <button className={`btn btn-sm ${currentView === 'activity' ? 'btn-wellness-primary' : 'btn-wellness-outline'}`} onClick={() => setCurrentView('activity')}>
                  <i className="bi bi-person-walking me-1"></i> Activity
                </button>
                <button className={`btn btn-sm ${currentView === 'assistant' ? 'btn-wellness-primary' : 'btn-wellness-outline'}`} onClick={() => setCurrentView('assistant')}>
                  <i className="bi bi-stars me-1 text-warning"></i> AI Assistant
                </button>
                <button className={`btn btn-sm ${currentView === 'reports' ? 'btn-wellness-primary' : 'btn-wellness-outline'}`} onClick={() => setCurrentView('reports')}>
                  <i className="bi bi-bar-chart-line me-1"></i> Reports
                </button>
                <button className={`btn btn-sm ${currentView === 'profile' ? 'btn-wellness-primary' : 'btn-wellness-outline'}`} onClick={() => setCurrentView('profile')}>
                  <i className="bi bi-gear me-1"></i> Settings
                </button>
                <button className="btn btn-sm btn-outline-danger rounded-pill" onClick={() => handleLogout()}>
                  <i className="bi bi-box-arrow-right"></i>
                </button>
              </div>
            ) : (
              <div className="d-flex gap-2">
                <button className="btn-wellness-outline btn-sm" onClick={() => setCurrentView('login')}>Sign In</button>
                <button className="btn-wellness-primary btn-sm" onClick={() => setCurrentView('register')}>Get Started</button>
              </div>
            )}
          </div>
        </div>
      </nav>

      {/* Flash Alert Toast */}
      {toastMessage && (
        <div className="container mt-3">
          <div className={`alert alert-${toastMessage.type === 'error' ? 'danger' : (toastMessage.type === 'info' ? 'info' : 'success')} alert-dismissible fade show rounded-4 shadow-sm border-0`}>
            <i className={`bi ${toastMessage.type === 'error' ? 'bi-exclamation-triangle-fill' : 'bi-check-circle-fill'} me-2`}></i> {toastMessage.msg}
          </div>
        </div>
      )}

      {/* Main View Switcher */}
      <main className="min-vh-100 pb-5">
        {currentView === 'landing' && <LandingPage onNavigate={setCurrentView} />}
        {currentView === 'login' && <LoginPage onLogin={handleLogin} onNavigate={setCurrentView} />}
        {currentView === 'register' && <RegisterPage onLogin={handleLogin} onNavigate={setCurrentView} />}
        {currentView === 'onboarding' && <OnboardingPage user={user} token={token} apiFetch={apiFetch} showToast={showToast} onComplete={() => { setUser(prev => { const next = { ...prev, onboardingCompleted: true }; localStorage.setItem('nutritionhub_user', JSON.stringify(next)); return next; }); setCurrentView('dashboard'); }} />}
        {currentView === 'dashboard' && (
          <DashboardView 
            data={dashboardData}
            loading={loading}
            apiFetch={apiFetch}
            onOpenMeal={() => setShowMealModal(true)}
            onOpenExercise={() => setShowExerciseModal(true)}
            onOpenHabit={() => setShowHabitModal(true)}
            onQuickWater={async () => {
              try {
                const res = await apiFetch('/wellness/water', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ amountMl: 250 })
                });
                const json = await res.json();
                if (res.ok && json.success) {
                  fetchDashboardData();
                  showToast('+250ml water logged!');
                } else {
                  showToast(json.message || 'Unable to log water.', 'error');
                }
              } catch (e) {
                showToast('Network error while logging water.', 'error');
              }
            }}
            onToggleHabit={async (id) => {
              try {
                const res = await apiFetch(`/wellness/habits/${id}/toggle`, {
                  method: 'POST'
                });
                if (res.ok) {
                  fetchDashboardData();
                } else {
                  const json = await res.json().catch(() => ({}));
                  showToast(json.message || 'Unable to update habit.', 'error');
                }
              } catch (e) {
                showToast('Network error while updating habit.', 'error');
              }
            }}
          />
        )}
        {currentView === 'wellness' && (
          <WellnessHubView 
            data={dashboardData}
            apiFetch={apiFetch}
            showToast={showToast}
            onOpenMeal={() => setShowMealModal(true)}
            onOpenExercise={() => setShowExerciseModal(true)}
            onOpenHabit={() => setShowHabitModal(true)}
            onRefresh={fetchDashboardData}
          />
        )}
        {currentView === 'activity' && <ActivityTrackerView apiFetch={apiFetch} showToast={showToast} onRefresh={fetchDashboardData} />}
        {currentView === 'assistant' && <AIAssistantView apiFetch={apiFetch} user={user} data={dashboardData} />}
        {currentView === 'reports' && <ReportsView apiFetch={apiFetch} />}
        {currentView === 'profile' && <ProfileView apiFetch={apiFetch} user={user} showToast={showToast} />}
      </main>

      {/* Modals */}
      {showMealModal && (
        <MealModal 
          apiFetch={apiFetch}
          onClose={() => setShowMealModal(false)} 
          onSave={async (mealData) => {
            try {
              const res = await apiFetch('/wellness/meals', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(mealData)
              });
              const json = await res.json();
              if (res.ok && json.success) {
                fetchDashboardData();
                showToast(`Logged meal: ${json.meal?.mealName || mealData.mealName}!`);
                setShowMealModal(false);
              } else {
                showToast(json.message || 'Unable to save meal.', 'error');
              }
            } catch (e) {
              showToast('Network error while saving meal.', 'error');
            }
          }}
        />
      )}

      {showExerciseModal && (
        <ExerciseModal 
          onClose={() => setShowExerciseModal(false)}
          onSave={async (exData) => {
            try {
              const res = await apiFetch('/wellness/exercise', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(exData)
              });
              const json = await res.json();
              if (res.ok && json.success) {
                fetchDashboardData();
                showToast(`Logged workout: ${exData.activityName}!`);
                setShowExerciseModal(false);
              } else {
                showToast(json.message || 'Unable to save workout.', 'error');
              }
            } catch (e) {
              showToast('Network error while saving workout.', 'error');
            }
          }}
        />
      )}

      {showHabitModal && (
        <HabitModal 
          onClose={() => setShowHabitModal(false)}
          onSave={async (hData) => {
            try {
              const res = await apiFetch('/wellness/habits', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(hData)
              });
              const json = await res.json();
              if (res.ok && json.success) {
                fetchDashboardData();
                showToast(`Added habit: ${hData.name}!`);
                setShowHabitModal(false);
              } else {
                showToast(json.message || 'Unable to create habit.', 'error');
              }
            } catch (e) {
              showToast('Network error while creating habit.', 'error');
            }
          }}
        />
      )}

      {/* Footer */}
      <footer className="nutri-footer">
        <div className="container">
          <div className="row g-4 mb-4">
            <div className="col-lg-4 col-md-6">
              <div className="d-flex align-items-center gap-2 mb-3">
                <div className="brand-icon-leaf">
                  <i className="bi bi-activity"></i>
                </div>
                <h4 className="text-white mb-0">NutritionHub</h4>
              </div>
              <p className="text-white-50 mb-3" style={{ fontSize: '0.92rem' }}>
                One cohesive wellness platform that turns your steps, meals, water, sleep, and habits into personalized AI guidance and timely WhatsApp reminders.
              </p>
              <div className="d-flex gap-3">
                <a href="https://www.instagram.com/nutritionhub693/" target="_blank" rel="noopener noreferrer" className="text-white fs-5 instagram-footer-link" aria-label="Visit NutritionHub on Instagram">
  <svg xmlns="http://www.w3.org/2000/svg" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="5"></rect>
    <circle cx="12" cy="12" r="4"></circle>
    <circle cx="17.5" cy="6.5" r="0.8" fill="currentColor" stroke="none"></circle>
  </svg>
</a>
              </div>
            </div>

            <div className="col-lg-2 col-md-6 col-6">
              <h6 className="text-white mb-3 text-uppercase fw-bold" style={{ fontSize: '0.82rem' }}>Platform</h6>
              <ul className="list-unstyled mb-0" style={{ fontSize: '0.88rem', lineHeight: '2' }}>
                <li><a href="#" onClick={(e) => { e.preventDefault(); setCurrentView(user ? 'dashboard' : 'landing'); }} className="text-white-50">Home &amp; Overview</a></li>
                <li><a href="#" onClick={(e) => { e.preventDefault(); setCurrentView(user ? 'wellness' : 'register'); }} className="text-white-50">Wellness Hub</a></li>
                <li><a href="#" onClick={(e) => { e.preventDefault(); setCurrentView(user ? 'activity' : 'register'); }} className="text-white-50">Activity Tracker</a></li>
                <li><a href="#" onClick={(e) => { e.preventDefault(); setCurrentView(user ? 'assistant' : 'register'); }} className="text-white-50">AI Wellness Coach</a></li>
              </ul>
            </div>

            <div className="col-lg-3 col-md-6 col-6">
              <h6 className="text-white mb-3 text-uppercase fw-bold" style={{ fontSize: '0.82rem' }}>Wellness Features</h6>
              <ul className="list-unstyled mb-0" style={{ fontSize: '0.88rem', lineHeight: '2' }}>
                <li><span className="text-white-50">Calorie &amp; Meal Logging</span></li>
                <li><span className="text-white-50">Hydration &amp; Habit Streaks</span></li>
                <li><span className="text-white-50">WhatsApp Wellness Nudges</span></li>
                <li><span className="text-white-50">Weekly Progress Reports</span></li>
              </ul>
            </div>

            <div className="col-lg-3 col-md-6">
              <h6 className="text-white mb-3 text-uppercase fw-bold" style={{ fontSize: '0.82rem' }}>Trust &amp; Privacy</h6>
              <div className="p-3 rounded-3" style={{ background: 'rgba(255,255,255,0.06)', fontSize: '0.85rem' }}>
                <div className="fw-bold text-white mb-1">Lifestyle Guidance Only</div>
                <p className="text-white-50 mb-0" style={{ fontSize: '0.82rem' }}>
                  NutritionHub supports everyday habits and nutrition awareness. It does not provide medical diagnoses or clinical advice.
                </p>
              </div>
            </div>
          </div>

          <hr style={{ borderColor: 'rgba(255,255,255,0.12)' }} />
          <div className="d-flex flex-column flex-md-row justify-content-between align-items-center gap-2 small text-white-50">
            <div>&copy; 2026 NutritionHub. Your Health. In Harmony.</div>
            <div>Privacy-first personal wellness tracking</div>
          </div>
        </div>
      </footer>
    </div>
  );
}

// ----------------------------------------------------------------------
// SUB-COMPONENTS
// ----------------------------------------------------------------------

// 1. Landing Page
function LandingPage({ onNavigate }) {
  return (
    <div>
      <section className="hero-section">
        <div className="container">
          <div className="row align-items-center g-5">
            <div className="col-lg-6">
              <span className="hero-tag">PERSONALIZED WELLNESS · AI LIFESTYLE COACH</span>
              <h1 className="hero-title">
                Your Health.<br />
                <span style={{ color: 'var(--color-primary-light)' }}>In Harmony.</span>
              </h1>
              <p className="hero-subtitle">
                One web platform that turns your steps, meals, water, sleep, and habits into personalized AI insights, paired with timely WhatsApp reminders.
              </p>
              <div className="d-flex flex-wrap gap-3 align-items-center mb-4">
                <button onClick={() => onNavigate('register')} className="btn-wellness-primary btn-lg">
                  Get Started Free <i className="bi bi-arrow-right"></i>
                </button>
                <button onClick={() => onNavigate('login')} className="btn-wellness-outline btn-lg">
                  Sign In
                </button>
              </div>
              <div className="d-flex align-items-center gap-3 text-muted small flex-wrap">
                <span><i className="bi bi-check-circle-fill text-success"></i> Daily Activity Sync</span>
                <span><i className="bi bi-check-circle-fill text-success"></i> WhatsApp Reminders</span>
                <span><i className="bi bi-check-circle-fill text-success"></i> AI Lifestyle Insights</span>
              </div>
            </div>

            {/* Wellness Dashboard Preview */}
            <div className="col-lg-6">
              <div className="wellness-card p-4 shadow-lg position-relative" style={{ background: '#FFFFFF', border: '1.5px solid #E1EFE4' }}>
                <div className="d-flex justify-content-between align-items-center mb-3">
                  <span className="badge-lime">TODAY'S HARMONY</span>
                  <span className="badge bg-light text-success border px-3 py-1 rounded-pill">
                    <i className="bi bi-broadcast text-success me-1"></i> Live Synced
                  </span>
                </div>

                <div className="row align-items-center g-3 my-2">
                  <div className="col-sm-5 text-center">
                    <div className="wellness-rings-container">
                      <svg width="200" height="200" viewBox="0 0 200 200">
                        <circle cx="100" cy="100" r="80" stroke="#E6EFE8" strokeWidth="12" fill="none" />
                        <circle cx="100" cy="100" r="62" stroke="#E6EFE8" strokeWidth="12" fill="none" />
                        <circle cx="100" cy="100" r="44" stroke="#E6EFE8" strokeWidth="12" fill="none" />

                        <circle cx="100" cy="100" r="80" stroke="#A3E635" strokeWidth="12" fill="none" strokeLinecap="round" strokeDasharray="502" strokeDashoffset="140" transform="rotate(-90 100 100)" />
                        <circle cx="100" cy="100" r="62" stroke="#2D5A43" strokeWidth="12" fill="none" strokeLinecap="round" strokeDasharray="390" strokeDashoffset="164" transform="rotate(-90 100 100)" />
                        <circle cx="100" cy="100" r="44" stroke="#84A98C" strokeWidth="12" fill="none" strokeLinecap="round" strokeDasharray="276" strokeDashoffset="28" transform="rotate(-90 100 100)" />
                      </svg>
                    </div>
                  </div>

                  <div className="col-sm-7">
                    <div className="d-flex flex-column gap-2 small">
                      <div className="p-2 rounded bg-light border d-flex justify-content-between">
                        <span><span style={{ color: '#A3E635' }}>â—</span> Steps</span>
                        <strong className="text-success">6,900 / 9,000 (72%)</strong>
                      </div>
                      <div className="p-2 rounded bg-light border d-flex justify-content-between">
                        <span><span style={{ color: '#2D5A43' }}>â—</span> Meals</span>
                        <strong style={{ color: '#2D5A43' }}>1,480 / 1,900 kcal (58%)</strong>
                      </div>
                      <div className="p-2 rounded bg-light border d-flex justify-content-between">
                        <span><span style={{ color: '#84A98C' }}>â—</span> Water</span>
                        <strong className="text-primary">5 of 8 Glasses (90%)</strong>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="p-3 bg-light rounded-3 border mt-3 d-flex justify-content-between align-items-center">
                  <div>
                    <div className="text-muted text-uppercase fw-bold" style={{ fontSize: '0.72rem' }}>LUNCH · 1:10 PM</div>
                    <div className="fw-bold text-dark">Chicken karahi + roti</div>
                    <div className="text-muted small">42g Protein · 68g Carbs · 18g Fat</div>
                  </div>
                  <span className="badge bg-warning-subtle text-dark fs-6 px-3 py-1 rounded-pill fw-bold">540 kcal</span>
                </div>

                <div className="mt-3 p-3 rounded-3" style={{ background: '#1B3B2B', color: '#fff' }}>
                  <div className="d-flex align-items-center gap-2 mb-1">
                    <i className="bi bi-stars" style={{ color: '#A3E635' }}></i>
                    <span className="fw-bold text-uppercase" style={{ fontSize: '0.75rem', color: '#A3E635' }}>AI INSIGHT</span>
                  </div>
                  <p className="mb-0 text-white-50 small">
                    Steps are below your weekly average. A 15-minute walk after lunch would close the gap.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Problem & Solution */}
      <section className="py-5 bg-white">
        <div className="container py-3">
          <div className="row g-4 align-items-center">
            <div className="col-lg-6">
              <span className="badge-wellness mb-2">BUILT FOR DAILY BALANCE</span>
              <h2 className="fw-bold mb-3">Designed specifically for individual wellness</h2>
              <p className="text-muted">
                NutritionHub unites daily activity, meal logging, hydration, and habit streaks in one place, turning your logs into personalized AI guidance and gentle WhatsApp check-ins.
              </p>
              <div className="row g-3">
                <div className="col-6">
                  <div className="p-3 border rounded-3 bg-light">
                    <div className="fw-bold text-success mb-1"><i className="bi bi-whatsapp"></i> WhatsApp Nudges</div>
                    <p className="small text-muted mb-0">Opt-in reminders and milestone alerts delivered straight to your phone.</p>
                  </div>
                </div>
                <div className="col-6">
                  <div className="p-3 border rounded-3 bg-light">
                    <div className="fw-bold text-success mb-1"><i className="bi bi-bell"></i> Smart Check-Ins</div>
                    <p className="small text-muted mb-0">Stay consistent with personalized meal, calorie, and activity reminders.</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="col-lg-6">
              <div className="p-4 p-md-5 rounded-4" style={{ background: 'linear-gradient(135deg, #1B3B2B 0%, #2D5A43 100%)', color: '#fff' }}>
                <span className="badge-lime mb-2">RESPONSIBLE BOUNDARY</span>
                <h3 className="text-white fw-bold mb-3">Lifestyle Companion, Not a Doctor</h3>
                <p className="text-white-50 mb-3 small">
                  NutritionHub Assistant is strictly designed as an encouraging lifestyle companion. It reinforces positive habits like hydration, steps, and meal logging. It is NOT a clinical medical diagnostic tool or gym management platform.
                </p>
                <button onClick={() => onNavigate('register')} className="btn-lime-pill">
                  Start Your Journey <i className="bi bi-arrow-right"></i>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

// 2. Login Page
function LoginPage({ onLogin, onNavigate }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (res.ok && data.success && data.token) {
        onLogin(data.user, data.token);
      } else {
        setError(data.message || 'Invalid email or password.');
      }
    } catch (err) {
      setError('Unable to reach the NutritionHub server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="container py-5">
      <div className="row justify-content-center">
        <div className="col-md-6 col-lg-5">
          <div className="wellness-card p-4 p-md-5 shadow-sm">
            <div className="text-center mb-4">
              <div className="brand-icon-leaf mx-auto mb-3" style={{ width: 48, height: 48, fontSize: '1.4rem' }}>
                <i className="bi bi-activity"></i>
              </div>
              <h3 className="fw-bold mb-1">Welcome Back</h3>
              <p className="text-muted small">Sign into your NutritionHub account</p>
            </div>

            {error && (
              <div className="alert alert-danger py-2 small rounded-3" role="alert">
                <i className="bi bi-exclamation-circle me-1"></i> {error}
              </div>
            )}

            <form onSubmit={handleSubmit}>
              <div className="mb-3">
                <label className="form-label small fw-semibold text-muted">Email Address</label>
                <input type="email" className="form-control form-control-wellness" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required />
              </div>

              <div className="mb-4">
                <label className="form-label small fw-semibold text-muted">Password</label>
                <div className="password-field-wrapper">
                  <input type={showPassword ? 'text' : 'password'} className="form-control form-control-wellness pe-5" placeholder="Enter your password" value={password} onChange={e => setPassword(e.target.value)} required />
                  <button type="button" className="password-toggle-btn" onClick={() => setShowPassword(!showPassword)}>
                    <i className={`bi ${showPassword ? 'bi-eye-slash' : 'bi-eye'}`}></i>
                  </button>
                </div>
              </div>

              <button type="submit" disabled={submitting} className="btn-wellness-primary w-100 justify-content-center py-2 mb-3">
                {submitting ? 'Signing In...' : 'Sign In'} <i className="bi bi-arrow-right"></i>
              </button>
            </form>

            <div className="text-center small text-muted">
              Don't have an account? <a href="#" onClick={(e) => { e.preventDefault(); onNavigate('register'); }} className="fw-bold text-success">Create Free Account</a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// 3. Register Page
function RegisterPage({ onLogin, onNavigate }) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          email,
          password,
          whatsappNumber: whatsappNumber.trim(),
          whatsappOptIn,
          timezone: getBrowserTimezone()
        })
      });
      const data = await res.json();
      if (res.ok && data.success && data.token) {
        onLogin(data.user, data.token);
      } else {
        setError(data.message || 'Unable to create account.');
      }
    } catch (err) {
      setError('Unable to reach the NutritionHub server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="container py-5">
      <div className="row justify-content-center">
        <div className="col-md-6 col-lg-5">
          <div className="wellness-card p-4 p-md-5 shadow-sm">
            <div className="text-center mb-4">
              <div className="brand-icon-leaf mx-auto mb-3" style={{ width: 48, height: 48, fontSize: '1.4rem' }}>
                <i className="bi bi-person-plus"></i>
              </div>
              <h3 className="fw-bold mb-1">Create Account</h3>
              <p className="text-muted small">Begin your NutritionHub wellness journey</p>
            </div>

            {error && (
              <div className="alert alert-danger py-2 small rounded-3" role="alert">
                <i className="bi bi-exclamation-circle me-1"></i> {error}
              </div>
            )}

            <form onSubmit={handleSubmit}>
              <div className="mb-3">
                <label className="form-label small fw-semibold text-muted">Full Name</label>
                <input type="text" className="form-control form-control-wellness" placeholder="Your full name" value={fullName} onChange={e => setFullName(e.target.value)} required />
              </div>

              <div className="mb-3">
                <label className="form-label small fw-semibold text-muted">Email Address</label>
                <input type="email" className="form-control form-control-wellness" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required />
              </div>

              <div className="mb-3">
                <label className="form-label small fw-semibold text-muted">Password</label>
                <input type="password" minLength="6" className="form-control form-control-wellness" placeholder="Minimum 6 characters" value={password} onChange={e => setPassword(e.target.value)} required />
              </div>

              <div className="mb-3">
                <label className="form-label small fw-semibold text-muted">WhatsApp Number (Optional)</label>
                <input type="text" className="form-control form-control-wellness" placeholder="+15551234567" value={whatsappNumber} onChange={e => setWhatsappNumber(e.target.value)} />
              </div>

              <div className="form-check form-switch mb-4">
                <input className="form-check-input" type="checkbox" id="regWhatsappOpt" checked={whatsappOptIn} onChange={e => setWhatsappOptIn(e.target.checked)} />
                <label className="form-check-label small text-muted" htmlFor="regWhatsappOpt">
                  Send me welcome &amp; wellness notifications on WhatsApp
                </label>
              </div>

              <button type="submit" disabled={submitting} className="btn-wellness-primary w-100 justify-content-center py-2 mb-3">
                {submitting ? 'Creating Account...' : 'Continue to Onboarding'} <i className="bi bi-arrow-right"></i>
              </button>
            </form>

            <div className="text-center small text-muted">
              Already registered? <a href="#" onClick={(e) => { e.preventDefault(); onNavigate('login'); }} className="fw-bold text-success">Sign In</a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// 4. Onboarding Page (4-Step Wizard)
function OnboardingPage({ user, token, apiFetch, showToast, onComplete }) {
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState({
    fullName: user?.fullName || '',
    age: 25,
    gender: 'Prefer not to say',
    heightCm: 170,
    weightKg: 65,
    activityLevel: 'Moderate',
    lifestylePreferences: 'Balanced meals, evening walks',
    timezone: getBrowserTimezone(),
    dailySteps: 9000,
    dailyWaterMl: 2000,
    dailyCalories: 1900,
    sleepHours: 8.0,
    whatsappNumber: '',
    whatsappOptIn: false,
    calorieReminderTime: '20:00'
  });

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
  };

  const handleFinish = async () => {
    setSaving(true);
    try {
      const res = await apiFetch('/auth/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (showToast) showToast('Onboarding complete! Welcome to NutritionHub.');
        onComplete();
      } else {
        if (showToast) showToast(data.message || 'Please check your onboarding details.', 'error');
      }
    } catch (e) {
      if (showToast) showToast('Unable to save onboarding settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="container py-5">
      <div className="row justify-content-center">
        <div className="col-lg-8">
          <div className="step-wizard-indicator mb-4">
            <div className={`step-item ${step === 1 ? 'active' : (step > 1 ? 'completed' : '')}`}>
              <div className="step-number">1</div>
              <div className="small fw-semibold text-muted">Profile</div>
            </div>
            <div className={`step-item ${step === 2 ? 'active' : (step > 2 ? 'completed' : '')}`}>
              <div className="step-number">2</div>
              <div className="small fw-semibold text-muted">Goals</div>
            </div>
            <div className={`step-item ${step === 3 ? 'active' : (step > 3 ? 'completed' : '')}`}>
              <div className="step-number">3</div>
              <div className="small fw-semibold text-muted">WhatsApp</div>
            </div>
            <div className={`step-item ${step === 4 ? 'active' : ''}`}>
              <div className="step-number">4</div>
              <div className="small fw-semibold text-muted">Tracker</div>
            </div>
          </div>

          <div className="wellness-card p-4 p-md-5 shadow-sm">
            {step === 1 && (
              <div>
                <span className="badge-wellness mb-2">STEP 1 OF 4</span>
                <h3 className="fw-bold mb-3">Tell us about yourself</h3>
                <div className="row g-3 mb-4">
                  <div className="col-md-6">
                    <label className="form-label small text-muted fw-semibold">Full Name</label>
                    <input type="text" className="form-control form-control-wellness" name="fullName" value={formData.fullName} onChange={handleChange} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small text-muted fw-semibold">Age</label>
                    <input type="number" className="form-control form-control-wellness" name="age" value={formData.age} onChange={handleChange} />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label small text-muted fw-semibold">Gender</label>
                    <select className="form-select form-select-wellness" name="gender" value={formData.gender} onChange={handleChange}>
                      <option value="Female">Female</option>
                      <option value="Male">Male</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div className="col-md-4">
                    <label className="form-label small text-muted fw-semibold">Height (cm)</label>
                    <input type="number" className="form-control form-control-wellness" name="heightCm" value={formData.heightCm} onChange={handleChange} />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label small text-muted fw-semibold">Weight (kg)</label>
                    <input type="number" className="form-control form-control-wellness" name="weightKg" value={formData.weightKg} onChange={handleChange} />
                  </div>
                </div>
                <div className="d-flex justify-content-end">
                  <button className="btn-wellness-primary" onClick={() => setStep(2)}>Next: Goals <i className="bi bi-arrow-right"></i></button>
                </div>
              </div>
            )}

            {step === 2 && (
              <div>
                <span className="badge-wellness mb-2">STEP 2 OF 4</span>
                <h3 className="fw-bold mb-3">Set your daily targets</h3>
                <div className="row g-3 mb-4">
                  <div className="col-md-6">
                    <label className="form-label small text-muted fw-semibold">Daily Steps Target</label>
                    <input type="number" className="form-control form-control-wellness" name="dailySteps" value={formData.dailySteps} onChange={handleChange} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small text-muted fw-semibold">Daily Water (ml)</label>
                    <input type="number" className="form-control form-control-wellness" name="dailyWaterMl" value={formData.dailyWaterMl} onChange={handleChange} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small text-muted fw-semibold">Daily Calories (kcal)</label>
                    <input type="number" className="form-control form-control-wellness" name="dailyCalories" value={formData.dailyCalories} onChange={handleChange} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small text-muted fw-semibold">Nightly Sleep (hours)</label>
                    <input type="number" step="0.5" className="form-control form-control-wellness" name="sleepHours" value={formData.sleepHours} onChange={handleChange} />
                  </div>
                </div>
                <div className="d-flex justify-content-between">
                  <button className="btn-wellness-outline" onClick={() => setStep(1)}><i className="bi bi-arrow-left"></i> Back</button>
                  <button className="btn-wellness-primary" onClick={() => setStep(3)}>Next: Reminders <i className="bi bi-arrow-right"></i></button>
                </div>
              </div>
            )}

            {step === 3 && (
              <div>
                <span className="badge-wellness mb-2">STEP 3 OF 4</span>
                <h3 className="fw-bold mb-3">WhatsApp Wellness Reminders</h3>
                <div className="p-3 mb-3 rounded-3" style={{ background: '#E8F5E9', borderLeft: '4px solid #25D366' }}>
                  <div className="fw-bold text-success mb-1"><i className="bi bi-whatsapp"></i> Optional WhatsApp Notifications</div>
                  <p className="small text-muted mb-0">Opt in to receive NutritionHub reminders if you haven't logged meals by your check-in time, or when you reach fitness milestones.</p>
                </div>

                <div className="mb-3">
                  <label className="form-label small text-muted fw-semibold">WhatsApp Number (with country code)</label>
                  <input type="text" className="form-control form-control-wellness" name="whatsappNumber" value={formData.whatsappNumber} onChange={handleChange} placeholder="+1 555 010 9999" />
                </div>

                <div className="form-check form-switch mb-3">
                  <input className="form-check-input" type="checkbox" id="wahaOpt" name="whatsappOptIn" checked={formData.whatsappOptIn} onChange={handleChange} />
                  <label className="form-check-label fw-bold" htmlFor="wahaOpt">Opt-in to WhatsApp Reminders</label>
                </div>

                <div className="mb-4">
                  <label className="form-label small text-muted fw-semibold">Calorie Check-in Time</label>
                  <input type="time" className="form-control form-control-wellness" name="calorieReminderTime" value={formData.calorieReminderTime} onChange={handleChange} />
                </div>

                <div className="d-flex justify-content-between">
                  <button className="btn-wellness-outline" onClick={() => setStep(2)}><i className="bi bi-arrow-left"></i> Back</button>
                  <button className="btn-wellness-primary" onClick={() => setStep(4)}>Next: Tracker <i className="bi bi-arrow-right"></i></button>
                </div>
              </div>
            )}

            {step === 4 && (
              <div>
                <span className="badge-wellness mb-2">STEP 4 OF 4</span>
                <h3 className="fw-bold mb-3">Connect Health Data</h3>
                <div className="p-4 border rounded-4 text-center bg-light mb-4">
                  <i className="bi bi-heart-pulse fs-1 text-success mb-2 d-block"></i>
                  <h5 className="fw-bold">Automatic Android Step Tracking</h5>
                  <p className="text-muted small mb-2">
                    NutritionHub can automatically track steps using your Android phone's built-in step counter through the NutritionHub Companion App. After setup, open the app, sign in, grant Activity Recognition permission, and explicitly enable tracking. You can also enter daily steps manually on the <strong>Activity</strong> page.
                  </p>
                  <span className="badge bg-light text-muted border px-3 py-1 rounded-pill">Optional · Requires Your Permission and Explicit Activation</span>
                </div>

                <div className="d-flex justify-content-between align-items-center">
                  <button className="btn-wellness-outline" onClick={() => setStep(3)}><i className="bi bi-arrow-left"></i> Back</button>
                  <button className="btn-wellness-primary" disabled={saving} onClick={handleFinish}>
                    {saving ? 'Saving...' : 'Complete Setup'} <i className="bi bi-check2-circle"></i>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const TIP_CATEGORY_META = {
  Nutrition: { icon: 'bi-egg-fried', tone: 'nutrition' },
  Hydration: { icon: 'bi-droplet-half', tone: 'hydration' },
  Fitness: { icon: 'bi-person-walking', tone: 'fitness' },
  Sleep: { icon: 'bi-moon-stars', tone: 'sleep' },
  'Healthy Lifestyle': { icon: 'bi-heart-pulse', tone: 'lifestyle' }
};

function DailyHealthTipsPanel({ apiFetch }) {
  const [payload, setPayload] = useState(null);
  const [category, setCategory] = useState('Nutrition');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch('/tips/daily');
        const json = await res.json();
        if (!res.ok || !json.success) {
          if (!cancelled) setError(json.message || 'Daily tips are unavailable right now.');
          return;
        }
        if (!cancelled) {
          setPayload(json);
          if (json.featured?.category) setCategory(json.featured.category);
        }
      } catch (e) {
        if (!cancelled) setError('Daily tips could not be loaded.');
      }
    })();
    return () => { cancelled = true; };
  }, [apiFetch]);

  const featured = payload?.featured;
  const meta = TIP_CATEGORY_META[featured?.category] || TIP_CATEGORY_META.Nutrition;
  const browse = payload?.byCategory?.[category] || [];

  return (
    <section className="daily-tips-panel mb-4" aria-label="Daily Health Tips">
      <div className="d-flex flex-wrap justify-content-between align-items-end gap-2 mb-3">
        <div>
          <div className="daily-tips-kicker">Daily Health Tips</div>
          <h3 className="fw-bold mb-0">One useful idea for today</h3>
        </div>
        <div className="small text-muted">
          {payload?.date ? <>Chosen for <strong>{payload.date}</strong> · stays the same all day</> : 'Loading todayâ€™s tip'}
        </div>
      </div>

      {error && <div className="small text-danger mb-2">{error}</div>}

      <div className="row g-3">
        <div className="col-lg-6">
          <article className={`daily-tip-feature tone-${meta.tone}`}>
            <div className="d-flex align-items-center gap-2 mb-2">
              <span className="daily-tip-icon"><i className={`bi ${featured?.icon || meta.icon}`}></i></span>
              <span className="daily-tip-category">{featured?.category || 'Wellness'}</span>
            </div>
            <h4 className="fw-bold mb-2">{featured?.title || 'Loading todayâ€™s featured tipâ€¦'}</h4>
            <p className="mb-0">{featured?.body || 'A practical nutrition, hydration, fitness, sleep, or lifestyle tip will appear here.'}</p>

            <div className="daily-tip-instagram-cta">
              <div className="daily-tip-instagram-label">
                Daily Health Tips visit:
              </div>
              <a
                href="https://www.instagram.com/nutritionhub693/"
                target="_blank"
                rel="noopener noreferrer"
                className="daily-tip-instagram-link"
                aria-label="Visit NutritionHub on Instagram"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="3" width="18" height="18" rx="5"></rect>
                  <circle cx="12" cy="12" r="4"></circle>
                  <circle cx="17.5" cy="6.5" r="0.8" fill="currentColor" stroke="none"></circle>
                </svg>
                Follow @nutritionhub693
              </a>
            </div>
          </article>
        </div>
        <div className="col-lg-6">
          <div className="daily-tip-browse h-100">
            <div className="d-flex flex-wrap gap-2 mb-3">
              {(payload?.categories || Object.keys(TIP_CATEGORY_META)).map((name) => (
                <button
                  key={name}
                  type="button"
                  className={`tip-category-chip ${category === name ? 'active' : ''}`}
                  onClick={() => setCategory(name)}
                >
                  <i className={`bi ${TIP_CATEGORY_META[name]?.icon || 'bi-stars'} me-1`}></i>
                  {name}
                </button>
              ))}
            </div>
            <div className="d-flex flex-column gap-2">
              {browse.map((tip) => (
                <div key={tip.id} className={`daily-tip-row ${tip.id === featured?.id ? 'is-featured' : ''}`}>
                  <div className="fw-semibold small">{tip.title}</div>
                  <div className="text-muted" style={{ fontSize: '0.82rem' }}>{tip.body}</div>
                </div>
              ))}
              {browse.length === 0 && <div className="small text-muted">Tips for this category will show after they load.</div>}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// 5. Dashboard View
function DashboardView({ data, loading, apiFetch, onOpenMeal, onOpenExercise, onOpenHabit, onQuickWater, onToggleHabit }) {
  const viewData = (data && data.activity && data.percentages && data.goals && data.nutrition && data.water && data.exercise && data.meals && data.habits) ? data : EMPTY_WELLNESS_DATA;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  if (loading && viewData === EMPTY_WELLNESS_DATA) {
    return (
      <div className="container py-5 text-center text-muted">
        <span className="spinner-border text-success mb-2"></span>
        <div className="small">Loading your NutritionHub dashboard...</div>
      </div>
    );
  }

  return (
    <div className="container py-4">
      {/* Welcome */}
      <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 mb-4">
        <div>
          <div className="d-flex align-items-center gap-2 mb-1">
            <h2 className="fw-bold mb-0">{greeting}, {viewData.profile?.fullName?.split(' ')[0] || 'there'}! ✨</h2>
            <span className="badge-lime d-none d-sm-inline-flex">In Harmony</span>
          </div>
          <p className="text-muted small mb-0">
            <i className="bi bi-calendar3 me-1"></i> Today · "Small, steady choices build lifelong wellness."
          </p>
        </div>

        <div className="d-flex gap-2">
          <button className="btn btn-sm btn-outline-success rounded-pill px-3 fw-semibold" onClick={onOpenMeal}>
            <i className="bi bi-egg-fried me-1"></i> Log Meal
          </button>
          <button className="btn btn-sm btn-outline-primary rounded-pill px-3 fw-semibold" onClick={onQuickWater}>
            <i className="bi bi-droplet me-1"></i> +1 Water (250ml)
          </button>
          <button className="btn btn-sm btn-outline-dark rounded-pill px-3 fw-semibold" onClick={onOpenExercise}>
            <i className="bi bi-stopwatch me-1"></i> Log Workout
          </button>
        </div>
      </div>

      <DailyHealthTipsPanel apiFetch={apiFetch} />

      {/* AI Insight Banner */}
      <div className="ai-insight-banner mb-4">
        <div className="d-flex align-items-start gap-3">
          <div className="rounded-circle p-2 d-flex align-items-center justify-content-center flex-shrink-0" style={{ background: 'rgba(163, 230, 53, 0.2)', color: 'var(--color-lime-accent)', width: 44, height: 44 }}>
            <i className="bi bi-stars fs-5"></i>
          </div>
          <div>
            <div className="d-flex align-items-center justify-content-between mb-1">
              <span className="fw-bold text-uppercase" style={{ fontSize: '0.78rem', letterSpacing: '0.1em', color: 'var(--color-lime-accent)' }}>NUTRITIONHUB AI INSIGHT</span>
            </div>
            <p className="mb-0 text-white" style={{ fontSize: '0.96rem', lineHeight: '1.5' }}>
              {viewData.aiInsight}
            </p>
          </div>
        </div>
      </div>

      {/* Progress Cards */}
      <div className="row g-4 mb-4">
        <div className="col-lg-3 col-6">
          <div className="wellness-card p-3">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <span className="text-muted small fw-semibold">STEPS</span>
              <div className="stat-icon-wrapper stat-icon-steps" style={{ width: 32, height: 32, fontSize: '0.9rem' }}>
                <i className="bi bi-person-walking"></i>
              </div>
            </div>
            <div className="fw-bold fs-4 text-dark mb-1">{viewData.activity.steps.toLocaleString()}</div>
            <div className="progress progress-wellness mb-1">
              <div className="progress-bar progress-bar-steps" style={{ width: `${viewData.percentages.steps}%` }}></div>
            </div>
            <div className="d-flex justify-content-between small text-muted">
              <span className="text-success fw-bold">{viewData.percentages.steps}% Met</span>
              <span>{(viewData.goals.dailySteps - viewData.activity.steps).toLocaleString()} left</span>
            </div>
          </div>
        </div>

        <div className="col-lg-3 col-6">
          <div className="wellness-card p-3">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <span className="text-muted small fw-semibold">CALORIES</span>
              <div className="stat-icon-wrapper stat-icon-cals" style={{ width: 32, height: 32, fontSize: '0.9rem' }}>
                <i className="bi bi-egg-fried"></i>
              </div>
            </div>
            <div className="fw-bold fs-4 text-dark mb-1">{viewData.nutrition.calories.toLocaleString()} <span className="small text-muted fs-6">kcal</span></div>
            <div className="progress progress-wellness mb-1">
              <div className="progress-bar progress-bar-cals" style={{ width: `${viewData.percentages.calories}%` }}></div>
            </div>
            <div className="d-flex justify-content-between small text-muted">
              <span className="text-warning fw-bold">{viewData.percentages.calories}% Consumed</span>
              <span>{(viewData.goals.dailyCalories - viewData.nutrition.calories).toLocaleString()} kcal left</span>
            </div>
          </div>
        </div>

        <div className="col-lg-3 col-6">
          <div className="wellness-card p-3">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <span className="text-muted small fw-semibold">WATER</span>
              <div className="stat-icon-wrapper stat-icon-water" style={{ width: 32, height: 32, fontSize: '0.9rem' }}>
                <i className="bi bi-droplet-half"></i>
              </div>
            </div>
            <div className="fw-bold fs-4 text-primary mb-1">{viewData.water.glasses} of 8 <span className="small text-muted fs-6">glasses</span></div>
            <div className="progress progress-wellness mb-1">
              <div className="progress-bar progress-bar-water" style={{ width: `${viewData.percentages.water}%` }}></div>
            </div>
            <div className="d-flex justify-content-between small text-muted">
              <span className="text-primary fw-bold">{viewData.percentages.water}% Hydrated</span>
              <a href="#" onClick={(e) => { e.preventDefault(); onQuickWater(); }} className="text-primary text-decoration-none">+ Drink</a>
            </div>
          </div>
        </div>

        <div className="col-lg-3 col-6">
          <div className="wellness-card p-3">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <span className="text-muted small fw-semibold">EXERCISE</span>
              <div className="stat-icon-wrapper" style={{ width: 32, height: 32, fontSize: '0.9rem', background: '#FAF5FF', color: '#9333EA' }}>
                <i className="bi bi-heart-pulse"></i>
              </div>
            </div>
            <div className="fw-bold fs-4 text-dark mb-1">{viewData.exercise.minutes} <span className="small text-muted fs-6">mins</span></div>
            <div className="progress progress-wellness mb-1">
              <div className="progress-bar" style={{ width: `${Math.min(100, (viewData.exercise.minutes / 30) * 100)}%`, background: '#9333EA' }}></div>
            </div>
            <div className="d-flex justify-content-between small text-muted">
              <span className="fw-bold" style={{ color: '#9333EA' }}>{viewData.exercise.calories} kcal burned</span>
              <span>Goal: 30m</span>
            </div>
          </div>
        </div>
      </div>

      {/* Middle Row: Meals & Habit Streaks */}
      <div className="row g-4 mb-4">
        <div className="col-lg-8">
          <div className="wellness-card p-4">
            <div className="d-flex justify-content-between align-items-center mb-3">
              <h5 className="fw-bold mb-0">Today's Meals & Nutrition</h5>
              <button className="btn btn-sm btn-wellness-primary" onClick={onOpenMeal}>
                <i className="bi bi-plus-lg me-1"></i> Add Meal
              </button>
            </div>

            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0 small">
                <thead className="table-light">
                  <tr>
                    <th>Meal</th>
                    <th>Item & Description</th>
                    <th>Calories</th>
                    <th>Protein</th>
                    <th>Carbs</th>
                    <th>Fat</th>
                  </tr>
                </thead>
                <tbody>
                  {viewData.meals.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="text-center text-muted py-4">
                        No meals logged today yet. Click <strong>Add Meal</strong> to log your first meal.
                      </td>
                    </tr>
                  ) : viewData.meals.map(m => (
                    <tr key={m._id}>
                      <td><span className="badge bg-secondary-subtle text-dark fw-bold">{m.mealTime}</span></td>
                      <td>
                        <div className="fw-bold text-dark">{m.mealName}</div>
                        <div className="text-muted" style={{ fontSize: '0.75rem' }}>{m.description}</div>
                      </td>
                      <td className="fw-bold text-warning">{m.calories} kcal</td>
                      <td>{m.proteinG}g</td>
                      <td>{m.carbsG}g</td>
                      <td>{m.fatG}g</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="col-lg-4">
          <div className="wellness-card p-4">
            <div className="d-flex justify-content-between align-items-center mb-3">
              <h5 className="fw-bold mb-0">Habit Streaks</h5>
              <button className="btn btn-sm btn-link text-success p-0 text-decoration-none fw-semibold" onClick={onOpenHabit}>+ New</button>
            </div>

            <div className="d-flex flex-column gap-2 mb-3">
              {viewData.habits.filter(h => h.enabled !== false).slice(0, 6).map(h => (
                <div key={h._id} className="p-2 border rounded-3 d-flex justify-content-between align-items-center bg-light">
                  <div className="d-flex align-items-center gap-2">
                    <input type="checkbox" className="form-check-input" checked={Boolean(h.completedToday)} onChange={() => onToggleHabit(h._id)} />
                    <span className={`small ${h.completedToday ? 'text-decoration-line-through text-muted' : 'fw-semibold text-dark'}`}>
                      {h.name}
                    </span>
                  </div>
                  <span className="streak-badge">🔥 {h.streak}d</span>
                </div>
              ))}
              {viewData.habits.filter(h => h.enabled !== false).length === 0 && (
                <div className="small text-muted">No active habits enabled. Visit Wellness Hub to manage habits.</div>
              )}
            </div>

            <div className="whatsapp-mock-bubble">
              <div className="fw-bold text-success small mb-1"><i className="bi bi-whatsapp"></i> WhatsApp Notifications</div>
              <p className="small text-muted mb-0" style={{ fontSize: '0.78rem' }}>
                {viewData.notif?.whatsappOptIn
                  ? <>Active for <strong>{viewData.notif.whatsappNumber}</strong>. Daily meal check-in at <strong>{viewData.notif.calorieReminderTime || '20:00'}</strong>.</>
                  : <>Currently opted out. Enable WhatsApp notifications in <strong>Settings</strong> to receive reminders.</>}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// 6. Wellness Hub View (Food Tracker, Hydration & Predefined Habits)
function WellnessHubView({ data, apiFetch, showToast, onOpenMeal, onOpenExercise, onOpenHabit, onRefresh }) {
  const viewData = data || EMPTY_WELLNESS_DATA;
  const [habits, setHabits] = useState(viewData.habits || []);
  const [editingHabitId, setEditingHabitId] = useState(null);
  const [targetInput, setTargetInput] = useState('');

  useEffect(() => {
    setHabits(viewData.habits || []);
  }, [viewData.habits]);

  const refreshHabits = async () => {
    try {
      const res = await apiFetch('/wellness/habits');
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.habits)) setHabits(json.habits);
      }
      if (onRefresh) onRefresh();
    } catch (e) {}
  };

  useEffect(() => {
    refreshHabits();
  }, []);

  const handleToggleHabit = async (id) => {
    try {
      const res = await apiFetch(`/wellness/habits/${id}/toggle`, { method: 'POST' });
      const json = await res.json();
      if (res.ok && json.success) {
        await refreshHabits();
      } else if (showToast) {
        showToast(json.message || 'Unable to toggle habit.', 'error');
      }
    } catch (e) {
      if (showToast) showToast('Network error updating habit.', 'error');
    }
  };

  const handleToggleEnabled = async (habit) => {
    try {
      const res = await apiFetch(`/wellness/habits/${habit._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !habit.enabled })
      });
      if (res.ok) {
        await refreshHabits();
        if (showToast) showToast(`${habit.name} ${habit.enabled ? 'disabled' : 'enabled'}.`);
      }
    } catch (e) {}
  };

  const handleSaveTarget = async (habitId) => {
    try {
      const res = await apiFetch(`/wellness/habits/${habitId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetValue: Number(targetInput) })
      });
      if (res.ok) {
        setEditingHabitId(null);
        await refreshHabits();
        if (showToast) showToast('Habit target updated.');
      }
    } catch (e) {}
  };

  const handleDeleteMeal = async (mealId) => {
    try {
      const res = await apiFetch(`/wellness/meals/${mealId}`, { method: 'DELETE' });
      if (res.ok) {
        if (showToast) showToast('Meal entry removed.');
        if (onRefresh) onRefresh();
      }
    } catch (e) {}
  };

  const handleQuickWater = async (amountMl = 250) => {
    try {
      const res = await apiFetch('/wellness/water', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountMl })
      });
      if (res.ok) {
        if (showToast) showToast(`+${amountMl}ml water logged!`);
        if (onRefresh) onRefresh();
      }
    } catch (e) {}
  };

  const enabledHabits = habits.filter(h => h.enabled !== false);
  const completedCount = enabledHabits.filter(h => h.completedToday).length;

  return (
    <div className="container py-4">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
        <div>
          <h2 className="fw-bold mb-1">Wellness Hub &amp; Food Tracker</h2>
          <p className="text-muted small mb-0">Log meals from the healthy database or manually, track hydration, and manage daily habit streaks.</p>
        </div>
        <div className="d-flex gap-2">
          <button className="btn btn-wellness-primary btn-sm" onClick={onOpenMeal}><i className="bi bi-search me-1"></i> Food Tracker (Log Meal)</button>
          <button className="btn btn-outline-dark btn-sm rounded-pill" onClick={onOpenExercise}><i className="bi bi-stopwatch me-1"></i> Log Workout</button>
        </div>
      </div>

      {/* Food Tracker & Hydration Row */}
      <div className="row g-4 mb-4">
        <div className="col-lg-8">
          <div className="wellness-card p-4 h-100">
            <div className="d-flex justify-content-between align-items-center mb-3">
              <div>
                <h5 className="fw-bold mb-0"><i className="bi bi-egg-fried text-warning me-2"></i>Today's Food Log</h5>
                <div className="text-muted small">
                  {viewData.nutrition?.calories || 0} / {viewData.goals?.dailyCalories || 1900} kcal ·
                  {' '}P: <strong>{viewData.nutrition?.protein || 0}g</strong> ·
                  {' '}C: <strong>{viewData.nutrition?.carbs || 0}g</strong> ·
                  {' '}F: <strong>{viewData.nutrition?.fat || 0}g</strong>
                </div>
              </div>
              <button className="btn btn-sm btn-wellness-primary" onClick={onOpenMeal}>
                <i className="bi bi-plus-lg me-1"></i> Browse / Log Meal
              </button>
            </div>

            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0 small">
                <thead className="table-light">
                  <tr>
                    <th>Slot</th>
                    <th>Meal &amp; Serving</th>
                    <th>Calories</th>
                    <th>Macros (P/C/F)</th>
                    <th>Source</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {(viewData.meals || []).length === 0 ? (
                    <tr>
                      <td colSpan="6" className="text-center text-muted py-4">
                        No meals logged today. Click <strong>Browse / Log Meal</strong> to search our healthy meal catalog or enter a custom meal.
                      </td>
                    </tr>
                  ) : (viewData.meals || []).map(m => (
                    <tr key={m._id}>
                      <td><span className="badge bg-secondary-subtle text-dark">{m.mealTime}</span></td>
                      <td>
                        <div className="fw-bold text-dark">{m.mealName}</div>
                        <div className="text-muted" style={{ fontSize: '0.75rem' }}>
                          {m.servingSize || '1 serving'} {m.isEstimated ? '· Est.' : ''}
                        </div>
                      </td>
                      <td className="fw-bold text-warning">{m.calories} kcal</td>
                      <td>{m.proteinG}g / {m.carbsG}g / {m.fatG}g</td>
                      <td>
                        <span className={`badge ${m.sourceType === 'database' ? 'bg-success-subtle text-success' : 'bg-light text-muted border'}`}>
                          {m.sourceType === 'database' ? 'Catalog' : 'Custom'}
                        </span>
                      </td>
                      <td>
                        <button className="btn btn-sm btn-link text-danger p-0" title="Delete meal" onClick={() => handleDeleteMeal(m._id)}>
                          <i className="bi bi-trash"></i>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="col-lg-4">
          <div className="wellness-card p-4 h-100">
            <div className="d-flex justify-content-between align-items-center mb-3">
              <h5 className="fw-bold mb-0"><i className="bi bi-droplet-half text-primary me-2"></i>Hydration Tracker</h5>
              <button className="btn btn-sm btn-outline-primary rounded-pill" onClick={() => handleQuickWater(250)}>+250ml</button>
            </div>
            <div className="p-3 bg-light rounded-3 mb-3 border">
              <div className="d-flex justify-content-between align-items-baseline mb-2">
                <span className="fw-bold fs-4 text-primary">{viewData.water?.totalMl || 0} ml</span>
                <span className="text-muted small">{viewData.water?.glasses || 0} of {Math.max(1, Math.floor((viewData.goals?.dailyWaterMl || 2000) / 250))} Glasses</span>
              </div>
              <div className="water-cups-row justify-content-between">
                {[1,2,3,4,5,6,7,8].map(i => (
                  <div key={i} className={`water-cup-icon ${i <= (viewData.water?.glasses || 0) ? 'filled' : ''}`} onClick={() => handleQuickWater(250)} title="Add 250ml glass">
                    <i className="bi bi-droplet-fill" style={{ fontSize: '0.7rem' }}></i>
                  </div>
                ))}
              </div>
            </div>
            <p className="small text-muted mb-0">
              Click any cup or <strong>+250ml</strong> to record hydration toward your {(viewData.goals?.dailyWaterMl || 2000).toLocaleString()} ml goal.
            </p>
          </div>
        </div>
      </div>

      {/* Predefined & Custom Daily Habits Checklist */}
      <div className="wellness-card p-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <div>
            <h5 className="fw-bold mb-0"><i className="bi bi-check2-square text-success me-2"></i>Daily Healthy Habits Checklist</h5>
            <div className="small text-muted">
              {completedCount} of {enabledHabits.length} active habits completed today · Toggle optional habits or customize targets anytime.
            </div>
          </div>
          <button className="btn btn-sm btn-wellness-outline" onClick={onOpenHabit}>
            <i className="bi bi-plus-lg me-1"></i> Add Custom Habit
          </button>
        </div>

        <div className="row g-3">
          {habits.map(h => {
            const isEnabled = h.enabled !== false;
            return (
              <div key={h._id} className="col-md-6 col-lg-4">
                <div className={`p-3 border rounded-4 h-100 d-flex flex-column justify-content-between ${isEnabled ? (h.completedToday ? 'bg-light border-success' : 'bg-white') : 'bg-light opacity-75'}`}>
                  <div>
                    <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                      <div className="d-flex align-items-start gap-2">
                        <input
                          type="checkbox"
                          className="form-check-input mt-1"
                          disabled={!isEnabled}
                          checked={Boolean(h.completedToday)}
                          onChange={() => handleToggleHabit(h._id)}
                        />
                        <div>
                          <div className={`fw-bold small ${h.completedToday ? 'text-decoration-line-through text-muted' : 'text-dark'}`}>
                            {h.name}
                          </div>
                          <div className="text-muted" style={{ fontSize: '0.74rem' }}>
                            {h.category} {h.isPredefined ? '· Built-in' : '· Custom'}
                            {h.targetValue ? ` · Target: ${h.targetValue} ${h.targetUnit || ''}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="form-check form-switch m-0" title={isEnabled ? 'Disable optional habit' : 'Enable habit'}>
                        <input
                          className="form-check-input"
                          type="checkbox"
                          checked={isEnabled}
                          onChange={() => handleToggleEnabled(h)}
                        />
                      </div>
                    </div>

                    {editingHabitId === h._id ? (
                      <div className="input-group input-group-sm mb-2">
                        <input type="number" className="form-control" value={targetInput} onChange={e => setTargetInput(e.target.value)} placeholder="Target" />
                        <button className="btn btn-success" onClick={() => handleSaveTarget(h._id)}>Save</button>
                        <button className="btn btn-outline-secondary" onClick={() => setEditingHabitId(null)}>Cancel</button>
                      </div>
                    ) : null}
                  </div>

                  <div className="pt-2 border-top d-flex flex-wrap justify-content-between align-items-center gap-1" style={{ fontSize: '0.75rem' }}>
                    <span className="streak-badge">🔥 {h.streak}d (Best: {h.longestStreak || h.streak}d)</span>
                    <span className="text-muted">7d: <strong>{h.weeklyRate ?? 0}%</strong> · 30d: <strong>{h.monthlyRate ?? 0}%</strong></span>
                    <div className="w-100 d-flex justify-content-between align-items-center mt-1">
                      <span className="text-muted">
                        {h.completedToday && h.completedAtToday
                          ? `Done at ${new Date(h.completedAtToday).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                          : (isEnabled ? 'Pending today' : 'Paused')}
                      </span>
                      {isEnabled && (
                        <button className="btn btn-link btn-sm p-0 text-decoration-none" style={{ fontSize: '0.74rem' }} onClick={() => { setEditingHabitId(h._id); setTargetInput(h.targetValue || ''); }}>
                          Edit target
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// 7. Activity Tracker & Health Connectivity View
function ActivityTrackerView({ apiFetch, showToast, onRefresh }) {
  const [statusData, setStatusData] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncingProvider, setSyncingProvider] = useState('');
  const [manualSteps, setManualSteps] = useState('');
  const [manualMinutes, setManualMinutes] = useState('');
  const [manualMode, setManualMode] = useState('replace');
  const [savingManual, setSavingManual] = useState(false);

  const loadActivity = async () => {
    setLoading(true);
    try {
      const [statusRes, histRes] = await Promise.all([
        apiFetch('/activity/status'),
        apiFetch('/activity/history')
      ]);
      if (statusRes.ok) {
        const sJson = await statusRes.json();
        if (sJson.success) setStatusData(sJson);
      }
      if (histRes.ok) {
        const hJson = await histRes.json();
        if (hJson.success && Array.isArray(hJson.history)) setHistory(hJson.history);
      }
    } catch (e) {}
    setLoading(false);
  };

  useEffect(() => {
    loadActivity();
    try {
      const params = new URLSearchParams(window.location.search);
      const oauthResult = params.get('oauth');
      const provider = params.get('provider');
      if (oauthResult) {
        if (oauthResult === 'connected') showToast?.(`${provider} connected successfully!`);
        else if (oauthResult === 'denied') showToast?.(`${provider} permission was denied.`, 'error');
        else showToast?.(`${provider} authorization failed (${oauthResult}).`, 'error');
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    } catch (e) {}
  }, []);

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (manualSteps === '') return;
    setSavingManual(true);
    try {
      const res = await apiFetch('/activity/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          steps: Number(manualSteps),
          activeMinutes: Number(manualMinutes) || 0,
          mode: manualMode
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast?.(data.message || 'Steps recorded.');
        setManualSteps('');
        setManualMinutes('');
        await loadActivity();
        onRefresh?.();
      } else {
        showToast?.(data.message || 'Unable to record manual steps.', 'error');
      }
    } catch (e) {
      showToast?.('Network error saving steps.', 'error');
    } finally {
      setSavingManual(false);
    }
  };

  const providers = statusData?.providers || {};
  const nativeSteps = providers.native_step_counter || {};
  const today = statusData?.todayActivity || { steps: 0, distanceKm: 0, activeMinutes: 0, caloriesBurned: 0, source: 'None', lastSyncedAt: null };
  const stepGoal = statusData?.goals?.dailySteps || 9000;
  const remainingSteps = Math.max(0, stepGoal - (today.steps || 0));
  const stepPct = Math.min(100, Math.round(((today.steps || 0) / stepGoal) * 100));

  return (
    <div className="container py-4">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
        <div>
          <h2 className="fw-bold mb-1">Activity Tracker &amp; Health Data</h2>
          <p className="text-muted small mb-0">Track steps automatically using your Android phone's built-in step counter, or enter your steps manually.</p>
        </div>
        <button className="btn btn-sm btn-wellness-outline" onClick={loadActivity}>
          <i className="bi bi-arrow-clockwise me-1"></i> Refresh
        </button>
      </div>

      {/* Today's Live Synchronized Step Summary */}
      <div className="wellness-card p-4 mb-4">
        <div className="row g-3 align-items-center">
          <div className="col-md-5">
            <div className="text-muted small fw-semibold text-uppercase">Today's Step Count</div>
            <div className="display-6 fw-bold text-dark">{(today.steps || 0).toLocaleString()} <span className="fs-6 text-muted fw-normal">/ {stepGoal.toLocaleString()} goal</span></div>
            <div className="progress progress-wellness my-2">
              <div className="progress-bar progress-bar-steps" style={{ width: `${stepPct}%` }}></div>
            </div>
            <div className="small text-muted">
              <strong className="text-success">{stepPct}% completed</strong> · {remainingSteps.toLocaleString()} steps remaining
            </div>
          </div>
          <div className="col-md-7">
            <div className="row g-2 small">
              <div className="col-6 col-sm-3">
                <div className="p-2 bg-light rounded border text-center">
                  <div className="text-muted">Active Mins</div>
                  <div className="fw-bold">{today.activeMinutes || 0}m</div>
                </div>
              </div>
              <div className="col-6 col-sm-3">
                <div className="p-2 bg-light rounded border text-center">
                  <div className="text-muted">Distance</div>
                  <div className="fw-bold">{today.distanceKm || 0} km</div>
                </div>
              </div>
              <div className="col-6 col-sm-3">
                <div className="p-2 bg-light rounded border text-center">
                  <div className="text-muted">Source</div>
                  <div className="fw-bold text-truncate" title={today.source || 'None'}>{today.source || 'None'}</div>
                </div>
              </div>
              <div className="col-6 col-sm-3">
                <div className="p-2 bg-light rounded border text-center">
                  <div className="text-muted">Last Sync</div>
                  <div className="fw-bold">{today.lastSyncedAt ? new Date(today.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Never'}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Automatic Android Step Tracking */}
      <div className="wellness-card p-4 mb-4">
        <div className="d-flex flex-wrap justify-content-between align-items-start gap-3">
          <div className="flex-grow-1">
            <h5 className="fw-bold mb-2">
              <i className="bi bi-phone text-success me-2"></i>
              Automatic Step Tracking
            </h5>
            <p className="small text-muted mb-3">
              Uses your Android phone's built-in hardware step counter through the NutritionHub Companion App.
              Tracking starts only after you explicitly enable it in the app and grant the required permission.
            </p>
            <div className="small text-muted">
              <div>
                Status: <strong className={nativeSteps.connected ? 'text-success' : 'text-secondary'}>
                  {nativeSteps.connected ? 'Active' : 'Not active'}
                </strong>
              </div>
              <div>Permission: <strong>{nativeSteps.permissionStatus || 'Not requested'}</strong></div>
              <div>Service: <strong>{nativeSteps.syncStatus || 'Not started'}</strong></div>
              {nativeSteps.deviceModel && <div>Device: <strong>{nativeSteps.deviceModel}</strong></div>}
              {nativeSteps.lastSyncedAt && (
                <div>Last Sync: {new Date(nativeSteps.lastSyncedAt).toLocaleString()}</div>
              )}
              {nativeSteps.lastError && <div className="text-danger">{nativeSteps.lastError}</div>}
            </div>
          </div>
          <div className="d-flex flex-column gap-2 align-items-start">
            <span className={`badge ${nativeSteps.connected ? 'bg-success-subtle text-success' : 'bg-secondary-subtle text-muted'}`}>
              {nativeSteps.connected ? 'Tracking ON' : 'Tracking OFF'}
            </span>
            <span className="badge bg-light text-dark border py-2">
              Android Companion App
            </span>
          </div>
        </div>
        <div className="alert alert-light border small mt-3 mb-0">
          Open the NutritionHub Android Companion App, sign in, and tap
          <strong> Enable Automatic Tracking </strong>
          when you are ready. You can pause tracking in the app at any time.
        </div>
      </div>
      {/* Manual Step Entry Fallback */}
      <div className="wellness-card p-4 mb-4">
        <h6 className="fw-bold mb-2"><i className="bi bi-pencil-square text-success me-2"></i>Manual Step Entry (Fallback)</h6>
        <form className="row g-2 align-items-end" onSubmit={handleManualSubmit}>
          <div className="col-sm-3">
            <label className="form-label small text-muted mb-1">Steps</label>
            <input type="number" min="0" max="200000" className="form-control form-control-wellness" placeholder="e.g. 5400" value={manualSteps} onChange={e => setManualSteps(e.target.value)} required />
          </div>
          <div className="col-sm-3">
            <label className="form-label small text-muted mb-1">Active Minutes (Optional)</label>
            <input type="number" min="0" max="1440" className="form-control form-control-wellness" placeholder="e.g. 30" value={manualMinutes} onChange={e => setManualMinutes(e.target.value)} />
          </div>
          <div className="col-sm-3">
            <label className="form-label small text-muted mb-1">Mode</label>
            <select className="form-select form-select-wellness" value={manualMode} onChange={e => setManualMode(e.target.value)}>
              <option value="replace">Set today's total</option>
              <option value="add">Add to manual steps</option>
            </select>
          </div>
          <div className="col-sm-3">
            <button type="submit" disabled={savingManual} className="btn btn-wellness-primary w-100 justify-content-center">
              {savingManual ? 'Saving...' : 'Save Steps'}
            </button>
          </div>
        </form>
      </div>

      {/* 30-Day Activity History */}
      <div className="wellness-card p-4">
        <h5 className="fw-bold mb-3">30-Day Activity History</h5>
        {loading ? (
          <div className="text-center py-4 text-muted small"><span className="spinner-border spinner-border-sm me-2"></span>Loading activity history...</div>
        ) : (
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th>Date</th>
                  <th>Steps</th>
                  <th>Goal Status</th>
                  <th>Distance</th>
                  <th>Active Minutes</th>
                  <th>Authoritative Source</th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="text-center text-muted py-4">No activity history recorded yet. Enable automatic tracking in the Android Companion App or enter steps manually above.</td>
                  </tr>
                ) : history.map(item => {
                  const pct = Math.min(100, Math.round(((item.steps || 0) / stepGoal) * 100));
                  return (
                    <tr key={item._id || item.date}>
                      <td>{item.date}</td>
                      <td className="fw-bold text-success">{(item.steps || 0).toLocaleString()}</td>
                      <td>
                        <span className={`badge ${pct >= 100 ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-dark'}`}>
                          {pct >= 100 ? 'Goal Met' : `${pct}% Goal`}
                        </span>
                      </td>
                      <td>{item.distanceKm || 0} km</td>
                      <td>{item.activeMinutes || 0} mins</td>
                      <td><span className="badge bg-light text-muted border">{item.source || 'Manual'}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// Safe Markdown-to-HTML helper for AI responses (escapes HTML first to prevent XSS)
function formatAssistantMarkdown(rawText) {
  const escaped = String(rawText || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .replace(/^###\s+(.+)$/gm, '<div class="fw-bold text-success mt-2 mb-1">$1</div>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/^-\s+(.+)$/gm, '<div class="ms-2">â€¢ $1</div>')
    .replace(/\n/g, '<br />');
}

// 8. RAG-Powered AI NutriCoach View
function AIAssistantView({ apiFetch, user, data }) {
  const viewData = data || EMPTY_WELLNESS_DATA;
  const [messages, setMessages] = useState([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const chatEndRef = useRef(null);

  const welcomeMessage = {
    role: 'assistant',
    content: `Hello ${user?.fullName?.split(' ')[0] || 'there'}! ðŸ‘‹ I am **NutritionHub AI NutriCoach**. Ask me any natural-language question about nutrition, macros, vitamins, meal planning, Pakistani food swaps, weight management, hydration, exercise, or sleepâ€”grounded in our nutrition knowledge base and your personal logs.`,
    retrievedSources: []
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch('/assistant/history');
        if (res.ok && !cancelled) {
          const json = await res.json();
          if (json.success && Array.isArray(json.messages) && json.messages.length > 0) {
            setMessages(json.messages);
          } else {
            setMessages([welcomeMessage]);
          }
        } else if (!cancelled) {
          setMessages([welcomeMessage]);
        }
      } catch (e) {
        if (!cancelled) setMessages([welcomeMessage]);
      } finally {
        if (!cancelled) setHistoryLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    try {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    } catch (e) {}
  }, [messages, thinking]);

  const sendMessage = async (textToSend) => {
    const text = textToSend || input;
    if (!text.trim() || thinking) return;

    const newMsgs = [...messages, { role: 'user', content: text }];
    setMessages(newMsgs);
    setInput('');
    setThinking(true);

    try {
      const res = await apiFetch('/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text })
      });
      const resData = await res.json();
      if (res.ok && resData.success) {
        setMessages([
          ...newMsgs,
          {
            role: 'assistant',
            content: resData.reply,
            retrievedSources: resData.retrievedSources || [],
            safetyFlagged: Boolean(resData.safetyFlagged)
          }
        ]);
      } else {
        setMessages([...newMsgs, { role: 'assistant', content: resData.message || 'Unable to generate a response right now.', retrievedSources: [] }]);
      }
    } catch (e) {
      setMessages([...newMsgs, { role: 'assistant', content: 'Unable to reach NutritionHub AI service right now. Please try again shortly.', retrievedSources: [] }]);
    } finally {
      setThinking(false);
    }
  };

  const handleClearHistory = async () => {
    try {
      await apiFetch('/assistant/history', { method: 'DELETE' });
      setMessages([welcomeMessage]);
    } catch (e) {}
  };

  const calRemaining = Math.max(0, (viewData.goals?.dailyCalories || 1900) - (viewData.nutrition?.calories || 0));

  return (
    <div className="container py-4">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
        <div>
          <h2 className="fw-bold mb-1">NutritionHub AI NutriCoach</h2>
          <p className="text-muted small mb-0">RAG-grounded nutrition, meal planning, and wellness coaching tailored to your personal records.</p>
        </div>
        <div className="d-flex align-items-center gap-2">
          <span className="badge bg-secondary-subtle text-muted">General Wellness Only · Not Medical Diagnosis</span>
          <button className="btn btn-sm btn-outline-secondary rounded-pill" onClick={handleClearHistory}>
            <i className="bi bi-trash me-1"></i> New Chat
          </button>
        </div>
      </div>

      <div className="row g-4">
        <div className="col-lg-8">
          <div className="chat-window shadow-sm">
            <div className="p-3 border-bottom bg-light fw-bold small d-flex justify-content-between align-items-center">
              <span><i className="bi bi-robot text-success me-2"></i>NutritionHub AI NutriCoach</span>
              <span className="badge bg-success-subtle text-success">RAG + Personal Context</span>
            </div>
            <div className="chat-messages">
              {!historyLoaded ? (
                <div className="text-center text-muted py-4 small"><span className="spinner-border spinner-border-sm me-2"></span>Loading conversation...</div>
              ) : messages.map((m, idx) => (
                <div key={idx} className={`d-flex flex-column ${m.role === 'user' ? 'align-items-end' : 'align-items-start'}`}>
                  <div
                    className={`chat-bubble ${m.role === 'user' ? 'chat-bubble-user' : 'chat-bubble-assistant'} ${m.safetyFlagged ? 'border border-danger' : ''}`}
                    dangerouslySetInnerHTML={{ __html: formatAssistantMarkdown(m.content) }}
                  />
                  {m.role === 'assistant' && Array.isArray(m.retrievedSources) && m.retrievedSources.length > 0 && (
                    <div className="d-flex flex-wrap gap-1 mt-1 mb-2 px-1" style={{ maxWidth: '85%' }}>
                      {m.retrievedSources.map((src, sIdx) => (
                        <span key={sIdx} className="badge bg-light text-muted border" style={{ fontSize: '0.7rem' }}>
                          <i className="bi bi-journal-medical text-success me-1"></i>{src.title}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {thinking && <div className="text-muted small px-3 py-2"><span className="spinner-grow spinner-grow-sm text-success me-2"></span>Retrieving nutrition guidance and analyzing your logs...</div>}
              <div ref={chatEndRef} />
            </div>

            <div className="p-2 border-top bg-light d-flex flex-wrap gap-1">
              <button className="btn btn-sm btn-outline-secondary rounded-pill" style={{ fontSize: '0.75rem' }} onClick={() => sendMessage("What should I eat based on my remaining calories?")}>Remaining calories ideas</button>
              <button className="btn btn-sm btn-outline-secondary rounded-pill" style={{ fontSize: '0.75rem' }} onClick={() => sendMessage("Suggest a healthy dinner under 500 calories")}>Dinner under 500 kcal</button>
              <button className="btn btn-sm btn-outline-secondary rounded-pill" style={{ fontSize: '0.75rem' }} onClick={() => sendMessage("What are good vegetarian protein sources?")}>Vegetarian proteins</button>
              <button className="btn btn-sm btn-outline-secondary rounded-pill" style={{ fontSize: '0.75rem' }} onClick={() => sendMessage("Is my current diet balanced?")}>Is my diet balanced?</button>
              <button className="btn btn-sm btn-outline-secondary rounded-pill" style={{ fontSize: '0.75rem' }} onClick={() => sendMessage("How can I reduce my sugar intake?")}>Reduce sugar</button>
            </div>

            <form className="p-3 border-top bg-white d-flex gap-2" onSubmit={(e) => { e.preventDefault(); sendMessage(); }}>
              <input
                type="text"
                className="form-control form-control-wellness"
                placeholder="Ask any nutrition, meal planning, fitness, hydration, or sleep question..."
                value={input}
                onChange={e => setInput(e.target.value)}
              />
              <button type="submit" className="btn btn-wellness-primary" disabled={thinking || !input.trim()}><i className="bi bi-send-fill"></i></button>
            </form>
          </div>
        </div>

        <div className="col-lg-4">
          <div className="wellness-card p-4 mb-3">
            <h6 className="fw-bold mb-3"><i className="bi bi-person-check text-success me-2"></i>Live Personal Context</h6>
            <div className="d-flex flex-column gap-2 small">
              <div className="p-2 border rounded bg-light d-flex justify-content-between">
                <span>Calories Today:</span>
                <strong>{(viewData.nutrition?.calories || 0).toLocaleString()} / {(viewData.goals?.dailyCalories || 1900).toLocaleString()} kcal</strong>
              </div>
              <div className="p-2 border rounded bg-light d-flex justify-content-between">
                <span>Remaining Budget:</span>
                <strong className="text-success">{calRemaining.toLocaleString()} kcal</strong>
              </div>
              <div className="p-2 border rounded bg-light d-flex justify-content-between">
                <span>Macros (P / C / F):</span>
                <strong>{viewData.nutrition?.protein || 0}g / {viewData.nutrition?.carbs || 0}g / {viewData.nutrition?.fat || 0}g</strong>
              </div>
              <div className="p-2 border rounded bg-light d-flex justify-content-between">
                <span>Steps:</span>
                <strong>{(viewData.activity?.steps || 0).toLocaleString()} / {(viewData.goals?.dailySteps || 9000).toLocaleString()}</strong>
              </div>
              <div className="p-2 border rounded bg-light d-flex justify-content-between">
                <span>Water:</span>
                <strong>{viewData.water?.glasses || 0} of {Math.max(1, Math.floor((viewData.goals?.dailyWaterMl || 2000) / 250))} Glasses</strong>
              </div>
            </div>
          </div>

          <div className="alert alert-light border small rounded-4 mb-0">
            <div className="fw-bold text-dark mb-1"><i className="bi bi-shield-plus text-success me-1"></i> Health Safeguard</div>
            <p className="text-muted mb-0" style={{ fontSize: '0.78rem' }}>
              NutritionHub AI provides general nutrition and lifestyle guidance grounded in curated wellness references. It does not diagnose medical conditions or prescribe medications. Seek prompt medical care for urgent symptoms.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

// 9. Enhanced Analytics & Reports View (Chart.js Visualizations + Weekly/Monthly Filters)
function ReportsView({ apiFetch }) {
  const [period, setPeriod] = useState('weekly');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  const calCanvasRef = useRef(null);
  const macroCanvasRef = useRef(null);
  const stepCanvasRef = useRef(null);
  const habitCanvasRef = useRef(null);
  const chartInstancesRef = useRef([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const res = await apiFetch(`/reports/weekly?period=${period}`);
        if (res.ok && !cancelled) {
          const json = await res.json();
          if (json.success) setReport(json);
        }
      } catch (e) {}
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [period]);

  useEffect(() => {
    chartInstancesRef.current.forEach(ch => { try { ch.destroy(); } catch (e) {} });
    chartInstancesRef.current = [];
    if (!report || !window.Chart) return;

    const labels = report.chartData?.labels || [];
    const created = [];

    // 1. Calorie Bar + Target Line Chart
    if (calCanvasRef.current && labels.length > 0) {
      created.push(new window.Chart(calCanvasRef.current, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: 'Calories Logged (kcal)',
              data: report.chartData.calories || [],
              backgroundColor: 'rgba(45, 90, 67, 0.78)',
              borderRadius: 6
            },
            {
              label: 'Daily Target',
              type: 'line',
              data: labels.map(() => report.chartData.calorieTarget || 1900),
              borderColor: '#A3E635',
              borderWidth: 2,
              borderDash: [6, 4],
              pointRadius: 0
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom' } },
          scales: { y: { beginAtZero: true } }
        }
      }));
    }

    // 2. Macronutrient Doughnut Chart
    if (macroCanvasRef.current) {
      const m = report.macros || {};
      const hasMacros = (m.totalProteinG || 0) + (m.totalCarbsG || 0) + (m.totalFatG || 0) > 0;
      created.push(new window.Chart(macroCanvasRef.current, {
        type: 'doughnut',
        data: {
          labels: hasMacros ? ['Protein (g)', 'Carbs (g)', 'Fat (g)'] : ['No Macro Data'],
          datasets: [{
            data: hasMacros ? [m.totalProteinG, m.totalCarbsG, m.totalFatG] : [1],
            backgroundColor: hasMacros ? ['#2D5A43', '#84A98C', '#F59E0B'] : ['#E5E7EB'],
            borderWidth: 0
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom' } }
        }
      }));
    }

    // 3. Activity Steps Line Chart
    if (stepCanvasRef.current && labels.length > 0) {
      created.push(new window.Chart(stepCanvasRef.current, {
        type: 'line',
        data: {
          labels,
          datasets: [
            {
              label: 'Daily Steps',
              data: report.chartData.steps || [],
              borderColor: '#2D5A43',
              backgroundColor: 'rgba(163, 230, 53, 0.2)',
              fill: true,
              tension: 0.35
            },
            {
              label: 'Step Target',
              data: labels.map(() => report.chartData.stepTarget || 9000),
              borderColor: '#9CA3AF',
              borderDash: [5, 5],
              pointRadius: 0
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom' } },
          scales: { y: { beginAtZero: true } }
        }
      }));
    }

    // 4. Habit Performance Horizontal Bar Chart
    if (habitCanvasRef.current && Array.isArray(report.habits) && report.habits.length > 0) {
      created.push(new window.Chart(habitCanvasRef.current, {
        type: 'bar',
        data: {
          labels: report.habits.map(h => h.name.length > 24 ? `${h.name.slice(0, 22)}â€¦` : h.name),
          datasets: [{
            label: 'Completion (%)',
            data: report.habits.map(h => h.rate),
            backgroundColor: '#52796F',
            borderRadius: 6
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: { x: { beginAtZero: true, max: 100 } }
        }
      }));
    }

    chartInstancesRef.current = created;
    return () => {
      created.forEach(ch => { try { ch.destroy(); } catch (e) {} });
    };
  }, [report]);

  const metrics = report?.metrics || {};
  const macros = report?.macros || {};
  const progress = report?.goalProgress || {};

  return (
    <div className="container py-4">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
        <div>
          <h2 className="fw-bold mb-1">Wellness Analytics &amp; Reports</h2>
          <p className="text-muted small mb-0">
            {report?.weekRange ? `${report.weekRange.start} to ${report.weekRange.end}` : 'Calculated strictly from your logged MongoDB records.'}
          </p>
        </div>
        <div className="btn-group" role="group">
          <button className={`btn btn-sm ${period === 'weekly' ? 'btn-wellness-primary' : 'btn-wellness-outline'}`} onClick={() => setPeriod('weekly')}>
            Weekly (7 Days)
          </button>
          <button className={`btn btn-sm ${period === 'monthly' ? 'btn-wellness-primary' : 'btn-wellness-outline'}`} onClick={() => setPeriod('monthly')}>
            Monthly (30 Days)
          </button>
        </div>
      </div>

      {loading ? (
        <div className="text-center py-5 text-muted"><span className="spinner-border text-success"></span></div>
      ) : (
        <>
          {!report?.hasData && (
            <div className="alert alert-light border rounded-4 p-4 mb-4 text-center">
              <h6 className="fw-bold mb-1">No Logs Recorded Yet in This {period === 'monthly' ? '30-Day' : '7-Day'} Period</h6>
              <p className="small text-muted mb-0">Log meals in the Food Tracker, sync steps, add water, or check off daily habits to populate live charts and adherence metrics.</p>
            </div>
          )}

          <div className="ai-insight-banner mb-4">
            <h6 className="fw-bold text-uppercase mb-1" style={{ color: 'var(--color-lime-accent)' }}>
              {period === 'monthly' ? 'MONTHLY' : 'WEEKLY'} PROGRESS SUMMARY
            </h6>
            <p className="mb-0 text-white small" style={{ lineHeight: '1.6' }}>
              {report?.aiSummary}
            </p>
          </div>

          {/* KPI Summary Cards */}
          <div className="row g-3 mb-4">
            <div className="col-md-3 col-6">
              <div className="wellness-card p-3 text-center">
                <div className="text-muted small">Avg Calories / Day</div>
                <div className="fw-bold fs-4 text-dark">{(metrics.avgDailyCalories || 0).toLocaleString()}</div>
                <span className="badge bg-warning-subtle text-dark small">{metrics.calorieTargetPct || 0}% of {(metrics.calorieTarget || 1900).toLocaleString()} kcal</span>
              </div>
            </div>
            <div className="col-md-3 col-6">
              <div className="wellness-card p-3 text-center">
                <div className="text-muted small">Avg Daily Steps</div>
                <div className="fw-bold fs-4 text-dark">{(metrics.avgDailySteps || 0).toLocaleString()}</div>
                <span className="badge bg-success-subtle text-success small">{metrics.stepGoalRate || 0}% Goal Met</span>
              </div>
            </div>
            <div className="col-md-3 col-6">
              <div className="wellness-card p-3 text-center">
                <div className="text-muted small">Hydration Consistency</div>
                <div className="fw-bold fs-4 text-primary">{metrics.waterConsistencyRate || 0}%</div>
                <span className="badge bg-primary-subtle text-primary small">{metrics.avgDailyWaterMl || 0} ml/day avg</span>
              </div>
            </div>
            <div className="col-md-3 col-6">
              <div className="wellness-card p-3 text-center">
                <div className="text-muted small">Habit Completion</div>
                <div className="fw-bold fs-4 text-success">{metrics.habitCompletionRate || 0}%</div>
                <span className="badge bg-success-subtle text-success small">Best Streak: {metrics.longestStreakOverall || 0}d</span>
              </div>
            </div>
          </div>

          {/* Charts Row 1 */}
          <div className="row g-4 mb-4">
            <div className="col-lg-8">
              <div className="wellness-card p-4 h-100">
                <h6 className="fw-bold mb-3">Calorie Intake Trend vs Daily Target</h6>
                <div style={{ height: 260 }}>
                  <canvas ref={calCanvasRef}></canvas>
                </div>
              </div>
            </div>

            <div className="col-lg-4">
              <div className="wellness-card p-4 h-100">
                <h6 className="fw-bold mb-3">Macronutrient Distribution</h6>
                <div style={{ height: 190 }}>
                  <canvas ref={macroCanvasRef}></canvas>
                </div>
                <div className="mt-3 small">
                  <div className="d-flex justify-content-between">
                    <span>Protein avg: <strong>{macros.avgProteinG || 0}g</strong> / {macros.targetsG?.protein || 119}g</span>
                    <span className="text-success fw-bold">{macros.distributionPct?.protein || 0}%</span>
                  </div>
                  <div className="d-flex justify-content-between">
                    <span>Carbs avg: <strong>{macros.avgCarbsG || 0}g</strong> / {macros.targetsG?.carbs || 214}g</span>
                    <span className="text-muted fw-bold">{macros.distributionPct?.carbs || 0}%</span>
                  </div>
                  <div className="d-flex justify-content-between">
                    <span>Fat avg: <strong>{macros.avgFatG || 0}g</strong> / {macros.targetsG?.fat || 63}g</span>
                    <span className="text-warning fw-bold">{macros.distributionPct?.fat || 0}%</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Charts Row 2 */}
          <div className="row g-4 mb-4">
            <div className="col-lg-6">
              <div className="wellness-card p-4 h-100">
                <h6 className="fw-bold mb-3">Daily Steps &amp; Activity Progression ({metrics.totalExerciseMinutes || 0} active mins)</h6>
                <div style={{ height: 240 }}>
                  <canvas ref={stepCanvasRef}></canvas>
                </div>
              </div>
            </div>

            <div className="col-lg-6">
              <div className="wellness-card p-4 h-100">
                <h6 className="fw-bold mb-3">Habit Performance ({period === 'monthly' ? '30 Days' : '7 Days'})</h6>
                {Array.isArray(report?.habits) && report.habits.length > 0 ? (
                  <div style={{ height: 240 }}>
                    <canvas ref={habitCanvasRef}></canvas>
                  </div>
                ) : (
                  <p className="small text-muted mb-0">No active habits configured yet.</p>
                )}
              </div>
            </div>
          </div>

          {/* Goal Progress & Per-Habit Breakdown */}
          <div className="row g-4">
            <div className="col-lg-5">
              <div className="wellness-card p-4 h-100">
                <h6 className="fw-bold mb-3">Goal Progress &amp; Body Metrics</h6>
                <div className="d-flex justify-content-between small mb-3 p-2 bg-light rounded border">
                  <span>Current Weight: <strong>{progress.weightKg ? `${progress.weightKg} kg` : 'Not set'}</strong></span>
                  <span>BMI Estimate: <strong>{progress.bmi || 'N/A'}</strong></span>
                </div>

                <div className="mb-3">
                  <div className="d-flex justify-content-between small mb-1"><span>Calorie Target Adherence</span><strong>{progress.calorieAdherencePct || 0}%</strong></div>
                  <div className="progress progress-wellness"><div className="progress-bar progress-bar-cals" style={{ width: `${progress.calorieAdherencePct || 0}%` }}></div></div>
                </div>
                <div className="mb-3">
                  <div className="d-flex justify-content-between small mb-1"><span>Step Goal Progress</span><strong>{progress.stepGoalRate || 0}%</strong></div>
                  <div className="progress progress-wellness"><div className="progress-bar progress-bar-steps" style={{ width: `${progress.stepGoalRate || 0}%` }}></div></div>
                </div>
                <div className="mb-3">
                  <div className="d-flex justify-content-between small mb-1"><span>Hydration Consistency</span><strong>{progress.waterConsistencyRate || 0}%</strong></div>
                  <div className="progress progress-wellness"><div className="progress-bar progress-bar-water" style={{ width: `${progress.waterConsistencyRate || 0}%` }}></div></div>
                </div>
                <div>
                  <div className="d-flex justify-content-between small mb-1"><span>Habit Completion Rate</span><strong>{progress.habitCompletionRate || 0}%</strong></div>
                  <div className="progress progress-wellness"><div className="progress-bar bg-success" style={{ width: `${progress.habitCompletionRate || 0}%` }}></div></div>
                </div>
              </div>
            </div>

            <div className="col-lg-7">
              <div className="wellness-card p-4 h-100">
                <h6 className="fw-bold mb-3">Habit Streaks &amp; Completion Details</h6>
                <div className="table-responsive">
                  <table className="table table-sm align-middle small mb-0">
                    <thead className="table-light">
                      <tr>
                        <th>Habit</th>
                        <th>Completed</th>
                        <th>Rate</th>
                        <th>Streak</th>
                        <th>Longest</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(report?.habits || []).map(h => (
                        <tr key={h._id}>
                          <td className="fw-semibold">{h.name}</td>
                          <td>{h.completedDays} of {h.totalDays} days</td>
                          <td><span className="badge bg-success-subtle text-success">{h.rate}%</span></td>
                          <td>🔥 {h.streak}d</td>
                          <td className="text-muted">{h.longestStreak || h.streak}d</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// 10. Profile & Settings View
function ProfileView({ apiFetch, user, showToast }) {
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingNotif, setSavingNotif] = useState(false);

  const [notifHistory, setNotifHistory] = useState([]);

  const [profileForm, setProfileForm] = useState({
    fullName: user?.fullName || '',
    age: 25,
    gender: 'Prefer not to say',
    heightCm: 170,
    weightKg: 65,
    timezone: getBrowserTimezone(),
    lifestylePreferences: '',
    dailySteps: 9000,
    dailyCalories: 1900,
    dailyWaterMl: 2000
  });

  const [notifForm, setNotifForm] = useState({
    whatsappNumber: '',
    whatsappOptIn: false,
    calorieReminder: true,
    calorieReminderTime: '20:00',
    calorieLimitAlert: true,
    activityReminder: true,
    hydrationReminder: true,
    inactivityReminder: true,
    weeklyReportReminder: true,
    achievementAlerts: true,
    timezone: getBrowserTimezone()
  });

  const loadSettings = async () => {
    setLoading(true);
    try {
      const [meRes, histRes] = await Promise.all([
        apiFetch('/auth/me'),
        apiFetch('/profile/notifications/history')
      ]);

      if (meRes.ok) {
        const me = await meRes.json();
        if (me.success) {
          setProfileForm({
            fullName: me.profile?.fullName || user?.fullName || '',
            age: me.profile?.age ?? 25,
            gender: me.profile?.gender || 'Prefer not to say',
            heightCm: me.profile?.heightCm ?? 170,
            weightKg: me.profile?.weightKg ?? 65,
            timezone: me.profile?.timezone || getBrowserTimezone(),
            lifestylePreferences: me.profile?.lifestylePreferences || '',
            dailySteps: me.goals?.dailySteps ?? 9000,
            dailyCalories: me.goals?.dailyCalories ?? 1900,
            dailyWaterMl: me.goals?.dailyWaterMl ?? 2000
          });
          setNotifForm({
            whatsappNumber: me.notif?.whatsappNumber || '',
            whatsappOptIn: Boolean(me.notif?.whatsappOptIn),
            calorieReminder: me.notif?.calorieReminder !== false,
            calorieReminderTime: me.notif?.calorieReminderTime || '20:00',
            calorieLimitAlert: me.notif?.calorieLimitAlert !== false,
            activityReminder: me.notif?.activityReminder !== false,
            hydrationReminder: me.notif?.hydrationReminder !== false,
            inactivityReminder: me.notif?.inactivityReminder !== false,
            weeklyReportReminder: me.notif?.weeklyReportReminder !== false,
            achievementAlerts: me.notif?.achievementAlerts !== false,
            timezone: me.notif?.timezone || me.profile?.timezone || getBrowserTimezone()
          });
        }
      }


      if (histRes.ok) {
        const histJson = await histRes.json();
        if (histJson.success && Array.isArray(histJson.logs)) setNotifHistory(histJson.logs);
      }
    } catch (e) {}
    setLoading(false);
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSaveProfileAndGoals = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const [pRes, gRes] = await Promise.all([
        apiFetch('/profile/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: profileForm.fullName,
            age: profileForm.age,
            gender: profileForm.gender,
            heightCm: profileForm.heightCm,
            weightKg: profileForm.weightKg,
            timezone: profileForm.timezone,
            lifestylePreferences: profileForm.lifestylePreferences
          })
        }),
        apiFetch('/profile/goals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dailySteps: profileForm.dailySteps,
            dailyCalories: profileForm.dailyCalories,
            dailyWaterMl: profileForm.dailyWaterMl
          })
        })
      ]);
      const pJson = await pRes.json();
      const gJson = await gRes.json();
      if (pRes.ok && gRes.ok && pJson.success && gJson.success) {
        showToast('Profile and daily wellness goals saved!');
      } else {
        showToast(pJson.message || gJson.message || 'Failed to update profile.', 'error');
      }
    } catch (err) {
      showToast('Network error while saving profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveNotifications = async (e) => {
    e.preventDefault();
    setSavingNotif(true);
    try {
      const res = await apiFetch('/profile/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...notifForm,
          timezone: profileForm.timezone || notifForm.timezone
        })
      });
      const json = await res.json();
      if (res.ok && json.success) {
        showToast('WhatsApp & notification preferences updated!');
        loadSettings();
      } else {
        showToast(json.message || 'Unable to update notification preferences.', 'error');
      }
    } catch (err) {
      showToast('Network error while saving preferences.', 'error');
    } finally {
      setSavingNotif(false);
    }
  };


  if (loading) {
    return (
      <div className="container py-5 text-center text-muted">
        <span className="spinner-border text-success"></span>
      </div>
    );
  }

  return (
    <div className="container py-4">
      <h2 className="fw-bold mb-4">Profile &amp; Notification Settings</h2>
      <div className="row g-4">
        {/* Profile & Goals Form */}
        <div className="col-lg-6">
          <div className="wellness-card p-4 h-100">
            <h5 className="fw-bold mb-3"><i className="bi bi-person-gear text-success me-2"></i>Personal Profile &amp; Targets</h5>
            <form onSubmit={handleSaveProfileAndGoals}>
              <div className="row g-3 mb-3">
                <div className="col-md-6">
                  <label className="form-label small text-muted">Full Name</label>
                  <input type="text" className="form-control form-control-wellness" value={profileForm.fullName} onChange={e => setProfileForm({ ...profileForm, fullName: e.target.value })} required />
                </div>
                <div className="col-md-6">
                  <label className="form-label small text-muted">Timezone</label>
                  <input type="text" className="form-control form-control-wellness" value={profileForm.timezone} onChange={e => setProfileForm({ ...profileForm, timezone: e.target.value })} placeholder="UTC or Asia/Karachi" />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Age</label>
                  <input type="number" className="form-control form-control-wellness" value={profileForm.age} onChange={e => setProfileForm({ ...profileForm, age: e.target.value })} />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Height (cm)</label>
                  <input type="number" className="form-control form-control-wellness" value={profileForm.heightCm} onChange={e => setProfileForm({ ...profileForm, heightCm: e.target.value })} />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Weight (kg)</label>
                  <input type="number" step="0.1" className="form-control form-control-wellness" value={profileForm.weightKg} onChange={e => setProfileForm({ ...profileForm, weightKg: e.target.value })} />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Step Goal</label>
                  <input type="number" className="form-control form-control-wellness" value={profileForm.dailySteps} onChange={e => setProfileForm({ ...profileForm, dailySteps: e.target.value })} />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Calorie Target</label>
                  <input type="number" className="form-control form-control-wellness" value={profileForm.dailyCalories} onChange={e => setProfileForm({ ...profileForm, dailyCalories: e.target.value })} />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Water Goal (ml)</label>
                  <input type="number" className="form-control form-control-wellness" value={profileForm.dailyWaterMl} onChange={e => setProfileForm({ ...profileForm, dailyWaterMl: e.target.value })} />
                </div>
              </div>
              <button type="submit" disabled={savingProfile} className="btn btn-wellness-primary btn-sm">
                <i className="bi bi-save me-1"></i> {savingProfile ? 'Saving...' : 'Save Profile & Goals'}
              </button>
            </form>
          </div>
        </div>

        {/* WhatsApp & Notification Preferences */}
        <div className="col-lg-6">
          <div className="wellness-card p-4 h-100">
            <h5 className="fw-bold mb-3"><i className="bi bi-whatsapp text-success me-2"></i>WhatsApp Notifications &amp; Consent</h5>
            <form onSubmit={handleSaveNotifications}>
              <div className="mb-3">
                <label className="form-label small text-muted">WhatsApp Phone Number (with country code)</label>
                <input
                  type="text"
                  className="form-control form-control-wellness"
                  placeholder="+15551234567"
                  value={notifForm.whatsappNumber}
                  onChange={e => setNotifForm({ ...notifForm, whatsappNumber: e.target.value })}
                />
              </div>

              <div className="form-check form-switch mb-3 p-2 bg-light rounded-3 border">
                <input
                  className="form-check-input ms-0 me-2"
                  type="checkbox"
                  id="optInSwitch"
                  checked={notifForm.whatsappOptIn}
                  onChange={e => setNotifForm({ ...notifForm, whatsappOptIn: e.target.checked })}
                />
                <label className="form-check-label fw-bold small" htmlFor="optInSwitch">
                  I opt in to receive NutritionHub WhatsApp notifications
                </label>
              </div>

              <div className="row g-2 small mb-3">
                <div className="col-sm-6">
                  <div className="form-check">
                    <input className="form-check-input" type="checkbox" id="tCalRem" checked={notifForm.calorieReminder} onChange={e => setNotifForm({ ...notifForm, calorieReminder: e.target.checked })} />
                    <label className="form-check-label" htmlFor="tCalRem">No-food-logged reminder</label>
                  </div>
                </div>
                <div className="col-sm-6">
                  <div className="form-check">
                    <input className="form-check-input" type="checkbox" id="tCalLim" checked={notifForm.calorieLimitAlert} onChange={e => setNotifForm({ ...notifForm, calorieLimitAlert: e.target.checked })} />
                    <label className="form-check-label" htmlFor="tCalLim">Calorie target exceeded alert</label>
                  </div>
                </div>
                <div className="col-sm-6">
                  <div className="form-check">
                    <input className="form-check-input" type="checkbox" id="tAch" checked={notifForm.achievementAlerts} onChange={e => setNotifForm({ ...notifForm, achievementAlerts: e.target.checked })} />
                    <label className="form-check-label" htmlFor="tAch">Fitness milestone alerts</label>
                  </div>
                </div>
                <div className="col-sm-6">
                  <div className="form-check">
                    <input className="form-check-input" type="checkbox" id="tAct" checked={notifForm.activityReminder} onChange={e => setNotifForm({ ...notifForm, activityReminder: e.target.checked })} />
                    <label className="form-check-label" htmlFor="tAct">Step goal reminder</label>
                  </div>
                </div>
                <div className="col-sm-6">
                  <div className="form-check">
                    <input className="form-check-input" type="checkbox" id="tHyd" checked={notifForm.hydrationReminder} onChange={e => setNotifForm({ ...notifForm, hydrationReminder: e.target.checked })} />
                    <label className="form-check-label" htmlFor="tHyd">Hydration reminders</label>
                  </div>
                </div>
                <div className="col-sm-6">
                  <div className="form-check">
                    <input className="form-check-input" type="checkbox" id="tWeek" checked={notifForm.weeklyReportReminder} onChange={e => setNotifForm({ ...notifForm, weeklyReportReminder: e.target.checked })} />
                    <label className="form-check-label" htmlFor="tWeek">Weekly progress report</label>
                  </div>
                </div>
              </div>

              <div className="mb-3">
                <label className="form-label small text-muted">Daily No-Food Reminder Time</label>
                <input type="time" className="form-control form-control-wellness" value={notifForm.calorieReminderTime} onChange={e => setNotifForm({ ...notifForm, calorieReminderTime: e.target.value })} />
              </div>

              <button type="submit" disabled={savingNotif} className="btn btn-wellness-primary btn-sm">
                <i className="bi bi-check2-circle me-1"></i> {savingNotif ? 'Saving...' : 'Save Notification Preferences'}
              </button>
            </form>
          </div>
        </div>

        {/* Notification Delivery Audit Log */}
        <div className="col-lg-6">
          <div className="wellness-card p-4">
            <h5 className="fw-bold mb-3"><i className="bi bi-clock-history text-secondary me-2"></i>Recent Notification Log</h5>
            {notifHistory.length === 0 ? (
              <p className="small text-muted mb-0">No automated notifications recorded for your account yet.</p>
            ) : (
              <div className="table-responsive">
                <table className="table table-sm small mb-0">
                  <thead className="table-light">
                    <tr>
                      <th>Event</th>
                      <th>Date</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {notifHistory.map(log => (
                      <tr key={log._id}>
                        <td><code>{log.eventType}</code></td>
                        <td>{log.dateKey}</td>
                        <td>
                          <span className={`badge ${log.status === 'delivered' ? 'bg-success-subtle text-success' : (log.status === 'failed' ? 'bg-danger-subtle text-danger' : 'bg-secondary-subtle text-dark')}`}>
                            {log.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// Dual Meal Logging Modal: Option A (Built-in Healthy Meal Database + Semantic Search) & Option B (Manual Custom Entry)
function MealModal({ apiFetch, onClose, onSave }) {
  const [mode, setMode] = useState('database'); // 'database' | 'custom'
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [maxCalories, setMaxCalories] = useState('');
  const [minProtein, setMinProtein] = useState('');
  const [dietary, setDietary] = useState('All');

  const [mealsList, setMealsList] = useState([]);
  const [loadingMeals, setLoadingMeals] = useState(false);
  const [selectedMeal, setSelectedMeal] = useState(null);
  const [servingMultiplier, setServingMultiplier] = useState(1);
  const [slotOverride, setSlotOverride] = useState('Lunch');

  // Option B custom fields
  const [mealTime, setMealTime] = useState('Lunch');
  const [mealName, setMealName] = useState('');
  const [servingSize, setServingSize] = useState('1 serving');
  const [calories, setCalories] = useState('');
  const [proteinG, setProteinG] = useState('');
  const [carbsG, setCarbsG] = useState('');
  const [fatG, setFatG] = useState('');
  const [description, setDescription] = useState('');

  const fetchHealthyMeals = async () => {
    setLoadingMeals(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (categoryFilter !== 'All') params.set('category', categoryFilter);
      if (maxCalories) params.set('maxCalories', maxCalories);
      if (minProtein) params.set('minProtein', minProtein);
      if (dietary !== 'All') params.set('dietary', dietary);

      const endpoint = searchQuery.trim() ? `/healthy-meals/search?${params.toString()}` : `/healthy-meals?${params.toString()}`;
      const res = await apiFetch(endpoint);
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.meals)) setMealsList(json.meals);
      }
    } catch (e) {}
    setLoadingMeals(false);
  };

  useEffect(() => {
    if (mode === 'database') {
      const timer = setTimeout(() => { fetchHealthyMeals(); }, 200);
      return () => clearTimeout(timer);
    }
  }, [mode, categoryFilter, maxCalories, minProtein, dietary]);

  const handleSelectMeal = (m) => {
    setSelectedMeal(m);
    setServingMultiplier(1);
    setSlotOverride(m.category === 'Snacks' ? 'Snack' : m.category);
  };

  const scaleVal = (val, decimals = 1) => {
    const mult = Number(servingMultiplier) || 1;
    const factor = Math.pow(10, decimals);
    return Math.round((Number(val) || 0) * mult * factor) / factor;
  };

  return (
    <div className="modal show d-block" style={{ background: 'rgba(0,0,0,0.55)', overflowY: 'auto' }}>
      <div className="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
        <div className="modal-content rounded-4 border-0 p-3">
          <div className="modal-header border-0 pb-2">
            <div>
              <h5 className="modal-title fw-bold mb-0">Food Tracker â€” Log a Meal</h5>
              <div className="small text-muted">Choose from our healthy meal catalog or enter a custom meal manually.</div>
            </div>
            <button type="button" className="btn-close" onClick={onClose}></button>
          </div>

          <div className="px-3 pb-2">
            <div className="btn-group w-100" role="group">
              <button
                type="button"
                className={`btn btn-sm ${mode === 'database' ? 'btn-wellness-primary' : 'btn-wellness-outline'}`}
                onClick={() => setMode('database')}
              >
                <i className="bi bi-search me-1"></i> Option A: Healthy Meal Database
              </button>
              <button
                type="button"
                className={`btn btn-sm ${mode === 'custom' ? 'btn-wellness-primary' : 'btn-wellness-outline'}`}
                onClick={() => setMode('custom')}
              >
                <i className="bi bi-pencil-square me-1"></i> Option B: Manual Custom Meal
              </button>
            </div>
          </div>

          <div className="modal-body pt-2">
            {mode === 'database' ? (
              <div>
                {/* Semantic Search & Nutritional Filters */}
                <form className="input-group mb-2" onSubmit={(e) => { e.preventDefault(); fetchHealthyMeals(); }}>
                  <input
                    type="text"
                    className="form-control form-control-wellness"
                    placeholder="Semantic search: e.g. high-protein breakfast, light dinner with fewer calories, snack after exercise..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                  />
                  <button type="submit" className="btn btn-wellness-primary">Search</button>
                </form>

                <div className="d-flex flex-wrap gap-1 mb-2">
                  {['All', 'Breakfast', 'Lunch', 'Dinner', 'Snacks'].map(cat => (
                    <button
                      key={cat}
                      type="button"
                      className={`btn btn-sm rounded-pill ${categoryFilter === cat ? 'btn-success' : 'btn-outline-secondary'}`}
                      onClick={() => { setCategoryFilter(cat); setSelectedMeal(null); }}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div className="row g-2 mb-3">
                  <div className="col-sm-4">
                    <select className="form-select form-select-sm" value={maxCalories} onChange={e => setMaxCalories(e.target.value)}>
                      <option value="">Max Calories: Any</option>
                      <option value="250">Under 250 kcal</option>
                      <option value="350">Under 350 kcal</option>
                      <option value="400">Under 400 kcal</option>
                      <option value="500">Under 500 kcal</option>
                    </select>
                  </div>
                  <div className="col-sm-4">
                    <select className="form-select form-select-sm" value={minProtein} onChange={e => setMinProtein(e.target.value)}>
                      <option value="">Min Protein: Any</option>
                      <option value="15">15g+ Protein</option>
                      <option value="20">20g+ Protein</option>
                      <option value="30">30g+ Protein</option>
                    </select>
                  </div>
                  <div className="col-sm-4">
                    <select className="form-select form-select-sm" value={dietary} onChange={e => setDietary(e.target.value)}>
                      <option value="All">Dietary: All</option>
                      <option value="Vegetarian">Vegetarian</option>
                      <option value="Vegan">Vegan</option>
                      <option value="High-Protein">High-Protein</option>
                      <option value="Low-Fat">Low-Fat</option>
                      <option value="Gluten-Free">Gluten-Free</option>
                    </select>
                  </div>
                </div>

                {/* Selected Meal Serving Size Calculator */}
                {selectedMeal ? (
                  <div className="p-3 border border-success rounded-4 bg-light mb-3">
                    <div className="d-flex justify-content-between align-items-start mb-2">
                      <div>
                        <span className="badge bg-success-subtle text-success me-2">{selectedMeal.category}</span>
                        <span className="badge bg-light text-muted border">Estimated Nutrition</span>
                        <h6 className="fw-bold mt-1 mb-0">{selectedMeal.name}</h6>
                        <div className="small text-muted">{selectedMeal.description}</div>
                      </div>
                      <button className="btn btn-sm btn-outline-secondary rounded-pill" onClick={() => setSelectedMeal(null)}>Change Meal</button>
                    </div>

                    <div className="small text-muted mb-2">
                      <strong>Ingredients:</strong> {(selectedMeal.ingredients || []).join(', ')}
                    </div>

                    <div className="row g-2 align-items-end mb-3">
                      <div className="col-sm-6">
                        <label className="form-label small fw-semibold mb-1">Serving Size Multiplier (Base: {selectedMeal.servingSize})</label>
                        <div className="d-flex gap-1 mb-1">
                          {[0.5, 1, 1.5, 2].map(mult => (
                            <button key={mult} type="button" className={`btn btn-xs btn-sm ${Number(servingMultiplier) === mult ? 'btn-success' : 'btn-outline-secondary'}`} onClick={() => setServingMultiplier(mult)}>
                              {mult}x
                            </button>
                          ))}
                          <input
                            type="number"
                            step="0.25"
                            min="0.25"
                            max="10"
                            className="form-control form-control-sm"
                            style={{ width: 80 }}
                            value={servingMultiplier}
                            onChange={e => setServingMultiplier(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="col-sm-6">
                        <label className="form-label small fw-semibold mb-1">Log Under Meal Slot</label>
                        <select className="form-select form-select-sm" value={slotOverride} onChange={e => setSlotOverride(e.target.value)}>
                          <option value="Breakfast">Breakfast</option>
                          <option value="Lunch">Lunch</option>
                          <option value="Dinner">Dinner</option>
                          <option value="Snack">Snack</option>
                        </select>
                      </div>
                    </div>

                    <div className="row g-2 text-center bg-white p-2 rounded-3 border mb-3 small">
                      <div className="col-3">
                        <div className="text-muted">Calories</div>
                        <div className="fw-bold text-warning fs-6">{scaleVal(selectedMeal.calories, 0)} kcal</div>
                      </div>
                      <div className="col-3">
                        <div className="text-muted">Protein</div>
                        <div className="fw-bold text-success fs-6">{scaleVal(selectedMeal.proteinG, 1)}g</div>
                      </div>
                      <div className="col-3">
                        <div className="text-muted">Carbs</div>
                        <div className="fw-bold text-dark fs-6">{scaleVal(selectedMeal.carbsG, 1)}g</div>
                      </div>
                      <div className="col-3">
                        <div className="text-muted">Fat</div>
                        <div className="fw-bold text-dark fs-6">{scaleVal(selectedMeal.fatG, 1)}g</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn btn-wellness-primary w-100 justify-content-center"
                      onClick={() => onSave({
                        healthyMealId: selectedMeal._id,
                        servingMultiplier: Number(servingMultiplier) || 1,
                        mealTime: slotOverride,
                        mealName: selectedMeal.name
                      })}
                    >
                      <i className="bi bi-check2-circle me-1"></i> Add Selected Meal to Daily Log
                    </button>
                  </div>
                ) : (
                  <div style={{ maxHeight: '340px', overflowY: 'auto' }}>
                    {loadingMeals ? (
                      <div className="text-center py-4 text-muted small"><span className="spinner-border spinner-border-sm me-2"></span>Searching healthy meals...</div>
                    ) : mealsList.length === 0 ? (
                      <div className="alert alert-light border text-center small py-4 mb-0">
                        <strong>No matching meals found.</strong> Try loosening your calorie/protein filters or switching to <strong>Manual Custom Meal</strong>.
                      </div>
                    ) : (
                      <div className="row g-2">
                        {mealsList.map(m => (
                          <div key={m._id} className="col-md-6">
                            <div className="p-3 border rounded-3 h-100 d-flex flex-column justify-content-between bg-white" style={{ cursor: 'pointer' }} onClick={() => handleSelectMeal(m)}>
                              <div>
                                <div className="d-flex justify-content-between align-items-center mb-1">
                                  <span className="badge bg-success-subtle text-success">{m.category}</span>
                                  {typeof m.similarityScore === 'number' && (
                                    <span className="badge bg-light text-primary border" style={{ fontSize: '0.68rem' }}>
                                      Match {(m.similarityScore * 100).toFixed(0)}%
                                    </span>
                                  )}
                                </div>
                                <div className="fw-bold small text-dark">{m.name}</div>
                                <div className="text-muted mb-2" style={{ fontSize: '0.73rem' }}>{m.servingSize} · Est.</div>
                                <div className="d-flex flex-wrap gap-1 mb-2">
                                  {(m.dietaryTags || []).slice(0, 3).map((t, idx) => (
                                    <span key={idx} className="badge bg-light text-muted border" style={{ fontSize: '0.66rem' }}>{t}</span>
                                  ))}
                                </div>
                              </div>
                              <div className="pt-2 border-top d-flex justify-content-between align-items-center small">
                                <strong className="text-warning">{m.calories} kcal</strong>
                                <span className="text-muted">P:{m.proteinG}g · C:{m.carbsG}g · F:{m.fatG}g</span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* OPTION B: Manual Custom Meal */
              <div>
                <div className="row g-2 mb-2">
                  <div className="col-sm-6">
                    <label className="form-label small text-muted">Meal Category</label>
                    <select className="form-select form-select-wellness" value={mealTime} onChange={e => setMealTime(e.target.value)}>
                      <option value="Breakfast">Breakfast</option>
                      <option value="Lunch">Lunch</option>
                      <option value="Dinner">Dinner</option>
                      <option value="Snack">Snack</option>
                    </select>
                  </div>
                  <div className="col-sm-6">
                    <label className="form-label small text-muted">Serving Size</label>
                    <input type="text" className="form-control form-control-wellness" placeholder="e.g. 1 bowl (250g)" value={servingSize} onChange={e => setServingSize(e.target.value)} />
                  </div>
                </div>
                <div className="mb-2">
                  <label className="form-label small text-muted">Food / Meal Name</label>
                  <input type="text" className="form-control form-control-wellness" placeholder="e.g. Homemade lentil soup + salad" value={mealName} onChange={e => setMealName(e.target.value)} required />
                </div>
                <div className="row g-2 mb-2">
                  <div className="col-6 col-sm-3">
                    <label className="form-label small text-muted">Calories (kcal)</label>
                    <input type="number" className="form-control form-control-wellness" placeholder="450" value={calories} onChange={e => setCalories(e.target.value)} required />
                  </div>
                  <div className="col-6 col-sm-3">
                    <label className="form-label small text-muted">Protein (g)</label>
                    <input type="number" step="0.1" className="form-control form-control-wellness" placeholder="20" value={proteinG} onChange={e => setProteinG(e.target.value)} />
                  </div>
                  <div className="col-6 col-sm-3">
                    <label className="form-label small text-muted">Carbs (g)</label>
                    <input type="number" step="0.1" className="form-control form-control-wellness" placeholder="50" value={carbsG} onChange={e => setCarbsG(e.target.value)} />
                  </div>
                  <div className="col-6 col-sm-3">
                    <label className="form-label small text-muted">Fat (g)</label>
                    <input type="number" step="0.1" className="form-control form-control-wellness" placeholder="12" value={fatG} onChange={e => setFatG(e.target.value)} />
                  </div>
                </div>
                <div className="mb-2">
                  <label className="form-label small text-muted">Notes / Description (Optional)</label>
                  <input type="text" className="form-control form-control-wellness" placeholder="Preparation notes..." value={description} onChange={e => setDescription(e.target.value)} />
                </div>
              </div>
            )}
          </div>

          <div className="modal-footer border-0 pt-0">
            <button className="btn btn-light rounded-pill" onClick={onClose}>Cancel</button>
            {mode === 'custom' && (
              <button
                className="btn btn-wellness-primary"
                onClick={() => mealName && calories !== '' && onSave({
                  mealTime,
                  mealName,
                  servingSize,
                  calories: Number(calories),
                  proteinG: Number(proteinG) || 0,
                  carbsG: Number(carbsG) || 0,
                  fatG: Number(fatG) || 0,
                  description
                })}
              >
                Save Custom Meal
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ExerciseModal({ onClose, onSave }) {
  const [activityName, setActivityName] = useState('');
  const [durationMinutes, setDuration] = useState(30);

  return (
    <div className="modal show d-block" style={{ background: 'rgba(0,0,0,0.5)' }}>
      <div className="modal-dialog modal-dialog-centered">
        <div className="modal-content rounded-4 border-0 p-3">
          <div className="modal-header border-0 pb-0">
            <h5 className="modal-title fw-bold">Log Workout</h5>
            <button type="button" className="btn-close" onClick={onClose}></button>
          </div>
          <div className="modal-body">
            <div className="mb-2">
              <label className="form-label small text-muted">Activity</label>
              <input type="text" className="form-control form-control-wellness" placeholder="e.g. Brisk Evening Walk" value={activityName} onChange={e => setActivityName(e.target.value)} required />
            </div>
            <div className="mb-2">
              <label className="form-label small text-muted">Duration (Minutes)</label>
              <input type="number" className="form-control form-control-wellness" value={durationMinutes} onChange={e => setDuration(e.target.value)} required />
            </div>
          </div>
          <div className="modal-footer border-0 pt-0">
            <button className="btn btn-light rounded-pill" onClick={onClose}>Cancel</button>
            <button className="btn btn-wellness-primary" onClick={() => activityName && onSave({ activityName, durationMinutes })}>Save Workout</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function HabitModal({ onClose, onSave }) {
  const [name, setName] = useState('');

  return (
    <div className="modal show d-block" style={{ background: 'rgba(0,0,0,0.5)' }}>
      <div className="modal-dialog modal-dialog-centered">
        <div className="modal-content rounded-4 border-0 p-3">
          <div className="modal-header border-0 pb-0">
            <h5 className="modal-title fw-bold">Add Habit</h5>
            <button type="button" className="btn-close" onClick={onClose}></button>
          </div>
          <div className="modal-body">
            <div className="mb-2">
              <label className="form-label small text-muted">Habit Name</label>
              <input type="text" className="form-control form-control-wellness" placeholder="e.g. 10m Post-lunch walk" value={name} onChange={e => setName(e.target.value)} required />
            </div>
          </div>
          <div className="modal-footer border-0 pt-0">
            <button className="btn btn-light rounded-pill" onClick={onClose}>Cancel</button>
            <button className="btn btn-wellness-primary" onClick={() => name && onSave({ name })}>Create Habit</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Mount the React Application
const rootElement = document.getElementById('root');
if (rootElement) {
  const root = ReactDOM.createRoot(rootElement);
  root.render(<App />);
}






