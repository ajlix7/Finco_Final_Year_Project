# Finco frontend

**New teammate?** Start the development server below and add `/ui-kit` to the local URL. Try Buttons first, then Forms. This guide is a separate route so it stays out of the finance sidebar.

### First exercise

1. Open `src/examples/Buttons.jsx` and change the visible text Approve to Approve claim. Save. Check the guide in the browser.
2. Click it. The message still comes from the onClick function. Change that message next. Undo both practice edits before committing.
3. Compare `src/components/Button.jsx` with `src/pages/Approval.jsx`. The first file defines the control. The second chooses its text and action for one screen.

The guide imports each example twice. React runs one copy and Vite reads the same source as text for Copy code. Edit examples in `src/examples`, explanations in `src/pages/UiKit.jsx`, and guide styling in `src/styles/guide.css`.

### Local setup

Use Node.js 24 LTS or newer. From this directory run `npm ci` and `npm run dev`. Open the URL Vite prints.

- / shows sample financial data. No audit verification runs.
- /sign-in is a disabled placeholder. No credentials are collected.
- Add screens in src/pages and register them under AppLayout in src/routes/AppRoutes.jsx. Sidebar links come from src/routes/navigation.js. Replace the matching placeholder route when adding a screen. Shared UI lives in src/components and global styles in src/styles/global.css.
- Check navigation and horizontal scrolling at 360 px. Run `npm run build` and `npm run preview` for a production preview.
- Configure the production host to serve index.html for client routes.

## SCRUM-75 UI kit

Import Button, Field, Input, Select, Textarea, FileUpload, Details, Table and FlagReasons from src/components/UI.jsx.
Button defaults to a non-submit button. Use type="submit" for submission and tone="light" or tone="danger" for secondary and destructive actions. Wrap a single control in Field with a label. Table takes title, headers and matching arrays of row cells. Details accepts named rows and FlagReasons takes an array of explanations. Feedback.jsx supports loading, empty and error states.

The dashboard uses src/sample.js. Last month demonstrates an empty report. The account, audit, receipt and approval views are simulations. Claims stay in memory until you navigate away. Receipts are never uploaded.

Run npm run build then npm test with Edge installed and port 4195 free. Set BROWSER_CHANNEL=chrome for local Chrome. Tests cover six viewport widths and run axe scans at 360 and 1440 px.

Use Input, Select or Textarea with a label prop and native control props. Select takes an options array. FileUpload accepts a label and accept filter. The receipt policy has no fixed limit in Figure 3.5, so the example shows guidance only.

Review /claims against Figure 3.5, /approvals against Figure 3.6 and / against Figure 3.7. The tests use touch emulation through 390 px, desktop contexts above that, and also cover /sign-in. Set CAPTURE=1 to save review images to dist.
