import { auth } from "../firebase/auth.js"

import { 
    createUserWithEmailAndPassword, 
    signInWithEmailAndPassword,
    GoogleAuthProvider,
    signInWithPopup,
    updateProfile,
    getAdditionalUserInfo,
    deleteUser
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

// Khởi tạo Provider cho Google
const googleProvider = new GoogleAuthProvider();

const container = document.getElementById('container');
const registerBtn = document.getElementById('register');
const loginBtn = document.getElementById('login');

if(registerBtn) registerBtn.addEventListener('click', () => container.classList.add("active"));
if(loginBtn) loginBtn.addEventListener('click', () => container.classList.remove("active"));

function redirectToDashboard() {
    localStorage.setItem("isLoggedIn", "true");
    localStorage.setItem("currentPage", "dashboard");
    window.location.href = "index.html"; 
}

const statusModal = document.getElementById('statusModal');
const modalTitle = document.getElementById('modalTitle');
const modalMessage = document.getElementById('modalMessage');
const modalIcon = document.getElementById('modalIcon');
const closeStatusModalBtn = document.getElementById('closeStatusModalBtn');

if (closeStatusModalBtn) {
    closeStatusModalBtn.addEventListener('click', () => {
        statusModal.classList.remove('show');
    });
}

function showModal(title, msg, isSuccess) {
    if (!statusModal) { alert(msg); return; } // Fallback nếu chưa thêm HTML

    // 1. Set nội dung
    modalTitle.innerText = title;
    modalMessage.innerText = msg;

    // 2. Xử lý giao diện (Xóa class cũ để tránh trùng)
    statusModal.classList.remove('success', 'error');
    statusModal.classList.add(isSuccess ? 'success' : 'error');

    // 3. Đổi Icon
    modalIcon.innerHTML = isSuccess 
        ? '<i class="fa-solid fa-check"></i>' 
        : '<i class="fa-solid fa-xmark"></i>';

    // 4. Hiện lên
    statusModal.classList.add('show');
}

// Xử lý ĐĂNG KÝ
const signupForm = document.getElementById('signup-form');
if (signupForm) {
    signupForm.addEventListener('submit', function(e) {
        e.preventDefault();
        const name = document.getElementById('signup-name').value;
        const email = document.getElementById('signup-email').value;

        const btn = signupForm.querySelector('button');
        const oldText = btn.innerText;
        btn.innerText = "Đang gửi...";
        btn.disabled = true;

        const templateParams = {
            from_name: name,
            from_email: email,
            message: `User: ${name} (${email}) xin cấp account.`
        };

        emailjs.send('service_inji2pw', 'template_cgfuwdc', templateParams)
            .then(function() {
                showModal("Đã Gửi Yêu Cầu!", "Vui lòng kiểm tra email sau 24h để nhận tài khoản.", true);
                signupForm.reset();
                container.classList.remove("active");
            }, function(error) {
                showModal("Gửi Thất Bại", "Không thể gửi email lúc này. Vui lòng thử lại.", false);
            })
            .finally(() => {
                btn.innerText = oldText;
                btn.disabled = false;
            });
    });
}

// Xử lý ĐĂNG NHẬP
const signinForm = document.getElementById('signin-form');
if (signinForm) {
    signinForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('signin-email').value;
        const password = document.getElementById('signin-pass').value;

        try {
            await signInWithEmailAndPassword(auth, email, password);
            redirectToDashboard();
        } catch (error) {
            let msg = "Đã có lỗi xảy ra.";
            if (error.code === 'auth/invalid-credential' || error.code === 'auth/user-not-found' || error.code === 'auth/wrong-password') 
                msg = "Email hoặc mật khẩu không chính xác.";
            else if (error.code === 'auth/too-many-requests') 
                msg = "Quá nhiều lần thử sai. Vui lòng thử lại sau.";
            
            showModal("Đăng Nhập Thất Bại", msg, false);
        }
    });
}

// Xử lý GOOGLE
const handleGoogleLogin = async () => {
    try {
        const result = await signInWithPopup(auth, googleProvider);
        const details = getAdditionalUserInfo(result);

        if (details.isNewUser) {
            await deleteUser(result.user);
            showModal("Truy Cập Bị Từ Chối", "Email này chưa được cấp phép trong hệ thống. Vui lòng liên hệ Admin.", false);
            return;
        }

        redirectToDashboard();
    } catch (error) {
        showModal("Lỗi Google", error.message, false);
    }
};

const googleBtnSignup = document.getElementById('google-btn-signup');
const googleBtnSignin = document.getElementById('google-btn-signin');

if(googleBtnSignup) googleBtnSignup.addEventListener('click', (e) => { e.preventDefault(); handleGoogleLogin(); });
if(googleBtnSignin) googleBtnSignin.addEventListener('click', (e) => { e.preventDefault(); handleGoogleLogin(); });