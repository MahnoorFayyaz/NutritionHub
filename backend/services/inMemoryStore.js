/**
 * NutritionHub In-Memory Repository
 * Provides instantaneous (0ms) fallback data persistence and CRUD operations
 * whenever MongoDB is not active, seeded with sample wellness records.
 */

const DEMO_USER_ID = '507f1f77bcf86cd799439011';

class InMemoryStore {
  constructor() {
    this.reset();
  }

  reset() {
    this.user = {
      id: DEMO_USER_ID,
      email: 'alex@nutritionhub.app',
      fullName: 'Alex Morgan',
      onboardingCompleted: true
    };

    this.profile = {
      userId: DEMO_USER_ID,
      fullName: 'Alex Morgan',
      age: 25,
      gender: 'Prefer not to say',
      heightCm: 170.0,
      weightKg: 65.0,
      activityLevel: 'Moderate',
      lifestylePreferences: 'Prefers gentle evening walks, balanced home-cooked meals, and structured hydration reminders.',
      onboardingCompleted: true
    };

    this.goals = {
      userId: DEMO_USER_ID,
      dailySteps: 9000,
      dailyCalories: 1900,
      dailyWaterMl: 2000,
      sleepHours: 8.0
    };

    this.notif = {
      userId: DEMO_USER_ID,
      whatsappOptIn: true,
      whatsappNumber: '+923001234567',
      calorieReminder: true,
      calorieReminderTime: '20:00',
      stepReminder: true,
      waterReminder: true
    };

    this.activity = {
      userId: DEMO_USER_ID,
      date: new Date().toISOString().split('T')[0],
      steps: 6900,
      distanceKm: 4.8,
      activeMinutes: 38,
      caloriesBurned: 310
    };

    this.meals = [
      {
        _id: 'meal_1',
        userId: DEMO_USER_ID,
        date: new Date().toISOString().split('T')[0],
        mealTime: 'Breakfast',
        mealName: 'Oatmeal with fresh berries & chia seeds',
        category: 'High Fiber',
        calories: 420,
        proteinG: 14.5,
        carbsG: 65.0,
        fatG: 9.2,
        description: 'Rolled oats in almond milk'
      },
      {
        _id: 'meal_2',
        userId: DEMO_USER_ID,
        date: new Date().toISOString().split('T')[0],
        mealTime: 'Lunch',
        mealName: 'Chicken karahi + roti',
        category: 'High Protein',
        calories: 640,
        proteinG: 42.0,
        carbsG: 68.0,
        fatG: 18.5,
        description: 'Traditional spiced chicken curry + 1 whole wheat roti'
      },
      {
        _id: 'meal_3',
        userId: DEMO_USER_ID,
        date: new Date().toISOString().split('T')[0],
        mealTime: 'Snack',
        mealName: 'Greek yogurt with almonds & honey',
        category: 'Snack',
        calories: 420,
        proteinG: 22.0,
        carbsG: 28.0,
        fatG: 12.0,
        description: 'Low fat yogurt + crushed nuts'
      }
    ];

    this.waterLogs = [
      { _id: 'w1', userId: DEMO_USER_ID, amountMl: 250 },
      { _id: 'w2', userId: DEMO_USER_ID, amountMl: 250 },
      { _id: 'w3', userId: DEMO_USER_ID, amountMl: 250 },
      { _id: 'w4', userId: DEMO_USER_ID, amountMl: 250 },
      { _id: 'w5', userId: DEMO_USER_ID, amountMl: 250 }
    ];

    this.exercises = [
      {
        _id: 'ex_1',
        userId: DEMO_USER_ID,
        activityName: 'Brisk Walk & Mobility',
        durationMinutes: 35,
        caloriesBurned: 160,
        date: new Date().toISOString().split('T')[0]
      }
    ];

    this.habits = [
      { _id: 'h1', userId: DEMO_USER_ID, name: 'Morning Sunlight (15 mins)', category: 'Wellness', streak: 7, completedToday: true },
      { _id: 'h2', userId: DEMO_USER_ID, name: 'Drink 1 Glass Water Upon Waking', category: 'Hydration', streak: 12, completedToday: true },
      { _id: 'h3', userId: DEMO_USER_ID, name: '15-Minute Post-Lunch Walk', category: 'Activity', streak: 4, completedToday: true },
      { _id: 'h4', userId: DEMO_USER_ID, name: 'No Screens 30m Before Bed', category: 'Sleep', streak: 5, completedToday: false }
    ];

    this.chartData = {
      labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      steps: [8420, 9150, 7800, 10200, 8900, 6400, 6900],
      calories: [1850, 1920, 1780, 2010, 1890, 1650, 1480]
    };
  }

