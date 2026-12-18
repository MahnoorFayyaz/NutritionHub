import datetime
from functools import wraps
from flask import Flask, render_template, request, redirect, url_for, flash, session, jsonify
from werkzeug.security import generate_password_hash, check_password_hash

from config import Config
from database import query_db, execute_db, init_db
import services.ai_service as ai_service
import services.health_service as health_service
import services.automation_service as automation_service
import services.whatsapp_service as whatsapp_service

app = Flask(__name__)
app.config.from_object(Config)

# Ensure database tables exist upon startup
with app.app_context():
    init_db()

# ----------------------------------------------------
# Custom Jinja Template Filters & Context Processors
# ----------------------------------------------------
@app.template_filter('format_number')
def format_number_filter(val):
    try:
        return f"{int(val):,}"
    except (ValueError, TypeError):
        return val

@app.context_processor
def inject_global_data():
    now = datetime.datetime.now()
    return {
        'now': now,
        'config': Config,
        'chatwoot_script': whatsapp_service.format_chatwoot_widget_script(),
        'round': round,
        'min': min,
        'max': max
    }

def login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            flash("Please sign in to access this page.", "warning")
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    return decorated_function

# ----------------------------------------------------
# 1. Landing & Authentication Routes
# ----------------------------------------------------
@app.route('/')
def index():
    if 'user_id' in session:
        return redirect(url_for('dashboard'))
    return render_template('index.html')

@app.route('/register', methods=['GET', 'POST'])
def register():
    if 'user_id' in session:
        return redirect(url_for('dashboard'))

    if request.method == 'POST':
        full_name = request.form.get('full_name', '').strip()
        email = request.form.get('email', '').strip().lower()
        password = request.form.get('password', '')

        if not full_name or not email or not password:
            flash("Please fill in all required fields.", "error")
            return render_template('register.html')

        if len(password) < 6:
            flash("Password must be at least 6 characters long.", "error")
            return render_template('register.html')

        existing = query_db("SELECT id FROM users WHERE email = %s", (email,), one=True)
        if existing:
            flash("An account with that email already exists. Please log in.", "error")
            return redirect(url_for('login'))

        # Create user
        pwd_hash = generate_password_hash(password)
        user_id = execute_db(
            "INSERT INTO users (email, password_hash) VALUES (%s, %s)",
            (email, pwd_hash),
            return_id=True
        )

        # Initialize user profile
        execute_db("""
            INSERT INTO user_profile (user_id, full_name, onboarding_completed)
            VALUES (%s, %s, 0)
        """, (user_id, full_name))

        # Initialize default goals
        execute_db("""
            INSERT INTO goals (user_id, daily_steps, daily_water_ml, daily_calories, sleep_hours)
            VALUES (%s, 9000, 2000, 1900, 8.0)
        """, (user_id,))

        # Initialize notification preferences
        execute_db("""
            INSERT INTO notification_preferences (user_id, whatsapp_opt_in, calorie_reminder, calorie_reminder_time)
            VALUES (%s, 1, 1, '20:00')
        """, (user_id,))

        # Initialize health connection record
        execute_db("""
            INSERT INTO health_connections (user_id, provider, is_connected, sync_status)
            VALUES (%s, 'google_health', 0, 'idle')
        """, (user_id,))

        # Set session
        session['user_id'] = user_id
        session['user_name'] = full_name
        session['user_email'] = email

        flash("Account created! Let's personalize your wellness preferences.", "success")
        return redirect(url_for('onboarding'))

    return render_template('register.html')

@app.route('/login', methods=['GET', 'POST'])
def login():
    if 'user_id' in session:
        return redirect(url_for('dashboard'))

    if request.method == 'POST':
        email = request.form.get('email', '').strip().lower()
        password = request.form.get('password', '')

        user = query_db("SELECT * FROM users WHERE email = %s", (email,), one=True)
        if not user or not check_password_hash(user['password_hash'], password):
            flash("Invalid email or password. Please try again.", "error")
            return render_template('login.html')

        # Fetch profile
        profile = query_db("SELECT * FROM user_profile WHERE user_id = %s", (user['id'],), one=True)
        session['user_id'] = user['id']
        session['user_name'] = profile['full_name'] if profile else user['email'].split('@')[0]
        session['user_email'] = user['email']

        flash(f"Welcome back, {session['user_name']}!", "success")

        # If onboarding incomplete, redirect to onboarding
        if profile and not profile['onboarding_completed']:
            return redirect(url_for('onboarding'))

        return redirect(url_for('dashboard'))

    return render_template('login.html')

@app.route('/logout')
def logout():
    session.clear()
    flash("You have been signed out successfully.", "info")
    return redirect(url_for('index'))

