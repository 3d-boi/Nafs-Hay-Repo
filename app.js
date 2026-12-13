/**
 * Green City PWA - Main Application Script
 */

// ============================================================================
// SUPABASE CONFIGURATION & CLIENT
// ============================================================================
const SUPABASE_URL = 'https://igtjtwslhjeucfzmusxc.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_ZLWDSz3m4kch_ouj-FY1gQ_EYP910fk';

let supabaseClient = null;
let currentSession = null;
let currentProfile = null;
let isAuthRouting = false;
let isSigningOut = false;
let isPasswordRecovery = false;

function initSupabaseClient() {
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
        console.warn('Supabase JS SDK is not loaded.');
        return null;
    }
    if (
        !SUPABASE_URL ||
        !SUPABASE_ANON_KEY ||
        SUPABASE_URL.includes('YOUR_SUPABASE_URL') ||
        SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_KEY')
    ) {
        console.warn('Please set SUPABASE_URL and SUPABASE_ANON_KEY in app.js.');
        return null;
    }
    if (!supabaseClient) {
        supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    }
    return supabaseClient;
}

document.addEventListener('DOMContentLoaded', async () => {
    // Hide bottom nav immediately on load if starting on an auth view
    const bottomNav = document.querySelector('.bottom-nav');
    const activeView = document.querySelector('.app-view.active-view');
    if (
        bottomNav &&
        activeView &&
        (activeView.id === 'view-login' ||
            activeView.id === 'view-signup' ||
            activeView.id === 'view-forgot-password' ||
            activeView.id === 'view-reset-password')
    ) {
        bottomNav.style.display = 'none';
    }

    initViewSwitching();
    initLeafletMap();
    registerServiceWorker();        // <-- PWA Service Worker Registration
    initLoginHandlers();            // <-- Login Form & Password Toggle Handlers
    initSignUpHandlers();           // <-- Sign Up Form & Password Toggle Handlers
    initGoogleAuthHandlers();
    initPasswordResetHandlers();    // <-- Forgot & Reset Password Handlers
    initSignOutHandler();
    initReportViewHandlers();           // <-- Sign Out Button Handler
    await initAuthSession();        // <-- Supabase Session Check & Auth State Sync
});

// Global reference for Leaflet map & user location layer
let mapInstance = null;
let userLocationMarker = null;
let userAccuracyCircle = null;
let lastKnownUserCoords = null;
let isLocatingUser = false;

function updateUserLocationMarker(lat, lng, accuracy = 0) {
    if (!mapInstance || typeof L === 'undefined') return;

    const latLng = [lat, lng];
    lastKnownUserCoords = { lat, lng, accuracy };

    if (!userLocationMarker) {
        const userIcon = L.divIcon({
            html: `
                <div class="user-location-dot-wrap">
                    <span class="user-location-pulse"></span>
                    <span class="user-location-dot"></span>
                </div>
            `,
            className: 'user-location-marker',
            iconSize: [22, 22],
            iconAnchor: [11, 11]
        });

        userLocationMarker = L.marker(latLng, {
            icon: userIcon,
            zIndexOffset: 500,
            interactive: false
        }).addTo(mapInstance);
    } else {
        userLocationMarker.setLatLng(latLng);
    }

    if (typeof accuracy === 'number' && accuracy > 0 && accuracy <= 500) {
        if (!userAccuracyCircle) {
            userAccuracyCircle = L.circle(latLng, {
                radius: accuracy,
                color: '#1b6d24',
                weight: 1,
                opacity: 0.35,
                fillColor: '#a0f399',
                fillOpacity: 0.16,
                interactive: false
            }).addTo(mapInstance);
        } else {
            userAccuracyCircle.setLatLng(latLng);
            userAccuracyCircle.setRadius(accuracy);
        }
    }
}

function requestUserLocation({ forceFly = true, highAccuracy = true, zoom = 15 } = {}) {
    if (!mapInstance) return;

    if (!('geolocation' in navigator)) {
        console.warn('Geolocation is not supported by this browser.');
        return;
    }

    if (isLocatingUser) return;
    isLocatingUser = true;

    const recenterBtn = document.getElementById('btn-recenter');
    if (recenterBtn) {
        recenterBtn.classList.add('is-locating');
    }

    navigator.geolocation.getCurrentPosition(
        (position) => {
            isLocatingUser = false;
            if (recenterBtn) {
                recenterBtn.classList.remove('is-locating');
            }

            const { latitude, longitude, accuracy } = position.coords;
            updateUserLocationMarker(latitude, longitude, accuracy);

            if (forceFly) {
                mapInstance.flyTo([latitude, longitude], zoom, { duration: 1.0 });
            }
        },
        (error) => {
            isLocatingUser = false;
            if (recenterBtn) {
                recenterBtn.classList.remove('is-locating');
            }

            console.warn('Geolocation error:', error.code, error.message);

            // If we already have a previous GPS fix and the user tapped recenter, still go there
            if (forceFly && lastKnownUserCoords) {
                mapInstance.flyTo([lastKnownUserCoords.lat, lastKnownUserCoords.lng], zoom, { duration: 1.0 });
            }
        },
        {
            enableHighAccuracy: highAccuracy,
            timeout: 10000,
            maximumAge: 30000
        }
    );
}

/**
 * Global Helper: Interactive Chip Toggle for Interests
 */
window.toggleInterest = function(buttonElement) {
    if (!buttonElement) return;
    const isCurrentlyActive = buttonElement.classList.contains('chip-active');
    if (isCurrentlyActive) {
        buttonElement.classList.remove('chip-active');
        buttonElement.classList.add('chip-inactive');
    } else {
        buttonElement.classList.add('chip-active');
        buttonElement.classList.remove('chip-inactive');
    }
};

/**
 * Helper: Show or clear feedback messages on Auth forms
 */
function setAuthFeedback(elementId, message, type = 'error') {
    const el = document.getElementById(elementId);
    if (!el) return;
    if (!message) {
        el.textContent = '';
        el.style.display = 'none';
        el.style.color = '';
        return;
    }
    el.textContent = message;
    el.style.display = 'block';
    el.style.marginTop = '0.5rem';
    el.style.fontSize = '0.85rem';
    el.style.fontWeight = '600';
    el.style.color = type === 'success' ? '#006d54' : '#ba1a1a';
}

/**
 * Helper: Clear auth form inputs, feedback, and password visibility states
 */
