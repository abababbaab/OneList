import Database from 'better-sqlite3';
import 'dotenv/config';
const db = new Database(process.env.DB_FILE || './onelist.sqlite');
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 username TEXT NOT NULL UNIQUE COLLATE NOCASE,
 email TEXT NOT NULL UNIQUE COLLATE NOCASE,
 password_hash TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS family_groups (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 created_by INTEGER NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS family_group_members (
 family_group_id INTEGER NOT NULL REFERENCES family_groups(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role TEXT NOT NULL CHECK(role IN ('owner','admin','member')),
 joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (family_group_id,user_id)
);
CREATE TABLE IF NOT EXISTS shop_list (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 family_group_id INTEGER NOT NULL REFERENCES family_groups(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS category (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 family_group_id INTEGER NOT NULL REFERENCES family_groups(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 aisle_number TEXT NOT NULL DEFAULT '',
 UNIQUE(family_group_id,name)
);
CREATE TABLE IF NOT EXISTS items (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 family_group_id INTEGER NOT NULL REFERENCES family_groups(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 unit TEXT NOT NULL DEFAULT 'each',
 category_id INTEGER REFERENCES category(id) ON DELETE SET NULL,
 price REAL NOT NULL DEFAULT 0 CHECK(price >= 0)
);
CREATE TABLE IF NOT EXISTS shop_list_items (
 shop_list_id INTEGER NOT NULL REFERENCES shop_list(id) ON DELETE CASCADE,
 item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
 quantity REAL NOT NULL DEFAULT 1 CHECK(quantity > 0),
 is_purchased INTEGER NOT NULL DEFAULT 0 CHECK(is_purchased IN (0,1)),
 PRIMARY KEY (shop_list_id,item_id)
);
CREATE INDEX IF NOT EXISTS idx_group_members_user ON family_group_members(user_id);
CREATE INDEX IF NOT EXISTS idx_lists_group ON shop_list(family_group_id);
CREATE INDEX IF NOT EXISTS idx_items_group ON items(family_group_id);
`);
export default db;