@app.route('/onboarding', methods=['GET', 'POST'])
@login_required
def onboarding():
    user_id = session['user_id']

    if request.method == 'POST':
        full_name = request.form.get('full_name', '').strip()
        age = request.form.get('age', 22, type=int)
        gender = request.form.get('gender', 'Prefer not to say')
        height_cm = request.form.get('height_cm', 165.0, type=float)
        weight_kg = request.form.get('weight_kg', 58.5, type=float)
        activity_level = request.form.get('activity_level', 'Moderate')
        lifestyle = request.form.get('lifestyle_preferences', '')

        daily_steps = request.form.get('daily_steps', 9000, type=int)
        daily_water_ml = request.form.get('daily_water_ml', 2000, type=int)
        daily_calories = request.form.get('daily_calories', 1900, type=int)
        sleep_hours = request.form.get('sleep_hours', 8.0, type=float)

        whatsapp_number = request.form.get('whatsapp_number', '').strip()
        whatsapp_opt_in = 1 if request.form.get('whatsapp_opt_in') else 0
        calorie_reminder_time = request.form.get('calorie_reminder_time', '20:00')

        # Update profile
        execute_db("""
            UPDATE user_profile 
            SET full_name = %s, age = %s, gender = %s, height_cm = %s, weight_kg = %s, 
                activity_level = %s, lifestyle_preferences = %s, onboarding_completed = 1
            WHERE user_id = %s
        """, (full_name, age, gender, height_cm, weight_kg, activity_level, lifestyle, user_id))
        session['user_name'] = full_name

        # Update goals
        execute_db("""
            INSERT OR REPLACE INTO goals 
            (user_id, daily_steps, daily_water_ml, daily_calories, sleep_hours)
            VALUES (%s, %s, %s, %s, %s)
        """, (user_id, daily_steps, daily_water_ml, daily_calories, sleep_hours))

        # Update notification preferences
        execute_db("""
            INSERT OR REPLACE INTO notification_preferences 
            (user_id, whatsapp_number, whatsapp_opt_in, calorie_reminder, calorie_reminder_time)
            VALUES (%s, %s, %s, 1, %s)
        """, (user_id, whatsapp_number, whatsapp_opt_in, calorie_reminder_time))

        # Seed sample starter habits if none exist
        existing_habits = query_db("SELECT id FROM habits WHERE user_id = %s", (user_id,))
        if not existing_habits:
            default_habits = [
                ("Morning Sunlight (15 mins)", "Wellness", "bi-brightness-high"),
                ("Drink 1 Glass Water Upon Waking", "Hydration", "bi-droplet"),
                ("15-Minute Post-Lunch Walk", "Activity", "bi-person-walking"),
                ("No Screens 30m Before Bed", "Sleep", "bi-moon-stars")
            ]
            for h_name, h_cat, h_icon in default_habits:
                execute_db("INSERT INTO habits (user_id, name, category, icon, streak) VALUES (%s, %s, %s, %s, 1)",
                           (user_id, h_name, h_cat, h_icon))

        flash("Onboarding complete! Welcome to your NutriSync Dashboard.", "success")
        return redirect(url_for('dashboard'))

    profile = query_db("SELECT * FROM user_profile WHERE user_id = %s", (user_id,), one=True)
    goals = query_db("SELECT * FROM goals WHERE user_id = %s", (user_id,), one=True)
    notif = query_db("SELECT * FROM notification_preferences WHERE user_id = %s", (user_id,), one=True)
    health = query_db("SELECT * FROM health_connections WHERE user_id = %s", (user_id,), one=True)
    google_auth_url = health_service.get_google_auth_url(state=str(user_id))

    return render_template(
        'onboarding.html',
        profile=profile,
        goals=goals,
        notif=notif,
        health=health,
        google_auth_url=google_auth_url
    )