function resetAuthForms() {
	const loginForm = document.getElementById('login-form') || document.querySelector('#view-login form');
	if (loginForm && typeof loginForm.reset === 'function') {
		loginForm.reset();
	}

	const loginEmail = document.getElementById('login-email') || document.querySelector('#view-login input[type="email"], #view-login input[type="text"]');
	const loginPassword = document.getElementById('password-field');
	const loginEyeIcon = document.getElementById('eye-icon');
	const toggleLoginBtn = document.getElementById('toggle-password');

	if (loginEmail) loginEmail.value = '';
	if (loginPassword) {
		loginPassword.value = '';
		loginPassword.type = 'password';
	}
	if (loginEyeIcon) loginEyeIcon.textContent = 'visibility';
	if (toggleLoginBtn) toggleLoginBtn.setAttribute('aria-label', 'إظهار كلمة المرور');

	const signupForm = document.getElementById('signup-form') || document.querySelector('#view-signup form');
	if (signupForm && typeof signupForm.reset === 'function') {
		signupForm.reset();
	}

	const fullNameInput = document.getElementById('fullName');
	const signupEmailInput = document.getElementById('contactInfo');
	const signupPassword = document.getElementById('signup-password-field');
	const signupEyeIcon = document.getElementById('signup-eye-icon');
	const toggleSignupBtn = document.getElementById('toggle-signup-password');

	if (fullNameInput) fullNameInput.value = '';
	if (signupEmailInput) signupEmailInput.value = '';
	if (signupPassword) {
		signupPassword.value = '';
		signupPassword.type = 'password';
	}
	if (signupEyeIcon) signupEyeIcon.textContent = 'visibility';
	if (toggleSignupBtn) toggleSignupBtn.setAttribute('aria-label', 'إظهار كلمة المرور');

	const forgotForm = document.getElementById('forgot-password-form');
	if (forgotForm && typeof forgotForm.reset === 'function') {
		forgotForm.reset();
	}
	const forgotEmailInput = document.getElementById('forgot-email');
	if (forgotEmailInput) forgotEmailInput.value = '';
	if (typeof window.resetForgotPasswordView === 'function') {
		window.resetForgotPasswordView();
	}

	const resetForm = document.getElementById('reset-password-form');
	if (resetForm && typeof resetForm.reset === 'function') {
		resetForm.reset();
	}
	const newPasswordInput = document.getElementById('new-password-field');
	const confirmPasswordInput = document.getElementById('confirm-password-field');
	const newEyeIcon = document.getElementById('new-password-eye-icon');
	const confirmEyeIcon = document.getElementById('confirm-password-eye-icon');
	const toggleNewBtn = document.getElementById('toggle-new-password');
	const toggleConfirmBtn = document.getElementById('toggle-confirm-password');

	if (newPasswordInput) {
		newPasswordInput.value = '';
		newPasswordInput.type = 'password';
	}
	if (confirmPasswordInput) {
		confirmPasswordInput.value = '';
		confirmPasswordInput.type = 'password';
	}
	if (newEyeIcon) newEyeIcon.textContent = 'visibility';
	if (confirmEyeIcon) confirmEyeIcon.textContent = 'visibility';
	if (toggleNewBtn) toggleNewBtn.setAttribute('aria-label', 'إظهار كلمة المرور');
	if (toggleConfirmBtn) toggleConfirmBtn.setAttribute('aria-label', 'إظهار تأكيد كلمة المرور');

	setAuthFeedback('login-feedback', '');
	setAuthFeedback('signup-feedback', '');
	setAuthFeedback('forgot-feedback', '');
	setAuthFeedback('forgot-confirm-feedback', '');
	setAuthFeedback('reset-password-feedback', '');
}

/**
 * Helper: Toggle disabled/loading state on a submit button
 */
function setButtonLoading(button, isLoading, loadingText) {
    if (!button) return;
    if (!button.dataset.originalHtml) {
        button.dataset.originalHtml = button.innerHTML;
    }
    button.disabled = isLoading;
    if (isLoading && loadingText) {
        button.innerHTML = `<span>${loadingText}</span>`;
    } else if (!isLoading && button.dataset.originalHtml) {
        button.innerHTML = button.dataset.originalHtml;
    }
}

/**
 * Helper: Translate common Supabase Auth error messages into Arabic
 */
function getFriendlyAuthError(error, fallbackMessage) {
    const raw = (error && error.message ? error.message : '').toLowerCase();
    if (!raw) return fallbackMessage;
    if (raw.includes('invalid login credentials')) {
        return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
    }
    if (raw.includes('email not confirmed')) {
        return 'يرجى تأكيد بريدك الإلكتروني أولاً قبل تسجيل الدخول.';
    }
    if (raw.includes('user already registered') || raw.includes('already exists')) {
        return 'هذا البريد الإلكتروني مسجل بالفعل.';
    }
    if (raw.includes('password should be at least')) {
        return 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.';
    }
    if (raw.includes('unable to validate email address') || raw.includes('invalid email')) {
        return 'يرجى إدخال بريد إلكتروني صحيح.';
    }
    return error.message || fallbackMessage;
}

/**
 * Load user profile from public.profiles and update UI display elements
 */
async function loadCurrentUserProfile(user, fallbackFullName = '') {
	if (!user) {
		currentProfile = null;
		return null;
	}

	const client = initSupabaseClient();
	if (!client) return null;

	try {
		const { data, error } = await client
			.from('profiles')
			.select('id, full_name, email, avatar_url, is_moderator, eco_points, rank_title, interests')
			.eq('id', user.id)
			.maybeSingle();

		if (error) {
			console.error('Error loading user profile:', error);
		}

		const resolvedName =
			(data && data.full_name && data.full_name.trim()) ||
			(fallbackFullName && fallbackFullName.trim()) ||
			(user.user_metadata && user.user_metadata.full_name && user.user_metadata.full_name.trim()) ||
			(user.email ? user.email.split('@')[0] : 'مستخدم');

		const resolvedEmail =
			(data && data.email && data.email.trim()) ||
			(user.email ? user.email.trim() : '');

		currentProfile = data
			? { ...data, full_name: resolvedName, email: resolvedEmail }
			: {
				  id: user.id,
				  full_name: resolvedName,
				  email: resolvedEmail,
				  is_moderator: false
			  };

		applyProfileToUI(currentProfile);
		return currentProfile;
	} catch (err) {
		console.error('Unexpected error fetching profile:', err);
		return null;
	}
}

function applyProfileToUI(profile) {
	const greetingTitle = document.querySelector('#view-home .greeting-title');
	const profileNameEl = document.querySelector('#view-account .profile-name');
	const profileIdEl = document.querySelector('#view-account .profile-id');

	if (!profile) {
		if (greetingTitle) {
			greetingTitle.textContent = 'أهلاً بك';
		}
		if (profileNameEl) {
			profileNameEl.textContent = 'مستخدم';
		}
		if (profileIdEl) {
			profileIdEl.textContent = 'عضوية نشطة: #EG-84291';
		}
		return;
	}

	if (greetingTitle && profile.full_name) {
		greetingTitle.textContent = `أهلاً بك، ${profile.full_name}`;
	}

	if (profileNameEl && profile.full_name) {
		profileNameEl.textContent = profile.full_name;
	}

	if (profileIdEl) {
		const emailToShow =
			(profile.email && profile.email.trim()) ||
			(currentSession && currentSession.user && currentSession.user.email) ||
			'';
		profileIdEl.textContent = emailToShow || 'عضوية نشطة: #EG-84291';
	}
}

/**
 * Initialize Supabase session check and listen for auth state changes
 */
async function initAuthSession() {
    const client = initSupabaseClient();
    if (!client) return;

    try {
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const queryParams = new URLSearchParams(window.location.search);
        if (hashParams.get('type') === 'recovery' || queryParams.get('type') === 'recovery') {
            isPasswordRecovery = true;
        }

        const { data, error } = await client.auth.getSession();
        if (error) {
            console.error('Error getting session:', error);
        }

        currentSession = data && data.session ? data.session : null;

        if (currentSession && currentSession.user) {
            if (isPasswordRecovery) {
                isAuthRouting = true;
                if (typeof window.switchView === 'function') {
                    window.switchView('view-reset-password');
                }
                isAuthRouting = false;
            } else {
                await loadCurrentUserProfile(currentSession.user);
                isAuthRouting = true;
                if (typeof window.switchView === 'function') {
                    window.switchView('view-home');
                }
                isAuthRouting = false;
            }
        } else {
            const activeView = document.querySelector('.app-view.active-view');
            const onAuthView =
                activeView &&
                (activeView.id === 'view-login' ||
                    activeView.id === 'view-signup' ||
                    activeView.id === 'view-forgot-password' ||
                    activeView.id === 'view-reset-password');
            isAuthRouting = true;
            if (!onAuthView && typeof window.switchView === 'function') {
                window.switchView('view-login');
            } else {
                const bottomNav = document.querySelector('.bottom-nav');
                if (bottomNav) bottomNav.style.display = 'none';
            }
            isAuthRouting = false;
        }

        client.auth.onAuthStateChange(async (event, session) => {
            currentSession = session || null;

            if (event === 'PASSWORD_RECOVERY') {
                isPasswordRecovery = true;
                isAuthRouting = true;
                if (typeof window.switchView === 'function') {
                    window.switchView('view-reset-password');
                }
                isAuthRouting = false;
                return;
            }

            if (currentSession && currentSession.user) {
                if (isPasswordRecovery) {
                    const activeViewNow = document.querySelector('.app-view.active-view');
                    if (!activeViewNow || activeViewNow.id !== 'view-reset-password') {
                        isAuthRouting = true;
                        if (typeof window.switchView === 'function') {
                            window.switchView('view-reset-password');
                        }
                        isAuthRouting = false;
                    }
                    return;
                }

                if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
                    await loadCurrentUserProfile(currentSession.user);
                }
                const activeViewNow = document.querySelector('.app-view.active-view');
                if (
                    activeViewNow &&
                    (activeViewNow.id === 'view-login' ||
                        activeViewNow.id === 'view-signup' ||
                        activeViewNow.id === 'view-forgot-password')
                ) {
                    isAuthRouting = true;
                    if (typeof window.switchView === 'function') {
                        window.switchView('view-home');
                    }
                    isAuthRouting = false;
                }
            } else if (event === 'SIGNED_OUT') {
                isPasswordRecovery = false;
                currentProfile = null;
                applyProfileToUI(null);
                resetAuthForms();

                const activeViewNow = document.querySelector('.app-view.active-view');
                if (!activeViewNow || activeViewNow.id !== 'view-login') {
                    isAuthRouting = true;
                    if (typeof window.switchView === 'function') {
                        window.switchView('view-login');
                    }
                    isAuthRouting = false;
                }
            }
        });
    } catch (err) {
        console.error('Auth session initialization failed:', err);
    }
}

