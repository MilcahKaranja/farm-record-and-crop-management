# Database Design

The system supports two database modes:

- **SQLite (default):** `data/farm_records.db`, created from
  [backend/database/schema.sql](../backend/database/schema.sql). Foreign keys are enforced and WAL
  journalling is enabled.
- **XAMPP MySQL/MariaDB:** a database named by `DB_NAME` (default `farm_records`), created from
  [backend/database/schema.mysql.sql](../backend/database/schema.mysql.sql). The server creates the
  database and tables automatically when `DB_TYPE=mysql`.

Existing databases are upgraded automatically when the server starts: new tables are created and
`created_by` is added to the four record tables if it is missing.

Set `DB_TYPE=mysql` in `.env` and provide `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and
`DB_NAME`. The default XAMPP settings use host `127.0.0.1`, port `3306`, user `root`, and an empty
password. Start MySQL from the XAMPP Control Panel before starting the Node application.

## Entity relationships

```
users ─┬─< sessions
       ├─< farms ─┬─< crops >─┐ (season_id, optional)
       │          │     │     └── seasons >── users
       │          │     ├─< activities      (crop optional)
       │          │     ├─< input_applications >── inputs >── users
       │          │     │          └──1 expenses (optional linked expense)
       │          │     ├─< expenses        (crop optional = general farm cost)
       │          │     └─< harvests        (crop required)
       │          └─ (activities, input_applications, expenses, harvests also store farm_id)
       ├─< farm_access >── users   (farmer_id → staff_id: who can see a farmer's records)
       └─< advice >── users        (farmer_id, officer_id; crop optional)
```

Every farm-record table has a `user_id` column: the farmer who owns the record. Every query filters
by that id. For a farmer it is their own id. For a farm supervisor or an extension officer it is the
id of a farmer who shared records with them (checked against `farm_access` on every request), so no
one can read or change records that were not shared with them.

`activities`, `input_applications`, `expenses` and `harvests` also have `created_by`: the user who
entered the record (the farmer, or a farm supervisor working for the farmer). It is `NULL` for
records entered before role-based sharing was added.

## Tables

### users
| Column | Type | Notes |
|---|---|---|
| id | INTEGER PK | |
| full_name, phone, location | TEXT NOT NULL | |
| email | TEXT UNIQUE (case-insensitive) | Login name |
| role | TEXT | `farmer`, `supervisor`, `extension_officer` (CHECK) |
| password_hash | TEXT | `scrypt$<salt>$<hash>`. The plain password is never stored. |
| created_at, updated_at | TEXT | |

### sessions
| Column | Notes |
|---|---|
| token_hash (PK) | SHA-256 of the random session token. The browser holds the token and the database holds only its hash. |
| user_id | FK users, cascade delete |
| expires_at | Sessions expire after `SESSION_TTL_HOURS` (default 12) |

### farms
`id, user_id, name, location, size (>0), size_unit (acres|hectares), soil_type, description, registered_on, created_at, updated_at`.
`UNIQUE(user_id, name)`: a farmer cannot have two farms with the same name.

### seasons
`id, user_id, name, start_date, end_date, notes`. `CHECK(end_date >= start_date)`, `UNIQUE(user_id, name)`.

### crops
`id, user_id, farm_id, season_id (nullable), name, variety, planting_date, expected_harvest_date, actual_harvest_date, area (>0), area_unit, status, notes`.
`status` is one of `planned, planted, growing, ready, harvested, failed`. The status changes only when
the user changes it. The system never marks a crop as harvested automatically.

### activities
`id, user_id, farm_id, crop_id (nullable), title, category, scheduled_date, status (pending|completed), completed_date, notes, created_by`.
`category` is one of `land_preparation, planting, irrigation, fertilizer_application, pesticide_application, weeding, pruning, harvesting, other`.

### inputs (catalogue)
`id, user_id, name, category (fertilizer|pesticide|herbicide|seed|other)`, with `UNIQUE(user_id, name, category)`.
This is a reusable list of products the farmer has used. It is filled in automatically when an input is recorded.

### input_applications
`id, user_id, input_id, farm_id, crop_id (nullable), quantity (>0), unit (kg|g|litres|ml|bags_50kg|packets), application_date, notes, created_by`.

### expenses
`id, user_id, farm_id, crop_id (nullable), input_application_id (nullable, UNIQUE), category, description, amount (>0), expense_date, payment_notes, created_by`.
`category` is one of `seeds, fertilizers, pesticides, labour, irrigation, land_preparation, transport, equipment, other`.

### harvests
`id, user_id, farm_id, crop_id, harvest_date, quantity (>=0), unit (kg|tonnes|bags_90kg), quantity_kg, quality, destination, notes, created_by`.
`quantity_kg` is the quantity converted to kilograms when the record is saved. All totals use this column.

### farm_access (sharing)
| Column | Notes |
|---|---|
| id | PK |
| farmer_id | FK users, cascade delete. The farmer who shares. |
| staff_id | FK users, cascade delete. A user with role `supervisor` or `extension_officer`. |
| created_at | When access was given |

`UNIQUE(farmer_id, staff_id)` and `CHECK(farmer_id <> staff_id)`. Only farmers can add rows, and only
for supervisor or extension officer accounts. What the staff member may do follows from their role.
Deleting the row removes access at once.

### advice
| Column | Notes |
|---|---|
| id | PK |
| farmer_id | FK users, cascade delete. The farmer the advice is for. |
| officer_id | FK users, cascade delete. The extension officer who wrote it. |
| crop_id | FK crops, nullable, SET NULL on delete. The crop it is about, if any (must belong to the farmer). |
| title (≤ 120), message (≤ 2000) | Text of the advice |
| is_read | 0 or 1. Set by the farmer. Editing the advice sets it back to 0. |
| created_at, updated_at | |

## Indexes

Indexes cover `user_id` and date columns on every record table, `crop_id` on expenses, harvests and
input applications, `farm_id` on crops and expenses, and `(user_id, status)` on crops. `farm_access` is
indexed on `staff_id`, and `advice` on `(farmer_id, created_at)` and `(officer_id, created_at)`.

## Delete behaviour

| Deleting | Also deletes |
|---|---|
| A user | Everything they own, their sharing rows and advice to or from them. Records they entered for a farmer stay, with `created_by` set to NULL. |
| A farm | Its crops, activities, input applications, expenses and harvests |
| A crop | Its activities, input applications (and their linked expenses), expenses and harvests |
| A season | Nothing. Its crops stay, with `season_id` set to NULL. |
| An input application | Its linked expense |
| A sharing row (`farm_access`) | Nothing. The staff member simply loses access. |
| A crop with advice | The advice stays, with `crop_id` set to NULL. |

## Important rules and calculations

### One source of cost (no double counting)
The `expenses` table is the **only** place money is counted.

- An input record can include a cost. When it does, the system creates **exactly one** expense linked
  through `expenses.input_application_id`. The create, update and delete steps run in a single
  database transaction.
- Editing the input's cost updates that expense. Clearing the cost deletes it. Deleting the input
  deletes it.
- A linked expense cannot be edited or deleted from the Expenses page (the API returns 409), so the
  two records cannot drift apart.
- Recording an input **without** a cost creates no expense.

### Unit conversion
- Harvest: kg × 1, tonnes × 1,000, 90 kg bags × 90. The result is stored as `quantity_kg`.
- Land: hectares × 2.47105 = acres.
- Input quantities are never added across different units. Usage summaries group by unit.

### Production cost figures (per crop)
| Figure | Formula | Shown when |
|---|---|---|
| Total production cost | SUM(expenses.amount) WHERE crop_id = crop | Always |
| Total harvest | SUM(harvests.quantity_kg) WHERE crop_id = crop | Always |
| Cost to produce 1 kg | total cost ÷ total harvest kg | Total harvest > 0 |
| Cost per acre | total cost ÷ land in acres | Land > 0 |
| Harvest per acre | total harvest kg ÷ land in acres | At least one harvest has been recorded |

Divisions by zero return `null`, which is shown as "—" and never as Infinity or NaN. Expenses that
are not linked to a crop are **general farm costs**. They count towards farm totals but are not
shared out across crops. Season totals add up the crops in that season.

Production cost is not profit. The system records no sales.

### Validation rules enforced by the server
- Required fields, numeric and positive checks, valid calendar dates, and allowed values (enums).
- Expense, input and harvest dates cannot be in the future.
- Expected and actual harvest dates cannot be earlier than the planting date. A harvest cannot be dated before its crop's planting date.
- A crop's land cannot be larger than its farm. A farm cannot be resized smaller than one of its crops.
- A crop with status Harvested needs an actual harvest date. A crop that has been planted needs a planting date.
- A "Planned" crop cannot have harvests.
- A crop chosen on a record must belong to the chosen farm. The farm is filled in from the crop.
