const socket = io();

let userName = null;
let userId = null;
let currentRoom = "Global";
let inChatView = false;
let typingHideTimer = null;
let typingEmitTimer = null;
let typingFromId = null;
let googleClientId = null;

const messageInput = document.getElementById("message");
const sendBtn = document.getElementById("sendBtn");
const chatBox = document.getElementById("chatBox");
const roomInput = document.getElementById("roomInput");
const joinBtn = document.getElementById("joinBtn");
const userInfo = document.getElementById("userInfo");
const signOutBtn = document.getElementById("signOutBtn");
const roomHistoryList = document.getElementById("roomHistoryList");
const setupRoomPickerWrap = document.getElementById("setupRoomPickerWrap");
const setupRoomDropdownBtn = document.getElementById("setupRoomDropdownBtn");
const setupRoomDropdown = document.getElementById("setupRoomDropdown");
const setupRoomChipText = document.getElementById("setupRoomChipText");
const setupView = document.getElementById("setupView");
const chatView = document.getElementById("chatView");
const usernameDisplay = document.getElementById("usernameDisplay");
const roomChipText = document.getElementById("roomChipText");
const roomDropdownBtn = document.getElementById("roomDropdownBtn");
const roomDropdown = document.getElementById("roomDropdown");
const enterNewChatroomBtn = document.getElementById("enterNewChatroomBtn");
const typingIndicator = document.getElementById("typingIndicator");

const CLIENT_ID = googleClientId || "974910001474-nj909gjr3l1hi7d7mrnav2prrhse82qm.apps.googleusercontent.com";

const LOCKED_ROOM_NAME = "Global";

const RECENT_MESSAGE_LIMIT = 10;

async function loadRecentRoomMessages(roomName) {
  if (!roomName) return;
  try {
    const res = await fetch(
      `/room-messages?room=${encodeURIComponent(roomName)}&limit=${RECENT_MESSAGE_LIMIT}`
    );
    if (!res.ok) throw new Error("room messages request failed");
    const messages = await res.json();
    for (const m of messages) {
      appendChatMessage({
        room: m.room,
        user: m.user,
        text: m.text,
        userId: m.userId,
      });
    }
  } catch (err) {
    console.error("loadRecentRoomMessages:", err);
  }
}

function normalizeHistoryRooms(rooms) {
  const fromApi = Array.isArray(rooms) ? rooms : [];
  const others = [...new Set(fromApi)].filter((r) => r !== LOCKED_ROOM_NAME);
  return [LOCKED_ROOM_NAME, ...others];
}

function decodeJwt(token) {
  const base64Url = token.split(".")[1];
  const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  const jsonPayload = decodeURIComponent(
    atob(base64)
      .split("")
      .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
      .join("")
  );
  return JSON.parse(jsonPayload);
}

function setHeaderDropdownOpen(open) {
  roomDropdown.hidden = !open;
  roomDropdownBtn.setAttribute("aria-expanded", open ? "true" : "false");
}

function setSetupDropdownOpen(open) {
  if (!setupRoomDropdown || !setupRoomDropdownBtn) return;
  setupRoomDropdown.hidden = !open;
  setupRoomDropdownBtn.setAttribute("aria-expanded", open ? "true" : "false");
}

function closeAllRoomDropdowns() {
  setHeaderDropdownOpen(false);
  setSetupDropdownOpen(false);
}

function refreshSetupGoogleVisibility(options = {}) {
  const { forceShowGoogle = false } = options;
  const showGoogle = !userName || forceShowGoogle;
  setupView.classList.toggle("setup--hide-google", !showGoogle);
}

function showSetupView(options = {}) {
  inChatView = false;
  setupView.hidden = false;
  chatView.hidden = true;
  refreshSetupGoogleVisibility(options);
  persistAuthState();
}

function showChatView() {
  inChatView = true;
  setupView.hidden = true;
  chatView.hidden = false;
  persistAuthState();
  requestAnimationFrame(() => {
    messageInput.focus();
    chatBox.scrollTop = chatBox.scrollHeight;
  });
}

function persistAuthState() {
  if (userId && userName) {
    localStorage.setItem(
      "chatAppAuth",
      JSON.stringify({ userId, userName, currentRoom, inChat: inChatView })
    );
  }
}

function updateHeaderChips() {
  usernameDisplay.textContent = userName || "—";
  roomChipText.textContent = inChatView && currentRoom ? currentRoom : "—";
  if (setupRoomChipText) {
    setupRoomChipText.textContent = userName && currentRoom ? currentRoom : "—";
  }
}

function updateUIForAuth() {
  const signedIn = Boolean(userName);
  sendBtn.disabled = !signedIn;
  joinBtn.disabled = !signedIn;
  roomInput.disabled = !signedIn;
  signOutBtn.hidden = !signedIn;

  if (signedIn) {
    userInfo.textContent = `Signed in as ${userName}`;
    if (setupRoomPickerWrap) setupRoomPickerWrap.hidden = false;
  } else {
    userInfo.textContent = "Sign in with Google, then enter a room.";
    clearRoomHistory();
    if (setupRoomPickerWrap) setupRoomPickerWrap.hidden = true;
    setSetupDropdownOpen(false);
    showSetupView();
  }
  updateHeaderChips();
}