/**
 * Safe sign out helper (can be called from the logout button or console)
 */
window.signOutUser = async function() {
    if (isSigningOut) return;
    isSigningOut = true;

    const logoutBtn = document.getElementById('btn-sign-out');
    setButtonLoading(logoutBtn, true, 'جارٍ تسجيل الخروج...');

    const client = initSupabaseClient();

    try {
        if (client) {
            const { error } = await client.auth.signOut();
            if (error) {
                console.error('Supabase signOut error:', error);
            }
        }
    } catch (err) {
        console.error('Unexpected sign out error:', err);
    } finally {
        // Always clear local auth/profile state, form inputs, and return to login view
        isPasswordRecovery = false;
        currentSession = null;
        currentProfile = null;
        applyProfileToUI(null);
        resetAuthForms();

        setButtonLoading(logoutBtn, false);
        isSigningOut = false;

        isAuthRouting = true;
        if (typeof window.switchView === 'function') {
            window.switchView('view-login');
        }
        isAuthRouting = false;
    }
};

/**
 * Bind #btn-sign-out click listener
 */
function initSignOutHandler() {
    const signOutBtn = document.getElementById('btn-sign-out');
    if (!signOutBtn) return;

    signOutBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        await window.signOutUser();
    });
}

/**
 * Screen 3: Report a Place View Handlers (#view-report)
 */
