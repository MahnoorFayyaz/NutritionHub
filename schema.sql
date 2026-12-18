-- ========================================================
-- NutriSync - Your Health. In Harmony.
-- Database Schema for MySQL 8.0+
-- AI-Powered Wellness & Lifestyle Management Platform
-- ========================================================

CREATE DATABASE IF NOT EXISTS nutrisync_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE nutrisync_db;

-- 1. Users Table
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(191) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_user_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. User Profile Table
CREATE TABLE IF NOT EXISTS user_profile (
    user_id INT PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    age INT NULL,
    gender VARCHAR(30) DEFAULT 'Prefer not to say',
    height_cm DECIMAL(5,2) NULL,
    weight_kg DECIMAL(5,2) NULL,
    activity_level VARCHAR(50) DEFAULT 'Moderate',
    lifestyle_preferences TEXT NULL,
    onboarding_completed BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Wellness Goals Table
CREATE TABLE IF NOT EXISTS goals (
    user_id INT PRIMARY KEY,
    daily_steps INT DEFAULT 9000,
    daily_water_ml INT DEFAULT 2000,
    daily_calories INT DEFAULT 2000,
    sleep_hours DECIMAL(3,1) DEFAULT 8.0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Daily Activity Table (Google Health API synced or manual)
CREATE TABLE IF NOT EXISTS daily_activity (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    date DATE NOT NULL,
    steps INT DEFAULT 0,
    distance_km DECIMAL(6,2) DEFAULT 0.00,
    active_minutes INT DEFAULT 0,
    calories_burned INT DEFAULT 0,
    source VARCHAR(50) DEFAULT 'Manual Log', -- 'Google Health API', 'Fit Sync', 'Manual Log'
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_user_activity_date (user_id, date),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_activity_user_date (user_id, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Meals Table (Calorie and Macronutrient Logging)
CREATE TABLE IF NOT EXISTS meals (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    date DATE NOT NULL,
    meal_time VARCHAR(20) DEFAULT 'Lunch', -- 'Breakfast', 'Lunch', 'Dinner', 'Snack'
    meal_name VARCHAR(150) NOT NULL,
    category VARCHAR(50) DEFAULT 'Balanced',
    description TEXT NULL,
    calories INT NOT NULL,
    protein_g DECIMAL(5,1) DEFAULT 0.0,
    carbs_g DECIMAL(5,1) DEFAULT 0.0,
    fat_g DECIMAL(5,1) DEFAULT 0.0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_meals_user_date (user_id, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Water Log Table
CREATE TABLE IF NOT EXISTS water_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    date DATE NOT NULL,
    amount_ml INT NOT NULL,
    logged_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_water_user_date (user_id, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Exercise Log Table
CREATE TABLE IF NOT EXISTS exercise_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    date DATE NOT NULL,
    activity_name VARCHAR(100) NOT NULL,
    duration_minutes INT NOT NULL,
    calories_burned INT DEFAULT 0,
    intensity VARCHAR(30) DEFAULT 'Moderate', -- 'Light', 'Moderate', 'High', 'Vigorous'
    notes TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_exercise_user_date (user_id, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Habits Table
CREATE TABLE IF NOT EXISTS habits (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    name VARCHAR(120) NOT NULL,
    category VARCHAR(50) DEFAULT 'General',
    icon VARCHAR(40) DEFAULT 'bi-check-circle',
    streak INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Habit Logs Table
CREATE TABLE IF NOT EXISTS habit_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    habit_id INT NOT NULL,
    user_id INT NOT NULL,
    date DATE NOT NULL,
    completed BOOLEAN DEFAULT TRUE,
    logged_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_habit_user_date (habit_id, date),
    FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_habit_logs_date (user_id, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. AI Insights Table
CREATE TABLE IF NOT EXISTS ai_insights (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    date DATE NOT NULL,
    insight_type VARCHAR(50) DEFAULT 'Daily Wellness',
    content TEXT NOT NULL,
    generated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_ai_insights_user (user_id, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. Notifications Table
CREATE TABLE IF NOT EXISTS notifications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    type VARCHAR(50) NOT NULL, -- 'calorie_reminder', 'activity_nudge', 'hydration', 'achievement'
    title VARCHAR(150) NOT NULL,
    message TEXT NOT NULL,
    channel VARCHAR(30) DEFAULT 'in_app', -- 'in_app', 'whatsapp'
    status VARCHAR(30) DEFAULT 'pending', -- 'pending', 'sent', 'delivered', 'failed'
    sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. Notification Preferences Table
CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id INT PRIMARY KEY,
    whatsapp_number VARCHAR(30) NULL,
    whatsapp_opt_in BOOLEAN DEFAULT FALSE,
    calorie_reminder BOOLEAN DEFAULT TRUE,
    calorie_reminder_time VARCHAR(10) DEFAULT '20:00',
    activity_reminder BOOLEAN DEFAULT TRUE,
    hydration_reminder BOOLEAN DEFAULT TRUE,
    hydration_interval_hours INT DEFAULT 2,
    inactivity_reminder BOOLEAN DEFAULT TRUE,
    weekly_report_reminder BOOLEAN DEFAULT TRUE,
    achievement_alerts BOOLEAN DEFAULT TRUE,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. Health Connections Table (Google Health API OAuth)
CREATE TABLE IF NOT EXISTS health_connections (
    user_id INT PRIMARY KEY,
    provider VARCHAR(50) DEFAULT 'google_health',
    access_token TEXT NULL,
    refresh_token TEXT NULL,
    token_expiry TIMESTAMP NULL,
    is_connected BOOLEAN DEFAULT FALSE,
    last_synced_at TIMESTAMP NULL,
    sync_status VARCHAR(50) DEFAULT 'idle',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 14. Weekly Reports Table
CREATE TABLE IF NOT EXISTS weekly_reports (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    week_start_date DATE NOT NULL,
    week_end_date DATE NOT NULL,
    avg_daily_steps INT DEFAULT 0,
    step_goal_rate DECIMAL(5,2) DEFAULT 0.00,
    calorie_days_logged INT DEFAULT 0,
    total_exercise_minutes INT DEFAULT 0,
    water_consistency_rate DECIMAL(5,2) DEFAULT 0.00,
    habit_completion_rate DECIMAL(5,2) DEFAULT 0.00,
    ai_summary TEXT NULL,
    generated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY uq_weekly_report (user_id, week_start_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
