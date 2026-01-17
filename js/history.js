// 1. IMPORT
import { db } from "../firebase/auth.js";
import { 
  collection, 
  onSnapshot, 
  query, 
  orderBy, 
  getDocs,
  addDoc
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

// Biến toàn cục
let historyData = []; 
let plantMap = {};    
let currentPageHistory = 1;
const rowsPerPage = 10;

// ======================= 1. KHỞI TẠO =======================
window.initHistoryPage = async function () {
  // B1: Lấy danh sách tên cây trước (để hiển thị filter và tên trong bảng)
  await loadPlantsMap();

  // B2: Lắng nghe dữ liệu lịch sử Real-time
  setupHistoryListener();

  // B3: Gán sự kiện cho nút Lọc
  setupFilterEvents();
};

// ======================= 2. TẢI DANH SÁCH CÂY (ĐỂ MAP ID -> TÊN) =======================
async function loadPlantsMap() {
  const select = document.getElementById("filterPlant");
  if (!select) return;

  // Xóa cũ, giữ option mặc định
  select.innerHTML = '<option value="">Tất cả cây</option>';
  plantMap = {};

  try {
    const snapshot = await getDocs(collection(db, "plants"));
    snapshot.forEach(doc => {
      const data = doc.data();
      // Lưu vào map: key = id, value = name
      plantMap[doc.id] = data.name; 
      
      // Thêm vào dropdown filter
      const opt = document.createElement("option");
      opt.value = data.name; // Filter theo tên
      opt.textContent = data.name;
      select.appendChild(opt);
    });
  } catch (e) {
    console.error("Lỗi tải danh sách cây:", e);
  }
}

// ======================= 3. LẮNG NGHE LỊCH SỬ TƯỚI =======================
function setupHistoryListener() {
  const historyRef = collection(db, "watering_history");
  const q = query(historyRef, orderBy("timestamp", "desc"));

  onSnapshot(q, (snapshot) => {
    historyData = [];
    
  snapshot.forEach(doc => {
    const data = doc.data();
    if (!plantMap[data.plantId]) return;

    let dateObj;
    
    if (data.timestamp && typeof data.timestamp.toDate === 'function') {
      dateObj = data.timestamp.toDate(); 
    } else {
      dateObj = new Date(data.timestamp);
    }

    const timeStr = dateObj.toLocaleString("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });

    historyData.push({
      id: doc.id,
      plant: plantMap[data.plantId],
      time: timeStr,
      type: data.type || data.mode
    });
  });
      renderTable();  
    });
}

// ======================= 4. RENDER BẢNG (LOGIC CŨ) =======================
function renderTable() {
  const tbody = document.querySelector("#historyTable tbody");
  if (!tbody) return;
  tbody.innerHTML = "";

  const filtered = applyFilters(historyData);
  const paginated = paginate(filtered, currentPageHistory, rowsPerPage);

  paginated.data.forEach((row, i) => {
    const tr = document.createElement("tr");
    
    // STT tính theo trang
    const stt = (currentPageHistory - 1) * rowsPerPage + i + 1;
    
    const isManual = row.type === "manual";

    tr.innerHTML = `
      <td>${stt}</td>
      <td>${row.plant}</td>
      <td>${row.time}</td>
      <td><span class="${isManual ? "type-manual" : "type-auto"}">
        ${isManual ? "Thủ công" : "Tự động"}
      </span></td>
    `;

    tbody.appendChild(tr);
  });

  renderPagination(paginated.totalPages);
}

// ======================= 5. LỌC & SẮP XẾP (LOGIC CŨ) =======================
function applyFilters(data) {
  let result = [...data];

  const plantEl = document.getElementById("filterPlant");
  const dateEl = document.getElementById("filterDate");
  const sortEl = document.getElementById("sortBy");

  if (!plantEl) return result;

  const plantVal = plantEl.value;
  const dateVal = dateEl.value;
  const sortVal = sortEl.value;

  // Lọc theo tên cây
  if (plantVal) {
      result = result.filter(item => item.plant === plantVal);
  }

  // Lọc theo ngày (So sánh chuỗi startWith YYYY-MM-DD)
  if (dateVal) {
      result = result.filter(item => item.time.startsWith(dateVal));
  }

  // Sắp xếp
  if (sortVal === "date_desc") result.sort((a, b) => b.time.localeCompare(a.time));
  if (sortVal === "date_asc") result.sort((a, b) => a.time.localeCompare(b.time));
  if (sortVal === "plant_asc") result.sort((a, b) => a.plant.localeCompare(b.plant));
  if (sortVal === "plant_desc") result.sort((a, b) => b.plant.localeCompare(a.plant));

  return result;
}

// ======================= 6. PHÂN TRANG (LOGIC CŨ) =======================
function paginate(data, page, rows) {
  const start = (page - 1) * rows;
  const end = start + rows;
  return {
    data: data.slice(start, end),
    totalPages: Math.ceil(data.length / rows)
  };
}

function renderPagination(totalPages) {
  const container = document.getElementById("pagination");
  if (!container) return;
  container.innerHTML = "";

  if (totalPages <= 1) return;

  const createBtn = (text, page) => {
    const btn = document.createElement("button");
    btn.textContent = text;
    if (page === currentPageHistory) btn.classList.add("active");
    btn.onclick = () => {
      currentPageHistory = page;
      renderTable();
    };
    return btn;
  };

  container.appendChild(createBtn(1, 1));

  if (currentPageHistory > 4) container.appendChild(createDots());

  let start = Math.max(2, currentPageHistory - 2);
  let end = Math.min(totalPages - 1, currentPageHistory + 2);

  for (let i = start; i <= end; i++) {
    container.appendChild(createBtn(i, i));
  }

  if (currentPageHistory < totalPages - 3) container.appendChild(createDots());

  if (totalPages > 1) container.appendChild(createBtn(totalPages, totalPages));
}

function createDots() {
    const dots = document.createElement("span");
    dots.textContent = "...";
    dots.style.padding = "6px";
    return dots;
}

// ======================= 7. EVENTS =======================
function setupFilterEvents() {
  const btn = document.getElementById("applyFilter");
  if (btn) {
    btn.onclick = () => {
      currentPageHistory = 1;
      renderTable();
    };
  }
}

