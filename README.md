# Street Vendor Sales Diary

Full-stack web application built for street vendors to record daily sales and expenses, track server-calculated net profit, and monitor weekly profit analytics.

**Author:** MUKAMA UYISENGA Lea / 223018803

## Architecture & Tech Stack
- **Frontend:** Next.js (App Router) with sidebar navigation layout
- **Backend:** Django REST / JSON API communicating with Supabase PostgREST
- **Database & Auth:** Supabase (PostgreSQL, Row-Level Security, and Authentication)

## Project Structure
- `backend/`: Django project (`config`, `api`) handling sales, expenses, profit summary, and weekly analytics endpoints (`/api/sales/`, `/api/expenses/`, `/api/analytics/weekly-profit/`)
- `frontend/`: Next.js client (`app/page.js`) providing the vendor dashboard, forms, tables, and weekly profit view
- `screenshots/`: Application UI screenshots documenting core workflows and CRUD operations

## Running Locally
1. **Backend (`backend/`)**
  - Configure `SUPABASE_URL` and `SUPABASE_KEY` in environment variables / `.env`.
  - Start Django server: `python manage.py runserver 8000`
2. **Frontend (`frontend/`)**
  - Set `NEXT_PUBLIC_API_BASE_URL` (e.g. `http://127.0.0.1:8000` locally or your deployed backend URL in production), along with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local`.
  - Run Next.js development or production server: `npm install` -> `npm run dev` (or `npm run build` / `npm start`).

## Deployment
- **Backend:** Deployed on a cloud Python hosting service (e.g., Render) with environment variables configured.
- **Frontend:** Deployed on Vercel with `NEXT_PUBLIC_API_BASE_URL` pointing to the live backend API.

## User Training
1. **Signing In & Navigation:** Open the application link on desktop or mobile, sign in with your vendor credentials, and use the left sidebar (`Overview`, `Record Sale`, `Record Expense`, `Sales List`, `Expenses List`, and `Weekly Profit`) to switch views.
2. **Recording a Daily Sale:** Go to **Record Sale** (or **Overview**), enter the `item_name`, `quantity`, `unit_price`, and `sale_date`, then click **Save Sale**. The server calculates the line total and updates your summary metrics.
3. **Recording an Expense:** Go to **Record Expense** (or **Overview**), enter the description/note (`note`), `amount`, and `spent_on` date, then click **Save Expense** to deduct expenses from sales on the server.
4. **Reviewing Profit & Weekly Analytics:** Check the top summary cards (`Total Sales`, `Total Expenses`, and `Net Profit`) or open **Weekly Profit** to review sales, expenses, and net profit over the selected 7-day period.
5. **Editing, Managing & Deleting Entries:** Open **Sales List** or **Expenses List** to review recorded transactions, refresh data (`↻ Refresh`), click **Edit** on a row to update its fields and save via **Update Sale** or **Update Expense** (or **Cancel** to discard changes), or remove an entry using **Delete** so server totals and net profit recalculate automatically.