function initReportViewHandlers() {
    const reportView = document.getElementById('view-report');
    if (!reportView) return;

    const reportForm = document.getElementById('report-form');
    const photoInput = document.getElementById('report-photo-input');
    const dropzone = document.getElementById('report-upload-dropzone');
    const addPhotoBtn = document.getElementById('btn-report-add-photo');
    const slotAddBtn = document.getElementById('btn-report-slot-add');
    const thumbnailsStrip = document.getElementById('report-thumbnails-strip');
    const photoHint = document.getElementById('report-photo-hint');

    const mapContainer = document.getElementById('report-mini-map-container');
    const pickerBar = document.getElementById('report-map-picker-bar');
    const confirmMapBtn = document.getElementById('btn-report-map-confirm');
    const cancelMapBtn = document.getElementById('btn-report-map-cancel');

    const editLocationBtn = document.getElementById('btn-report-edit-location');
    const locTitleEl = document.getElementById('report-loc-title');
    const locSubEl = document.getElementById('report-loc-sub');

    const titleInput = document.getElementById('report-title');
    const descTextarea = document.getElementById('report-desc');
    const descCounter = document.getElementById('report-desc-counter');
    const feedbackEl = document.getElementById('report-feedback');
    const submitBtn = document.getElementById('btn-report-submit');

    const trackingList = document.getElementById('report-tracking-list');
    const activeBadge = document.getElementById('report-active-badge');

    const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
    const MAX_PHOTOS = 5;
    let activeReportCount = 1;
    let nextReportNumber = 4090;

    // Report mini-map state
    let reportMiniMap = null;
    let reportPinMarker = null;
    let reportAccuracyCircle = null;
    let isFetchingReportLocation = false;
    let hasAutoCenteredReportMap = false;
    let pendingCoords = null;
    let previousLocationSnapshot = null;

    function toArabicDigits(num) {
        return String(num).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
    }

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function ensureReportMiniMap() {
        const mapEl = document.getElementById('report-mini-map');
        if (!mapEl || typeof L === 'undefined') return null;

        if (!reportMiniMap) {
            const initialCoords = lastKnownUserCoords
                ? [lastKnownUserCoords.lat, lastKnownUserCoords.lng]
                : [29.9602, 31.2569];

            reportMiniMap = L.map(mapEl, {
                zoomControl: false,
                attributionControl: true,
                dragging: true,
                scrollWheelZoom: false
            }).setView(initialCoords, 15);

            L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
                maxZoom: 18,
                attribution: 'Tiles &copy; Esri'
            }).addTo(reportMiniMap);

            const pinIcon = L.divIcon({
                html: `
                    <div class="marker-pin-wrapper">
                        <div class="marker-bubble bubble-secondary">
                            <span class="material-symbols-outlined icon-sm" style="font-variation-settings: 'FILL' 1;">location_on</span>
                        </div>
                    </div>
                `,
                className: 'custom-leaflet-marker',
                iconSize: [36, 36],
                iconAnchor: [18, 34]
            });

            reportPinMarker = L.marker(initialCoords, {
                icon: pinIcon,
                interactive: false
            }).addTo(reportMiniMap);

            // Allow moving the pin manually by tapping/clicking on the map
            reportMiniMap.on('click', (e) => {
                const { lat, lng } = e.latlng;
                const title = `${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E`;
                const subtitle = 'تم تحديد الموقع يدوياً على الخريطة';
                pendingCoords = { lat, lng, accuracy: 0, title, subtitle };

                setReportMapPosition(lat, lng, 0, {
                    fly: false,
                    title,
                    subtitle
                });
            });
        }

        return reportMiniMap;
    }

    function setReportMapPosition(lat, lng, accuracy = 0, { fly = true, zoom = 15, title = '', subtitle = '' } = {}) {
        const map = ensureReportMiniMap();
        if (!map) return;

        const latLng = [lat, lng];
        if (reportPinMarker) {
            reportPinMarker.setLatLng(latLng);
        }

        if (typeof accuracy === 'number' && accuracy > 0 && accuracy <= 500) {
            if (!reportAccuracyCircle) {
                reportAccuracyCircle = L.circle(latLng, {
                    radius: accuracy,
                    color: '#1b6d24',
                    weight: 1,
                    opacity: 0.35,
                    fillColor: '#a0f399',
                    fillOpacity: 0.16,
                    interactive: false
                }).addTo(map);
            } else {
                reportAccuracyCircle.setLatLng(latLng);
                reportAccuracyCircle.setRadius(accuracy);
            }
        } else if (reportAccuracyCircle) {
            map.removeLayer(reportAccuracyCircle);
            reportAccuracyCircle = null;
        }

        if (fly) {
            map.flyTo(latLng, zoom, { duration: 0.8 });
        } else {
            map.setView(latLng, map.getZoom() || zoom);
        }

        if (title && locTitleEl) {
            locTitleEl.textContent = title;
        }
        if (subtitle && locSubEl) {
            locSubEl.textContent = subtitle;
        }
    }

    function locateForReport({ showErrorFeedback = true } = {}) {
        ensureReportMiniMap();

        if (!('geolocation' in navigator)) {
            if (showErrorFeedback) {
                setReportFeedback('متصفحك لا يدعم تحديد الموقع الجغرافي تلقائياً.');
            }
            return;
        }

        if (isFetchingReportLocation) return;
        isFetchingReportLocation = true;

        if (editLocationBtn) {
            editLocationBtn.disabled = true;
            editLocationBtn.textContent = 'جارٍ التحديد...';
        }

        navigator.geolocation.getCurrentPosition(
            (pos) => {
                isFetchingReportLocation = false;
                if (editLocationBtn) {
                    editLocationBtn.disabled = false;
                    editLocationBtn.textContent = 'تعديل على الخريطة';
                }

                const { latitude, longitude, accuracy } = pos.coords;
                const roundedAccuracy = Math.max(1, Math.round(accuracy || 5));
                const title = `${latitude.toFixed(4)}° N, ${longitude.toFixed(4)}° E`;
                const subtitle = `تم تحديث الموقع الحالي (دقة ${toArabicDigits(roundedAccuracy)} أمتار)`;

                lastKnownUserCoords = { lat: latitude, lng: longitude, accuracy };
                pendingCoords = { lat: latitude, lng: longitude, accuracy, title, subtitle };

                setReportMapPosition(latitude, longitude, accuracy, {
                    fly: true,
                    zoom: 15,
                    title,
                    subtitle
                });
            },
            (err) => {
                isFetchingReportLocation = false;
                if (editLocationBtn) {
                    editLocationBtn.disabled = false;
                    editLocationBtn.textContent = 'تعديل على الخريطة';
                }

                console.warn('Report view geolocation error:', err.message);

                if (lastKnownUserCoords) {
                    setReportMapPosition(lastKnownUserCoords.lat, lastKnownUserCoords.lng, lastKnownUserCoords.accuracy || 0, {
                        fly: true,
                        zoom: 15
                    });
                }

                if (showErrorFeedback) {
                    setReportFeedback('تعذر الحصول على إحداثيات GPS؛ تم الإبقاء على الموقع الحالي.');
                }
            },
            {
                enableHighAccuracy: true,
                timeout: 10000,
                maximumAge: 30000
            }
        );
    }

    function openFullscreenMapPicker() {
        const map = ensureReportMiniMap();
        if (!map || !mapContainer) return;

        const currentLatLng = reportPinMarker ? reportPinMarker.getLatLng() : map.getCenter();
        previousLocationSnapshot = {
            lat: currentLatLng.lat,
            lng: currentLatLng.lng,
            accuracy: reportAccuracyCircle ? reportAccuracyCircle.getRadius() : 0,
            title: locTitleEl ? locTitleEl.textContent : '',
            subtitle: locSubEl ? locSubEl.textContent : ''
        };
        pendingCoords = { ...previousLocationSnapshot };

        document.body.classList.add('report-map-fullscreen');
        mapContainer.classList.add('is-fullscreen');
        if (pickerBar) pickerBar.hidden = false;

        locateForReport({ showErrorFeedback: false });

        setTimeout(() => {
            map.invalidateSize();
        }, 150);
    }

    function closeFullscreenMapPicker({ commit }) {
        const map = ensureReportMiniMap();
        if (!mapContainer) return;

        if (!commit && previousLocationSnapshot) {
            setReportMapPosition(
                previousLocationSnapshot.lat,
                previousLocationSnapshot.lng,
                previousLocationSnapshot.accuracy,
                {
                    fly: false,
                    title: previousLocationSnapshot.title,
                    subtitle: previousLocationSnapshot.subtitle
                }
            );
        } else if (commit && pendingCoords) {
            lastKnownUserCoords = {
                lat: pendingCoords.lat,
                lng: pendingCoords.lng,
                accuracy: pendingCoords.accuracy || 0
            };
            if (pendingCoords.title && locTitleEl) {
                locTitleEl.textContent = pendingCoords.title;
            }
            if (pendingCoords.subtitle && locSubEl) {
                locSubEl.textContent = pendingCoords.subtitle;
            }
        }

        mapContainer.classList.remove('is-fullscreen');
        document.body.classList.remove('report-map-fullscreen');
        if (pickerBar) pickerBar.hidden = true;
        previousLocationSnapshot = null;
        pendingCoords = null;

        if (map) {
            setTimeout(() => {
                map.invalidateSize();
            }, 150);
        }
    }

    function refreshReportViewLayout() {
        const map = ensureReportMiniMap();
        if (map) {
            setTimeout(() => {
                map.invalidateSize();
                if (!hasAutoCenteredReportMap) {
                    hasAutoCenteredReportMap = true;
                    if (lastKnownUserCoords) {
                        setReportMapPosition(lastKnownUserCoords.lat, lastKnownUserCoords.lng, lastKnownUserCoords.accuracy || 0, {
                            fly: false,
                            zoom: 15,
                            title: `${lastKnownUserCoords.lat.toFixed(4)}° N, ${lastKnownUserCoords.lng.toFixed(4)}° E`,
                            subtitle: 'الموقع الحالي على الخريطة'
                        });
                    }
                    locateForReport({ showErrorFeedback: false });
                }
            }, 200);
        }
    }

    // Watch for #view-report becoming active via switchView or direct class changes
    const viewObserver = new MutationObserver(() => {
        if (reportView.classList.contains('active-view')) {
            refreshReportViewLayout();
        }
    });
    viewObserver.observe(reportView, { attributes: true, attributeFilter: ['class'] });

    window.addEventListener('resize', () => {
        if (reportView.classList.contains('active-view') && reportMiniMap) {
            reportMiniMap.invalidateSize();
        }
    });

    function setReportFeedback(message, variant = 'error') {
        if (!feedbackEl) return;
        feedbackEl.classList.remove('is-visible', 'is-error', 'is-success');
        if (!message) {
            feedbackEl.textContent = '';
            return;
        }
        feedbackEl.textContent = message;
        feedbackEl.classList.add('is-visible', variant === 'success' ? 'is-success' : 'is-error');
    }

    function updateDescCounter() {
        if (!descTextarea || !descCounter) return;
        const len = descTextarea.value.length;
        descCounter.textContent = `${toArabicDigits(len)} / ${toArabicDigits(300)}`;
    }

    function syncThumbnailsUI() {
        if (!thumbnailsStrip) return;
        const boxes = thumbnailsStrip.querySelectorAll('.thumb-preview-box');
        boxes.forEach((box, idx) => {
            let mainBadge = box.querySelector('.thumb-badge-main');
            if (idx === 0) {
                if (!mainBadge) {
                    mainBadge = document.createElement('div');
                    mainBadge.className = 'thumb-badge-main';
                    mainBadge.textContent = 'رئيسية';
                    box.appendChild(mainBadge);
                }
            } else if (mainBadge) {
                mainBadge.remove();
            }
        });

        if (photoHint) {
            photoHint.textContent = boxes.length > 0
                ? `تم إرفاق ${toArabicDigits(boxes.length)} صور`
                : 'مطلوب صورة واحدة كحد أدنى';
        }

        if (slotAddBtn) {
            slotAddBtn.style.display = boxes.length >= MAX_PHOTOS ? 'none' : '';
        }
    }

    function bindDeleteButton(btn) {
        if (!btn || btn.dataset.boundDelete) return;
        btn.dataset.boundDelete = 'true';
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const box = btn.closest('.thumb-preview-box');
            if (box) {
                const img = box.querySelector('img');
                if (img && img.dataset.objectUrl) {
                    URL.revokeObjectURL(img.dataset.objectUrl);
                }
                box.remove();
                syncThumbnailsUI();
                setReportFeedback('');
            }
        });
    }

    function appendThumbnailPreview(src, altText, objectUrl = '') {
        if (!thumbnailsStrip) return;
        const box = document.createElement('div');
        box.className = 'thumb-preview-box';

        const img = document.createElement('img');
        img.src = src;
        img.alt = altText || 'صورة معاينة';
        if (objectUrl) {
            img.dataset.objectUrl = objectUrl;
        }

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'thumb-delete-btn';
        delBtn.setAttribute('aria-label', 'حذف الصورة');
        delBtn.innerHTML = '<span class="material-symbols-outlined icon-sm">close</span>';
        bindDeleteButton(delBtn);

        box.appendChild(img);
        box.appendChild(delBtn);

        if (slotAddBtn && slotAddBtn.parentElement === thumbnailsStrip) {
            thumbnailsStrip.insertBefore(box, slotAddBtn);
        } else {
            thumbnailsStrip.appendChild(box);
        }

        syncThumbnailsUI();
    }

    function openPhotoPicker() {
        if (!photoInput) return;
        const currentCount = thumbnailsStrip ? thumbnailsStrip.querySelectorAll('.thumb-preview-box').length : 0;
        if (currentCount >= MAX_PHOTOS) {
            setReportFeedback(`الحد الأقصى للصور هو ${toArabicDigits(MAX_PHOTOS)} صور.`);
            return;
        }
        photoInput.click();
    }

    // Initialize empty state for thumbnails
    if (thumbnailsStrip) {
        thumbnailsStrip.querySelectorAll('.thumb-delete-btn').forEach(bindDeleteButton);
        syncThumbnailsUI();
    }

    if (dropzone) {
        dropzone.addEventListener('click', (e) => {
            if (e.target.closest('#btn-report-add-photo')) return;
            openPhotoPicker();
        });
        dropzone.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openPhotoPicker();
            }
        });
    }

    if (addPhotoBtn) {
        addPhotoBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            openPhotoPicker();
        });
    }

    if (slotAddBtn) {
        slotAddBtn.addEventListener('click', (e) => {
            e.preventDefault();
            openPhotoPicker();
        });
    }

    if (photoInput) {
        photoInput.addEventListener('change', () => {
            const files = Array.from(photoInput.files || []);
            photoInput.value = '';
            if (!files.length) return;

            setReportFeedback('');
            const currentCount = thumbnailsStrip ? thumbnailsStrip.querySelectorAll('.thumb-preview-box').length : 0;
            const availableSlots = Math.max(0, MAX_PHOTOS - currentCount);

            if (availableSlots === 0) {
                setReportFeedback(`الحد الأقصى للصور هو ${toArabicDigits(MAX_PHOTOS)} صور.`);
                return;
            }

            const filesToProcess = files.slice(0, availableSlots);
            filesToProcess.forEach((file) => {
                const isValidType = file.type === 'image/jpeg' || file.type === 'image/png';
                if (!isValidType) {
                    setReportFeedback('يرجى اختيار صور بصيغة JPG أو PNG فقط.');
                    return;
                }
                if (file.size > MAX_FILE_SIZE_BYTES) {
                    setReportFeedback('حجم الصورة يجب ألا يتجاوز 10 ميغابايت.');
                    return;
                }
                const url = URL.createObjectURL(file);
                appendThumbnailPreview(url, file.name, url);
            });
        });
    }

    // Location fullscreen picker handlers
    if (editLocationBtn) {
        editLocationBtn.addEventListener('click', () => {
            setReportFeedback('');
            openFullscreenMapPicker();
        });
    }

    if (confirmMapBtn) {
        confirmMapBtn.addEventListener('click', () => {
            closeFullscreenMapPicker({ commit: true });
        });
    }

    if (cancelMapBtn) {
        cancelMapBtn.addEventListener('click', () => {
            closeFullscreenMapPicker({ commit: false });
        });
    }

    // Description character counter
    if (descTextarea) {
        descTextarea.addEventListener('input', () => {
            updateDescCounter();
            setReportFeedback('');
        });
        updateDescCounter();
    }

    if (titleInput) {
        titleInput.addEventListener('input', () => setReportFeedback(''));
    }

    // Submit report and append to "بلاغاتي السابقة"
    if (reportForm) {
        reportForm.addEventListener('submit', (e) => {
            e.preventDefault();
            setReportFeedback('');

            const photoCount = thumbnailsStrip ? thumbnailsStrip.querySelectorAll('.thumb-preview-box').length : 0;
            const titleVal = titleInput ? titleInput.value.trim() : '';
            const descVal = descTextarea ? descTextarea.value.trim() : '';
            const locationText = locTitleEl ? locTitleEl.textContent.trim() : 'وادي دجلة, المعادي';

            if (photoCount < 1) {
                setReportFeedback('يرجى إرفاق صورة واحدة على الأقل لتوثيق الموقع.');
                return;
            }
            if (!titleVal) {
                setReportFeedback('يرجى إدخال عنوان واضح للبلاغ.');
                if (titleInput) titleInput.focus();
                return;
            }
            if (!descVal) {
                setReportFeedback('يرجى كتابة وصف دقيق للمشكلة قبل الإرسال.');
                if (descTextarea) descTextarea.focus();
                return;
            }

            setButtonLoading(submitBtn, true, 'جارٍ إرسال البلاغ...');

            const reportCode = `#GRN-${nextReportNumber++}`;
            const noteSummary = `${escapeHtml(locationText)}: ${escapeHtml(descVal)}`;

            if (trackingList) {
                const newItem = document.createElement('div');
                newItem.className = 'tracking-item-card';
                newItem.innerHTML = `
                    <div class="tracking-item-top">
                        <div>
                            <span class="tracking-id">بلاغ رقم ${escapeHtml(reportCode)}</span>
                            <h3 class="tracking-title">${escapeHtml(titleVal)}</h3>
                        </div>
                        <span class="status-pill-progress">تم الإرسال</span>
                    </div>
                    <div class="timeline-container">
                        <div class="timeline-line-bg"></div>
                        <div class="timeline-line-active is-submitted"></div>
                        <div class="timeline-step active">
                            <div class="step-dot active-dot"><span class="inner-dot"></span></div>
                            <span class="timeline-label active-label">تم الإرسال</span>
                        </div>
                        <div class="timeline-step">
                            <div class="step-dot"><span class="material-symbols-outlined icon-sm">pending</span></div>
                            <span class="timeline-label">قيد المراجعة</span>
                        </div>
                        <div class="timeline-step">
                            <div class="step-dot"><span class="material-symbols-outlined icon-sm">pending</span></div>
                            <span class="timeline-label">قيد العمل</span>
                        </div>
                        <div class="timeline-step">
                            <div class="step-dot"><span class="material-symbols-outlined icon-sm">pending</span></div>
                            <span class="timeline-label">مكتمل</span>
                        </div>
                    </div>
                    <div class="timeline-note">
                        <span class="material-symbols-outlined text-secondary icon-sm">verified</span>
                        <span>${noteSummary}</span>
                    </div>
                `;
                trackingList.prepend(newItem);
            }

            activeReportCount += 1;
            if (activeBadge) {
                activeBadge.textContent = `بلاغ نشط (${toArabicDigits(activeReportCount)})`;
            }

            if (titleInput) titleInput.value = '';
            if (descTextarea) descTextarea.value = '';
            updateDescCounter();

            setButtonLoading(submitBtn, false);
            setReportFeedback(`تم إرسال البلاغ بنجاح برقم ${reportCode} وإضافته إلى بلاغاتك السابقة.`, 'success');
        });
    }
}
/**
 * Single-Page Application (SPA) View Switcher
 */
