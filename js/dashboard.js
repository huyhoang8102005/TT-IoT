import { db } from "../firebase/auth.js";
import {
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  limit,
  getDocs,
  doc,
  updateDoc,
  addDoc,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

import { mqttPublish, mqttSub, MQTTEvents } from "../mqtt/mqtt.js";

window._waitingMotorResponse = false;
window._waitingWaterResponse = false;
window._waterPercent = 0;
window._totalPlants = 0;
let prevWatering = false;
let prevRefill = false;
let waterTimeoutFired = false;
let refillTimeoutFired = false;
window._waitingRefillResponse = false;
window._alertsState = {
  light: 0,
  plants: {},
  motorOpen: false,
  isWatering: false 
};
const HIGH_LIGHT_THRESHOLD = 1000; 

function getChartTextColor() {
  return getComputedStyle(document.documentElement)
    .getPropertyValue("--color-text")
    .trim() || "#ffffff";
}
function getChartGridColor() {
  return getComputedStyle(document.documentElement)
    .getPropertyValue("--border-soft")
    .trim() || "#444444";
}
window.initDashboard = function () {

// Xử lý loading theo app  
const actionRef = doc(db, "system_state", "actions");

onSnapshot(actionRef, (snap) => {
  if (!snap.exists()) return;

  const { watering, refill } = snap.data();
  window._alertsState.isWatering = watering;
  renderSystemAlerts();

  // ===== WATERING =====
  if (watering === true) {
    document.querySelector('[data-id="watering"]').classList.add("on");
    document.getElementById("wateringModal").classList.remove("hidden");
  } else {
    document.querySelector('[data-id="watering"]').classList.remove("on");
    closeWateringModal();

    // ===== WATERING =====
    if (watering === false && prevWatering === true) {

      // HỦY TIMEOUT NGAY
      if (window._waterTimeout) {
        clearTimeout(window._waterTimeout);
        window._waterTimeout = null;
      }

      if (!waterTimeoutFired) {              
        showToast("Tưới cây thành công", "success");
        const plantIds = Object.keys(window._alertsState.plants || {});
        if (plantIds.length > 0) {
            const historyRef = collection(db, "watering_history");
            const now = new Date();

            plantIds.forEach(async (pid) => {
              try {
                await addDoc(historyRef, {
                  plantId: pid,
                  type: "manual", 
                  timestamp: now
                });
              } catch (err) {
                console.error("Lỗi lưu lịch sử:", err);
              }
            });
          }
      }
      waterTimeoutFired = false;          
    }
  }

  // ===== REFILL =====
  if (refill === true) {
    document.querySelector('[data-id="refill"]').classList.add("on");
    showRefillModal();
  } else {
    document.querySelector('[data-id="refill"]').classList.remove("on");
    closeRefillModal();

    // THÀNH CÔNG: true → false
    if (refill === false && prevRefill === true) {
      window._waitingRefillResponse = false;

      if (window._refillTimeout) {
        clearTimeout(window._refillTimeout);
        window._refillTimeout = null;
      }

      if (!refillTimeoutFired) {
        showToast("Bơm nước thành công", "success");
      }

      refillTimeoutFired = false;
    }
  }

  // cập nhật trạng thái trước
  prevWatering = watering;
  prevRefill = refill;
});

// ============================================================
// 1) REALTIME LẤY SENSOR HIỆN TẠI 
// ============================================================

  const latestQuery = query(
    collection(db, "sensor_system_daily"),
    orderBy("timestamp", "desc"),
    limit(1)
  );
  let isFirstLoad = true;
  
  onSnapshot(latestQuery, (snap) => {
    snap.forEach((docSnap) => {
      const d = docSnap.data();

      document.getElementById("tempValue").innerText = d.temp + "°C";
      document.getElementById("humidityValue").innerText = d.airHumidity + "%";
      document.getElementById("lightValue").innerText = d.light + " Lux";
      window._alertsState.light = Number(d.light || 0);
      renderSystemAlerts();
    });
    if (isFirstLoad && window.hidePageLoading) {
      window.hidePageLoading();
      isFirstLoad = false;
    }
  });
  // ============================================================
  // WATER TANK - GET LATEST RECORD
  // ============================================================
  const waterTankQuery = query(
    collection(db, "water_tank"),
    orderBy("updatedAt", "desc"),
    limit(1)
  );

  onSnapshot(waterTankQuery, (snap) => {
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

  // MOTOR 
  const motorRef = doc(db, "motor_state", "greenhouse");

  onSnapshot(motorRef, (snap) => {
    if (!snap.exists()) return;

    const isOpen = !!snap.data().isOpen;
    window._alertsState.motorOpen = isOpen;
    renderSystemAlerts();
    const toggle = document.querySelector('.toggle-switch[data-id="motor"]');
    if (!toggle) return;

    if (isOpen) {
      toggle.classList.add("on");
    } else {
      toggle.classList.remove("on");
    }
  });
  // ============================================================
  // 2) REALTIME CHART THEO NGÀY (RESET MỖI 00:00)
  // ============================================================
  const { start, end } = getTodayRange();

  const dailyQuery = query(
    collection(db, "sensor_system_daily"),
    where("timestamp", ">=", start),
    where("timestamp", "<=", end),
    orderBy("timestamp", "asc")
  );

  onSnapshot(dailyQuery, (snap) => {
    const logs = [];
    snap.forEach((d) => logs.push(d.data()));
    updateCharts(logs);
  });


  // ============================================================
  // 3) INIT CHART
  // ============================================================
  setupCharts();
  loadRecentNodeStatus();


  // ============================================================
  // 4) HANDLE TOGGLES 
  // ============================================================
  const toggles = document.querySelectorAll(".toggle-switch");

  toggles.forEach(t => {
  t.addEventListener("click", () => {
    const id = t.dataset.id;

    // WATERING TOGGLE
    if (id === "watering") {
      if (window._totalPlants === 0) {
        showToast("Hệ thống chưa có cây nào!", "error");
        t.classList.remove("on"); 
        return;
      }
      if (window._waterPercent < 30) {
        showToast("Không đủ nước để tưới ( < 30% )", "error");
        return;
      }

      const modal = document.getElementById("wateringModal");
      modal.querySelector("p").innerText = "Đang tưới cây... Vui lòng đợi";

      updateDoc(actionRef, { watering: true });
      mqttPublish("plant/control/water_all", { action: "water_all" });

      if (window._waterTimeout) clearTimeout(window._waterTimeout);
      waterTimeoutFired = false;
      window._waterTimeout = setTimeout(async () => {
        waterTimeoutFired = true;

        // SHOW TOAST TRƯỚC
        showToast("ESP32 không phản hồi!", "error");

        await updateDoc(actionRef, { watering: false });
      }, 30000);

      return;
    }


    // REFILL toggle 
    if (id === "refill") {
      if (window._waterPercent >= 95) {
        showToast("Bình nước đã đầy!", "error");
        t.classList.remove("on"); 
        return;
      }
      refillTimeoutFired = false;
      window._waitingRefillResponse = true;

      updateDoc(actionRef, {
        refill: true,
        updatedAt: new Date()
      });

      mqttPublish("plant/control/refill", { action: "refill" });

      if (window._refillTimeout) clearTimeout(window._refillTimeout);
      window._refillTimeout = setTimeout(async () => {
        refillTimeoutFired = true;
        showToast("ESP32 không phản hồi!", "error");
        await updateDoc(actionRef, { refill: false });
      }, 20000);

      return;
}

    // OPEN MOTOR toggle
    if (id === "motor") {
      const isOn = t.classList.contains("on");
      const nextState = !isOn;
      const action = nextState ? "Open" : "Close";

      showMotorModal(
        nextState
          ? "Đang mở mái che... Vui lòng đợi"
          : "Đang đóng mái che... Vui lòng đợi"
      );

      window._waitingMotorResponse = true;

      mqttPublish("plant/control/motor", { action });

      if (window._motorTimeout) clearTimeout(window._motorTimeout);
      window._motorTimeout = setTimeout(() => {
        closeMotorModal()
        window._waitingMotorResponse = false;

        showToast("ESP32 không phản hồi!", "error");
      }, 10000);

      return;
    }
  });
});


// ================= MOTOR STATUS =================
mqttSub("plant/report/control/motor/status");
mqttSub("plant/report/control/refill/status");

MQTTEvents.on("plant/report/control/motor/status", (data) => {
  if (!window._waitingMotorResponse) return;

  window._waitingMotorResponse = false;
  closeMotorModal()

  if (window._motorTimeout) clearTimeout(window._motorTimeout);

  const toggle = document.querySelector('.toggle-switch[data-id="motor"]');

  if (data.status === "ok") {
   showToast("Motor cập nhật trạng thái", "success");
  } else {
    showToast("Điều khiển motor thất bại!", "error");
  }
});

MQTTEvents.on("plant/report/control/refill/status", async (data) => {
  // Chỉ xử lý nếu web đang trong trạng thái chờ bơm
  if (!window._waitingRefillResponse) return;

  console.log("Refill ACK received:", data);

  // 1. Tắt trạng thái chờ
  window._waitingRefillResponse = false;
  
  // 2. Xóa timeout (để không báo lỗi "ESP32 không phản hồi" nữa)
  if (window._refillTimeout) {
    clearTimeout(window._refillTimeout);
    window._refillTimeout = null;
  }

  // 3. Đóng Modal loading
  closeRefillModal();

  // 4. Kiểm tra trạng thái trả về
  if (data.status === "ok") {
    showToast("Bơm nước thành công", "success");
    
 
    try {
        const actionRef = doc(db, "system_state", "actions");
        await updateDoc(actionRef, { refill: false });
    } catch(e) {
        console.log("Update firestore fail but UI is ok");
    }

  } else {
    showToast("Lỗi bơm nước: " + (data.status || "Unknown"), "error");
    // Nếu lỗi cũng phải tắt trạng thái đang bơm trong database
    const actionRef = doc(db, "system_state", "actions");
    await updateDoc(actionRef, { refill: false });
  }
});

};

function closeWateringModal() {
  document.getElementById("wateringModal").classList.add("hidden");
}
function showMotorModal(text) {
  const modal = document.getElementById("motorModal");
  modal.querySelector("p").innerText = text;
  modal.classList.remove("hidden");
}

function closeMotorModal() {
  document.getElementById("motorModal").classList.add("hidden");
}

function showRefillModal() {
  document.getElementById("refillModal").classList.remove("hidden");
}

function closeRefillModal() {
  document.getElementById("refillModal").classList.add("hidden");
}

function showToast(message, type = "success") {
  const toast = document.createElement("div");

  toast.className = "toast-message " + type;
  toast.innerText = message;

  document.body.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("show");
  }, 50);

  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// RECENT NODE STATUS 
async function getLatestSensorForPlant(plantId) {
  const q = query(
    collection(db, "sensor_logs"),
    where("plantId", "==", plantId),
    orderBy("timestamp", "desc"),
    limit(1)
  );

  const snap = await getDocs(q);

  if (!snap.empty) {
    return snap.docs[0].data();
  }
  return null;
}

async function getLatestDailyLight() {
  const q = query(
    collection(db, "sensor_system_daily"),
    orderBy("timestamp", "desc"),
    limit(1)
  );

  const snap = await getDocs(q);

  if (!snap.empty) {
    return snap.docs[0].data()?.light ?? "--";
  }
  return "--";
}


// ============================================================
// RECENT NODE STATUS — Plants + Latest Sensor Logs
// ============================================================
function loadRecentNodeStatus() {
  const plantsRef = collection(db, "plants");

  // 1. Lấy danh sách cây 
  onSnapshot(plantsRef, (snap) => {
    window._totalPlants = snap.size;
    const tbody = document.querySelector("#recentNodeTableBody");
    if (!tbody) return;
    
    tbody.innerHTML = ""; // Xóa bảng cũ đi vẽ lại khung
    window._alertsState.plants = {};

    snap.forEach((docSnap) => {
      const p = docSnap.data();
      const id = docSnap.id; // ID của cây (plantId)
      window._alertsState.plants[id] = {
        name: p.name,
        target: Number(p.targetMoisture || 0), 
        current: null,
        auto: p.auto
      };

      // Tạo khung HTML cho dòng này
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${p.name}</td>
        <td>${p.location || "Unknown"}</td>
        <td id="light-${id}">--</td>  <td id="soil-${id}">--</td>   <td>
            ${p.auto ? '<span class="status-ok">Auto</span>' : '<span class="status-manual">Manual</span>'}
        </td>
      `;
      tbody.appendChild(tr);

     
      const soilQuery = query(
        collection(db, "sensor_logs"),
        where("plantId", "==", id),    
        orderBy("timestamp", "desc"),  
        limit(1)
      );

      onSnapshot(soilQuery, (sensorSnap) => {
        const soilCell = document.getElementById(`soil-${id}`);
        if (soilCell) {
            if (!sensorSnap.empty) {
                const data = sensorSnap.docs[0].data();
                const currentSoil = Number(data.soil || 0);
                const currentTh = Number(data.th || 0);
                soilCell.innerText = data.soil + "%";
                if (window._alertsState.plants[id]) {
                    window._alertsState.plants[id].current = currentSoil;
                    renderSystemAlerts();
                }
                soilCell.style.color = "#ff9800"; 
                setTimeout(() => soilCell.style.color = "", 1000);
            } else {
                soilCell.innerText = "--";
            }
        }
      });

      const lightQuery = query(collection(db, "sensor_system_daily"), orderBy("timestamp", "desc"), limit(1));
      onSnapshot(lightQuery, (lightSnap) => {
          const lightCell = document.getElementById(`light-${id}`);
          if(lightCell && !lightSnap.empty) {
             lightCell.innerText = lightSnap.docs[0].data().light + " Lux";
          }
      });

    });
  });
}


// ====================================================================
// ======================= CHART INITIALIZATION ========================
// ====================================================================
let tempChart, soilChart, lightChart;

function setupCharts() {
  const sharedOptions = {
    responsive: true,
    maintainAspectRatio: false,
    layout: { padding: { left: 20, right: 20, top: 10, bottom: 10 } },
    plugins: { legend: { display: false }},
    scales: {
      x: { ticks: { padding: 12, color:  getChartTextColor(), font: { size: 13 } }, grid: { color:  getChartGridColor() } },
      y: { ticks: { padding: 10, color:  getChartTextColor(), font: { size: 13 } }, grid: { color:  getChartGridColor() } },
    },
  };

  tempChart = new Chart(document.getElementById("tempChart"), {
    type: "line",
    data: { labels: [], datasets: [{
      label: "Temperature",
      data: [],
      borderColor: "#14b8a6",
      backgroundColor: "rgba(20, 184, 166, 0.2)",
      tension: 0.45,
      borderWidth: 3,
      fill: true
    }]},
    options: sharedOptions
  });

  soilChart = new Chart(document.getElementById("soilChart"), {
  type: "line",
  data: {
    labels: [],
    datasets: [
      {
        label: "Air Humidity (%)",
        data: [],
        borderColor: "#ff9900",
        backgroundColor: "rgba(255,153,0,0.22)",
        tension: 0.45,
        borderWidth: 3,
        fill: true
      },
      {
        label: "Threshold (%)",
        data: [],
        borderColor: "#ff4d4f",
        borderDash: [6, 6],
        borderWidth: 2,
        pointRadius: 0,
        fill: false
      }
    ]
  },
  options: sharedOptions
});

  lightChart = new Chart(document.getElementById("lightChart"), {
    type: "line",
    data: { labels: [], datasets: [{
      label: "Light Intensity",
      data: [],
      borderColor: "#f3c300",
      backgroundColor: "rgba(243,195,0,0.22)",
      tension: 0.45,
      borderWidth: 3,
      fill: true
    }]},
    options: sharedOptions
  });
}



// ====================================================================
// ======================= CHART UPDATE ===============================
// ====================================================================
function updateCharts(logs) {
  if (!logs.length) return;

  const labels = logs.map((l) => {
    const t = l.timestamp.toDate(); // Firestore Timestamp → Date

    return t.toLocaleTimeString("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
  });

  tempChart.data.labels = labels;
  soilChart.data.labels = labels;
  lightChart.data.labels = labels;

  tempChart.data.datasets[0].data = logs.map(l => l.temp);
  soilChart.data.datasets[0].data = logs.map(l => l.airHumidity);
  lightChart.data.datasets[0].data = logs.map(l => l.light);

  tempChart.update();
  soilChart.update();
  lightChart.update();
}


window.updateAllChartsTheme = function () {
  const text = getChartTextColor();
  const grid = getChartGridColor();

  if (tempChart) {
    tempChart.options.scales.x.ticks.color = text;
    tempChart.options.scales.y.ticks.color = text;
    tempChart.options.scales.x.grid.color = grid;
    tempChart.options.scales.y.grid.color = grid;
    tempChart.update();
  }

  if (soilChart) {
    soilChart.options.scales.x.ticks.color = text;
    soilChart.options.scales.y.ticks.color = text;
    soilChart.options.scales.x.grid.color = grid;
    soilChart.options.scales.y.grid.color = grid;
    soilChart.update();
  }

  if (lightChart) {
    lightChart.options.scales.x.ticks.color = text;
    lightChart.options.scales.y.ticks.color = text;
    lightChart.options.scales.x.grid.color = grid;
    lightChart.options.scales.y.grid.color = grid;
    lightChart.update();
  }
};

function renderSystemAlerts() {
  const container = document.getElementById("systemAlerts");
  if (!container) return;
  container.innerHTML = ""; 
  const currentLight = window._alertsState.light;

  // 1. Kiểm tra ánh sáng
  if (currentLight > HIGH_LIGHT_THRESHOLD && !window._alertsState.motorOpen) {
    const div = document.createElement("div");
    div.className = "alert-card alert-danger"; 
    div.innerHTML = `
       <span class="alert-icon">
             <img src="../imgs/3050031.png" alt="water-icon" />
        </span>
      <div>
        <div>Nắng quá gắt (${currentLight} Lux)!</div>
        <div style="font-weight:400; margin-top:5px; font-size:13px">
            Nguy cơ gây hại cho cây. Cân nhắc <b>Mở</b> mái che ngay.
        </div>
      </div>
    `;
    container.appendChild(div);
  }

  // 2. Kiểm tra độ ẩm từng cây
  const isWatering = window._alertsState.isWatering;
  Object.keys(window._alertsState.plants).forEach(plantId => {
    const p = window._alertsState.plants[plantId];
    // Chỉ báo nếu có dữ liệu độ ẩm và thấp hơn target
    if (p.current !== null && p.target > 0 && p.current < p.target && !isWatering && !p.auto) {
      const div = document.createElement("div");
      div.className = "alert-card alert-danger";
      div.innerHTML = `
        <span class="alert-icon">
             <img src="../imgs/3105807.png" alt="water-icon" />
        </span>
        <div>
          <div>Cây ${p.name} đang có độ ẩm thấp!</div>
          <div style="font-weight:400; margin-top:5px;font-size:13px">
            Độ ẩm hiện tại: ${p.current}% (Ngưỡng độ ẩm: ${p.target}%)
          </div>
        </div>
      `;
      container.appendChild(div);
    }
  });
}


// ====================================================================
// ======================= TODAY RANGE (RESET DAILY) ==================
// ====================================================================
function getTodayRange() {
  const now = new Date();

  const start = new Date(now);
  start.setHours(0, 0, 0, 0);   // 00:00 hôm nay (local VN)

  const end = new Date(now);
  end.setHours(23, 59, 59, 999); // 23:59 hôm nay

  return { start, end };
}

