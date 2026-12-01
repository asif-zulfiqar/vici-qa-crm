# Task 07: UI redesign (modern, responsive, consistent)

## Summary

The first version of the dashboard focused on data, permissions and security. It works, but
it looks basic: plain toggles, wide tables that scroll the whole page sideways, no collapsible
sidebar, no mobile layout, and charts without a common style. This task gives the whole app
one modern design system. **No behaviour or API changes**, only how it looks and adapts.

Only `apps/web` changes. Keep every existing test passing; add tests only for new logic.

## Design direction

A calm, modern operations dashboard (think Linear, Vercel or Stripe dashboards), built with
shadcn/ui the way shadcn intends:

- **Use shadcn's own building blocks** instead of hand-made ones. Look at the official
  shadcn blocks for the app shell and dashboard (for example the `sidebar-07` style
  collapsible sidebar and the `dashboard-01` layout: stat cards, chart card, data table)
  and shadcn charts (Recharts with `ChartContainer`, `ChartTooltip`, `ChartLegend`).
  Install components with the shadcn CLI.
- **Layout shell:** shadcn `Sidebar` that collapses to icons with a toggle button (and
  `Ctrl+B`), remembers its state, and becomes a slide-in sheet on mobile. Top bar with the
  sidebar toggle, page title / breadcrumb, the ET · PKT clock, a light/dark switch, and the
  user menu (avatar).
- **Design tokens:** one spacing scale, one radius, one type scale (page title, section title,
  body, small), one accent colour plus the status colours already defined. Light and dark
  mode both correct. Numbers use tabular figures.
- **Stat cards:** consistent cards for KPIs (label, big number, small context line, optional
  trend or sparkline), in a responsive grid (1 column on phones, 2 on tablets, 4–5 on desktop).
- **Tables:** the table scrolls inside its own card, never the whole page; sticky header;
  first column (agent / time) sticky on small screens; row hover; compact density toggle;
  empty, loading (skeleton) and error states that look designed, not plain text.
- **Filter bar:** wraps nicely on small screens; on phones it collapses into a "Filters"
  button that opens a sheet. Date range uses a proper date-range picker (shadcn `Calendar` in
  a `Popover`) instead of two native inputs.
- **Forms and switches:** shadcn `Switch`, `ToggleGroup` / `Tabs` for period and view
  switches, `Select` / `Combobox` for agent and team, `Dialog` / `Sheet` for edit drawers.
  The user permissions list becomes a clean grouped list with a three-state segmented
  control (Role default / Granted / Removed) and clear "from role" hints.
- **Charts:** shadcn charts everywhere, one palette, readable axes (h:mm, minutes or hours),
  tooltips with units, legends, and responsive sizes. Status colours match the badges.
- **Live floor:** looks good on a big TV screen and on a phone: tiles on top, alert strip
  with a clear sound toggle, agent cards on phones instead of a wide table.
- **No horizontal page scroll** at any width from 360 px to 1920 px.

## Also in this task

1. **Dev-only error** "Cannot read properties of null (reading 'useContext')" after Vite
   re-optimizes dependencies while the app is open: add the lazily loaded libraries
   (recharts, jspdf, jspdf-autotable and any other lazy page dependency) to
   `optimizeDeps.include` in `vite.config.ts` so Vite bundles them at start.
2. **"Time in status" unknown start:** when the API says the status started at the first
   reading after a gap (the backend will add a flag), show the time with a "+" (for example
   `38:01+`) and a tooltip "at least this long: the worker was not running before".
3. **Add user** button on Users (after the backend adds `POST /api/admin/users`): a dialog
   with email, full name, role, team, VICIdial user; on success show the temporary password
   ONCE with a copy button and the text "Give this to the person; they should change it".

## How to check your own work

Run the app and take screenshots with headless Chrome at 390 px, 768 px and 1440 px wide,
light and dark, for every page. Look at them before saying a step is done: no overflow, no
cut-off labels, aligned numbers, consistent spacing. Fix what you see. Do not paste
screenshots that contain real phone numbers or names; use the masked user or fake data.

## Steps (one summary per step, then continue)

1. Design tokens, app shell (collapsible sidebar, top bar, theme switch), shared components
   (stat card, data table, filter bar, page header, states).
2. Live floor, Calls (list, drawer, player), Agents, Agent page.
3. Reports (metrics, pauses, dispositions, results, time sheet, callbacks) with shadcn charts.
4. Admin (users with the new permission control and Add user, statuses, settings) and Sync
   health.
5. Dev error fix, final screenshot pass at three widths, light and dark.

## Done when

- `npm run typecheck`, `npm run lint -w @vici/web`, `npm test` and
  `npm run build -w @vici/web` pass.
- Every page looks consistent and modern at 390, 768 and 1440 px, in light and dark mode,
  with no horizontal page scroll.
- Give me a click list and before/after screenshots (masked data only).
