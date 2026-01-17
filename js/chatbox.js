function goBack() {
  localStorage.setItem("currentPage", "dashboard");
  localStorage.setItem("activeNav", "dashboard");
  window.location.href = "../index.html";
}
async function sendMessage() {
  const input = document.getElementById("userInput");
  const message = input.value.trim();
  if (!message) return;

  // Hiển thị message người dùng
  addMessage(message, "user");
  input.value = "";

  // Hiển thị loading của AI
  const loadingMsg = addMessage("AI đang suy nghĩ...", "ai");

  try {
    const res = await fetch("http://localhost:3000/ai-chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        message: message
      })
    });

    if (!res.ok) throw new Error("Server error");

    const data = await res.json();

    // Thay loading bằng câu trả lời AI
    loadingMsg.innerText = data.reply;

  } catch (err) {
    console.error(err);
    loadingMsg.innerText = "Không thể kết nối tới AI server";
  }
}

/* =========================
   ADD MESSAGE
========================= */
function addMessage(text, role) {
  const chatBox = document.getElementById("chatMessages");
  const msg = document.createElement("div");

  msg.className = `msg ${role}`;
  msg.innerText = text;

  chatBox.appendChild(msg);
  chatBox.scrollTop = chatBox.scrollHeight;

  return msg;
}

/* =========================
   ENTER TO SEND
========================= */
document.getElementById("userInput").addEventListener("keydown", function (e) {
  if (e.key === "Enter") {
    sendMessage();
  }
});
