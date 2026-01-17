// ======================= IMPORT FIREBASE =======================
import { db } from "../firebase/auth.js";
import {
  collection,
  doc,
  query,
  where,
  orderBy,
  onSnapshot,
  limit
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

// ======================= IMPORT MQTT =======================
import { mqttPublish, mqttSub, MQTTEvents } from "../mqtt/mqtt.js";

// ======================= STATE =======================
let currentPlantId = null;
let soilChart = null;
let lightChart = null;
let plantUnsubscribes = [];
let wateringRequest = null; 
let wateringLock = false;
window._waterPercent = 0;

// ======================= CHART CONFIG =======================
const sharedOptions = {
  responsive: true,
  maintainAspectRatio: false,
  layout: {
    padding: { left: 20, right: 20, top: 10, bottom: 10 }
  },
  plugins: {
    legend: { display: false }
  },
  scales: {
    x: {
      ticks: {
        padding: 12,
        color: "#527177",
        font: { size: 13 }
      },
      grid: { color: "#e5ecec" }
    },
    y: {
      ticks: {
        padding: 10,
        color: "#527177",
        font: { size: 13 }
      },
      grid: { color: "#e5ecec" }
    }
  }
};

// ======================= CLEANUP =======================
function cleanupPlantPage() {
  plantUnsubscribes.forEach(u => { try { u && u(); } catch (_) {} });
  plantUnsubscribes = [];

  try { soilChart && soilChart.destroy(); } catch (_) {}
  try { lightChart && lightChart.destroy(); } catch (_) {}
  soilChart = lightChart = null;

  currentPlantId = null;
}
window.destroyPlantPage = cleanupPlantPage;

// ======================= INIT =======================
window.initPlantPage = function () {
  cleanupPlantPage();

  const saved = localStorage.getItem("selectedPlant");
  if (!saved) {
    console.error("selectedPlant missing");
    setText("plantName", "Chưa chọn cây");
    return;
  }

  const selectedPlant = JSON.parse(saved);
  if (!selectedPlant?.id) {
    console.error("selectedPlant invalid", selectedPlant);
    setText("plantName", "Dữ liệu cây không hợp lệ");
    return;
  }

  currentPlantId = selectedPlant.id;
  mqttSub("plant/report/water/status");
  loadPlantInfo();
  setupCharts();
  setupRealtime();
  setupHistory();
  setupLightHistory();   
};

// ======================= PLANT INFO =======================
function loadPlantInfo() {
  const ref = doc(db, "plants", currentPlantId);
  let isFirstLoad = true;
  const unsub = onSnapshot(ref, snap => {
    if (!snap.exists()) return;
    const d = snap.data();

    setText("plantTitle", d.name || "--");

    const target = d.targetMoisture ?? d.th ?? 50;
    setText("thresholdValue", target + " %");
    setText("infoThreshold", target + " %");
    const img = document.getElementById("plantImage");
    if (img) img.src = d.icon || "./imgs/plant.png";
    if (isFirstLoad && window.hidePageLoading) {
        window.hidePageLoading();
        isFirstLoad = false;
    }
  });

  plantUnsubscribes.push(unsub);
}

// ======================= CHARTS =======================
function setupCharts() {
  if (soilChart) soilChart.destroy();
  if (lightChart) lightChart.destroy();

  soilChart = new Chart(document.getElementById("soilChart"), {
    type: "line",
    data: {
      labels: [],
      datasets: [{
        label: "Độ ẩm đất",
        data: [],
        borderColor: "#4caf50",
        backgroundColor: "rgba(76,175,80,0.20)",
        tension: 0.4,
        fill: true,
        borderWidth: 3,
        pointRadius: 0
      }]
    },
    options: sharedOptions
  });

  lightChart = new Chart(document.getElementById("lightChart"), {
    type: "line",
    data: {
      labels: [],
      datasets: [{
        label: "Ánh sáng",
        data: [],
        borderColor: "#f9a825",
        backgroundColor: "rgba(249,168,37,0.25)",
        tension: 0.4,
        fill: true,
        borderWidth: 3,
        pointRadius: 0
      }]
    },
    options: sharedOptions
  });
}
// ======================= SetupLightHistory =======================
function setupLightHistory() {
  const { start, end } = getTodayRange();

  const q = query(
    collection(db, "sensor_system_daily"),
    where("timestamp", ">=", start),
    where("timestamp", "<=", end),
    orderBy("timestamp", "asc")
  );

  const unsub = onSnapshot(q, snap => {
    const labels = [];
    const l = [];

    snap.forEach(d => {
      const v = d.data();
      if (typeof v.light !== "number" || !v.timestamp) return;

      const time = v.timestamp.toDate ? v.timestamp.toDate() : new Date(v.timestamp);

      labels.push(
        time.toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false
        })
      );

      l.push(v.light);
    });

    lightChart.data.labels = labels;
    lightChart.data.datasets[0].data = l;
    if (l.length === 1) {
      lightChart.data.datasets[0].pointRadius = 6;
      lightChart.data.datasets[0].pointHoverRadius = 8;
    } else {
      lightChart.data.datasets[0].pointRadius = 0;
      lightChart.data.datasets[0].pointHoverRadius = 0;
    }
    lightChart.update();
  });

  plantUnsubscribes.push(unsub);
}

