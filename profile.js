
const express = require("express");
const jwt = require("jsonwebtoken");
const User = require("../models/User");

const router = express.Router();

// Authentication middleware
const verifyToken = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        message: "Access denied. Please log in.",
      });
    }

    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        message: "Server authentication configuration error.",
      });
    }

    const token = authHeader.split(" ")[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    req.userId = decoded.id || decoded.userId || decoded._id;

    if (!req.userId) {
      return res.status(401).json({
        message: "Invalid authentication token.",
      });
    }

    next();
  } catch (error) {
    return res.status(401).json({
      message: "Invalid or expired token.",
    });
  }
};

// GET: Fetch logged-in user's profile
router.get("/", verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select("-password");

    if (!user) {
      return res.status(404).json({
        message: "User not found.",
      });
    }

    res.json({
      message: "Profile fetched successfully!",
      user,
    });
  } catch (error) {
    console.error("Profile fetch error:", error);

    res.status(500).json({
      message: "Unable to fetch profile.",
    });
  }
});

// PUT: Update logged-in user's profile
router.put("/", verifyToken, async (req, res) => {
  try {
    const { name, bio, profileImage } = req.body;

    const updates = {};

    // Validate name
    if (name !== undefined) {
      if (
        typeof name !== "string" ||
        !name.trim() ||
        name.trim().length > 50
      ) {
        return res.status(400).json({
          message: "Name must be between 1 and 50 characters.",
        });
      }

      updates.name = name.trim();
    }

    // Validate bio
    if (bio !== undefined) {
      if (
        typeof bio !== "string" ||
        bio.length > 160
      ) {
        return res.status(400).json({
          message: "Bio cannot exceed 160 characters.",
        });
      }

      updates.bio = bio.trim();
    }

    // Validate profile picture
    if (profileImage !== undefined) {
      if (typeof profileImage !== "string") {
        return res.status(400).json({
          message: "Invalid profile picture.",
        });
      }

      if (profileImage.length > 7 * 1024 * 1024) {
        return res.status(400).json({
          message: "Profile picture must be smaller than 5 MB.",
        });
      }

      if (
        profileImage !== "" &&
        !/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(profileImage)
      ) {
        return res.status(400).json({
          message: "Only JPG, PNG, WEBP and GIF images are allowed.",
        });
      }

      updates.profileImage = profileImage;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        message: "No profile details provided.",
      });
    }

    const user = await User.findByIdAndUpdate(
      req.userId,
      { $set: updates },
      {
        new: true,
        runValidators: true,
      }
    ).select("-password");

    if (!user) {
      return res.status(404).json({
        message: "User not found.",
      });
    }

    res.json({
      message: "Profile updated successfully!",
      user,
    });
  } catch (error) {
    console.error("Profile update error:", error);

    res.status(500).json({
      message: "Unable to update profile.",
    });
  }
});

module.exports = router;
