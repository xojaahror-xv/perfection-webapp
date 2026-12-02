// Wait for DOM to load
document.addEventListener('DOMContentLoaded', () => {
    let userName = localStorage.getItem('user_name');
    let userPhone = localStorage.getItem('user_phone');
    let userLevel = localStorage.getItem('user_level');
    
    // Select all nav items and sections
    const navItems = document.querySelectorAll('.nav-item');
    const sections = document.querySelectorAll('.app-section');
    const pageTitle = document.querySelector('.app-title');
    
    // Tab switching logic
    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            if (localStorage.getItem('registered') !== 'true') {
                return; // Prevent navigating away during registration
            }
            const target = item.getAttribute('data-target');
            switchTab(target);
        });
    });

    // Make switchTab globally available
    window.switchTab = function(targetId) {
        const isAuthStep = targetId.startsWith('auth-') || targetId.startsWith('reg-');
        if (localStorage.getItem('registered') !== 'true' && !isAuthStep) {
            return; // Only allow auth steps if not registered
        }

        // Remove active class from all nav items
        document.querySelectorAll('.nav-item').forEach(nav => {
            nav.classList.remove('active');
            // Check if this nav targets the requested section
            if(nav.getAttribute('data-target') === targetId) {
                nav.classList.add('active');
            }
        });

        // Hide all sections, show target
        document.querySelectorAll('.app-section').forEach(sec => {
            sec.classList.remove('active');
        });
        
        const targetSection = document.getElementById(targetId + '-section');
        if(targetSection) {
            targetSection.classList.add('active');
        }

        if (targetId === 'speaking') {
            if (window.renderSpeakingMain) window.renderSpeakingMain();
        }

        if (targetId === 'writing') {
            if (window.loadWritingTasks) window.loadWritingTasks();
        }

        if (targetId === 'lessons') {
            if (window.loadVideoLessons) window.loadVideoLessons();
        }

        if (targetId === 'rating') {
            if (window.loadLeaderboard) window.loadLeaderboard();
        }

        // Update header title based on tab
        const titleEl = document.querySelector('.app-title');
        const titles = {
            'home': 'Perfection English',
            'lessons': 'Lessons',
            'rating': 'Leaderboard',
            'profile': 'Profile',
            'writing': 'Writing AI',
            'speaking': 'Speaking AI'
        };
        
        if (titles[targetId]) {
            document.querySelector('.app-title').innerText = titles[targetId];
        }
    };

    // Initialize Telegram Web App
    if (window.Telegram && window.Telegram.WebApp) {
        const tg = window.Telegram.WebApp;
        tg.expand(); 
        
        // Match theme
        if (tg.colorScheme === 'dark') {
            document.documentElement.style.setProperty('--bg-main', '#1f2937');
            document.documentElement.style.setProperty('--bg-card', '#111827');
            document.documentElement.style.setProperty('--text-main', '#f9fafb');
            document.documentElement.style.setProperty('--text-muted', '#9ca3af');
            document.documentElement.style.setProperty('--border-color', '#374151');
            tg.setHeaderColor('#1f2937');
            tg.setBackgroundColor('#1f2937');
        } else {
            tg.setHeaderColor('#f3f4f6');
            tg.setBackgroundColor('#f3f4f6');
        }

        // Check if user info is available from Telegram
        if (tg.initDataUnsafe && tg.initDataUnsafe.user) {
            document.getElementById('reg-name').value = tg.initDataUnsafe.user.first_name + ' ' + (tg.initDataUnsafe.user.last_name || '');
        }
    }

    // User Data & XP System
    let userXP = parseInt(localStorage.getItem('user_xp') || '0');

// Gamification API (Firebase)
function getLocalDateStr(dateObj = new Date()) {
    return dateObj.getFullYear() + '-' + String(dateObj.getMonth() + 1).padStart(2, '0') + '-' + String(dateObj.getDate()).padStart(2, '0');
}

