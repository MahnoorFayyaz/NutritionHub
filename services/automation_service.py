import datetime
from config import Config
from database import query_db, execute_db

def check_unlogged_calorie_reminders():
    """
    Scenario 1: Find users who have NOT logged any calorie intake for the current day,
    are opted into WhatsApp reminders, and have calorie_reminder enabled.
    """
    today_str = datetime.date.today().isoformat()
    
    # Query users who have opted into WhatsApp reminders
    users_eligible = query_db("""
        SELECT u.id, u.email, up.full_name, np.whatsapp_number, np.calorie_reminder_time, g.daily_calories
        FROM users u
        JOIN user_profile up ON u.id = up.user_id
        JOIN notification_preferences np ON u.id = np.user_id
        JOIN goals g ON u.id = g.user_id
        WHERE np.whatsapp_opt_in = 1 
          AND np.calorie_reminder = 1
          AND np.whatsapp_number IS NOT NULL
          AND u.id NOT IN (
              SELECT DISTINCT user_id FROM meals WHERE date = %s
          )
    """, (today_str,))
    
    reminders = []
    for user in users_eligible:
        name = user['full_name'].split()[0] if user.get('full_name') else 'Friend'
        message = (
            f"Hi {name}! 🥗 You haven't logged your meals today! "
            f"Remember to record your calorie intake on NutriSync to keep your wellness progress up to date."
        )
        reminders.append({
            "user_id": user['id'],
            "name": user['full_name'],
            "whatsapp_number": user['whatsapp_number'],
            "scheduled_time": user['calorie_reminder_time'],
            "message": message,
            "trigger_condition": "0 calories logged today",
            "type": "calorie_reminder"
        })
        
    return reminders

def check_activity_step_reminders():
    """
    Scenario 2: If the user is below their daily step goal, send an activity reminder.
    """
    today_str = datetime.date.today().isoformat()
    
    users = query_db("""
        SELECT u.id, up.full_name, np.whatsapp_number, g.daily_steps, 
               COALESCE(da.steps, 0) as current_steps
        FROM users u
        JOIN user_profile up ON u.id = up.user_id
        JOIN notification_preferences np ON u.id = np.user_id
        JOIN goals g ON u.id = g.user_id
        LEFT JOIN daily_activity da ON u.id = da.user_id AND da.date = %s
        WHERE np.whatsapp_opt_in = 1 
          AND np.activity_reminder = 1
          AND np.whatsapp_number IS NOT NULL
          AND COALESCE(da.steps, 0) < g.daily_steps
    """, (today_str,))
    
    reminders = []
    for u in users:
        remaining = u['daily_steps'] - u['current_steps']
        pct = round((u['current_steps'] / u['daily_steps']) * 100) if u['daily_steps'] > 0 else 0
        reminders.append({
            "user_id": u['id'],
            "name": u['full_name'],
            "whatsapp_number": u['whatsapp_number'],
            "current_steps": u['current_steps'],
            "goal": u['daily_steps'],
            "remaining_steps": remaining,
            "message": f"Hey {u['full_name'].split()[0]}! 👟 You're at {u['current_steps']:,} steps ({pct}% of goal). A quick 15-minute walk will get you {remaining:,} steps closer to your {u['daily_steps']:,} target!",
            "type": "activity_reminder"
        })
    return reminders

def check_hydration_reminders():
    """
    Scenario 3: Send hydration reminders if water intake is running low.
    """
    today_str = datetime.date.today().isoformat()
    
    users = query_db("""
        SELECT u.id, up.full_name, np.whatsapp_number, g.daily_water_ml,
               COALESCE(SUM(w.amount_ml), 0) as current_water_ml
        FROM users u
        JOIN user_profile up ON u.id = up.user_id
        JOIN notification_preferences np ON u.id = np.user_id
        JOIN goals g ON u.id = g.user_id
        LEFT JOIN water_log w ON u.id = w.user_id AND w.date = %s
        WHERE np.whatsapp_opt_in = 1 
          AND np.hydration_reminder = 1
          AND np.whatsapp_number IS NOT NULL
        GROUP BY u.id
        HAVING current_water_ml < g.daily_water_ml
    """, (today_str,))
    
    reminders = []
    for u in users:
        glasses = int(u['current_water_ml'] / 250)
        goal_glasses = int(u['daily_water_ml'] / 250)
        reminders.append({
            "user_id": u['id'],
            "name": u['full_name'],
            "whatsapp_number": u['whatsapp_number'],
            "current_glasses": glasses,
            "goal_glasses": goal_glasses,
            "message": f"Stay hydrated! 💧 You've logged {glasses} of {goal_glasses} glasses today. Take a quick sip now to boost your focus and digestion.",
            "type": "hydration"
        })
    return reminders

