import datetime
from werkzeug.security import generate_password_hash
from database import query_db, execute_db, init_db

def seed_demo_data():
    """Seed comprehensive realistic data matching project presentation slides."""
    init_db()
    
    # Check if demo user already exists
    demo_email = "mahnoor@nutrisync.com"
    existing = query_db("SELECT id FROM users WHERE email = %s", (demo_email,), one=True)
    
    if existing:
        print("[NutriSync Seed] Demo user already exists. ID:", existing['id'])
        user_id = existing['id']
    else:
        # Create user
        pwd_hash = generate_password_hash("Password123!")
        user_id = execute_db(
            "INSERT INTO users (email, password_hash) VALUES (%s, %s)",
            (demo_email, pwd_hash),
            return_id=True
        )
        print(f"[NutriSync Seed] Created demo user '{demo_email}' with ID: {user_id}")
    
    # 1. User Profile
    execute_db("""
        INSERT OR REPLACE INTO user_profile 
        (user_id, full_name, age, gender, height_cm, weight_kg, activity_level, lifestyle_preferences, onboarding_completed)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
    """, (
        user_id, "Mahnoor Fayyaz", 22, "Female", 165.0, 58.5, 
        "Moderate", "Prefers gentle evening walks, balanced home-cooked meals, and structured hydration reminders.", 1
    ))
    
    # 2. Goals (Steps: 9,000, Calories: 1,900 kcal, Water: 2,000 ml / 8 glasses, Sleep: 8 hrs)
    execute_db("""
        INSERT OR REPLACE INTO goals 
        (user_id, daily_steps, daily_water_ml, daily_calories, sleep_hours)
        VALUES (%s, %s, %s, %s, %s)
    """, (user_id, 9000, 2000, 1900, 8.0))
    
    # 3. Notification Preferences (Opted in to WhatsApp reminders)
    execute_db("""
        INSERT OR REPLACE INTO notification_preferences
        (user_id, whatsapp_number, whatsapp_opt_in, calorie_reminder, calorie_reminder_time, 
         activity_reminder, hydration_reminder, hydration_interval_hours, inactivity_reminder, 
         weekly_report_reminder, achievement_alerts)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
    """, (
        user_id, "+92 300 1234567", 1, 1, "20:00", 1, 1, 2, 1, 1, 1
    ))
    
    # 4. Google Health Connection (Connected status for demo)
    execute_db("""
        INSERT OR REPLACE INTO health_connections
        (user_id, provider, access_token, is_connected, last_synced_at, sync_status)
        VALUES (%s, %s, %s, %s, %s, %s)
    """, (
        user_id, "google_health", "demo_oauth_token_active_2026", 1, 
        datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S'), "synced"
    ))
    
    today = datetime.date.today()
    
    # 5. Daily Activity for last 7 days
    past_days = [
        (6, 8420, 5.8, 48, 380, "Google Health API"),
        (5, 9150, 6.3, 55, 410, "Google Health API"),
        (4, 7800, 5.2, 42, 350, "Google Health API"),
        (3, 10200, 7.1, 62, 470, "Google Health API"),
        (2, 8900, 6.0, 50, 400, "Google Health API"),
        (1, 6400, 4.3, 35, 290, "Google Health API"),
        (0, 6900, 4.8, 38, 310, "Google Health API"), # Today
    ]
    
    for days_ago, steps, dist, active_mins, cals, src in past_days:
        day_date = (today - datetime.timedelta(days=days_ago)).isoformat()
        execute_db("""
            INSERT OR REPLACE INTO daily_activity
            (user_id, date, steps, distance_km, active_minutes, calories_burned, source)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (user_id, day_date, steps, dist, active_mins, cals, src))
        
    # 6. Meals Today (Matching Slide 1: Chicken karahi + roti 540 kcal, total 1480 of 1900 kcal)
    execute_db("DELETE FROM meals WHERE user_id = %s AND date = %s", (user_id, today.isoformat()))
    meals_data = [
        ("Breakfast", "Oatmeal with fresh berries & chia seeds", "High Fiber", "Rolled oats cooked in almond milk with strawberries and seeds", 420, 14.5, 65.0, 9.2),
        ("Lunch", "Chicken karahi + roti", "High Protein", "Traditional spiced tender chicken curry with whole wheat roti", 640, 42.0, 68.0, 18.5),
        ("Snack", "Greek yogurt with crushed almonds & honey", "Snack", "Low-fat Greek yogurt with raw almonds and light honey drizzle", 420, 22.0, 28.0, 12.0)
    ]
    for m_time, m_name, cat, desc, cals, p, c, f in meals_data:
        execute_db("""
            INSERT INTO meals 
            (user_id, date, meal_time, meal_name, category, description, calories, protein_g, carbs_g, fat_g)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """, (user_id, today.isoformat(), m_time, m_name, cat, desc, cals, p, c, f))
        
    # 7. Water Log Today (5 glasses = 1,250 ml)
    execute_db("DELETE FROM water_log WHERE user_id = %s AND date = %s", (user_id, today.isoformat()))
    for _ in range(5):
        execute_db("""
            INSERT INTO water_log (user_id, date, amount_ml)
            VALUES (%s, %s, 250)
        """, (user_id, today.isoformat()))
        
    # 8. Exercise Log Today
    execute_db("DELETE FROM exercise_log WHERE user_id = %s AND date = %s", (user_id, today.isoformat()))
    execute_db("""
        INSERT INTO exercise_log 
        (user_id, date, activity_name, duration_minutes, calories_burned, intensity, notes)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
    """, (user_id, today.isoformat(), "Brisk Walk & Mobility Stretch", 35, 160, "Moderate", "Post-lunch 20 min walk + 15 min mobility exercises."))
    
    # 9. Habits and Streaks
    habits_list = [
        ("Morning Sunlight (15 mins)", "Wellness", "bi-brightness-high", 7),
        ("Drink 1 Glass Water Upon Waking", "Hydration", "bi-droplet", 12),
        ("15-Minute Post-Lunch Walk", "Activity", "bi-person-walking", 4),
        ("No Screens 30m Before Bed", "Sleep", "bi-moon-stars", 5)
    ]
    
    for h_name, h_cat, h_icon, h_streak in habits_list:
        existing_habit = query_db("SELECT id FROM habits WHERE user_id = %s AND name = %s", (user_id, h_name), one=True)
        if not existing_habit:
            habit_id = execute_db("""
                INSERT INTO habits (user_id, name, category, icon, streak)
                VALUES (%s, %s, %s, %s, %s)
            """, (user_id, h_name, h_cat, h_icon, h_streak), return_id=True)
        else:
            habit_id = existing_habit['id']
            execute_db("UPDATE habits SET streak = %s WHERE id = %s", (h_streak, habit_id))
            
        # Log 3 habits as completed today, leave 4th pending for evening
        if h_cat != "Sleep":
            execute_db("""
                INSERT OR REPLACE INTO habit_logs (habit_id, user_id, date, completed)
                VALUES (%s, %s, %s, 1)
            """, (habit_id, user_id, today.isoformat()))
            
    # 10. AI Insights (From presentation slide 1 & 4)
    execute_db("DELETE FROM ai_insights WHERE user_id = %s AND date = %s", (user_id, today.isoformat()))
    execute_db("""
        INSERT INTO ai_insights (user_id, date, insight_type, content)
        VALUES (%s, %s, %s, %s)
    """, (
        user_id, today.isoformat(), "Daily Wellness", 
        "Steps are below your weekly average. A 15-minute walk after lunch would close the gap. You also log significantly more water on days when your step count exceeds 8,000."
    ))
    
    # 11. Notifications
    execute_db("""
        INSERT INTO notifications (user_id, type, title, message, channel, status)
        VALUES (%s, %s, %s, %s, %s, %s)
    """, (
        user_id, "hydration", "Hydration Milestone", 
        "You've completed 5 of 8 glasses today. Keep it up!", "in_app", "delivered"
    ))
    
    # 12. Weekly Report
    week_start = (today - datetime.timedelta(days=7)).isoformat()
    week_end = (today - datetime.timedelta(days=1)).isoformat()
    execute_db("""
        INSERT OR REPLACE INTO weekly_reports
        (user_id, week_start_date, week_end_date, avg_daily_steps, step_goal_rate, 
         calorie_days_logged, total_exercise_minutes, water_consistency_rate, habit_completion_rate, ai_summary)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
    """, (
        user_id, week_start, week_end, 8140, 82.5, 6, 210, 88.0, 85.0,
        "Superb effort this week, Mahnoor! You maintained great hydration consistency (88%) and logged meals 6 out of 7 days. Your highest step count peaked on Thursday at 10,200 steps. For next week, aim to keep your weekend activity slightly higher to meet your 9,000 daily average."
    ))
    
    print("[NutriSync Seed] Database populated with presentation slide demo records successfully!")

if __name__ == '__main__':
    seed_demo_data()
