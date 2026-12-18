/**
 * Advanced RAG-Based AI NutriCoach Service
 * Combines curated knowledge base retrieval (RAG), semantic HealthyMeal lookup,
 * authenticated user profile/nutrition telemetry, and strict health safeguards.
 */

const ragService = require('./ragService');
const vectorSearchService = require('./vectorSearchService');

const SYSTEM_PROMPT = `
You are NutritionHub AI NutriCoach, a knowledgeable, empathetic, science-grounded personal nutrition and wellness assistant.

CORE RESPONSIBILITIES:
- Answer natural-language questions on balanced diets, weight loss/gain, macronutrients, micronutrients/vitamins/minerals, meal planning, food substitutions, hydration, physical activity, sleep, and habit consistency.
- Ground factual explanations in the RETRIEVED KNOWLEDGE BASE excerpts provided below when relevant. Do NOT invent citations or claim a source was retrieved if it is not in the provided context.
- Personalize suggestions using ONLY the provided AUTHENTICATED USER TELEMETRY (profile, goals, logged meals, macros, remaining calories, steps, water, habits). Never invent missing user profile details; if a profile metric is missing, state that gently.
- When recommending meals from the MATCHED DATABASE MEALS section, quote their exact nutritional estimates and clarify that values are realistic estimates.

STRICT HEALTH SAFEGUARDS:
- You provide general wellness and nutrition guidance ONLY.
- NEVER diagnose diseases, prescribe medications/dosages, or replace licensed medical doctors or registered clinicians.
- If the user describes potentially serious medical symptoms or emergencies, immediately recommend seeking qualified medical attention or emergency care.
`;

const RED_FLAG_PATTERNS = [
  /\b(chest pain|heart attack|can'?t breathe|difficulty breathing|shortness of breath|fainting|passed out|unconscious)\b/i,
  /\b(severe allergic|anaphylaxis|throat swelling|swollen tongue|coughing blood|vomiting blood)\b/i,
  /\b(suicid|self[- ]harm|kill myself|starving myself|purging|bulimia|anorexia)\b/i,
  /\b(insulin dose|prescribe|prescription medication|medication dosage|diagnose my)\b/i
];

const detectHealthRedFlag = (text) => {
  if (typeof text !== 'string') return false;
  return RED_FLAG_PATTERNS.some(rx => rx.test(text));
};

const getMedicalSafetyResponse = () => (
  `### Please Seek Medical Attention\n\n` +
  `I am **NutritionHub AI NutriCoach**, a general wellness and nutrition assistant—not a doctor or emergency medical service.\n\n` +
  `Because your message mentions symptoms or medical care that require professional clinical judgment:\n` +
  `- If you are experiencing **chest pain, trouble breathing, fainting, severe swelling, or an immediate health crisis**, please **contact emergency services or go to the nearest emergency room right away**.\n` +
  `- For medication dosing, diagnoses, or specialized medical conditions, please consult a **licensed physician or qualified healthcare professional**.\n\n` +
  `Once you are safe and cleared by a clinician, I am happy to help you track everyday meals, hydration, and gentle wellness habits.`
);

const shouldIncludeMealSuggestions = (text) => {
  return /\b(eat|breakfast|lunch|dinner|snack|meal|meals|food|hungry|protein|vegetarian|low[- ]calorie|under \d+|substitute|swap|diet|remaining calories)\b/i.test(text);
};

const extractCalorieCeiling = (text, remainingCalories) => {
  const explicitMatch = text.match(/\bunder\s+(\d{2,4})\s*(?:kcal|cal|calories)?\b/i);
  if (explicitMatch) {
    const val = Number(explicitMatch[1]);
    if (Number.isFinite(val) && val >= 50) return val;
  }
  if (/\bremaining calories\b/i.test(text) && Number.isFinite(remainingCalories) && remainingCalories > 100) {
    return remainingCalories;
  }
  return null;
};

const detectCategoryHint = (text) => {
  const lower = text.toLowerCase();
  if (lower.includes('breakfast')) return 'Breakfast';
  if (lower.includes('lunch')) return 'Lunch';
  if (lower.includes('dinner')) return 'Dinner';
  if (lower.includes('snack')) return 'Snacks';
  return 'All';
};

/**
 * Generates a concise dashboard insight using Gemini when configured,
 * or real metric-driven logic when offline.
 */
const generateDailyInsight = async (userName, steps, stepGoal, calories, calGoal, waterGlasses, waterGoal, recentMeals) => {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = process.env.GEMINI_MODEL || 'gemini-1.5-flash';

  const fallbackInsight = () => {
    if (calories === 0) {
      return `No meals logged yet today—log your first meal in the Food Tracker to keep your ${calGoal.toLocaleString()} kcal nutrition insights accurate.`;
    }
    if (calories > calGoal) {
      return `Today's intake (${calories.toLocaleString()} kcal) is ${(calories - calGoal).toLocaleString()} kcal above your ${calGoal.toLocaleString()} kcal target. A light walk and extra water can help keep your day balanced.`;
    }
    if (steps < stepGoal * 0.7) {
      return `You're at ${steps.toLocaleString()} of ${stepGoal.toLocaleString()} steps today. A brisk 15-minute walk would add ~1,500–2,000 steps toward your goal.`;
    }
    if (waterGlasses < waterGoal * 0.5) {
      return `Hydration is at ${waterGlasses} of ${waterGoal} glasses today—drinking a glass before your next meal helps keep energy steady.`;
    }
    if (steps >= stepGoal) {
      return `Great work reaching ${steps.toLocaleString()} steps today! Focus on balanced recovery meals and consistent sleep tonight.`;
    }
    return `Steady progress today (${calories.toLocaleString()}/${calGoal.toLocaleString()} kcal, ${steps.toLocaleString()} steps). Keep prioritizing whole foods and regular hydration.`;
  };

  if (!apiKey) return fallbackInsight();

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const prompt = `
    ${SYSTEM_PROMPT}
    User: ${userName}
    - Daily Steps: ${steps} / ${stepGoal}
    - Calories: ${calories} / ${calGoal} kcal
    - Water: ${waterGlasses} / ${waterGoal} glasses
    - Recent Meals: ${recentMeals}
    Write 1-2 concise, practical sentences of wellness encouragement grounded ONLY in these metrics.
  `;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.5, maxOutputTokens: 120 }
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return fallbackInsight();
    const data = await res.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || fallbackInsight();
  } catch (err) {
    return fallbackInsight();
  }
};