def check_inactivity_nudges():
    """
    Scenario 4: Detect inactivity in synced data and send a gentle stretch nudge.
    """
    today_str = datetime.date.today().isoformat()
    
    # Check users with low active minutes (< 20 mins)
    users = query_db("""
        SELECT u.id, up.full_name, np.whatsapp_number, COALESCE(da.active_minutes, 0) as active_mins
        FROM users u
        JOIN user_profile up ON u.id = up.user_id
        JOIN notification_preferences np ON u.id = np.user_id
        LEFT JOIN daily_activity da ON u.id = da.user_id AND da.date = %s
        WHERE np.whatsapp_opt_in = 1 
          AND np.inactivity_reminder = 1
          AND np.whatsapp_number IS NOT NULL
          AND COALESCE(da.active_minutes, 0) < 20
    """, (today_str,))
    
    nudges = []
    for u in users:
        nudges.append({
            "user_id": u['id'],
            "name": u['full_name'],
            "whatsapp_number": u['whatsapp_number'],
            "active_mins": u['active_mins'],
            "message": f"Time to stretch, {u['full_name'].split()[0]}! 🧘 You've been stationary for a while. Stand up, roll your shoulders, and take a 2-minute movement break.",
            "type": "inactivity"
        })
    return nudges

def check_weekly_reports_to_dispatch():
    """
    Scenario 5: Generate and queue weekly wellness report summaries for eligible users.
    """
    today = datetime.date.today()
    week_start = (today - datetime.timedelta(days=7)).isoformat()
    
    reports = query_db("""
        SELECT wr.*, up.full_name, np.whatsapp_number
        FROM weekly_reports wr
        JOIN user_profile up ON wr.user_id = up.user_id
        JOIN notification_preferences np ON wr.user_id = np.user_id
        WHERE np.whatsapp_opt_in = 1 
          AND np.weekly_report_reminder = 1
          AND np.whatsapp_number IS NOT NULL
          AND wr.week_start_date >= %s
    """, (week_start,))
    
    dispatches = []
    for r in reports:
        dispatches.append({
            "user_id": r['user_id'],
            "name": r['full_name'],
            "whatsapp_number": r['whatsapp_number'],
            "avg_steps": r['avg_daily_steps'],
            "message": f"📊 Your NutriSync Weekly Report is ready!\n\nAverage Steps: {r['avg_daily_steps']:,}/day\nHydration Consistency: {r['water_consistency_rate']}%\n\nAI Insight: {r['ai_summary']}",
            "type": "weekly_report"
        })
    return dispatches

def check_goal_achievements():
    """
    Scenario 6: Send achievement notifications when daily goals are reached.
    """
    today_str = datetime.date.today().isoformat()
    
    users = query_db("""
        SELECT u.id, up.full_name, np.whatsapp_number, g.daily_steps, da.steps
        FROM users u
        JOIN user_profile up ON u.id = up.user_id
        JOIN notification_preferences np ON u.id = np.user_id
        JOIN goals g ON u.id = g.user_id
        JOIN daily_activity da ON u.id = da.user_id AND da.date = %s
        WHERE np.whatsapp_opt_in = 1 
          AND np.achievement_alerts = 1
          AND np.whatsapp_number IS NOT NULL
          AND da.steps >= g.daily_steps
    """, (today_str,))
    
    alerts = []
    for u in users:
        alerts.append({
            "user_id": u['id'],
            "name": u['full_name'],
            "whatsapp_number": u['whatsapp_number'],
            "steps": u['steps'],
            "goal": u['daily_steps'],
            "message": f"🎉 Goal Crushed! Fantastic job, {u['full_name'].split()[0]}! You reached {u['steps']:,} steps today, surpassing your daily goal of {u['daily_steps']:,} steps!",
            "type": "achievement"
        })
    return alerts
