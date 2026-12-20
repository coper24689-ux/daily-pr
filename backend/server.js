import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

dotenv.config();

const app = express();

app.use(cors({
  origin: process.env.CLIENT_URL || "http://localhost:5173"
}));

app.use(express.json({ limit: "1mb" }));

/* ---------- Schemas ---------- */

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    minlength: 3
  },
  passwordHash: {
    type: String,
    required: true
  },
  role: {
    type: String,
    enum: ["user", "admin"],
    default: "user"
  }
}, { timestamps: true });

const reportRowSchema = new mongoose.Schema({
  product: {
    type: String,
    required: true
  },
  opening: {
    type: Number,
    default: 0,
    min: 0
  },
  production: {
    type: Number,
    default: 0,
    min: 0
  },
  returns: {
    type: Number,
    default: 0,
    min: 0
  },
  dispatch: {
    type: Number,
    default: 0,
    min: 0
  }
}, {
  _id: false,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Closing stock = Opening + Production + Returns - Dispatch
reportRowSchema.virtual("closing").get(function () {
  return (
    this.opening +
    this.production +
    this.returns -
    this.dispatch
  );
});

const reportSchema = new mongoose.Schema({
  date: {
    type: String,
    required: true
  },
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  },
  rows: {
    type: [reportRowSchema],
    default: []
  },
  status: {
    type: String,
    enum: ["Draft", "Pending Review", "Approved"],
    default: "Draft"
  },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null
  },
  approvedAt: {
    type: Date,
    default: null
  }
}, { timestamps: true });

reportSchema.index(
  { date: 1, owner: 1 },
  { unique: true }
);

const User = mongoose.model("User", userSchema);
const Report = mongoose.model("Report", reportSchema);

/* ---------- Product Catalogue ---------- */

const PRODUCTS = [
  "City Paver 50 mm (Gray)",
  "City Paver 50 mm (Gray) (7000 PSI)",
  "City Paver 50 mm (Top Red)",
  "City Paver 50 mm (Top Black)",
  "City Paver 60 mm (Gray 3000 PSI)",
  "City Paver 60 mm (Gray 5000 PSI)",
  "City Paver 60 mm (Red 5000 PSI)",
  "City Paver 60 mm (Top Black 5000 PSI)",
  "City Paver 60 mm (Top Red 5000 PSI)",
  "City Paver 60 mm (Top Red) 5000 PSI",
  "City Paver 60 mm (Top Orange)",
  "City 60 mm Yellow (5000 PSI)",
  "City Paver 60 mm Black (7000 PSI)",
  "City Paver 80 mm (Gray) (5000 PSI)",
  "City Paver 80 mm (Top Red) SPC",
  "City 80 mm Black 7000 PSI",
  "Uni Paver 60 mm (Gray)",
  "Uni Paver 60 mm (5000 PSI) Gray",
  "Uni Paver 60 mm Top Red",
  "Uni Paver 80 mm (Gray)",
  "Uni Paver 80 mm (Top Red)",
  "Uni Paver 80 mm (Top Black)",
  "Sq Tile 8x8 50 mm (Gray)",
  "Sq Tile 8x8 50 mm (Red)",
  "Sq Tile 8x8 60 mm (Gray)",
  "Quadra Paver",
  "Quadro Paver 60 mm (Gray)",
  "Quadro Paver 60 mm (Top Red)",
  "I-Section 60 mm Gray",
  "I-Section 60 mm Top Red",
  "Cobal 60 mm Grey",
  "Cobal 60 mm Red",
  'Curbstone 14" (B-Pair)',
  'Curbstone 18" (B-Pair)',
  "Solid Block 6x8x12",
  "Solid Block 4x8x12",
  "B-Pair Solid Block",
  "K-2",
  "Hallow Block",
  "Hallow Block 4X8X16",
  "Eco Brick - Red - Hole",
  "Eco Brick - Grey - Hole",
  "Eco Brick - Inter Lock",
  "Eco Brick SC - Grey",
  "Eco Brick - 3 Hole",

  // Additional products
  "City Paver 60 mm (Red) 5000 PSI N",
  "City Paver 60 mm (Top Black) 5000 PSI",
  "City Paver 60 mm (Top Red) 7000 PSI",
  "City Paver 60 mm (Grey) 7000",
  "City Paver 80 mm (Top red) 5000 PSI",
  "City Paver 80 mm (Top Black) 5000 PSI",
  "City Paver 80 mm (Full Red) Block Factory",
  "City Paver 80 mm (Gray) SPC",
  "City Paver 80 mm (Yellow) 7000 PSI",
  "Uni Paver 60 mm (TOP Black) 7000 PSI",
  "Uni Paver 80 mm (Red)(Block Factory)",
  "Uni Paver 80 mm (Top Black) 5000 PSI",
  "Uni Paver 80 mm (7000) (Gray)",
  'Sq Tile 8" x 8" 60 mm (Top Red)',
  'Sq Tile 8" x 8" 60 mm (Gray) Block Factory',
  "Quadro Paver 60 mm (Top BLACK) 5000 PSI",
  "Cobal 60mm Yellow (5000 PSI)",
  "Cobal 60mm Black (5000 PSI)"
];