function loadAuthState() {
  const stored = localStorage.getItem("chatAppAuth");
  if (!stored) return false;

  try {
    const data = JSON.parse(stored);
    if (data.userId && data.userName) {
      userId = data.userId;
      userName = data.userName;
      if (data.currentRoom) currentRoom = data.currentRoom;
      updateUIForAuth();
      if (data.inChat) {
        socket.emit("join_room", { roomName: currentRoom, userId, userName });
        showChatView();
        chatBox.innerHTML = "";
        loadRecentRoomMessages(currentRoom).then(() => {
          appendSystemMessage(`Back in ${currentRoom}`);
        });
      } else {
        showSetupView();
      }
      fetchRoomHistory();
      updateHeaderChips();
      return true;
    }
  } catch {
    localStorage.removeItem("chatAppAuth");
  }
  return false;
}

function clearRoomHistory() {
  const empty = '<div class="room-history-empty">No rooms yet.</div>';
  roomHistoryList.innerHTML = empty;
  const setupList = document.getElementById("setupRoomHistoryList");
  if (setupList) setupList.innerHTML = empty;
}

function isRoomHistoryLocked(roomName) {
  return roomName === LOCKED_ROOM_NAME;
}

function renderRoomHistoryInto(container, rooms) {
  container.innerHTML = "";
  rooms.forEach((roomName) => {
    const locked = isRoomHistoryLocked(roomName);
    const row = document.createElement("div");
    row.className =
      "room-chip" +
      (roomName === currentRoom ? " active" : "") +
      (locked ? " room-chip--locked" : "");
    row.setAttribute("role", "button");
    row.tabIndex = 0;
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        row.click();
      }
    });

    const label = document.createElement("span");
    label.textContent = roomName;
    label.style.flex = "1";
    label.style.minWidth = "0";
    label.style.overflow = "hidden";
    label.style.textOverflow = "ellipsis";

    row.addEventListener("click", (e) => {
      if (e.target.closest(".room-chip-remove")) return;
      if (roomName === currentRoom) {
        closeAllRoomDropdowns();
        return;
      }
      currentRoom = roomName;
      socket.emit("join_room", { roomName, userId, userName });
      chatBox.innerHTML = "";
      void (async () => {
        await loadRecentRoomMessages(roomName);
        appendSystemMessage(`Joined ${roomName}`);
      })();
      if (!inChatView) showChatView();
      fetchRoomHistory();
      updateHeaderChips();
      closeAllRoomDropdowns();
    });

    row.appendChild(label);
    if (!locked) {
      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "room-chip-remove";
      removeButton.setAttribute("aria-label", `Delete ${roomName} from history`);
      removeButton.title = "Remove from chatroom history";
      removeButton.innerHTML = '<span class="history-cross" aria-hidden="true">×</span>';
      removeButton.addEventListener("click", async (event) => {
        event.stopPropagation();
        await deleteRoomHistory(roomName);
        if (roomName === currentRoom && inChatView) {
          chatBox.innerHTML = "";
          showSetupView();
          updateHeaderChips();
        }
        fetchRoomHistory();
      });
      row.appendChild(removeButton);
    }
    container.appendChild(row);
  });
}

function renderRoomHistoryList(rooms) {
  const normalized = normalizeHistoryRooms(rooms);
  renderRoomHistoryInto(roomHistoryList, normalized);
  const setupList = document.getElementById("setupRoomHistoryList");
  if (setupList) {
    renderRoomHistoryInto(setupList, normalized);
  }
}

async function deleteRoomHistory(roomName) {
  if (!userId || !roomName || isRoomHistoryLocked(roomName)) return;
  try {
    await fetch(
      `/room-history?userId=${encodeURIComponent(userId)}&roomName=${encodeURIComponent(roomName)}`,
      { method: "DELETE" }
    );
  } catch (error) {
    console.error("Unable to delete room history:", error);
  }
}

async function fetchRoomHistory() {
  if (!userId) return;
  try {
    const response = await fetch(`/room-history?userId=${encodeURIComponent(userId)}`);
    if (!response.ok) throw new Error("Failed to load room history");
    const rooms = await response.json();
    renderRoomHistoryList(rooms);
  } catch (error) {
    console.error(error);
    renderRoomHistoryList([]);
  }
}

function appendSystemMessage(text) {
  const p = document.createElement("p");
  p.className = "msg-system";
  p.textContent = text;
  chatBox.appendChild(p);
  chatBox.scrollTop = chatBox.scrollHeight;
}

function appendChatMessage(data) {
  const isMe =
    data.userId != null && userId != null
      ? data.userId === userId
      : data.user === userName;
  const row = document.createElement("div");
  row.className = "msg-row " + (isMe ? "me" : "them");

  const label = document.createElement("div");
  label.className = "msg-label";
  const senderLabel = data.user || "Someone";
  label.textContent = isMe ? "You" : `${senderLabel} said:`;

  const bubble = document.createElement("div");
  bubble.className = "msg-bubble";
  bubble.textContent = data.text;

  row.appendChild(label);
  row.appendChild(bubble);
  chatBox.appendChild(row);
  chatBox.scrollTop = chatBox.scrollHeight;
}