// ======================= REALTIME =======================
function setupRealtime() {
  const q = query(
    collection(db, "sensor_logs"),
    where("plantId", "==", currentPlantId),
    orderBy("timestamp", "desc"),
    limit(1)
  );

  const unsub = onSnapshot(q, snap => {
  if (snap.empty) return;

  snap.forEach(s => {
    const d = s.data();

    // realtime soil
    if (typeof d.soil === "number") {
      setText("soilValue", d.soil + " %");
      setText("infoSoil", d.soil + " %");
    }

    
  });
});

  plantUnsubscribes.push(unsub);
  // ================= WATER TANK REALTIME =================
const tankQuery = query(
  collection(db, "water_tank"),
  orderBy("updatedAt", "desc"),
  limit(1)
);

const unsubTank = onSnapshot(tankQuery, (snap) => {
  if (snap.empty) return;

  const d = snap.docs[0].data();

  const remain = Number(d.remain ?? 0);
  const capacity = Number(d.capacity ?? 0);

  const percent = capacity > 0
    ? Math.min(100, Math.round((remain / capacity) * 100))
    : 0;

  window._waterPercent = percent;

  document.getElementById("waterRemain").innerText = remain + " ml";
  document.getElementById("waterCapacity").innerText = capacity + " ml";
  document.getElementById("waterPercent").innerText = percent + "%";

  const circle = document.getElementById("waterCircleProgress");
  if (!circle) return;
  const radius = 40; // Bán kính r trong thẻ circle HTML
  const circumference = 2 * Math.PI * radius; 
  const offset = circumference - (percent / 100) * circumference;
  circle.style.strokeDasharray = `${circumference}px`;
  circle.style.strokeDashoffset = `${offset}px`;
  const textPercent = document.getElementById("waterPercent");

  // đổi màu theo mức nước
  if (percent < 20) {
      circle.style.stroke = "#e53935"; // Đỏ
      textPercent.style.color = "#e53935";
    } else if (percent < 50) {
      circle.style.stroke = "#ff9800"; // Cam
      textPercent.style.color = "#ff9800";
    } else {
      circle.style.stroke = "#22c55e"; // Xanh
      textPercent.style.color = "#22c55e";
    }
});
  // ================= SYSTEM LUX (CREATE ONCE) =================
  const systemLuxQuery = query(
    collection(db, "sensor_system_daily"),
    orderBy("timestamp", "desc"),
    limit(1)
  );

  const unsubSystemLux = onSnapshot(systemLuxQuery, (snap) => {
    if (snap.empty) return;
    const d = snap.docs[0].data();
    if (typeof d.light === "number") {
      setText("lightValue", d.light + " lux");
      setText("infoLight", d.light + " lux");
    }
  });

  plantUnsubscribes.push(unsubSystemLux);
}

