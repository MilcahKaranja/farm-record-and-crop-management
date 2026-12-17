CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  location VARCHAR(120) NOT NULL,
  role VARCHAR(32) NOT NULL DEFAULT 'farmer',
  password_hash VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  CONSTRAINT chk_users_role CHECK (role IN ('farmer','supervisor','extension_officer'))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (token_hash),
  KEY idx_sessions_user (user_id),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS farms (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(100) NOT NULL,
  location VARCHAR(150) NOT NULL,
  size DOUBLE NOT NULL,
  size_unit VARCHAR(20) NOT NULL DEFAULT 'acres',
  soil_type VARCHAR(60) NULL,
  description VARCHAR(1000) NULL,
  registered_on DATE NOT NULL DEFAULT (CURRENT_DATE),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_farms_user_name (user_id,name),
  KEY idx_farms_user (user_id),
  CONSTRAINT fk_farms_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_farms_size CHECK (size > 0),
  CONSTRAINT chk_farms_unit CHECK (size_unit IN ('acres','hectares'))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS seasons (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(100) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  notes VARCHAR(1000) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_seasons_user_name (user_id,name),
  CONSTRAINT fk_seasons_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_seasons_dates CHECK (end_date >= start_date)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS crops (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  farm_id BIGINT UNSIGNED NOT NULL,
  season_id BIGINT UNSIGNED NULL,
  name VARCHAR(80) NOT NULL,
  variety VARCHAR(80) NULL,
  planting_date DATE NULL,
  expected_harvest_date DATE NULL,
  actual_harvest_date DATE NULL,
  area DOUBLE NOT NULL,
  area_unit VARCHAR(20) NOT NULL DEFAULT 'acres',
  status VARCHAR(20) NOT NULL DEFAULT 'planned',
  notes VARCHAR(1000) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_crops_user (user_id),
  KEY idx_crops_farm (farm_id),
  KEY idx_crops_season (season_id),
  KEY idx_crops_status (user_id,status),
  CONSTRAINT fk_crops_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_crops_farm FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE CASCADE,
  CONSTRAINT fk_crops_season FOREIGN KEY (season_id) REFERENCES seasons(id) ON DELETE SET NULL,
  CONSTRAINT chk_crops_area CHECK (area > 0),
  CONSTRAINT chk_crops_unit CHECK (area_unit IN ('acres','hectares')),
  CONSTRAINT chk_crops_status CHECK (status IN ('planned','planted','growing','ready','harvested','failed'))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS activities (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  farm_id BIGINT UNSIGNED NOT NULL,
  crop_id BIGINT UNSIGNED NULL,
  title VARCHAR(200) NOT NULL,
  category VARCHAR(32) NOT NULL,
  scheduled_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  completed_date DATE NULL,
  notes VARCHAR(1000) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_activities_created_by (created_by),
  KEY idx_activities_user_date (user_id,scheduled_date),
  CONSTRAINT fk_activities_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_activities_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_activities_farm FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE CASCADE,
  CONSTRAINT fk_activities_crop FOREIGN KEY (crop_id) REFERENCES crops(id) ON DELETE CASCADE,
  CONSTRAINT chk_activities_category CHECK (category IN ('land_preparation','planting','irrigation','fertilizer_application','pesticide_application','weeding','pruning','harvesting','other')),
  CONSTRAINT chk_activities_status CHECK (status IN ('pending','completed'))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS inputs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(150) NOT NULL,
  category VARCHAR(32) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_inputs_user_name_category (user_id,name,category),
  CONSTRAINT fk_inputs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_inputs_category CHECK (category IN ('fertilizer','pesticide','herbicide','seed','other'))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS input_applications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  input_id BIGINT UNSIGNED NOT NULL,
  farm_id BIGINT UNSIGNED NOT NULL,
  crop_id BIGINT UNSIGNED NULL,
  quantity DOUBLE NOT NULL,
  unit VARCHAR(20) NOT NULL,
  application_date DATE NOT NULL,
  notes VARCHAR(1000) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_input_apps_created_by (created_by),
  KEY idx_input_apps_user (user_id,application_date),
  KEY idx_input_apps_crop (crop_id),
  CONSTRAINT fk_input_apps_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_input_apps_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_input_apps_input FOREIGN KEY (input_id) REFERENCES inputs(id) ON DELETE RESTRICT,
  CONSTRAINT fk_input_apps_farm FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE CASCADE,
  CONSTRAINT fk_input_apps_crop FOREIGN KEY (crop_id) REFERENCES crops(id) ON DELETE CASCADE,
  CONSTRAINT chk_input_apps_quantity CHECK (quantity > 0),
  CONSTRAINT chk_input_apps_unit CHECK (unit IN ('kg','g','litres','ml','bags_50kg','packets'))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS expenses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  farm_id BIGINT UNSIGNED NOT NULL,
  crop_id BIGINT UNSIGNED NULL,
  input_application_id BIGINT UNSIGNED NULL,
  category VARCHAR(32) NOT NULL,
  description VARCHAR(255) NOT NULL,
  amount DOUBLE NOT NULL,
  expense_date DATE NOT NULL,
  payment_notes VARCHAR(1000) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_expenses_created_by (created_by),
  UNIQUE KEY uq_expenses_input_app (input_application_id),
  KEY idx_expenses_user_date (user_id,expense_date),
  KEY idx_expenses_crop (crop_id),
  KEY idx_expenses_farm (farm_id),
  CONSTRAINT fk_expenses_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_expenses_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_expenses_farm FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE CASCADE,
  CONSTRAINT fk_expenses_crop FOREIGN KEY (crop_id) REFERENCES crops(id) ON DELETE CASCADE,
  CONSTRAINT fk_expenses_input_app FOREIGN KEY (input_application_id) REFERENCES input_applications(id) ON DELETE CASCADE,
  CONSTRAINT chk_expenses_amount CHECK (amount > 0),
  CONSTRAINT chk_expenses_category CHECK (category IN ('seeds','fertilizers','pesticides','labour','irrigation','land_preparation','transport','equipment','other'))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS harvests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  farm_id BIGINT UNSIGNED NOT NULL,
  crop_id BIGINT UNSIGNED NOT NULL,
  harvest_date DATE NOT NULL,
  quantity DOUBLE NOT NULL,
  unit VARCHAR(20) NOT NULL,
  quantity_kg DOUBLE NOT NULL,
  quality VARCHAR(100) NULL,
  destination VARCHAR(255) NULL,
  notes VARCHAR(1000) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_harvests_created_by (created_by),
  KEY idx_harvests_user_date (user_id,harvest_date),
  KEY idx_harvests_crop (crop_id),
  CONSTRAINT fk_harvests_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_harvests_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_harvests_farm FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE CASCADE,
  CONSTRAINT fk_harvests_crop FOREIGN KEY (crop_id) REFERENCES crops(id) ON DELETE CASCADE,
  CONSTRAINT chk_harvests_quantity CHECK (quantity >= 0),
  CONSTRAINT chk_harvests_quantity_kg CHECK (quantity_kg >= 0),
  CONSTRAINT chk_harvests_unit CHECK (unit IN ('kg','tonnes','bags_90kg'))
) ENGINE=InnoDB;

-- Role-based sharing: a farmer gives a farm supervisor or an extension officer access to all
-- of their records. What the staff member may do is decided by their role (see middleware/access.js).
CREATE TABLE IF NOT EXISTS farm_access (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  farmer_id BIGINT UNSIGNED NOT NULL,
  staff_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_farm_access_pair (farmer_id,staff_id),
  KEY idx_farm_access_staff (staff_id),
  CONSTRAINT fk_farm_access_farmer FOREIGN KEY (farmer_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_farm_access_staff FOREIGN KEY (staff_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_farm_access_not_self CHECK (farmer_id <> staff_id)
) ENGINE=InnoDB;

-- Advice written by an extension officer for a farmer, optionally about one crop.
CREATE TABLE IF NOT EXISTS advice (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  farmer_id BIGINT UNSIGNED NOT NULL,
  officer_id BIGINT UNSIGNED NOT NULL,
  crop_id BIGINT UNSIGNED NULL,
  title VARCHAR(120) NOT NULL,
  message VARCHAR(2000) NOT NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_advice_farmer (farmer_id,created_at),
  KEY idx_advice_officer (officer_id,created_at),
  CONSTRAINT fk_advice_farmer FOREIGN KEY (farmer_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_advice_officer FOREIGN KEY (officer_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_advice_crop FOREIGN KEY (crop_id) REFERENCES crops(id) ON DELETE SET NULL,
  CONSTRAINT chk_advice_read CHECK (is_read IN (0,1))
) ENGINE=InnoDB;
