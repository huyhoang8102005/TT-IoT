function toggleSidebar() {
  const sidebar = document.getElementById("sidebar");
  const toggleIcon = document.getElementById("toggleIcon");

  const isExpanded = sidebar.classList.toggle("expanded");

  toggleIcon.src = isExpanded ? "./icons/close.svg" : "./icons/open.svg";
}
function setActive(pageName) {
  // 1. Xóa class active ở tất cả các thẻ li
  const listItems = document.querySelectorAll('.menu li');
  listItems.forEach(item => {
    item.classList.remove('active');
  });

  // 2. Thêm class active vào thẻ li được chọn
  const activeItem = document.getElementById('nav-' + pageName);
  if (activeItem) {
    activeItem.classList.add('active');
    
    if (pageName !== 'settings') {
        localStorage.setItem('activeNav', pageName);
    }
  }
}

(function initActiveState() {
    const path = window.location.pathname;
    if (path.includes('chatbox.html')) {
        setActive('settings');
        return; 
    }
    const savedPage = localStorage.getItem('activeNav') || 'dashboard';
    setActive(savedPage);
})();