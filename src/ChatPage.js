import React, { useEffect, useState, useRef } from "react";
import { database, auth } from "./firebase";
import {
  ref,
  onValue,
  set,
  remove,
  push,
  get,
  query,
  orderByChild,
  limitToLast,
} from "firebase/database";
import { onAuthStateChanged, signOut } from "firebase/auth";
import AuthForm from "./components/AuthForm";
import Fuse from "fuse.js";
import OnlineUsers from "./components/OnlineUsers";
import "./Chat.css";

const importantKeywords = [
  "important", "announcement", "urgent", "reminder", "alert",
  "notice", "attention", "update", "breaking", "emergency",
  "critical", "warning", "please read", "heads up", "deadline",
  "event", "meeting", "schedule", "info", "information", "news", "changes"
];

const formatDateLabel = (timestamp) => {
  const today = new Date();
  const msgDate = new Date(timestamp);
  const msgDay = msgDate.toDateString();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (msgDay === today.toDateString()) return "Today";
  if (msgDay === yesterday.toDateString()) return "Yesterday";
  return msgDate.toLocaleDateString(undefined, {
    weekday: "long",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const sanitizeEmail = (email) => email.replace(/\./g, "_");

// Perspective API config - insert your API key here
const PERSPECTIVE_API_KEY = "AIzaSyBc5S4mIW79pe0isKNpm-y-E3MW4_Ef3BI";
const PERSPECTIVE_URL = `https://commentanalyzer.googleapis.com/v1alpha1/comments:analyze?key=${PERSPECTIVE_API_KEY}`;

async function checkToxicity(text) {
  try {
    const response = await fetch(PERSPECTIVE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        comment: { text },
        languages: ["en"],
        requestedAttributes: {
          TOXICITY: {},
          SEVERE_TOXICITY: {},
          INSULT: {},
          PROFANITY: {},
        },
      }),
    });
    const data = await response.json();
    if (data.attributeScores) {
      return Object.values(data.attributeScores).some(
        (attr) => attr.summaryScore.value >= 0.5
      );
    }
    return false;
  } catch (error) {
    console.error("Perspective API error:", error);
    // Fail-safe: allow message if API call fails
    return false;
  }
};

