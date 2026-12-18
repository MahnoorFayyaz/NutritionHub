/**
 * Embedding Service for Semantic Meal Search & RAG Knowledge Retrieval
 * Uses Google Gemini Embeddings (when GEMINI_API_KEY is configured) or a
 * deterministic 384-dimensional local semantic + subword dense vector engine.
 */

const LOCAL_MODEL_ID = 'nutritionhub-local-semantic-v2';
const LOCAL_DIMENSION = 512;
const CONCEPT_AXES = 64;
const HASH_AXES = LOCAL_DIMENSION - CONCEPT_AXES; // 448

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'for', 'of',
  'to', 'in', 'on', 'at', 'with', 'and', 'or', 'but', 'by', 'from', 'as',
  'that', 'this', 'it', 'i', 'me', 'my', 'you', 'your', 'what', 'which',
  'how', 'can', 'should', 'would', 'could', 'some', 'any', 'good', 'best',
  'something', 'want', 'need', 'give', 'suggest', 'recommend', 'tell', 'about'
]);

/**
 * Curated nutrition & wellness semantic concept groups (64 orthogonal concept dimensions).
 * Maps synonyms, phrasing variations, and nutritional intents to shared semantic coordinates.
 */
const SEMANTIC_CONCEPTS = [
  ['protein', 'high-protein', 'rich', 'amino', 'muscle', 'lean', 'chicken', 'egg', 'eggs', 'fish', 'salmon', 'tuna', 'yogurt', 'greek', 'tofu', 'lentil', 'lentils', 'daal', 'chickpea', 'chickpeas', 'chana', 'paneer', 'tikka', 'whey', 'strength', 'recovery'],
  ['low-calorie', 'light', 'fewer', 'less', 'calorie', 'calories', 'kcal', 'diet', 'weight', 'loss', 'lose', 'slim', 'slimming', 'deficit', 'lean', 'manage', 'management'],
  ['low-fat', 'lean', 'grilled', 'steamed', 'baked', 'boiled', 'roasted', 'light', 'nonfat', 'fat-free', 'without', 'oil'],
  ['carbohydrate', 'carbs', 'complex', 'grain', 'grains', 'oat', 'oats', 'oatmeal', 'rice', 'brown', 'bread', 'toast', 'whole-wheat', 'roti', 'chapati', 'quinoa', 'energy', 'fuel'],
  ['fat', 'fats', 'healthy-fats', 'omega', 'omega-3', 'unsaturated', 'almond', 'almonds', 'walnut', 'walnuts', 'nuts', 'nut', 'chia', 'flax', 'olive', 'avocado', 'peanut', 'butter'],
  ['fiber', 'high-fiber', 'fibre', 'digestive', 'digestion', 'gut', 'fullness', 'satiety', 'oats', 'oatmeal', 'lentils', 'chickpeas', 'vegetables', 'veggies', 'beans', 'whole', 'fruit'],
  ['breakfast', 'morning', 'wake', 'brunch', 'start', 'early', 'paratha', 'omelette', 'smoothie', 'toast', 'oats', 'cereal'],
  ['lunch', 'midday', 'afternoon', 'noon', 'bowl', 'salad', 'meal', 'platter'],
  ['dinner', 'evening', 'night', 'supper', 'light', 'soup', 'shorba', 'steamed', 'grilled'],
  ['snack', 'snacks', 'snacking', 'bite', 'bites', 'craving', 'between', 'mini', 'quick', 'post-workout', 'pre-workout', 'workout', 'exercise', 'gym'],
  ['vegetarian', 'veggie', 'meatless', 'plant', 'plant-based', 'vegan', 'dairy', 'tofu', 'lentil', 'lentils', 'chickpea', 'beans', 'paneer', 'besan', 'daal', 'vegetable'],
  ['vegan', 'plant-based', 'plant', 'dairy-free', 'tofu', 'lentil', 'chickpea', 'fruit', 'apple', 'banana', 'oats', 'nuts', 'almond'],
  ['pakistani', 'desi', 'south-asian', 'daal', 'dal', 'chapati', 'roti', 'chana', 'chaat', 'tikka', 'bhindi', 'khichdi', 'besan', 'raita', 'shorba', 'spiced'],
  ['hydration', 'water', 'hydrate', 'fluid', 'fluids', 'electrolyte', 'electrolytes', 'drink', 'drinking', 'thirst', 'dehydration', 'glass', 'ml'],
  ['sugar', 'sugary', 'sweet', 'glucose', 'glycemic', 'insulin', 'diabetic', 'diabetes', 'added', 'soda', 'juice', 'reduce', 'cut'],
  ['vitamin', 'vitamins', 'mineral', 'minerals', 'micronutrient', 'micronutrients', 'iron', 'calcium', 'magnesium', 'potassium', 'zinc', 'b12', 'vitamin-c', 'vitamin-d', 'immunity'],
  ['sleep', 'sleeping', 'rest', 'insomnia', 'bedtime', 'circadian', 'melatonin', 'recovery', 'fatigue', 'tired'],
  ['exercise', 'workout', 'activity', 'fitness', 'walk', 'walking', 'steps', 'cardio', 'strength', 'aerobic', 'active', 'post-exercise', 'training', 'burn'],
  ['weight-gain', 'gain', 'bulking', 'surplus', 'mass', 'underweight', 'calorie-dense', 'nuts', 'smoothie', 'dates'],
  ['weight-loss', 'lose', 'fat-loss', 'cutting', 'deficit', 'obesity', 'overweight', 'under', 'low-calorie', 'portion'],
  ['fruit', 'fruits', 'apple', 'apples', 'banana', 'bananas', 'berry', 'berries', 'strawberry', 'dates', 'antioxidant', 'antioxidants'],
  ['vegetable', 'vegetables', 'veggies', 'greens', 'salad', 'broccoli', 'spinach', 'okra', 'bhindi', 'tomato', 'cucumber', 'carrot'],
  ['dairy', 'yogurt', 'greek', 'milk', 'raita', 'paneer', 'probiotic', 'calcium', 'gut'],
  ['poultry', 'chicken', 'breast', 'tikka', 'grilled', 'stir-fry'],
  ['seafood', 'fish', 'salmon', 'fillet', 'omega-3', 'omega'],
  ['egg', 'eggs', 'boiled', 'omelette', 'scrambled'],
  ['legume', 'legumes', 'lentil', 'lentils', 'daal', 'chickpea', 'chickpeas', 'chana', 'beans', 'besan', 'hummus'],
  ['soup', 'warm', 'broth', 'shorba', 'soothing', 'light'],
  ['salad', 'fresh', 'raw', 'crunchy', 'greens', 'chaat'],
  ['heart', 'cardiovascular', 'cholesterol', 'sodium', 'blood', 'pressure', 'potassium', 'dash', 'mediterranean'],
  ['habit', 'habits', 'routine', 'streak', 'consistency', 'daily', 'lifestyle', 'sustainable'],
  ['planning', 'plan', 'prep', 'schedule', 'timing', 'balanced', 'plate', 'portion', 'substitute', 'substitution', 'swap', 'alternative']
];

