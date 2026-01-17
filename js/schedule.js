// ======================= FIREBASE IMPORT =======================
import { db } from "../firebase/auth.js";
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  updateDoc,
  doc,
  getDocs,
  where,
  limit
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

// ======================= MQTT GLOBAL IMPORT =======================
import { mqttPublish, mqttSub, MQTTEvents } from "../mqtt/mqtt.js";

// ======================= DATA =======================
let localScheduleData = [];
const PER_PAGE = 4;
let currentPage = 1;

const pendingRequests = {};

// ======================= SIMPLE UI (loading + notification) =======================

function showPlantLoading(message = "Đang xử lý...") {
  const modal = document.getElementById("notificationModal");
  const titleEl = document.getElementById("notifyTitle");
  const msgEl = document.getElementById("notifyMessage");
  if (!modal || !titleEl || !msgEl) return;

  titleEl.innerText = "Đang xử lý";
  msgEl.innerText = message;

  modal.classList.add("show");
  modal.classList.add("loading-lock");
}

function showPlantNotification(
  message,
  title = "Thông báo",
  type = "success" // success | error | warning
) {
  const modal = document.getElementById("notificationModal");
  const titleEl = document.getElementById("notifyTitle");
  const msgEl = document.getElementById("notifyMessage");
  if (!modal || !titleEl || !msgEl) return;

  // reset trạng thái cũ
  modal.classList.remove("success", "error", "warning");

  modal.classList.add(type);

  titleEl.innerText = title;
  msgEl.innerText = message;

  modal.classList.remove("loading-lock");
  modal.classList.add("show");
}


function hideNotify() {
  const modal = document.getElementById("notificationModal");
  if (!modal) return;
  modal.classList.remove("show");
  modal.classList.remove("loading-lock");
}

window.closeNotification = function () {
  hideNotify();
};

function newRequestId() {
  return "req_" + Date.now() + "_" + Math.random().toString(16).slice(2);
}

// ======================= INIT PAGE =======================
window.initSchedulePage = function () {
  const plantsRef = collection(db, "plants");

  onSnapshot(plantsRef, (snapshot) => {
    localScheduleData = [];

    snapshot.forEach((docSnap) => {
      localScheduleData.push({ id: docSnap.id, ...docSnap.data() });
    });

    renderSchedule();
    renderPagination();
  });

  // MQTT subscribe status (ESP32 -> web)
mqttSub("plant/report/schedule/soil/status");
mqttSub("plant/report/schedule/water_amount/status");
};