function initViewSwitching() {
    const navItems = document.querySelectorAll('.bottom-nav .nav-item[data-target]');
    const views = document.querySelectorAll('.app-view');
    const bottomNav = document.querySelector('.bottom-nav');
    const backToHomeBtn = document.getElementById('btn-map-back');
    const reportBackBtn = document.getElementById('btn-report-back');
    const communityBackBtn = document.getElementById('btn-community-back');
    const accountBackBtn = document.getElementById('btn-account-back');
    const openAccountBtn = document.getElementById('btn-open-account');
    const blogBackBtn = document.getElementById('btn-blog-back');
    const loginBackBtn = document.getElementById('btn-login-back');
    const initiativesBackBtn = document.getElementById('btn-initiatives-back');
    const ideaBackBtn = document.getElementById('btn-idea-back');

    // Function to switch view by target ID
    window.switchView = function(targetViewId) {
        // Prevent unauthenticated users from entering protected views via inline onclick handlers
        const isAuthTarget =
            targetViewId === 'view-login' ||
            targetViewId === 'view-signup' ||
            targetViewId === 'view-forgot-password' ||
            targetViewId === 'view-reset-password';

        if (!isAuthTarget && !isAuthRouting && supabaseClient && !currentSession) {
            targetViewId = 'view-login';
        }

        if (targetViewId === 'view-forgot-password' && typeof window.resetForgotPasswordView === 'function') {
            window.resetForgotPasswordView();
        }

        views.forEach(view => {
            if (view.id === targetViewId) {
                view.classList.add('active-view');
            } else {
                view.classList.remove('active-view');
            }
        });

        // Hide bottom nav on auth screens, show on others
        if (bottomNav) {
            if (
                targetViewId === 'view-login' ||
                targetViewId === 'view-signup' ||
                targetViewId === 'view-forgot-password' ||
                targetViewId === 'view-reset-password'
            ) {
                bottomNav.style.display = 'none';
            } else {
                bottomNav.style.display = 'flex';
            }
        }

        // Update Bottom Nav state
        navItems.forEach(item => {
            if (item.getAttribute('data-target') === targetViewId) {
                item.classList.add('active');
                if (!item.querySelector('.nav-indicator')) {
                    const indicator = document.createElement('span');
                    indicator.className = 'nav-indicator';
                    item.appendChild(indicator);
                }
            } else {
                item.classList.remove('active');
                const indicator = item.querySelector('.nav-indicator');
                if (indicator) indicator.remove();
            }
        });

        // Refresh profile data when opening Account view
        if (targetViewId === 'view-account' && currentSession && currentSession.user) {
            loadCurrentUserProfile(currentSession.user);
        }

        // Re-render Leaflet Map size & check/center user location when switching to map view
        if (targetViewId === 'view-map' && mapInstance) {
            setTimeout(() => {
                mapInstance.invalidateSize();
                requestUserLocation({ forceFly: true, highAccuracy: true, zoom: 15 });
            }, 200);
        }
    };

    // Nav Items click events
    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const targetId = item.getAttribute('data-target');
            if (targetId) switchView(targetId);
        });
    });

    // Back to Home Button in Map Header
    if (backToHomeBtn) {
        backToHomeBtn.addEventListener('click', (e) => {
            e.preventDefault();
            switchView('view-home');
        });
    }

    // Back to Home Button in Report Header
    if (reportBackBtn) {
        reportBackBtn.addEventListener('click', (e) => {
            e.preventDefault();
            switchView('view-home');
        });
    }

    if (communityBackBtn) {
        communityBackBtn.addEventListener('click', (e) => {
            e.preventDefault();
            switchView('view-home');
        });
    }

    if (accountBackBtn) {
        accountBackBtn.addEventListener('click', (e) => {
            e.preventDefault();
            switchView('view-home');
        });
    }
    if (openAccountBtn) {
        openAccountBtn.addEventListener('click', (e) => {
            e.preventDefault();
            switchView('view-account');
        });
    }
    if (blogBackBtn) {
        blogBackBtn.addEventListener('click', (e) => {
            e.preventDefault();
            switchView('view-home');
        });
    }
    if (loginBackBtn) {
        loginBackBtn.addEventListener('click', (e) => {
            e.preventDefault();
            switchView('view-home');
        });
    }

    // Back Button for Initiatives List Screen
    if (initiativesBackBtn) {
        initiativesBackBtn.addEventListener('click', (e) => {
            e.preventDefault();
            switchView('view-home');
        });
    }

    // Back Button for Add Idea Screen
    if (ideaBackBtn) {
        ideaBackBtn.addEventListener('click', (e) => {
            e.preventDefault();
            switchView('view-home');
        });
    }

    // Link Home Screen "إبلاغ عن مكان" card to Report View
    const reportActionCard = document.querySelector('.quick-actions-grid .action-card');
    if (reportActionCard) {
        reportActionCard.addEventListener('click', (e) => {
            e.preventDefault();
            if (typeof window.switchView === 'function') {
                window.switchView('view-report');
            }
        });
    }

    // Link Home Screen "انضم لمبادرة" card to Initiatives List View
    const actionCards = document.querySelectorAll('.quick-actions-grid .action-card');
    if (actionCards.length > 1) {
        actionCards[1].addEventListener('click', (e) => {
            e.preventDefault();
            if (typeof window.switchView === 'function') {
                window.switchView('view-initiatives');
            }
        });
    }

    // Link Home Screen "اقترح فكرة" card to Add Idea View
    if (actionCards.length > 2) {
        actionCards[2].addEventListener('click', (e) => {
            e.preventDefault();
            if (typeof window.switchView === 'function') {
                window.switchView('view-add-idea');
            }
        });
    }

    // Link Home Screen "عرض الكل" button to Initiatives List View
    const viewAllInitiativesBtn = document.querySelector('#view-home .section-block .section-link');
    if (viewAllInitiativesBtn) {
        viewAllInitiativesBtn.addEventListener('click', (e) => {
            e.preventDefault();
            if (typeof window.switchView === 'function') {
                window.switchView('view-initiatives');
            }
        });
    }

    // Link Community Screen "أضف فكرة" / action buttons to Add Idea View
    const communityAddIdeaBtn = document.querySelector('#view-community .motivation-banner button, #view-community .btn-add-idea');
    if (communityAddIdeaBtn) {
        communityAddIdeaBtn.addEventListener('click', (e) => {
            e.preventDefault();
            if (typeof window.switchView === 'function') {
                window.switchView('view-add-idea');
            }
        });
    }
}

