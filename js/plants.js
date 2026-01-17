import { db } from "../firebase/auth.js";
import {
  collection,
  doc,
  onSnapshot,
  query,
  orderBy,
  updateDoc
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

import { mqttPublish, mqttSub, MQTTEvents } from "../mqtt/mqtt.js";

let localPlantsData = [];
let selectedPlantId = null;
let editingPlantId = null;
let deletingPlantId = null;

// ======================= CREATE STATE =======================
let creatingPlant = false;
let createPlantTimeout = null;

// ======================= EDIT STATE =======================
let editingPlant = false;
let editTimeout = null;

// ======================= DELETE STATE =======================
let deletingPlant = false;
let deleteTimeout = null;

// ======================= AUTO STATE =======================
const pendingAuto = {};

// ======================= WATER STATE =======================
let wateringPlant = false;
let waterTimeout = null;
let isLoading = false;
// ======================================================
// INIT
// ======================================================
window.initPlants = function () {
  const plantsRef = collection(db, "plants");

  onSnapshot(plantsRef, (snapshot) => {
    localPlantsData = [];
    snapshot.forEach((docSnap) => {
      localPlantsData.push({ id: docSnap.id, ...docSnap.data() });
    });
    renderPlants();
  });

mqttSub("plants/report/create/status");
mqttSub("plants/report/delete/status");
mqttSub("plants/report/auto/status");
mqttSub("plant/report/water/status");
};

// ======================================================
// RENDER
// ======================================================
function renderPlants() {
  const list = document.getElementById("plantsList");
  if (!list) return;

  // 1. Tạo biến chứa chuỗi HTML rỗng
  let htmlContent = "";

  // 2. Gom tất cả HTML của các cây vào biến này (KHÔNG đụng vào DOM lúc này)
  localPlantsData.forEach((p) => {
    // Xử lý icon
    const iconSrc = p.icon || "./imgs/plant.png";
    
    // Xử lý nút Tưới: Nếu đang Auto thì thêm class disabled để làm mờ, nhưng vẫn cho bấm để hiện thông báo
    const btnClass = p.auto ? "water-btn disabled-style" : "water-btn";
    
    htmlContent += `
      <div class="plant-card">
        <div class="plant-left" onclick="openPlantDetail('${p.id}')"> 
          <img src="${iconSrc}" />
          <div class="plant-name">${p.name}</div>
        </div>

        <div class="plant-right">
          <div class="control-group">
            <button class="${btnClass}" 
                    onclick="waterPlant('${p.id}')">
                Tưới
            </button>

            <div class="toggle-row">
              <label class="plant-toggle">
                <input type="checkbox" ${p.auto ? "checked" : ""}
                       onchange="toggleAuto('${p.id}', this)">
                <span></span>
              </label>
            </div>
          </div>

          <div class="action-row">
            <button class="btn-icon btn-edit" onclick="openEditPlantModal('${p.id}')">
              <i class="fa-solid fa-pen"></i> Sửa
            </button>
            <button class="btn-icon btn-delete" onclick="openDeleteModal('${p.id}')">
              <i class="fa-solid fa-trash"></i> Xóa
            </button>
          </div>
        </div>
      </div>`;
  });

  // 3. Thêm nút Add 
  htmlContent += `
    <div class="plant-card add-card" onclick="openAddPlantModal()">
      <div class="add-icon">+</div>
    </div>`;

  // 4. Gán vào HTML thật 1 lần duy nhất 
  list.innerHTML = htmlContent;
}

// ======================================================
// NOTIFY / LOADING
// ======================================================
window.showPlantNotification = function (
  message,
  title = "Thông báo",
  type = "success" // success | error | warning
) {
  isLoading = false;

  const modal = document.getElementById("notificationModal");
  const titleEl = document.getElementById("notifyTitle");
  const msgEl = document.getElementById("notifyMessage");

  if (!modal || !titleEl || !msgEl) return;

  // reset class cũ
  modal.classList.remove("success", "error", "warning");

  modal.classList.add(type);

  titleEl.innerText = title;
  msgEl.innerText = message;

  modal.classList.remove("loading-lock");
  modal.classList.add("show");
};

window.showPlantLoading = function (message = "Đang xử lý...") {
  isLoading = true;

  const modal = document.getElementById("notificationModal");
  const titleEl = document.getElementById("notifyTitle");
  const msgEl = document.getElementById("notifyMessage");

  if (!modal || !titleEl || !msgEl) return;

  modal.classList.remove("success", "error", "warning");

  titleEl.innerText = "Đang xử lý";
  msgEl.innerText = message;

  modal.classList.add("show");
  modal.classList.add("loading-lock");
};


// ======================================================
// CREATE PLANT
// ======================================================
// ======================= OPEN ADD PLANT MODAL =======================
window.openAddPlantModal = function () {
  if (window._isLoading) return;

  const modal = document.getElementById("addPlantModal");
  if (!modal) return;

  // reset form trước khi mở
  const nameInput = document.getElementById("plantNameInput");
  if (nameInput) nameInput.value = "";

  modal.classList.add("show");
};
// ======================= CLOSE ADD PLANT MODAL =======================
window.closeAddPlantModal = function () {
  if (window._isLoading) return;

  const modal = document.getElementById("addPlantModal");
  if (modal) modal.classList.remove("show");

  const nameInput = document.getElementById("plantNameInput");
  if (nameInput) nameInput.value = "";
};

function generatePlantId() {
  return "p" + Math.random().toString(36).slice(2, 5);
}

window.savePlant = function () {
  const name = document.getElementById("plantNameInput").value.trim();
  const plantId = generatePlantId();
  if (!name)
  return showPlantNotification(
    "Vui lòng nhập tên cây!",
    "Thiếu thông tin",
    "warning"
  );

  creatingPlant = true;
  const addModal = document.getElementById("addPlantModal");
  if (addModal) addModal.classList.remove("show");

  showPlantLoading("Đang tạo cây...");

  mqttPublish("plant/control", { action: "create_plant", plant_id: plantId, name: name, auto: false});
  console.log(plantId)
  createPlantTimeout = setTimeout(() => {
    if (!creatingPlant) return;
    creatingPlant = false;
   showPlantNotification(
      "Tạo cây thất bại. Vui lòng kiểm tra lại",
      "Thiết bị không phản hồi",
      "error"
);
  }, 20000);
};

MQTTEvents.on("plants/report/create/status", (data) => {
  if (!creatingPlant) return;
  creatingPlant = false;
  clearTimeout(createPlantTimeout);

  if (data?.status === "ok")
    showPlantNotification("Tạo cây thành công", "Thành công");
  else
    showPlantNotification(
      data?.message || "Tạo cây thất bại",
      "Lỗi",
      "error"
    );
});

// ======================================================
// EDIT PLANT (MQTT)
// ======================================================
window.openEditPlantModal = function (id) {
  const plant = localPlantsData.find(p => p.id === id);
  if (!plant) return;
  editingPlantId = id;
  document.getElementById("editNameInput").value = plant.name;
  document.getElementById("editPlantModal").classList.add("show");
};

window.saveEditPlant = async function () {
  const newName = document.getElementById("editNameInput").value.trim();
  if (!newName)
  return showPlantNotification(
    "Tên không được để trống!",
    "Thiếu thông tin",
    "warning"
  );

  const editModal = document.getElementById("editPlantModal");
  if (editModal) editModal.classList.remove("show");

  showPlantLoading("Đang cập nhật tên cây...");

  try {
    await updateDoc(doc(db, "plants", editingPlantId), {
      name: newName
    });

    showPlantNotification("Cập nhật tên cây thành công", "Thành công");
  } catch (err) {
    console.error(err);
    showPlantNotification(
      "Cập nhật tên cây thất bại",
      "Lỗi",
      "error"
    );
  }

  editingPlantId = null;
};

// ======================================================
// DELETE PLANT (MQTT)
// ======================================================
window.openDeleteModal = function (id) {
  deletingPlantId = id;
  document.getElementById("deleteConfirmModal").classList.add("show");
};

window.confirmDeletePlant = function () {
  if (isLoading || !deletingPlantId) return;

  deletingPlant = true;

  const confirmModal = document.getElementById("deleteConfirmModal");
  if (confirmModal) confirmModal.classList.remove("show");

  showPlantLoading("Đang xóa cây...");

  mqttPublish("plant/control", {
    action: "remove_plant",
    plant_id: deletingPlantId
  });

  // timeout nếu ESP32 không phản hồi
  deleteTimeout = setTimeout(() => {
    if (!deletingPlant) return;

    deletingPlant = false;
    deletingPlantId = null;

    showPlantNotification(
      "Xóa cây thất bại. Vui lòng thử lại",
      "Thiết bị không phản hồi",
      "error"
);
  }, 10000);
};

MQTTEvents.on("plants/report/delete/status", (data) => {
  if (!deletingPlant) return;

  deletingPlant = false;
  clearTimeout(deleteTimeout);
  deletingPlantId = null; 

  if (data?.status === "ok")
    showPlantNotification("Xóa cây thành công", "Thành công");
  else
      showPlantNotification(
      data?.message || "Xóa cây thất bại",
      "Lỗi",
      "error"
    );
});

// ======================================================
// AUTO WATER (MQTT + ROLLBACK)
// ======================================================
window.toggleAuto = function (plantId, checkboxEl) {
  const next = checkboxEl.checked;
  const prev = !next;

  if (pendingAuto[plantId]) {
    checkboxEl.checked = pendingAuto[plantId].next;
    return;
  }

  checkboxEl.disabled = true;
  showPlantLoading(next ? "Đang bật tự động..." : "Đang tắt tự động...");

  pendingAuto[plantId] = { prev, next, el: checkboxEl };

  mqttPublish("plant/control", {
    plant_id: plantId,
    auto: next
  });

  pendingAuto[plantId].timeout = setTimeout(() => {
    const p = pendingAuto[plantId];
    if (!p) return;

    p.el.checked = p.prev;
    p.el.disabled = false;
    delete pendingAuto[plantId];

    showPlantNotification(
      "Thiết bị không phản hồi khi cập nhật chế độ tự động",
      "Thiết bị không phản hồi",
      "error"
    );
  }, 10000);
};

MQTTEvents.on("plants/report/auto/status", (data) => {
  const id = data?.plant_id;
  const p = pendingAuto[id];
  if (!p) return;

  clearTimeout(p.timeout);

  if (data.status === "ok") {
    p.el.disabled = false;
    showPlantNotification("Cập nhật auto thành công", "Thành công");
  } else {
    p.el.checked = p.prev;
    p.el.disabled = false;
    showPlantNotification(
      data?.message || "Cập nhật auto thất bại",
      "Lỗi",
      "error"
    );
  }
  delete pendingAuto[id];
});

// ======================================================
// WATER NOW (MQTT)
// ======================================================
window.waterPlant = function (id) {
  // 1. Lưu ID cây muốn tưới vào biến toàn cục
  selectedPlantId = id;

  // 2. Tìm modal xác nhận trong HTML
  const modal = document.getElementById("waterConfirmModal");

  // 3. Nếu tìm thấy thì hiện lên, không thì báo lỗi
  if (modal) {
    modal.classList.add("show");
  } else {
    console.error("Lỗi: Không tìm thấy modal có id='waterConfirmModal'");
    // Fallback: Nếu không có modal thì tưới luôn (tùy chọn)
    confirmWaterPlant(); 
  }
};

window.confirmWaterPlant = function () {
  // 1. Đóng modal xác nhận
  closeWaterModal();

  if (!selectedPlantId) return;

  // 2. Bắt đầu quy trình tưới (Logic cũ chuyển sang đây)
  wateringPlant = true;
  showPlantLoading("Đang gửi lệnh tưới...");

  mqttPublish("plant/control", { 
    action: "water_once", 
    plant_id: selectedPlantId 
  });

  // 3. Set timeout phòng khi ESP32 không phản hồi
  waterTimeout = setTimeout(() => {
    if (!wateringPlant) return;
    wateringPlant = false;
    showPlantNotification(
      "Thiết bị không phản hồi khi tưới cây",
      "Lỗi kết nối",
      "error"
    );
  }, 30000);
};

// Hàm đóng modal (cho nút Hủy)
window.closeWaterModal = function () {
  const modal = document.getElementById("waterConfirmModal");
  if (modal) modal.classList.remove("show");
  

};

MQTTEvents.on("plant/report/water/status", (data) => {
  if (!wateringPlant) return;
  wateringPlant = false;
  clearTimeout(waterTimeout);

  if (data?.status === "ok")
    showPlantNotification("Tưới cây thành công", "Thành công");
  else
    showPlantNotification(
      data?.message || "Tưới cây thất bại",
      "Lỗi",
      "error"
    );
});

// ======================================================
// OPEN DETAIL
// ======================================================
window.openPlantDetail = function (id) {
  const plant = localPlantsData.find(p => p.id === id);
  if (!plant || !plant.id) {
    console.error("openPlantDetail: plant not found", id);
    return;
  }

  localStorage.setItem("selectedPlant", JSON.stringify({
    id: plant.id
  }));

  loadPage("plant");
};

window.closeNotification = function () {
  if (isLoading) return; 

  const modal = document.getElementById("notificationModal");
  if (modal) modal.classList.remove("show");
};
window.closeEditPlantModal = function () {
  const modal = document.getElementById("editPlantModal");
  if (modal) modal.classList.remove("show");

  editingPlantId = null;
};

window.closeDeleteModal = function () {
  const modal = document.getElementById("deleteConfirmModal");
  if (modal) modal.classList.remove("show");

  deletingPlantId = null;
};