import sqlite3
import os
import re
from config import Config

# Global flag to track active driver
ACTIVE_DRIVER = 'sqlite'

def get_connection():
    """Get active database connection based on Config.DB_TYPE with graceful fallback."""
    global ACTIVE_DRIVER
    
    if Config.DB_TYPE == 'mysql':
        try:
            import pymysql
            import pymysql.cursors
            conn = pymysql.connect(
                host=Config.MYSQL_HOST,
                port=Config.MYSQL_PORT,
                user=Config.MYSQL_USER,
                password=Config.MYSQL_PASSWORD,
                database=Config.MYSQL_DB,
                cursorclass=pymysql.cursors.DictCursor,
                autocommit=True
            )
            ACTIVE_DRIVER = 'mysql'
            return conn
        except Exception as e:
            print(f"[NutriSync DB Warning] MySQL connection failed ({e}). Falling back to SQLite.")
            ACTIVE_DRIVER = 'sqlite'
    
    # SQLite connection
    conn = sqlite3.connect(Config.SQLITE_PATH)
    conn.row_factory = sqlite3.Row
    ACTIVE_DRIVER = 'sqlite'
    return conn

def format_query(sql):
    """Normalize SQL placeholders and syntax between MySQL (%s) and SQLite (?)."""
    if ACTIVE_DRIVER == 'sqlite':
        # Replace %s with ? for SQLite
        return sql.replace('%s', '?')
    else:
        # Replace ? with %s for MySQL
        return sql.replace('?', '%s')

def query_db(sql, args=(), one=False):
    """Execute a SELECT query and return rows as list of dicts or single dict."""
    conn = get_connection()
    formatted_sql = format_query(sql)
    cursor = conn.cursor()
    try:
        cursor.execute(formatted_sql, args)
        if ACTIVE_DRIVER == 'sqlite':
            rows = [dict(row) for row in cursor.fetchall()]
        else:
            rows = cursor.fetchall() # Already dicts in PyMySQL DictCursor
        return (rows[0] if rows else None) if one else rows
    finally:
        cursor.close()
        conn.close()

def execute_db(sql, args=(), return_id=False):
    """Execute an INSERT/UPDATE/DELETE query and return lastrowid or affected rows."""
    conn = get_connection()
    formatted_sql = format_query(sql)
    cursor = conn.cursor()
    try:
        cursor.execute(formatted_sql, args)
        if ACTIVE_DRIVER == 'sqlite':
            conn.commit()
            last_id = cursor.lastrowid
            row_count = cursor.rowcount
        else:
            last_id = cursor.lastrowid
            row_count = cursor.rowcount
            
        return last_id if return_id else row_count
    finally:
        cursor.close()
        conn.close()

def init_db():
    """Initialize all 14 tables in the database."""
    conn = get_connection()
    cursor = conn.cursor()
    
    if ACTIVE_DRIVER == 'sqlite':
        # Create SQLite equivalent schema
        sqlite_schema = """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS user_profile (
            user_id INTEGER PRIMARY KEY,
            full_name TEXT NOT NULL,
            age INTEGER,
            gender TEXT DEFAULT 'Prefer not to say',
            height_cm REAL,
            weight_kg REAL,
            activity_level TEXT DEFAULT 'Moderate',
            lifestyle_preferences TEXT,
            onboarding_completed BOOLEAN DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS goals (
            user_id INTEGER PRIMARY KEY,
            daily_steps INTEGER DEFAULT 9000,
            daily_water_ml INTEGER DEFAULT 2000,
            daily_calories INTEGER DEFAULT 2000,
            sleep_hours REAL DEFAULT 8.0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS daily_activity (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            date TEXT NOT NULL,
            steps INTEGER DEFAULT 0,
            distance_km REAL DEFAULT 0.00,
            active_minutes INTEGER DEFAULT 0,
            calories_burned INTEGER DEFAULT 0,
            source TEXT DEFAULT 'Manual Log',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(user_id, date),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS meals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            date TEXT NOT NULL,
            meal_time TEXT DEFAULT 'Lunch',
            meal_name TEXT NOT NULL,
            category TEXT DEFAULT 'Balanced',
            description TEXT,
            calories INTEGER NOT NULL,
            protein_g REAL DEFAULT 0.0,
            carbs_g REAL DEFAULT 0.0,
            fat_g REAL DEFAULT 0.0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS water_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            date TEXT NOT NULL,
            amount_ml INTEGER NOT NULL,
            logged_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS exercise_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            date TEXT NOT NULL,
            activity_name TEXT NOT NULL,
            duration_minutes INTEGER NOT NULL,
            calories_burned INTEGER DEFAULT 0,
            intensity TEXT DEFAULT 'Moderate',
            notes TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS habits (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            category TEXT DEFAULT 'General',
            icon TEXT DEFAULT 'bi-check-circle',
            streak INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS habit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            habit_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            date TEXT NOT NULL,
            completed BOOLEAN DEFAULT 1,
            logged_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(habit_id, date),
            FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS ai_insights (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            date TEXT NOT NULL,
            insight_type TEXT DEFAULT 'Daily Wellness',
            content TEXT NOT NULL,
            generated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            channel TEXT DEFAULT 'in_app',
            status TEXT DEFAULT 'pending',
            sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS notification_preferences (
            user_id INTEGER PRIMARY KEY,
            whatsapp_number TEXT,
            whatsapp_opt_in BOOLEAN DEFAULT 0,
            calorie_reminder BOOLEAN DEFAULT 1,
            calorie_reminder_time TEXT DEFAULT '20:00',
            activity_reminder BOOLEAN DEFAULT 1,
            hydration_reminder BOOLEAN DEFAULT 1,
            hydration_interval_hours INTEGER DEFAULT 2,
            inactivity_reminder BOOLEAN DEFAULT 1,
            weekly_report_reminder BOOLEAN DEFAULT 1,
            achievement_alerts BOOLEAN DEFAULT 1,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS health_connections (
            user_id INTEGER PRIMARY KEY,
            provider TEXT DEFAULT 'google_health',
            access_token TEXT,
            refresh_token TEXT,
            token_expiry DATETIME,
            is_connected BOOLEAN DEFAULT 0,
            last_synced_at DATETIME,
            sync_status TEXT DEFAULT 'idle',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS weekly_reports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            week_start_date TEXT NOT NULL,
            week_end_date TEXT NOT NULL,
            avg_daily_steps INTEGER DEFAULT 0,
            step_goal_rate REAL DEFAULT 0.00,
            calorie_days_logged INTEGER DEFAULT 0,
            total_exercise_minutes INTEGER DEFAULT 0,
            water_consistency_rate REAL DEFAULT 0.00,
            habit_completion_rate REAL DEFAULT 0.00,
            ai_summary TEXT,
            generated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            UNIQUE(user_id, week_start_date)
        );
        """
        cursor.executescript(sqlite_schema)
        conn.commit()
    else:
        # For MySQL, read and execute schema.sql
        schema_path = os.path.join(os.path.dirname(__file__), 'schema.sql')
        if os.path.exists(schema_path):
            with open(schema_path, 'r', encoding='utf-8') as f:
                sql_content = f.read()
            # Split commands by semicolon
            commands = sql_content.split(';')
            for cmd in commands:
                cmd = cmd.strip()
                if cmd:
                    cursor.execute(cmd)
    
    cursor.close()
    conn.close()
    print("[NutriSync DB] Database tables verified & initialized successfully.")

if __name__ == '__main__':
    init_db()
