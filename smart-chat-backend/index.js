require("dotenv").config();
const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser"); // Import body-parser
const admin = require("firebase-admin");
const axios = require("axios");
const path = require("path");
const fs = require("fs");
const Fuse = require("fuse.js");

const app = express();

// Middleware
app.use(cors());
app.use(bodyParser.json()); // Parse JSON bodies

// Load Firebase credentials
const serviceAccountPath = path.resolve(process.env.GOOGLE_APPLICATION_CREDENTIALS);
let serviceAccount;
try {
  const jsonContent = fs.readFileSync(serviceAccountPath, "utf8");
  serviceAccount = JSON.parse(jsonContent);
  console.log("✅ Loaded Firebase service account credentials");
} catch (err) {
  console.error("❌ Missing or invalid service account:", err.message);
  process.exit(1);
}

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  databaseURL: process.env.FIREBASE_DB_URL,
});

const db = admin.database();

// Perspective API setup
const PERSPECTIVE_API_KEY = process.env.PERSPECTIVE_API_KEY;
const PERSPECTIVE_URL = "https://commentanalyzer.googleapis.com/v1alpha1/comments:analyze";

async function checkToxicity(text) {
  try {
    const response = await axios.post(`${PERSPECTIVE_URL}?key=${PERSPECTIVE_API_KEY}`, {
      comment: { text },
      languages: ["en"],
      requestedAttributes: {
        TOXICITY: {},
        SEVERE_TOXICITY: {},
        INSULT: {},
        PROFANITY: {},
      },
    });

    return Object.entries(response.data.attributeScores).some(([attr, data]) => {
      const score = data.summaryScore.value;
      return score >= 0.5;
    });
  } catch (err) {
    console.error("❌ Perspective API error:", err.response?.data || err.message);
    return false; // Fail-safe: allow message if API fails
  }
}

// POST /message route
app.post("/message", async (req, res) => {
  console.log("➡️ Received POST /message");
  console.log("Request body:", req.body);

  if (!req.body) {
    return res.status(400).json({ error: "Missing JSON body" });
  }

  const { user, content, answerTo } = req.body;

  if (!user || !content) {
    return res.status(400).json({ error: "Missing user or content" });
  }

  // 1. Toxicity check
  const isToxic = await checkToxicity(content);
  if (isToxic) {
    console.log("🚫 Message blocked due to toxicity:", content);
    return res.status(403).json({ error: "Message rejected due to toxic content" });
  }

  // 2. Load all messages
  const snapshot = await db.ref("messages").once("value");
  const messages = snapshot.val() || {};
  const allMessages = Object.entries(messages).map(([id, msg]) => ({ id, ...msg }));

  // 3. Extract answered questions
  const answeredQuestions = allMessages.filter((q) =>
    allMessages.some((m) => m.answerTo === q.id)
  );

  const fuse = new Fuse(answeredQuestions, {
    keys: ["content"],
    threshold: 0.4,
  });

  let autoAnswer = null;
  let matchedQuestionId = null;

  const matches = fuse.search(content);
  if (matches.length > 0) {
    const matchedQuestion = matches[0].item;
    const matchedAnswer = allMessages.find((m) => m.answerTo === matchedQuestion.id);
    if (matchedAnswer) {
      autoAnswer = matchedAnswer.content;
      matchedQuestionId = matchedQuestion.id;
    }
  }

  // 4. Save user's original message
  const newMsgRef = await db.ref("messages").push({
    user,
    content,
    timestamp: Date.now(),
    ...(answerTo ? { answerTo } : {}),
  });

  console.log("✅ Saved message with id:", newMsgRef.key);

  // 5. AutoBot reply if match found
  if (autoAnswer && matchedQuestionId) {
    await db.ref("messages").push({
      user: "AutoBot",
      content: autoAnswer,
      timestamp: Date.now(),
      answerTo: newMsgRef.key,
    });
    console.log("🤖 AutoBot replied with:", autoAnswer);
  }

  return res.json({
    success: true,
    id: newMsgRef.key,
    autoAnswer,
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