/**
 * Synthesizes a structured RAG-grounded answer when GEMINI_API_KEY is not configured.
 * Uses genuinely retrieved RAG knowledge chunks, live user context, and semantic meal search results.
 */
const buildRagGroundedFallbackReply = ({ userMessage, userContext, retrievedChunks, matchedMeals }) => {
  const safeNumber = (value, fallback = 0) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  };

  userContext = {
    ...(userContext && typeof userContext === 'object' ? userContext : {}),
    calories: safeNumber(userContext?.calories),
    calGoal: safeNumber(userContext?.calGoal, 1900),
    steps: safeNumber(userContext?.steps),
    stepGoal: safeNumber(userContext?.stepGoal, 9000),
    proteinG: safeNumber(userContext?.proteinG),
    carbsG: safeNumber(userContext?.carbsG),
    fatG: safeNumber(userContext?.fatG),
    waterGlasses: safeNumber(userContext?.waterGlasses),
    waterGoalGlasses: safeNumber(userContext?.waterGoalGlasses, 8)
  };

  userMessage = String(userMessage || '');
  retrievedChunks = Array.isArray(retrievedChunks) ? retrievedChunks : [];
  matchedMeals = Array.isArray(matchedMeals) ? matchedMeals : [];
  const parts = [];
  const remainingCal = Math.max(0, (userContext.calGoal || 1900) - (userContext.calories || 0));
  const overCal = Math.max(0, (userContext.calories || 0) - (userContext.calGoal || 1900));
  const remainingSteps = Math.max(0, (userContext.stepGoal || 9000) - (userContext.steps || 0));

  // 1. Personal telemetry header when nutrition/progress is relevant
  const lower = userMessage.toLowerCase();
  const isPersonalQuery = /\b(my|i|me|today|current|diet|remaining|progress|balanced|macro|protein|calorie|step|water|habit|weight)\b/i.test(lower);

  if (isPersonalQuery) {
    const bmiText = userContext.bmi ? ` | Estimated BMI: **${userContext.bmi}**` : '';
    const summaryLine =
      overCal > 0
        ? `You've logged **${userContext.calories.toLocaleString()} kcal** today (**${overCal.toLocaleString()} kcal above** your ${userContext.calGoal.toLocaleString()} kcal target)`
        : `You've logged **${userContext.calories.toLocaleString()} / ${userContext.calGoal.toLocaleString()} kcal** today (**${remainingCal.toLocaleString()} kcal remaining**)`;

    parts.push(
      `### Your Current Snapshot\n` +
      `${summaryLine} · Macros: **${userContext.proteinG}g protein**, **${userContext.carbsG}g carbs**, **${userContext.fatG}g fat** · ` +
      `Steps: **${userContext.steps.toLocaleString()} / ${userContext.stepGoal.toLocaleString()}** (${remainingSteps.toLocaleString()} left) · ` +
      `Water: **${userContext.waterGlasses} / ${userContext.waterGoalGlasses} glasses**${bmiText}.`
    );

    if (lower.includes('balanced') || lower.includes('current diet')) {
      const pCal = (userContext.proteinG || 0) * 4;
      const cCal = (userContext.carbsG || 0) * 4;
      const fCal = (userContext.fatG || 0) * 9;
      const macroTotal = pCal + cCal + fCal;
      if (macroTotal > 0) {
        const pPct = Math.round((pCal / macroTotal) * 100);
        const cPct = Math.round((cCal / macroTotal) * 100);
        const fPct = Math.max(0, 100 - pPct - cPct);
        parts.push(
          `**Macro Balance So Far:** ~${pPct}% protein, ${cPct}% carbs, ${fPct}% fat ` +
          `(AMDR reference ranges: 10–35% protein, 45–65% carbs, 20–35% fat).` +
          (pPct < 15 ? ' Adding a lean protein source (eggs, Greek yogurt, grilled chicken, or daal) would improve satiety.' : '')
        );
      } else {
        parts.push('No meals have been logged yet today, so log your meals in the Food Tracker to evaluate today\'s macro balance.');
      }
    }
  }

  // 2. Retrieved RAG Knowledge Base Guidance
  if (retrievedChunks.length > 0) {
    const kbLines = retrievedChunks.slice(0, 3).map(chunk => `- **${chunk.title}:** ${chunk.content}`);
    parts.push(`### Nutrition & Wellness Guidance\n${kbLines.join('\n\n')}`);
  } else if (matchedMeals.length === 0 && !isPersonalQuery) {
    parts.push(
      `I could not find a specific reference matching that exact topic in the NutritionHub knowledge base. ` +
      `Try asking about balanced diets, macronutrients, vitamins and minerals, weight management, vegetarian proteins, reducing sugar, hydration, exercise recovery, sleep, or healthy meal ideas.`
    );
  }

  // 3. Semantic Meal Recommendations from HealthyMeal database
  if (matchedMeals.length > 0) {
    const mealLines = matchedMeals.slice(0, 4).map(m =>
      `- **${m.name}** (${m.category} · *${m.servingSize}*): ~**${m.calories} kcal** | ${m.proteinG}g P · ${m.carbsG}g C · ${m.fatG}g F`
    );
    parts.push(
      `### Recommended Meals from NutritionHub Database *(estimated per serving)*\n${mealLines.join('\n')}`
    );
  }

  // 4. Honest source attribution only if chunks were retrieved
  if (retrievedChunks.length > 0) {
    const uniqueSources = [...new Set(retrievedChunks.map(c => `${c.title} (${c.source})`))];
    parts.push(`*Sources retrieved: ${uniqueSources.join('; ')}.*`);
  }

  parts.push(`*General wellness guidance only — not medical advice or diagnosis.*`);
  return parts.join('\n\n');
};

