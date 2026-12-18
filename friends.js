
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const Post = require("../models/Post");
const User = require("../models/User");
const FriendRequest = require("../models/FriendRequest");

const router = express.Router();

// Fields that are safe to display to other users
const publicUserFields = "name email bio profileImage";

// Verify logged-in user
function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      message: "Please log in first",
    });
  }

  if (!process.env.JWT_SECRET) {
    return res.status(500).json({
      message: "Server authentication is not configured",
    });
  }

  const token = authHeader.slice(7).trim();

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const userId = decoded.userId || decoded.id || decoded._id;

    if (!userId || !mongoose.isValidObjectId(userId)) {
      return res.status(401).json({
        message: "Invalid authentication token",
      });
    }

    req.userId = userId;
    next();
  } catch (error) {
    return res.status(401).json({
      message: "Invalid or expired token",
    });
  }
}

// Search for other registered users
router.get("/users", verifyToken, async (req, res) => {
  try {
    const search =
      typeof req.query.search === "string"
        ? req.query.search.trim()
        : "";

    if (!search) {
      return res.json({ users: [] });
    }

    const safeSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const users = await User.find({
      _id: { $ne: req.userId },
      $or: [
        { name: { $regex: safeSearch, $options: "i" } },
        { email: { $regex: safeSearch, $options: "i" } },
      ],
    })
      .select(publicUserFields)
      .limit(20);

    res.json({ users });
  } catch (error) {
    console.error("User search error:", error);
    res.status(500).json({ message: "Unable to search users" });
  }
});

// Get another user's profile, friends and posts
router.get("/users/:userId/profile", verifyToken, async (req, res) => {
  try {
    const userId = req.params.userId;

    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({
        message: "Invalid user ID",
      });
    }

    if (String(userId) === String(req.userId)) {
      return res.status(400).json({
        message: "Use your own profile page to view your profile",
      });
    }

    const user = await User.findById(userId)
      .select(publicUserFields)
      .populate("friends", publicUserFields);

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    const posts = await Post.find({ author: userId })
      .populate("author", publicUserFields)
      .sort({ createdAt: -1 })
      .limit(50)
      .allowDiskUse(true);

    return res.json({
      user,
      posts,
    });
  } catch (error) {
    console.error("Other user profile error:", error);
    return res.status(500).json({
      message: "Unable to fetch user profile",
    });
  }
});

// Send a friend request
router.post("/requests/:userId", verifyToken, async (req, res) => {
  try {
    const receiverId = req.params.userId;

    if (!mongoose.isValidObjectId(receiverId)) {
      return res.status(400).json({
        message: "Invalid user ID",
      });
    }

    if (String(receiverId) === String(req.userId)) {
      return res.status(400).json({
        message: "You cannot send a request to yourself",
      });
    }

    const receiver = await User.findById(receiverId);

    if (!receiver) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    const currentUser = await User.findById(req.userId);

    if (!currentUser) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    if (
      currentUser.friends.some(
        (id) => String(id) === String(receiverId)
      )
    ) {
      return res.status(400).json({
        message: "You are already friends",
      });
    }

    const existingRequest = await FriendRequest.findOne({
      $or: [
        {
          sender: req.userId,
          receiver: receiverId,
          status: "pending",
        },
        {
          sender: receiverId,
          receiver: req.userId,
          status: "pending",
        },
        {
          sender: req.userId,
          receiver: receiverId,
          status: "accepted",
        },
        {
          sender: receiverId,
          receiver: req.userId,
          status: "accepted",
        },
      ],
    });

    if (existingRequest) {
      return res.status(400).json({
        message: "A request already exists or you are already friends",
      });
    }

    const request = await FriendRequest.create({
      sender: req.userId,
      receiver: receiverId,
    });

    res.status(201).json({
      message: "Friend request sent successfully!",
      request,
    });
  } catch (error) {
    console.error("Send request error:", error);
    res.status(500).json({
      message: "Unable to send friend request",
    });
  }
});