// ======================= RENDER UI =======================
function renderSchedule() {
  const list = document.getElementById("scheduleList");
  if (!list) return;

  list.innerHTML = "";
  if (localScheduleData.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🌱</div>
        <h3>Chưa có cây nào trong hệ thống</h3>
        <p>Vui lòng thêm cây mới ở trang Quản lý cây (Plants)</p>
      </div>
    `;
    // Xóa phân trang nếu không có dữ liệu
    if (pagination) pagination.innerHTML = "";
    return;
  }

  const start = (currentPage - 1) * PER_PAGE;
  const end = start + PER_PAGE;
  const items = localScheduleData.slice(start, end);

  items.forEach((p) => {
    const card = document.createElement("div");
    card.className = "schedule-card";

    card.innerHTML = `
      <div class="ai-wrapper">
        <button class="ai-btn" onclick="suggestAI('${p.id}')">AI Gợi ý</button>
      </div>

      <div class="left-img">
        <img src="${p.icon || './imgs/plant.png'}" />
      </div>

      <div class="schedule-info">
        <div class="schedule-title">${p.name}</div>

        ${renderField("Vị trí đặt cây", "location", p)}
        ${renderField("Độ ẩm tự tưới (%)", "targetMoisture", p)}
        ${renderField("Lượng nước (ml)", "waterAmount", p)}
      </div>
    `;

    list.appendChild(card);
  });
}

function renderField(label, field, plant) {
  let value;

  if (field === "location") {
    // location: nếu chưa có → trống
    value = plant.location ?? "";
  }

  else if (field === "targetMoisture") {
    // độ ẩm: default 50
    value = plant.targetMoisture ?? 50;
  }

  else if (field === "waterAmount") {
    // lượng nước: default 100
    value = plant.waterAmount ?? 100;
  }

  let type = "number";
  if (field === "location") {
    type = "text";
  }

  return `
    <div class="schedule-input-row">
      <label>${label}:</label>
      <input
        type="${type}"
        id="${field}-${plant.id}"
        value="${value}"
        class="input-disabled"
        disabled
      />
      <button class="edit-btn" onclick="editField('${plant.id}', '${field}')">
        Chỉnh sửa
      </button>
      <button class="save-btn" onclick="saveField('${plant.id}', '${field}')" style="display:none;">
        Lưu
      </button>
    </div>
  `;
}

// ======================= EDIT 1 FIELD =======================
window.editField = function (id, field) {
  const el = document.getElementById(`${field}-${id}`);
  if (!el) return;

  // lưu giá trị cũ để rollback nếu fail/timeout
  el.dataset.prev = el.value;

  el.disabled = false;
  el.classList.remove("input-disabled");

  const row = el.parentNode;
  row.querySelector(".edit-btn").style.display = "none";
  row.querySelector(".save-btn").style.display = "inline-block";
};

function rollbackByKey(key, reason) {
  const p = pendingRequests[key];
  if (!p) return;

  if (p.timeout) clearTimeout(p.timeout);

  p.inputEl.value = p.prevValue;
  p.inputEl.disabled = true;
  p.inputEl.classList.add("input-disabled");

  showPlantNotification(reason, "Thiết bị không phản hồi");
  delete pendingRequests[key];
}

// ======================= SAVE 1 FIELD (MQTT ONLY) =======================
window.saveField = async function (id, field) {
  const el = document.getElementById(`${field}-${id}`);
  if (!el) return;

  const value = el.value;
  const prevValue = el.dataset.prev ?? "";

  // lock UI
  el.disabled = true;
  el.classList.add("input-disabled");
  const row = el.parentNode;
  const saveBtn = row.querySelector(".save-btn");
  const editBtn = row.querySelector(".edit-btn");
  if (saveBtn) saveBtn.style.display = "none";
  if (editBtn) editBtn.style.display = "inline-block";

  const requestId = newRequestId();

  // MQTT publish xuống ESP32 (KHÔNG update Firebase)
if (field === "targetMoisture") {
  const moisture = Number(value);
  if (!Number.isInteger(moisture) || moisture < 0 || moisture > 100) {
    el.value = prevValue;
    showPlantNotification(
      "Độ ẩm phải trong khoảng 0–100 (%)",
      "Dữ liệu không hợp lệ",
      "warning"
    );
    return;
  }

  const key = `soil_${id}`;

  showPlantLoading("Đang cập nhật độ ẩm tự tưới...");

  mqttPublish("plant/schedule", {
    plant_id: id,
    targetMoisture: moisture
  });

  pendingRequests[key] = {
    inputEl: el,
    prevValue,
    timeout: setTimeout(
      () => rollbackByKey(key, "ESP32 không phản hồi"),
      5000
    )
  };
  return;
}

if (field === "waterAmount") {
  const amount = Number(value);
  if (!Number.isInteger(amount) || amount <= 0 || amount > 1000) {
    el.value = prevValue;
    showPlantNotification(
      "Lượng nước phải trong khoảng 1–2000 ml",
      "Dữ liệu không hợp lệ",
      "warning"
    );
    return;
  }

  const key = `water_${id}`;

  showPlantLoading("Đang cập nhật lượng nước tưới...");

  mqttPublish("plant/schedule", {
    plant_id: id,
    water_amount: amount
  });

  pendingRequests[key] = {
    inputEl: el,
    prevValue,
    timeout: setTimeout(
      () => rollbackByKey(key, "ESP32 không phản hồi"),
      10000
    )
  };
  return;
}

  if (field === "location") {
  const newLoc = value.trim();

  if (!newLoc) {
    el.value = prevValue;
    el.disabled = true;
    el.classList.add("input-disabled");
    showPlantNotification(
      "Vị trí không được để trống",
      "Thiếu thông tin",
      "warning"
    );
    return;
  }

  try {
    showPlantLoading("Đang lưu vị trí cây...");

    await updateDoc(doc(db, "plants", id), {
      location: newLoc
    });

    showPlantNotification("Đã cập nhật vị trí cây!", "Thành công");
  } catch (err) {
    console.error(err);
    el.value = prevValue;
    showPlantNotification(
      "Lưu vị trí thất bại!",
      "Lỗi",
      "error"
    );
  }

  el.disabled = true;
  el.classList.add("input-disabled");
  return;
}
};

function rollbackRequest(requestId, reason) {
  const p = pendingRequests[requestId];
  if (!p) return;

  if (p.timeout) clearTimeout(p.timeout);

  // rollback UI
  p.inputEl.value = p.prevValue;
  p.inputEl.disabled = true;
  p.inputEl.classList.add("input-disabled");

  showPlantNotification(
    reason,
    "Thiết bị không phản hồi",
    "error"
  );
  delete pendingRequests[requestId];
}

function acceptRequest(requestId, message = "Cập nhật thành công!") {
  const p = pendingRequests[requestId];
  if (!p) return;

  if (p.timeout) clearTimeout(p.timeout);
  showPlantNotification(message, "Thành công");
  delete pendingRequests[requestId];
}

function failRequest(requestId, message = "Cập nhật thất bại!") {
  const p = pendingRequests[requestId];
  if (!p) return;

  if (p.timeout) clearTimeout(p.timeout);

  // rollback UI
  p.inputEl.value = p.prevValue;
  p.inputEl.disabled = true;
  p.inputEl.classList.add("input-disabled");

  showPlantNotification(
    message,
    "Lỗi",
    "error"
  );
  delete pendingRequests[requestId];
}

// ======================= MQTT STATUS HANDLERS =======================
MQTTEvents.on("plant/report/schedule/soil/status", (data) => {
  if (!data?.plantId) return;
  const key = `soil_${data.plantId}`;
  const p = pendingRequests[key];
  if (!p) return;

  clearTimeout(p.timeout);

  if (data.status === "ok") {
    showPlantNotification("Đã cập nhật độ ẩm tự tưới!", "Thành công");
  } else {
    p.inputEl.value = p.prevValue;
    showPlantNotification(
      "Cập nhật độ ẩm thất bại",
      "Lỗi",
      "error"
    );
  }

  delete pendingRequests[key];
});

MQTTEvents.on("plant/report/schedule/water_amount/status", (data) => {
  const pId = data.plant_id; 
  if (!pId) return;

  const key = `water_${pId}`;
  const p = pendingRequests[key];
  if (!p) return;

  clearTimeout(p.timeout); 

  if (data.status === "ok") {
    showPlantNotification(`Đã cập nhật: ${data.water_amount}ml`, "Thành công");
  } else {
    p.inputEl.value = p.prevValue;
    showPlantNotification(
      "Cập nhật lượng nước thất bại",
      "Lỗi",
      "error"
    );
  }
  delete pendingRequests[key];
});


// ======================= PAGINATION =======================
function renderPagination() {
  const totalPages = Math.ceil(localScheduleData.length / PER_PAGE);
  const container = document.getElementById("schedulePagination");
  if (!container) return;

  container.innerHTML = "";

  for (let i = 1; i <= totalPages; i++) {
    const btn = document.createElement("button");
    btn.textContent = i;

    if (i === currentPage) btn.classList.add("active");

    btn.onclick = () => {
      currentPage = i;
      renderSchedule();
      renderPagination();

      const list = document.getElementById("scheduleList");
      if (list) {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    };
    container.appendChild(btn);
  }
}

window.suggestAI = async function (plantId) {
  const aiModal = document.getElementById("aiModal");

  // ====== SET LOADING (XANH) ======
  aiModal.classList.remove("ai-error", "ai-success");
  aiModal.classList.add("ai-loading");
  aiModal.style.display = "flex";

  document.getElementById("aiModalText").innerText =
    "AI đang phân tích dữ liệu cây...";

  const plant = localScheduleData.find(p => p.id === plantId);
  if (!plant) {
    aiModal.classList.remove("ai-loading");
    aiModal.classList.add("ai-error");
    document.getElementById("aiModalText").innerText =
      "Không tìm thấy thông tin cây.";
    return;
  }

  try {
    // ====== LẤY SENSOR MỚI NHẤT ======
    const q = query(
      collection(db, "sensor_logs"),
      where("plantId", "==", plantId),
      orderBy("timestamp", "desc"),
      limit(1)
    );

    const snap = await getDocs(q);

    if (snap.empty) {
      aiModal.classList.remove("ai-loading");
      aiModal.classList.add("ai-error");
      document.getElementById("aiModalText").innerText =
        "Chưa có dữ liệu cảm biến cho cây này.";
      return;
    }

    const sensor = snap.docs[0].data();
    const soil = sensor.soil;
    const light = sensor.w;
    const threshold = sensor.th;

    // ====== GỬI AI ======
    const res = await fetch("http://localhost:3000/ai-suggest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        plantName: plant.name,
        soilMoisture: soil,
        lightIntensity: light,
        currentThreshold: threshold
      }),
    });

    const data = await res.json();

    // ====== SUCCESS (XANH) ======
    aiModal.classList.remove("ai-loading", "ai-error");
    aiModal.classList.add("ai-success");

    document.getElementById("aiModalText").innerText =
      data.suggestion || "AI đã phân tích xong nhưng không có gợi ý.";

  } catch (err) {
    console.error(err);

    // ====== ERROR (ĐỎ) ======
    aiModal.classList.remove("ai-loading", "ai-success");
    aiModal.classList.add("ai-error");

    document.getElementById("aiModalText").innerText =
      "Không thể lấy dữ liệu cảm biến hoặc kết nối AI.";
  }
};



window.closeAIModal = function () {
  const modal = document.getElementById("aiModal");
  modal.style.display = "none";
  modal.classList.remove("ai-loading", "ai-success", "ai-error");
};
