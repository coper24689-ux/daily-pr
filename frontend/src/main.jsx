import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import axios from "axios";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import "./styles.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:4000/api").replace(
  /\/$/,
  ""
);
const http = axios.create({ baseURL: API });

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
};

const blank = (product) => ({
  product,
  opening: 0,
  production: 0,
  returns: 0,
  dispatch: 0,
});

const closing = (r) =>
  Number(r.opening || 0) +
  Number(r.production || 0) +
  Number(r.returns || 0) -
  Number(r.dispatch || 0);

const fmt = (n) => Number(n || 0).toLocaleString();

const category = (p) =>
  p.startsWith("City ")
    ? "CITY PAVER"
    : p.startsWith("Uni ")
      ? "UNI PAVER"
      : p.startsWith("Sq Tile")
        ? "SQ. TILE"
        : /^(Quadra|Quadro)/.test(p)
          ? "QUADRO PAVER"
          : /^(I-Section|Cobal)/.test(p)
            ? "I SECTION"
            : "BLOCKS & OTHERS";

const sum = (rows) =>
  rows.reduce(
    (a, r) => ({
      opening: a.opening + +r.opening,
      production: a.production + +r.production,
      returns: a.returns + +r.returns,
      dispatch: a.dispatch + +r.dispatch,
      closing: a.closing + closing(r),
    }),
    { opening: 0, production: 0, returns: 0, dispatch: 0, closing: 0 }
  );

function pdfReport(date, report, all = false) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const reports = all ? report : [report];

  reports.forEach((r, i) => {
    if (i) doc.addPage();

    doc.setFontSize(18);
    doc.setTextColor(31, 58, 104);
    doc.text("Daily Production Report (DPR)", 14, 15);

    doc.setFontSize(10);
    doc.setTextColor(70, 85, 105);
    doc.text("Report date: " + r.date, 14, 22);
    doc.text(
      "Created by: " + (r.owner?.username || r.ownerName || "Unknown"),
      14,
      28
    );
    doc.text("Status: " + r.status, 14, 34);

    const bodyRows = (r.rows || []).map((x) => [
      x.product,
      fmt(x.opening),
      fmt(x.production),
      fmt(x.returns),
      fmt(x.dispatch),
      fmt(closing(x)),
    ]);

    const t = sum(r.rows || []);
    bodyRows.push([
      "GRAND TOTAL",
      fmt(t.opening),
      fmt(t.production),
      fmt(t.returns),
      fmt(t.dispatch),
      fmt(t.closing),
    ]);

    autoTable(doc, {
      startY: 40,
      head: [
        ["Product", "Opening", "Production", "Returns", "Dispatch", "Closing"],
      ],
      body: bodyRows,
      theme: "grid",
      styles: { fontSize: 7, cellPadding: 2 },
      headStyles: { fillColor: [31, 58, 104], textColor: 255 },
      columnStyles: { 0: { cellWidth: 100 } },
      margin: { left: 10, right: 10 },
    });
  });

  doc.save(all ? "DPR-All-Saved-Dates.pdf" : `DPR-${date}.pdf`);
}

/* ---------- Full-page loader (auth + date load) ---------- */
function PageLoader({ text = "Loading…" }) {
  return (
    <div className="page-loader">
      <div className="page-loader-inner">
        <div className="spinner" aria-hidden="true" />
        <p>{text}</p>
      </div>
    </div>
  );
}

