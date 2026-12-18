
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const Post = require("../models/Post");

const router = express.Router();

// Authentication middleware
const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      message: "Please log in first",
    });
  }

  if (!process.env.JWT_SECRET) {
    console.error("JWT_SECRET is missing from .env");
    return res.status(500).json({
      message: "Server authentication is not configured",
    });
  }

  const token = authHeader.slice(7).trim();

  if (!token) {
    return res.status(401).json({
      message: "Invalid authentication token",
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    if (!decoded.id || !mongoose.isValidObjectId(decoded.id)) {
      return res.status(401).json({
        message: "Invalid authentication token",
      });
    }

    req.userId = decoded.id;
    next();
  } catch (error) {
    return res.status(401).json({
      message: "Invalid or expired token",
    });
  }
};

// Basic text validation
const cleanText = (value) => {
  if (typeof value !== "string") return "";

  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
};

// Validate uploaded media
const validMedia = (mediaUrl, mediaType) => {
  // No media attached
  if (mediaUrl === "" && mediaType === "") {
    return true;
  }

  // Both values must be provided together
  if (
    typeof mediaUrl !== "string" ||
    typeof mediaType !== "string" ||
    !mediaUrl ||
    !mediaType
  ) {
    return false;
  }

  // Limit encoded media size
  if (mediaUrl.length > 15 * 1024 * 1024) {
    return false;
  }

  const imagePattern =
    /^data:image\/(jpeg|jpg|png|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/i;

  const videoPattern =
    /^data:video\/(mp4|webm|ogg);base64,[A-Za-z0-9+/]+={0,2}$/i;

  if (mediaType === "image") {
    return imagePattern.test(mediaUrl);
  }

  if (mediaType === "video") {
    return videoPattern.test(mediaUrl);
  }

  return false;
};

// Create post
router.post("/", verifyToken, async (req, res) => {
  try {
    const body =
      req.body && typeof req.body === "object" ? req.body : {};

    const content = cleanText(body.content);
    const mediaUrl = body.mediaUrl || "";
    const mediaType = body.mediaType || "";

    if (!content && !mediaUrl) {
      return res.status(400).json({
        message: "Please add text or media",
      });
    }

    if (content.length > 5000) {
      return res.status(400).json({
        message: "Post text cannot exceed 5000 characters",
      });
    }

    if (!validMedia(mediaUrl, mediaType)) {
      return res.status(400).json({
        message: "Invalid media format or file size",
      });
    }

    const newPost = new Post({
      content,
      author: req.userId,
      mediaUrl,
      mediaType,
    });

    await newPost.save();

    const savedPost = await Post.findById(newPost._id)
      .populate("author", "name email");

    // Real-time notification for newly created posts
    const io = req.app.get("io");

    if (io) {
      io.emit("newPost", savedPost);
    }

    return res.status(201).json({
      message: "Post created successfully!",
      post: savedPost,
    });
  } catch (error) {
    console.error("Create post error:", error);

    return res.status(500).json({
      message: "Unable to create post",
    });
  }
});

// Get all posts
router.get("/", async (req, res) => {
  try {
    const posts = await Post.find()
      .populate("author", "name email")
      .populate("comments.author", "name email")
      .sort({ createdAt: -1 })
      .limit(100)
      .allowDiskUse(true);

    return res.status(200).json({
      message: "Posts fetched successfully!",
      posts,
    });
  } catch (error) {
    console.error("Fetch posts error:", error);

    return res.status(500).json({
      message: "Unable to fetch posts",
    });
  }
});

// Like or unlike a post
router.put("/:id/like", verifyToken, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid post ID",
      });
    }

    const post = await Post.findById(req.params.id);

    if (!post) {
      return res.status(404).json({
        message: "Post not found",
      });
    }

    const alreadyLiked = post.likes.some(
      (id) => id.toString() === req.userId.toString()
    );

    if (alreadyLiked) {
      post.likes = post.likes.filter(
        (id) => id.toString() !== req.userId.toString()
      );
    } else {
      post.likes.push(req.userId);
    }

    await post.save();

    const updatedPost = await Post.findById(post._id)
      .populate("author", "name email");

    return res.status(200).json({
      message: alreadyLiked ? "Post unliked" : "Post liked",
      post: updatedPost,
    });
  } catch (error) {
    console.error("Like error:", error);

    return res.status(500).json({
      message: "Unable to like post",
    });
  }
});

// Add comment
router.post("/:id/comments", verifyToken, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid post ID",
      });
    }

    const body =
      req.body && typeof req.body === "object" ? req.body : {};

    const text = cleanText(body.text);

    if (!text) {
      return res.status(400).json({
        message: "Comment cannot be empty",
      });
    }

    if (text.length > 500) {
      return res.status(400).json({
        message: "Comment cannot exceed 500 characters",
      });
    }

    const post = await Post.findById(req.params.id);

    if (!post) {
      return res.status(404).json({
        message: "Post not found",
      });
    }

    post.comments.push({
      text,
      author: req.userId,
    });

    await post.save();

    const updatedPost = await Post.findById(post._id)
      .populate("author", "name email")
      .populate("comments.author", "name email");

    return res.status(201).json({
      message: "Comment added successfully!",
      post: updatedPost,
    });
  } catch (error) {
    console.error("Comment error:", error);

    return res.status(500).json({
      message: "Unable to add comment",
    });
  }
});

module.exports = router;
