import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getAuth, signOut } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyAM3foQ8dECuomO2H1Z0KDIRKK71CTd-9M",
    authDomain: "tt-iot-9805a.firebaseapp.com",
    projectId: "tt-iot-9805a",
    storageBucket: "tt-iot-9805a.firebasestorage.app",
    messagingSenderId: "681361856872",
    appId: "1:681361856872:web:961c1771a11c89a4c91edd",
    measurementId: "G-DBYFSBJN1T"
};

// Khởi tạo App
const app = initializeApp(firebaseConfig);

// Export Auth
export const auth = getAuth(app);

// 2. Export Database 
export const db = getFirestore(app);

// Hàm Logout
window.handleLogout = async function() {
        try {
            await signOut(auth);
            localStorage.removeItem("isLoggedIn");
            localStorage.removeItem("currentPage");
            window.location.href = "login.html";
        } catch (error) {
            console.error("Lỗi đăng xuất:", error);
            alert("Có lỗi xảy ra: " + error.message);
        }
};