/* ---------- Modal primitives ---------- */
function Modal({ open, title, children, onClose }) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn icon" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  danger,
  onConfirm,
  onClose,
}) {
  return (
    <Modal open={open} title={title} onClose={onClose}>
      <p>{message}</p>
      <div className="actions">
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className={danger ? "danger" : "primary"} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

function EditRowModal({ open, row, onSave, onClose }) {
  const [values, setValues] = useState({
    opening: 0,
    production: 0,
    returns: 0,
    dispatch: 0,
  });

  useEffect(() => {
    if (row) {
      setValues({
        opening: row.opening,
        production: row.production,
        returns: row.returns,
        dispatch: row.dispatch,
      });
    }
  }, [row]);

  if (!open || !row) return null;

  const set = (k, v) => setValues((s) => ({ ...s, [k]: v }));

  return (
    <Modal open={open} title={`Correct: ${row.product}`} onClose={onClose}>
      <div className="grid">
        {[
          ["opening", "Opening stock"],
          ["production", "Production"],
          ["returns", "Returns"],
          ["dispatch", "Dispatch"],
        ].map(([k, l]) => (
          <div className="field" key={k}>
            <label>{l}</label>
            <input
              type="number"
              min="0"
              step="1"
              value={values[k]}
              onChange={(e) => set(k, e.target.value)}
            />
          </div>
        ))}
      </div>
      <p className="muted small">
        Closing will be recomputed automatically: Opening + Production + Returns
        − Dispatch.
      </p>
      <div className="actions">
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="primary" onClick={() => onSave(values)}>
          Save corrections
        </button>
      </div>
    </Modal>
  );
}

/* ---------- App ---------- */
function App() {
  const [token, setToken] = useState(localStorage.getItem("dpr_token") || "");
  const [user, setUser] = useState(null);
  /** true until first /auth/me finishes (or no token) */
  const [authChecking, setAuthChecking] = useState(
    !!localStorage.getItem("dpr_token")
  );
  const [loginForm, setLoginForm] = useState({ username: "", password: "" });
  const [date, setDate] = useState(today());
  const [products, setProducts] = useState([]);
  const [rows, setRows] = useState([]);
  const [reports, setReports] = useState([]);
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState({
    product: "",
    opening: 0,
    production: 0,
    returns: 0,
    dispatch: 0,
  });
  const [viewedOwnerId, setViewedOwnerId] = useState("");
  const [newUser, setNewUser] = useState({
    username: "",
    password: "",
    role: "user",
  });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  const [editRowIdx, setEditRowIdx] = useState(null);
  const [confirmState, setConfirmState] = useState(null);

  const admin = user?.role === "admin";

  // Keep latest values for midnight / loadDate without stale closures
  const dateRef = useRef(date);
  const viewedOwnerIdRef = useRef(viewedOwnerId);
  const productsRef = useRef(products);
  const formProductRef = useRef(form.product);
  const adminRef = useRef(admin);
  const userRef = useRef(user);

  useEffect(() => {
    dateRef.current = date;
  }, [date]);
  useEffect(() => {
    viewedOwnerIdRef.current = viewedOwnerId;
  }, [viewedOwnerId]);
  useEffect(() => {
    productsRef.current = products;
  }, [products]);
  useEffect(() => {
    formProductRef.current = form.product;
  }, [form.product]);
  useEffect(() => {
    adminRef.current = admin;
  }, [admin]);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    http.defaults.headers.common.Authorization = token ? `Bearer ${token}` : "";
    if (token) {
      boot();
    } else {
      setAuthChecking(false);
      setUser(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  /**
   * Auto-roll the report date at local midnight so a new day
   * opens with previous day's closing as opening (via loadDate).
   */
  useEffect(() => {
    if (!user) return;

    let timerId;

    const scheduleNextMidnight = () => {
      const now = new Date();
      const next = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        0,
        0,
        1,
        0
      );
      const ms = Math.max(1000, next.getTime() - now.getTime());

      timerId = window.setTimeout(() => {
        const newDate = today();
        if (newDate !== dateRef.current) {
          setDate(newDate);
          loadDate(
            newDate,
            adminRef.current ? viewedOwnerIdRef.current : undefined
          );
          flash(`New day started — report date is now ${newDate}.`);
        }
        scheduleNextMidnight();
      }, ms);
    };

    scheduleNextMidnight();

    // Also catch tab wake / focus after sleep across midnight
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      const current = today();
      if (current !== dateRef.current) {
        setDate(current);
        loadDate(
          current,
          adminRef.current ? viewedOwnerIdRef.current : undefined
        );
        flash(`Date updated to ${current} (day changed while away).`);
      }
    };

    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearTimeout(timerId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function boot() {
    setAuthChecking(true);
    try {
      const me = await http.get("/auth/me");
      setUser(me.data.user);

      const [p, r] = await Promise.all([
        http.get("/products"),
        http.get("/reports"),
      ]);
      setProducts(p.data);
      setReports(r.data);

      if (me.data.user.role === "admin") {
        const u = await http.get("/users");
        setUsers(u.data);
      }
    } catch {
      doLogout();
    } finally {
      setAuthChecking(false);
    }
  }

  function flash(text, type = "ok") {
    setMsg({ text, type });
  }

  async function login(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await http.post("/auth/login", loginForm);
      localStorage.setItem("dpr_token", r.data.token);
      http.defaults.headers.common.Authorization = `Bearer ${r.data.token}`;
      setUser(r.data.user);
      setToken(r.data.token);
      setLoginForm({ username: "", password: "" });
      flash("Signed in successfully.");
    } catch (err) {
      flash(err.response?.data?.error || "Unable to sign in.", "error");
    } finally {
      setBusy(false);
    }
  }

  function doLogout() {
    localStorage.removeItem("dpr_token");
    delete http.defaults.headers.common.Authorization;
    setToken("");
    setUser(null);
    setAuthChecking(false);
    setRows([]);
    setReports([]);
    setUsers([]);
    setViewedOwnerId("");
  }

  async function refresh() {
    try {
      const r = await http.get("/reports");
      setReports(r.data);

      if (admin) {
        const u = await http.get("/users");
        setUsers(u.data);
      }

      await loadDate(date, admin ? viewedOwnerId : undefined);
      flash("Report refreshed.");
    } catch (err) {
      flash(err.response?.data?.error || "Refresh failed.", "error");
    }
  }

  /**
   * Load a date in one step:
   * - Saved report → use its rows (openings already stored).
   * - No report → GET opening-stock (previous closing → today's opening).
   * No extra click required.
   */
  async function loadDate(d, ownerId) {
    const productList = productsRef.current;
    if (!d || !productList.length) return;

    setDate(d);

    let targetOwnerId;
    if (adminRef.current) {
      targetOwnerId =
        ownerId !== undefined ? ownerId : viewedOwnerIdRef.current;
      setViewedOwnerId(String(targetOwnerId || ""));
    }

    setLoading(true);

    try {
      let url = `/reports/${d}`;
      if (adminRef.current && targetOwnerId) {
        url = `/reports/${d}?owner=${encodeURIComponent(targetOwnerId)}`;
      }

      // Backend returns null (200) when no report exists
      const reportResponse = await http.get(url);
      const saved = reportResponse.data;

      if (saved) {
        const nextRows = productList.map(
          (product) =>
            saved.rows?.find((row) => row.product === product) || blank(product)
        );
        setRows(nextRows);
        syncFormFromRows(nextRows);
        return;
      }

      // No saved report → carried-forward opening stock (one request, one paint)
      const stockUrl =
        adminRef.current && targetOwnerId
          ? `/reports/${d}/opening-stock?owner=${encodeURIComponent(
              targetOwnerId
            )}`
          : `/reports/${d}/opening-stock`;

      const stockResponse = await http.get(stockUrl);
      const stockRows = Array.isArray(stockResponse.data)
        ? stockResponse.data
        : stockResponse.data?.rows || [];

      const openingByProduct = new Map(
        stockRows.map((row) => [row.product, Number(row.opening ?? 0)])
      );

      const nextRows = productList.map((product) => ({
        ...blank(product),
        opening: openingByProduct.get(product) ?? 0,
      }));
      setRows(nextRows);
      syncFormFromRows(nextRows);

      const sourceDate = stockResponse.data?.sourceDate;
      flash(
        sourceDate
          ? `Opening stock carried forward from ${sourceDate}.`
          : "No earlier report found. Opening stock starts at zero."
      );
    } catch (err) {
      flash(
        err.response?.data?.error || "Could not load report or opening stock.",
        "error"
      );
    } finally {
      setLoading(false);
    }
  }

  function syncFormFromRows(nextRows) {
    const selectedProduct = formProductRef.current || productsRef.current[0];
    const selectedRow = nextRows.find((r) => r.product === selectedProduct);
    if (selectedRow) {
      setForm((current) => ({
        ...current,
        product: selectedProduct,
        opening: Number(selectedRow.opening || 0),
        production: Number(selectedRow.production || 0),
        returns: Number(selectedRow.returns || 0),
        dispatch: Number(selectedRow.dispatch || 0),
      }));
    }
  }

  // After login + products ready, load today's report / opening stock once
  useEffect(() => {
    if (user && products.length) {
      loadDate(dateRef.current, admin ? viewedOwnerIdRef.current : undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, products]);

  async function save(status = "Draft", sourceRows = rows) {
    try {
      const payload = { rows: sourceRows, status };
      if (admin && viewedOwnerId) payload.owner = viewedOwnerId;

      const r = await http.put(`/reports/${date}`, payload);

      const savedRows = products.map(
        (p) => r.data.rows.find((x) => x.product === p) || blank(p)
      );
      setRows(savedRows);
      syncFormFromRows(savedRows);

      const ownerKey = admin && viewedOwnerId ? viewedOwnerId : user?.id;

      const existedBefore = reports.some(
        (rep) =>
          rep.date === date &&
          String(rep.owner?._id || rep.owner) === String(ownerKey)
      );

      if (!existedBefore || status !== "Draft") {
        await refreshReportsOnly();
      } else {
        setReports((current) =>
          current.map((rep) =>
            rep.date === date &&
            String(rep.owner?._id || rep.owner) === String(ownerKey)
              ? { ...rep, ...r.data }
              : rep
          )
        );
      }

      flash(
        status === "Pending Review"
          ? "Report submitted for admin review."
          : "Product values saved to the report."
      );

      return true;
    } catch (err) {
      flash(err.response?.data?.error || "Could not save report.", "error");
      return false;
    }
  }

  async function refreshReportsOnly() {
    const r = await http.get("/reports");
    setReports(r.data);
  }

  function updateField(k, v) {
    setForm((s) => ({ ...s, [k]: v }));
  }

  async function addProduct(e) {
    e.preventDefault();

    const productName = form.product || products[0];
    if (!productName) return;

    const available =
      Number(form.opening || 0) +
      Number(form.production || 0) +
      Number(form.returns || 0);

    if (Number(form.dispatch || 0) > available) {
      flash(
        `Dispatch (${form.dispatch}) cannot exceed available stock (${available}) for ${productName}.`,
        "error"
      );
      return;
    }

    const previousRows = rows;
    const updated = rows.map((r) =>
      r.product === productName
        ? {
            ...r,
            opening: +form.opening,
            production: +form.production,
            returns: +form.returns,
            dispatch: +form.dispatch,
          }
        : r
    );
    setRows(updated);

    const ok = await save("Draft", updated);
    if (!ok) setRows(previousRows);
  }

  async function createUser(e) {
    e.preventDefault();
    try {
      await http.post("/users", newUser);
      setNewUser({ username: "", password: "", role: "user" });
      setUsers((await http.get("/users")).data);
      flash("User account created successfully.");
    } catch (err) {
      flash(err.response?.data?.error || "Could not create user.", "error");
    }
  }

  function askRemoveUser(u) {
    setConfirmState({
      title: "Remove user",
      message: `Remove user ${u.username}? Existing reports will remain.`,
      confirmLabel: "Remove",
      danger: true,
      onConfirm: async () => {
        try {
          await http.delete(`/users/${u._id}`);
          setUsers((await http.get("/users")).data);
          flash("User removed.");
        } catch (err) {
          flash(err.response?.data?.error || "Could not remove user.", "error");
        } finally {
          setConfirmState(null);
        }
      },
    });
  }

  function askReview(report, status) {
    setConfirmState({
      title: `Mark report ${status}`,
      message: `Set status of ${report.date} (${
        report.owner?.username || "Unknown"
      }) to “${status}”?`,
      confirmLabel: status,
      onConfirm: async () => {
        try {
          await http.put(`/reports/${report._id}/review`, { status });
          await refreshReportsOnly();
          if (date === report.date) {
            await loadDate(date, report.owner?._id || report.owner);
          }
          flash(`Report marked ${status}.`);
        } catch (err) {
          flash(err.response?.data?.error || "Review failed.", "error");
        } finally {
          setConfirmState(null);
        }
      },
    });
  }

  function askDeleteReport(report) {
    setConfirmState({
      title: "Delete report",
      message: `Delete the report for ${report.date} (${
        report.owner?.username || "Unknown"
      })? This cannot be undone.`,
      confirmLabel: "Delete",
      danger: true,
      onConfirm: async () => {
        try {
          await http.delete(`/reports/${report._id}`);

          const deletedOwnerId = String(report.owner?._id || report.owner);
          const viewingDeleted =
            report.date === date &&
            (admin
              ? viewedOwnerId
                ? String(viewedOwnerId) === deletedOwnerId
                : deletedOwnerId === String(user?.id)
              : deletedOwnerId === String(user?.id));

          setRows(products.map((p) => blank(p)));
          await refreshReportsOnly();

          if (viewingDeleted) {
            await loadDate(date, admin ? viewedOwnerId : undefined);
          }

          flash("Report deleted.");
        } catch (err) {
          flash(
            err.response?.data?.error || "Could not delete report.",
            "error"
          );
        } finally {
          setConfirmState(null);
        }
      },
    });
  }

  function askSubmit() {
    if (admin) {
      save("Draft");
      return;
    }

    setConfirmState({
      title: "Submit report",
      message: `Submit the report for ${date} to admin for review?`,
      confirmLabel: "Submit",
      onConfirm: async () => {
        await save("Pending Review");
        setConfirmState(null);
      },
    });
  }

  function openEditRow(index) {
    setEditRowIdx(index);
  }

  async function saveEditRow(values) {
    const old = rows[editRowIdx];
    const next = { ...old, ...values };
    const updated = rows.map((r, i) => (i === editRowIdx ? next : r));

    try {
      const report = currentReport;
      if (!report) {
        flash("Report not found. Refresh and try again.", "error");
        return;
      }

      const res = await http.put(`/reports/${report._id}/correct`, {
        rows: updated,
      });

      setRows(
        products.map(
          (p) => res.data.rows.find((x) => x.product === p) || blank(p)
        )
      );
      await refreshReportsOnly();
      setEditRowIdx(null);
      flash("Corrections saved. Report approved.");
    } catch (err) {
      flash(err.response?.data?.error || "Correction failed.", "error");
    }
  }

  const totals = useMemo(() => sum(rows), [rows]);

  const currentReport = reports.find((r) => {
    if (r.date !== date) return false;

    const reportOwnerId = String(r.owner?._id || r.owner);

    if (admin) {
      if (viewedOwnerId) return reportOwnerId === String(viewedOwnerId);
      return reportOwnerId === String(user?.id);
    }

    return reportOwnerId === String(user?.id);
  });

  const grouped = useMemo(
    () =>
      [...new Set(rows.map((r) => category(r.product)))].map((g) => ({
        name: g,
        rows: rows.filter((r) => category(r.product) === g),
      })),
    [rows]
  );

  /* ---------- Auth boot: never flash login while token is checked ---------- */
  if (authChecking) {
    return <PageLoader text="Checking session…" />;
  }

  /* ---------------- LOGIN ---------------- */
  if (!user) {
    return (
      <section className="login-page">
        <div className="card login-card">
          <div className="logo">DPR</div>
          <h1>Daily Production Report</h1>
          <p className="muted">
            Sign in to manage production and stock reports.
          </p>

          {msg && <div className={`message ${msg.type}`}>{msg.text}</div>}

          <form onSubmit={login}>
            <div className="field">
              <label>Username</label>
              <input
                autoComplete="username"
                required
                value={loginForm.username}
                onChange={(e) =>
                  setLoginForm({ ...loginForm, username: e.target.value })
                }
                placeholder="Enter username"
              />
            </div>

            <div className="field">
              <label>Password</label>
              <input
                type="password"
                autoComplete="current-password"
                required
                value={loginForm.password}
                onChange={(e) =>
                  setLoginForm({ ...loginForm, password: e.target.value })
                }
                placeholder="Enter password"
              />
            </div>

            <button className="primary full" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </form>

          <hr />

          <p className="muted small">
            Accounts and reports are stored in MongoDB. Contact your
            administrator if you need access.
          </p>
        </div>
      </section>
    );
  }

  /* ---------------- MAIN ---------------- */
  return (
    <main className="container">
      {loading && (
        <div className="inline-loader" aria-live="polite">
          <div className="spinner small" />
          <span>Loading report…</span>
        </div>
      )}

      <header className="header">
        <div className="brand">
          <div className="logo">DPR</div>
          <div>
            <h1>Daily Production Report</h1>
            <p className="muted">Production, stock and dispatch overview</p>
          </div>
        </div>

        <div className="header-actions">
          <label>
            Report date
            <input
              type="date"
              value={date}
              onChange={(e) => {
                const next = e.target.value;
                setDate(next);
                loadDate(next, admin ? viewedOwnerId : undefined);
              }}
            />
          </label>

          <button
            className="btn"
            onClick={() => loadDate(date, admin ? viewedOwnerId : undefined)}
            disabled={loading}
          >
            Load date
          </button>
        </div>
      </header>

      <nav className="nav">
        <span>
          Signed in as <b>{user.username}</b> ·{" "}
          <b>{user.role.toUpperCase()}</b>
        </span>
        <button className="btn" onClick={refresh} disabled={loading}>
          Refresh
        </button>
        <button className="danger" onClick={doLogout}>
          Log out
        </button>
      </nav>

      {msg && <div className={`message ${msg.type}`}>{msg.text}</div>}

      {admin && (
        <section className="card">
          <h2>Generate report for a user</h2>
          <p className="muted">
            Pick a user to load or create that user&apos;s report for the
            selected date. Leave blank to work on your own report.
          </p>

          <div className="grid">
            <div className="field">
              <label>User</label>
              <select
                value={viewedOwnerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setViewedOwnerId(id);
                  loadDate(date, id);
                }}
              >
                <option value="">— My own report —</option>
                {users.map((u) => (
                  <option key={u._id} value={u._id}>
                    {u.username} ({u.role})
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label>Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => {
                  const next = e.target.value;
                  setDate(next);
                  loadDate(next, viewedOwnerId);
                }}
              />
            </div>
          </div>
        </section>
      )}

      <section className="card">
        <h2>Create production report</h2>
        <p className="muted">
          {admin
            ? viewedOwnerId
              ? `Editing report for: ${
                  users.find((u) => u._id === viewedOwnerId)?.username ||
                  "selected user"
                } · ${date}`
              : `No user selected — changes go to YOUR own report (${user.username}) for ${date}.`
            : `Enter daily product movement for ${date} and save the report when finished.`}
        </p>

        <form onSubmit={addProduct}>
          <div className="grid">
            <div className="field">
              <label>Product</label>
              <select
                required
                value={form.product || products[0] || ""}
                onChange={(e) => {
                  const product = e.target.value;
                  const row = rows.find((r) => r.product === product);
                  setForm({
                    product,
                    opening: Number(row?.opening || 0),
                    production: Number(row?.production || 0),
                    returns: Number(row?.returns || 0),
                    dispatch: Number(row?.dispatch || 0),
                  });
                }}
              >
                {products.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </div>

            {[
              ["opening", "Opening stock"],
              ["production", "Production"],
              ["returns", "Return"],
              ["dispatch", "Dispatch"],
            ].map(([k, l]) => (
              <div className="field" key={k}>
                <label>{l}</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={form[k]}
                  onChange={(e) => updateField(k, e.target.value)}
                />
              </div>
            ))}
          </div>

          <div className="actions">
            <button className="primary" disabled={loading}>
              Add / update product
            </button>

            <button
              type="button"
              className="btn"
              onClick={() =>
                setForm({
                  ...form,
                  opening: 0,
                  production: 0,
                  returns: 0,
                  dispatch: 0,
                })
              }
            >
              Clear fields
            </button>

            <button
              type="button"
              className="success"
              onClick={askSubmit}
              disabled={loading || currentReport?.status === "Approved"}
              title={
                currentReport?.status === "Approved"
                  ? "This report is approved. Use Edit on a row to correct it."
                  : ""
              }
            >
              {admin
                ? viewedOwnerId
                  ? "Save report for selected user"
                  : "Save report"
                : "Submit to admin for review"}
            </button>
          </div>
        </form>
      </section>

      {admin && (
        <section className="card">
          <h2>Admin · User management</h2>
          <p className="muted">
            Create accounts and assign roles. The default admin account cannot
            be removed.
          </p>

          <form onSubmit={createUser}>
            <div className="grid">
              <div className="field">
                <label>New username</label>
                <input
                  minLength={3}
                  required
                  value={newUser.username}
                  onChange={(e) =>
                    setNewUser({ ...newUser, username: e.target.value })
                  }
                />
              </div>

              <div className="field">
                <label>Password</label>
                <input
                  type="password"
                  minLength={6}
                  required
                  value={newUser.password}
                  onChange={(e) =>
                    setNewUser({ ...newUser, password: e.target.value })
                  }
                />
              </div>

              <div className="field">
                <label>Role</label>
                <select
                  value={newUser.role}
                  onChange={(e) =>
                    setNewUser({ ...newUser, role: e.target.value })
                  }
                >
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                </select>
              </div>

              <div className="field end">
                <button className="primary full">Add user</button>
              </div>
            </div>
          </form>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Role</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u._id}>
                    <td>{u.username}</td>
                    <td>{u.role}</td>
                    <td>
                      {u.username.toLowerCase() === "admin" ? (
                        <span className="muted">Protected account</span>
                      ) : (
                        <button
                          className="danger"
                          onClick={() => askRemoveUser(u)}
                        >
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {admin && (
        <section className="card">
          <h2>Admin · Report review</h2>
          <p className="muted">
            Open any user&apos;s report to review, correct values, approve,
            download its PDF, or delete it.
          </p>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Created by</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {reports.length ? (
                  reports.map((r) => (
                    <tr key={r._id}>
                      <td>{r.date}</td>
                      <td>{r.owner?.username || "Unknown"}</td>
                      <td>
                        <span
                          className={`badge ${
                            r.status === "Approved"
                              ? "approved"
                              : r.status === "Pending Review"
                                ? "pending"
                                : "draft"
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="row-actions">
                        <button
                          className="btn"
                          onClick={() =>
                            loadDate(r.date, r.owner?._id || r.owner).then(() =>
                              flash(
                                "Report opened. Use Edit on a product row to correct it."
                              )
                            )
                          }
                        >
                          Review
                        </button>

                        <button
                          className="pdf"
                          onClick={() => pdfReport(r.date, r)}
                        >
                          PDF
                        </button>

                        <button
                          className="success"
                          onClick={() => askReview(r, "Approved")}
                        >
                          Approve
                        </button>

                        <button
                          className="danger"
                          onClick={() => askDeleteReport(r)}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4}>No reports saved yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card report-heading">
        <div>
          <h2>Stock report</h2>
          <p className="muted">
            Report date: <b>{date}</b>
          </p>
          <p className="muted">
            Status: {currentReport?.status || "Draft"}
            {currentReport?.owner?.username
              ? ` · Owner: ${currentReport.owner.username}`
              : ""}
          </p>
        </div>

        <div className="actions no-margin">
          <button
            className="pdf"
            onClick={() => {
              if (!currentReport) {
                flash("Save this report before downloading a PDF.", "error");
                return;
              }
              pdfReport(date, currentReport);
            }}
          >
            Download date PDF
          </button>

          <button
            className="primary"
            onClick={() => {
              if (!reports.length) {
                flash("There are no saved reports to download.", "error");
                return;
              }
              pdfReport("", reports, true);
            }}
          >
            Download all dates PDF
          </button>
        </div>
      </section>

      <section className="stats">
        {[
          ["Opening stock", totals.opening],
          ["Production", totals.production],
          ["Returns", totals.returns],
          ["Dispatch", totals.dispatch],
          ["Closing stock", totals.closing],
        ].map(([l, v]) => (
          <div className="stat" key={l}>
            <span>{l}</span>
            <strong>{fmt(v)}</strong>
          </div>
        ))}
      </section>

      <section className="card table-card">
        <div className="table-wrap report-table">
          <table>
            <thead>
              <tr>
                <th>Product / Category</th>
                <th>Opening</th>
                <th>Production</th>
                <th>Return</th>
                <th>Dispatch</th>
                <th>Closing</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {grouped.map((g) => (
                <React.Fragment key={g.name}>
                  <tr className="total">
                    <td colSpan={7}>{g.name}</td>
                  </tr>

                  {g.rows.map((r) => {
                    const idx = rows.indexOf(r);
                    return (
                      <tr key={r.product}>
                        <td>{r.product}</td>
                        <td>{fmt(r.opening)}</td>
                        <td>{fmt(r.production)}</td>
                        <td>{fmt(r.returns)}</td>
                        <td>{fmt(r.dispatch)}</td>
                        <td>{fmt(closing(r))}</td>
                        <td>
                          {admin && currentReport ? (
                            <button
                              className="btn"
                              onClick={() => openEditRow(idx)}
                            >
                              Edit
                            </button>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  <tr className="total">
                    <td>{g.name} total</td>
                    {[
                      "opening",
                      "production",
                      "returns",
                      "dispatch",
                      "closing",
                    ].map((k) => (
                      <td key={k}>{fmt(sum(g.rows)[k])}</td>
                    ))}
                    <td />
                  </tr>
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>

        <div className="report-foot muted">
          Closing stock = Opening + Production + Returns − Dispatch
        </div>
      </section>

      <footer>
        DPR · Daily Production Report · MERN stack (MongoDB, Express, React,
        Node.js)
      </footer>

      <EditRowModal
        open={editRowIdx !== null}
        row={editRowIdx !== null ? rows[editRowIdx] : null}
        onSave={saveEditRow}
        onClose={() => setEditRowIdx(null)}
      />

      <ConfirmModal
        open={!!confirmState}
        title={confirmState?.title}
        message={confirmState?.message}
        confirmLabel={confirmState?.confirmLabel}
        danger={confirmState?.danger}
        onConfirm={confirmState?.onConfirm}
        onClose={() => setConfirmState(null)}
      />
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);