/**
 * Login Form and Password Visibility Handlers
 */
function initLoginHandlers() {
    // Password visibility toggle
    const toggleBtn = document.getElementById('toggle-password');
    const passwordField = document.getElementById('password-field');
    const eyeIcon = document.getElementById('eye-icon');

    if (toggleBtn && passwordField && eyeIcon) {
        toggleBtn.addEventListener('click', () => {
            const isPassword = passwordField.type === 'password';
            passwordField.type = isPassword ? 'text' : 'password';
            eyeIcon.textContent = isPassword ? 'visibility_off' : 'visibility';
            toggleBtn.setAttribute('aria-label', isPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
        });
    }

    // Handle Login Submit via Supabase Auth
    const loginForm = document.getElementById('login-form') || document.querySelector('#view-login form');
    const emailInput = document.getElementById('login-email') || document.querySelector('#view-login input[type="email"], #view-login input[type="text"]');
    const submitBtn = document.getElementById('btn-login-submit') || (loginForm ? loginForm.querySelector('button[type="submit"]') : null);

    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            setAuthFeedback('login-feedback', '');

            const email = emailInput ? emailInput.value.trim() : '';
            const password = passwordField ? passwordField.value : '';

            if (!email || !password) {
                setAuthFeedback('login-feedback', 'يرجى إدخال البريد الإلكتروني وكلمة المرور.');
                return;
            }

            const client = initSupabaseClient();
            if (!client) {
                setAuthFeedback('login-feedback', 'إعدادات Supabase غير مكتملة بعد.');
                return;
            }

            setButtonLoading(submitBtn, true, 'جارٍ تسجيل الدخول...');

            try {
                const { data, error } = await client.auth.signInWithPassword({
                    email,
                    password
                });

                if (error) {
                    setAuthFeedback('login-feedback', getFriendlyAuthError(error, 'تعذر تسجيل الدخول.'));
                    return;
                }

                currentSession = data.session || null;
                if (data.user) {
                    await loadCurrentUserProfile(data.user);
                }

                isAuthRouting = true;
                if (typeof window.switchView === 'function') {
                    window.switchView('view-home');
                }
                isAuthRouting = false;
            } catch (err) {
                console.error('Login error:', err);
                setAuthFeedback('login-feedback', 'حدث خطأ أثناء الاتصال بالخادم.');
            } finally {
                setButtonLoading(submitBtn, false);
            }
        });
    }

    // Link from Login view -> Forgot Password view
    const linkToForgotPassword = document.querySelector('#view-login .auth-forgot-link');
    if (linkToForgotPassword) {
        linkToForgotPassword.addEventListener('click', (e) => {
            e.preventDefault();
            setAuthFeedback('login-feedback', '');
            const forgotEmail = document.getElementById('forgot-email');
            if (emailInput && forgotEmail && emailInput.value.trim()) {
                forgotEmail.value = emailInput.value.trim();
            }
            isAuthRouting = true;
            if (typeof window.switchView === 'function') {
                window.switchView('view-forgot-password');
            }
            isAuthRouting = false;
        });
    }

    // Link from Login view -> Sign Up view
    const linkToSignUp = document.querySelector('.login-signup-link');
    if (linkToSignUp) {
        linkToSignUp.addEventListener('click', (e) => {
            e.preventDefault();
            setAuthFeedback('login-feedback', '');
            isAuthRouting = true;
            if (typeof window.switchView === 'function') {
                window.switchView('view-signup');
            }
            isAuthRouting = false;
        });
    }
}

/**
 * Sign Up Form, Routing, and Password Visibility Handlers
 */