# ----------------------------------------------------
# 2. Main Dashboard Route
# ----------------------------------------------------
@app.route('/dashboard')
@login_required
def dashboard():
    user_id = session['user_id']
    today = datetime.date.today()
    today_str = today.isoformat()

    # Determine greeting
    current_hour = datetime.datetime.now().hour
    if current_hour < 12:
        time_of_day = "morning"
    elif current_hour < 17:
        time_of_day = "afternoon"
    else:
        time_of_day = "evening"

    # User profile & goals
    profile = query_db("SELECT * FROM user_profile WHERE user_id = %s", (user_id,), one=True)
    goals = query_db("SELECT * FROM goals WHERE user_id = %s", (user_id,), one=True) or {
        'daily_steps': 9000, 'daily_calories': 1900, 'daily_water_ml': 2000, 'sleep_hours': 8.0
    }
    notif = query_db("SELECT * FROM notification_preferences WHERE user_id = %s", (user_id,), one=True)

    # Today's activity
    today_activity = query_db("SELECT * FROM daily_activity WHERE user_id = %s AND date = %s", (user_id, today_str), one=True)
    if not today_activity:
        today_activity = {'steps': 0, 'distance_km': 0.0, 'active_minutes': 0, 'calories_burned': 0}

    # Today's meals & nutrition
    today_meals = query_db("SELECT * FROM meals WHERE user_id = %s AND date = %s ORDER BY id ASC", (user_id, today_str))
    total_calories = sum(m['calories'] for m in today_meals)
    total_protein = round(sum(m['protein_g'] for m in today_meals), 1)
    total_carbs = round(sum(m['carbs_g'] for m in today_meals), 1)
    total_fat = round(sum(m['fat_g'] for m in today_meals), 1)

    # Today's water log
    water_logs = query_db("SELECT * FROM water_log WHERE user_id = %s AND date = %s", (user_id, today_str))
    total_water_ml = sum(w['amount_ml'] for w in water_logs)
    water_glasses = int(total_water_ml / 250)

    # Today's exercise
    exercises = query_db("SELECT * FROM exercise_log WHERE user_id = %s AND date = %s", (user_id, today_str))
    exercise_minutes = sum(e['duration_minutes'] for e in exercises)
    exercise_cals = sum(e['calories_burned'] for e in exercises)

    # Habits & Streaks
    habits = query_db("SELECT * FROM habits WHERE user_id = %s ORDER BY id ASC", (user_id,))
    today_habit_logs = query_db("SELECT habit_id FROM habit_logs WHERE user_id = %s AND date = %s AND completed = 1", (user_id, today_str))
    completed_ids = {h['habit_id'] for h in today_habit_logs}
    for h in habits:
        h['completed_today'] = h['id'] in completed_ids

    # Calculations
    step_goal = goals['daily_steps']
    step_pct = round((today_activity['steps'] / step_goal) * 100) if step_goal > 0 else 0
    remaining_steps = max(0, step_goal - today_activity['steps'])

    cal_goal = goals['daily_calories']
    cal_pct = round((total_calories / cal_goal) * 100) if cal_goal > 0 else 0
    remaining_calories = max(0, cal_goal - total_calories)

    water_goal_ml = goals['daily_water_ml']
    water_pct = round((total_water_ml / water_goal_ml) * 100) if water_goal_ml > 0 else 0

    # Weekly chart data (last 7 days)
    chart_labels = []
    chart_steps = []
    chart_calories = []

    for i in range(6, -1, -1):
        day = today - datetime.timedelta(days=i)
        day_str = day.isoformat()
        chart_labels.append(day.strftime('%a'))

        act = query_db("SELECT steps FROM daily_activity WHERE user_id = %s AND date = %s", (user_id, day_str), one=True)
        chart_steps.append(act['steps'] if act else 0)

        cals = query_db("SELECT SUM(calories) as total_cals FROM meals WHERE user_id = %s AND date = %s", (user_id, day_str), one=True)
        chart_calories.append(cals['total_cals'] if cals and cals['total_cals'] else 0)

    # Generate or fetch AI insight
    recent_meals_desc = ", ".join(m['meal_name'] for m in today_meals) if today_meals else "No meals logged yet"
    ai_insight = ai_service.generate_daily_insight(
        user_name=profile['full_name'] if profile else 'User',
        steps=today_activity['steps'],
        step_goal=step_goal,
        calories=total_calories,
        cal_goal=cal_goal,
        water_glasses=water_glasses,
        water_goal=int(water_goal_ml / 250),
        recent_meals=recent_meals_desc
    )

    return render_template(
        'dashboard.html',
        time_of_day=time_of_day,
        today_formatted=today.strftime('%A, %d %B %Y'),
        profile=profile,
        goals=goals,
        notif=notif,
        today_activity=today_activity,
        today_meals=today_meals,
        total_calories=total_calories,
        total_protein=total_protein,
        total_carbs=total_carbs,
        total_fat=total_fat,
        total_water_ml=total_water_ml,
        water_glasses=water_glasses,
        water_logs=water_logs,
        exercise_minutes=exercise_minutes,
        exercise_cals=exercise_cals,
        habits=habits,
        step_pct=min(100, step_pct),
        cal_pct=min(100, cal_pct),
        water_pct=min(100, water_pct),
        remaining_steps=remaining_steps,
        remaining_calories=remaining_calories,
        ai_insight=ai_insight,
        chart_labels=chart_labels,
        chart_steps=chart_steps,
        chart_calories=chart_calories
    )

# ----------------------------------------------------
# 3. Wellness Hub & Logging Routes
# ----------------------------------------------------
@app.route('/wellness')
@login_required
def wellness_hub():
    user_id = session['user_id']
    today_str = datetime.date.today().isoformat()

    goals = query_db("SELECT * FROM goals WHERE user_id = %s", (user_id,), one=True) or {'daily_calories': 1900, 'daily_water_ml': 2000}
    today_meals = query_db("SELECT * FROM meals WHERE user_id = %s AND date = %s ORDER BY id ASC", (user_id, today_str))
    total_calories = sum(m['calories'] for m in today_meals)
    total_protein = round(sum(m['protein_g'] for m in today_meals), 1)
    total_carbs = round(sum(m['carbs_g'] for m in today_meals), 1)
    total_fat = round(sum(m['fat_g'] for m in today_meals), 1)

    water_logs = query_db("SELECT * FROM water_log WHERE user_id = %s AND date = %s", (user_id, today_str))
    total_water_ml = sum(w['amount_ml'] for w in water_logs)
    water_glasses = int(total_water_ml / 250)

    exercises = query_db("SELECT * FROM exercise_log WHERE user_id = %s ORDER BY date DESC, id DESC LIMIT 10", (user_id,))
    habits = query_db("SELECT * FROM habits WHERE user_id = %s ORDER BY id ASC", (user_id,))
    today_habit_logs = query_db("SELECT habit_id FROM habit_logs WHERE user_id = %s AND date = %s AND completed = 1", (user_id, today_str))
    completed_ids = {h['habit_id'] for h in today_habit_logs}
    for h in habits:
        h['completed_today'] = h['id'] in completed_ids

    cal_pct = round((total_calories / goals['daily_calories']) * 100) if goals['daily_calories'] > 0 else 0
    water_pct = round((total_water_ml / goals['daily_water_ml']) * 100) if goals['daily_water_ml'] > 0 else 0

    return render_template(
        'wellness.html',
        goals=goals,
        today_meals=today_meals,
        total_calories=total_calories,
        total_protein=total_protein,
        total_carbs=total_carbs,
        total_fat=total_fat,
        water_logs=water_logs,
        total_water_ml=total_water_ml,
        water_glasses=water_glasses,
        cal_pct=min(100, cal_pct),
        water_pct=min(100, water_pct),
        exercises=exercises,
        habits=habits
    )