function parseLocalDate(dateStr) {
    const parts = (dateStr || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    return new Date(parts[0], parts[1] - 1, parts[2]);
}

window.addXP = async function(points, reason) {
    const pts = parseInt(points, 10) || 0;
    if (pts <= 0) return;

    // Always update local cache immediately so UI stays responsive
    const cachedXP = (parseInt(localStorage.getItem('user_xp') || '0', 10) || 0) + pts;
    localStorage.setItem('user_xp', String(cachedXP));
    const xpEl = document.getElementById('profile-stat-xp');
    if (xpEl) xpEl.innerText = cachedXP + ' xp';

    const userId = localStorage.getItem('firebase_user_id');
    if (!userId || !window.firebaseDB || !window.firebaseGetDoc || !window.firebaseDoc) return;

    try {
        const userRef = window.firebaseDoc(window.firebaseDB, "users", userId);
        const docSnap = await window.firebaseGetDoc(userRef);
        if (docSnap.exists()) {
            const currentXP = docSnap.data().xp || 0;
            const newXP = currentXP + pts;
            if (window.firebaseUpdateDoc) {
                await window.firebaseUpdateDoc(userRef, { xp: newXP });
            } else if (window.firebaseSetDoc) {
                await window.firebaseSetDoc(userRef, { xp: newXP }, { merge: true });
            }

            localStorage.setItem('user_xp', String(newXP));
            if (xpEl) xpEl.innerText = newXP + ' xp';

            if (window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.HapticFeedback) {
                window.Telegram.WebApp.HapticFeedback.notificationOccurred("success");
            }
            console.log(`+${pts} XP added! Reason: ${reason}. Total: ${newXP}`);
        }
    } catch (e) {
        console.error("Failed to add XP:", e);
    }
}

// Gamification: Streak System
window.checkAndUpdateStreak = async function() {
    const userId = localStorage.getItem('firebase_user_id');
    if (!userId || !window.firebaseDB || !window.firebaseGetDoc || !window.firebaseDoc) return;

    try {
        const userRef = window.firebaseDoc(window.firebaseDB, "users", userId);
        const docSnap = await window.firebaseGetDoc(userRef);

        if (docSnap.exists()) {
            const data = docSnap.data();
            let streak = data.streak || 0;
            const lastLoginStr = data.last_login_date; // YYYY-MM-DD
            let loginHistory = Array.isArray(data.login_history) ? [...data.login_history] : [];

            const now = new Date();
            const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const todayStr = getLocalDateStr(todayMidnight);

            let isNewDay = false;

            if (!lastLoginStr) {
                streak = 1;
                loginHistory = [todayStr];
                isNewDay = true;
            } else if (lastLoginStr !== todayStr) {
                const lastDate = parseLocalDate(lastLoginStr);
                const diffDays = lastDate
                    ? Math.round((todayMidnight.getTime() - lastDate.getTime()) / (1000 * 60 * 60 * 24))
                    : 2;

                if (diffDays === 1) {
                    streak += 1;
                } else {
                    streak = 1;
                }

                if (!loginHistory.includes(todayStr)) {
                    loginHistory.push(todayStr);
                }
                isNewDay = true;
            }

            // If it's a legacy user with no history but has streak
            if (loginHistory.length === 0 && lastLoginStr) {
                loginHistory.push(lastLoginStr);
                if (lastLoginStr !== todayStr) loginHistory.push(todayStr);
                isNewDay = true;
            }

            if (isNewDay && window.firebaseUpdateDoc) {
                await window.firebaseUpdateDoc(userRef, {
                    streak: streak,
                    last_login_date: todayStr,
                    login_history: loginHistory
                });
            }

            const profileStreakEl = document.getElementById('profile-stat-streak');
            if (profileStreakEl) profileStreakEl.innerText = streak;

            // Update the UI Header Badge
            const streakBadge = document.querySelector('.streak-badge span');
            if (streakBadge) {
                streakBadge.innerText = streak;
                const fireIcon = document.querySelector('.streak-badge i');
                if (fireIcon) {
                    fireIcon.style.color = streak === 0 ? '#9ca3af' : '#f97316';
                }
            }

            // Render Calendar
            renderStreakCalendar(loginHistory);
        }
    } catch (e) {
        console.error("Streak calculation error:", e);
    }
}

// Function to render Duolingo-style streak calendar
window.renderStreakCalendar = function(loginHistory) {
    const container = document.getElementById('streak-calendar-container');
    if (!container) return;

    const date = new Date();
    const year = date.getFullYear();
    const month = date.getMonth(); // 0-indexed
    
    const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    
    // Get number of days in the month
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // Get first day of the month (0 = Sunday, 1 = Monday, etc.)
    let firstDay = new Date(year, month, 1).getDay();
    // Make Monday first day (if Sunday, make it 6, otherwise -1)
    firstDay = firstDay === 0 ? 6 : firstDay - 1;

    let html = `
        <div class="streak-calendar">
            <div class="calendar-header">
                <div class="calendar-title"><i class="ph-fill ph-calendar-check text-orange"></i> ${monthNames[month]} ${year}</div>
            </div>
            <div class="calendar-grid">
                <div class="calendar-day-header">Mon</div>
                <div class="calendar-day-header">Tue</div>
                <div class="calendar-day-header">Wed</div>
                <div class="calendar-day-header">Thu</div>
                <div class="calendar-day-header">Fri</div>
                <div class="calendar-day-header">Sat</div>
                <div class="calendar-day-header">Sun</div>
    `;

    // Fill empty slots before 1st day
    for (let i = 0; i < firstDay; i++) {
        html += `<div class="calendar-day empty"></div>`;
    }

    const todayStr = getLocalDateStr(date);

    for (let day = 1; day <= daysInMonth; day++) {
        const currentDayStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const isActive = loginHistory.includes(currentDayStr);
        const isToday = currentDayStr === todayStr;
        
        let classes = 'calendar-day';
        if (isActive) classes += ' active-streak';
        if (isToday) classes += ' today';
        
        html += `<div class="${classes}">${day}</div>`;
    }

    html += `
            </div>
        </div>
    `;

    container.innerHTML = html;
}

// Data Sync Logic for Profile and Gamification
window.syncUserData = async function() {
    const userId = localStorage.getItem('firebase_user_id');
    if (!userId || !window.firebaseDB || !window.firebaseGetDoc || !window.firebaseDoc) return;
    
    try {
        const userRef = window.firebaseDoc(window.firebaseDB, "users", userId);
        const docSnap = await window.firebaseGetDoc(userRef);
        
        if (docSnap.exists()) {
            const data = docSnap.data();
            
            // 1. Sync Progress (Completed Lessons)
            if (data.completed_lessons) {
                window.userCompletedLessons = data.completed_lessons;
            }
            const lsEl = document.getElementById('profile-stat-lessons');
            if (lsEl) lsEl.innerText = window.userCompletedLessons.length;
            
            // 2. Sync Profile Stats
            const realXP = data.xp || 0;
            const streak = data.streak || 0;
            const isPremium = data.isPremium || false;
            
            localStorage.setItem('user_xp', realXP);
            localStorage.setItem('is_premium', isPremium ? 'true' : 'false');
            
            const xpEl = document.getElementById('profile-stat-xp');
            if (xpEl) xpEl.innerText = realXP + ' xp';
            
            const streakEl = document.getElementById('profile-stat-streak');
            if (streakEl) streakEl.innerText = streak;
            
            // Re-render Video Grid if it's open to show checkmarks
            if (window.filterVideoLessons) {
                const activeChip = document.querySelector('.filter-chip.active');
                if (activeChip) {
                    const cat = activeChip.dataset.cat || 'all';
                    window.filterVideoLessons(cat);
                }
            }
            
            // Run existing checkAndUpdateStreak logic for today's increment
            if (window.checkAndUpdateStreak) {
                window.checkAndUpdateStreak();
            }
        }
    } catch(e) {
        console.error("Error syncing user data:", e);
    }
}
    
    window.nextAuthStep = function(stepNumber) {
        document.querySelectorAll('.auth-step').forEach(step => step.classList.remove('active'));
        const stepEl = document.getElementById('auth-step-' + stepNumber);
        if (stepEl) stepEl.classList.add('active');
    };

    function updateUserUI() {
        let currentUserName = localStorage.getItem('user_name') || userName;
        let currentUserLevel = localStorage.getItem('user_level') || userLevel;
        let currentUserPhone = localStorage.getItem('user_phone') || userPhone;

        if (currentUserName) {
            const welcomeText = document.querySelector('#home-section .welcome-area h2');
            if (welcomeText) welcomeText.innerText = 'Hello, ' + currentUserName.split(' ')[0] + ' 👋';
            const profileName = document.querySelector('.profile-name');
            if (profileName) profileName.innerText = currentUserName;
        }
        if (currentUserLevel) {
            const profileRole = document.querySelector('.profile-role');
            if (profileRole) profileRole.innerText = "Student • " + currentUserLevel;
        }
        if (currentUserPhone) {
            let phoneEl = document.querySelector('.profile-phone');
            if(phoneEl) phoneEl.innerText = currentUserPhone;
        }
        
        let avatar = localStorage.getItem('user_avatar');
        if(avatar) {
            const avatarImg = document.querySelector('.profile-avatar img');
            if (avatarImg) avatarImg.src = avatar;
        }

        if (localStorage.getItem('dark_mode') === 'true') {
            document.body.classList.add('dark-mode');
            let dmToggle = document.getElementById('dark-mode-toggle');
            if(dmToggle) dmToggle.checked = true;
        }

        // Premium Badge Logic
        const isPremium = localStorage.getItem('is_premium') === 'true';
        const roleText = "Student" + (currentUserLevel ? ` • ${currentUserLevel}` : "");
        const profileRole = document.querySelector('.profile-role');
        const buyBtn = document.getElementById('btn-buy-premium');

        if (profileRole) {
            if (isPremium) {
                profileRole.innerHTML = `👑 <span style="color:#FFD700; font-weight:800;">PREMIUM</span> • ${roleText}`;
                if (buyBtn) buyBtn.style.display = 'none';
            } else {
                profileRole.innerText = roleText;
                if (buyBtn) buyBtn.style.display = 'block';
            }
        }

        // Fetch Real XP from Firebase
        const cachedXP = parseInt(localStorage.getItem('user_xp') || '0', 10) || 0;
        const xpEl = document.getElementById('profile-stat-xp');
        if (xpEl) xpEl.textContent = cachedXP + ' xp';

        const userId = localStorage.getItem('firebase_user_id');
        if (userId && window.firebaseDB && window.firebaseGetDoc && window.firebaseDoc) {
            window.firebaseGetDoc(window.firebaseDoc(window.firebaseDB, "users", userId)).then(docSnap => {
                if (docSnap.exists()) {
                    const realXP = docSnap.data().xp || 0;
                    localStorage.setItem('user_xp', String(realXP));
                    if (xpEl) xpEl.textContent = realXP + ' xp';
                }
            }).catch(() => {});
        }

        document.querySelectorAll('.lb-score').forEach(el => {
            if (el.previousElementSibling && el.previousElementSibling.textContent.includes('You')) {
                el.textContent = cachedXP + ' xp';
            }
        });
    }
    window.updateUserUI = updateUserUI;

    // Header menu & bell buttons + Resources search
    const menuBtn = document.getElementById('menu-btn');
    if (menuBtn) {
        menuBtn.style.cursor = 'pointer';
        menuBtn.addEventListener('click', () => {
            if (localStorage.getItem('registered') === 'true') {
                switchTab('profile');
            }
        });
    }

    const bellBtn = document.querySelector('.header-right .ph-bell');
    if (bellBtn) {
        bellBtn.style.cursor = 'pointer';
        bellBtn.addEventListener('click', () => {
            const streak = document.querySelector('.streak-badge span')?.innerText || '0';
            const msg = `🔥 Kundalik seriyangiz: ${streak} kun! Har kuni kamida 1 ta dars yoki test bajarib XP yig'ing.`;
            if (window.Telegram?.WebApp?.showAlert) {
                window.Telegram.WebApp.showAlert(msg);
            } else {
                alert(msg);
            }
        });
    }

    const resourceSearchInput = document.querySelector('#resources-section .search-input');
    if (resourceSearchInput) {
        resourceSearchInput.addEventListener('input', (e) => {
            const q = e.target.value.trim().toLowerCase();
            document.querySelectorAll('#resources-section .resource-card').forEach(card => {
                const text = card.innerText.toLowerCase();
                card.style.display = (!q || text.includes(q)) ? '' : 'none';
            });
        });
    }

    // Check Login & Daily XP
    if (localStorage.getItem('registered') === 'true') {
        const appContainer = document.querySelector('.app-container');
        if (appContainer) {
            appContainer.classList.remove('not-registered');
        }
        
        // Gamification: Update Streak and Sync Data
        setTimeout(() => {
            if (window.syncUserData) {
                window.syncUserData();
            } else if (window.checkAndUpdateStreak) {
                window.checkAndUpdateStreak();
            }
            updateUserUI(); // Safe to update UI after a delay
        }, 500); 

        const lastLogin = localStorage.getItem('last_login');
        const today = new Date().toDateString();
        if (lastLogin !== today) {
            addXP(5, "Daily login"); // Daily login
            localStorage.setItem('last_login', today);
        }
        
        // Ensure home tab is shown immediately
        switchTab('home');
    } else {
        // Show registration section
        const appContainer = document.querySelector('.app-container');
        if (appContainer) appContainer.classList.add('not-registered');
        switchTab('auth');
    }

    // Registration Form Submit
    const regMainForm = document.getElementById('reg-main-form');
    if (regMainForm) {
        regMainForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                const name = document.getElementById('reg-name').value.trim();
                const phone = document.getElementById('reg-phone').value.trim();
                const level = document.getElementById('reg-level').value;
                const todayStr = getLocalDateStr();

                localStorage.setItem('registered', 'true');
                localStorage.setItem('user_name', name);
                localStorage.setItem('user_phone', phone);
                localStorage.setItem('user_level', level);
                localStorage.setItem('user_xp', '50');
                localStorage.setItem('last_login', new Date().toDateString());

                const appContainer = document.querySelector('.app-container');
                if (appContainer) {
                    appContainer.classList.remove('not-registered');
                }

                // Determine user ID (Telegram ID or persistent browser fallback)
                const tUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
                let uid = tUser?.id ? String(tUser.id) : localStorage.getItem('firebase_user_id');
                if (!uid) {
                    uid = 'web_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
                }
                localStorage.setItem('firebase_user_id', uid);

                // Save to Firebase if available
                if (window.firebaseDB && window.firebaseSetDoc && window.firebaseDoc) {
                    try {
                        const userRef = window.firebaseDoc(window.firebaseDB, "users", uid);
                        await window.firebaseSetDoc(userRef, {
                            id: uid,
                            name: name,
                            full_name: name,
                            phone: phone,
                            level: level,
                            username: tUser?.username || '',
                            xp: 50,
                            streak: 1,
                            last_login_date: todayStr,
                            login_history: [todayStr],
                            avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=random&color=fff`,
                            completed_lessons: [],
                            registered_at: new Date().toISOString(),
                            joined_at: new Date().toISOString()
                        }, { merge: true });
                    } catch(err) {
                        console.error("Firebase save on register failed:", err);
                    }
                }

                userName = name;
                userPhone = phone;
                userLevel = level;

                updateUserUI();
                if (window.syncUserData) window.syncUserData();
                switchTab('home');
            } catch (error) {
                alert("Xatolik (Submit): " + error.message);
            }
        });
    }

    // Open Resource details
    window.openResource = function(type) {
        document.querySelectorAll('.app-section').forEach(sec => sec.classList.remove('active'));
        const target = document.getElementById(type + '-section');
        if(target) target.classList.add('active');
        const titles = { 'alphabet': 'Alphabet', 'numbers': 'Numbers', 'phrases': 'Phrases', 'grammar': 'Grammar' };
        document.querySelector('.app-title').innerText = titles[type] || 'Resources';
        if (type === 'numbers' && window.generateNumbers) {
            window.generateNumbers();
        }
    };

    // Image Upload Logic
    let currentImageData = null;
    const imageInput = document.getElementById('writing-image');
    const previewContainer = document.getElementById('image-preview-container');
    const previewImg = document.getElementById('preview-img');
    const removeImageBtn = document.getElementById('remove-image-btn');

    if (imageInput) {
        imageInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = function(event) {
                    currentImageData = event.target.result; // Data URL (Base64)
                    previewImg.src = currentImageData;
                    previewContainer.style.display = 'block';
                    document.getElementById('upload-label').style.display = 'none';
                };
                reader.readAsDataURL(file);
            }
        });

        removeImageBtn.addEventListener('click', (e) => {
            e.preventDefault();
            imageInput.value = '';
            currentImageData = null;
            previewImg.src = '';
            previewContainer.style.display = 'none';
            document.getElementById('upload-label').style.display = 'flex';
        });
    }

    // Writing Tasks List and Loading Logic
    let loadedWritingTasks = [];

    window.loadWritingTasks = async function() {
        const selectEl = document.getElementById('writing-topic-select');
        if (!selectEl) return;
        
        // Skip if already loaded
        if (loadedWritingTasks.length > 0) return;

        try {
            if (window.firebaseDB && window.firebaseGetDocs && window.firebaseCollection) {
                const db = window.firebaseDB;
                const snap = await window.firebaseGetDocs(window.firebaseCollection(db, "writing_tasks"));
                if (!snap.empty) {
                    loadedWritingTasks = [];
                    snap.forEach(doc => {
                        loadedWritingTasks.push({
                            id: doc.id,
                            ...doc.data()
                        });
                    });
                    
                    // Sort tasks by level/id
                    loadedWritingTasks.sort((a, b) => {
                        if (a.level !== b.level) {
                            return a.level.localeCompare(b.level);
                        }
                        return (a.id || 0) - (b.id || 0);
                    });
                    
                    // Populate select dropdown
                    selectEl.innerHTML = '<option value="free">Free Topic / Erkin mavzu</option>';
                    loadedWritingTasks.forEach(task => {
                        const option = document.createElement('option');
                        option.value = task.id;
                        option.textContent = `[${task.level}] ${task.title}`;
                        selectEl.appendChild(option);
                    });
                }
            }
        } catch (error) {
            console.error("Failed to load writing tasks from Firestore:", error);
        }
    };

    // Handle topic select change
    const topicSelect = document.getElementById('writing-topic-select');
    if (topicSelect) {
        topicSelect.addEventListener('change', (e) => {
            const val = e.target.value;
            const detailsContainer = document.getElementById('writing-topic-details');
            const titleEl = document.getElementById('writing-topic-title');
            const promptEl = document.getElementById('writing-topic-prompt');
            const imgContainer = document.getElementById('writing-topic-image-container');
            const imgEl = document.getElementById('writing-topic-img');
            const attachContainer = document.getElementById('writing-topic-attachment-container');
            const attachLink = document.getElementById('writing-topic-attachment-link');
            const attachName = document.getElementById('writing-topic-attachment-name');
            const typeSelect = document.getElementById('writing-type');

            if (val === 'free') {
                if (detailsContainer) detailsContainer.style.display = 'none';
                if (typeSelect) {
                    typeSelect.disabled = false;
                    typeSelect.value = 'General';
                }
            } else {
                const task = loadedWritingTasks.find(t => t.id === val);
                if (task) {
                    if (titleEl) titleEl.textContent = `[${task.level}] ${task.title}`;
                    if (promptEl) promptEl.textContent = task.prompt;

                    // Image
                    if (task.image) {
                        if (imgEl) imgEl.src = task.image;
                        if (imgContainer) imgContainer.style.display = 'block';
                    } else {
                        if (imgContainer) imgContainer.style.display = 'none';
                    }

                    // Attachment
                    if (task.attachment) {
                        if (attachLink) {
                            attachLink.href = task.attachment;
                            attachLink.download = task.attachment_name || 'attachment';
                        }
                        if (attachName) {
                            attachName.textContent = task.attachment_name || 'Faylni yuklab olish';
                        }
                        if (attachContainer) attachContainer.style.display = 'block';
                    } else {
                        if (attachContainer) attachContainer.style.display = 'none';
                    }

                    if (detailsContainer) detailsContainer.style.display = 'block';

                    // Update Writing Type selection
                    if (typeSelect) {
                        let found = false;
                        for (let i = 0; i < typeSelect.options.length; i++) {
                            if (typeSelect.options[i].value === task.level) {
                                typeSelect.value = task.level;
                                found = true;
                                break;
                            }
                        }
                        if (!found) {
                            for (let i = 0; i < typeSelect.options.length; i++) {
                                if (task.level.includes(typeSelect.options[i].value) || typeSelect.options[i].value.includes(task.level)) {
                                    typeSelect.value = typeSelect.options[i].value;
                                    break;
                                }
                            }
                        }
                        typeSelect.disabled = true;
                    }
                }
            }
        });
    }

    // AI Writing Validation Logic
    const checkWritingBtn = document.getElementById('check-writing-btn');
    if (checkWritingBtn) {
        checkWritingBtn.addEventListener('click', async () => {
            const text = document.getElementById('writing-text').value;
            // Get value from writing-type element
            let type = document.getElementById('writing-type').value;
            
            if (text.trim().length < 10 && !currentImageData) {
                if (window.Telegram && window.Telegram.WebApp) {
                    window.Telegram.WebApp.showAlert("Please write an essay or upload an image of your writing.");
                } else {
                    alert("Please write an essay or upload an image of your writing.");
                }
                return;
            }

            // Show loading
            document.getElementById('writing-loading').style.display = 'block';
            document.getElementById('writing-results').style.display = 'none';
            checkWritingBtn.disabled = true;

            try {
                // Get selected topic's prompt
                const topicVal = document.getElementById('writing-topic-select')?.value;
                let promptText = "";
                if (topicVal && topicVal !== 'free') {
                    const selectedTask = loadedWritingTasks.find(t => t.id === topicVal);
                    if (selectedTask) {
                        promptText = selectedTask.prompt;
                        // Use task level directly
                        type = selectedTask.level;
                    }
                }

                // Production URL for the backend server
                const backendUrl = getBackendUrl('/api/check_writing');
                
                const response = await fetch(backendUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        text: text,
                        task_type: type,
                        image_data: currentImageData,
                        prompt: promptText
                    })
                });

                if (!response.ok) {
                    throw new Error("Server returned an error. It might be offline.");
                }

                const result = await response.json();
                
                // Natijalarni ekranga chiqarish
                document.getElementById('res-band').innerText = result.overall_band || 'N/A';
                document.getElementById('res-grammar').innerText = result.grammar_feedback || "No data";
                document.getElementById('res-vocab').innerText = result.vocabulary_feedback || "No data";
                document.getElementById('res-coherence').innerText = result.coherence_feedback || "No data";
                document.getElementById('res-general').innerText = result.general_feedback || "No data";

                // Show results
                document.getElementById('writing-loading').style.display = 'none';
                document.getElementById('writing-results').style.display = 'block';
                
                // Gamification: Add +20 Points
                addXP(20, "Writing checked by AI");
                
            } catch (error) {
                console.warn("Backend error, falling back to mock response:", error);
                
                // Fallback Mock Response
                document.getElementById('res-band').innerText = type.includes('CEFR') ? 'B2' : '6.5';
                document.getElementById('res-grammar').innerText = "Overall good grammar, but watch out for subject-verb agreement in complex sentences.";
                document.getElementById('res-vocab').innerText = "You used a good range of vocabulary. Try to incorporate more advanced idioms for a higher score.";
                document.getElementById('res-coherence').innerText = "Paragraphs are well-structured. Use more linking words (e.g., Furthermore, However).";
                document.getElementById('res-general').innerText = "Good effort! Keep practicing to improve your writing speed and accuracy. (Mock Response generated due to offline server)";
                
                // Show results
                document.getElementById('writing-loading').style.display = 'none';
                document.getElementById('writing-results').style.display = 'block';
                
                addXP(20, "Writing checked by AI (Mock)");
            } finally {
                checkWritingBtn.disabled = false;
            }
        });
    }

    // Render Reading and Listening UI
    window.renderPracticeLevels = function(type) {
        const container = document.getElementById(`${type}-content-container`);
        if (!container) return;

        const ieltsLevels = ['5.0', '5.5', '6.0', '6.5', '7.0', '7.5', '8.0', '8.5', '9.0'];
        const cefrLevels = ['A2', 'B1', 'B2', 'C1'];

        let html = `<div class="mb-4">
            <h4 style="margin-bottom:10px; color:var(--text-muted);">IELTS Levels</h4>
            <div class="level-grid">`;
        
        ieltsLevels.forEach(l => {
            html += `<button class="level-btn" onclick="renderPracticeTests('${type}', 'IELTS ${l}')">${l}</button>`;
        });
        
        html += `</div></div><div class="mb-4">
            <h4 style="margin-bottom:10px; color:var(--text-muted);">Multilevel (CEFR)</h4>
            <div class="level-grid">`;
            
        cefrLevels.forEach(l => {
            html += `<button class="level-btn" onclick="renderPracticeTests('${type}', '${l}')">${l}</button>`;
        });
        
        html += `</div></div>`;
        container.innerHTML = html;
    };

    window.renderPracticeTests = function(type, level) {
        const container = document.getElementById(`${type}-content-container`);
        if (!container) return;
        
        let html = `
            <div style="display:flex; align-items:center; gap:10px; margin-bottom: 20px;">
                <button class="btn-icon" onclick="renderPracticeLevels('${type}')"><i class="ph ph-arrow-left"></i></button>
                <h3 style="margin:0;">${level}</h3>
            </div>
            <div class="tests-grid">
        `;
        
        for (let i = 1; i <= 30; i++) {
            const isCompleted = localStorage.getItem(`${type}_${level}_${i}`) === 'true';
            const cls = isCompleted ? 'test-btn completed' : 'test-btn';
            html += `<button class="${cls}" onclick="openTest('${type}', '${level}', ${i})">${i}</button>`;
        }
        
        html += `</div>`;
        container.innerHTML = html;
    };

    let practiceTestsData = null;

    async function loadTestsData() {
        if (practiceTestsData) return practiceTestsData;
        
        try {
            if (window.firebaseDB && window.firebaseGetDocs && window.firebaseCollection) {
                const db = window.firebaseDB;
                const readingSnap = await window.firebaseGetDocs(window.firebaseCollection(db, "reading_tests"));
                const listeningSnap = await window.firebaseGetDocs(window.firebaseCollection(db, "listening_tests"));
                
                if (!readingSnap.empty || !listeningSnap.empty) {
                    const localData = { reading: {}, listening: {}, speaking: {} };
                    
                    readingSnap.forEach(doc => {
                        const data = doc.data();
                        const lvl = data.level;
                        if (!localData.reading[lvl]) {
                            localData.reading[lvl] = [];
                        }
                        localData.reading[lvl].push({
                            id: data.id,
                            title: data.title,
                            content: data.content,
                            questions: data.questions
                        });
                    });
                    
                    listeningSnap.forEach(doc => {
                        const data = doc.data();
                        const lvl = data.level;
                        if (!localData.listening[lvl]) {
                            localData.listening[lvl] = [];
                        }
                        localData.listening[lvl].push({
                            id: data.id,
                            title: data.title,
                            youtube_id: data.youtube_id,
                            questions: data.questions
                        });
                    });
                    
                    try {
                        const localRes = await fetch('tests.json');
                        const localJSON = await localRes.json();
                        localData.speaking = localJSON.speaking;
                    } catch (e) {
                        console.error("Failed to load speaking local fallback, using window.initialTestData", e);
                        if (window.initialTestData) {
                            localData.speaking = window.initialTestData.speaking;
                        }
                    }
                    
                    practiceTestsData = localData;
                    return practiceTestsData;
                }
            }
        } catch (e) {
            console.error("Failed to load tests from Firestore, falling back to local json", e);
        }
        
        try {
            const res = await fetch('tests.json');
            practiceTestsData = await res.json();
            return practiceTestsData;
        } catch (e) {
            console.error("Failed to load fallback tests.json, using window.initialTestData", e);
            if (window.initialTestData) {
                practiceTestsData = window.initialTestData;
                return practiceTestsData;
            }
            return null;
        }
    }

    window.openTest = async function(type, level, testNumber) {
        const container = document.getElementById(`${type}-content-container`);
        if (!container) return;

        const data = await loadTestsData();
        let testData = null;
        
        if (data && data[type] && data[type][level]) {
            testData = data[type][level].find(t => t.id === testNumber);
        }

        if (!testData) {
            alert(`Test #${testNumber} for ${level} is coming soon! Try the ones available (e.g. A2, B2, IELTS 6.0, IELTS 8.0, Test 1).`);
            return;
        }

        let html = `
            <div style="display:flex; align-items:center; gap:10px; margin-bottom: 20px;">
                <button class="btn-icon" onclick="renderPracticeTests('${type}', '${level}')"><i class="ph ph-arrow-left"></i></button>
                <h3 style="margin:0;">${level} - Test #${testNumber}</h3>
            </div>
        `;

        if (type === 'reading') {
            html += `
                <h4 style="margin-bottom:12px;">${testData.title}</h4>
                <div class="passage-box glass-card">
                    ${testData.content}
                </div>
            `;
        } else if (type === 'listening') {
            const rawYt = String(testData.youtube_id || '').trim();
            const listeningYtId = (window.getYouTubeId && window.getYouTubeId(rawYt)) || rawYt;
            html += `
                <h4 style="margin-bottom:12px;">${testData.title}</h4>
                <div class="audio-player-card glass-card" style="padding:0; overflow:hidden; display:block;">
                    <iframe width="100%" height="200" src="https://www.youtube.com/embed/${listeningYtId}?rel=0&modestbranding=1" referrerpolicy="strict-origin-when-cross-origin" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
                </div>
            `;
        }
        
        let correctAnswersArray = [];
        testData.questions.forEach((q, idx) => {
            correctAnswersArray.push(q.answer);
            html += `
                <div class="quiz-question glass-card">
                    <h4>${idx + 1}. ${q.q}</h4>
                    <div class="quiz-options">
            `;
            const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
            q.options.forEach((opt, optIdx) => {
                const optVal = letters[optIdx] || opt.charAt(0).toUpperCase();
                html += `
                    <label><input type="radio" name="q_${idx}" value="${optVal}"> ${opt}</label>
                `;
            });
            html += `
                    </div>
                </div>
            `;
        });
        
        const ansJson = JSON.stringify(correctAnswersArray).replace(/"/g, '&quot;');
        html += `<button class="btn-primary w-100" onclick="submitTest('${type}', '${level}', ${testNumber}, ${ansJson})" style="padding:14px; font-size:16px;">Submit Answers</button>`;
        
        container.innerHTML = html;
    };

    window.submitTest = function(type, level, testNumber, correctAnswers) {
        let correctCount = 0;
        let answeredCount = 0;
        const container = document.getElementById(type + '-content-container');
        if (!container) return;

        correctAnswers.forEach((expectedAns, index) => {
            const selected = container.querySelector(`input[name="q_${index}"]:checked`);
            if (selected) {
                answeredCount++;
                if (selected.value === expectedAns) {
                    correctCount++;
                }
            }
        });

        if (answeredCount < correctAnswers.length) {
            alert("Please answer all questions.");
            return;
        }

        const xpEarned = correctCount * 2;
        addXP(xpEarned, `${type} test ${level} #${testNumber}`);
        localStorage.setItem(`${type}_${level}_${testNumber}`, 'true');

        alert(`You got ${correctCount} / ${correctAnswers.length} correct! You earned +${xpEarned} XP.`);
        renderPracticeTests(type, level);
    };

    // SPEAKING LOGIC (CEFR / DTM Multi-level Format)
    let currentSpeakingPart = '';
    let currentSpeakingTopic = null;
    let currentSpeakingQuestionIdx = 0;
    let speakingAudioBlobs = [];
    let speakingMediaRecorder = null;
    let speakingAudioChunks = [];
    let speakingTimerInterval = null;
    let speakingPrepInterval = null;
    let speakingSecondsLeft = 0;
    let speakingPrepSecondsLeft = 0;
    let speakingMicStream = null;
    let speakingCurrentState = 'main'; // 'main', 'topics', 'prep', 'record', 'loading', 'results'
    let selectedSpeakingPart = '';

    function getBackendUrl(endpoint) {
        const customBase = (localStorage.getItem('api_base_url') || window.API_BASE_URL || '').trim().replace(/\/+$/, '');
        if (customBase) return `${customBase}${endpoint}`;
        const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        const base = isLocal ? 'http://localhost:8001' : 'https://perfection-webapp.onrender.com';
        return `${base}${endpoint}`;
    }

    function updateSpeakingHeader(state, partId = '') {
        speakingCurrentState = state;
        if (partId) selectedSpeakingPart = partId;

        const backBtn = document.getElementById('speaking-back-btn');
        const titleEl = document.getElementById('speaking-main-title');
        const subtitleEl = document.getElementById('speaking-main-subtitle');
        
        if (!titleEl || !subtitleEl) return;

        if (state === 'main') {
            titleEl.innerText = 'Speaking Practice';
            subtitleEl.innerText = 'CEFR / DTM Multi-level format';
            if (backBtn) {
                backBtn.innerHTML = '<i class="ph ph-arrow-left"></i>';
                backBtn.setAttribute('onclick', 'switchTab("home")');
            }
        } else if (state === 'topics') {
            titleEl.innerText = `Part ${selectedSpeakingPart} Topics`;
            subtitleEl.innerText = 'Mavzular ro\'yxati';
            if (backBtn) {
                backBtn.innerHTML = '<i class="ph ph-arrow-left"></i>';
                backBtn.setAttribute('onclick', 'renderSpeakingMain()');
            }
        } else if (state === 'prep') {
            titleEl.innerText = 'Preparation';
            subtitleEl.innerText = 'Gapirishga tayyorlaning';
            if (backBtn) {
                backBtn.innerHTML = '<i class="ph ph-arrow-left"></i>';
                backBtn.setAttribute('onclick', 'confirmCancelSpeaking()');
            }
        } else if (state === 'record') {
            titleEl.innerText = 'Recording...';
            subtitleEl.innerText = 'Javobingizni gapiring';
            if (backBtn) {
                backBtn.innerHTML = '<i class="ph ph-arrow-left"></i>';
                backBtn.setAttribute('onclick', 'confirmCancelSpeaking()');
            }
        } else if (state === 'loading') {
            titleEl.innerText = 'Analyzing';
            subtitleEl.innerText = 'AI tahlil qilmoqda...';
            if (backBtn) {
                backBtn.innerHTML = '<i class="ph ph-arrow-left"></i>';
                backBtn.setAttribute('onclick', 'void(0)'); 
            }
        } else if (state === 'results') {
            titleEl.innerText = 'Results';
            subtitleEl.innerText = 'AI Examiner bahosi';
            if (backBtn) {
                backBtn.innerHTML = '<i class="ph ph-arrow-left"></i>';
                backBtn.setAttribute('onclick', 'renderSpeakingMain()');
            }
        }
    }

    window.confirmCancelSpeaking = function() {
        if (confirm("Hozirgi gapirish mashqidan chiqmoqchimisiz? Natijalar saqlanmaydi.")) {
            clearInterval(speakingTimerInterval);
            clearInterval(speakingPrepInterval);
            if (speakingMicStream) {
                speakingMicStream.getTracks().forEach(track => track.stop());
            }
            renderSpeakingTopics(selectedSpeakingPart);
        }
    };

    window.handleSpeakingBack = function() {
        // Handled dynamically by updateSpeakingHeader
    };

    window.renderSpeakingMain = function() {
        const container = document.getElementById('speaking-content-container');
        if (!container) return;

        clearInterval(speakingTimerInterval);
        clearInterval(speakingPrepInterval);
        if (speakingMicStream) {
            speakingMicStream.getTracks().forEach(track => track.stop());
        }

        updateSpeakingHeader('main');

        container.innerHTML = `
            <div class="mb-4">
                <p style="color:var(--text-muted); font-size:14px; margin-bottom:20px;">
                    CEFR va DTM Multi-level yangi gapirish (speaking) imtihoni formati bo'yicha tayyorlaning va o'z nutqingizni AI examiner yordamida baholang.
                </p>
            </div>
            
            <div class="resource-grid" style="grid-template-columns: 1fr; gap: 16px;">
                <div class="resource-card glass-card" onclick="renderSpeakingTopics('1.1')" style="cursor:pointer; display:flex; gap:16px; align-items:center; border-left:4px solid var(--primary-color);">
                    <div class="r-icon bg-blue" style="margin-bottom:0; flex-shrink:0;"><i class="ph ph-user"></i></div>
                    <div>
                        <h4 style="margin:0 0 4px 0;">Part 1.1 (A1-A2)</h4>
                        <p style="margin:0; font-size:12px; color:var(--text-muted);">Shaxsiy ma'lumotlar. 3 ta savol. Har biriga 30s. Tayyorgarliksiz.</p>
                    </div>
                </div>
                
                <div class="resource-card glass-card" onclick="renderSpeakingTopics('1.2')" style="cursor:pointer; display:flex; gap:16px; align-items:center; border-left:4px solid var(--success-color);">
                    <div class="r-icon bg-green" style="margin-bottom:0; flex-shrink:0;"><i class="ph ph-image"></i></div>
                    <div>
                        <h4 style="margin:0 0 4px 0;">Part 1.2 (B1)</h4>
                        <p style="margin:0; font-size:12px; color:var(--text-muted);">2 ta rasm asosida tasvirlash va fikr bildirish. Q4: 45s, Q5-6: 30s. Tayyorgarliksiz.</p>
                    </div>
                </div>
                
                <div class="resource-card glass-card" onclick="renderSpeakingTopics('2')" style="cursor:pointer; display:flex; gap:16px; align-items:center; border-left:4px solid var(--secondary-color);">
                    <div class="r-icon bg-orange" style="margin-bottom:0; flex-shrink:0;"><i class="ph ph-presentation-chart"></i></div>
                    <div>
                        <h4 style="margin:0 0 4px 0;">Part 2 (B2)</h4>
                        <p style="margin:0; font-size:12px; color:var(--text-muted);">Mavzuni tahlil qilish (1 ta rasm, 3 ta savol). 1 daqiqa tayyorgarlik, 2 daqiqa gapirish.</p>
                    </div>
                </div>
                
                <div class="resource-card glass-card" onclick="renderSpeakingTopics('3')" style="cursor:pointer; display:flex; gap:16px; align-items:center; border-left:4px solid var(--purple-color);">
                    <div class="r-icon bg-purple" style="margin-bottom:0; flex-shrink:0;"><i class="ph ph-chat-circle-dots"></i></div>
                    <div>
                        <h4 style="margin:0 0 4px 0;">Part 3 (C1)</h4>
                        <p style="margin:0; font-size:12px; color:var(--text-muted);">Ikki tomonlama argument tahlili. 1 daqiqa tayyorgarlik, 2 daqiqa gapirish.</p>
                    </div>
                </div>
            </div>
        `;
    };

    let speakingTestData = null;

    async function loadSpeakingTestData() {
        if (speakingTestData) return speakingTestData;
        try {
            const res = await fetch('tests.json');
            const data = await res.json();
            speakingTestData = data.speaking;
            return speakingTestData;
        } catch (e) {
            console.error("Failed to load speaking tests, using window.initialTestData", e);
            if (window.initialTestData) {
                speakingTestData = window.initialTestData.speaking;
                return speakingTestData;
            }
            return null;
        }
    }

    window.renderSpeakingTopics = async function(partId) {
        const container = document.getElementById('speaking-content-container');
        if (!container) return;
        
        container.innerHTML = `
            <div class="text-center" style="padding: 20px 0;">
                <i class="ph ph-spinner ph-spin" style="font-size:32px; color:var(--primary-color);"></i>
                <p style="margin-top:10px; color:var(--text-muted);">Mavzular yuklanmoqda...</p>
            </div>
        `;

        const data = await loadSpeakingTestData();
        if (!data || !data[partId]) {
            container.innerHTML = `<div style="color:var(--danger-color); padding: 15px;">Mavzularni yuklashda xatolik yuz berdi.</div>`;
            return;
        }

        updateSpeakingHeader('topics', partId);

        let html = `
            <div class="mb-4">
                <h3 style="font-size:14px; font-weight:700; color:var(--text-muted); margin-bottom:12px; text-transform:uppercase;">Mavzuni tanlang:</h3>
                <div style="display:flex; flex-direction:column; gap:12px;">
        `;

        data[partId].forEach(topic => {
            html += `
                <div class="glass-card" onclick="startSpeakingSession('${partId}', ${topic.id})" style="cursor:pointer; padding:16px; display:flex; justify-content:space-between; align-items:center; border: 1px solid var(--border-color); border-radius:var(--border-radius-md); background:var(--bg-card); transition:0.2s;">
                    <div>
                        <span style="font-weight:600; color:var(--text-main); font-size:15px;">${topic.title}</span>
                    </div>
                    <i class="ph ph-caret-right" style="color:var(--text-muted);"></i>
                </div>
            `;
        });

        html += `
                </div>
            </div>
        `;
        container.innerHTML = html;
    };

    window.startSpeakingSession = async function(partId, topicId) {
        const data = await loadSpeakingTestData();
        const topic = data[partId].find(t => t.id === topicId);
        if (!topic) return;

        currentSpeakingPart = partId;
        currentSpeakingTopic = topic;
        currentSpeakingQuestionIdx = 0;
        speakingAudioBlobs = [];
        speakingAudioChunks = [];

        if (partId === '2' || partId === '3') {
            startSpeakingPrep();
        } else {
            startSpeakingRecord();
        }
    };

    function startSpeakingPrep() {
        updateSpeakingHeader('prep');
        const container = document.getElementById('speaking-content-container');
        if (!container) return;

        speakingPrepSecondsLeft = 60; // 1 minute preparation time
        
        let questionsHtml = '';
        let imageHtml = '';

        if (currentSpeakingPart === '2') {
            imageHtml = `<div style="text-align:center; margin-bottom:16px;">
                <img src="${currentSpeakingTopic.image}" style="max-height:180px; max-width:100%; border-radius:var(--border-radius-md); box-shadow:0 4px 10px rgba(0,0,0,0.1);" alt="Topic Image">
            </div>`;
            questionsHtml = `<ol style="margin-left: 20px; font-weight: 500; text-align: left; color: var(--text-main); font-size:14px; line-height:1.5;">
                ${currentSpeakingTopic.questions.map(q => `<li style="margin-bottom:8px;">${q}</li>`).join('')}
            </ol>`;
        } else if (currentSpeakingPart === '3') {
            questionsHtml = `
                <div style="background:var(--bg-main); padding:16px; border-radius:var(--border-radius-sm); border-left:4px solid var(--purple-color); font-style:italic; font-size:14px; color:var(--text-main); margin-bottom:16px; line-height:1.5; text-align:left;">
                    "${currentSpeakingTopic.argument}"
                </div>
                <div style="font-weight:600; font-size:14px; color:var(--text-main); text-align:left;">
                    Task: <span style="font-weight:400; color:var(--text-muted);">${currentSpeakingTopic.task}</span>
                </div>
            `;
        }

        container.innerHTML = `
            <div class="glass-card text-center" style="padding:20px; background:var(--bg-card); border-radius:var(--border-radius-lg); box-shadow:0 4px 15px rgba(0,0,0,0.03);">
                <div style="font-size:13px; font-weight:700; color:var(--secondary-color); text-transform:uppercase; margin-bottom:8px; display:flex; align-items:center; justify-content:center; gap:6px;">
                    <i class="ph ph-hourglass-medium"></i> Tayyorgarlik vaqti (Preparation Time)
                </div>
                
                <h3 style="font-size:18px; font-weight:700; color:var(--primary-color); margin-bottom:16px;">${currentSpeakingTopic.title}</h3>
                
                ${imageHtml}
                
                <div class="mb-4" style="background:rgba(0,0,0,0.02); padding:16px; border-radius:var(--border-radius-md); border:1px solid var(--border-color);">
                    ${questionsHtml}
                </div>

                <div style="margin:20px 0;">
                    <div style="position:relative; width:90px; height:90px; margin:0 auto; display:flex; align-items:center; justify-content:center; background:var(--primary-light); border-radius:50%;">
                        <span id="prep-timer-text" style="font-size:28px; font-weight:800; color:var(--primary-color);">60</span>
                    </div>
                    <p style="margin-top:10px; font-size:13px; color:var(--text-muted);">Mavzu va savollar bilan tanishib chiqing.</p>
                </div>

                <button class="btn-primary w-100" onclick="skipSpeakingPrep()" style="padding:14px; font-size:15px; border-radius:24px; background:var(--success-color);">
                    <i class="ph ph-play"></i> Tayyorman, hoziroq boshlash
                </button>
            </div>
        `;

        clearInterval(speakingPrepInterval);
        speakingPrepInterval = setInterval(() => {
            speakingPrepSecondsLeft--;
            const timerEl = document.getElementById('prep-timer-text');
            if (timerEl) {
                timerEl.innerText = speakingPrepSecondsLeft;
            }
            if (speakingPrepSecondsLeft <= 0) {
                clearInterval(speakingPrepInterval);
                startSpeakingRecord();
            }
        }, 1000);
    }

    window.skipSpeakingPrep = function() {
        clearInterval(speakingPrepInterval);
        startSpeakingRecord();
    };

    window.startSpeakingRecord = async function() {
        updateSpeakingHeader('record');
        const container = document.getElementById('speaking-content-container');
        if (!container) return;

        clearInterval(speakingTimerInterval);

        if (currentSpeakingPart === '1.1') {
            speakingSecondsLeft = 30; 
        } else if (currentSpeakingPart === '1.2') {
            speakingSecondsLeft = (currentSpeakingQuestionIdx === 0) ? 45 : 30; 
        } else {
            speakingSecondsLeft = 120; 
        }

        const totalRecordingTime = speakingSecondsLeft;

        let promptContent = '';
        if (currentSpeakingPart === '1.1') {
            promptContent = `
                <div style="font-size:12px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:4px;">
                    Savol ${currentSpeakingQuestionIdx + 1} / 3
                </div>
                <h3 style="font-size:20px; font-weight:700; color:var(--text-main); margin-bottom:20px; line-height:1.4;">
                    "${currentSpeakingTopic.questions[currentSpeakingQuestionIdx]}"
                </h3>
            `;
        } else if (currentSpeakingPart === '1.2') {
            const qNum = currentSpeakingQuestionIdx + 4; 
            const sideBySideImages = `
                <div style="display:flex; gap:10px; margin-bottom:16px;">
                    <div style="flex:1; height:120px; border-radius:8px; overflow:hidden; box-shadow:0 2px 5px rgba(0,0,0,0.1);">
                        <img src="${currentSpeakingTopic.images[0]}" style="width:100%; height:100%; object-fit:cover;" alt="Image 1">
                    </div>
                    <div style="flex:1; height:120px; border-radius:8px; overflow:hidden; box-shadow:0 2px 5px rgba(0,0,0,0.1);">
                        <img src="${currentSpeakingTopic.images[1]}" style="width:100%; height:100%; object-fit:cover;" alt="Image 2">
                    </div>
                </div>
            `;
            promptContent = `
                ${sideBySideImages}
                <div style="font-size:12px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:4px;">
                    Savol ${qNum} / 6
                </div>
                <h3 style="font-size:18px; font-weight:700; color:var(--text-main); margin-bottom:20px; line-height:1.4;">
                    "${currentSpeakingTopic.questions[currentSpeakingQuestionIdx]}"
                </h3>
            `;
        } else if (currentSpeakingPart === '2') {
            promptContent = `
                <div style="text-align:center; margin-bottom:16px;">
                    <img src="${currentSpeakingTopic.image}" style="max-height:140px; max-width:100%; border-radius:8px; box-shadow:0 2px 5px rgba(0,0,0,0.1);" alt="Topic Image">
                </div>
                <div style="font-size:12px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:4px;">
                    Gapirish topshirig'i (3 ta savolga javob bering)
                </div>
                <ol style="margin-left:20px; font-weight:500; text-align:left; color:var(--text-main); font-size:13px; line-height:1.5; margin-bottom:20px;">
                    ${currentSpeakingTopic.questions.map(q => `<li style="margin-bottom:4px;">${q}</li>`).join('')}
                </ol>
            `;
        } else if (currentSpeakingPart === '3') {
            promptContent = `
                <div style="background:var(--bg-main); padding:12px; border-radius:var(--border-radius-sm); border-left:4px solid var(--purple-color); font-style:italic; font-size:13px; color:var(--text-main); margin-bottom:12px; text-align:left; line-height:1.4;">
                    "${currentSpeakingTopic.argument}"
                </div>
                <div style="font-weight:600; font-size:13px; color:var(--text-main); text-align:left; margin-bottom:20px;">
                    Task: <span style="font-weight:400; color:var(--text-muted);">${currentSpeakingTopic.task}</span>
                </div>
            `;
        }

        container.innerHTML = `
            <div class="glass-card text-center" style="padding:20px; background:var(--bg-card); border-radius:var(--border-radius-lg); box-shadow:0 4px 15px rgba(0,0,0,0.03);">
                ${promptContent}

                <div style="margin:20px 0;">
                    <div style="position:relative; width:110px; height:110px; margin:0 auto; display:flex; flex-direction:column; align-items:center; justify-content:center; background:#fff1f2; border-radius:50%; border: 4px solid var(--danger-color); box-shadow: 0 0 15px rgba(239, 68, 68, 0.2);">
                        <span id="speaking-timer-text" style="font-size:28px; font-weight:800; color:var(--danger-color);">${speakingSecondsLeft}</span>
                        <span style="font-size:9px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">soniya</span>
                    </div>
                </div>

                <div class="recording-animation" id="rec-pulse-wrapper" style="display:none; justify-content:center; gap:4px; align-items:center; margin-bottom:16px;">
                    <span style="width:6px; height:12px; background:var(--danger-color); border-radius:3px; animation: soundwave 1s ease-in-out infinite alternate;"></span>
                    <span style="width:6px; height:24px; background:var(--danger-color); border-radius:3px; animation: soundwave 1s ease-in-out infinite alternate 0.2s;"></span>
                    <span style="width:6px; height:16px; background:var(--danger-color); border-radius:3px; animation: soundwave 1s ease-in-out infinite alternate 0.4s;"></span>
                    <span style="width:6px; height:28px; background:var(--danger-color); border-radius:3px; animation: soundwave 1s ease-in-out infinite alternate 0.6s;"></span>
                    <span style="width:6px; height:10px; background:var(--danger-color); border-radius:3px; animation: soundwave 1s ease-in-out infinite alternate 0.8s;"></span>
                </div>

                <p id="speaking-rec-status" style="font-size:13px; color:var(--text-muted); margin-bottom:20px;">Mikrofonga ruxsat berilmoqda...</p>

                <div style="display:flex; justify-content:center; align-items:center; gap:20px;">
                    <button id="btn-speaking-mic" style="border:none; border-radius:50%; width:70px; height:70px; font-size:28px; display:inline-flex; align-items:center; justify-content:center; box-shadow:0 4px 15px rgba(239,68,68,0.3); background:var(--danger-color); color:white; cursor:pointer;" disabled>
                        <i class="ph-fill ph-microphone"></i>
                    </button>
                </div>
                
                <div style="margin-top:20px; font-size:11px; color:var(--text-muted);" id="speaking-min-warning">
                    Kamida 5 soniya gapiring.
                </div>
            </div>
            
            <style>
                @keyframes soundwave {
                    from { transform: scaleY(1); }
                    to { transform: scaleY(2.2); }
                }
            </style>
        `;

        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            speakingMicStream = stream;
            
            speakingMediaRecorder = new MediaRecorder(stream);
            speakingAudioChunks = [];
            
            speakingMediaRecorder.ondataavailable = (e) => {
                if (e.data.size > 0) speakingAudioChunks.push(e.data);
            };
            
            speakingMediaRecorder.onstop = () => {
                const audioBlob = new Blob(speakingAudioChunks, { type: 'audio/webm' });
                speakingAudioBlobs.push(audioBlob);
                
                stream.getTracks().forEach(track => track.stop());
                
                if (currentSpeakingPart === '1.1' || currentSpeakingPart === '1.2') {
                    if (currentSpeakingQuestionIdx < 2) {
                        currentSpeakingQuestionIdx++;
                        startSpeakingRecord(); 
                    } else {
                        submitAllSpeakingAudio();
                    }
                } else {
                    submitAllSpeakingAudio();
                }
            };
            
            speakingMediaRecorder.start();
            
            const micBtn = document.getElementById('btn-speaking-mic');
            if (micBtn) {
                micBtn.disabled = false;
                micBtn.innerHTML = '<i class="ph-fill ph-stop"></i>';
                
                micBtn.addEventListener('click', () => {
                    const elapsed = totalRecordingTime - speakingSecondsLeft;
                    if (elapsed < 5) {
                        alert("Iltimos, kamida 5 soniya gapiring!");
                        return;
                    }
                    stopRecordingEarly();
                });
            }
            
            document.getElementById('rec-pulse-wrapper').style.display = 'flex';
            document.getElementById('speaking-rec-status').innerText = 'Nutqingiz yozib olinmoqda... Erta to\'xtatish uchun qizil tugmani bosing.';
            
            speakingTimerInterval = setInterval(() => {
                speakingSecondsLeft--;
                const timerEl = document.getElementById('speaking-timer-text');
                if (timerEl) {
                    timerEl.innerText = speakingSecondsLeft;
                }
                
                if (speakingSecondsLeft <= 5) {
                    if (timerEl) timerEl.style.color = '#ef4444';
                }

                if (speakingSecondsLeft <= 0) {
                    clearInterval(speakingTimerInterval);
                    stopRecordingEarly();
                }
            }, 1000);
            
        } catch (err) {
            console.error("Mic access failed", err);
            container.innerHTML = `
                <div class="glass-card text-center" style="padding:30px; background:var(--bg-card);">
                    <i class="ph ph-warning-circle" style="font-size:48px; color:var(--danger-color); margin-bottom:16px;"></i>
                    <h3>Mikrofon topilmadi!</h3>
                    <p style="color:var(--text-muted); margin-top:8px; font-size:14px; line-height:1.5;">
                        Speaking mashqini bajarish uchun brauzeringizda mikrofonga ruxsat berishingiz shart. Iltimos, sozlamalarni tekshiring.
                    </p>
                    <button class="btn-primary w-100 mt-4" onclick="renderSpeakingMain()">Orqaga qaytish</button>
                </div>
            `;
        }
    };

    function stopRecordingEarly() {
        clearInterval(speakingTimerInterval);
        if (speakingMediaRecorder && speakingMediaRecorder.state !== 'inactive') {
            speakingMediaRecorder.stop();
        }
    }

    async function submitAllSpeakingAudio() {
        updateSpeakingHeader('loading');
        const container = document.getElementById('speaking-content-container');
        if (!container) return;

        container.innerHTML = `
            <div class="glass-card text-center" style="padding:40px 20px; background:var(--bg-card); border-radius:var(--border-radius-lg);">
                <i class="ph ph-spinner ph-spin" style="font-size: 48px; color: var(--primary-color);"></i>
                <h3 style="margin-top:20px; font-size:18px; font-weight:700;">Nutqingiz tahlil qilinmoqda...</h3>
                <p style="margin-top:10px; font-size:14px; color:var(--text-muted); line-height:1.5;">
                    AI examiner sizning talaffuzingiz, ravonligingiz, grammatikangiz va so'z boyligingizni baholamoqda. Iltimos, bir necha soniya kuting.
                </p>
            </div>
        `;

        const formData = new FormData();
        formData.append('part', currentSpeakingPart);
        formData.append('topic', currentSpeakingTopic.title);
        
        let questionsList = [];
        if (currentSpeakingPart === '1.1' || currentSpeakingPart === '1.2') {
            questionsList = currentSpeakingTopic.questions;
        } else if (currentSpeakingPart === '2') {
            questionsList = [currentSpeakingTopic.questions.join(', ')]; 
        } else if (currentSpeakingPart === '3') {
            questionsList = [currentSpeakingTopic.argument + " Task: " + currentSpeakingTopic.task];
        }
        formData.append('questions', JSON.stringify(questionsList));

        speakingAudioBlobs.forEach((blob, idx) => {
            formData.append('audios', blob, `q_${idx+1}.webm`);
        });

        try {
            const apiEndpoint = getBackendUrl('/api/evaluate_speaking');
            const res = await fetch(apiEndpoint, {
                method: 'POST',
                body: formData
            });

            if (!res.ok) {
                throw new Error("Server xatoligi yuz berdi. Backend o'chiq bo'lishi mumkin.");
            }

            const results = await res.json();
            if (results.error) {
                throw new Error(results.error);
            }

            renderSpeakingResults(results);

            let xp = 20;
            if (currentSpeakingPart === '1.2') xp = 30;
            if (currentSpeakingPart === '2') xp = 40;
            if (currentSpeakingPart === '3') xp = 50;
            addXP(xp);

        } catch (err) {
            console.error("Submit speaking error", err);
            container.innerHTML = `
                <div class="glass-card text-center" style="padding:30px; background:var(--bg-card);">
                    <i class="ph ph-x-circle" style="font-size:48px; color:var(--danger-color); margin-bottom:16px;"></i>
                    <h3>Tahlilda xatolik yuz berdi</h3>
                    <p style="color:var(--text-muted); margin-top:8px; font-size:14px; line-height:1.5;">
                        ${err.message}
                    </p>
                    <button class="btn-primary w-100 mt-4" onclick="renderSpeakingMain()">Qayta urinish</button>
                </div>
            `;
        }
    }

    function renderSpeakingResults(data) {
        updateSpeakingHeader('results');
        const container = document.getElementById('speaking-content-container');
        if (!container) return;

        const ds = data.detailed_scores || {};
        const fluency = ds.fluency || "0%";
        const pronunciation = ds.pronunciation || "0%";
        const vocabulary = ds.vocabulary || "0%";
        const grammar = ds.grammar || "0%";
        const overall = data.overall_score || "N/A";
        const feedback = data.feedback || "Taqriz yozilmadi.";
        const transcripts = data.transcripts || [];

        let transcriptHtml = '';
        if (currentSpeakingPart === '1.1' || currentSpeakingPart === '1.2') {
            currentSpeakingTopic.questions.forEach((q, idx) => {
                const trText = transcripts[idx] || 'Gapirilmadi / Ovoz yozilmadi';
                transcriptHtml += `
                    <div class="mb-4" style="text-align:left; background:rgba(0,0,0,0.01); padding:12px; border-radius:var(--border-radius-sm); border:1px solid var(--border-color);">
                        <div style="font-size:11px; font-weight:700; color:var(--text-muted); margin-bottom:4px;">SAVOL ${idx+1}:</div>
                        <div style="font-size:13px; font-weight:600; color:var(--text-main); margin-bottom:8px;">${q}</div>
                        <div style="font-size:11px; font-weight:700; color:var(--primary-color); margin-bottom:4px;">SIZNING JAVOBINGIZ (TRANSCRIPT):</div>
                        <div style="font-size:13px; font-style:italic; color:var(--text-main);">"${trText}"</div>
                    </div>
                `;
            });
        } else {
            const trText = transcripts[0] || 'Gapirilmadi / Ovoz yozilmadi';
            transcriptHtml += `
                <div class="mb-4" style="text-align:left; background:rgba(0,0,0,0.01); padding:12px; border-radius:var(--border-radius-sm); border:1px solid var(--border-color);">
                    <div style="font-size:11px; font-weight:700; color:var(--primary-color); margin-bottom:4px;">SIZNING NUTQINGIZ (TRANSCRIPT):</div>
                    <div style="font-size:13px; font-style:italic; color:var(--text-main); line-height:1.5;">"${trText}"</div>
                </div>
            `;
        }

        container.innerHTML = `
            <div class="result-card band-card mb-4 text-center" style="background:var(--bg-card); padding:24px; border-radius:var(--border-radius-lg); box-shadow:0 4px 15px rgba(0,0,0,0.03);">
                <h3 style="font-size:13px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:8px;">Baholash natijasi</h3>
                <div class="band-score" style="font-size:48px; font-weight:800; color:var(--primary-color); line-height:1; margin:10px 0;">${overall}</div>
                <p style="font-size:12px; color:var(--text-muted);">Umumiy CEFR darajangiz</p>
            </div>

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:20px;">
                <div class="glass-card" style="padding:16px; background:var(--bg-card); text-align:center; border-radius:var(--border-radius-md); box-shadow:0 2px 8px rgba(0,0,0,0.02); display:flex; flex-direction:column; align-items:center;">
                    <div style="font-size:11px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:6px;">Ravonlik (Fluency)</div>
                    <div style="font-size:20px; font-weight:800; color:var(--primary-color);">${fluency}</div>
                </div>
                <div class="glass-card" style="padding:16px; background:var(--bg-card); text-align:center; border-radius:var(--border-radius-md); box-shadow:0 2px 8px rgba(0,0,0,0.02); display:flex; flex-direction:column; align-items:center;">
                    <div style="font-size:11px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:6px;">Talaffuz (Pronunciation)</div>
                    <div style="font-size:20px; font-weight:800; color:var(--success-color);">${pronunciation}</div>
                </div>
                <div class="glass-card" style="padding:16px; background:var(--bg-card); text-align:center; border-radius:var(--border-radius-md); box-shadow:0 2px 8px rgba(0,0,0,0.02); display:flex; flex-direction:column; align-items:center;">
                    <div style="font-size:11px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:6px;">So'z boyligi (Vocabulary)</div>
                    <div style="font-size:20px; font-weight:800; color:var(--secondary-color);">${vocabulary}</div>
                </div>
                <div class="glass-card" style="padding:16px; background:var(--bg-card); text-align:center; border-radius:var(--border-radius-md); box-shadow:0 2px 8px rgba(0,0,0,0.02); display:flex; flex-direction:column; align-items:center;">
                    <div style="font-size:11px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:6px;">Grammatika (Grammar)</div>
                    <div style="font-size:20px; font-weight:800; color:var(--purple-color);">${grammar}</div>
                </div>
            </div>

            <div class="glass-card mb-4" style="background:var(--bg-card); padding:20px; border-radius:var(--border-radius-lg); text-align:left; box-shadow:0 4px 15px rgba(0,0,0,0.03);">
                <h4 style="font-size:14px; font-weight:700; color:var(--text-main); margin-bottom:12px; display:flex; align-items:center; gap:6px;">
                    <i class="ph-fill ph-lightbulb text-yellow" style="font-size:18px;"></i> AI Examiner Taqrizi (Feedback)
                </h4>
                <div style="font-size:13px; line-height:1.6; color:var(--text-main); white-space:pre-line;">
                    ${feedback}
                </div>
            </div>

            <div class="glass-card mb-4" style="background:var(--bg-card); padding:20px; border-radius:var(--border-radius-lg); box-shadow:0 4px 15px rgba(0,0,0,0.03);">
                <h4 style="font-size:14px; font-weight:700; color:var(--text-main); margin-bottom:12px; display:flex; align-items:center; gap:6px;">
                    <i class="ph ph-text-aa text-blue" style="font-size:18px;"></i> Nima eshitildi? (Transcript)
                </h4>
                ${transcriptHtml}
            </div>

            <button class="btn-primary w-100" onclick="renderSpeakingMain()" style="padding:14px; font-size:15px; border-radius:24px; margin-bottom:20px;">
                <i class="ph ph-arrow-left"></i> Bosh sahifaga qaytish
            </button>
        `;
    }

    // Initialize the Practice Views
    renderPracticeLevels('reading');
    renderPracticeLevels('listening');
    if (window.renderSpeakingMain) window.renderSpeakingMain();
    populateDictionaries();

});

async function populateDictionaries() {
    const alphabet = [
        { letter: 'A', pron: '[eı]', word: 'Apple', trans: 'Olma' },
        { letter: 'B', pron: '[bi:]', word: 'Book', trans: 'Kitob' },
        { letter: 'C', pron: '[si:]', word: 'Cat', trans: 'Mushuk' },
        { letter: 'D', pron: '[di:]', word: 'Dog', trans: 'It' },
        { letter: 'E', pron: '[i:]', word: 'Elephant', trans: 'Fil' },
        { letter: 'F', pron: '[ef]', word: 'Fish', trans: 'Baliq' },
        { letter: 'G', pron: '[dʒi:]', word: 'Good', trans: 'Yaxshi' },
        { letter: 'H', pron: '[eıtʃ]', word: 'House', trans: 'Uy' },
        { letter: 'I', pron: '[aı]', word: 'Ice', trans: 'Muz' },
        { letter: 'J', pron: '[dʒeı]', word: 'Jump', trans: 'Sakrash' },
        { letter: 'K', pron: '[keı]', word: 'Key', trans: 'Kalit' },
        { letter: 'L', pron: '[el]', word: 'Lion', trans: 'Sher' },
        { letter: 'M', pron: '[em]', word: 'Monkey', trans: 'Maymun' },
        { letter: 'N', pron: '[en]', word: 'Night', trans: 'Tun' },
        { letter: 'O', pron: '[oʊ]', word: 'Open', trans: 'Ochiq' },
        { letter: 'P', pron: '[pi:]', word: 'Pen', trans: 'Ruchka' },
        { letter: 'Q', pron: '[kju:]', word: 'Queen', trans: 'Qirolicha' },
        { letter: 'R', pron: '[ɑːr]', word: 'Red', trans: 'Qizil' },
        { letter: 'S', pron: '[es]', word: 'Sun', trans: 'Quyosh' },
        { letter: 'T', pron: '[ti:]', word: 'Tree', trans: 'Daraxt' },
        { letter: 'U', pron: '[ju:]', word: 'Umbrella', trans: 'Soyabon' },
        { letter: 'V', pron: '[vi:]', word: 'Voice', trans: 'Ovoz' },
        { letter: 'W', pron: '[dʌblju:]', word: 'Water', trans: 'Suv' },
        { letter: 'X', pron: '[eks]', word: 'X-ray', trans: 'Rentgen' },
        { letter: 'Y', pron: '[waı]', word: 'Yellow', trans: 'Sariq' },
        { letter: 'Z', pron: '[zi:]', word: 'Zoo', trans: 'Hayvonot bog\'i' }
    ];

    const numbers = [
        { num: '0', pron: '[zɪəroʊ]', trans: 'Nol' },
        { num: '1', pron: '[wʌn]', trans: 'Bir' },
        { num: '2', pron: '[tu:]', trans: 'Ikki' },
        { num: '3', pron: '[θri:]', trans: 'Uch' },
        { num: '4', pron: '[fɔ:r]', trans: 'To\'rt' },
        { num: '5', pron: '[faıv]', trans: 'Besh' },
        { num: '6', pron: '[sıks]', trans: 'Olti' },
        { num: '7', pron: '[sevn]', trans: 'Yetti' },
        { num: '8', pron: '[eıt]', trans: 'Sakkiz' },
        { num: '9', pron: '[naın]', trans: 'To\'qqiz' },
        { num: '10', pron: '[ten]', trans: 'O\'n' },
        { num: '20', pron: '[twenti]', trans: 'Yigirma' },
        { num: '30', pron: '[θɜːrti]', trans: 'O\'ttiz' },
        { num: '40', pron: '[fɔːrti]', trans: 'Qirq' },
        { num: '50', pron: '[fɪfti]', trans: 'Ellik' },
        { num: '100', pron: '[hʌndrəd]', trans: 'Yuz' }
    ];

    const alphaContainer = document.querySelector('#alphabet-section .dictionary-list');
    if (alphaContainer) {
        alphaContainer.innerHTML = alphabet.map(a => `
            <div class="dict-item">
                <div class="dict-main">${a.letter}</div>
                <div class="dict-info">
                    <div class="dict-pron">${a.pron}</div>
                    <div class="dict-trans">${a.word} - ${a.trans}</div>
                </div>
            </div>
        `).join('');
    }

    const numContainer = document.querySelector('#numbers-section .dictionary-list');
    if (numContainer) {
        numContainer.innerHTML = numbers.map(n => `
            <div class="dict-item">
                <div class="dict-main" style="font-size: 20px;">${n.num}</div>
                <div class="dict-info">
                    <div class="dict-pron">${n.pron}</div>
                    <div class="dict-trans">${n.trans}</div>
                </div>
            </div>
        `).join('');
    }

    let phrases = [];
    let grammar = [];

    try {
        if (window.firebaseDB && window.firebaseGetDocs && window.firebaseCollection) {
            const db = window.firebaseDB;
            
            const phrasesSnap = await window.firebaseGetDocs(window.firebaseCollection(db, "phrases"));
            if (!phrasesSnap.empty) {
                phrasesSnap.forEach(doc => {
                    phrases.push(doc.data());
                });
            }
            
            const grammarSnap = await window.firebaseGetDocs(window.firebaseCollection(db, "grammar"));
            if (!grammarSnap.empty) {
                grammarSnap.forEach(doc => {
                    grammar.push(doc.data());
                });
            }
        }
    } catch (e) {
        console.error("Firestore dictionary load failed, falling back to static lists", e);
    }

    if (phrases.length === 0) {
        phrases = [
            { en: "Hello / Hi", uz: "Salom" },
            { en: "Good morning", uz: "Xayrli tong" },
            { en: "Good evening", uz: "Xayrli kech" },
            { en: "How are you?", uz: "Qandaysiz?" },
            { en: "I'm fine, thank you", uz: "Men yaxshiman, rahmat" },
            { en: "What is your name?", uz: "Ismingiz nima?" },
            { en: "My name is...", uz: "Mening ismim..." },
            { en: "Nice to meet you", uz: "Tanishganimdan xursandman" },
            { en: "Please", uz: "Iltimos" },
            { en: "Thank you very much", uz: "Katta rahmat" },
            { en: "You're welcome", uz: "Arzimaydi" },
            { en: "Excuse me", uz: "Kechirasiz (e'tibor qaratish uchun)" },
            { en: "I'm sorry", uz: "Kechirasiz (uzr so'rash)" },
            { en: "I don't understand", uz: "Men tushunmadim" },
            { en: "Could you repeat that?", uz: "Qaytarib yubora olasizmi?" },
            { en: "Do you speak English?", uz: "Inglizcha gapirasizmi?" },
            { en: "How much is this?", uz: "Bu qancha turadi?" },
            { en: "Where is the bathroom?", uz: "Hojatxona qayerda?" },
            { en: "Help!", uz: "Yordam bering!" },
            { en: "Goodbye", uz: "Xayr" }
        ];
    }

    if (grammar.length === 0) {
        grammar = [
            { topic: "Noun (Ot)", desc: "Shaxs, narsa, joy yoki g'oyani bildiradi. Masalan: dog, city, beauty." },
            { topic: "Pronoun (Olmosh)", desc: "Otning o'rnida ishlatiladi. Masalan: he, she, it, they." },
            { topic: "Verb (Fe'l)", desc: "Harakat yoki holatni bildiradi. Masalan: run, is, jump." },
            { topic: "Adjective (Sifat)", desc: "Otni tasvirlaydi. Masalan: big, red, beautiful." },
            { topic: "Present Simple", desc: "Doimiy va odatiy harakatlar uchun. (I work every day)" },
            { topic: "Present Continuous", desc: "Ayni paytda sodir bo'layotgan harakatlar. (I am working now)" },
            { topic: "Past Simple", desc: "O'tgan zamondagi tugallangan harakatlar. (I worked yesterday)" },
            { topic: "Future Simple", desc: "Kelajakdagi maqsad va harakatlar. (I will work tomorrow)" },
            { topic: "Articles (a/an/the)", desc: "Otlar oldida qo'llaniluvchi artikllar. Birlik otlar uchun 'a/an', aniq narsalar uchun 'the'." },
            { topic: "Prepositions (Predloglar)", desc: "O'rin-joy yoki vaqtni ko'rsatadi. Masalan: in, on, at, under." }
        ];
    }

    const phrasesContainer = document.querySelector('#phrases-list');
    if (phrasesContainer) {
        phrasesContainer.innerHTML = phrases.map(p => `
            <div class="dict-item">
                <div class="dict-info" style="width:100%;">
                    <div class="dict-pron" style="font-size:16px; color:var(--text-main); font-weight:600;">${p.en}</div>
                    <div class="dict-trans">${p.uz}</div>
                </div>
            </div>
        `).join('');
    }

    const grammarContainer = document.querySelector('#grammar-list');
    if (grammarContainer) {
        grammarContainer.innerHTML = grammar.map(g => `
            <div class="dict-item">
                <div class="dict-info" style="width:100%;">
                    <div class="dict-pron" style="font-size:16px; color:var(--text-main); font-weight:600;">${g.topic}</div>
                    <div class="dict-trans">${g.desc}</div>
                </div>
            </div>
        `).join('');
    }
}

// Global functions for new settings
window.toggleDarkMode = function() {
    let isDark = document.body.classList.toggle('dark-mode');
    localStorage.setItem('dark_mode', isDark);
};

window.logOut = function() {
    if(confirm("Tizimdan chiqmoqchimisiz? (Barcha xp va ma'lumotlar o'chib ketadi)")) {
        localStorage.clear();
        location.reload();
    }
};

window.uploadAvatar = function(event) {
    const file = event.target.files[0];
    if (file) {
        const reader = new FileReader();
        reader.onload = function(e) {
            const img = new Image();
            img.onload = async function() {
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                canvas.width = 150;
                canvas.height = 150;
                const scale = Math.max(canvas.width / img.width, canvas.height / img.height);
                const x = (canvas.width / scale - img.width) / 2;
                const y = (canvas.height / scale - img.height) / 2;
                ctx.drawImage(img, x, y, img.width, img.height, 0, 0, img.width * scale, img.height * scale);

                const base64Str = canvas.toDataURL('image/jpeg', 0.8);
                try {
                    localStorage.setItem('user_avatar', base64Str);
                    const avatarImg = document.querySelector('.profile-avatar img');
                    if (avatarImg) avatarImg.src = base64Str;

                    const userId = localStorage.getItem('firebase_user_id');
                    if (userId && window.firebaseDB && window.firebaseSetDoc) {
                        const userRef = window.firebaseDoc(window.firebaseDB, "users", userId);
                        await window.firebaseSetDoc(userRef, { avatar: base64Str }, { merge: true });
                    }
                    alert("Profil rasmi o'zgartirildi!");
                } catch (err) {
                    alert("Rasm hajmi juda katta! Iltimos, kichikroq hajmdagi rasm tanlang.");
                }
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    }
};

window.showHelpInfo = function() {
    const msg = "❓ Yordam: Barcha video darslar, testlar va AI Writing/Speaking mashqlaridan foydalanish uchun bo'limlarni tanlang. Savollar uchun: @perfection_admin";
    if (window.Telegram?.WebApp?.showAlert) {
        window.Telegram.WebApp.showAlert(msg);
    } else {
        alert(msg);
    }
};

window.showPrivacyInfo = function() {
    const msg = "🔒 Maxfiylik siyosati: Sizning ismingiz, telefoningiz va o'quv natijalaringiz faqat Perfection English School o'quv platformasida reyting va progressni saqlash uchun ishlatiladi.";
    if (window.Telegram?.WebApp?.showAlert) {
        window.Telegram.WebApp.showAlert(msg);
    } else {
        alert(msg);
    }
};

// --- VIDEO LESSONS SYSTEM ---
let allVideoLessons = [];
window.userCompletedLessons = [];

window.getYouTubeId = function(url) {
    if (!url) return '';
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
    const match = url.match(regExp);
    return (match && match[2].length === 11) ? match[2] : '';
};

window.loadVideoLessons = async function() {
    const grid = document.getElementById('video-lessons-grid');
    if (!grid) return;
    
    grid.innerHTML = `
        <div class="text-center w-100" style="padding: 40px 0; grid-column: 1 / -1;">
            <i class="ph ph-spinner ph-spin" style="font-size: 32px; color: var(--primary-color);"></i>
            <p style="margin-top: 10px; font-size: 14px; color: var(--text-muted);">Videolar yuklanmoqda...</p>
        </div>
    `;

    try {
        if (window.firebaseGetDocs && window.firebaseCollection && window.firebaseDB) {
            const snap = await window.firebaseGetDocs(window.firebaseCollection(window.firebaseDB, "video_lessons"));
            
            if (snap.empty) {
                // Modern Hardcoded Premium Videos Fallback
                allVideoLessons = [
                    {
                        id: 'ef_zamon_1',
                        level: 'Grammar',
                        title: "Ingliz tilida zamonlarni o'rganishni oson usuli",
                        description: 'Zamonlarni tez va oson o\'rganish uchun English Focus maxsus darsi.',
                        videoUrl: 'https://www.youtube.com/embed/H9zjZeJ4f_w',
                        thumbnail: 'https://img.youtube.com/vi/H9zjZeJ4f_w/hqdefault.jpg'
                    },
                    {
                        id: 'ef_zamon_2',
                        level: 'Grammar',
                        title: 'Present Simple Zamoni',
                        description: 'Hozirgi oddiy zamon qoidalari va ishlatilish o\'rinlari.',
                        videoUrl: 'https://www.youtube.com/embed/iNU-Qra30Fs',
                        thumbnail: 'https://img.youtube.com/vi/iNU-Qra30Fs/hqdefault.jpg'
                    },
                    {
                        id: 'ef_zamon_3',
                        level: 'Grammar',
                        title: 'Present Continuous Zamoni',
                        description: 'Hozirgi davomiy zamonni English Focus bilan o\'rganing.',
                        videoUrl: 'https://www.youtube.com/embed/EpjMXY04GJU',
                        thumbnail: 'https://img.youtube.com/vi/EpjMXY04GJU/hqdefault.jpg'
                    },
                    {
                        id: 'ef_zamon_4',
                        level: 'Grammar',
                        title: 'Past Simple Zamoni',
                        description: 'O\'tgan zamon haqida batafsil ma\'lumot va misollar.',
                        videoUrl: 'https://www.youtube.com/embed/T7g8r8Jxa3w',
                        thumbnail: 'https://img.youtube.com/vi/T7g8r8Jxa3w/hqdefault.jpg'
                    },
                    {
                        id: 'ef_zamon_5',
                        level: 'Grammar',
                        title: 'Present Perfect Zamoni',
                        description: 'Present Perfect qachon va qanday ishlatilishi haqida.',
                        videoUrl: 'https://www.youtube.com/embed/8A-IouiJJ-g',
                        thumbnail: 'https://img.youtube.com/vi/8A-IouiJJ-g/hqdefault.jpg'
                    }
                ];
            } else {
                allVideoLessons = [];
                snap.forEach(doc => {
                    allVideoLessons.push({
                        id: doc.id,
                        ...doc.data()
                    });
                });
            }
            
            // Sort by order/level
            allVideoLessons.sort((a, b) => {
                const levelOrder = { 'Grammar': 1, 'Vocabulary': 2, 'IELTS Prep': 3 };
                const orderA = levelOrder[a.level] || 99;
                const orderB = levelOrder[b.level] || 99;
                if (orderA !== orderB) return orderA - orderB;
                return (a.order || 0) - (b.order || 0);
            });

            filterVideoLessons('all');
        } else {
            grid.innerHTML = `<div class="text-center w-100" style="grid-column:1/-1; color:var(--text-muted);">Firebase connection not ready. Using offline mode.</div>`;
            // Trigger fallback manually if no firebase
            throw new Error("No Firebase");
        }
    } catch (e) {
        console.error("Error loading video lessons, using fallback:", e);
        
        // Use Mock Videos if Firestore fails
        allVideoLessons = [
            { id: 'ef_zamon_1', level: 'Grammar', title: 'Ingliz tilida zamonlarni o\'rganishni oson usuli', description: 'Zamonlarni tez va oson o\'rganish uchun English Focus maxsus darsi.', videoUrl: 'https://www.youtube.com/embed/H9zjZeJ4f_w', thumbnail: 'https://img.youtube.com/vi/H9zjZeJ4f_w/hqdefault.jpg' },
            { id: 'ef_zamon_2', level: 'Grammar', title: 'Present Simple Zamoni', description: 'Hozirgi oddiy zamon qoidalari va ishlatilish o\'rinlari.', videoUrl: 'https://www.youtube.com/embed/iNU-Qra30Fs', thumbnail: 'https://img.youtube.com/vi/iNU-Qra30Fs/hqdefault.jpg' },
            { id: 'ef_zamon_3', level: 'Grammar', title: 'Present Continuous Zamoni', description: 'Hozirgi davomiy zamonni English Focus bilan o\'rganing.', videoUrl: 'https://www.youtube.com/embed/EpjMXY04GJU', thumbnail: 'https://img.youtube.com/vi/EpjMXY04GJU/hqdefault.jpg' },
            { id: 'ef_zamon_4', level: 'Grammar', title: 'Past Simple Zamoni', description: 'O\'tgan zamon haqida batafsil ma\'lumot va misollar.', videoUrl: 'https://www.youtube.com/embed/T7g8r8Jxa3w', thumbnail: 'https://img.youtube.com/vi/T7g8r8Jxa3w/hqdefault.jpg' },
            { id: 'ef_zamon_5', level: 'Grammar', title: 'Present Perfect Zamoni', description: 'Present Perfect qachon va qanday ishlatilishi haqida.', videoUrl: 'https://www.youtube.com/embed/8A-IouiJJ-g', thumbnail: 'https://img.youtube.com/vi/8A-IouiJJ-g/hqdefault.jpg' }
        ];
        
        // Sort and filter normally
        allVideoLessons.sort((a, b) => {
            const levelOrder = { 'Grammar': 1, 'Vocabulary': 2, 'IELTS Prep': 3 };
            const orderA = levelOrder[a.level] || 99;
            const orderB = levelOrder[b.level] || 99;
            if (orderA !== orderB) return orderA - orderB;
            return (a.order || 0) - (b.order || 0);
        });
        filterVideoLessons('all');
    }
};

// --- EDIT PROFILE SYSTEM ---
window.openEditProfileModal = function() {
    const modal = document.getElementById('edit-profile-modal');
    const nameInput = document.getElementById('edit-profile-name');
    const preview = document.getElementById('edit-profile-avatar-preview');
    if (modal && nameInput) {
        nameInput.value = localStorage.getItem('user_name') || '';
        if (preview) {
            const currentAvatar = localStorage.getItem('user_avatar');
            if (currentAvatar) preview.src = currentAvatar;
            preview.removeAttribute('data-new-avatar');
        }
        modal.style.display = 'flex';
    }
};

window.closeEditProfileModal = function() {
    const modal = document.getElementById('edit-profile-modal');
    if (modal) modal.style.display = 'none';
};

window.previewEditAvatar = function(event) {
    const file = event.target.files[0];
    if (file) {
        const reader = new FileReader();
        reader.onload = function(e) {
            const img = new Image();
            img.onload = function() {
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                canvas.width = 150;
                canvas.height = 150;
                const scale = Math.max(canvas.width / img.width, canvas.height / img.height);
                const x = (canvas.width / scale - img.width) / 2;
                const y = (canvas.height / scale - img.height) / 2;
                ctx.drawImage(img, x, y, img.width, img.height, 0, 0, img.width * scale, img.height * scale);

                const compressedBase64 = canvas.toDataURL('image/jpeg', 0.8);
                const preview = document.getElementById('edit-profile-avatar-preview');
                if (preview) {
                    preview.src = compressedBase64;
                    preview.setAttribute('data-new-avatar', compressedBase64);
                }
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    }
};

window.saveProfileChanges = async function() {
    const btn = document.getElementById('save-profile-btn');
    const nameInput = document.getElementById('edit-profile-name').value.trim();
    const preview = document.getElementById('edit-profile-avatar-preview');
    const newAvatar = preview ? preview.getAttribute('data-new-avatar') : null;
    const userId = localStorage.getItem('firebase_user_id');

    if (!nameInput) {
        alert("Name cannot be empty!");
        return;
    }

    if (btn) btn.innerHTML = '<i class="ph ph-spinner ph-spin"></i> Saving...';

    try {
        let updates = { name: nameInput, full_name: nameInput };
        localStorage.setItem('user_name', nameInput);
        
        if (newAvatar) {
            updates.avatar = newAvatar;
            localStorage.setItem('user_avatar', newAvatar);
        }

        if (userId && window.firebaseDB && window.firebaseSetDoc) {
            const userRef = window.firebaseDoc(window.firebaseDB, "users", userId);
            await window.firebaseSetDoc(userRef, updates, { merge: true });
        }
        
        if (window.updateUserUI) window.updateUserUI();
        if (window.closeEditProfileModal) window.closeEditProfileModal();
        if (window.Telegram && window.Telegram.WebApp) {
            window.Telegram.WebApp.showAlert("Profile updated successfully!");
        } else {
            alert("Profile updated successfully!");
        }
    } catch (e) {
        console.error("Error updating profile:", e);
        alert("Xatolik sababi: " + e.message);
    } finally {
        if (btn) btn.innerHTML = 'Save';
    }
};

// --- REAL-TIME LEADERBOARD SYSTEM ---
window.loadLeaderboard = async function() {
    const podiumContainer = document.querySelector('.podium-container');
    const listContainer = document.querySelector('.leaderboard-list');
    if (!podiumContainer || !listContainer) return;

    podiumContainer.innerHTML = '<div class="text-center w-100" style="padding: 20px;"><i class="ph ph-spinner ph-spin" style="font-size: 24px; color: var(--primary-color);"></i></div>';
    listContainer.innerHTML = '';

    try {
        if (!window.firebaseDB) throw new Error("Firebase not ready");

        const usersSnap = await window.firebaseGetDocs(window.firebaseCollection(window.firebaseDB, "users"));
        let usersList = [];
        usersSnap.forEach(doc => {
            const d = doc.data();
            const displayName = d.full_name || d.name || 'Unknown';
            usersList.push({
                id: doc.id,
                name: displayName,
                xp: d.xp || 0,
                avatar: d.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(displayName)}&background=random&color=fff`
            });
        });

        // Sort by XP descending
        usersList.sort((a, b) => b.xp - a.xp);

        const currentUserId = localStorage.getItem('firebase_user_id');

        // Render Podium (Top 3)
        let podiumHtml = '';
        if (usersList.length >= 2) {
            podiumHtml += `
                <div class="podium-item second">
                    <div class="avatar-circle"><img src="${usersList[1].avatar}" alt="Avatar"></div>
                    <div class="podium-rank silver">2</div>
                    <div class="podium-name">${usersList[1].name}</div>
                    <div class="podium-score">${usersList[1].xp} xp</div>
                </div>
            `;
        }
        if (usersList.length >= 1) {
            podiumHtml += `
                <div class="podium-item first">
                    <div class="avatar-circle"><img src="${usersList[0].avatar}" alt="Avatar"></div>
                    <div class="podium-rank gold">1</div>
                    <div class="podium-name">${usersList[0].name}</div>
                    <div class="podium-score">${usersList[0].xp} xp</div>
                </div>
            `;
        }
        if (usersList.length >= 3) {
            podiumHtml += `
                <div class="podium-item third" style="margin-top: 30px;">
                    <div class="avatar-circle"><img src="${usersList[2].avatar}" alt="Avatar"></div>
                    <div class="podium-rank bronze">3</div>
                    <div class="podium-name">${usersList[2].name}</div>
                    <div class="podium-score">${usersList[2].xp} xp</div>
                </div>
            `;
        }
        podiumContainer.innerHTML = podiumHtml;

        // Render List (4th and below)
        let listHtml = '';
        for (let i = 3; i < usersList.length; i++) {
            const u = usersList[i];
            const isMe = u.id === currentUserId;
            listHtml += `
                <div class="lb-item ${isMe ? 'current-user' : ''}">
                    <div class="lb-rank">${i + 1}</div>
                    <div class="lb-user">
                        <div class="lb-avatar"><img src="${u.avatar}" alt="Avatar"></div>
                        <span class="lb-name">${isMe ? 'You (' + u.name + ')' : u.name}</span>
                    </div>
                    <div class="lb-score">${u.xp} xp</div>
                </div>
            `;
        }

        // If current user is in Top 3, append them at bottom to show their rank explicitly?
        // Let's just append the list.
        listContainer.innerHTML = listHtml;

    } catch (e) {
        console.error("Leaderboard error, using fallback:", e);
        
        // Offline Fallback for Leaderboard
        let fallbackUsers = [
            { id: 'u1', name: 'Alisher', xp: 450, avatar: 'https://api.dicebear.com/9.x/avataaars/svg?seed=Felix&backgroundColor=b6e3f4' },
            { id: 'u2', name: 'Malika', xp: 320, avatar: 'https://api.dicebear.com/9.x/avataaars/svg?seed=Aneka&backgroundColor=b6e3f4' },
            { id: 'u3', name: 'Jasur', xp: 210, avatar: 'https://api.dicebear.com/9.x/avataaars/svg?seed=Peanut&backgroundColor=b6e3f4' },
            { id: 'u4', name: 'Sardor', xp: 150, avatar: 'https://api.dicebear.com/9.x/avataaars/svg?seed=Lucky&backgroundColor=b6e3f4' }
        ];
        
        const currentUserId = localStorage.getItem('firebase_user_id') || 'local_user';
        const myName = localStorage.getItem('user_name') || 'You';
        const myXp = parseInt(localStorage.getItem('user_xp') || '0', 10);
        const myAvatar = localStorage.getItem('user_avatar') || `https://ui-avatars.com/api/?name=You&background=random&color=fff`;
        
        fallbackUsers.push({ id: currentUserId, name: myName, xp: myXp, avatar: myAvatar });
        fallbackUsers.sort((a, b) => b.xp - a.xp);

        let podiumHtml = '';
        if (fallbackUsers.length >= 2) {
            podiumHtml += `
                <div class="podium-item second">
                    <div class="avatar-circle"><img src="${fallbackUsers[1].avatar}" alt="Avatar"></div>
                    <div class="podium-rank silver">2</div>
                    <div class="podium-name">${fallbackUsers[1].name}</div>
                    <div class="podium-score">${fallbackUsers[1].xp} xp</div>
                </div>
            `;
        }
        if (fallbackUsers.length >= 1) {
            podiumHtml += `
                <div class="podium-item first">
                    <div class="avatar-circle"><img src="${fallbackUsers[0].avatar}" alt="Avatar"></div>
                    <div class="podium-rank gold">1</div>
                    <div class="podium-name">${fallbackUsers[0].name}</div>
                    <div class="podium-score">${fallbackUsers[0].xp} xp</div>
                </div>
            `;
        }
        if (fallbackUsers.length >= 3) {
            podiumHtml += `
                <div class="podium-item third" style="margin-top: 30px;">
                    <div class="avatar-circle"><img src="${fallbackUsers[2].avatar}" alt="Avatar"></div>
                    <div class="podium-rank bronze">3</div>
                    <div class="podium-name">${fallbackUsers[2].name}</div>
                    <div class="podium-score">${fallbackUsers[2].xp} xp</div>
                </div>
            `;
        }
        podiumContainer.innerHTML = podiumHtml;

        let listHtml = '';
        for (let i = 3; i < fallbackUsers.length; i++) {
            const u = fallbackUsers[i];
            const isMe = u.id === currentUserId;
            listHtml += `
                <div class="lb-item ${isMe ? 'current-user' : ''}">
                    <div class="lb-rank">${i + 1}</div>
                    <div class="lb-user">
                        <div class="lb-avatar"><img src="${u.avatar}" alt="Avatar"></div>
                        <span class="lb-name">${isMe ? 'You (' + u.name + ')' : u.name}</span>
                    </div>
                    <div class="lb-score">${u.xp} xp</div>
                </div>
            `;
        }
        listContainer.innerHTML = listHtml;
    }
};

window.filterVideoLessons = function(category) {
    document.querySelectorAll('.filter-chip').forEach(chip => {
        chip.classList.remove('active');
    });
    
    if (category === 'all') {
        document.getElementById('chip-all')?.classList.add('active');
    } else if (category === 'Grammar') {
        document.getElementById('chip-grammar')?.classList.add('active');
    } else if (category === 'Vocabulary') {
        document.getElementById('chip-vocabulary')?.classList.add('active');
    } else if (category === 'IELTS Prep') {
        document.getElementById('chip-ielts')?.classList.add('active');
    }

    let filtered = category === 'all' 
        ? allVideoLessons 
        : allVideoLessons.filter(v => v.level === category);

    renderVideoGrid(filtered);
};

function renderVideoGrid(videos) {
    const grid = document.getElementById('video-lessons-grid');
    if (!grid) return;

    if (videos.length === 0) {
        grid.innerHTML = `
            <div class="text-center w-100" style="padding: 40px 0; grid-column: 1 / -1; color: var(--text-muted);">
                <i class="ph ph-video-camera-slash" style="font-size: 40px; margin-bottom: 8px; opacity: 0.6;"></i>
                <p style="font-size: 14px;">Hozircha ushbu bo'limda videolar yo'q.</p>
            </div>
        `;
        return;
    }

    grid.innerHTML = videos.map(video => {
        const ytId = getYouTubeId(video.videoUrl);
        const thumbnail = ytId
            ? `https://img.youtube.com/vi/${ytId}/mqdefault.jpg`
            : (video.thumbnail || 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=500&auto=format&fit=crop&q=60');

        const safeAttrId = String(video.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
        const safeAlt = (video.title || '').replace(/"/g, '&quot;');
        const isCompleted = window.userCompletedLessons && window.userCompletedLessons.includes(video.id);

        return `
            <div class="video-card glass-card" onclick="playVideoById('${safeAttrId}')" style="position:relative;">
                ${isCompleted ? '<div style="position:absolute; top:-10px; right:-10px; background:var(--success-color); color:white; border-radius:50%; width:30px; height:30px; display:flex; align-items:center; justify-content:center; z-index:10; font-size:18px; box-shadow:0 2px 10px rgba(0,0,0,0.2);"><i class="ph-bold ph-check"></i></div>' : ''}
                <div class="video-thumbnail-container">
                    <img src="${thumbnail}" class="video-thumbnail-img" alt="${safeAlt}">
                    <div class="video-play-overlay">
                        <div class="video-play-icon-btn">
                            <i class="ph-fill ph-play"></i>
                        </div>
                    </div>
                </div>
                <div class="video-card-content">
                    <span class="video-card-tag">${video.level}</span>
                    <h4 class="video-card-title">${video.title}</h4>
                    <p class="video-card-desc">${video.description || ''}</p>
                </div>
            </div>
        `;
    }).join('');
}

window.playVideoById = function(safeAttrId) {
    const video = allVideoLessons.find(v => String(v.id || '').replace(/[^a-zA-Z0-9_-]/g, '') === safeAttrId);
    if (!video) return;
    window.playVideo(video.id, video.title || 'Dars videosi', video.videoUrl || '', video.description || '');
};

window.playVideo = function(videoId, title, url, description) {
    window.currentVideoId = videoId;
    const playerContainer = document.getElementById('video-player-container');
    const iframe = document.getElementById('video-player-iframe');
    const titleEl = document.getElementById('current-playing-title');
    const descEl = document.getElementById('current-playing-desc');

    if (!playerContainer || !iframe) return;

    const ytId = getYouTubeId(url);
    let embedUrl = '';
    if (ytId) {
        embedUrl = `https://www.youtube.com/embed/${ytId}?rel=0&modestbranding=1&controls=1&disablekb=1&showinfo=0&iv_load_policy=3&autoplay=1&enablejsapi=1`;
    } else {
        embedUrl = url;
    }

    titleEl.textContent = title;
    descEl.textContent = description || '';
    iframe.src = embedUrl;
    
    playerContainer.style.display = 'block';
    playerContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });

    // Render MCQ
    const mcqContainer = document.getElementById('video-mcq-container');
    const mcqQuestion = document.getElementById('video-mcq-question');
    const mcqOptions = document.getElementById('video-mcq-options');
    
    if (mcqContainer && mcqQuestion && mcqOptions) {
        mcqContainer.style.display = 'block';
        mcqQuestion.textContent = `Did you understand the lesson in "${title}"? Choose the best description.`;
        mcqOptions.innerHTML = `
            <button class="mcq-btn btn-secondary w-100" onclick="submitVideoMCQ(this, false)" style="text-align:left; padding:10px; font-size:12px; border-radius:8px;">A) I didn't understand.</button>
            <button class="mcq-btn btn-secondary w-100" onclick="submitVideoMCQ(this, true)" style="text-align:left; padding:10px; font-size:12px; border-radius:8px;">B) Yes, it was very clear!</button>
        `;
    }

    // Gamification: Give +20 XP for starting a video lesson
    // Use a simple cooldown to prevent spam clicking
    const now = Date.now();
    const lastVideoTime = parseInt(localStorage.getItem('last_video_reward') || '0');
    if (now - lastVideoTime > 60000) { // 1 minute cooldown
        localStorage.setItem('last_video_reward', now.toString());
        addXP(20, "Watched a video lesson: " + title);
        
        if (window.Telegram && window.Telegram.WebApp) {
            window.Telegram.WebApp.showAlert(`You earned +20 XP for learning! Keep it up! 🚀`);
        }
    }
};

window.closeVideoPlayer = function() {
    const playerContainer = document.getElementById('video-player-container');
    const iframe = document.getElementById('video-player-iframe');
    if (playerContainer) playerContainer.style.display = 'none';
    if (iframe) iframe.src = '';
};

window.submitVideoMCQ = async function(btn, isCorrect) {
    if (btn.classList.contains('disabled')) return;
    
    const container = document.getElementById('video-mcq-options');
    const buttons = container.querySelectorAll('.mcq-btn');
    buttons.forEach(b => {
        b.classList.add('disabled');
        b.style.opacity = '0.7';
    });
    
    if (isCorrect) {
        btn.style.background = 'var(--success-color)';
        btn.style.color = '#fff';
        addXP(20, "Answered Video MCQ correctly!");
        
        // Progress Tracking
        const userId = localStorage.getItem('firebase_user_id');
        if (window.currentVideoId && window.userCompletedLessons && !window.userCompletedLessons.includes(window.currentVideoId)) {
            window.userCompletedLessons.push(window.currentVideoId);
            if (userId && window.firebaseDB && window.firebaseUpdateDoc) {
                try {
                    const userRef = window.firebaseDoc(window.firebaseDB, "users", userId);
                    await window.firebaseUpdateDoc(userRef, { completed_lessons: window.userCompletedLessons });
                } catch(e) { console.error("Error saving completed lessons:", e); }
            }
            if (window.filterVideoLessons) {
                const activeChip = document.querySelector('.filter-chip.active');
                const cat = activeChip ? (activeChip.dataset.cat || 'all') : 'all';
                window.filterVideoLessons(cat);
            }
            const lsEl = document.getElementById('profile-stat-lessons');
            if (lsEl) lsEl.innerText = window.userCompletedLessons.length;
        }

        if (window.Telegram && window.Telegram.WebApp) {
            window.Telegram.WebApp.showAlert("Correct! +20 XP earned.");
        }
    } else {
        btn.style.background = 'var(--danger-color)';
        btn.style.color = '#fff';
        if (window.Telegram && window.Telegram.WebApp) {
            window.Telegram.WebApp.showAlert("Incorrect. Try again on the next video.");
        }
    }
}

// Payment System Logic
window.openPaymentModal = function() {
    const modal = document.getElementById('payment-modal');
    if (modal) modal.style.display = 'flex';
};

window.closePaymentModal = function() {
    const modal = document.getElementById('payment-modal');
    if (modal) modal.style.display = 'none';
};

window.processMockPayment = async function(method, btnEl) {
    const userId = localStorage.getItem('firebase_user_id');
    const targetBtn = btnEl || (typeof event !== 'undefined' ? event.target : null);
    const btnText = targetBtn ? targetBtn.innerText : '';
    if (targetBtn) {
        targetBtn.innerText = "Processing...";
        targetBtn.style.opacity = "0.7";
        targetBtn.disabled = true;
    }
    
    // Simulate API delay
    await new Promise(r => setTimeout(r, 1500));
    
    if (userId && window.firebaseDB && window.firebaseUpdateDoc) {
        try {
            const userRef = window.firebaseDoc(window.firebaseDB, "users", userId);
            await window.firebaseUpdateDoc(userRef, { isPremium: true });
            localStorage.setItem('is_premium', 'true');
            
            if (window.Telegram && window.Telegram.WebApp) {
                window.Telegram.WebApp.showAlert(`Muvaffaqiyatli! Siz ${method} orqali to'lov qildingiz va Premium ochildi! 🎉`);
            } else {
                alert(`Muvaffaqiyatli! Siz ${method} orqali to'lov qildingiz va Premium ochildi! 🎉`);
            }
            
            closePaymentModal();
            updateUserUI();
            
        } catch(e) {
            console.error("Payment update failed:", e);
            alert("To'lovni tasdiqlashda xatolik yuz berdi.");
        }
    } else {
        // Fallback if firebase not ready
        localStorage.setItem('is_premium', 'true');
        alert(`Muvaffaqiyatli! Premium faollashtirildi (${method}).`);
        closePaymentModal();
        updateUserUI();
    }
    
    if (targetBtn) {
        targetBtn.innerText = btnText;
        targetBtn.style.opacity = "1";
        targetBtn.disabled = false;
    }
};

// --- AVATAR SELECTION ---
window.openAvatarModal = function() {
    const modal = document.getElementById('avatar-modal');
    const optionsContainer = document.getElementById('avatar-options');
    if(!modal || !optionsContainer) return;
    
    const seeds = ['Felix', 'Aneka', 'Peanut', 'Lucky', 'Simba', 'Loki', 'Garfield', 'Whiskers', 'Coco', 'Socks', 'Oscar', 'Ginger'];
    let html = '';
    seeds.forEach(seed => {
        const url = `https://api.dicebear.com/9.x/avataaars/svg?seed=${seed}&backgroundColor=b6e3f4`;
        html += `<img src="${url}" onclick="selectAvatar('${url}')" style="width: 70px; height: 70px; border-radius: 50%; cursor: pointer; border: 3px solid transparent; transition: 0.2s;" onmouseover="this.style.borderColor='var(--primary-color)'" onmouseout="this.style.borderColor='transparent'">`;
    });
    optionsContainer.innerHTML = html;
    modal.style.display = 'flex';
};

window.selectAvatar = async function(url) {
    const imgEl = document.getElementById('profile-avatar-img');
    if(imgEl) imgEl.src = url;
    document.getElementById('avatar-modal').style.display = 'none';
    
    localStorage.setItem('user_avatar', url);
    
    const userId = localStorage.getItem('firebase_user_id');
    if (userId && window.firebaseDB && window.firebaseSetDoc) {
        try {
            const userRef = window.firebaseDoc(window.firebaseDB, "users", userId);
            await window.firebaseSetDoc(userRef, { avatar: url }, { merge: true });
        } catch(e) { console.error("Avatar save error (Firebase):", e); }
    }
    updateUserUI(); // Update everywhere else immediately
};

// --- DAILY VOCABULARY ---
window.updateDailyVocab = function() {
    const vocabList = [
        { w: "Perseverance", p: "/pɜːsɪˈvɪərəns/", m: "Persistence in doing something despite difficulty." },
        { w: "Eloquent", p: "/ˈɛləkwənt/", m: "Fluent or persuasive in speaking or writing." },
        { w: "Meticulous", p: "/mɪˈtɪkjʊləs/", m: "Showing great attention to detail; very careful." },
        { w: "Resilient", p: "/rɪˈzɪlɪənt/", m: "Able to withstand or recover quickly from difficult conditions." },
        { w: "Serendipity", p: "/ˌsɛr(ə)nˈdɪpɪti/", m: "The occurrence of events by chance in a happy way." },
        { w: "Ephemeral", p: "/ɪˈfɛm(ə)rəl/", m: "Lasting for a very short time." },
        { w: "Tenacious", p: "/tɪˈneɪʃəs/", m: "Tending to keep a firm hold of something; clinging." }
    ];
    
    const dayIndex = new Date().getDay();
    const word = vocabList[dayIndex % vocabList.length];
    
    const wEl = document.querySelector('.vocab-word');
    const pEl = document.querySelector('.vocab-pronunciation');
    const mEl = document.querySelector('.vocab-meaning');
    
    if(wEl && pEl && mEl) {
        wEl.innerText = word.w;
        pEl.innerText = word.p;
        mEl.innerText = word.m;
    }
};

// --- NUMBERS GENERATOR ---
window.generateNumbers = function() {
    const container = document.getElementById('numbers-list');
    if(!container) return;
    
    let html = `
        <div class="converter-box" style="margin-bottom: 20px; padding: 15px; background: var(--bg-card); border-radius: var(--border-radius-md); box-shadow: var(--shadow-sm); border: 1px solid var(--border-color);">
            <h4 style="margin-bottom: 10px; font-size: 14px; color: var(--primary-color);">Number Converter</h4>
            <input type="number" id="num-input" placeholder="Raqam kiriting (masalan, 125)" style="width: 100%; padding: 10px; border-radius: var(--border-radius-sm); border: 1px solid var(--border-color); background: var(--bg-main); color: var(--text-main); margin-bottom: 10px;" onkeyup="convertNumber(this.value)" oninput="convertNumber(this.value)">
            <div id="num-output" style="font-weight: bold; font-size: 16px; color: var(--text-main); min-height: 24px;"></div>
        </div>
    `;

    const basicNumbers = [
        {n: 1, w: 'One'}, {n: 2, w: 'Two'}, {n: 3, w: 'Three'}, {n: 4, w: 'Four'}, {n: 5, w: 'Five'},
        {n: 6, w: 'Six'}, {n: 7, w: 'Seven'}, {n: 8, w: 'Eight'}, {n: 9, w: 'Nine'}, {n: 10, w: 'Ten'},
        {n: 11, w: 'Eleven'}, {n: 12, w: 'Twelve'}, {n: 13, w: 'Thirteen'}, {n: 14, w: 'Fourteen'}, {n: 15, w: 'Fifteen'},
        {n: 16, w: 'Sixteen'}, {n: 17, w: 'Seventeen'}, {n: 18, w: 'Eighteen'}, {n: 19, w: 'Nineteen'}, {n: 20, w: 'Twenty'},
        {n: 30, w: 'Thirty'}, {n: 40, w: 'Forty'}, {n: 50, w: 'Fifty'}, {n: 60, w: 'Sixty'}, {n: 70, w: 'Seventy'},
        {n: 80, w: 'Eighty'}, {n: 90, w: 'Ninety'}, {n: 100, w: 'One Hundred'}, {n: 1000, w: 'One Thousand'}, {n: 1000000, w: 'One Million'}
    ];

    basicNumbers.forEach(item => {
        let nStr = item.n.toLocaleString('en-US');
        html += `
            <div class="dict-item" style="display: flex; justify-content: space-between; padding: 12px; border-bottom: 1px solid var(--border-color);">
                <span style="font-weight: 700; color: var(--primary-color);">${nStr}</span>
                <span style="color: var(--text-main);">${item.w}</span>
            </div>
        `;
    });
    
    container.innerHTML = html;
};

window.convertNumber = function(numStr) {
    const out = document.getElementById('num-output');
    if(!out) return;
    if(!numStr) { out.innerText = ''; return; }
    let num = parseInt(numStr, 10);
    if(isNaN(num) || num < 0 || num > 999999999) { out.innerText = "Bunday katta yoki noto'g'ri raqam!"; return; }
    if(num === 0) { out.innerText = 'Zero'; return; }
    
    const a = ['','One ','Two ','Three ','Four ', 'Five ','Six ','Seven ','Eight ','Nine ','Ten ','Eleven ','Twelve ','Thirteen ','Fourteen ','Fifteen ','Sixteen ','Seventeen ','Eighteen ','Nineteen '];
    const b = ['', '', 'Twenty','Thirty','Forty','Fifty', 'Sixty','Seventy','Eighty','Ninety'];

    function numberToEnglish(n) {
        if (n < 20) return a[n].trim();
        if (n < 100) return b[Math.floor(n / 10)] + (n % 10 !== 0 ? "-" + a[n % 10].trim() : "");
        if (n < 1000) return a[Math.floor(n / 100)].trim() + " Hundred" + (n % 100 !== 0 ? " and " + numberToEnglish(n % 100) : "");
        if (n < 1000000) return numberToEnglish(Math.floor(n / 1000)) + " Thousand" + (n % 1000 !== 0 ? " " + numberToEnglish(n % 1000) : "");
        if (n < 1000000000) return numberToEnglish(Math.floor(n / 1000000)) + " Million" + (n % 1000000 !== 0 ? " " + numberToEnglish(n % 1000000) : "");
        return "Billion and above";
    }
    
    out.innerText = numberToEnglish(num);
};

// Initialize features on load
setTimeout(() => {
    if (window.updateDailyVocab) window.updateDailyVocab();
}, 1000);
