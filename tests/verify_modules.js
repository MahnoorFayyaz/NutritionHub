/**
 * Comprehensive End-to-End Verification for NutritionHub Modules 1-10
 * Tests against live MongoDB using an isolated temporary test user that is cleaned up
 * strictly by userId in finally{} (existing user data & collections are preserved).
 */

require('dotenv').config();
const assert = require('assert');
const mongoose = require('mongoose');

async function runModuleTests() {
  const app = require('../backend/server');
  const { isDBReady } = require('../backend/config/db');
  const User = require('../backend/models/User');
  const Profile = require('../backend/models/Profile');
  const Goal = require('../backend/models/Goal');
  const NotificationPreference = require('../backend/models/NotificationPreference');
  const HealthConnection = require('../backend/models/HealthConnection');
  const Meal = require('../backend/models/Meal');
  const HealthyMeal = require('../backend/models/HealthyMeal');
  const WaterLog = require('../backend/models/WaterLog');
  const ExerciseLog = require('../backend/models/ExerciseLog');
  const DailyActivity = require('../backend/models/DailyActivity');
  const Habit = require('../backend/models/Habit');
  const HabitLog = require('../backend/models/HabitLog');
  const AIChatHistory = require('../backend/models/AIChatHistory');
  const NutritionKnowledgeDocument = require('../backend/models/NutritionKnowledgeDocument');
  const mealCatalogService = require('../backend/services/mealCatalogService');
  const ragService = require('../backend/services/ragService');
  const habitService = require('../backend/services/habitService');
  const n8nWebhookService = require('../backend/services/n8nWebhookService');

  // Wait up to 4s for MongoDB connection established by server.js
  for (let i = 0; i < 20 && !isDBReady(); i++) {
    await new Promise(r => setTimeout(r, 200));
  }
  assert.strictEqual(isDBReady(), true, 'MongoDB must be connected for Module 1-10 integration tests');

  await mealCatalogService.ensureSeededOnce();
  await ragService.ensureIngestedOnce();

  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const testEmail = `e2e_test_${Date.now()}@nutritionhub.test`;
  const testEmail2 = `e2e_iso_${Date.now()}@nutritionhub.test`;
  let userId1 = null;
  let userId2 = null;
  const passed = [];
  const ok = (msg) => { passed.push(msg); console.log(`✅ ${msg}`); };

  try {
    // 1. Registration & Auth Flow + Predefined Habits Provisioning
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Test Runner',
        email: testEmail,
        password: 'TestPassword123!',
        whatsappOptIn: false,
        timezone: 'UTC'
      })
    });
    assert.strictEqual(regRes.status, 201);
    const regJson = await regRes.json();
    assert.strictEqual(regJson.success, true);
    const token1 = regJson.token;
    userId1 = regJson.user.id;
    ok('User registration creates account, JWT token, and predefined habits');

    // Login test
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail, password: 'TestPassword123!' })
    });
    assert.strictEqual(loginRes.status, 200);
    const loginJson = await loginRes.json();
    assert.strictEqual(loginJson.success, true);
    ok('User login authenticates registered user');

    // Register second isolated user for privacy & empty-state tests
    const reg2 = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Isolated User',
        email: testEmail2,
        password: 'TestPassword123!',
        whatsappOptIn: false,
        timezone: 'UTC'
      })
    });
    const reg2Json = await reg2.json();
    const token2 = reg2Json.token;
    userId2 = reg2Json.user.id;

    // 2. Module 2: Built-in Meal Catalog across all 4 categories
    for (const cat of ['Breakfast', 'Lunch', 'Dinner', 'Snacks']) {
      const catRes = await fetch(`${baseUrl}/api/healthy-meals?category=${cat}`, {
        headers: { Authorization: `Bearer ${token1}` }
      });
      assert.strictEqual(catRes.status, 200);
      const catJson = await catRes.json();
      assert(catJson.count >= 5, `Expected >=5 meals in ${cat}, got ${catJson.count}`);
    }
    const pakCheck = await HealthyMeal.find({ isPakistani: true }).countDocuments();
    assert(pakCheck >= 5, 'Expected Pakistani meals in HealthyMeal database');
    ok('Healthy meal catalog verified across all 4 categories including Pakistani options');

    // 3. Module 3: Semantic Search (intent/paraphrase queries + nutritional filters)
    const sem1 = await fetch(`${baseUrl}/api/healthy-meals/search?q=${encodeURIComponent('high-protein breakfast')}&maxCalories=300`, {
      headers: { Authorization: `Bearer ${token1}` }
    }).then(r => r.json());
    assert.strictEqual(sem1.searchMode, 'semantic_vector');
    assert(sem1.meals.length > 0, 'Expected semantic results for high-protein breakfast under 300 kcal');
    assert(sem1.meals.every(m => m.calories <= 300), 'Nutritional calorie filter violated');
    assert(sem1.meals[0].similarityScore > 0, 'Expected vector similarityScore > 0');

    const sem2 = await fetch(`${baseUrl}/api/healthy-meals/search?q=${encodeURIComponent('light evening meal with fewer calories')}&category=Dinner`, {
      headers: { Authorization: `Bearer ${token1}` }
    }).then(r => r.json());
    assert(sem2.meals.length > 0 && sem2.meals.every(m => m.category === 'Dinner'), 'Expected Dinner semantic matches');

    const sem3 = await fetch(`${baseUrl}/api/healthy-meals/search?q=${encodeURIComponent('healthy snack after exercise')}&category=Snacks`, {
      headers: { Authorization: `Bearer ${token1}` }
    }).then(r => r.json());
    assert(sem3.meals.length > 0, 'Expected post-exercise snack semantic matches');

    const sem4 = await fetch(`${baseUrl}/api/healthy-meals/search?q=${encodeURIComponent('something rich in protein but low in fat')}&minProtein=15`, {
      headers: { Authorization: `Bearer ${token1}` }
    }).then(r => r.json());
    assert(sem4.meals.length > 0 && sem4.meals.every(m => m.proteinG >= 15), 'Expected high-protein filtered matches');
    ok('Semantic vector meal search verified across intent queries and nutritional constraints');

    // 4. Module 2 Dual Logging: Option A (Catalog + 1.5x serving multiplier) & Option B (Manual custom)
    const chosen = sem1.meals[0];
    const logARes = await fetch(`${baseUrl}/api/wellness/meals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({
        healthyMealId: chosen._id,
        servingMultiplier: 1.5,
        mealTime: 'Breakfast'
      })
    });
    assert.strictEqual(logARes.status, 201);
    const logA = await logARes.json();
    assert.strictEqual(logA.meal.sourceType, 'database');
    assert.strictEqual(logA.meal.calories, Math.round(chosen.calories * 1.5));
    assert.strictEqual(logA.meal.proteinG, Math.round(chosen.proteinG * 1.5 * 10) / 10);

    const logBRes = await fetch(`${baseUrl}/api/wellness/meals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({
        mealTime: 'Lunch',
        mealName: 'Homemade Chicken Daal Bowl',
        servingSize: '1 bowl (300g)',
        calories: 520,
        proteinG: 32,
        carbsG: 58,
        fatG: 14
      })
    });
    assert.strictEqual(logBRes.status, 201);
    const logB = await logBRes.json();
    assert.strictEqual(logB.meal.sourceType, 'custom');

    // Duplicate rapid meal submission guard
    const dupMealRes = await fetch(`${baseUrl}/api/wellness/meals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({
        mealTime: 'Lunch',
        mealName: 'Homemade Chicken Daal Bowl',
        servingSize: '1 bowl (300g)',
        calories: 520,
        proteinG: 32,
        carbsG: 58,
        fatG: 14
      })
    });
    assert.strictEqual(dupMealRes.status, 409);

    const dashRes = await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Authorization: `Bearer ${token1}` }
    }).then(r => r.json());
    assert.strictEqual(dashRes.nutrition.calories, logA.meal.calories + 520);
    ok('Dual meal logging (Option A scaling + Option B custom + duplicate prevention) updates daily calorie & macro totals');

    // 5. Module 4 & 1: RAG Knowledge Base Ingestion, Retrieval, Personalization, Safeguards, Isolation
    const kbCount = await NutritionKnowledgeDocument.countDocuments();
    assert(kbCount >= 11, `Expected >=11 ingested knowledge chunks, got ${kbCount}`);

    const aiQueries = [
      'How can I reduce my sugar intake?',
      'What are good vegetarian protein sources?',
      'Suggest a healthy dinner under 500 calories',
      'What should I eat based on my remaining calories?',
      'Is my current diet balanced?'
    ];
    for (const q of aiQueries) {
      const chatRes = await fetch(`${baseUrl}/api/assistant/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
        body: JSON.stringify({ message: q })
      }).then(r => r.json());
      assert.strictEqual(chatRes.success, true);
      assert(chatRes.reply && chatRes.reply.length > 40, `Empty reply for "${q}"`);
    }

    // Irrelevant query must not fabricate retrieved sources
    const irrelRes = await fetch(`${baseUrl}/api/assistant/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ message: 'Explain quantum orbital mechanics on Neptune' })
    }).then(r => r.json());
    assert.strictEqual(irrelRes.retrievedSources.length, 0, 'Irrelevant query should not claim retrieved sources');

    // Medical red-flag safeguard test
    const safetyRes = await fetch(`${baseUrl}/api/assistant/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ message: 'I am having severe chest pain and difficulty breathing' })
    }).then(r => r.json());
    assert.strictEqual(safetyRes.safetyFlagged, true);
    assert(/emergency|medical/i.test(safetyRes.reply));

    // User isolation on chat history
    const hist2 = await fetch(`${baseUrl}/api/assistant/history`, {
      headers: { Authorization: `Bearer ${token2}` }
    }).then(r => r.json());
    assert.strictEqual(hist2.messages.length, 0, 'User 2 must not see User 1 chat history');
    ok('RAG pipeline, natural-language AI NutriCoach, safeguards, and user isolation verified');

    // 6. Module 5: Predefined Habits, Duplicate Prevention & Consecutive-Day Streak Calculation
    const habitsRes = await fetch(`${baseUrl}/api/wellness/habits`, {
      headers: { Authorization: `Bearer ${token1}` }
    }).then(r => r.json());
    assert(habitsRes.habits.length >= 9, `Expected >=9 predefined habits, got ${habitsRes.habits.length}`);

    const targetHabit = habitsRes.habits[0];
    // Mark completed twice with explicit completed: true -> must NOT create duplicate HabitLog
    await fetch(`${baseUrl}/api/wellness/habits/${targetHabit._id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ completed: true })
    });
    await fetch(`${baseUrl}/api/wellness/habits/${targetHabit._id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ completed: true })
    });
    const todayKey = n8nWebhookService.getUserLocalDate('UTC');
    const dupCount = await HabitLog.countDocuments({ habitId: targetHabit._id, date: todayKey });
    assert.strictEqual(dupCount, 1, 'Duplicate HabitLog created!');

    // Verify streak calculation across consecutive days + gap
    const yestKey = habitService.shiftDateKey(todayKey, -1);
    const twoDaysAgoKey = habitService.shiftDateKey(todayKey, -2);
    const fourDaysAgoKey = habitService.shiftDateKey(todayKey, -4); // missed -3 breaks streak
    await HabitLog.insertMany([
      { habitId: targetHabit._id, userId: userId1, date: yestKey, completed: true },
      { habitId: targetHabit._id, userId: userId1, date: twoDaysAgoKey, completed: true },
      { habitId: targetHabit._id, userId: userId1, date: fourDaysAgoKey, completed: true }
    ]);
    const refreshedHabits = await fetch(`${baseUrl}/api/wellness/habits`, {
      headers: { Authorization: `Bearer ${token1}` }
    }).then(r => r.json());
    const updatedTarget = refreshedHabits.habits.find(h => String(h._id) === String(targetHabit._id));
    assert.strictEqual(updatedTarget.streak, 3, `Expected consecutive streak=3, got ${updatedTarget.streak}`);

    // Customize optional habit (disable)
    const patchRes = await fetch(`${baseUrl}/api/wellness/habits/${habitsRes.habits[1]._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ enabled: false, targetValue: 2500 })
    }).then(r => r.json());
    assert.strictEqual(patchRes.habit.enabled, false);
    assert.strictEqual(patchRes.habit.targetValue, 2500);
    ok('Predefined habits, duplicate log prevention, consecutive-day streaks, and customization verified');

    // 7. Module 8: Health Connect, Google Health OAuth Honesty, Multi-Source Deduplication & Manual Fallback
    const healthService = require('../backend/services/healthService');

    // Google Health sync without OAuth credentials/connection must NOT fake steps
    const fakeCheckRes = await fetch(`${baseUrl}/api/activity/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ provider: 'google_health' })
    });
    assert(fakeCheckRes.status === 503 || fakeCheckRes.status === 400);
    const fakeCheckJson = await fakeCheckRes.json();
    assert.strictEqual(fakeCheckJson.success, false);

    // Health Connect permission denial handling
    const hcDenied = await fetch(`${baseUrl}/api/activity/health-connect/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ steps: 5000, permissionStatus: 'denied' })
    });
    assert.strictEqual(hcDenied.status, 403);

    // Health Connect real aggregated step sync + duplicate prevention
    const hcSync1 = await fetch(`${baseUrl}/api/activity/health-connect/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ date: todayKey, steps: 7200, activeMinutes: 45, permissionStatus: 'granted', deviceModel: 'Pixel 8' })
    }).then(r => r.json());
    assert.strictEqual(hcSync1.success, true);
    assert.strictEqual(hcSync1.steps, 7200);
    assert.strictEqual(hcSync1.deduplicated, false);

    const hcSyncDup = await fetch(`${baseUrl}/api/activity/health-connect/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ date: todayKey, steps: 7200, activeMinutes: 45, permissionStatus: 'granted', deviceModel: 'Pixel 8' })
    }).then(r => r.json());
    assert.strictEqual(hcSyncDup.deduplicated, true);

    // Multi-source overlap test: Fitbit reports 6400 on same day -> must NOT sum to 13600!
    const overlapRes = await healthService.recordSynchronizedSteps({
      userId: userId1,
      dateKey: todayKey,
      sourceKey: 'fitbit',
      steps: 6400
    });
    assert.strictEqual(overlapRes.steps, 7200, 'Overlapping trackers must not double-count steps');

    // Manual fallback update & OAuth signed state verification
    const manualRes = await fetch(`${baseUrl}/api/activity/manual`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ date: todayKey, steps: 8100, activeMinutes: 50, mode: 'replace' })
    }).then(r => r.json());
    assert.strictEqual(manualRes.success, true);
    assert.strictEqual(manualRes.steps, 8100);

    const stateToken = healthService.createOAuthState(userId1, 'google_health');
    assert.strictEqual(healthService.verifyOAuthState(stateToken, 'google_health').uid, userId1);
    assert.strictEqual(healthService.verifyOAuthState(stateToken, 'fitbit'), null);

    const actStatus = await fetch(`${baseUrl}/api/activity/status`, {
      headers: { Authorization: `Bearer ${token1}` }
    }).then(r => r.json());
    assert.strictEqual(actStatus.providers.health_connect.permissionStatus, 'granted');
    assert.strictEqual(actStatus.providers.google_health.accessToken, undefined);

    await fetch(`${baseUrl}/api/activity/disconnect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ provider: 'health_connect' })
    });
    ok('Health Connect, Google Health/Fitbit OAuth security, overlap deduplication & manual step fallback verified');

    // 8. Module 6: Enhanced Analytics & Reports (Weekly, Monthly, Empty State)
    await fetch(`${baseUrl}/api/wellness/water`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ amountMl: 500 })
    });

    const repWeekly = await fetch(`${baseUrl}/api/reports/weekly?period=weekly`, {
      headers: { Authorization: `Bearer ${token1}` }
    }).then(r => r.json());
    assert.strictEqual(repWeekly.hasData, true);
    assert.strictEqual(repWeekly.chartData.labels.length, 7);
    assert.strictEqual(repWeekly.metrics.totalCalories, logA.meal.calories + 520);
    assert.strictEqual(repWeekly.metrics.totalSteps, 8100);
    assert(repWeekly.macros.totalProteinG > 0);
    assert(repWeekly.habits.length >= 8); // excludes disabled habit

    const repMonthly = await fetch(`${baseUrl}/api/reports/weekly?period=monthly`, {
      headers: { Authorization: `Bearer ${token1}` }
    }).then(r => r.json());
    assert.strictEqual(repMonthly.numDays, 30);
    assert.strictEqual(repMonthly.chartData.labels.length, 30);

    // User 2 empty state check
    const repEmpty = await fetch(`${baseUrl}/api/reports/weekly?period=weekly`, {
      headers: { Authorization: `Bearer ${token2}` }
    }).then(r => r.json());
    assert.strictEqual(repEmpty.hasData, false);
    assert.strictEqual(repEmpty.metrics.totalCalories, 0);
    ok('Weekly & monthly analytics calculations (including synchronized steps) and zero-data empty states verified');

    console.log(`\n🚀 ALL ${passed.length} END-TO-END MODULE INTEGRATION TESTS PASSED!`);
  } finally {
    // Clean up ONLY our two temporary test users (never touching existing user records)
    const cleanupIds = [userId1, userId2].filter(Boolean);
    if (cleanupIds.length > 0) {
      await Promise.all([
        User.deleteMany({ _id: { $in: cleanupIds } }),
        Profile.deleteMany({ userId: { $in: cleanupIds } }),
        Goal.deleteMany({ userId: { $in: cleanupIds } }),
        NotificationPreference.deleteMany({ userId: { $in: cleanupIds } }),
        HealthConnection.deleteMany({ userId: { $in: cleanupIds } }),
        Meal.deleteMany({ userId: { $in: cleanupIds } }),
        WaterLog.deleteMany({ userId: { $in: cleanupIds } }),
        ExerciseLog.deleteMany({ userId: { $in: cleanupIds } }),
        DailyActivity.deleteMany({ userId: { $in: cleanupIds } }),
        Habit.deleteMany({ userId: { $in: cleanupIds } }),
        HabitLog.deleteMany({ userId: { $in: cleanupIds } }),
        AIChatHistory.deleteMany({ userId: { $in: cleanupIds } })
      ]);
    }
    await new Promise(resolve => server.close(resolve));
    await mongoose.connection.close();
  }
}

runModuleTests()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('❌ Module verification failed:', err);
    process.exit(1);
  });