/* ---------- Authentication Helpers ---------- */

const tokenFor = (user) =>
  jwt.sign(
    {
      id: user._id.toString(),
      username: user.username,
      role: user.role
    },
    process.env.JWT_SECRET,
    { expiresIn: "12h" }
  );

const auth = async (req, res, next) => {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ")
      ? header.slice(7)
      : "";

    if (!token) {
      return res.status(401).json({
        error: "Please sign in again."
      });
    }

    req.auth = jwt.verify(token, process.env.JWT_SECRET);

    const user = await User.findById(req.auth.id)
      .select("_id username role");

    if (!user) {
      return res.status(401).json({
        error: "Account no longer exists."
      });
    }

    req.user = user;
    next();
  } catch {
    return res.status(401).json({
      error: "Session expired or invalid. Please sign in again."
    });
  }
};

const adminOnly = (req, res, next) =>
  req.user.role === "admin"
    ? next()
    : res.status(403).json({
        error: "Admin access required."
      });

const validDate = (date) =>
  typeof date === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  !Number.isNaN(Date.parse(date)) &&
  new Date(`${date}T00:00:00.000Z`)
    .toISOString()
    .startsWith(date);

/* ---------- Stock Helpers ---------- */

const cleanRows = (rows) => {
  if (!Array.isArray(rows)) {
    throw new Error("Rows must be an array.");
  }

  const seen = new Set();

  return rows.map((row) => {
    if (!PRODUCTS.includes(row.product)) {
      throw new Error("Unknown product: " + row.product);
    }

    if (seen.has(row.product)) {
      throw new Error(
        "Duplicate product in report: " + row.product
      );
    }

    seen.add(row.product);

    const clean = {
      product: row.product
    };

    for (const key of [
      "opening",
      "production",
      "returns",
      "dispatch"
    ]) {
      const quantity = Number(row[key] ?? 0);

      if (
        !Number.isFinite(quantity) ||
        quantity < 0 ||
        !Number.isInteger(quantity)
      ) {
        throw new Error(
          "Quantities must be non-negative whole numbers."
        );
      }

      clean[key] = quantity;
    }

    if (
      clean.dispatch >
      clean.opening + clean.production + clean.returns
    ) {
      throw new Error(
        `Dispatch cannot exceed available stock for ${clean.product}.`
      );
    }

    return clean;
  });
};

const closingByProduct = (report) => {
  const balances = new Map();

  for (const row of report?.rows || []) {
    balances.set(
      row.product,
      Number(row.opening || 0) +
        Number(row.production || 0) +
        Number(row.returns || 0) -
        Number(row.dispatch || 0)
    );
  }

  return balances;
};

const getPreviousReport = async (date, ownerId) => {
  const filter = { date: { $lt: date } };

  if (ownerId) {
    filter.owner = ownerId;
  }

  return Report.findOne(filter).sort({
    date: -1,
    updatedAt: -1,
    _id: -1
  });
};

const applyCarriedForwardOpening = (rows, previousReport) => {
  const previousClosing = closingByProduct(previousReport);

  return rows.map((row) => ({
    ...row,
    opening: previousClosing.has(row.product)
      ? previousClosing.get(row.product)
      : row.opening
  }));
};

/* ---------- Health ---------- */

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

/* ---------- Login ---------- */

app.post("/api/auth/login", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");

  const escapedUsername = username.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  );

  const user = await User.findOne({
    username: new RegExp(`^${escapedUsername}$`, "i")
  });

  if (
    !user ||
    !(await bcrypt.compare(password, user.passwordHash))
  ) {
    return res.status(401).json({
      error: "Incorrect username or password."
    });
  }

  res.json({
    token: tokenFor(user),
    user: {
      id: user._id,
      username: user.username,
      role: user.role
    }
  });
});

app.get("/api/auth/me", auth, (req, res) => {
  res.json({ user: req.user });
});

app.post("/api/auth/logout", auth, (_req, res) => {
  res.json({
    message: "Signed out. Remove the token on the client."
  });
});

/* ---------- Products ---------- */

app.get("/api/products", auth, (_req, res) => {
  res.json(PRODUCTS);
});

/* ---------- Users: Admin Only ---------- */

app.get("/api/users", auth, adminOnly, async (_req, res) => {
  const users = await User.find()
    .select("_id username role createdAt")
    .sort({ username: 1 });

  res.json(users);
});

