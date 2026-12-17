-- Farm Record and Crop Management System - SQLite schema
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name     TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  phone         TEXT    NOT NULL,
  location      TEXT    NOT NULL,
  role          TEXT    NOT NULL DEFAULT 'farmer'
                CHECK (role IN ('farmer', 'supervisor', 'extension_officer')),
  password_hash TEXT    NOT NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS farms (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT    NOT NULL,
  location      TEXT    NOT NULL,
  size          REAL    NOT NULL CHECK (size > 0),
  size_unit     TEXT    NOT NULL DEFAULT 'acres' CHECK (size_unit IN ('acres', 'hectares')),
  soil_type     TEXT,
  description   TEXT,
  registered_on TEXT    NOT NULL DEFAULT (date('now')),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, name)
);
CREATE INDEX IF NOT EXISTS idx_farms_user ON farms(user_id);

CREATE TABLE IF NOT EXISTS seasons (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT    NOT NULL,
  start_date TEXT    NOT NULL,
  end_date   TEXT    NOT NULL,
  notes      TEXT,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, name),
  CHECK (end_date >= start_date)
);

CREATE TABLE IF NOT EXISTS crops (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id               INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  farm_id               INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  season_id             INTEGER REFERENCES seasons(id) ON DELETE SET NULL,
  name                  TEXT    NOT NULL,
  variety               TEXT,
  planting_date         TEXT,
  expected_harvest_date TEXT,
  actual_harvest_date   TEXT,
  area                  REAL    NOT NULL CHECK (area > 0),
  area_unit             TEXT    NOT NULL DEFAULT 'acres' CHECK (area_unit IN ('acres', 'hectares')),
  status                TEXT    NOT NULL DEFAULT 'planned'
                        CHECK (status IN ('planned','planted','growing','ready','harvested','failed')),
  notes                 TEXT,
  created_at            TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at            TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_crops_user   ON crops(user_id);
CREATE INDEX IF NOT EXISTS idx_crops_farm   ON crops(farm_id);
CREATE INDEX IF NOT EXISTS idx_crops_season ON crops(season_id);
CREATE INDEX IF NOT EXISTS idx_crops_status ON crops(user_id, status);

CREATE TABLE IF NOT EXISTS activities (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  farm_id        INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  crop_id        INTEGER REFERENCES crops(id) ON DELETE CASCADE,
  title          TEXT    NOT NULL,
  category       TEXT    NOT NULL CHECK (category IN ('land_preparation','planting','irrigation',
                   'fertilizer_application','pesticide_application','weeding','pruning','harvesting','other')),
  scheduled_date TEXT    NOT NULL,
  status         TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed')),
  completed_date TEXT,
  notes          TEXT,
  created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL, -- who recorded it (owner or supervisor)
  created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_activities_user_date ON activities(user_id, scheduled_date);

-- Catalogue of agricultural inputs a farmer uses (e.g. "DAP", "Duduthrin").
CREATE TABLE IF NOT EXISTS inputs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT    NOT NULL COLLATE NOCASE,
  category   TEXT    NOT NULL CHECK (category IN ('fertilizer','pesticide','herbicide','seed','other')),
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, name, category)
);

-- Each time an input is applied to a farm / crop.
CREATE TABLE IF NOT EXISTS input_applications (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  input_id         INTEGER NOT NULL REFERENCES inputs(id) ON DELETE RESTRICT,
  farm_id          INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  crop_id          INTEGER REFERENCES crops(id) ON DELETE CASCADE,
  quantity         REAL    NOT NULL CHECK (quantity > 0),
  unit             TEXT    NOT NULL CHECK (unit IN ('kg','g','litres','ml','bags_50kg','packets')),
  application_date TEXT    NOT NULL,
  notes            TEXT,
  created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at       TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_input_apps_user ON input_applications(user_id, application_date);
CREATE INDEX IF NOT EXISTS idx_input_apps_crop ON input_applications(crop_id);

-- Expenses are the ONLY source of money spent. An input application with a cost
-- owns exactly one linked expense (input_application_id), so costs are never double counted.
CREATE TABLE IF NOT EXISTS expenses (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id              INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  farm_id              INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  crop_id              INTEGER REFERENCES crops(id) ON DELETE CASCADE,
  input_application_id INTEGER UNIQUE REFERENCES input_applications(id) ON DELETE CASCADE,
  category             TEXT    NOT NULL CHECK (category IN ('seeds','fertilizers','pesticides','labour',
                         'irrigation','land_preparation','transport','equipment','other')),
  description          TEXT    NOT NULL,
  amount               REAL    NOT NULL CHECK (amount > 0),
  expense_date         TEXT    NOT NULL,
  payment_notes        TEXT,
  created_by           INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at           TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at           TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expenses_user_date ON expenses(user_id, expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_crop ON expenses(crop_id);
CREATE INDEX IF NOT EXISTS idx_expenses_farm ON expenses(farm_id);

CREATE TABLE IF NOT EXISTS harvests (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  farm_id      INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  crop_id      INTEGER NOT NULL REFERENCES crops(id) ON DELETE CASCADE,
  harvest_date TEXT    NOT NULL,
  quantity     REAL    NOT NULL CHECK (quantity >= 0),
  unit         TEXT    NOT NULL CHECK (unit IN ('kg','tonnes','bags_90kg')),
  quantity_kg  REAL    NOT NULL CHECK (quantity_kg >= 0),
  quality      TEXT,
  destination  TEXT,
  notes        TEXT,
  created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_harvests_user_date ON harvests(user_id, harvest_date);
CREATE INDEX IF NOT EXISTS idx_harvests_crop ON harvests(crop_id);

-- Role-based sharing: a farmer gives a farm supervisor or an extension officer access to all
-- of their records. What the staff member may do is decided by their role (see middleware/access.js).
CREATE TABLE IF NOT EXISTS farm_access (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  staff_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (farmer_id, staff_id),
  CHECK (farmer_id <> staff_id)
);
CREATE INDEX IF NOT EXISTS idx_farm_access_staff ON farm_access(staff_id);

-- Advice written by an extension officer for a farmer, optionally about one crop.
CREATE TABLE IF NOT EXISTS advice (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  officer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  crop_id    INTEGER REFERENCES crops(id) ON DELETE SET NULL,
  title      TEXT    NOT NULL,
  message    TEXT    NOT NULL,
  is_read    INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_advice_farmer ON advice(farmer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_advice_officer ON advice(officer_id, created_at);