function initSignUpHandlers() {
    // Link from Sign Up view -> Login view
    const linkToLogin = document.getElementById('link-to-login');
    if (linkToLogin) {
        linkToLogin.addEventListener('click', (e) => {
            e.preventDefault();
            setAuthFeedback('signup-feedback', '');
            isAuthRouting = true;
            if (typeof window.switchView === 'function') {
                window.switchView('view-login');
            }
            isAuthRouting = false;
        });
    }

    // Sign Up password visibility toggle
    const toggleSignupBtn = document.getElementById('toggle-signup-password');
    const signupPasswordField = document.getElementById('signup-password-field');
    const signupEyeIcon = document.getElementById('signup-eye-icon');

    if (toggleSignupBtn && signupPasswordField && signupEyeIcon) {
        toggleSignupBtn.addEventListener('click', () => {
            const isPassword = signupPasswordField.type === 'password';
            signupPasswordField.type = isPassword ? 'text' : 'password';
            signupEyeIcon.textContent = isPassword ? 'visibility_off' : 'visibility';
            toggleSignupBtn.setAttribute('aria-label', isPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
        });
    }

    const fullNameInput = document.getElementById('fullName');
    const emailInput = document.getElementById('contactInfo');
    const signupSubmitBtn = document.getElementById('btn-signup-submit');
    const signupForm = document.getElementById('signup-form') || document.querySelector('#view-signup form');
    let isSigningUp = false;

    async function performSignUp(e) {
        if (e) e.preventDefault();
        if (isSigningUp) return;

        setAuthFeedback('signup-feedback', '');

        const fullName = fullNameInput ? fullNameInput.value.trim() : '';
        const email = emailInput ? emailInput.value.trim() : '';
        const password = signupPasswordField ? signupPasswordField.value : '';

        if (!fullName) {
            setAuthFeedback('signup-feedback', 'يرجى إدخال الاسم الكامل.');
            return;
        }
        if (!email) {
            setAuthFeedback('signup-feedback', 'يرجى إدخال البريد الإلكتروني.');
            return;
        }
        if (!password || password.length < 6) {
            setAuthFeedback('signup-feedback', 'يرجى إدخال كلمة مرور لا تقل عن 6 أحرف.');
            return;
        }

        const client = initSupabaseClient();
        if (!client) {
            setAuthFeedback('signup-feedback', 'إعدادات Supabase غير مكتملة بعد.');
            return;
        }

        isSigningUp = true;
        setButtonLoading(signupSubmitBtn, true, 'جارٍ إنشاء الحساب...');

        try {
            const { data, error } = await client.auth.signUp({
                email,
                password,
                options: {
                    data: {
                        full_name: fullName
                    }
                }
            });

            if (error) {
                setAuthFeedback('signup-feedback', getFriendlyAuthError(error, 'تعذر إنشاء الحساب.'));
                return;
            }

            // If email confirmation is disabled, Supabase returns an active session right away
            if (data && data.session && data.user) {
                currentSession = data.session;
                await loadCurrentUserProfile(data.user, fullName);
                isAuthRouting = true;
                if (typeof window.switchView === 'function') {
                    window.switchView('view-home');
                }
                isAuthRouting = false;
            } else {
                setAuthFeedback(
                    'signup-feedback',
                    'تم إنشاء الحساب بنجاح! يرجى تأكيد بريدك الإلكتروني ثم تسجيل الدخول.',
                    'success'
                );
            }
        } catch (err) {
            console.error('Sign up error:', err);
            setAuthFeedback('signup-feedback', 'حدث خطأ أثناء إنشاء الحساب.');
        } finally {
            isSigningUp = false;
            setButtonLoading(signupSubmitBtn, false);
        }
    }

    if (signupSubmitBtn) {
        signupSubmitBtn.addEventListener('click', performSignUp);
    }

    if (signupForm) {
        signupForm.addEventListener('submit', performSignUp);
    }
}

/**
 * Forgot Password & Reset Password Handlers
 */
function initPasswordResetHandlers() {
    const forgotForm = document.getElementById('forgot-password-form');
    const forgotEmailInput = document.getElementById('forgot-email');
    const sendResetBtn = document.getElementById('btn-send-reset-email');
    const forgotFormCard = document.getElementById('forgot-password-form-card');
    const forgotConfirmCard = document.getElementById('forgot-password-confirmation');
    const forgotSentEmailEl = document.getElementById('forgot-sent-email');
    const resendBtn = document.getElementById('btn-resend-reset-email');
    const backToLoginFromConfirmBtn = document.getElementById('btn-back-to-login-from-confirm');
    const linkForgotToLogin = document.getElementById('link-forgot-to-login');

    const resetForm = document.getElementById('reset-password-form');
    const newPasswordInput = document.getElementById('new-password-field');
    const confirmPasswordInput = document.getElementById('confirm-password-field');
    const saveNewPasswordBtn = document.getElementById('btn-save-new-password');
    const linkResetToLogin = document.getElementById('link-reset-to-login');

    const toggleNewBtn = document.getElementById('toggle-new-password');
    const newEyeIcon = document.getElementById('new-password-eye-icon');
    const toggleConfirmBtn = document.getElementById('toggle-confirm-password');
    const confirmEyeIcon = document.getElementById('confirm-password-eye-icon');

    let lastRequestedEmail = '';
    let isSendingReset = false;
    let isUpdatingPassword = false;

    function bindPasswordToggle(btn, input, icon, showLabel) {
        if (!btn || !input || !icon) return;
        btn.addEventListener('click', () => {
            const isPassword = input.type === 'password';
            input.type = isPassword ? 'text' : 'password';
            icon.textContent = isPassword ? 'visibility_off' : 'visibility';
            btn.setAttribute('aria-label', isPassword ? 'إخفاء كلمة المرور' : showLabel);
        });
    }

    bindPasswordToggle(toggleNewBtn, newPasswordInput, newEyeIcon, 'إظهار كلمة المرور');
    bindPasswordToggle(toggleConfirmBtn, confirmPasswordInput, confirmEyeIcon, 'إظهار تأكيد كلمة المرور');

    window.resetForgotPasswordView = function() {
        if (forgotFormCard) forgotFormCard.style.display = '';
        if (forgotConfirmCard) forgotConfirmCard.style.display = 'none';
        setAuthFeedback('forgot-feedback', '');
        setAuthFeedback('forgot-confirm-feedback', '');
    };

    function goToLoginView() {
        isPasswordRecovery = false;
        setAuthFeedback('forgot-feedback', '');
        setAuthFeedback('forgot-confirm-feedback', '');
        setAuthFeedback('reset-password-feedback', '');
        isAuthRouting = true;
        if (typeof window.switchView === 'function') {
            window.switchView('view-login');
        }
        isAuthRouting = false;
    }

    async function sendResetLink(email, triggerBtn, feedbackId, showConfirmationOnSuccess) {
        if (isSendingReset) return;
        setAuthFeedback(feedbackId, '');

        const trimmedEmail = (email || '').trim();
        if (!trimmedEmail) {
            setAuthFeedback(feedbackId, 'يرجى إدخال البريد الإلكتروني.');
            return;
        }

        const client = initSupabaseClient();
        if (!client) {
            setAuthFeedback(feedbackId, 'إعدادات Supabase غير مكتملة بعد.');
            return;
        }

        isSendingReset = true;
        setButtonLoading(triggerBtn, true, 'جارٍ الإرسال...');

        try {
            const redirectTo = new URL('./', window.location.href).href;
            const { error } = await client.auth.resetPasswordForEmail(trimmedEmail, {
                redirectTo
            });

            if (error) {
                setAuthFeedback(feedbackId, getFriendlyAuthError(error, 'تعذر إرسال رابط الاستعادة.'));
                return;
            }

            lastRequestedEmail = trimmedEmail;

            if (showConfirmationOnSuccess) {
                if (forgotSentEmailEl) forgotSentEmailEl.textContent = trimmedEmail;
                if (forgotFormCard) forgotFormCard.style.display = 'none';
                if (forgotConfirmCard) forgotConfirmCard.style.display = 'flex';
            } else {
                setAuthFeedback(feedbackId, 'تمت إعادة إرسال الرابط إلى بريدك الإلكتروني.', 'success');
            }
        } catch (err) {
            console.error('Reset password email error:', err);
            setAuthFeedback(feedbackId, 'حدث خطأ أثناء إرسال رابط الاستعادة.');
        } finally {
            isSendingReset = false;
            setButtonLoading(triggerBtn, false);
        }
    }

    if (forgotForm) {
        forgotForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = forgotEmailInput ? forgotEmailInput.value : '';
            await sendResetLink(email, sendResetBtn, 'forgot-feedback', true);
        });
    }

    if (resendBtn) {
        resendBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            const email = lastRequestedEmail || (forgotEmailInput ? forgotEmailInput.value : '');
            await sendResetLink(email, resendBtn, 'forgot-confirm-feedback', false);
        });
    }

    if (backToLoginFromConfirmBtn) {
        backToLoginFromConfirmBtn.addEventListener('click', (e) => {
            e.preventDefault();
            goToLoginView();
        });
    }

    if (linkForgotToLogin) {
        linkForgotToLogin.addEventListener('click', (e) => {
            e.preventDefault();
            goToLoginView();
        });
    }

    if (linkResetToLogin) {
        linkResetToLogin.addEventListener('click', (e) => {
            e.preventDefault();
            goToLoginView();
        });
    }

    if (resetForm) {
        resetForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (isUpdatingPassword) return;
            setAuthFeedback('reset-password-feedback', '');

            const newPassword = newPasswordInput ? newPasswordInput.value : '';
            const confirmPassword = confirmPasswordInput ? confirmPasswordInput.value : '';

            if (!newPassword || newPassword.length < 6) {
                setAuthFeedback('reset-password-feedback', 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.');
                return;
            }

            if (newPassword !== confirmPassword) {
                setAuthFeedback('reset-password-feedback', 'كلمتا المرور غير متطابقتين.');
                return;
            }

            const client = initSupabaseClient();
            if (!client) {
                setAuthFeedback('reset-password-feedback', 'إعدادات Supabase غير مكتملة بعد.');
                return;
            }

            isUpdatingPassword = true;
            setButtonLoading(saveNewPasswordBtn, true, 'جارٍ الحفظ...');

            try {
                const { data, error } = await client.auth.updateUser({
                    password: newPassword
                });

                if (error) {
                    setAuthFeedback('reset-password-feedback', getFriendlyAuthError(error, 'تعذر تحديث كلمة المرور.'));
                    return;
                }

                isPasswordRecovery = false;
                if (newPasswordInput) {
                    newPasswordInput.value = '';
                    newPasswordInput.type = 'password';
                }
                if (confirmPasswordInput) {
                    confirmPasswordInput.value = '';
                    confirmPasswordInput.type = 'password';
                }
                if (newEyeIcon) newEyeIcon.textContent = 'visibility';
                if (confirmEyeIcon) confirmEyeIcon.textContent = 'visibility';
                if (toggleNewBtn) toggleNewBtn.setAttribute('aria-label', 'إظهار كلمة المرور');
                if (toggleConfirmBtn) toggleConfirmBtn.setAttribute('aria-label', 'إظهار تأكيد كلمة المرور');

                const updatedUser = (data && data.user) || (currentSession && currentSession.user);
                if (updatedUser) {
                    await loadCurrentUserProfile(updatedUser);
                }

                isAuthRouting = true;
                if (typeof window.switchView === 'function') {
                    window.switchView('view-home');
                }
                isAuthRouting = false;
            } catch (err) {
                console.error('Update password error:', err);
                setAuthFeedback('reset-password-feedback', 'حدث خطأ أثناء حفظ كلمة المرور الجديدة.');
            } finally {
                isUpdatingPassword = false;
                setButtonLoading(saveNewPasswordBtn, false);
            }
        });
    }
}