app.post("/api/users", auth, adminOnly, async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  const role = req.body.role === "admin" ? "admin" : "user";

  if (username.length < 3 || password.length < 6) {
    return res.status(400).json({
      error:
        "Username must be at least 3 characters and password at least 6."
    });
  }

  try {
    const user = await User.create({
      username,
      passwordHash: await bcrypt.hash(password, 12),
      role
    });

    res.status(201).json({
      id: user._id,
      username: user.username,
      role: user.role
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        error: "That username already exists."
      });
    }

    throw error;
  }
});

app.delete(
  "/api/users/:id",
  auth,
  adminOnly,
  async (req, res) => {
    const user = await User.findById(req.params.id);

    if (!user) {
      return res.status(404).json({
        error: "User not found."
      });
    }

    if (
      user.username.toLowerCase() ===
      (process.env.ADMIN_USERNAME || "admin").toLowerCase()
    ) {
      return res.status(400).json({
        error: "The default admin cannot be removed."
      });
    }

    if (user._id.equals(req.user._id)) {
      return res.status(400).json({
        error: "You cannot remove your own account."
      });
    }

    await User.deleteOne({ _id: user._id });

    res.json({
      message: "User removed. Existing reports were preserved."
    });
  }
);

/* ---------- Reports ---------- */

app.get("/api/reports", auth, async (req, res) => {
  const filter =
    req.user.role === "admin"
      ? {}
      : { owner: req.user._id };

  const reports = await Report.find(filter)
    .populate("owner", "username")
    .populate("reviewedBy", "username")
    .sort({ date: -1 });

  res.json(reports);
});

app.get(
  "/api/reports/:date/opening-stock",
  auth,
  async (req, res) => {
    const date = req.params.date;

    if (!validDate(date)) {
      return res.status(400).json({
        error: "Invalid report date."
      });
    }

    let ownerId = req.user._id;

    if (req.user.role === "admin" && req.query.owner) {
      if (!mongoose.isValidObjectId(req.query.owner)) {
        return res.status(400).json({
          error: "Invalid owner id."
        });
      }

      const ownerUser = await User.findById(req.query.owner)
        .select("_id");

      if (!ownerUser) {
        return res.status(404).json({
          error: "Target user not found."
        });
      }

      ownerId = ownerUser._id;
    }

    const previousReport = await getPreviousReport(date, ownerId);
    const previousClosing = closingByProduct(previousReport);

    const rows = PRODUCTS.map((product) => ({
      product,
      opening: previousClosing.has(product)
        ? previousClosing.get(product)
        : 0
    }));

    res.json({
      date,
      sourceDate: previousReport?.date || null,
      sourceStatus: previousReport?.status || null,
      rows
    });
  }
);

app.get("/api/reports/:date", auth, async (req, res) => {
  const date = req.params.date;

  if (!validDate(date)) {
    return res.status(400).json({
      error: "Invalid report date."
    });
  }

  const filter = { date };

  if (req.user.role !== "admin") {
    filter.owner = req.user._id;
  } else if (req.query.owner) {
    if (!mongoose.isValidObjectId(req.query.owner)) {
      return res.status(400).json({
        error: "Invalid owner id."
      });
    }

    filter.owner = req.query.owner;
  } else {
    filter.owner = req.user._id;
  }

  const report = await Report.findOne(filter)
    .populate("owner", "username")
    .populate("reviewedBy", "username");

  if (!report) {
    return res.json(null);
  }

  res.json(report);
});

app.put("/api/reports/:date", auth, async (req, res) => {
  const date = req.params.date;

  if (!validDate(date)) {
    return res.status(400).json({
      error: "Invalid report date."
    });
  }

  let targetOwnerId = req.user._id;

  if (req.user.role === "admin" && req.body.owner) {
    if (!mongoose.isValidObjectId(req.body.owner)) {
      return res.status(400).json({
        error: "Invalid owner id."
      });
    }

    const ownerUser = await User.findById(req.body.owner)
      .select("_id");

    if (!ownerUser) {
      return res.status(404).json({
        error: "Target user not found."
      });
    }

    targetOwnerId = ownerUser._id;
  }

  const existing = await Report.findOne({
    date,
    owner: targetOwnerId
  });

  if (existing?.status === "Approved") {
    return res.status(409).json({
      error:
        "Report is already approved. Use the correction flow to amend it."
    });
  }

  let rows;

  try {
    rows = cleanRows(req.body.rows);
  } catch (error) {
    return res.status(400).json({
      error: error.message
    });
  }

  // Carry-forward ONLY on first creation of this date.
  if (!existing) {
    const previousReport = await getPreviousReport(
      date,
      targetOwnerId
    );

    rows = applyCarriedForwardOpening(rows, previousReport);
  }

  const invalidDispatch = rows.find(
    (row) =>
      row.dispatch >
      row.opening + row.production + row.returns
  );

  if (invalidDispatch) {
    return res.status(400).json({
      error:
        `Dispatch cannot exceed available stock for ${invalidDispatch.product}.`
    });
  }

  const status =
    req.body.status === "Pending Review"
      ? "Pending Review"
      : req.body.status === "Approved" &&
          req.user.role === "admin"
        ? "Approved"
        : "Draft";

  const update = { rows, status };

  if (status === "Approved") {
    update.reviewedBy = req.user._id;
    update.approvedAt = new Date();
  } else {
    update.reviewedBy = null;
    update.approvedAt = null;
  }

  const report = await Report.findOneAndUpdate(
    {
      date,
      owner: targetOwnerId
    },
    {
      $set: update,
      $setOnInsert: {
        date,
        owner: targetOwnerId
      }
    },
    {
      new: true,
      upsert: true,
      runValidators: true,
      setDefaultsOnInsert: true
    }
  )
    .populate("owner", "username")
    .populate("reviewedBy", "username");

  res.json(report);
});

