/**
 * Curated Nutrition & Wellness Knowledge Base
 * Used for document chunking, embedding, and Retrieval-Augmented Generation (RAG).
 */

const NUTRITION_KNOWLEDGE_DOCUMENTS = [
  {
    docId: 'kb-balanced-plate',
    title: 'Balanced Nutrition & Healthy Plate Fundamentals',
    category: 'Nutrition Fundamentals',
    source: 'WHO Healthy Diet & Harvard T.H. Chan Healthy Eating Plate',
    sourceUrl: 'https://www.who.int/news-room/fact-sheets/detail/healthy-diet',
    tags: ['balanced diet', 'vegetables', 'whole grains', 'protein', 'healthy plate', 'food groups'],
    content: `A balanced daily diet emphasizes vegetables, fruits, whole grains, legumes, nuts, and lean protein sources while limiting free sugars, excess sodium, and trans fats.
    For most meals, fill about half your plate with non-starchy vegetables and fruits (such as spinach, broccoli, cucumber, tomatoes, okra, and berries) for vitamins, minerals, and dietary fiber.
    Reserve roughly one quarter of your plate for whole grains—such as rolled oats, brown rice, quinoa, or whole-wheat chapati/roti—which digest more slowly than refined white flour and help stabilize blood energy.
    Fill the remaining quarter with quality protein such as grilled chicken, fish, eggs, Greek yogurt, lentils (daal), or chickpeas (chana). Include small amounts of unsaturated fats like olive oil, walnuts, almonds, or chia seeds.`
  },
  {
    docId: 'kb-macronutrients',
    title: 'Macronutrients Guide: Protein, Carbohydrates & Fats',
    category: 'Macronutrients',
    source: 'Dietary Guidelines for Americans & National Academies AMDR',
    sourceUrl: 'https://www.dietaryguidelines.gov/',
    tags: ['macronutrients', 'protein', 'carbohydrates', 'fats', 'macros', 'muscle', 'energy'],
    content: `Macronutrients provide energy and building blocks for the body: protein (4 kcal per gram), carbohydrates (4 kcal per gram), and fats (9 kcal per gram).
    Protein supports muscle maintenance, satiety, enzymes, and tissue repair. General wellness guidance suggests roughly 10% to 35% of daily calories from protein (often around 0.8g to 1.2g per kg of body weight for moderately active adults, and up to 1.4-1.6g/kg during structured strength exercise). Good sources include chicken breast, fish, eggs, Greek yogurt, cottage cheese/paneer, tofu, lentils, and chickpeas.
    Carbohydrates are the primary fuel for the brain and active muscles (typically 45% to 65% of calories). Prioritize high-fiber complex carbs—oats, whole-wheat roti, brown rice, beans, and whole fruits—while minimizing refined pastries and sugary drinks.
    Healthy fats (20% to 35% of calories) aid hormone production and fat-soluble vitamin absorption (Vitamins A, D, E, K). Favor monounsaturated and polyunsaturated fats from olive oil, nuts, seeds, and fatty fish over saturated fats and industrial trans fats.`
  },
  {
    docId: 'kb-micronutrients',
    title: 'Essential Vitamins & Minerals for Daily Wellness',
    category: 'Micronutrients',
    source: 'Harvard T.H. Chan School of Public Health - Vitamins & Minerals',
    sourceUrl: 'https://nutritionsource.hsph.harvard.edu/vitamins/',
    tags: ['vitamins', 'minerals', 'micronutrients', 'iron', 'vitamin d', 'calcium', 'potassium', 'b12'],
    content: `Vitamins and minerals support energy metabolism, bone strength, oxygen transport, and immune function even though they contain zero calories.
    Key nutrients to monitor in everyday diets:
    - Iron: Carries oxygen in blood. Found in lean meats, spinach (palak), lentils (daal), and chickpeas. Pairing plant iron with Vitamin C (lemon juice, tomatoes, bell peppers) improves absorption.
    - Calcium & Vitamin D: Support bone density. Sources include plain yogurt, milk, fortified dairy alternatives, leafy greens, fatty fish, and safe morning sunlight exposure.
    - Potassium & Magnesium: Support healthy blood pressure and muscle contraction. Abundant in bananas, potatoes, spinach, beans, almonds, and pumpkin seeds.
    - Vitamin B12: Essential for nerve function and red blood cells. Naturally found in animal foods (eggs, dairy, fish, poultry); strict vegans typically rely on fortified foods or clinician-guided supplementation.`
  },
  {
    docId: 'kb-weight-management',
    title: 'Sustainable Weight Management: Healthy Loss & Weight Gain',
    category: 'Weight Management',
    source: 'CDC & NIDDK Healthy Weight Guidelines',
    sourceUrl: 'https://www.cdc.gov/healthyweight/',
    tags: ['weight loss', 'weight gain', 'weight management', 'calorie deficit', 'calorie surplus', 'satiety'],
    content: `Weight changes depend on long-term energy balance combined with food quality, physical activity, and sleep.
    For healthy, sustainable weight loss, a moderate daily deficit of roughly 300 to 500 kcal below maintenance needs typically supports gradual progress (~0.25 to 0.5 kg per week) without severe fatigue or muscle loss. Emphasize high-protein and high-fiber foods (lentils, vegetables, Greek yogurt, lean chicken, fish) because protein and fiber increase fullness per calorie. Avoid extreme crash diets below 1,200 kcal unless medically supervised.
    For healthy weight gain, add a modest 300 to 500 kcal daily surplus using nutrient-dense whole foods rather than ultra-processed sweets—for example, adding nuts, natural peanut butter, extra whole-wheat chapati, smoothies with yogurt and oats, eggs, and olive oil—paired with resistance exercise to support lean tissue.`
  },
  {
    docId: 'kb-vegetarian-protein',
    title: 'Plant-Based & Vegetarian Protein Sources',
    category: 'Meal Planning',
    source: 'Academy of Nutrition and Dietetics & NHS Eatwell Guide',
    sourceUrl: 'https://www.nhs.uk/live-well/eat-well/',
    tags: ['vegetarian', 'plant protein', 'vegan', 'lentils', 'daal', 'chickpeas', 'tofu', 'greek yogurt', 'eggs'],
    content: `Vegetarian and plant-forward diets can comfortably meet daily protein needs by combining complementary foods across the day.
    Top vegetarian protein options include:
    - Legumes & Pulses: Cooked lentils (masoor/moong daal, ~16-18g protein per cooked bowl), chickpeas (chana, ~14-15g per cup), and gram flour (besan chilla).
    - Dairy & Eggs (for lacto-ovo vegetarians): Plain Greek yogurt (~18-22g per 200g serving), cottage cheese/paneer (~14-18g per 80-100g), and eggs (~6g per large egg).
    - Soy Foods: Firm tofu (~15-20g per 130g serving) and edamame.
    - Nuts & Seeds: Almonds, walnuts, chia seeds, and peanut butter add both protein and healthy fats.
    Pairing grains (whole-wheat chapati or brown rice) with legumes (daal or chickpeas) provides a complete amino acid profile.`
  },
  {
    docId: 'kb-sugar-reduction',
    title: 'Reducing Added Sugar & Improving Glycemic Balance',
    category: 'Healthy Eating',
    source: 'WHO Guideline: Sugars Intake for Adults and Children',
    sourceUrl: 'https://www.who.int/publications/i/item/9789241549028',
    tags: ['sugar', 'reduce sugar', 'sweet drinks', 'soda', 'glycemic', 'cravings', 'fiber'],
    content: `WHO recommends keeping free sugars below 10% of total daily energy intake (and ideally under 5%, roughly 25g or 6 teaspoons per day, for additional benefits).
    Practical ways to lower added sugar without feeling deprived:
    1. Replace sugar-sweetened sodas, packaged juices, and sweetened chai/coffee with plain water, sparkling water with lemon, or unsweetened green tea.
    2. Choose whole fruits (apples, berries, guava, bananas) instead of fruit juices or pastries; whole fruit fiber slows sugar absorption.
    3. Swap flavored sugary yogurt for plain Greek yogurt topped with fresh fruit or cinnamon.
    4. Pair carbohydrate-rich meals with protein and healthy fats (such as peanut butter on apple slices or eggs with whole-wheat toast) to blunt energy spikes and afternoon cravings.`
  },
  {
    docId: 'kb-hydration',
    title: 'Hydration Guidance & Daily Fluid Needs',
    category: 'Hydration',
    source: 'National Academies of Sciences & NHS Hydration Guidance',
    sourceUrl: 'https://www.nhs.uk/live-well/eat-well/food-guidelines-and-food-labels/water-drinks-nutrition/',
    tags: ['hydration', 'water', 'glasses', 'fluids', 'electrolytes', 'exercise hydration'],
    content: `Adequate hydration supports temperature regulation, digestion, nutrient transport, joint lubrication, and cognitive focus.
    While individual fluid needs vary with body size, climate, and activity, general daily fluid benchmarks are roughly 2,000 ml to 2,700 ml (around 8 to 11 glasses) of water and hydrating beverages/foods for most adults, with higher needs in warm climates or during sweaty exercise.
    Helpful habits include drinking 1 glass of water upon waking, keeping water nearby during desk work, drinking a glass before meals, and replenishing fluids after brisk walks or workouts. Pale straw-colored urine is a simple practical indicator of adequate hydration.`
  },
  {
    docId: 'kb-exercise-recovery',
    title: 'Physical Activity, Daily Steps & Post-Workout Recovery',
    category: 'Exercise & Recovery',
    source: 'WHO Physical Activity Guidelines & ACSM',
    sourceUrl: 'https://www.who.int/news-room/fact-sheets/detail/physical-activity',
    tags: ['exercise', 'steps', 'walking', 'workout', 'recovery', 'post-workout', 'cardio', 'strength'],
    content: `Adults generally benefit from at least 150 to 300 minutes of moderate-intensity aerobic physical activity (such as brisk walking, cycling, or swimming) per week, plus muscle-strengthening activities on 2 or more days per week.
    Regular daily step targets of 7,000 to 10,000 steps help break up sedentary time and support cardiovascular and metabolic health; even a 15-minute post-meal walk (~1,500–2,000 steps) improves post-meal glucose handling and adds meaningful daily movement.
    For workout recovery: hydrate after exercise and eat a balanced meal or snack containing protein (15–30g) and complex carbohydrates within a couple of hours—such as Greek yogurt with almonds, grilled chicken with quinoa, boiled eggs with whole-wheat toast, or a berry protein smoothie.`
  },
  {
    docId: 'kb-sleep-habits',
    title: 'Sleep Hygiene & Sustainable Lifestyle Habits',
    category: 'Sleep & Habits',
    source: 'CDC Sleep & Sleep Disorders Guidelines',
    sourceUrl: 'https://www.cdc.gov/sleep/',
    tags: ['sleep', 'recovery', 'habits', 'consistency', 'screens', 'routine', 'appetite'],
    content: `Most adults function best with 7 to 9 hours of consistent, good-quality sleep per night. Short or irregular sleep disrupts hunger-regulating hormones (raising ghrelin and lowering leptin), which often increases cravings for high-sugar, high-calorie snacks the following day.
    Evidence-based sleep hygiene practices include keeping consistent wake and bedtimes, getting 10–15 minutes of morning sunlight, avoiding heavy meals and caffeine late in the evening, and dimming screens 30 to 60 minutes before bed.
    Sustainable habits stick best when stacked onto existing daily cues (such as drinking water right after waking or taking a short walk right after lunch).`
  },
  {
    docId: 'kb-substitutions-pakistani',
    title: 'Smart Food Substitutions & Balanced Pakistani Meal Swaps',
    category: 'Food Substitutions',
    source: 'NutritionHub Practical Dietary Swaps Reference',
    sourceUrl: 'https://nutritionsource.hsph.harvard.edu/',
    tags: ['substitutions', 'swaps', 'pakistani', 'chapati', 'daal', 'chicken tikka', 'oil', 'snacks'],
    content: `Improving daily nutrition rarely requires giving up cultural favorites—small ingredient and cooking swaps substantially improve calorie and macronutrient balance:
    - Refined white naan or deep-fried paratha -> homemade whole-wheat chapati/roti with minimal ghee or oil.
    - Heavy cream- or oil-laden curries -> tomato-onion-spice masalas cooked with 1 to 2 teaspoons of oil per serving, grilled chicken tikka, or slow-simmered masoor/moong daal.
    - Deep-fried samosas or sugary bakery snacks -> dry-roasted chickpeas (bhuna chana), spiced chana chaat with yogurt and fresh veggies, fresh fruit chaat without added sugar, or boiled eggs.
    - Sweetened sodas or sugary milkshakes -> mint cucumber lassi/raita, plain sparkling water with lemon, or berry Greek yogurt smoothies.`
  },
  {
    docId: 'kb-medical-safety',
    title: 'Wellness Boundaries & When to Seek Medical Attention',
    category: 'Safety & Medical Boundaries',
    source: 'NutritionHub Clinical Safety Policy',
    sourceUrl: '',
    tags: ['medical', 'symptoms', 'doctor', 'emergency', 'safety', 'diagnosis'],
    content: `General nutrition and wellness coaching supports healthy everyday lifestyle habits, meal balance, hydration, activity, and sleep—it does not diagnose medical conditions, prescribe medications, or replace licensed healthcare providers.
    Seek prompt medical evaluation from a doctor or urgent medical services if someone experiences chest pain, difficulty breathing, dizziness or fainting, severe allergic swelling, persistent vomiting, unexplained rapid weight loss, blood sugar emergencies, or symptoms of eating disorders. Individuals who are pregnant, breastfeeding, managing kidney disease, diabetes on insulin, or taking prescription medications should consult their physician or registered clinician before making major dietary changes.`
  }
];

module.exports = { NUTRITION_KNOWLEDGE_DOCUMENTS };
