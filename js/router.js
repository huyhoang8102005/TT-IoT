// ======================= 1. CHECK LOGIN (ROUTE GUARD) =======================
(function checkLogin() {
  // Kiểm tra xem có đăng nhập chưa
  const isLoggedIn = localStorage.getItem("isLoggedIn");
  
  // Nếu chưa  -> Đá về trang login ngay lập tức
  if (!isLoggedIn) {
    window.location.href = "login.html";
  }
})();

let loadingStart = 0;

const lastPage = localStorage.getItem("currentPage") || "dashboard";
loadPage(lastPage);

// ======================= SHOW / HIDE LOADING =======================
function showLoading() {
  loadingStart = Date.now();
  const overlay = document.getElementById("loadingOverlay");
  if(overlay) overlay.classList.remove("hidden");
}

function hideLoading() {
  const now = Date.now();
  const elapsed = now - loadingStart;
  const MIN_TIME = 300;
  const delay = elapsed < MIN_TIME ? MIN_TIME - elapsed : 0;

  setTimeout(() => {
    const overlay = document.getElementById("loadingOverlay");
    if(overlay) overlay.classList.add("hidden");
  }, delay);
}
window.hidePageLoading = hideLoading;

// ======================= LOAD PAGE FUNCTION ========================
function loadPage(page) {
  showLoading();

  localStorage.setItem("currentPage", page);

  fetch(`pages/${page}.html`)
    .then(res => {
        if (!res.ok) throw new Error("Page not found");
        return res.text();
    })
    .then(html => {
      document.getElementById("content").innerHTML = html;

      // ============ DASHBOARD ============
      if (page === "dashboard") {
        if (!window.dashboardLoaded) {
          const script = document.createElement("script");
          script.src = "./js/dashboard.js";
          script.type = "module";
          script.onload = () => {
            if(window.initDashboard) window.initDashboard();
            // hideLoading();
          };
          document.body.appendChild(script);
          window.dashboardLoaded = true;
        } else {
          if(window.initDashboard) window.initDashboard();
          // hideLoading();
        }
      }

      // ============ PLANTS ============
      else if (page === "plants") {
        if (!window.plantsLoaded) {
          const script = document.createElement("script");
          script.src = "./js/plants.js";
          script.type = "module";
          script.onload = () => {
            if(window.initPlants) window.initPlants();
          };
          document.body.appendChild(script);
          window.plantsLoaded = true;
        } else {
          if(window.initPlants) window.initPlants();
        }
        hideLoading();
      }

      // ============ PLANT DETAIL ============
      else if (page === "plant") {
        if (!window.plantLoaded) {
          const script = document.createElement("script");
          script.src = "./js/plant.js";
          script.type = "module";
          script.onload = () => {
            if (window.initPlantPage) window.initPlantPage();
            // hideLoading();
          };
          document.body.appendChild(script);
          window.plantLoaded = true;
        } else {
          if (window.initPlantPage) window.initPlantPage();
          // hideLoading();
        }
      }

      // ============ HISTORY ============
      else if (page === "history") {
        if (!window.historyLoaded) {
          const script = document.createElement("script");
          script.src = "./js/history.js";
          script.type = "module";
          script.onload = () => {
            if(window.initHistoryPage) window.initHistoryPage();
            hideLoading();
          };
          document.body.appendChild(script);
          window.historyLoaded = true;
        } else {
          if(window.initHistoryPage) window.initHistoryPage();
          hideLoading();
        }
      }

      // ============ SCHEDULE ============
      else if (page === "schedule") {
        if (!window.scheduleLoaded) {
          const script = document.createElement("script");
          script.src = "./js/schedule.js";
          script.type = "module";
          script.onload = () => {
            if(window.initSchedulePage) window.initSchedulePage();
            hideLoading();
          };
          document.body.appendChild(script);
          window.scheduleLoaded = true;
        } else {
          if(window.initSchedulePage) window.initSchedulePage();
          hideLoading();
        }
      } 
      
      else {
          hideLoading();
      }
    })
    .catch(err => {
        console.error("Lỗi load trang:", err);
        hideLoading();
    });
}