async function handleGoogleAuth(buttonEl, feedbackId) {
	if (!buttonEl) return;
	setAuthFeedback(feedbackId, '');

	const client = initSupabaseClient();
	if (!client) {
		setAuthFeedback(feedbackId, 'إعدادات Supabase غير مكتملة بعد.');
		return;
	}

	// Uses current directory URL (works cleanly for local servers and GitHub Pages subpaths)
	const redirectTo = new URL('./', window.location.href).href;

	setButtonLoading(buttonEl, true, 'جارٍ التحويل إلى Google...');

	try {
		const { error } = await client.auth.signInWithOAuth({
			provider: 'google',
			options: {
				redirectTo
			}
		});

		if (error) {
			setAuthFeedback(feedbackId, getFriendlyAuthError(error, 'تعذر تسجيل الدخول عبر Google.'));
			setButtonLoading(buttonEl, false);
		}
		// On success, the browser navigates away to Google OAuth; no need to re-enable immediately.
	} catch (err) {
		console.error('Google OAuth error:', err);
		setAuthFeedback(feedbackId, 'حدث خطأ أثناء بدء تسجيل الدخول عبر Google.');
		setButtonLoading(buttonEl, false);
	}
}

function initGoogleAuthHandlers() {
	const googleLoginBtn = document.getElementById('btn-google-login');
	const googleSignupBtn = document.getElementById('btn-google-signup');

	if (googleLoginBtn) {
		googleLoginBtn.addEventListener('click', (e) => {
			e.preventDefault();
			handleGoogleAuth(googleLoginBtn, 'login-feedback');
		});
	}

	if (googleSignupBtn) {
		googleSignupBtn.addEventListener('click', (e) => {
			e.preventDefault();
			handleGoogleAuth(googleSignupBtn, 'signup-feedback');
		});
	}
}

/**
 * Register Service Worker for PWA Offline Support
 */
function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('./service-worker.js')
                .then((registration) => {
                    console.log('ServiceWorker registration successful with scope: ', registration.scope);
                })
                .catch((error) => {
                    console.error('ServiceWorker registration failed: ', error);
                });
        });
    }
}

/**
 * Initialize Interactive Leaflet Map
 */
function initLeafletMap() {
    // Maadi, Cairo Coordinates
    const maadiLat = 29.9602;
    const maadiLng = 31.2569;

    // Initialize map
    mapInstance = L.map('leaflet-map-canvas', {
        zoomControl: false,
        attributionControl: true
    }).setView([maadiLat, maadiLng], 14);

    // Esri Topo Map Layer
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 18,
        attribution: 'Tiles &copy; Esri'
    }).addTo(mapInstance);

    // Custom Markers Data
    const locations = [
        {
            title: "حديقة الحي السابع - المعادي",
            lat: 29.9602,
            lng: 31.2569,
            type: "tertiary",
            label: "قيد التطوير",
            icon: "energy_savings_leaf"
        },
        {
            title: "ممشى دجلة الأخضر",
            lat: 29.9680,
            lng: 31.2650,
            type: "secondary",
            label: "ممشى دجلة الأخضر",
            icon: "park"
        },
        {
            title: "أشجار جافة - شارع 9",
            lat: 29.9540,
            lng: 31.2500,
            type: "error",
            label: "أشجار جافة",
            icon: "warning"
        }
    ];

    // Add Custom Markers to Map
    locations.forEach(loc => {
        const markerHtml = `
            <div class="marker-pin-wrapper">
                <div class="marker-label label-${loc.type}">${loc.label}</div>
                <div class="marker-bubble bubble-${loc.type}">
                    <span class="material-symbols-outlined icon-sm">${loc.icon}</span>
                </div>
            </div>
        `;

        const customIcon = L.divIcon({
            html: markerHtml,
            className: 'custom-leaflet-marker',
            iconSize: [80, 50],
            iconAnchor: [40, 45]
        });

        L.marker([loc.lat, loc.lng], { icon: customIcon }).addTo(mapInstance);
    });

    // Wire Up Map Controls
    const zoomInBtn = document.getElementById('btn-zoom-in');
    const zoomOutBtn = document.getElementById('btn-zoom-out');
    const recenterBtn = document.getElementById('btn-recenter');

    if (zoomInBtn) zoomInBtn.addEventListener('click', () => mapInstance.zoomIn());
    if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => mapInstance.zoomOut());
if (recenterBtn) {
        recenterBtn.addEventListener('click', () => {
            requestUserLocation({ forceFly: true, highAccuracy: true, zoom: 15 });
        });
    }
}