@app.route('/meals/add', methods=['POST'])
@login_required
def log_meal():
    user_id = session['user_id']
    meal_time = request.form.get('meal_time', 'Lunch')
    meal_name = request.form.get('meal_name', '').strip()
    category = request.form.get('category', 'Balanced').strip()
    calories = request.form.get('calories', 0, type=int)
    protein_g = request.form.get('protein_g', 0.0, type=float)
    carbs_g = request.form.get('carbs_g', 0.0, type=float)
    fat_g = request.form.get('fat_g', 0.0, type=float)
    description = request.form.get('description', '').strip()
    today_str = datetime.date.today().isoformat()

    if meal_name and calories > 0:
        execute_db("""
            INSERT INTO meals (user_id, date, meal_time, meal_name, category, description, calories, protein_g, carbs_g, fat_g)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """, (user_id, today_str, meal_time, meal_name, category, description, calories, protein_g, carbs_g, fat_g))
        flash(f"Logged '{meal_name}' ({calories} kcal) successfully!", "success")
    else:
        flash("Please provide a valid meal name and calorie count.", "error")

    return redirect(request.referrer or url_for('dashboard'))

@app.route('/meals/delete/<int:meal_id>', methods=['POST'])
@login_required
def delete_meal(meal_id):
    user_id = session['user_id']
    execute_db("DELETE FROM meals WHERE id = %s AND user_id = %s", (meal_id, user_id))
    flash("Meal entry deleted.", "info")
    return redirect(request.referrer or url_for('dashboard'))

@app.route('/api/water/add', methods=['POST'])
@login_required
def api_add_water():
    user_id = session['user_id']
    data = request.get_json() or {}
    amount_ml = int(data.get('amount_ml', 250))
    today_str = datetime.date.today().isoformat()

    execute_db("INSERT INTO water_log (user_id, date, amount_ml) VALUES (%s, %s, %s)", (user_id, today_str, amount_ml))

    water_logs = query_db("SELECT * FROM water_log WHERE user_id = %s AND date = %s", (user_id, today_str))
    total_ml = sum(w['amount_ml'] for w in water_logs)
    glasses = int(total_ml / 250)

    return jsonify({"success": True, "total_water_ml": total_ml, "water_glasses": glasses})

