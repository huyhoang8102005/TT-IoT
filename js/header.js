// ======================= IMPORT FIREBASE =======================
import {
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

import { db } from "../firebase/auth.js";


// ======================= BIẾN LƯU TRẠNG THÁI =======================
// Lấy lần cuối user đã xem thông báo từ localStorage (giữ được sau khi F5)
let lastSeenTimestamp = Number(localStorage.getItem("notifyLastSeen") || 0);
// Số thông báo chưa đọc (tính lại mỗi lần snapshot)
let unreadCount = 0;
const plantNameMap = {};

// ======================= LẤY NGÀY HÔM NAY (LOCAL TIME) =======================
function getTodayRange() {
  const now = new Date();

  const start = new Date(now);
  start.setHours(0, 0, 0, 0);

  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  return { start, end };
}

// LAY TEN CAY THEO ID 
function startPlantNameListener() {
  const plantsRef = collection(db, "plants");

  onSnapshot(plantsRef, (snap) => {
    snap.forEach((docSnap) => {
      const p = docSnap.data();
      plantNameMap[docSnap.id] = p.name || "Không tên";
    });
  });
}
// ======================= UPDATE BADGE =======================
function updateBadge() {
  const badge = document.getElementById("notifyBadge");
  if (!badge) return;

  if (unreadCount > 0) {
    badge.textContent = unreadCount;
    badge.style.display = "inline-block";
    badge.classList.add("show");
  } else {
    badge.style.display = "none";
    badge.classList.remove("show");
  }
}


// ======================= LẮNG NGHE THÔNG BÁO REALTIME =======================
export function startNotificationListener() {
  const { start, end } = getTodayRange();
  const colRef = collection(db, "watering_history");

  const qRef = query(
    colRef,
    where("timestamp", ">=", start),
    where("timestamp", "<=", end),
    orderBy("timestamp", "desc"),
    limit(10)
  );

  onSnapshot(qRef, (snapshot) => {
    const list  = document.getElementById("notifyList");
    if (!list) return;

    list.innerHTML = "";

    // Không có log hôm nay
    if (snapshot.size === 0) {
      unreadCount = 0;
      updateBadge();

      list.innerHTML = `
        <div class="notify-item">Hôm nay chưa có thông báo</div>
        <div class="notify-footer" onclick="goToHistory()">Xem lịch sử →</div>
      `;
      return;
    }

    // Tính lại số chưa đọc từ đầu cho snapshot này
    let newUnread = 0;

    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const timeMs = data.timestamp.toDate().getTime(); 

      // Nếu log này mới hơn lần cuối user xem → tính là chưa đọc
      if (timeMs > lastSeenTimestamp) {
        newUnread++;
      }

      const timeStr = data.timestamp.toDate().toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
      });

      const item = document.createElement("div");
      item.className = "notify-item";
      const plantName = plantNameMap[data.plantId] || data.plantId;
      item.textContent = `Cây ${plantName} đã tưới lúc ${timeStr}`;
      list.appendChild(item);
    });

    // Footer "Xem lịch sử"
    const footer = document.createElement("div");
    footer.className = "notify-footer";
    footer.textContent = "Xem lịch sử →";
    footer.onclick = () => goToHistory();
    list.appendChild(footer);

    // Cập nhật số chưa đọc & badge
    unreadCount = newUnread;
    updateBadge();
  });
}


// ======================= MỞ / ĐÓNG DROPDOWN =======================
window.toggleNotifyDropdown = function () {
  const dropdown = document.getElementById("notifyDropdown");
  if (!dropdown) return;

  const isOpening = !dropdown.classList.contains("show");
  dropdown.classList.toggle("show");

  if (isOpening) {
    lastSeenTimestamp = Date.now();
    localStorage.setItem("notifyLastSeen", String(lastSeenTimestamp));
    unreadCount = 0;
    updateBadge();
  }
};


// ======================= ĐI ĐẾN TRANG LỊCH SỬ =======================
window.goToHistory = function () {
  const dropdown = document.getElementById("notifyDropdown");
  if (dropdown) dropdown.classList.remove("show");

  if (typeof loadPage === "function") {
    loadPage("history");
  }
};


// ======================= AUTO START LISTENER =======================
window.addEventListener("DOMContentLoaded", () => {
  startPlantNameListener();
  startNotificationListener();
  const logoBtn = document.querySelector(".header-left");
  if (logoBtn) {
    logoBtn.onclick = function () {
      // 1. Lưu trạng thái active là dashboard
      localStorage.setItem("activeNav", "dashboard");

      // 2. Cập nhật giao diện menu ngay lập tức (nếu hàm setActive có sẵn)
      if (typeof setActive === "function") {
        setActive("dashboard");
      }

      // 3. Chuyển hướng về trang Dashboard
      if (typeof loadPage === "function") {
        loadPage("dashboard");
      } else {
        // Fallback nếu không dùng router
        window.location.href = "index.html"; 
      }
    };
  }
  
  // Ngăn click chuông lan ra document
  document.querySelector(".notify-wrapper")
    ?.addEventListener("click", (e) => {
      e.stopPropagation();
    });

  // Ngăn click trong dropdown làm đóng
  document.getElementById("notifyDropdown")
    ?.addEventListener("click", (e) => {
      e.stopPropagation();
    });
});
// ======================= CLICK OUTSIDE TO CLOSE =======================
document.addEventListener("click", (e) => {
  const dropdown = document.getElementById("notifyDropdown");
  const bell = document.querySelector(".notify-wrapper");

  if (!dropdown || !bell) return;

  // Nếu click KHÔNG nằm trong chuông và KHÔNG nằm trong dropdown
  if (
    !dropdown.contains(e.target) &&
    !bell.contains(e.target)
  ) {
    dropdown.classList.remove("show");
  }
});
