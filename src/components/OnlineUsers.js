// components/OnlineUsers.js
import React, { useEffect, useState } from "react";
import { ref, onValue } from "firebase/database";
import { database } from "../firebase";
import "./OnlineUsers.css";

const OnlineUsers = () => {
  const [users, setUsers] = useState([]);

  useEffect(() => {
    const usersRef = ref(database, "onlineUsers");
    const unsubscribe = onValue(usersRef, (snapshot) => {
      const data = snapshot.val();
      const userList = data
        ? Object.values(data).filter((user) => user.email)
        : [];
      setUsers(userList);
    });
    return () => unsubscribe();
  }, []);

  return (
    <div className="online-users">
      <h4>🟢 Online Users</h4>
      <ul>
        {users.map((user, idx) => (
          <li key={idx} className="online-user-item">
            {user.email}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default OnlineUsers;