const STEM_RULES = [
  [/ies$/, 'y'],
  [/ves$/, 'f'],
  [/ing$/, ''],
  [/ed$/, ''],
  [/es$/, ''],
  [/s$/, '']
];

const normalizeToken = (word) => {
  let w = word.toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!w || w.length < 2) return '';
  for (const [pattern, replacement] of STEM_RULES) {
    if (w.length > 4 && pattern.test(w)) {
      w = w.replace(pattern, replacement);
      break;
    }
  }
  return w;
};

const fnv1aHash = (str, seed = 2166136261) => {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
};

const l2Normalize = (vec) => {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return vec;
  const out = new Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = Math.round((vec[i] / norm) * 1e6) / 1e6;
  }
  return out;
};

/**
 * Generates a deterministic 384-dim dense semantic embedding vector locally.
 */
const embedLocalSemantic = (text) => {
  const vec = new Array(LOCAL_DIMENSION).fill(0);
  if (typeof text !== 'string' || !text.trim()) return vec;

  const clean = text.toLowerCase().replace(/[^a-z0-9-\s]/g, ' ');
  const rawTokens = clean.split(/\s+/).filter(Boolean);
  const tokens = [];

  for (const raw of rawTokens) {
    if (STOP_WORDS.has(raw)) continue;
    tokens.push(raw);
    const stemmed = normalizeToken(raw);
    if (stemmed && stemmed !== raw) tokens.push(stemmed);
  }

  // Bigrams for phrase intent ("high protein", "low fat", "post workout", "weight loss")
  for (let i = 0; i < rawTokens.length - 1; i++) {
    tokens.push(`${rawTokens[i]}-${rawTokens[i + 1]}`);
  }

  // 1. Semantic Concept Axes (0 .. CONCEPT_AXES - 1)
  for (let c = 0; c < SEMANTIC_CONCEPTS.length && c < CONCEPT_AXES; c++) {
    const terms = SEMANTIC_CONCEPTS[c];
    let hits = 0;
    for (const tok of tokens) {
      if (terms.includes(tok)) hits += 1;
    }
    if (hits > 0) {
      // Sublinear TF weighting + strong semantic projection
      vec[c] += (1 + Math.log(hits)) * 2.8;
    }
  }

  // Handle negated nutritional intent (e.g. "low in fat", "fewer calories", "no sugar")
  if (/\b(low|fewer|less|no|avoid|reduce|cut|without)\b.*\b(fat|fats|oil|greasy)\b/.test(clean)) {
    vec[2] += 3.2; // low-fat concept boost
    vec[4] *= 0.2; // suppress high-fat axis
  }
  if (/\b(low|fewer|less|light|under|deficit)\b.*\b(calorie|calories|kcal)\b/.test(clean) || /\blight\b/.test(clean)) {
    vec[1] += 3.0; // low-calorie concept boost
  }

  // 2. Subword 4-Gram + Token Signed Projection Axes (CONCEPT_AXES .. 511)
  for (const tok of tokens) {
    const idx = CONCEPT_AXES + (fnv1aHash(`tok:${tok}`) % HASH_AXES);
    const sign = ((fnv1aHash(`sign:${tok}`, 97) >>> 8) & 1) === 0 ? 1 : -1;
    vec[idx] += sign * 1.4;

    if (tok.length >= 4) {
      const padded = `^${tok}$`;
      for (let j = 0; j <= padded.length - 4; j++) {
        const gram = padded.slice(j, j + 4);
        const gIdx = CONCEPT_AXES + (fnv1aHash(`quad:${gram}`) % HASH_AXES);
        const gSign = ((fnv1aHash(`qsign:${gram}`, 53) >>> 8) & 1) === 0 ? 1 : -1;
        vec[gIdx] += gSign * 0.25;
      }
    }
  }

  return l2Normalize(vec);
};