// Get received friend requests
router.get("/requests/received", verifyToken, async (req, res) => {
  try {
    const requests = await FriendRequest.find({
      receiver: req.userId,
      status: "pending",
    })
      .populate("sender", publicUserFields)
      .sort({ createdAt: -1 });

    res.json({ requests });
  } catch (error) {
    console.error("Received requests error:", error);
    res.status(500).json({
      message: "Unable to fetch requests",
    });
  }
});

// Get sent friend requests
router.get("/requests/sent", verifyToken, async (req, res) => {
  try {
    const requests = await FriendRequest.find({
      sender: req.userId,
      status: "pending",
    })
      .populate("receiver", publicUserFields)
      .sort({ createdAt: -1 });

    res.json({ requests });
  } catch (error) {
    console.error("Sent requests error:", error);
    res.status(500).json({
      message: "Unable to fetch sent requests",
    });
  }
});

// Accept or reject a friend request
router.patch("/requests/:requestId/respond", verifyToken, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.requestId)) {
      return res.status(400).json({
        message: "Invalid request ID",
      });
    }

    const { action } = req.body || {};

    if (!["accept", "reject"].includes(action)) {
      return res.status(400).json({
        message: "Action must be accept or reject",
      });
    }

    const request = await FriendRequest.findOne({
      _id: req.params.requestId,
      receiver: req.userId,
      status: "pending",
    });

    if (!request) {
      return res.status(404).json({
        message: "Pending friend request not found",
      });
    }

    if (action === "accept") {
      await User.findByIdAndUpdate(request.sender, {
        $addToSet: { friends: request.receiver },
      });

      await User.findByIdAndUpdate(request.receiver, {
        $addToSet: { friends: request.sender },
      });

      request.status = "accepted";
    } else {
      request.status = "rejected";
    }

    await request.save();

    res.json({
      message:
        action === "accept"
          ? "Friend request accepted!"
          : "Friend request rejected!",
      request,
    });
  } catch (error) {
    console.error("Respond request error:", error);
    res.status(500).json({
      message: "Unable to respond to friend request",
    });
  }
});

// Remove an existing friend
router.delete("/:userId", verifyToken, async (req, res) => {
  try {
    const friendId = req.params.userId;

    if (!mongoose.isValidObjectId(friendId)) {
      return res.status(400).json({
        message: "Invalid user ID",
      });
    }

    if (String(friendId) === String(req.userId)) {
      return res.status(400).json({
        message: "You cannot remove yourself",
      });
    }

    const currentUser = await User.findById(req.userId);

    if (!currentUser) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    const isFriend = currentUser.friends.some(
      (id) => String(id) === String(friendId)
    );

    if (!isFriend) {
      return res.status(400).json({
        message: "This user is not in your friends list",
      });
    }

    const friend = await User.findById(friendId);

    if (!friend) {
      return res.status(404).json({
        message: "Friend not found",
      });
    }

    await User.updateMany(
      {
        _id: { $in: [req.userId, friendId] },
      },
      {
        $pull: {
          friends: { $in: [req.userId, friendId] },
        },
      }
    );

    await FriendRequest.deleteMany({
      status: "accepted",
      $or: [
        { sender: req.userId, receiver: friendId },
        { sender: friendId, receiver: req.userId },
      ],
    });

    return res.status(200).json({
      message: "Friend removed successfully!",
    });
  } catch (error) {
    console.error("Remove friend error:", error);
    return res.status(500).json({
      message: "Unable to remove friend",
    });
  }
});

// Get accepted friends with profile details
router.get("/friends", verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.userId)
      .populate("friends", publicUserFields);

    res.json({
      friends: user ? user.friends : [],
    });
  } catch (error) {
    console.error("Friends fetch error:", error);
    res.status(500).json({
      message: "Unable to fetch friends",
    });
  }
});

module.exports = router;