function handleCredentialResponse(response) {
  const payload = decodeJwt(response.credential);
  userName = payload.name || payload.email || `User_${Math.floor(Math.random() * 1000)}`;
  userId = payload.email || payload.sub || userName;
  persistAuthState();
  updateUIForAuth();
  refreshSetupGoogleVisibility();
  socket.emit("join_room", { roomName: currentRoom, userId, userName });
  fetchRoomHistory();
}

window.onGoogleSignOut = function () {
  userName = null;
  userId = null;
  localStorage.removeItem("chatAppAuth");
  chatBox.innerHTML = "";
  updateUIForAuth();
};

roomDropdownBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  setSetupDropdownOpen(false);
  setHeaderDropdownOpen(roomDropdown.hidden);
});

setupRoomDropdownBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  setHeaderDropdownOpen(false);
  setSetupDropdownOpen(setupRoomDropdown.hidden);
});

enterNewChatroomBtn.addEventListener("click", async (e) => {
  e.stopPropagation();
  closeAllRoomDropdowns();
  showSetupView({ forceShowGoogle: true });
  if (setupRoomPickerWrap) setupRoomPickerWrap.hidden = false;
  await fetchRoomHistory();
  setSetupDropdownOpen(true);
  roomInput.focus();
});

document.addEventListener("click", (e) => {
  if (!roomDropdown.hidden && !e.target.closest(".room-pill")) {
    setHeaderDropdownOpen(false);
  }
  if (setupRoomDropdown && !setupRoomDropdown.hidden && !e.target.closest(".setup-room-pill")) {
    setSetupDropdownOpen(false);
  }
});

window.onload = async () => {
  try {
    const res = await fetch('/config');
    if (res.ok) {
      const config = await res.json();
      googleClientId = config.googleClientId;
    }
  } catch (err) {
    console.error('Failed to load config:', err);
  }

  google.accounts.id.initialize({
    client_id: googleClientId || "974910001474-nj909gjr3l1hi7d7mrnav2prrhse82qm.apps.googleusercontent.com",
    callback: handleCredentialResponse,
    auto_select: true,
  });

  google.accounts.id.renderButton(document.getElementById("googleSignInButton"), {
    theme: "filled_blue",
    size: "large",
    text: "signin_with",
    shape: "pill",
    width: 280,
  });

  const restored = loadAuthState();
  if (!restored) {
    updateUIForAuth();
    roomChipText.textContent = "—";
  }
};

joinBtn.addEventListener("click", async () => {
  if (!userName) {
    alert("Please sign in with Google first.");
    return;
  }

  const roomName = roomInput.value.trim() || "Global";
  currentRoom = roomName;
  socket.emit("join_room", { roomName, userId, userName });
  chatBox.innerHTML = "";
  await loadRecentRoomMessages(roomName);
  appendSystemMessage(`Joined ${roomName}`);
  showChatView();
  closeAllRoomDropdowns();
  fetchRoomHistory();
  updateHeaderChips();
  roomInput.value = "";
});

sendBtn.addEventListener("click", () => {
  if (!userName) {
    alert("Please sign in before sending.");
    return;
  }

  const msg = messageInput.value.trim();
  if (msg !== "") {
    socket.emit("send_message", {
      text: msg,
      user: userName,
      userId,
      room: currentRoom,
    });
    messageInput.value = "";
  }
});

messageInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendBtn.click();
  }
});

messageInput.addEventListener("input", () => {
  if (!userName || !inChatView) return;
  clearTimeout(typingEmitTimer);
  typingEmitTimer = setTimeout(() => {
    socket.emit("typing", { room: currentRoom, user: userName, userId });
  }, 120);
});

socket.on("receive_message", (data) => {
  if (data.room !== currentRoom) return;
  appendChatMessage(data);
});

socket.on("user_typing", ({ user, userId: typingUserId }) => {
  if (!user || !typingUserId || typingUserId === userId) return;
  typingFromId = typingUserId;
  typingIndicator.hidden = false;
  typingIndicator.textContent = `${user} is typing...`;
  clearTimeout(typingHideTimer);
  typingHideTimer = setTimeout(() => {
    hideTypingIndicator();
  }, 2500);
});

socket.on("user_stop_typing", ({ userId: stopId }) => {
  if (stopId != null && stopId === typingFromId) {
    hideTypingIndicator();
  }
});

function hideTypingIndicator() {
  typingFromId = null;
  typingIndicator.hidden = true;
  typingIndicator.textContent = "";
}

signOutBtn.addEventListener("click", () => {
  if (window.google && google.accounts && google.accounts.id) {
    google.accounts.id.disableAutoSelect();
  }
  window.onGoogleSignOut();
});
console.log("App initialized. Mission accomplished.");