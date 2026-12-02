# OneList — CSCI 4333 Full-Stack Project

A working collaborative grocery list web app built from **CS4333 Project Part B** (The Query Crew).

## Features

- Account registration, login, logout, and authenticated password change
- Create, rename, and delete family groups
- Add existing users by username; owner/admin/member roles
- Create, rename, and delete shopping lists
- Manage group grocery catalog (name, unit, category, price)
- Manage categories and aisle numbers
- Add catalog items to lists, change quantity, mark purchased, remove
- Estimated shopping total and progress indicator
- SQLite foreign keys, cascade deletes, server-side group permissions, hashed passwords

## Requirements

- Node.js 20.19+ or 22.12+ (Node 22 LTS recommended)
- npm
- VS Code (optional)

## Setup (two terminals)

### 1. Backend

```bash
cd server
npm install
```

Copy `.env.example` to `.env` (on Windows PowerShell: `Copy-Item .env.example .env`). Change `JWT_SECRET` to a unique random string of at least 32 characters. Then:

```bash
npm run dev
```

The API runs on **http://localhost:4000**. Database tables are automatically created in `server/onelist.sqlite` on first launch.

### 2. Frontend

Open a second terminal:

```bash
cd client
npm install
npm run dev
```

Visit **http://localhost:5173** in your browser.

### 3. Try it out

1. Register a user (8+ character password).
2. Create a family group in the sidebar.
3. Create categories (e.g. Dairy / aisle 4).
4. Create catalog items (e.g. Milk / gallon / Dairy / 4.29).
5. Create a shopping list, select catalog items, and mark them purchased.
6. Register a second account in a private/incognito window, then add that username to the group using Members.

## Project layout

```text
OneList/
  README.md
  server/
    .env.example
    .gitignore
    package.json
    db.js          SQLite schema and connection
    index.js       Express API, auth, validation, permissions
  client/
    .gitignore
    package.json
    vite.config.js
    index.html
    src/
      main.jsx
      App.jsx      React application
      style.css    Responsive styling
```

## API overview

| Feature | Routes |
| --- | --- |
| Auth | `POST /api/auth/register`, `/login`, `/logout`; `GET /api/auth/me`; `PATCH /api/auth/password` |
| Groups | `GET/POST /api/groups`, `PATCH/DELETE /api/groups/:gid` |
| Members | `GET/POST /api/groups/:gid/members`, `PATCH/DELETE /api/groups/:gid/members/:uid` |
| Lists | `GET/POST /api/groups/:gid/lists`, `PATCH/DELETE /api/lists/:lid` |
| Categories | `GET/POST /api/groups/:gid/categories`, `PATCH/DELETE /api/categories/:cid` |
| Catalog | `GET/POST /api/groups/:gid/items`, `PATCH/DELETE /api/items/:iid` |
| List items | `GET/POST /api/lists/:lid/items`, `PATCH/DELETE /api/lists/:lid/items/:iid` |

All routes other than register, login, logout, and health require an authenticated session cookie. Each group-specific operation verifies group membership and appropriate role.

## Data model

The seven tables from Part B are implemented in `server/db.js`:
`users`, `family_groups`, `family_group_members`, `shop_list`, `shop_list_items`, `items`, and `category`.

`family_group_members` and `shop_list_items` use composite primary keys. `items` and `category` belong to family groups. Lists belong to groups. `shop_list_items` references catalog items and lists.

## Differences / scope notes

- The Part B document describes password change using an emailed verification code. This local demo instead implements **authenticated password change using the current password**. Email-based recovery requires a mail provider and is **not** included.
- `CheckListItem` is implemented as the UI's purchased checkbox, backed by `shop_list_items.is_purchased`.
- No payment processing, hosting, email invitations, or real-time multi-browser push synchronization is included. Other users see updated data on refresh or when changing views.
- Catalog item edits apply across lists in the same group, because lists reference shared item records.
- The app is suitable as a local class project. For production deployment add HTTPS, rate limiting, CSRF protection, security monitoring, session revocation, and comprehensive automated tests.

## Troubleshooting

- **API error / failed fetch:** Verify the backend is running on port 4000.
- **Session errors:** Make sure `JWT_SECRET` is configured and use `localhost:5173` (not a different hostname).
- **SQLite installation fails:** Use Node.js 22 LTS, then delete `server/node_modules` and rerun `npm install`.
- **Port in use:** Stop the other app using 4000/5173. If changing ports, update `client/vite.config.js` and `server/.env`.
- **Reset data:** Stop the server and delete `server/onelist.sqlite` (this permanently deletes all local data).
