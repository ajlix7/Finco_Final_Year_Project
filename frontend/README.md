# Finco frontend

Use Node.js 24 LTS or newer. From this directory run `npm ci` and `npm run dev`. Open the URL Vite prints.

- / shows sample financial data. No audit verification runs.
- /sign-in is a disabled placeholder. No credentials are collected.
- Add screens in src/pages and register them under AppLayout in src/routes/AppRoutes.jsx. Sidebar links come from src/routes/navigation.js. Replace the matching placeholder route when adding a screen. Shared UI lives in src/components and global styles in src/styles/global.css.
- Check navigation and horizontal scrolling at 360 px. Run `npm run build` and `npm run preview` for a production preview.
- Configure the production host to serve index.html for client routes.