@app.route('/exercise/add', methods=['POST'])
@login_required
def log_exercise():
    user_id = session['user_id']
    activity_name = request.form.get('activity_name', '').strip()
    duration_minutes = request.form.get('duration_minutes', 0, type=int)
    calories_burned = request.form.get('calories_burned', 0, type=int)
    intensity = request.form.get('intensity', 'Moderate')
    notes = request.form.get('notes', '').strip()
    today_str = datetime.date.today().isoformat()

    if activity_name and duration_minutes > 0:
        execute_db("""
            INSERT INTO exercise_log (user_id, date, activity_name, duration_minutes, calories_burned, intensity, notes)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (user_id, today_str, activity_name, duration_minutes, calories_burned, intensity, notes))

        # Update or increment active minutes in daily_activity
        existing = query_db("SELECT * FROM daily_activity WHERE user_id = %s AND date = %s", (user_id, today_str), one=True)
        if existing:
            new_active = existing['active_minutes'] + duration_minutes
            new_cals = existing['calories_burned'] + calories_burned
            execute_db("UPDATE daily_activity SET active_minutes = %s, calories_burned = %s WHERE user_id = %s AND date = %s",
                       (new_active, new_cals, user_id, today_str))
        else:
            execute_db("""
                INSERT INTO daily_activity (user_id, date, steps, distance_km, active_minutes, calories_burned, source)
                VALUES (%s, %s, 0, 0.0, %s, %s, 'Manual Log')
            """, (user_id, today_str, duration_minutes, calories_burned))

        flash(f"Workout '{activity_name}' ({duration_minutes} mins) logged!", "success")
    else:
        flash("Please enter activity name and duration.", "error")

    return redirect(request.referrer or url_for('wellness_hub'))

@app.route('/habits/create', methods=['POST'])
@login_required
def create_habit():
    user_id = session['user_id']
    habit_name = request.form.get('habit_name', '').strip()
    category = request.form.get('category', 'Wellness')

    if habit_name:
        execute_db("INSERT INTO habits (user_id, name, category, streak) VALUES (%s, %s, %s, 1)",
                   (user_id, habit_name, category))
        flash(f"Habit '{habit_name}' added to your daily routines!", "success")

    return redirect(request.referrer or url_for('wellness_hub'))

@app.route('/api/habits/toggle/<int:habit_id>', methods=['POST'])
@login_required
def toggle_habit(habit_id):
    user_id = session['user_id']
    today_str = datetime.date.today().isoformat()

    existing_log = query_db("SELECT * FROM habit_logs WHERE habit_id = %s AND user_id = %s AND date = %s",
                            (habit_id, user_id, today_str), one=True)
    habit = query_db("SELECT * FROM habits WHERE id = %s AND user_id = %s", (habit_id, user_id), one=True)

    if not habit:
        return jsonify({"success": False, "message": "Habit not found"}), 404

    if existing_log and existing_log['completed']:
        # Uncheck habit
        execute_db("DELETE FROM habit_logs WHERE habit_id = %s AND user_id = %s AND date = %s",
                   (habit_id, user_id, today_str))
        new_streak = max(0, habit['streak'] - 1)
        execute_db("UPDATE habits SET streak = %s WHERE id = %s", (new_streak, habit_id))
        completed = False
    else:
        # Check habit
        execute_db("""
            INSERT OR REPLACE INTO habit_logs (habit_id, user_id, date, completed)
            VALUES (%s, %s, %s, 1)
        """, (habit_id, user_id, today_str))
        new_streak = habit['streak'] + 1
        execute_db("UPDATE habits SET streak = %s WHERE id = %s", (new_streak, habit_id))
        completed = True

    return jsonify({"success": True, "completed": completed, "new_streak": new_streak})

# ----------------------------------------------------
# 4. Activity Tracker & Google Health API Routes
# ----------------------------------------------------
@app.route('/activity')
@login_required
def activity_tracker():
    user_id = session['user_id']
    today = datetime.date.today()
    today_str = today.isoformat()

    goals = query_db("SELECT * FROM goals WHERE user_id = %s", (user_id,), one=True) or {'daily_steps': 9000}
    health = query_db("SELECT * FROM health_connections WHERE user_id = %s", (user_id,), one=True)
    google_auth_url = health_service.get_google_auth_url(state=str(user_id))

    today_activity = query_db("SELECT * FROM daily_activity WHERE user_id = %s AND date = %s", (user_id, today_str), one=True)
    if not today_activity:
        today_activity = {'steps': 0, 'distance_km': 0.0, 'active_minutes': 0, 'calories_burned': 0}

    # 7-day chart data
    chart_labels = []
    chart_steps = []
    for i in range(6, -1, -1):
        d = today - datetime.timedelta(days=i)
        chart_labels.append(d.strftime('%a'))
        act = query_db("SELECT steps FROM daily_activity WHERE user_id = %s AND date = %s", (user_id, d.isoformat()), one=True)
        chart_steps.append(act['steps'] if act else 0)

    # Activity history (last 30 entries)
    activity_history = query_db("SELECT * FROM daily_activity WHERE user_id = %s ORDER BY date DESC LIMIT 30", (user_id,))

    return render_template(
        'activity.html',
        goals=goals,
        health=health,
        google_auth_url=google_auth_url,
        today_activity=today_activity,
        chart_labels=chart_labels,
        chart_steps=chart_steps,
        activity_history=activity_history
    )

@app.route('/auth/google')
@login_required
def google_auth():
    auth_url = health_service.get_google_auth_url(state=str(session['user_id']))
    if not auth_url:
        flash("Google OAuth credentials are not configured in .env. Using Demo Mode.", "warning")
        return redirect(url_for('activity_tracker'))
    return redirect(auth_url)

@app.route('/auth/google/callback')
@login_required
def google_auth_callback():
    code = request.args.get('code')
    user_id = session['user_id']

    if not code:
        flash("Google authorization cancelled or failed.", "error")
        return redirect(url_for('activity_tracker'))

    tokens, err = health_service.exchange_code_for_tokens(code)
    if err or not tokens:
        flash(f"OAuth token exchange error: {err}", "error")
        return redirect(url_for('activity_tracker'))

    access_token = tokens.get('access_token')
    refresh_token = tokens.get('refresh_token')
    now_str = datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')

    execute_db("""
        INSERT OR REPLACE INTO health_connections 
        (user_id, provider, access_token, refresh_token, is_connected, last_synced_at, sync_status)
        VALUES (%s, 'google_health', %s, %s, 1, %s, 'synced')
    """, (user_id, access_token, refresh_token, now_str))

    flash("Google Health account successfully connected! Now syncing your steps.", "success")
    health_service.sync_user_google_health(user_id)
    return redirect(url_for('activity_tracker'))

@app.route('/auth/google/disconnect', methods=['POST'])
@login_required
def disconnect_google_health():
    user_id = session['user_id']
    execute_db("""
        UPDATE health_connections 
        SET is_connected = 0, access_token = NULL, refresh_token = NULL, sync_status = 'disconnected'
        WHERE user_id = %s
    """, (user_id,))
    flash("Google Health account disconnected.", "info")
    return redirect(url_for('activity_tracker'))

@app.route('/api/health/sync', methods=['POST'])
@login_required
def sync_health_api():
    user_id = session['user_id']
    success, message = health_service.sync_user_google_health(user_id)
    return jsonify({"success": success, "message": message})

# ----------------------------------------------------
# 5. AI Wellness Assistant & Reports
# ----------------------------------------------------
@app.route('/assistant')
@login_required
def assistant():
    user_id = session['user_id']
    today_str = datetime.date.today().isoformat()

    profile = query_db("SELECT * FROM user_profile WHERE user_id = %s", (user_id,), one=True)
    goals = query_db("SELECT * FROM goals WHERE user_id = %s", (user_id,), one=True) or {'daily_steps': 9000, 'daily_calories': 1900}
    today_activity = query_db("SELECT * FROM daily_activity WHERE user_id = %s AND date = %s", (user_id, today_str), one=True) or {'steps': 0}
    today_meals = query_db("SELECT * FROM meals WHERE user_id = %s AND date = %s", (user_id, today_str))
    total_calories = sum(m['calories'] for m in today_meals)
    water_logs = query_db("SELECT * FROM water_log WHERE user_id = %s AND date = %s", (user_id, today_str))
    water_glasses = int(sum(w['amount_ml'] for w in water_logs) / 250)
    habits = query_db("SELECT * FROM habits WHERE user_id = %s", (user_id,))

    return render_template(
        'assistant.html',
        profile=profile,
        goals=goals,
        today_activity=today_activity,
        total_calories=total_calories,
        water_glasses=water_glasses,
        habits=habits
    )

@app.route('/api/assistant/chat', methods=['POST'])
@login_required
def api_assistant_chat():
    user_id = session['user_id']
    data = request.get_json() or {}
    message = data.get('message', '').strip()
    if not message:
        return jsonify({"reply": "Please send a message."})

    today_str = datetime.date.today().isoformat()
    profile = query_db("SELECT * FROM user_profile WHERE user_id = %s", (user_id,), one=True)
    goals = query_db("SELECT * FROM goals WHERE user_id = %s", (user_id,), one=True) or {'daily_steps': 9000, 'daily_calories': 1900}
    today_activity = query_db("SELECT * FROM daily_activity WHERE user_id = %s AND date = %s", (user_id, today_str), one=True) or {'steps': 0}
    today_meals = query_db("SELECT * FROM meals WHERE user_id = %s AND date = %s", (user_id, today_str))
    total_calories = sum(m['calories'] for m in today_meals)
    water_logs = query_db("SELECT * FROM water_log WHERE user_id = %s AND date = %s", (user_id, today_str))
    water_glasses = int(sum(w['amount_ml'] for w in water_logs) / 250)
    habits = query_db("SELECT name, streak FROM habits WHERE user_id = %s", (user_id,))

    user_context = {
        "user_name": profile['full_name'] if profile else 'User',
        "steps": today_activity['steps'],
        "step_goal": goals['daily_steps'],
        "calories": total_calories,
        "cal_goal": goals['daily_calories'],
        "water_glasses": water_glasses,
        "meals": [m['meal_name'] for m in today_meals],
        "habits": habits
    }

    reply = ai_service.chat_with_assistant(message, history="", user_context=user_context)
    return jsonify({"reply": reply})

@app.route('/reports')
@login_required
def reports():
    user_id = session['user_id']
    today = datetime.date.today()
    week_start = today - datetime.timedelta(days=7)
    week_end = today - datetime.timedelta(days=1)

    profile = query_db("SELECT * FROM user_profile WHERE user_id = %s", (user_id,), one=True)
    goals = query_db("SELECT * FROM goals WHERE user_id = %s", (user_id,), one=True) or {'daily_steps': 9000, 'daily_calories': 1900, 'daily_water_ml': 2000}

    # Fetch 7 days records
    chart_labels = []
    chart_steps = []
    days_goal_met = 0
    total_steps = 0
    cal_days = 0

    for i in range(7, 0, -1):
        d = today - datetime.timedelta(days=i)
        d_str = d.isoformat()
        chart_labels.append(d.strftime('%a (%b %d)'))

        act = query_db("SELECT steps FROM daily_activity WHERE user_id = %s AND date = %s", (user_id, d_str), one=True)
        step_val = act['steps'] if act else 0
        chart_steps.append(step_val)
        total_steps += step_val
        if step_val >= goals['daily_steps']:
            days_goal_met += 1

        meals_logged = query_db("SELECT COUNT(*) as cnt FROM meals WHERE user_id = %s AND date = %s", (user_id, d_str), one=True)
        if meals_logged and meals_logged['cnt'] > 0:
            cal_days += 1

    avg_steps = int(total_steps / 7)
    step_rate = round((avg_steps / goals['daily_steps']) * 100, 1) if goals['daily_steps'] > 0 else 0

    # Hydration rate
    water_days = query_db("""
        SELECT COUNT(DISTINCT date) as cnt FROM water_log 
        WHERE user_id = %s AND date >= %s AND date <= %s
    """, (user_id, week_start.isoformat(), week_end.isoformat()), one=True)
    water_rate = round(((water_days['cnt'] if water_days else 0) / 7) * 100, 1)

    # Exercise summary
    ex_summary = query_db("""
        SELECT SUM(duration_minutes) as total_mins, COUNT(*) as sessions FROM exercise_log 
        WHERE user_id = %s AND date >= %s AND date <= %s
    """, (user_id, week_start.isoformat(), week_end.isoformat()), one=True)
    total_exercise_mins = ex_summary['total_mins'] if ex_summary and ex_summary['total_mins'] else 0
    exercise_sessions = ex_summary['sessions'] if ex_summary and ex_summary['sessions'] else 0

    # Habit consistency
    habits = query_db("SELECT * FROM habits WHERE user_id = %s", (user_id,))
    habit_rate = 85.0 # Baseline rate

    # AI Summary
    ai_summary = ai_service.generate_weekly_ai_report(
        user_name=profile['full_name'] if profile else 'User',
        avg_steps=avg_steps,
        step_rate=step_rate,
        cal_days=cal_days,
        water_rate=water_rate,
        habit_rate=habit_rate
    )

    return render_template(
        'reports.html',
        week_start=week_start.strftime('%b %d, %Y'),
        week_end=week_end.strftime('%b %d, %Y'),
        goals=goals,
        avg_steps=avg_steps,
        step_rate=step_rate,
        cal_days=cal_days,
        water_rate=water_rate,
        habit_rate=habit_rate,
        total_exercise_mins=total_exercise_mins,
        exercise_sessions=exercise_sessions,
        days_goal_met=days_goal_met,
        chart_labels=chart_labels,
        chart_steps=chart_steps,
        habits=habits,
        ai_summary=ai_summary
    )

# ----------------------------------------------------
# 6. Profile & Settings Routes
# ----------------------------------------------------
@app.route('/profile')
@login_required
def profile():
    user_id = session['user_id']
    user = query_db("SELECT * FROM users WHERE id = %s", (user_id,), one=True)
    profile_data = query_db("SELECT * FROM user_profile WHERE user_id = %s", (user_id,), one=True)
    goals = query_db("SELECT * FROM goals WHERE user_id = %s", (user_id,), one=True)
    notif = query_db("SELECT * FROM notification_preferences WHERE user_id = %s", (user_id,), one=True)
    health = query_db("SELECT * FROM health_connections WHERE user_id = %s", (user_id,), one=True)
    google_auth_url = health_service.get_google_auth_url(state=str(user_id))

    return render_template(
        'profile.html',
        user=user,
        profile=profile_data,
        goals=goals,
        notif=notif,
        health=health,
        google_auth_url=google_auth_url
    )

@app.route('/profile/update', methods=['POST'])
@login_required
def update_profile():
    user_id = session['user_id']
    full_name = request.form.get('full_name', '').strip()
    age = request.form.get('age', 22, type=int)
    height_cm = request.form.get('height_cm', 165.0, type=float)
    weight_kg = request.form.get('weight_kg', 58.5, type=float)
    lifestyle = request.form.get('lifestyle_preferences', '')

    execute_db("""
        UPDATE user_profile 
        SET full_name = %s, age = %s, height_cm = %s, weight_kg = %s, lifestyle_preferences = %s
        WHERE user_id = %s
    """, (full_name, age, height_cm, weight_kg, lifestyle, user_id))
    session['user_name'] = full_name
    flash("Personal profile updated.", "success")
    return redirect(url_for('profile'))

@app.route('/profile/goals', methods=['POST'])
@login_required
def update_goals():
    user_id = session['user_id']
    daily_steps = request.form.get('daily_steps', 9000, type=int)
    daily_water_ml = request.form.get('daily_water_ml', 2000, type=int)
    daily_calories = request.form.get('daily_calories', 1900, type=int)
    sleep_hours = request.form.get('sleep_hours', 8.0, type=float)

    execute_db("""
        UPDATE goals 
        SET daily_steps = %s, daily_water_ml = %s, daily_calories = %s, sleep_hours = %s
        WHERE user_id = %s
    """, (daily_steps, daily_water_ml, daily_calories, sleep_hours, user_id))
    flash("Wellness targets updated.", "success")
    return redirect(url_for('profile'))

@app.route('/profile/notifications', methods=['POST'])
@login_required
def update_notifications():
    user_id = session['user_id']
    whatsapp_number = request.form.get('whatsapp_number', '').strip()
    whatsapp_opt_in = 1 if request.form.get('whatsapp_opt_in') else 0
    calorie_reminder = 1 if request.form.get('calorie_reminder') else 0
    calorie_reminder_time = request.form.get('calorie_reminder_time', '20:00')
    activity_reminder = 1 if request.form.get('activity_reminder') else 0
    hydration_reminder = 1 if request.form.get('hydration_reminder') else 0

    execute_db("""
        UPDATE notification_preferences 
        SET whatsapp_number = %s, whatsapp_opt_in = %s, calorie_reminder = %s, 
            calorie_reminder_time = %s, activity_reminder = %s, hydration_reminder = %s
        WHERE user_id = %s
    """, (whatsapp_number, whatsapp_opt_in, calorie_reminder, calorie_reminder_time, activity_reminder, hydration_reminder, user_id))
    flash("WhatsApp and notification preferences saved.", "success")
    return redirect(url_for('profile'))

@app.route('/profile/password', methods=['POST'])
@login_required
def change_password():
    user_id = session['user_id']
    current_password = request.form.get('current_password', '')
    new_password = request.form.get('new_password', '')

    user = query_db("SELECT * FROM users WHERE id = %s", (user_id,), one=True)
    if not user or not check_password_hash(user['password_hash'], current_password):
        flash("Incorrect current password.", "error")
        return redirect(url_for('profile'))

    if len(new_password) < 6:
        flash("New password must be at least 6 characters.", "error")
        return redirect(url_for('profile'))

    new_hash = generate_password_hash(new_password)
    execute_db("UPDATE users SET password_hash = %s WHERE id = %s", (new_hash, user_id))
    flash("Password updated successfully.", "success")
    return redirect(url_for('profile'))

@app.route('/profile/test-whatsapp', methods=['POST'])
@login_required
def trigger_test_whatsapp():
    user_id = session['user_id']
    notif = query_db("SELECT * FROM notification_preferences WHERE user_id = %s", (user_id,), one=True)
    profile_data = query_db("SELECT * FROM user_profile WHERE user_id = %s", (user_id,), one=True)
    name = profile_data['full_name'].split()[0] if profile_data else 'Friend'

    to_phone = notif['whatsapp_number'] if notif and notif['whatsapp_number'] else "+92 300 1234567"
    msg = f"Hi {name}! 🥗 You haven't logged your meals today! Remember to record your calorie intake on NutriSync to keep your progress up to date."

    res = whatsapp_service.send_whatsapp_message(to_phone, msg, user_id=user_id)
    if res.get('mode') == 'simulation':
        flash(f"Test WhatsApp reminder simulated successfully for {to_phone}!", "success")
    else:
        flash(f"Test WhatsApp reminder dispatched via Meta Cloud API to {to_phone}!", "success")

    return redirect(url_for('profile'))

# ----------------------------------------------------
# 7. n8n Automation Engine Webhook Endpoints
# ----------------------------------------------------
@app.route('/api/n8n/check-calorie-reminders', methods=['GET'])
def n8n_check_calories():
    """Scenario 1: Users who have NOT logged any calorie intake today."""
    reminders = automation_service.check_unlogged_calorie_reminders()
    return jsonify({
        "scenario": "unlogged_calorie_check",
        "timestamp": datetime.datetime.now().isoformat(),
        "eligible_users_count": len(reminders),
        "reminders": reminders
    })

@app.route('/api/n8n/check-activity-reminders', methods=['GET'])
def n8n_check_activity():
    """Scenario 2: Users below daily step target."""
    reminders = automation_service.check_activity_step_reminders()
    return jsonify({
        "scenario": "step_deficit_check",
        "eligible_users_count": len(reminders),
        "reminders": reminders
    })

@app.route('/api/n8n/check-hydration-reminders', methods=['GET'])
def n8n_check_hydration():
    """Scenario 3: Users low on water intake."""
    reminders = automation_service.check_hydration_reminders()
    return jsonify({
        "scenario": "hydration_deficit_check",
        "eligible_users_count": len(reminders),
        "reminders": reminders
    })

@app.route('/api/n8n/check-inactivity', methods=['GET'])
def n8n_check_inactivity():
    """Scenario 4: Inactivity detection in synced data."""
    nudges = automation_service.check_inactivity_nudges()
    return jsonify({
        "scenario": "inactivity_detection",
        "eligible_users_count": len(nudges),
        "nudges": nudges
    })

@app.route('/api/n8n/weekly-reports', methods=['GET'])
def n8n_weekly_reports():
    """Scenario 5: Weekly wellness reports to dispatch."""
    reports_data = automation_service.check_weekly_reports_to_dispatch()
    return jsonify({
        "scenario": "weekly_report_digest",
        "eligible_users_count": len(reports_data),
        "reports": reports_data
    })

@app.route('/api/n8n/achievement-alerts', methods=['GET'])
def n8n_achievement_alerts():
    """Scenario 6: Goal achievements reached."""
    alerts = automation_service.check_goal_achievements()
    return jsonify({
        "scenario": "goal_achievements",
        "eligible_users_count": len(alerts),
        "alerts": alerts
    })

@app.route('/api/n8n/send-reminder', methods=['POST'])
def n8n_send_reminder():
    """Endpoint for n8n workflow to trigger outbound WhatsApp message dispatch."""
    data = request.get_json() or {}
    to_phone = data.get('whatsapp_number')
    message = data.get('message')
    user_id = data.get('user_id')

    if not to_phone or not message:
        return jsonify({"success": False, "error": "Missing whatsapp_number or message"}), 400

    result = whatsapp_service.send_whatsapp_message(to_phone, message, user_id=user_id)
    return jsonify(result)

@app.route('/api/chatwoot/webhook', methods=['POST'])
def chatwoot_webhook():
    """Chatwoot incoming message webhook receiver."""
    payload = request.get_json() or {}
    # Echo / answer via Gemini assistant if an incoming customer message is detected
    event = payload.get('event')
    if event == 'message_created' and payload.get('message_type') == 'incoming':
        content = payload.get('content', '')
        print(f"[Chatwoot Incoming Message]: {content}")

    return jsonify({"status": "received"})

if __name__ == '__main__':
    # Run development server
    app.run(host='0.0.0.0', port=5000, debug=True)