/* ---------- Review and Approval ---------- */

app.put(
  "/api/reports/:id/review",
  auth,
  adminOnly,
  async (req, res) => {
    const status = req.body.status;

    if (
      !["Approved", "Pending Review", "Draft"].includes(status)
    ) {
      return res.status(400).json({
        error: "Invalid report status."
      });
    }

    const update = { status };

    if (status === "Approved") {
      update.reviewedBy = req.user._id;
      update.approvedAt = new Date();
    } else {
      update.reviewedBy = null;
      update.approvedAt = null;
    }

    const report = await Report.findByIdAndUpdate(
      req.params.id,
      { $set: update },
      { new: true, runValidators: true }
    )
      .populate("owner", "username")
      .populate("reviewedBy", "username");

    if (!report) {
      return res.status(404).json({
        error: "Report not found."
      });
    }

    res.json(report);
  }
);

/* ---------- Correct Approved Report ---------- */

app.put(
  "/api/reports/:id/correct",
  auth,
  adminOnly,
  async (req, res) => {
    let rows;

    try {
      rows = cleanRows(req.body.rows);
    } catch (error) {
      return res.status(400).json({
        error: error.message
      });
    }

    const report = await Report.findById(req.params.id);

    if (!report) {
      return res.status(404).json({
        error: "Report not found."
      });
    }

    const invalidDispatch = rows.find(
      (row) =>
        row.dispatch >
        row.opening + row.production + row.returns
    );

    if (invalidDispatch) {
      return res.status(400).json({
        error:
          `Dispatch cannot exceed available stock for ${invalidDispatch.product}.`
      });
    }

    report.rows = rows;
    report.status = "Approved";
    report.reviewedBy = req.user._id;
    report.approvedAt = new Date();

    await report.save();

    await report.populate("owner", "username");
    await report.populate("reviewedBy", "username");

    res.json(report);
  }
);

/* ---------- Delete Report: Admin Only ---------- */

app.delete(
  "/api/reports/:id",
  auth,
  adminOnly,
  async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        error: "Invalid report id."
      });
    }

    const report = await Report.findById(req.params.id);

    if (!report) {
      return res.status(404).json({
        error: "Report not found."
      });
    }

    await Report.deleteOne({ _id: report._id });

    res.json({
      message: "Report deleted.",
      id: report._id,
      date: report.date
    });
  }
);

/* ---------- Error Handler ---------- */

app.use((error, _req, res, _next) => {
  console.error(error);

  res.status(500).json({
    error: "Server error. Check backend logs."
  });
});

/* ---------- Start Server ---------- */

const start = async () => {
  if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
    throw new Error(
      "Set MONGODB_URI and JWT_SECRET in backend/.env"
    );
  }

  await mongoose.connect(process.env.MONGODB_URI);

  const adminName = process.env.ADMIN_USERNAME || "admin";
  const adminPass = process.env.ADMIN_PASSWORD;

  if (!adminPass) {
    throw new Error(
      "Set ADMIN_PASSWORD in backend/.env for initial admin setup."
    );
  }

  const escapedAdminName = adminName.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  );

  const existingAdmin = await User.exists({
    username: new RegExp(`^${escapedAdminName}$`, "i")
  });

  if (!existingAdmin) {
    await User.create({
      username: adminName,
      passwordHash: await bcrypt.hash(adminPass, 12),
      role: "admin"
    });

    console.log(`Created admin account: ${adminName}`);
  }

  await Report.syncIndexes();

  const port = process.env.PORT || 4000;

  app.listen(port, () => {
    console.log(`DPR API running on port ${port}`);
  });
};

start().catch((error) => {
  console.error("Startup failed:", error.message);
  process.exit(1);
});