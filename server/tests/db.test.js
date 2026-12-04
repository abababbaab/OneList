// OneList database tests: 3 retrieval tasks + insert, update, delete.
// Run with: npm test   (uses a temporary in-memory database, never the real one)
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_FILE = ':memory:';
const { default: db } = await import('../db.js');

let ids = {};

// Sample data shared by all tests
before(() => {
  const user = (u, e) =>
    db.prepare('INSERT INTO users(username,email,password_hash) VALUES(?,?,?)').run(u, e, 'hash').lastInsertRowid;
  ids.alice = user('alice', 'alice@example.com');
  ids.bob = user('bob', 'bob@example.com');

  ids.group = db.prepare('INSERT INTO family_groups(name,created_by) VALUES(?,?)').run('Smith Family', ids.alice).lastInsertRowid;
  const addMember = db.prepare('INSERT INTO family_group_members(family_group_id,user_id,role) VALUES(?,?,?)');
  addMember.run(ids.group, ids.alice, 'owner');
  addMember.run(ids.group, ids.bob, 'member');

  ids.dairy = db.prepare('INSERT INTO category(family_group_id,name,aisle_number) VALUES(?,?,?)').run(ids.group, 'Dairy', '4').lastInsertRowid;
  const addItem = db.prepare('INSERT INTO items(family_group_id,name,unit,category_id,price) VALUES(?,?,?,?,?)');
  ids.milk = addItem.run(ids.group, 'Milk', 'gallon', ids.dairy, 3.49).lastInsertRowid;
  ids.eggs = addItem.run(ids.group, 'Eggs', 'dozen', ids.dairy, 2.99).lastInsertRowid;
  ids.bread = addItem.run(ids.group, 'Bread', 'loaf', null, 2.50).lastInsertRowid;

  ids.list = db.prepare('INSERT INTO shop_list(family_group_id,name) VALUES(?,?)').run(ids.group, 'Weekly Groceries').lastInsertRowid;
  const addToList = db.prepare('INSERT INTO shop_list_items(shop_list_id,item_id,quantity,is_purchased) VALUES(?,?,?,?)');
  addToList.run(ids.list, ids.milk, 2, 0);
  addToList.run(ids.list, ids.eggs, 1, 1);
});

// ---------- Retrieval tasks ----------

test('Retrieval 1: find a user by email (single-table SELECT)', () => {
  const row = db.prepare('SELECT id, username FROM users WHERE email = ?').get('ALICE@example.com');
  assert.equal(row.username, 'alice'); // email lookup is case-insensitive (COLLATE NOCASE)
});

test('Retrieval 2: list items on a shopping list with category (JOIN)', () => {
  const rows = db.prepare(`
    SELECT i.name, sli.quantity, c.name AS category
    FROM shop_list_items sli
    JOIN items i ON i.id = sli.item_id
    LEFT JOIN category c ON c.id = i.category_id
    WHERE sli.shop_list_id = ?
    ORDER BY i.name`).all(ids.list);
  assert.deepEqual(rows, [
    { name: 'Eggs', quantity: 1, category: 'Dairy' },
    { name: 'Milk', quantity: 2, category: 'Dairy' },
  ]);
});

test('Retrieval 3: total cost of unpurchased items (aggregate)', () => {
  const row = db.prepare(`
    SELECT COUNT(*) AS remaining, ROUND(SUM(i.price * sli.quantity), 2) AS cost
    FROM shop_list_items sli JOIN items i ON i.id = sli.item_id
    WHERE sli.shop_list_id = ? AND sli.is_purchased = 0`).get(ids.list);
  assert.deepEqual(row, { remaining: 1, cost: 6.98 }); // 2 x Milk at 3.49
});

// ---------- Update tasks ----------

test('Insert: add a tuple to shop_list_items', () => {
  const result = db.prepare('INSERT INTO shop_list_items(shop_list_id,item_id,quantity) VALUES(?,?,?)').run(ids.list, ids.bread, 3);
  assert.equal(result.changes, 1);
  const row = db.prepare('SELECT quantity, is_purchased FROM shop_list_items WHERE shop_list_id=? AND item_id=?').get(ids.list, ids.bread);
  assert.deepEqual(row, { quantity: 3, is_purchased: 0 }); // is_purchased uses its default
});

test('Update: change a tuple in shop_list_items', () => {
  const result = db.prepare('UPDATE shop_list_items SET quantity=?, is_purchased=? WHERE shop_list_id=? AND item_id=?').run(5, 1, ids.list, ids.milk);
  assert.equal(result.changes, 1);
  const row = db.prepare('SELECT quantity, is_purchased FROM shop_list_items WHERE shop_list_id=? AND item_id=?').get(ids.list, ids.milk);
  assert.deepEqual(row, { quantity: 5, is_purchased: 1 });
});

test('Delete: remove a tuple from shop_list_items', () => {
  const result = db.prepare('DELETE FROM shop_list_items WHERE shop_list_id=? AND item_id=?').run(ids.list, ids.eggs);
  assert.equal(result.changes, 1);
  const row = db.prepare('SELECT * FROM shop_list_items WHERE shop_list_id=? AND item_id=?').get(ids.list, ids.eggs);
  assert.equal(row, undefined);
  // The item itself still exists in the items table; only the list entry was removed
  assert.ok(db.prepare('SELECT id FROM items WHERE id=?').get(ids.eggs));
});
