require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const { connectDB } = require('./config/db');
const User = require('./models/User');
const Profile = require('./models/Profile');
const Goal = require('./models/Goal');
const DailyActivity = require('./models/DailyActivity');
const Meal = require('./models/Meal');
const WaterLog = require('./models/WaterLog');
const ExerciseLog = require('./models/ExerciseLog');
const Habit = require('./models/Habit');
const HabitLog = require('./models/HabitLog');
const NotificationPreference = require('./models/NotificationPreference');
const HealthConnection = require('./models/HealthConnection');
const WeeklyReport = require('./models/WeeklyReport');

const seedData = async () => {
  await connectDB();

  console.log('[NutritionHub Seed] Seeding sample wellness records...');

  const demoEmail = 'alex@nutritionhub.app';
  let user = await User.findOne({ email: demoEmail });

  if (!user) {
    const hashedPassword = await bcrypt.hash('Password123!', 10);
    user = await User.create({ email: demoEmail, password: hashedPassword });
    console.log(`[NutritionHub Seed] Created sample user: ${demoEmail}`);
  }

  const userId = user._id;

  // 1. Profile
  await Profile.findOneAndUpdate(
    { userId },
    {
      fullName: 'Alex Morgan',
      age: 25,
      gender: 'Prefer not to say',
      heightCm: 170.0,
      weightKg: 65.0,
      activityLevel: 'Moderate',
      lifestylePreferences: 'Prefers gentle evening walks, balanced home-cooked meals, and structured hydration reminders.',
      onboardingCompleted: true
    },
    { upsert: true }
  );

  // 2. Goals (Steps: 9,000, Calories: 1,900 kcal, Water: 2,000 ml / 8 glasses, Sleep: 8 hrs)
  await Goal.findOneAndUpdate(
    { userId },
    {
      dailySteps: 9000,
      dailyWaterMl: 2000,
      dailyCalories: 1900,
      sleepHours: 8.0
    },
    { upsert: true }
  );

  // 3. Notification Preferences (WhatsApp Opt-in & reminder time)
  await NotificationPreference.findOneAndUpdate(
    { userId },
    {
      whatsappNumber: '+92 300 1234567',
      whatsappOptIn: true,
      calorieReminder: true,
      calorieReminderTime: '20:00',
      activityReminder: true,
      hydrationReminder: true,
      inactivityReminder: true,
      weeklyReportReminder: true,
      achievementAlerts: true
    },
    { upsert: true }
  );

  // 4. Health Connection
  await HealthConnection.findOneAndUpdate(
    { userId },
    {
      provider: 'google_health',
      isConnected: true,
      lastSyncedAt: new Date(),
      syncStatus: 'synced'
    },
    { upsert: true }
  );

  const today = new Date();
  const todayStr = today.toISOString().split('T')[0];

  // 5. Daily Activity (7 days)
  const pastDays = [
    { daysAgo: 6, steps: 8420, dist: 5.8, mins: 48, cals: 380 },
    { daysAgo: 5, steps: 9150, dist: 6.3, mins: 55, cals: 410 },
    { daysAgo: 4, steps: 7800, dist: 5.2, mins: 42, cals: 350 },
    { daysAgo: 3, steps: 10200, dist: 7.1, mins: 62, cals: 470 },
    { daysAgo: 2, steps: 8900, dist: 6.0, mins: 50, cals: 400 },
    { daysAgo: 1, steps: 6400, dist: 4.3, mins: 35, cals: 290 },
    { daysAgo: 0, steps: 6900, dist: 4.8, mins: 38, cals: 310 } // Today
  ];

  for (const item of pastDays) {
    const d = new Date(today);
    d.setDate(d.getDate() - item.daysAgo);
    const dStr = d.toISOString().split('T')[0];

    await DailyActivity.findOneAndUpdate(
      { userId, date: dStr },
      {
        steps: item.steps,
        distanceKm: item.dist,
        activeMinutes: item.mins,
        caloriesBurned: item.cals,
        source: 'Google Health API'
      },
      { upsert: true }
    );
  }

  // 6. Meals Today (Chicken karahi + roti 540 kcal - total 1,480 kcal)
  await Meal.deleteMany({ userId, date: todayStr });
  const mealsData = [
    {
      userId,
      date: todayStr,
      mealTime: 'Breakfast',
      mealName: 'Oatmeal with fresh berries & chia seeds',
      category: 'High Fiber',
      description: 'Rolled oats cooked in almond milk with strawberries and seeds',
      calories: 420,
      proteinG: 14.5,
      carbsG: 65.0,
      fatG: 9.2
    },
    {
      userId,
      date: todayStr,
      mealTime: 'Lunch',
      mealName: 'Chicken karahi + roti',
      category: 'High Protein',
      description: 'Traditional spiced tender chicken curry with whole wheat roti',
      calories: 640,
      proteinG: 42.0,
      carbsG: 68.0,
      fatG: 18.5
    },
    {
      userId,
      date: todayStr,
      mealTime: 'Snack',
      mealName: 'Greek yogurt with crushed almonds & honey',
      category: 'Snack',
      description: 'Low-fat Greek yogurt with raw almonds and light honey drizzle',
      calories: 420,
      proteinG: 22.0,
      carbsG: 28.0,
      fatG: 12.0
    }
  ];
  await Meal.insertMany(mealsData);

  // 7. Water Log (5 glasses = 1,250 ml)
  await WaterLog.deleteMany({ userId, date: todayStr });
  const waterLogs = [
    { userId, date: todayStr, amountMl: 250 },
    { userId, date: todayStr, amountMl: 250 },
    { userId, date: todayStr, amountMl: 250 },
    { userId, date: todayStr, amountMl: 250 },
    { userId, date: todayStr, amountMl: 250 }
  ];
  await WaterLog.insertMany(waterLogs);

  // 8. Exercise Log
  await ExerciseLog.deleteMany({ userId, date: todayStr });
  await ExerciseLog.create({
    userId,
    date: todayStr,
    activityName: 'Brisk Walk & Mobility Stretch',
    durationMinutes: 35,
    caloriesBurned: 160,
    intensity: 'Moderate',
    notes: 'Post-lunch 20 min walk + 15 min mobility exercises.'
  });

  // 9. Habits & Streaks
  await Habit.deleteMany({ userId });
  const habitsList = [
    { userId, name: 'Morning Sunlight (15 mins)', category: 'Wellness', streak: 7 },
    { userId, name: 'Drink 1 Glass Water Upon Waking', category: 'Hydration', streak: 12 },
    { userId, name: '15-Minute Post-Lunch Walk', category: 'Activity', streak: 4 },
    { userId, name: 'No Screens 30m Before Bed', category: 'Sleep', streak: 5 }
  ];
  const createdHabits = await Habit.insertMany(habitsList);

  // Check off 3 habits today, 4th pending
  await HabitLog.deleteMany({ userId, date: todayStr });
  for (let i = 0; i < 3; i++) {
    await HabitLog.create({
      habitId: createdHabits[i]._id,
      userId,
      date: todayStr,
      completed: true
    });
  }

  // 10. Weekly Report
  const weekStart = new Date(today);
  weekStart.setDate(weekStart.getDate() - 7);
  const weekEnd = new Date(today);
  weekEnd.setDate(weekEnd.getDate() - 1);

  await WeeklyReport.findOneAndUpdate(
    { userId, weekStartDate: weekStart.toISOString().split('T')[0] },
    {
      weekEndDate: weekEnd.toISOString().split('T')[0],
      avgDailySteps: 8140,
      stepGoalRate: 82.5,
      calorieDaysLogged: 6,
      totalExerciseMinutes: 210,
      waterConsistencyRate: 88.0,
      habitCompletionRate: 85.0,
      aiSummary: 'Great effort this week, Alex! You maintained strong hydration consistency (88%) and logged meals 6 out of 7 days. Your highest step count peaked on Thursday at 10,200 steps. For next week, aim to keep your weekend activity slightly higher to meet your 9,000 daily average.'
    },
    { upsert: true }
  );

  console.log('[NutritionHub Seed] Successfully populated database with sample wellness records!');
  return user;
};

if (require.main === module) {
  seedData()
    .then(() => process.exit(0))
    .catch(err => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = seedData;