  getDashboardData(userId) {
    const totalCalories = this.meals.reduce((sum, m) => sum + (Number(m.calories) || 0), 0);
    const totalProtein = Math.round(this.meals.reduce((sum, m) => sum + (Number(m.proteinG) || 0), 0) * 10) / 10;
    const totalCarbs = Math.round(this.meals.reduce((sum, m) => sum + (Number(m.carbsG) || 0), 0) * 10) / 10;
    const totalFat = Math.round(this.meals.reduce((sum, m) => sum + (Number(m.fatG) || 0), 0) * 10) / 10;

    const totalWaterMl = this.waterLogs.reduce((sum, w) => sum + (Number(w.amountMl) || 0), 0);
    const waterGlasses = Math.floor(totalWaterMl / 250);

    const exerciseMinutes = this.exercises.reduce((sum, e) => sum + (Number(e.durationMinutes) || 0), 0);
    const exerciseCals = this.exercises.reduce((sum, e) => sum + (Number(e.caloriesBurned) || 0), 0);

    const stepPct = Math.min(100, Math.round((this.activity.steps / this.goals.dailySteps) * 100));
    const calPct = Math.min(100, Math.round((totalCalories / this.goals.dailyCalories) * 100));
    const waterPct = Math.min(100, Math.round((totalWaterMl / this.goals.dailyWaterMl) * 100));

    return {
      success: true,
      profile: this.profile,
      goals: this.goals,
      notif: this.notif,
      activity: this.activity,
      meals: this.meals,
      nutrition: {
        calories: totalCalories,
        protein: totalProtein,
        carbs: totalCarbs,
        fat: totalFat
      },
      water: {
        totalMl: totalWaterMl,
        glasses: waterGlasses
      },
      exercise: {
        minutes: exerciseMinutes,
        calories: exerciseCals,
        logs: this.exercises
      },
      habits: this.habits,
      percentages: {
        steps: stepPct,
        calories: calPct,
        water: waterPct
      },
      chartData: this.chartData,
      aiInsight: 'Steps are below your weekly average. A 15-minute walk after lunch would close the gap.'
    };
  }

  addMeal(userId, meal) {
    const newMeal = {
      _id: 'm_' + Date.now(),
      userId: userId || DEMO_USER_ID,
      date: new Date().toISOString().split('T')[0],
      mealTime: meal.mealTime || 'Lunch',
      mealName: meal.mealName,
      category: meal.category || 'Balanced',
      calories: Number(meal.calories) || 0,
      proteinG: Number(meal.proteinG) || 0,
      carbsG: Number(meal.carbsG) || 0,
      fatG: Number(meal.fatG) || 0,
      description: meal.description || ''
    };
    this.meals.push(newMeal);
    return newMeal;
  }

  deleteMeal(userId, id) {
    this.meals = this.meals.filter(m => m._id !== id);
    return true;
  }

  addWater(userId, amountMl = 250) {
    const entry = {
      _id: 'w_' + Date.now(),
      userId: userId || DEMO_USER_ID,
      amountMl: Number(amountMl) || 250,
      date: new Date().toISOString().split('T')[0]
    };
    this.waterLogs.push(entry);
    const totalMl = this.waterLogs.reduce((sum, w) => sum + w.amountMl, 0);
    return { entry, totalMl, glasses: Math.floor(totalMl / 250) };
  }

  addExercise(userId, exercise) {
    const entry = {
      _id: 'ex_' + Date.now(),
      userId: userId || DEMO_USER_ID,
      activityName: exercise.activityName,
      durationMinutes: Number(exercise.durationMinutes) || 30,
      caloriesBurned: Number(exercise.caloriesBurned) || 150,
      date: new Date().toISOString().split('T')[0]
    };
    this.exercises.push(entry);
    return entry;
  }

  addHabit(userId, habit) {
    const entry = {
      _id: 'h_' + Date.now(),
      userId: userId || DEMO_USER_ID,
      name: habit.name,
      category: habit.category || 'Wellness',
      streak: 1,
      completedToday: false
    };
    this.habits.push(entry);
    return entry;
  }

  toggleHabit(userId, habitId) {
    const habit = this.habits.find(h => h._id === habitId);
    if (habit) {
      habit.completedToday = !habit.completedToday;
      habit.streak = habit.completedToday ? habit.streak + 1 : Math.max(0, habit.streak - 1);
      return habit;
    }
    return null;
  }

  syncActivity(userId, stepsToAdd = 500) {
    this.activity.steps += stepsToAdd;
    this.activity.distanceKm = Math.round((this.activity.steps * 0.0007) * 10) / 10;
    this.activity.activeMinutes += Math.round(stepsToAdd / 100);
    this.activity.caloriesBurned += Math.round(stepsToAdd * 0.04);
    return this.activity;
  }

  updateProfile(userId, data) {
    Object.assign(this.profile, data);
    if (data.goals) Object.assign(this.goals, data.goals);
    if (data.notif) Object.assign(this.notif, data.notif);
    return { profile: this.profile, goals: this.goals, notif: this.notif };
  }
}

const inMemoryStore = new InMemoryStore();

module.exports = { inMemoryStore, DEMO_USER_ID };
