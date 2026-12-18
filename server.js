
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const http = require("http");
const helmet = require("helmet");
const { Server } = require("socket.io");
const { rateLimit } = require("express-rate-limit");

require("dotenv").config();

const authRoutes = require("./routes/auth");
const profileRoutes = require("./routes/profile");
const postRoutes = require("./routes/posts");
const friendRoutes = require("./routes/friends");

const app = express();
const server = http.createServer(app);

const allowedOrigin = "http://localhost:5173";

// Security headers
app.use(helmet());

// CORS protection
app.use(
  cors({
    origin: allowedOrigin,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

// Allow image and video uploads
app.use(express.json({ limit: "15mb" }));

// Basic CSRF protection for browser requests
app.use((req, res, next) => {
  const modifyingMethods = ["POST", "PUT", "PATCH", "DELETE"];

  if (
    modifyingMethods.includes(req.method) &&
    req.headers.origin &&
    req.headers.origin !== allowedOrigin
  ) {
    return res.status(403).json({
      message: "Request blocked: Invalid origin.",
    });
  }

  next();
});

// General API rate limiter
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 200,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    message: "Too many requests. Please try again later.",
  },
});

// Authentication rate limiter
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    message: "Too many login or registration attempts. Try again later.",
  },
});

// Socket.IO setup
const io = new Server(server, {
  cors: {
    origin: allowedOrigin,
    methods: ["GET", "POST"],
  },
});

app.set("io", io);

io.on("connection", (socket) => {
  console.log("A user connected:", socket.id);

  socket.on("join", (userId) => {
    if (userId) {
      socket.join(String(userId));
    }
  });

  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);
  });
});

// Home route
app.get("/", (req, res) => {
  res.send("Connectly backend is running!");
});

// Test API
app.get("/api/test", (req, res) => {
  res.json({
    message: "Connectly API is working!",
    success: true,
  });
});

// API routes
app.use("/api", apiLimiter);

app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/posts", postRoutes);
app.use("/api/friends", friendRoutes);

// MongoDB connection and server startup
const PORT = process.env.PORT || 5000;

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => {
    console.log("MongoDB Atlas connected successfully!");

    server.listen(PORT, () => {
      console.log(`Connectly server running on port ${PORT}`);
    });
  })
  .catch((error) => {
    console.error("MongoDB connection failed:", error.message);
  });