function ChatPage() {
  const [content, setContent] = useState("");
  const [messages, setMessages] = useState([]);
  const [filteredMessages, setFilteredMessages] = useState([]);
  const [user, setUser] = useState(null);
  const [error, setError] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [autoAnswer, setAutoAnswer] = useState(null);
  const [typingUsers, setTypingUsers] = useState([]);
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [editingContent, setEditingContent] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const messagesEndRef = useRef(null);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      if (currentUser) {
        setUser(currentUser);
        const userRef = ref(database, `onlineUsers/${currentUser.uid}`);
        set(userRef, { email: currentUser.email });

        const handleUnload = () => remove(userRef);
        window.addEventListener("beforeunload", handleUnload);

        return () => {
          window.removeEventListener("beforeunload", handleUnload);
          remove(userRef);
        };
      } else {
        setUser(null);
      }
    });

    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    const messagesRef = query(
      ref(database, "messages"),
      orderByChild("timestamp"),
      limitToLast(100)
    );

    const unsubscribe = onValue(messagesRef, async (snapshot) => {
      const data = snapshot.val();
      let loadedMessages = data
        ? Object.entries(data)
            .map(([id, msg]) => (msg && msg.timestamp ? { id, ...msg } : null))
            .filter(Boolean)
        : [];

      setMessages(loadedMessages);
      setFilteredMessages(loadedMessages);

      if (user) {
        loadedMessages.forEach((msg) => {
          if (!msg.readBy || !msg.readBy[user.email]) {
            const readRef = ref(database, `messages/${msg.id}/readBy/${sanitizeEmail(user.email)}`);
            set(readRef, true);
          }
        });
      }
    });

    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [filteredMessages]);

  useEffect(() => {
    if (!user) return;
    const typingRef = ref(database, "typing");
    const unsubscribe = onValue(typingRef, (snapshot) => {
      const data = snapshot.val() || {};
      const othersTyping = Object.keys(data).filter((email) => email !== sanitizeEmail(user.email));
      setTypingUsers(othersTyping);
    });
    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    const fuse = new Fuse(messages, {
      keys: ["content", "user"],
      threshold: 0.3,
    });
    if (searchQuery.trim()) {
      const results = fuse.search(searchQuery).map((result) => result.item);
      setFilteredMessages(results);
    } else {
      setFilteredMessages(messages);
    }
  }, [searchQuery, messages]);

  // Send message with toxicity check and auto-answer
  const sendMessage = async () => {
    if (!user || !content.trim()) {
      setError("Please log in and enter a message.");
      return;
    }

    setError("");
    setAutoAnswer(null);

    try {
      // 1. Toxicity check
      const isToxic = await checkToxicity(content.trim());
      if (isToxic) {
        setError("Message rejected due to toxic content.");
        return;
      }

      // 2. Push user's message to Firebase
      const newMsgRef = await push(ref(database, "messages"), {
        user: user.email,
        content: content.trim(),
        timestamp: Date.now(),
        ...(replyTo ? { answerTo: replyTo } : {}),
      });

      // 3. Load all messages to find answered questions for auto-answer
      const snapshot = await get(ref(database, "messages"));
      const allMessages = snapshot.val() || {};

      // Build array of messages with ids
      const messagesArray = Object.entries(allMessages)
        .map(([id, msg]) => (msg && msg.timestamp ? { id, ...msg } : null))
        .filter(Boolean);

      // Extract messages that are questions answered by others
      const answeredQuestions = messagesArray.filter((q) =>
        messagesArray.some((m) => m.answerTo === q.id)
      );

      // Fuse.js search on answered questions
      const fuse = new Fuse(answeredQuestions, { keys: ["content"], threshold: 0.4 });
      const matches = fuse.search(content.trim());

      if (matches.length > 0) {
        const matchedQuestion = matches[0].item;
        // Find the answer message to that question
        const matchedAnswer = messagesArray.find((m) => m.answerTo === matchedQuestion.id);
        if (matchedAnswer) {
          // Post AutoBot reply
          await push(ref(database, "messages"), {
            user: "AutoBot",
            content: matchedAnswer.content,
            timestamp: Date.now(),
            answerTo: newMsgRef.key,
          });

          setAutoAnswer(matchedAnswer.content);
        }
      }

      // Clear input and reply state
      setContent("");
      setReplyTo(null);

      // Remove typing indicator
      remove(ref(database, `typing/${sanitizeEmail(user.email)}`));
    } catch (err) {
      setError("Network or Firebase error: " + err.message);
      console.error(err);
    }
  };

  const handleTyping = (e) => {
    setContent(e.target.value);
    if (user) {
      const typingRef = ref(database, `typing/${sanitizeEmail(user.email)}`);
      if (e.target.value.trim()) {
        set(typingRef, true);
      } else {
        remove(typingRef);
      }
    }
  };

  const handleSaveEdit = async (id) => {
    if (!editingContent.trim()) return;
    try {
      await set(ref(database, `messages/${id}/content`), editingContent.trim());
      setEditingMessageId(null);
      setEditingContent("");
    } catch (err) {
      console.error("Edit failed:", err);
    }
  };

  const handleDeleteMessage = async (id) => {
    const confirmDelete = window.confirm("Are you sure you want to delete this message?");
    if (!confirmDelete) return;
    try {
      await set(ref(database, `messages/${id}/deleted`), true);
    } catch (err) {
      console.error("Delete failed:", err);
    }
  };

  const isHighlighted = (text) =>
    typeof text === "string" &&
    importantKeywords.some((word) => text.toLowerCase().includes(word));

  const findOriginalMessage = (id) => messages.find((msg) => msg.id === id);

  const getReadByList = (readBy) => {
    if (!readBy) return [];
    return Object.keys(readBy).map((emailKey) => emailKey.replace(/_/g, "."));
  };

  return !user ? (
    <AuthForm onAuth={setUser} />
  ) : (
    <div className="app-container">
      <aside className="sidebar">
        <div className="user-info">
          <div className="avatar">{user.email.charAt(0).toUpperCase()}</div>
          <div className="email">{user.email}</div>
          <button
            className="logout-btn"
            onClick={() => {
              const userId = auth.currentUser?.uid;
              if (userId) {
                remove(ref(database, `onlineUsers/${userId}`));
              }
              signOut(auth);
            }}
          >
            Logout
          </button>
        </div>
        <OnlineUsers />
      </aside>

      <main className="chat-main">
        <header className="chat-header">
          <h2>Smart Community Chat</h2>
          {replyTo && (
            <div className="reply-banner">
              Replying to: <em>{findOriginalMessage(replyTo)?.content || "Original message"}</em>
              <button
                onClick={() => setReplyTo(null)}
                className="cancel-reply-btn"
                aria-label="Cancel reply"
              >
                ×
              </button>
            </div>
          )}
        </header>

        <div className="chat-search-container">
          <input
            type="text"
            placeholder="🔍 Search messages..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="chat-search-input"
          />
        </div>

        <section className="chat-messages" tabIndex="0">
          {filteredMessages.length === 0 ? (
            <p className="no-messages">No messages found.</p>
          ) : (
            (() => {
              let lastDate = null;
              return filteredMessages.map((msg) => {
                const { id, user: sender, content, answerTo, timestamp, deleted, readBy } = msg;
                if (!timestamp) return null;
                const isCurrentUser = sender === user.email;
                const isBot = sender === "AutoBot";
                const msgDate = new Date(timestamp).toDateString();
                const showDateLabel = msgDate !== lastDate;
                lastDate = msgDate;

                const readers = getReadByList(readBy).filter((email) => email !== sender);

                return (
                  <React.Fragment key={id}>
                    {showDateLabel && (
                      <div className="date-separator">
                        <span>{formatDateLabel(timestamp)}</span>
                      </div>
                    )}
                    <div
                      className={`message-bubble ${
                        isCurrentUser ? "my-message" : isBot ? "bot-message" : "other-message"
                      } ${isHighlighted(content) ? "highlighted" : ""}`}
                    >
                      <div className="message-header">
                        <strong>{sender}</strong>
                        {isHighlighted(content) && <span className="highlight-star">★</span>}
                      </div>

                      {editingMessageId === id ? (
                        <div className="message-edit-box">
                          <input
                            type="text"
                            value={editingContent}
                            onChange={(e) => setEditingContent(e.target.value)}
                            onKeyDown={(e) => e.key === "Enter" && handleSaveEdit(id)}
                            className="edit-input"
                          />
                          <button onClick={() => handleSaveEdit(id)} className="save-edit-btn">
                            ✅
                          </button>
                          <button
                            onClick={() => setEditingMessageId(null)}
                            className="cancel-edit-btn"
                          >
                            ✖️
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="message-content">{deleted ? <em>[message deleted]</em> : content}</div>
                          <div className="message-footer">
                            <span className="message-timestamp">
                              {new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </div>
                        </>
                      )}

                      {answerTo && (
                        <div className="reply-to">
                          ↪ replying to: <em>{findOriginalMessage(answerTo)?.content || "message"}</em>
                        </div>
                      )}

                      {!deleted && (
                        <div className="message-actions">
                          <button className="reply-btn" onClick={() => setReplyTo(id)}>
                            Reply
                          </button>
                          {isCurrentUser && editingMessageId !== id && (
                            <>
                              <button
                                className="edit-btn"
                                onClick={() => {
                                  setEditingMessageId(id);
                                  setEditingContent(content);
                                }}
                              >
                                ✏️ Edit
                              </button>
                              <button className="delete-btn" onClick={() => handleDeleteMessage(id)}>
                                🗑️ Delete
                              </button>
                            </>
                          )}
                        </div>
                      )}

                      {isCurrentUser && !deleted && (
                        <div className="read-status">
                          {readers.length > 0 ? (
                            <span className="double-tick">✅</span>
                          ) : (
                            <span className="single-tick">✔️</span>
                          )}
                        </div>
                      )}
                    </div>
                  </React.Fragment>
                );
              });
            })()
          )}

          {typingUsers.length > 0 && <div className="typing-indicator">{typingUsers.join(", ")} is typing...</div>}

          <div ref={messagesEndRef} />
        </section>

        <footer className="chat-input-area">
          {error && <div className="error-msg">{error}</div>}
          {autoAnswer && (
            <div className="auto-answer">
              🤖 Auto Answer: <strong>{autoAnswer}</strong>
            </div>
          )}
          <div className="input-row">
            <input
              type="text"
              placeholder="Type your message..."
              value={content}
              onChange={handleTyping}
              onKeyDown={(e) => e.key === "Enter" && sendMessage()}
              aria-label="Message input"
            />
            <button onClick={sendMessage} aria-label="Send message">
              Send
            </button>
          </div>
        </footer>
      </main>
    </div>
  );
}

export default ChatPage;
