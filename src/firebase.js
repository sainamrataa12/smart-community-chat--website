// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
import { getAuth } from "firebase/auth";
import { getDatabase } from "firebase/database";

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyCmsilh6AgGtov7ZRHX4XXylhxgH-6NJng",
  authDomain: "smart-chat-74639.firebaseapp.com",
  projectId: "smart-chat-74639",
  storageBucket: "smart-chat-74639.firebasestorage.app",
  messagingSenderId: "263197739344",
  appId: "1:263197739344:web:e4616476d44b83a205c455",
  measurementId: "G-06BHF7LM2M"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);

// Initialize and export auth and database
export const auth = getAuth(app);
export const database = getDatabase(app);