// ======================= HISTORY =======================
function setupHistory() {
  const { start, end } = getTodayRange(); 

  const q = query(
    collection(db, "sensor_logs"),
    where("plantId", "==", currentPlantId),
    where("timestamp", ">=", start), 
    where("timestamp", "<=", end),  
    orderBy("timestamp", "asc")
  );

  const unsub = onSnapshot(q, snap => {
    const labels = [];
    const s = [];

    snap.forEach(d => {
      const v = d.data();

      // Kiểm tra kỹ dữ liệu để tránh lỗi null
      if (typeof v.soil !== "number" || !v.timestamp) return;

      const time = v.timestamp.toDate ? v.timestamp.toDate() : new Date(v.timestamp);

      labels.push(
        time.toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false
        })
      );

      s.push(v.soil);
    });

    soilChart.data.labels = labels;
    soilChart.data.datasets[0].data = s;
    if (s.length === 1) {
      soilChart.data.datasets[0].pointRadius = 4;      
      soilChart.data.datasets[0].pointHoverRadius = 6; 
    } else {
      soilChart.data.datasets[0].pointRadius = 0;     
      soilChart.data.datasets[0].pointHoverRadius = 0;
    }
    soilChart.update();
  });

  plantUnsubscribes.push(unsub);
}

// ======================= ACTION =======================

window.waterDetailPlant = function () {
  if (!currentPlantId) {
    console.warn("No plant selected");
    return;
  }
  if (window._waterPercent < 30) {
    showWateringResult(
      false,
      "Không đủ nước để tưới (dưới 30%)"
    );
    return;
  }

  if (wateringLock) return;
  wateringLock = true;

  const toggle = document.getElementById("waterToggle");

  console.log("Water pressed:", currentPlantId);

  toggle.classList.add("active");

  // modal
  const modal = document.getElementById("notificationModal");
  modal.classList.remove("success", "error", "warning");
  modal.classList.add("show", "loading-lock");
  document.getElementById("notifyTitle").innerText = "Đang tưới cây...";
  document.getElementById("notifyMessage").innerText = "Vui lòng chờ phản hồi";

  // gửi MQTT
  mqttPublish("plant/control", {
    action: "water_once",
    plant_id: currentPlantId
  });

  // fallback nếu ESP32 không phản hồi
  wateringRequest = setTimeout(() => {
  if (!wateringLock) return;

  wateringLock = false;
  showWateringResult(false, "Không nhận được phản hồi từ thiết bị");
}, 30000);
};

// ======================= HELPER =======================
function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.innerText = val ?? "--";
}


function showWateringResult(ok, msg) {
  const modal = document.getElementById("notificationModal");
  if (!modal) return;

  modal.classList.remove("loading-lock", "success", "error", "warning");

  modal.classList.add(ok ? "success" : "error");

  document.getElementById("notifyTitle").innerText =
    ok ? "Thành công" : "Thất bại";

  document.getElementById("notifyMessage").innerText = msg;

  modal.classList.add("show");
}

MQTTEvents.on("plant/report/water/status", (data) => {
  if (!data) return;

  if (wateringRequest) {
    clearTimeout(wateringRequest);
    wateringRequest = null;
  }

  const ok = data.status === "ok";
  wateringLock = false;

  const toggle = document.getElementById("waterToggle");
  if (toggle) toggle.classList.remove("active");

  showWateringResult(
    ok,
    ok ? "Tưới cây thành công" : "Tưới cây thất bại"
  );
});

window.closeNotification = function () {
  const modal = document.getElementById("notificationModal");
  if (modal) {
    modal.classList.remove("show", "loading-lock");
  }
};

function getTodayRange() {
  const now = new Date();

  const start = new Date(now);
  start.setHours(0, 0, 0, 0);

  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  return { start, end };
}