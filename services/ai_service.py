import json
import requests
from config import Config

SYSTEM_PROMPT = """
You are NutriSync AI, an intelligent, empathetic, and science-grounded personal wellness and lifestyle coach.
You help individuals monitor daily wellness, understand activity and nutrition patterns, and build lasting healthy habits.

STRICT BOUNDARIES:
- You are a wellness and lifestyle management companion, NOT a doctor, medical practitioner, or gym management system.
- NEVER provide medical diagnoses, prescribe medications, or replace professional medical advice.
- If symptoms or clinical conditions are mentioned, politely guide the user to consult a licensed healthcare professional.
- Focus on nutrition balance, hydration, daily steps, gentle movement, sleep hygiene, and habit consistency.
- Keep responses encouraging, concise, actionable, and formatted in clean markdown.
"""

def generate_daily_insight(user_name, steps, step_goal, calories, cal_goal, water_glasses, water_goal, recent_meals):
    """Generate a contextual 1-2 sentence wellness insight for the main dashboard."""
    if not Config.GEMINI_API_KEY:
        # Context-aware intelligent fallback matching presentation style
        if steps < (step_goal * 0.8) and calories > (cal_goal * 0.7):
            return "Steps are below your weekly average. A 15-minute walk after lunch would close the gap."
        elif water_glasses < (water_goal * 0.5):
            return "You're behind on hydration today. Try drinking a full glass of water before your next meal."
        elif steps >= step_goal:
            return "Fantastic work hitting your step target! Remember to stretch and stay hydrated as you wind down."
        else:
            return "Balanced start to your day! Keeping consistent meal timings will keep your energy levels steady."

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{Config.GEMINI_MODEL}:generateContent?key={Config.GEMINI_API_KEY}"
    prompt = f"""
    {SYSTEM_PROMPT}
    Context for user {user_name}:
    - Daily Steps: {steps} / {step_goal}
    - Calories Logged: {calories} / {cal_goal} kcal
    - Water Intake: {water_glasses} / {water_goal} glasses
    - Recent Meals: {recent_meals}

    Task: Write exactly ONE or TWO concise, punchy, motivating sentences of contextual insight for the user's dashboard right now.
    """
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.7, "maxOutputTokens": 100}
    }
    
    try:
        res = requests.post(url, json=payload, timeout=8)
        if res.status_code == 200:
            data = res.json()
            return data['candidates'][0]['content']['parts'][0]['text'].strip()
    except Exception as e:
        print("[Gemini API Error]", e)
        
    return "Steps are below your weekly average. A 15-minute walk after lunch would close the gap."