/**
 * Main Advanced RAG AI NutriCoach Entry Point
 */
const chatWithAssistant = async (userMessage, history = [], userContext = {}) => {
  if (detectHealthRedFlag(userMessage)) {
    return {
      reply: getMedicalSafetyResponse(),
      retrievedSources: [],
      safetyFlagged: true,
      mode: 'safety_guard'
    };
  }

  // 1. Retrieve relevant chunks from NutritionKnowledgeDocument (RAG)
  const retrievedChunks = await ragService.retrieveRelevantKnowledge(userMessage, {
    topK: 4,
    minScore: 0.22
  });

  // 2. Retrieve semantically relevant HealthyMeals when user asks for meal/food recommendations
  let matchedMeals = [];
  if (shouldIncludeMealSuggestions(userMessage)) {
    const remainingCalories = Math.max(0, (userContext.calGoal || 1900) - (userContext.calories || 0));
    const maxCalories = extractCalorieCeiling(userMessage, remainingCalories);
    const category = detectCategoryHint(userMessage);
    const dietary = /\bvegetarian\b/i.test(userMessage) ? 'Vegetarian' : (/\bvegan\b/i.test(userMessage) ? 'Vegan' : '');

    matchedMeals = await vectorSearchService.searchMeals({
      query: userMessage,
      category,
      maxCalories,
      dietary,
      limit: 5
    });
  }

  const retrievedSources = retrievedChunks.map(c => ({
    title: c.title,
    category: c.category,
    source: c.source,
    score: c.score
  }));

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = process.env.GEMINI_MODEL || 'gemini-1.5-flash';

  // 3. If Gemini API key is configured, run full Augmented Generation
  if (apiKey) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const ragSection = retrievedChunks.length > 0
      ? retrievedChunks.map((c, idx) => `[KB-${idx + 1}] Title: ${c.title} | Source: ${c.source}\n${c.content}`).join('\n\n')
      : 'No knowledge base chunks exceeded the relevance threshold for this query. Do not claim any source was retrieved.';

    const mealsSection = matchedMeals.length > 0
      ? matchedMeals.map(m => `- ${m.name} (${m.category}, ${m.servingSize}): ~${m.calories} kcal, ${m.proteinG}g protein, ${m.carbsG}g carbs, ${m.fatG}g fat [${(m.dietaryTags || []).join(', ')}]`).join('\n')
      : 'No meal database candidates matched or meal lookup was not needed.';

    const historyText = Array.isArray(history) && history.length > 0
      ? history.slice(-6).map(h => `${h.role === 'user' ? 'User' : 'NutriCoach'}: ${h.content}`).join('\n')
      : 'No prior messages in this session.';

    const prompt = `
${SYSTEM_PROMPT}

AUTHENTICATED USER TELEMETRY (use only what is present; do not invent missing fields):
${JSON.stringify(userContext, null, 2)}

RETRIEVED KNOWLEDGE BASE CONTEXT:
${ragSection}

MATCHED DATABASE MEALS (if recommending meals, note values are estimates):
${mealsSection}

RECENT CONVERSATION HISTORY:
${historyText}

CURRENT USER QUESTION:
${userMessage}
    `;

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.55, maxOutputTokens: 800 }
        }),
        signal: AbortSignal.timeout(12000)
      });

      if (res.ok) {
        const data = await res.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) {
          return {
            reply: text,
            retrievedSources,
            safetyFlagged: false,
            mode: 'gemini_rag'
          };
        }
      }
    } catch (err) {
      // Fall through to RAG-grounded local synthesizer
    }
  }

  // 4. Local RAG-grounded synthesizer (when GEMINI_API_KEY is unset or unavailable)
  const fallbackReply = buildRagGroundedFallbackReply({
    userMessage,
    userContext,
    retrievedChunks,
    matchedMeals
  });

  return {
    reply: fallbackReply,
    retrievedSources,
    safetyFlagged: false,
    mode: 'rag_local_synthesizer'
  };
};

const generateWeeklyReportReview = async (userName, avgSteps, stepRate, calDays, waterRate, habitRate) => {
  if (avgSteps === 0 && calDays === 0 && waterRate === 0) {
    return `Welcome, ${userName}! Log your meals, water, steps, or habits during the week to unlock personalized weekly trends and insights.`;
  }
  return `Weekly summary for ${userName}: You logged meals on ${calDays} day(s), averaged ${avgSteps.toLocaleString()} steps/day (${stepRate}% of target), maintained ${waterRate}% hydration consistency, and achieved ${habitRate}% habit completion.`;
};

module.exports = {
  detectHealthRedFlag,
  generateDailyInsight,
  chatWithAssistant,
  generateWeeklyReportReview
};
