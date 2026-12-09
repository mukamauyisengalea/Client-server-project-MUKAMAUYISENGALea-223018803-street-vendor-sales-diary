"use client";

import React, { useCallback, useEffect, useState } from "react";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

const AUTH_STORAGE_KEY = "svsd_supabase_session_v1";

const todayStr = () => new Date().toISOString().slice(0, 10);

const formatRWF = (val) => {
  const num = Number(val || 0);
  return `${num.toLocaleString("en-US", { maximumFractionDigits: 2 })} RWF`;
};

const NAV_ITEMS = [
  { id: "overview", label: "Overview", icon: "🏠" },
  { id: "add-sale", label: "Record Sale", icon: "➕" },
  { id: "add-expense", label: "Record Expense", icon: "🧾" },
  { id: "sales", label: "Sales List", icon: "📈" },
  { id: "expenses", label: "Expenses List", icon: "📉" },
  { id: "weekly", label: "Weekly Profit", icon: "📊" },
];

export default function StreetVendorDashboardPage() {
  const [activeTab, setActiveTab] = useState("overview");

  // Auth / Vendor session state
  const [vendorEmail, setVendorEmail] = useState("leamukamauyisenga@gmail.com");
  const [vendorId, setVendorId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [authEmail, setAuthEmail] = useState("leamukamauyisenga@gmail.com");
  const [authPassword, setAuthPassword] = useState("");
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [authMode, setAuthMode] = useState("login");

  // Data state
  const [sales, setSales] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [summary, setSummary] = useState({ total_sales: 0, total_expenses: 0, profit: 0 });
  const [weeklyData, setWeeklyData] = useState(null);

  // Edit (Update) state
  const [editingSaleId, setEditingSaleId] = useState(null);
  const [editSaleItem, setEditSaleItem] = useState("");
  const [editSaleQty, setEditSaleQty] = useState("1");
  const [editSalePrice, setEditSalePrice] = useState("");
  const [editSaleDate, setEditSaleDate] = useState(todayStr());

  const [editingExpenseId, setEditingExpenseId] = useState(null);
  const [editExpenseNote, setEditExpenseNote] = useState("");
  const [editExpenseAmount, setEditExpenseAmount] = useState("");
  const [editExpenseDate, setEditExpenseDate] = useState(todayStr());

  // UI feedback states
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Sale form state (Create)
  const [itemName, setItemName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unitPrice, setUnitPrice] = useState("");
  const [saleDate, setSaleDate] = useState(todayStr());

  // Expense form state (Create)
  const [expenseNote, setExpenseNote] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState(todayStr());

  const buildAuthHeaders = useCallback(
    (tokenOverride) => {
      const tok = tokenOverride || accessToken;
      const headers = { "Content-Type": "application/json" };
      if (tok) {
        headers.Authorization = `Bearer ${tok}`;
      }
      return headers;
    },
    [accessToken]
  );

  const readSessionVendor = useCallback(() => {
    try {
      const saved = window.localStorage.getItem(AUTH_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.access_token && parsed?.user?.id) {
          setAccessToken(parsed.access_token);
          setVendorId(parsed.user.id);
          if (parsed.user.email) {
            setVendorEmail(parsed.user.email);
            setAuthEmail(parsed.user.email);
          }
          setIsLoggedIn(true);
          return { token: parsed.access_token, userId: parsed.user.id };
        }
      }

      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (!key) continue;
        const raw = window.localStorage.getItem(key);
        if (!raw || !raw.includes("access_token")) continue;
        const parsed = JSON.parse(raw);
        const tok =
          parsed?.access_token ||
          parsed?.currentSession?.access_token ||
          parsed?.session?.access_token;
        const user = parsed?.user || parsed?.currentSession?.user || parsed?.session?.user;
        if (tok && user?.id) {
          setAccessToken(tok);
          setVendorId(user.id);
          if (user.email) {
            setVendorEmail(user.email);
            setAuthEmail(user.email);
          }
          setIsLoggedIn(true);
          return { token: tok, userId: user.id };
        }
      }
    } catch {
      // Ignore storage parse errors
    }
    return { token: "", userId: "" };
  }, []);

  // READ
  const fetchAllData = useCallback(
    async (explicitVendorId, explicitToken) => {
      const activeToken = explicitToken !== undefined ? explicitToken : accessToken;
      if (!activeToken) {
        setErrorMsg("Authentication required: please sign in again to get a Bearer token.");
        return;
      }

      setLoading(true);
      setErrorMsg("");

      const activeUserId = explicitVendorId !== undefined ? explicitVendorId : vendorId;
      const userQuery = activeUserId ? `vendor_id=${encodeURIComponent(activeUserId)}` : "";

      const salesUrl = `${API_BASE}/api/sales/?sort_by=sale_date&order=desc${
        userQuery ? `&${userQuery}` : ""
      }`;
      const expUrl = `${API_BASE}/api/expenses/?sort_by=spent_on&order=desc${
        userQuery ? `&${userQuery}` : ""
      }`;
      const weeklyUrl = `${API_BASE}/api/analytics/weekly-profit/${
        userQuery ? `?${userQuery}` : ""
      }`;

      const headers = buildAuthHeaders(activeToken);

      try {
        const [salesRes, expRes, weeklyRes] = await Promise.all([
          fetch(salesUrl, { headers }),
          fetch(expUrl, { headers }),
          fetch(weeklyUrl, { headers }),
        ]);

        const salesJson = await salesRes.json().catch(() => ({}));
        const expJson = await expRes.json().catch(() => ({}));
        const weeklyJson = await weeklyRes.json().catch(() => ({}));

        if (!salesRes.ok) {
          throw new Error(
            typeof salesJson?.message === "string"
              ? salesJson.message
              : salesJson?.message?.message || `Failed to load sales (${salesRes.status})`
          );
        }
        if (!expRes.ok) {
          throw new Error(
            typeof expJson?.message === "string"
              ? expJson.message
              : expJson?.message?.message || `Failed to load expenses (${expRes.status})`
          );
        }

        const salesRows = Array.isArray(salesJson?.data) ? salesJson.data : [];
        const expRows = Array.isArray(expJson?.data) ? expJson.data : [];

        setSales(salesRows);
        setExpenses(expRows);

        if (salesJson?.summary) {
          setSummary(salesJson.summary);
        } else {
          const tSales = salesRows.reduce((acc, r) => {
            const q = Number(r.quantity ?? r.qty ?? 0);
            const p = Number(r.unit_price ?? r.price ?? 0);
            return acc + Number(r.total_amount ?? q * p);
          }, 0);
          const tExp = expRows.reduce((acc, r) => acc + Number(r.amount || 0), 0);
          setSummary({
            total_sales: tSales,
            total_expenses: tExp,
            profit: tSales - tExp,
          });
        }

        if (weeklyRes.ok && weeklyJson?.data) {
          setWeeklyData(weeklyJson.data);
        }
      } catch (err) {
        setErrorMsg(err?.message || "Unable to connect to the server.");
      } finally {
        setLoading(false);
      }
    },
    [accessToken, vendorId, buildAuthHeaders]
  );

  useEffect(() => {
    const { token, userId } = readSessionVendor();
    if (token && userId) {
      fetchAllData(userId, token);
    }
  }, [readSessionVendor, fetchAllData]);

  const handleLogout = () => {
    try {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
      const keysToRemove = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && (key.startsWith("sb-") || key.includes("supabase"))) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => window.localStorage.removeItem(k));
    } catch {
      // Ignore storage errors
    }
    setIsLoggedIn(false);
    setAccessToken("");
    setVendorId("");
    setAuthPassword("");
    setSales([]);
    setExpenses([]);
    setWeeklyData(null);
    setSummary({ total_sales: 0, total_expenses: 0, profit: 0 });
    setEditingSaleId(null);
    setEditingExpenseId(null);
    setSuccessMsg("");
    setErrorMsg("");
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (!authEmail.trim() || !authPassword.trim()) {
      setErrorMsg("Please enter both email and password.");
      return;
    }
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      setErrorMsg("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY.");
      return;
    }

    setSubmitting(true);
    try {
      const cleanEmail = authEmail.trim();
      const endpoint =
        authMode === "login"
          ? `${SUPABASE_URL}/auth/v1/token?grant_type=password`
          : `${SUPABASE_URL}/auth/v1/signup`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: cleanEmail,
          password: authPassword,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data?.msg || data?.error_description || data?.message || "Authentication failed."
        );
      }

      const token = data?.access_token || data?.session?.access_token || "";
      const user = data?.user || data?.session?.user || null;

      if (!token || !user?.id) {
        setSuccessMsg(
          "Account created! Check your email to confirm your account if email confirmation is enabled, then sign in."
        );
        return;
      }

      window.localStorage.setItem(
        AUTH_STORAGE_KEY,
        JSON.stringify({
          access_token: token,
          refresh_token: data?.refresh_token || "",
          user,
        })
      );

      setAccessToken(token);
      setVendorId(user.id);
      setVendorEmail(user.email || cleanEmail);
      setAuthPassword("");
      setIsLoggedIn(true);
      setSuccessMsg(
        authMode === "login" ? "Signed in successfully." : "Account created & signed in."
      );
      await fetchAllData(user.id, token);
    } catch (err) {
      setErrorMsg(err?.message || "Unable to authenticate with Supabase.");
    } finally {
      setSubmitting(false);
    }
  };

  // CREATE SALE
  const handleCreateSale = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (!itemName.trim()) {
      setErrorMsg("Please enter an item name.");
      return;
    }
    const qtyNum = Number(quantity);
    const priceNum = Number(unitPrice);
    if (Number.isNaN(qtyNum) || qtyNum <= 0) {
      setErrorMsg("Please enter a valid numeric quantity greater than 0.");
      return;
    }
    if (Number.isNaN(priceNum) || priceNum <= 0) {
      setErrorMsg("Please enter a valid numeric unit price greater than 0.");
      return;
    }

    setSubmitting(true);
    try {
      const cleanItem = itemName.trim();
      const qtyInt = Math.trunc(qtyNum);
      const totalAmt = Number((qtyInt * priceNum).toFixed(2));

      const payload = {
        item_name: cleanItem,
        quantity: qtyInt,
        unit_price: priceNum,
        total_amount: totalAmt,
        sale_date: saleDate || todayStr(),
      };

      const res = await fetch(`${API_BASE}/api/sales/`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        const msg =
          typeof json?.message === "string"
            ? json.message
            : json?.message?.message || "Invalid sale input. Check your fields.";
        throw new Error(msg);
      }

      setItemName("");
      setQuantity("1");
      setUnitPrice("");
      setSaleDate(todayStr());
      setSuccessMsg("Sale created and server profit updated!");
      await fetchAllData(vendorId, accessToken);
      setActiveTab("sales");
    } catch (err) {
      setErrorMsg(err?.message || "Failed to save sale.");
    } finally {
      setSubmitting(false);
    }
  };

  // START EDIT SALE
  const startEditSale = (row) => {
    setErrorMsg("");
    setSuccessMsg("");
    setEditingSaleId(row.id);
    setEditSaleItem(row.item_name ?? row.item ?? "");
    const qVal = row.quantity ?? row.qty ?? "1";
    const pVal = row.unit_price ?? row.price ?? "";
    setEditSaleQty(String(qVal));
    setEditSalePrice(pVal !== "" ? String(pVal) : "");
    setEditSaleDate(String(row.sale_date || todayStr()).slice(0, 10));
  };

  // UPDATE SALE
  const handleUpdateSale = async (e) => {
    e.preventDefault();
    if (!editingSaleId) return;
    setErrorMsg("");
    setSuccessMsg("");

    if (!editSaleItem.trim()) {
      setErrorMsg("Please enter an item name.");
      return;
    }
    const qtyNum = Number(editSaleQty);
    const priceNum = Number(editSalePrice);
    if (Number.isNaN(qtyNum) || qtyNum <= 0) {
      setErrorMsg("Please enter a valid numeric quantity greater than 0.");
      return;
    }
    if (Number.isNaN(priceNum) || priceNum <= 0) {
      setErrorMsg("Please enter a valid numeric unit price greater than 0.");
      return;
    }

    setSubmitting(true);
    try {
      const cleanItem = editSaleItem.trim();
      const qtyInt = Math.trunc(qtyNum);
      const totalAmt = Number((qtyInt * priceNum).toFixed(2));

      const payload = {
        item_name: cleanItem,
        quantity: qtyInt,
        unit_price: priceNum,
        total_amount: totalAmt,
        sale_date: editSaleDate || todayStr(),
      };

      const res = await fetch(`${API_BASE}/api/sales/${encodeURIComponent(editingSaleId)}/`, {
        method: "PATCH",
        headers: buildAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        const msg =
          typeof json?.message === "string"
            ? json.message
            : json?.message?.message || "Failed to update sale.";
        throw new Error(msg);
      }

      setEditingSaleId(null);
      setSuccessMsg("Sale updated and server profit recalculated!");
      await fetchAllData(vendorId, accessToken);
    } catch (err) {
      setErrorMsg(err?.message || "Error updating sale.");
    } finally {
      setSubmitting(false);
    }
  };

  // DELETE SALE
  const handleDeleteSale = async (id) => {
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/sales/${encodeURIComponent(id)}/`, {
        method: "DELETE",
        headers: buildAuthHeaders(),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.message || "Failed to delete sale.");
      }
      if (editingSaleId === id) setEditingSaleId(null);
      setSuccessMsg("Sale deleted.");
      await fetchAllData(vendorId, accessToken);
    } catch (err) {
      setErrorMsg(err?.message || "Error deleting sale.");
    }
  };

  // CREATE EXPENSE
  const handleCreateExpense = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (!expenseNote.trim()) {
      setErrorMsg("Please enter an expense description / note.");
      return;
    }
    const amtNum = Number(expenseAmount);
    if (Number.isNaN(amtNum) || amtNum < 0) {
      setErrorMsg("Please enter a valid numeric amount (0 or greater).");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        note: expenseNote.trim(),
        amount: amtNum,
        spent_on: expenseDate || todayStr(),
      };

      const res = await fetch(`${API_BASE}/api/expenses/`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        const msg =
          typeof json?.message === "string"
            ? json.message
            : json?.message?.message || "Invalid expense input. Check your fields.";
        throw new Error(msg);
      }

      setExpenseNote("");
      setExpenseAmount("");
      setExpenseDate(todayStr());
      setSuccessMsg("Expense created and server profit updated!");
      await fetchAllData(vendorId, accessToken);
      setActiveTab("expenses");
    } catch (err) {
      setErrorMsg(err?.message || "Failed to save expense.");
    } finally {
      setSubmitting(false);
    }
  };

  // START EDIT EXPENSE
  const startEditExpense = (row) => {
    setErrorMsg("");
    setSuccessMsg("");
    setEditingExpenseId(row.id);
    setEditExpenseNote(row.note || "");
    setEditExpenseAmount(String(row.amount ?? ""));
    setEditExpenseDate(String(row.spent_on || todayStr()).slice(0, 10));
  };

  // UPDATE EXPENSE
  const handleUpdateExpense = async (e) => {
    e.preventDefault();
    if (!editingExpenseId) return;
    setErrorMsg("");
    setSuccessMsg("");

    if (!editExpenseNote.trim()) {
      setErrorMsg("Please enter an expense description / note.");
      return;
    }
    const amtNum = Number(editExpenseAmount);
    if (Number.isNaN(amtNum) || amtNum < 0) {
      setErrorMsg("Please enter a valid numeric amount (0 or greater).");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        note: editExpenseNote.trim(),
        amount: amtNum,
        spent_on: editExpenseDate || todayStr(),
      };

      const res = await fetch(`${API_BASE}/api/expenses/${encodeURIComponent(editingExpenseId)}/`, {
        method: "PATCH",
        headers: buildAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        const msg =
          typeof json?.message === "string"
            ? json.message
            : json?.message?.message || "Failed to update expense.";
        throw new Error(msg);
      }

      setEditingExpenseId(null);
      setSuccessMsg("Expense updated and server profit recalculated!");
      await fetchAllData(vendorId, accessToken);
    } catch (err) {
      setErrorMsg(err?.message || "Error updating expense.");
    } finally {
      setSubmitting(false);
    }
  };

  // DELETE EXPENSE
  const handleDeleteExpense = async (id) => {
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/expenses/${encodeURIComponent(id)}/`, {
        method: "DELETE",
        headers: buildAuthHeaders(),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.message || "Failed to delete expense.");
      }
      if (editingExpenseId === id) setEditingExpenseId(null);
      setSuccessMsg("Expense deleted.");
      await fetchAllData(vendorId, accessToken);
    } catch (err) {
      setErrorMsg(err?.message || "Error deleting expense.");
    }
  };

  if (!isLoggedIn) {
    return (
      <div style={styles.authWrapper}>
        <div style={styles.authCard}>
          <h1 style={{ margin: "0 0 4px", color: "#0f766e", fontSize: 24 }}>
            Street Vendor Sales Diary
          </h1>
          <p style={{ margin: "0 0 18px", color: "#475569", fontSize: 13, fontWeight: 500 }}>
            MUKAMA UYISENGA Lea/ 223018803
          </p>
          {errorMsg && <div style={styles.alertError}>{errorMsg}</div>}
          {successMsg && <div style={styles.alertSuccess}>{successMsg}</div>}
          <form onSubmit={handleAuthSubmit}>
            <label style={styles.label}>Email</label>
            <input
              type="email"
              value={authEmail}
              onChange={(e) => setAuthEmail(e.target.value)}
              placeholder="vendor@example.com"
              style={styles.input}
            />
            <label style={styles.label}>Password</label>
            <input
              type="password"
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
              placeholder="••••••••"
              style={styles.input}
            />
            <button type="submit" disabled={submitting} style={styles.primaryBtnFull}>
              {submitting
                ? "Please wait..."
                : authMode === "login"
                  ? "Sign In"
                  : "Create Account & Sign In"}
            </button>
          </form>
          <button
            type="button"
            onClick={() => {
              setErrorMsg("");
              setSuccessMsg("");
              setAuthMode(authMode === "login" ? "signup" : "login");
            }}
            style={styles.linkBtn}
          >
            {authMode === "login" ? "Need an account? Sign up" : "Already have an account? Sign in"}
          </button>
        </div>
      </div>
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  return (
    <div style={styles.shell}>
      {/* Top Bar */}
      <header style={styles.topBar}>
        <div style={styles.brandGroup}>
          <span style={styles.brandIcon}>📒</span>
          <span style={styles.brandTitle}>Street Vendor Sales Diary</span>
        </div>
        <div style={styles.topBarRight}>
          <span style={styles.vendorBadge}>Vendor: {vendorEmail}</span>
          <button type="button" onClick={handleLogout} style={styles.logoutBtn}>
            Logout ↪
          </button>
        </div>
      </header>

      {/* Body with Sidebar + Main Content */}
      <div style={styles.bodyRow}>
        {/* Left Sidebar */}
        <aside style={styles.sidebar}>
          <div style={styles.sidebarHeader}>VENDOR MENU</div>
          <nav style={styles.navList}>
            {NAV_ITEMS.map((item) => {
              const active = item.id === activeTab;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setErrorMsg("");
                    setSuccessMsg("");
                    setActiveTab(item.id);
                  }}
                  style={{
                    ...styles.navItem,
                    ...(active ? styles.navItemActive : {}),
                  }}
                >
                  <span style={{ marginRight: 10 }}>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Content Area */}
        <main style={styles.mainContent}>
          <div style={styles.pageHeaderRow}>
            <div>
              <h1 style={styles.pageTitle}>{currentNav.label}</h1>
              <p style={styles.pageSubtitle}>
                Server-calculated totals &amp; vendor-isolated daily diary
              </p>
            </div>
            <button
              type="button"
              onClick={() => fetchAllData(vendorId, accessToken)}
              style={styles.refreshBtn}
            >
              ↻ Refresh
            </button>
          </div>

          {/* Summary KPI Cards */}
          <div style={styles.kpiGrid}>
            <div style={styles.kpiCard}>
              <div style={styles.kpiLabel}>Total Sales (RWF)</div>
              <div style={{ ...styles.kpiValue, color: "#0f172a" }}>
                {formatRWF(summary.total_sales)}
              </div>
            </div>
            <div style={styles.kpiCard}>
              <div style={styles.kpiLabel}>Total Expenses (RWF)</div>
              <div style={{ ...styles.kpiValue, color: "#0f172a" }}>
                {formatRWF(summary.total_expenses)}
              </div>
            </div>
            <div style={styles.kpiCard}>
              <div style={styles.kpiLabel}>Net Profit (RWF)</div>
              <div
                style={{
                  ...styles.kpiValue,
                  color: Number(summary.profit) >= 0 ? "#0f766e" : "#dc2626",
                }}
              >
                {formatRWF(summary.profit)}
              </div>
            </div>
          </div>

          {errorMsg && <div style={styles.alertError}>{errorMsg}</div>}
          {successMsg && <div style={styles.alertSuccess}>{successMsg}</div>}
          {loading && <div style={styles.infoBanner}>Loading records from server...</div>}

          {/* TAB 1: OVERVIEW */}
          {activeTab === "overview" && (
            <div style={styles.twoColGrid}>
              <div style={styles.card}>
                <h2 style={styles.cardTitle}>Record a Sale</h2>
                <form onSubmit={handleCreateSale}>
                  <label style={styles.label}>Item name (item_name)</label>
                  <input
                    type="text"
                    placeholder="e.g. Mandazi"
                    value={itemName}
                    onChange={(e) => setItemName(e.target.value)}
                    style={styles.input}
                  />
                  <label style={styles.label}>Quantity (quantity)</label>
                  <input
                    type="text"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    style={styles.input}
                  />
                  <label style={styles.label}>Unit price (unit_price - RWF)</label>
                  <input
                    type="text"
                    placeholder="e.g. 500"
                    value={unitPrice}
                    onChange={(e) => setUnitPrice(e.target.value)}
                    style={styles.input}
                  />
                  <label style={styles.label}>Date (sale_date)</label>
                  <input
                    type="date"
                    value={saleDate}
                    onChange={(e) => setSaleDate(e.target.value)}
                    style={styles.input}
                  />
                  <button type="submit" disabled={submitting} style={styles.primaryBtnFull}>
                    {submitting ? "Saving..." : "Save Sale"}
                  </button>
                </form>
              </div>

              <div style={styles.card}>
                <h2 style={styles.cardTitle}>Record an Expense</h2>
                <form onSubmit={handleCreateExpense}>
                  <label style={styles.label}>Description / Note (note)</label>
                  <input
                    type="text"
                    placeholder="e.g. Transport"
                    value={expenseNote}
                    onChange={(e) => setExpenseNote(e.target.value)}
                    style={styles.input}
                  />
                  <label style={styles.label}>Amount (amount - RWF)</label>
                  <input
                    type="text"
                    placeholder="e.g. 1500"
                    value={expenseAmount}
                    onChange={(e) => setExpenseAmount(e.target.value)}
                    style={styles.input}
                  />
                  <label style={styles.label}>Date (spent_on)</label>
                  <input
                    type="date"
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    style={styles.input}
                  />
                  <button type="submit" disabled={submitting} style={styles.primaryBtnFull}>
                    {submitting ? "Saving..." : "Save Expense"}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* TAB 2: RECORD SALE */}
          {activeTab === "add-sale" && (
            <div style={styles.card}>
              <h2 style={styles.cardTitle}>Record a New Sale</h2>
              <form onSubmit={handleCreateSale} style={{ maxWidth: 520 }}>
                <label style={styles.label}>Item name (item_name)</label>
                <input
                  type="text"
                  placeholder="e.g. Mandazi"
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  style={styles.input}
                />
                <label style={styles.label}>Quantity (quantity)</label>
                <input
                  type="text"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  style={styles.input}
                />
                <label style={styles.label}>Unit price (unit_price - RWF)</label>
                <input
                  type="text"
                  placeholder="e.g. 500"
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value)}
                  style={styles.input}
                />
                <label style={styles.label}>Date (sale_date)</label>
                <input
                  type="date"
                  value={saleDate}
                  onChange={(e) => setSaleDate(e.target.value)}
                  style={styles.input}
                />
                <button type="submit" disabled={submitting} style={styles.primaryBtn}>
                  {submitting ? "Saving..." : "Save Sale"}
                </button>
              </form>
            </div>
          )}

          {/* TAB 3: RECORD EXPENSE */}
          {activeTab === "add-expense" && (
            <div style={styles.card}>
              <h2 style={styles.cardTitle}>Record a New Expense</h2>
              <form onSubmit={handleCreateExpense} style={{ maxWidth: 520 }}>
                <label style={styles.label}>Description / Note (note)</label>
                <input
                  type="text"
                  placeholder="e.g. Transport"
                  value={expenseNote}
                  onChange={(e) => setExpenseNote(e.target.value)}
                  style={styles.input}
                />
                <label style={styles.label}>Amount (amount - RWF)</label>
                <input
                  type="text"
                  placeholder="e.g. 1500"
                  value={expenseAmount}
                  onChange={(e) => setExpenseAmount(e.target.value)}
                  style={styles.input}
                />
                <label style={styles.label}>Date (spent_on)</label>
                <input
                  type="date"
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  style={styles.input}
                />
                <button type="submit" disabled={submitting} style={styles.primaryBtn}>
                  {submitting ? "Saving..." : "Save Expense"}
                </button>
              </form>
            </div>
          )}

          {/* TAB 4: SALES LIST */}
          {activeTab === "sales" && (
            <div style={styles.card}>
              <div style={styles.cardHeaderRow}>
                <h2 style={styles.cardTitle}>Sales List</h2>
                <button
                  type="button"
                  onClick={() => setActiveTab("add-sale")}
                  style={styles.smallPrimaryBtn}
                >
                  + Add Sale
                </button>
              </div>

              {editingSaleId && (
                <form onSubmit={handleUpdateSale} style={styles.editBox}>
                  <h3 style={{ margin: "0 0 12px", fontSize: 16, color: "#0f172a" }}>
                    Edit Sale
                  </h3>
                  <div style={styles.editGrid}>
                    <div>
                      <label style={styles.label}>Item name</label>
                      <input
                        type="text"
                        value={editSaleItem}
                        onChange={(e) => setEditSaleItem(e.target.value)}
                        style={styles.input}
                      />
                    </div>
                    <div>
                      <label style={styles.label}>Quantity</label>
                      <input
                        type="text"
                        value={editSaleQty}
                        onChange={(e) => setEditSaleQty(e.target.value)}
                        style={styles.input}
                      />
                    </div>
                    <div>
                      <label style={styles.label}>Unit price (RWF)</label>
                      <input
                        type="text"
                        value={editSalePrice}
                        onChange={(e) => setEditSalePrice(e.target.value)}
                        style={styles.input}
                      />
                    </div>
                    <div>
                      <label style={styles.label}>Date</label>
                      <input
                        type="date"
                        value={editSaleDate}
                        onChange={(e) => setEditSaleDate(e.target.value)}
                        style={styles.input}
                      />
                    </div>
                  </div>
                  <div style={styles.actionRow}>
                    <button type="submit" disabled={submitting} style={styles.smallPrimaryBtn}>
                      {submitting ? "Updating..." : "Update Sale"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingSaleId(null)}
                      style={styles.cancelBtn}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {!loading && sales.length === 0 ? (
                <p style={styles.emptyText}>No sales recorded yet.</p>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={styles.table}>
                    <thead>
                      <tr>
                        <th style={styles.th}>ITEM</th>
                        <th style={styles.th}>QTY</th>
                        <th style={styles.th}>TOTAL</th>
                        <th style={styles.th}>DATE</th>
                        <th style={styles.th}>ACTION</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sales.map((row) => {
                        const itemLabel = row.item_name ?? row.item ?? "";
                        const qtyVal = Number(row.quantity ?? row.qty ?? 0);
                        const priceVal = Number(row.unit_price ?? row.price ?? 0);
                        const total = Number(row.total_amount ?? qtyVal * priceVal);
                        return (
                          <tr key={row.id} style={styles.tr}>
                            <td style={styles.td}>{itemLabel}</td>
                            <td style={styles.td}>{qtyVal}</td>
                            <td style={styles.td}>{total.toLocaleString("en-US")}</td>
                            <td style={styles.td}>{String(row.sale_date || "").slice(0, 10)}</td>
                            <td style={styles.td}>
                              <div style={styles.actionRow}>
                                <button
                                  type="button"
                                  onClick={() => startEditSale(row)}
                                  style={styles.editBtn}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSale(row.id)}
                                  style={styles.deleteBtn}
                                >
                                  Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 5: EXPENSES LIST */}
          {activeTab === "expenses" && (
            <div style={styles.card}>
              <div style={styles.cardHeaderRow}>
                <h2 style={styles.cardTitle}>Expenses List</h2>
                <button
                  type="button"
                  onClick={() => setActiveTab("add-expense")}
                  style={styles.smallPrimaryBtn}
                >
                  + Add Expense
                </button>
              </div>

              {editingExpenseId && (
                <form onSubmit={handleUpdateExpense} style={styles.editBox}>
                  <h3 style={{ margin: "0 0 12px", fontSize: 16, color: "#0f172a" }}>
                    Edit Expense
                  </h3>
                  <div style={styles.editGrid}>
                    <div>
                      <label style={styles.label}>Description / Note</label>
                      <input
                        type="text"
                        value={editExpenseNote}
                        onChange={(e) => setEditExpenseNote(e.target.value)}
                        style={styles.input}
                      />
                    </div>
                    <div>
                      <label style={styles.label}>Amount (RWF)</label>
                      <input
                        type="text"
                        value={editExpenseAmount}
                        onChange={(e) => setEditExpenseAmount(e.target.value)}
                        style={styles.input}
                      />
                    </div>
                    <div>
                      <label style={styles.label}>Date</label>
                      <input
                        type="date"
                        value={editExpenseDate}
                        onChange={(e) => setEditExpenseDate(e.target.value)}
                        style={styles.input}
                      />
                    </div>
                  </div>
                  <div style={styles.actionRow}>
                    <button type="submit" disabled={submitting} style={styles.smallPrimaryBtn}>
                      {submitting ? "Updating..." : "Update Expense"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingExpenseId(null)}
                      style={styles.cancelBtn}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {!loading && expenses.length === 0 ? (
                <p style={styles.emptyText}>No expenses recorded yet.</p>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={styles.table}>
                    <thead>
                      <tr>
                        <th style={styles.th}>NOTE</th>
                        <th style={styles.th}>AMOUNT</th>
                        <th style={styles.th}>DATE</th>
                        <th style={styles.th}>ACTION</th>
                      </tr>
                    </thead>
                    <tbody>
                      {expenses.map((row) => (
                        <tr key={row.id} style={styles.tr}>
                          <td style={styles.td}>{row.note}</td>
                          <td style={styles.td}>
                            {Number(row.amount || 0).toLocaleString("en-US")}
                          </td>
                          <td style={styles.td}>{String(row.spent_on || "").slice(0, 10)}</td>
                          <td style={styles.td}>
                            <div style={styles.actionRow}>
                              <button
                                type="button"
                                onClick={() => startEditExpense(row)}
                                style={styles.editBtn}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteExpense(row.id)}
                                style={styles.deleteBtn}
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: WEEKLY PROFIT */}
          {activeTab === "weekly" && (
            <div style={styles.card}>
              <h2 style={styles.cardTitle}>Weekly Profit Analytics</h2>
              {!weeklyData ? (
                <p style={styles.emptyText}>No weekly analytics data available yet.</p>
              ) : (
                <>
                  <p style={{ color: "#475569", marginTop: 0 }}>
                    Period: <strong>{weeklyData.week_start}</strong> to{" "}
                    <strong>{weeklyData.week_end}</strong>
                  </p>
                  <div style={styles.kpiGrid}>
                    <div style={styles.subStatBox}>
                      <div style={styles.kpiLabel}>Weekly Sales</div>
                      <div style={styles.subStatNum}>{formatRWF(weeklyData.weekly_sales)}</div>
                    </div>
                    <div style={styles.subStatBox}>
                      <div style={styles.kpiLabel}>Weekly Expenses</div>
                      <div style={styles.subStatNum}>{formatRWF(weeklyData.weekly_expenses)}</div>
                    </div>
                    <div style={styles.subStatBox}>
                      <div style={styles.kpiLabel}>Weekly Net Profit</div>
                      <div style={{ ...styles.subStatNum, color: "#0f766e" }}>
                        {formatRWF(weeklyData.weekly_profit)}
                      </div>
                    </div>
                  </div>
                  <div style={{ overflowX: "auto", marginTop: 16 }}>
                    <table style={styles.table}>
                      <thead>
                        <tr>
                          <th style={styles.th}>DATE</th>
                          <th style={styles.th}>SALES</th>
                          <th style={styles.th}>EXPENSES</th>
                          <th style={styles.th}>PROFIT</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(weeklyData.daily_breakdown || []).map((d) => (
                          <tr key={d.date} style={styles.tr}>
                            <td style={styles.td}>{d.date}</td>
                            <td style={styles.td}>{Number(d.sales || 0).toLocaleString("en-US")}</td>
                            <td style={styles.td}>
                              {Number(d.expenses || 0).toLocaleString("en-US")}
                            </td>
                            <td style={styles.td}>{Number(d.profit || 0).toLocaleString("en-US")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

const styles = {
  shell: {
    minHeight: "100vh",
    backgroundColor: "#f1f5f9",
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
  },
  topBar: {
    height: 58,
    backgroundColor: "#0f766e",
    color: "#ffffff",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "0 20px",
    boxShadow: "0 1px 4px rgba(0,0,0,0.12)",
  },
  brandGroup: {
    display: "flex",
    alignItems: "center",
    gap: 10,
  },
  brandIcon: { fontSize: 20 },
  brandTitle: { fontWeight: 700, fontSize: 17 },
  topBarRight: {
    display: "flex",
    alignItems: "center",
    gap: 12,
  },
  vendorBadge: {
    fontSize: 13,
    backgroundColor: "rgba(255,255,255,0.16)",
    padding: "5px 10px",
    borderRadius: 6,
  },
  logoutBtn: {
    backgroundColor: "#fee2e2",
    color: "#b91c1c",
    border: "none",
    borderRadius: 6,
    padding: "6px 12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  bodyRow: {
    display: "flex",
    minHeight: "calc(100vh - 58px)",
  },
  sidebar: {
    width: 235,
    backgroundColor: "#1e293b",
    color: "#e2e8f0",
    padding: "18px 12px",
    flexShrink: 0,
  },
  sidebarHeader: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.08em",
    color: "#94a3b8",
    padding: "0 10px 10px",
  },
  navList: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
  },
  navItem: {
    display: "flex",
    alignItems: "center",
    width: "100%",
    textAlign: "left",
    padding: "10px 12px",
    borderRadius: 8,
    border: "none",
    backgroundColor: "transparent",
    color: "#cbd5e1",
    fontSize: 14,
    fontWeight: 500,
    cursor: "pointer",
  },
  navItemActive: {
    backgroundColor: "#0f766e",
    color: "#ffffff",
    fontWeight: 600,
  },
  mainContent: {
    flex: 1,
    padding: 24,
    maxWidth: 1200,
  },
  pageHeaderRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
  },
  pageTitle: { margin: 0, fontSize: 24, color: "#0f172a" },
  pageSubtitle: { margin: "4px 0 0", fontSize: 13, color: "#64748b" },
  refreshBtn: {
    backgroundColor: "#ffffff",
    color: "#0f172a",
    border: "1px solid #cbd5e1",
    borderRadius: 8,
    padding: "8px 14px",
    fontWeight: 600,
    cursor: "pointer",
  },
  kpiGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
    gap: 16,
    marginBottom: 20,
  },
  kpiCard: {
    backgroundColor: "#ffffff",
    borderRadius: 12,
    padding: 18,
    boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
    border: "1px solid #e2e8f0",
  },
  kpiLabel: { fontSize: 12, fontWeight: 600, color: "#64748b", marginBottom: 6 },
  kpiValue: { fontSize: 24, fontWeight: 700 },
  twoColGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
    gap: 18,
  },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 12,
    padding: 20,
    boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
    border: "1px solid #e2e8f0",
  },
  cardTitle: { margin: "0 0 14px", fontSize: 18, color: "#0f172a" },
  cardHeaderRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  label: {
    display: "block",
    fontSize: 13,
    fontWeight: 600,
    color: "#334155",
    marginBottom: 5,
  },
  input: {
    width: "100%",
    boxSizing: "border-box",
    padding: "9px 12px",
    borderRadius: 8,
    border: "1px solid #cbd5e1",
    fontSize: 14,
    marginBottom: 14,
    backgroundColor: "#ffffff",
    color: "#0f172a",
  },
  primaryBtnFull: {
    width: "100%",
    backgroundColor: "#0f766e",
    color: "#ffffff",
    border: "none",
    borderRadius: 8,
    padding: "10px 16px",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
  },
  primaryBtn: {
    backgroundColor: "#0f766e",
    color: "#ffffff",
    border: "none",
    borderRadius: 8,
    padding: "10px 18px",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
  },
  smallPrimaryBtn: {
    backgroundColor: "#0f766e",
    color: "#ffffff",
    border: "none",
    borderRadius: 8,
    padding: "7px 14px",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
  },
  editBox: {
    backgroundColor: "#f8fafc",
    border: "1px solid #cbd5e1",
    borderRadius: 10,
    padding: 16,
    marginBottom: 16,
  },
  editGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
    gap: 12,
  },
  actionRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
  },
  editBtn: {
    backgroundColor: "#e0f2fe",
    color: "#0369a1",
    border: "none",
    borderRadius: 6,
    padding: "5px 10px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
  },
  cancelBtn: {
    backgroundColor: "#e2e8f0",
    color: "#334155",
    border: "none",
    borderRadius: 8,
    padding: "7px 14px",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
  },
  deleteBtn: {
    backgroundColor: "#fee2e2",
    color: "#b91c1c",
    border: "none",
    borderRadius: 6,
    padding: "5px 10px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: 14,
  },
  th: {
    textAlign: "left",
    padding: "10px 12px",
    borderBottom: "1px solid #e2e8f0",
    color: "#64748b",
    fontSize: 12,
    fontWeight: 700,
  },
  tr: {
    borderBottom: "1px solid #f1f5f9",
  },
  td: {
    padding: "10px 12px",
    color: "#1e293b",
  },
  emptyText: { color: "#64748b", fontSize: 14, margin: "8px 0 0" },
  alertError: {
    backgroundColor: "#fef2f2",
    color: "#b91c1c",
    border: "1px solid #fecaca",
    borderRadius: 8,
    padding: "10px 14px",
    marginBottom: 14,
    fontSize: 13,
    fontWeight: 500,
  },
  alertSuccess: {
    backgroundColor: "#f0fdf4",
    color: "#15803d",
    border: "1px solid #bbf7d0",
    borderRadius: 8,
    padding: "10px 14px",
    marginBottom: 14,
    fontSize: 13,
    fontWeight: 500,
  },
  infoBanner: {
    backgroundColor: "#eff6ff",
    color: "#1d4ed8",
    border: "1px solid #bfdbfe",
    borderRadius: 8,
    padding: "8px 14px",
    marginBottom: 14,
    fontSize: 13,
  },
  subStatBox: {
    backgroundColor: "#f8fafc",
    border: "1px solid #e2e8f0",
    borderRadius: 10,
    padding: 14,
  },
  subStatNum: {
    fontSize: 20,
    fontWeight: 700,
    color: "#0f172a",
    marginTop: 4,
  },
  authWrapper: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f1f5f9",
    padding: 16,
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
  },
  authCard: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: "#ffffff",
    borderRadius: 12,
    padding: 24,
    boxShadow: "0 4px 14px rgba(0,0,0,0.08)",
    border: "1px solid #e2e8f0",
  },
  linkBtn: {
    marginTop: 12,
    width: "100%",
    background: "none",
    border: "none",
    color: "#0f766e",
    fontWeight: 600,
    fontSize: 13,
    cursor: "pointer",
  },
};