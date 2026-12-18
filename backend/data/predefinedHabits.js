/**
 * Predefined Healthy Habits Catalog
 */

const getPredefinedHabits = (goals = {}) => [
  {
    habitKey: 'drink_water',
    name: 'Drink Sufficient Water',
    category: 'Hydration',
    description: 'Reach your daily hydration target to support energy, focus, and digestion.',
    icon: 'bi-droplet-fill',
    targetValue: Number(goals.dailyWaterMl) || 2000,
    targetUnit: 'ml'
  },
  {
    habitKey: 'walk_regularly',
    name: 'Walk Regularly',
    category: 'Activity',
    description: 'Stay active throughout the day and work toward your daily step goal.',
    icon: 'bi-person-walking',
    targetValue: Number(goals.dailySteps) || 9000,
    targetUnit: 'steps'
  },
  {
    habitKey: 'exercise_30m',
    name: 'Exercise for 30 Minutes',
    category: 'Fitness',
    description: 'Complete at least 30 minutes of brisk walking, stretching, or structured exercise.',
    icon: 'bi-heart-pulse-fill',
    targetValue: 30,
    targetUnit: 'mins'
  },
  {
    habitKey: 'eat_fruits',
    name: 'Eat Fresh Fruits',
    category: 'Nutrition',
    description: 'Include fresh whole fruits rich in fiber, potassium, and vitamins.',
    icon: 'bi-apple',
    targetValue: 2,
    targetUnit: 'servings'
  },
  {
    habitKey: 'eat_vegetables',
    name: 'Eat Vegetables',
    category: 'Nutrition',
    description: 'Add colorful vegetables to lunch and dinner for micronutrients and fullness.',
    icon: 'bi-flower1',
    targetValue: 3,
    targetUnit: 'servings'
  },
  {
    habitKey: 'avoid_sugary_drinks',
    name: 'Avoid Sugary Drinks',
    category: 'Nutrition',
    description: 'Choose water, infused water, or unsweetened tea instead of sodas or packaged juices.',
    icon: 'bi-cup-straw',
    targetValue: 1,
    targetUnit: 'day'
  },
  {
    habitKey: 'consistent_sleep',
    name: 'Maintain a Consistent Sleep Schedule',
    category: 'Sleep',
    description: 'Aim for consistent bed and wake times supporting restful nightly sleep.',
    icon: 'bi-moon-stars-fill',
    targetValue: Number(goals.sleepHours) || 8,
    targetUnit: 'hours'
  },
  {
    habitKey: 'protein_breakfast',
    name: 'Eat a Protein-Rich Breakfast',
    category: 'Nutrition',
    description: 'Start your day with eggs, Greek yogurt, oatmeal with seeds, or besan chilla.',
    icon: 'bi-egg-fried',
    targetValue: 1,
    targetUnit: 'meal'
  },
  {
    habitKey: 'limit_processed_food',
    name: 'Avoid Excessive Processed Food',
    category: 'Nutrition',
    description: 'Favor home-cooked, minimally processed whole meals over ultra-processed snacks.',
    icon: 'bi-shield-check',
    targetValue: 1,
    targetUnit: 'day'
  }
];

module.exports = { getPredefinedHabits };