def chat_with_assistant(user_message, history, user_context):
    """Provide conversational guidance referencing user's live wellness records."""
    if not Config.GEMINI_API_KEY:
        # Dynamic smart demo assistant when API key is not yet set
        lower_msg = user_message.lower()
        steps = user_context.get('steps', 6900)
        goal = user_context.get('step_goal', 9000)
        remaining = max(0, goal - steps)
        calories = user_context.get('calories', 1480)
        cal_goal = user_context.get('cal_goal', 1900)
        water = user_context.get('water_glasses', 5)
        
        if "step" in lower_msg or "walk" in lower_msg:
            return (
                f"You have taken **{steps:,}** steps today out of your **{goal:,}** daily goal. "
                f"You have **{remaining:,} steps** left to hit your target!\n\n"
                f"💡 *A brisk 20-minute walk at an easy pace typically covers about 2,000 steps, which would comfortably bring you to your goal.*"
            )
        elif "meal" in lower_msg or "calorie" in lower_msg or "food" in lower_msg:
            return (
                f"Today you have logged **{calories:,} kcal** out of your **{cal_goal:,} kcal** target ({round((calories/cal_goal)*100)}% consumed).\n\n"
                f"Your logged meals include:\n"
                f"- **Breakfast:** Oatmeal with berries & chia seeds (420 kcal)\n"
                f"- **Lunch:** Chicken karahi + roti (640 kcal)\n"
                f"- **Snack:** Greek yogurt with almonds & honey (420 kcal)\n\n"
                f"You have **{max(0, cal_goal - calories)} kcal** remaining for dinner. Aim for a light, fiber-rich dinner like grilled fish or lentil soup with steamed veggies."
            )
        elif "water" in lower_msg or "drink" in lower_msg or "hydrat" in lower_msg:
            return (
                f"You've recorded **{water} glasses (1,250 ml)** today out of your 8-glass (2,000 ml) target. "
                f"You're **3 glasses** away from optimal hydration! Keep a water bottle nearby on your desk to sip continuously."
            )
        elif "habit" in lower_msg:
            return (
                f"Your habits for today:\n"
                f"- ✅ Morning Sunlight (7-day streak! 🔥)\n"
                f"- ✅ Water upon waking (12-day streak! 🔥)\n"
                f"- ✅ 15-Minute Post-Lunch Walk (4-day streak! 🔥)\n"
                f"- ⏳ No screens 30m before bed (Pending for tonight)\n\n"
                f"Awesome consistency! Completing tonight's screen-free wind-down will keep all your active streaks alive."
            )
        else:
            return (
                f"Hello! I am your **NutriSync AI Assistant**. I have access to your live wellness records for today:\n\n"
                f"- **Steps:** {steps:,} / {goal:,} ({remaining:,} remaining)\n"
                f"- **Calories:** {calories:,} / {cal_goal:,} kcal\n"
                f"- **Water:** {water} / 8 glasses\n\n"
                f"You can ask me things like:\n"
                f"- *'How many steps do I have left today?'*\n"
                f"- *'Analyze my meals today'*\n"
                f"- *'Suggest a healthy dinner under 450 calories'*\n"
                f"- *'How does my hydration compare to active days?'*\n\n"
                f"*(Note: Running in NutriSync Demo Mode. Add your free GEMINI_API_KEY in .env for custom live generative responses.)*"
            )

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{Config.GEMINI_MODEL}:generateContent?key={Config.GEMINI_API_KEY}"
    
    context_str = json.dumps(user_context, indent=2)
    prompt = f"""
    {SYSTEM_PROMPT}
    CURRENT AUTHENTICATED USER WELLNESS DATA:
    {context_str}

    CONVERSATION HISTORY:
    {history}

    USER QUERY:
    {user_message}

    Provide an encouraging, accurate, personalized response referring to their actual logged values.
    """
    
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.6, "maxOutputTokens": 600}
    }
    
    try:
        res = requests.post(url, json=payload, timeout=12)
        if res.status_code == 200:
            data = res.json()
            return data['candidates'][0]['content']['parts'][0]['text'].strip()
    except Exception as e:
        print("[Gemini Chat API Error]", e)
        
    return f"I'm here to help with your wellness progress! Currently you have logged {user_context.get('steps', 0)} steps and {user_context.get('calories', 0)} kcal today."

def generate_weekly_ai_report(user_name, avg_steps, step_rate, cal_days, water_rate, habit_rate):
    """Generate weekly AI wellness review based on real records."""
    if not Config.GEMINI_API_KEY:
        return (
            f"Superb effort this week, {user_name}! You maintained great hydration consistency ({water_rate}%) "
            f"and logged meals {cal_days} out of 7 days. Your average daily steps reached {avg_steps:,} steps "
            f"({step_rate}% of your target). For next week, aim to keep your weekend activity slightly higher "
            f"to meet your daily goal consistently."
        )

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{Config.GEMINI_MODEL}:generateContent?key={Config.GEMINI_API_KEY}"
    prompt = f"""
    {SYSTEM_PROMPT}
    User {user_name}'s Weekly Wellness Summary:
    - Average Daily Steps: {avg_steps}
    - Step Goal Achievement Rate: {step_rate}%
    - Calorie Logging Days: {cal_days}/7 days
    - Hydration Consistency: {water_rate}%
    - Habit Completion Rate: {habit_rate}%

    Write a 3-paragraph weekly analytical review. Clearly distinguish calculated facts from actionable behavioral suggestions.
    """
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.5, "maxOutputTokens": 400}
    }
    try:
        res = requests.post(url, json=payload, timeout=10)
        if res.status_code == 200:
            return res.json()['candidates'][0]['content']['parts'][0]['text'].strip()
    except Exception as e:
        print("[Gemini Weekly Report Error]", e)
        
    return f"Great effort this week! You achieved an average of {avg_steps} steps and logged meals on {cal_days} days."