const getActiveEmbeddingConfig = () => {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const useGemini = Boolean(apiKey) && process.env.EMBEDDING_PROVIDER !== 'local';
  const geminiModel = process.env.GEMINI_EMBEDDING_MODEL || 'text-embedding-004';
  return {
    provider: useGemini ? 'gemini' : 'local',
    model: useGemini ? geminiModel : LOCAL_MODEL_ID,
    apiKey
  };
};

/**
 * Generates an embedding vector for text using Gemini Embeddings API when configured,
 * otherwise using the local 384-dim semantic dense embedder.
 */
const generateEmbedding = async (text, { taskType = 'RETRIEVAL_DOCUMENT', forceLocal = false } = {}) => {
  const cfg = getActiveEmbeddingConfig();

  if (!forceLocal && cfg.provider === 'gemini') {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.model}:embedContent?key=${cfg.apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: `models/${cfg.model}`,
          content: { parts: [{ text: String(text || '').slice(0, 8000) }] },
          taskType
        }),
        signal: AbortSignal.timeout(8000)
      });

      if (res.ok) {
        const data = await res.json();
        const values = data?.embedding?.values;
        if (Array.isArray(values) && values.length > 0) {
          return {
            vector: l2Normalize(values),
            model: cfg.model,
            dimension: values.length,
            provider: 'gemini'
          };
        }
      }
    } catch (err) {
      // Fallback transparently to local semantic embedder
    }
  }

  const vector = embedLocalSemantic(text);
  return {
    vector,
    model: LOCAL_MODEL_ID,
    dimension: vector.length,
    provider: 'local'
  };
};

/**
 * Cosine similarity between two numeric vectors of equal dimension.
 */
const cosineSimilarity = (a, b) => {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
};

module.exports = {
  LOCAL_MODEL_ID,
  LOCAL_DIMENSION,
  getActiveEmbeddingConfig,
  generateEmbedding,
  embedLocalSemantic,
  cosineSimilarity
};
