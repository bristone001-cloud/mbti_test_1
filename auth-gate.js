(function () {
  "use strict";

  var FB_VERSION = "10.14.1";
  var SKIP_KEY = "mbti_skip_auth";
  var GUEST_NAME_KEY = "mbti_guest_name";

  function el(id) {
    return document.getElementById(id);
  }

  function isSkipAuthMode() {
    return sessionStorage.getItem(SKIP_KEY) === "1";
  }

  function getGuestDisplayName() {
    try {
      return (sessionStorage.getItem(GUEST_NAME_KEY) || "").trim();
    } catch (e) {
      return "";
    }
  }

  function showOnly(activeId) {
    ["screen-loading", "screen-auth", "screen-guest", "screen-pending", "app-shell"].forEach(function (id) {
      var node = el(id);
      if (!node) return;
      node.classList.toggle("active", id === activeId);
    });
  }

  function setDemoUi(on) {
    var welcome = el("guest-welcome");
    var logoutBtn = el("btn-logout");
    if (logoutBtn) logoutBtn.textContent = on ? "로그인 화면으로" : "로그아웃";
    if (welcome) {
      if (on) {
        var name = getGuestDisplayName();
        welcome.hidden = false;
        welcome.textContent = name
          ? name + "님, 환영해요! 오늘의 성향 탐색을 시작해 볼까요?"
          : "환영해요! 오늘의 성향 탐색을 시작해 볼까요?";
      } else {
        welcome.hidden = true;
        welcome.textContent = "";
      }
    }
  }

  /** 로그인 없이 → 이름 입력 화면으로 */
  function openGuestNameScreen() {
    showOnly("screen-guest");
    var input = el("guest-display-name");
    if (input) {
      input.value = getGuestDisplayName() || "";
      setTimeout(function () {
        input.focus();
      }, 100);
    }
  }

  /** 이름 저장 후 검사 화면 */
  function completeGuestEntry(displayName) {
    var name = (displayName || "").trim().slice(0, 20);
    if (!name) return;
    try {
      sessionStorage.setItem(GUEST_NAME_KEY, name);
      sessionStorage.setItem(SKIP_KEY, "1");
    } catch (e) {
      return;
    }
    setDemoUi(true);
    showOnly("app-shell");
    el("loading-text").textContent = "불러오는 중…";
  }

  function exitSkipAuthMode() {
    try {
      sessionStorage.removeItem(SKIP_KEY);
      sessionStorage.removeItem(GUEST_NAME_KEY);
    } catch (e) {}
    location.reload();
  }

  function isConfigReady(cfg) {
    if (!cfg || !cfg.apiKey) return false;
    if (String(cfg.apiKey).indexOf("여기에") !== -1) return false;
    if (String(cfg.projectId || "").indexOf("여기에") !== -1) return false;
    return true;
  }

  function authErrorMessage(code) {
    var map = {
      "auth/email-already-in-use": "이미 사용 중인 이메일입니다.",
      "auth/invalid-email": "이메일 형식이 올바르지 않습니다.",
      "auth/weak-password": "비밀번호는 6자 이상으로 설정하세요.",
      "auth/user-disabled": "비활성화된 계정입니다. 관리자에게 문의하세요.",
      "auth/user-not-found": "등록되지 않은 이메일이거나 비밀번호가 틀렸습니다.",
      "auth/wrong-password": "비밀번호가 올바르지 않습니다.",
      "auth/invalid-credential": "이메일 또는 비밀번호를 확인해 주세요.",
      "auth/too-many-requests": "시도가 너무 많습니다. 잠시 후 다시 시도하세요.",
    };
    return map[code] || "오류가 발생했습니다. (" + (code || "unknown") + ")";
  }

  function setAuthMessage(text, isError) {
    var box = el("auth-message");
    if (!box) return;
    box.textContent = text || "";
    box.classList.toggle("is-error", !!isError);
    box.hidden = !text;
  }

  var pendingUnsub = null;

  function clearPendingListener() {
    if (typeof pendingUnsub === "function") {
      pendingUnsub();
      pendingUnsub = null;
    }
  }

  function startPendingListener(db, uid) {
    clearPendingListener();
    pendingUnsub = db
      .collection("users")
      .doc(uid)
      .onSnapshot(
        function (snap) {
          if (snap.exists && snap.data() && snap.data().approved === true) {
            clearPendingListener();
            el("loading-text").textContent = "불러오는 중…";
            setDemoUi(false);
            showOnly("app-shell");
            setAuthMessage("", false);
          }
        },
        function () {
          setAuthMessage("승인 상태를 불러오지 못했습니다. 네트워크를 확인해 주세요.", true);
        }
      );
  }

  function ensureUserDoc(db, user) {
    var ref = db.collection("users").doc(user.uid);
    return ref.get().then(function (snap) {
      if (snap.exists) return snap;
      return ref
        .set({
          email: user.email || "",
          displayName: user.displayName || "",
          realName: user.displayName || "",
          affiliation: "",
          approved: false,
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        })
        .then(function () {
          return ref.get();
        });
    });
  }

  function routeUser(db, user) {
    return ensureUserDoc(db, user).then(function (snap) {
      var data = snap.data() || {};
      if (data.approved === true) {
        clearPendingListener();
        el("loading-text").textContent = "불러오는 중…";
        setDemoUi(false);
        showOnly("app-shell");
        return;
      }
      el("loading-text").textContent = "불러오는 중…";
      showOnly("screen-pending");
      startPendingListener(db, user.uid);
    });
  }

  function bindBlockedFormsMessage(reason) {
    var msg =
      reason === "scripts"
        ? "Firebase 스크립트(gstatic)를 불러오지 못했습니다. 학교·기관망에서 차단됐을 수 있어요. 집·휴대폰 핫스팟으로 시도하거나, 아래 「로그인 없이 검사만 하기」를 이용해 보세요."
        : reason === "file"
          ? "지금 주소가 file://(파일 직접 열기)입니다. Firebase 회원가입·로그인은 보통 되지 않습니다. 폴더의 「6단계-로컬서버열기.bat」를 실행한 뒤 브라우저에서 http://localhost:3000 으로 접속해 주세요. 검사만 할 때는 「로그인 없이 검사만 하기」를 누르세요."
          : "firebase-config.js에 콘솔에서 복사한 설정을 넣고 저장한 뒤, 페이지를 새로고침(F5)하면 로그인·가입을 쓸 수 있어요. 검사만 하려면 「로그인 없이 검사만 하기」를 누르세요.";
    function block(e) {
      e.preventDefault();
      setAuthMessage(msg, true);
    }
    var fl = el("form-login");
    var fr = el("form-register");
    if (fl && !fl._blocked) {
      fl._blocked = true;
      fl.addEventListener("submit", block);
    }
    if (fr && !fr._blocked) {
      fr._blocked = true;
      fr.addEventListener("submit", block);
    }
  }

  function attachLogoutOnce() {
    var btn = el("btn-logout");
    if (!btn || btn._logoutBound) return;
    btn._logoutBound = true;
    btn.addEventListener("click", function () {
      if (isSkipAuthMode()) {
        exitSkipAuthMode();
        return;
      }
      clearPendingListener();
      if (typeof firebase !== "undefined" && firebase.apps && firebase.apps.length) {
        firebase.auth().signOut().catch(function () {});
      }
    });
  }

  function wireGuestNameForm() {
    var form = el("form-guest-name");
    var back = el("btn-guest-back");
    if (form && !form._wired) {
      form._wired = true;
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var input = el("guest-display-name");
        var raw = input ? input.value : "";
        completeGuestEntry(raw);
      });
    }
    if (back && !back._wired) {
      back._wired = true;
      back.addEventListener("click", function () {
        showOnly("screen-auth");
      });
    }
  }

  function wireSkipAndTabs() {
    wireGuestNameForm();
    var skip = el("btn-skip-firebase");
    if (skip && !skip._wired) {
      skip._wired = true;
      skip.addEventListener("click", openGuestNameScreen);
    }

    if (el("tab-login") && !el("tab-login")._wired) {
      el("tab-login")._wired = true;
      el("tab-login").addEventListener("click", function () {
        el("tab-login").classList.add("is-active");
        el("tab-register").classList.remove("is-active");
        var fl = el("form-login");
        var fr = el("form-register");
        if (fl) fl.hidden = false;
        if (fr) fr.hidden = true;
        setAuthMessage("", false);
      });
    }
    if (el("tab-register") && !el("tab-register")._wired) {
      el("tab-register")._wired = true;
      el("tab-register").addEventListener("click", function () {
        el("tab-register").classList.add("is-active");
        el("tab-login").classList.remove("is-active");
        var fl = el("form-login");
        var fr = el("form-register");
        if (fr) fr.hidden = false;
        if (fl) fl.hidden = true;
        setAuthMessage("", false);
      });
    }
  }

  function init() {
    if (window.__MBTI_FIREBASE_INIT_DONE__) {
      return;
    }
    window.__MBTI_FIREBASE_INIT_DONE__ = true;

    var cfg = window.__FIREBASE_CONFIG__;
    if (typeof firebase === "undefined") {
      showOnly("screen-auth");
      setAuthMessage("Firebase 스크립트를 불러오지 못했습니다. 인터넷 연결을 확인하세요.", true);
      bindBlockedFormsMessage("scripts");
      return;
    }

    if (!firebase.apps.length) {
      try {
        firebase.initializeApp(cfg);
      } catch (err) {
        console.error(err);
        showOnly("screen-auth");
        setAuthMessage("Firebase 초기화에 실패했습니다. firebase-config.js 값을 콘솔과 다시 맞춰 보세요.", true);
        bindBlockedFormsMessage();
        return;
      }
    }

    var auth = firebase.auth();
    var db = firebase.firestore();

    auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(function () {});

    auth.onAuthStateChanged(function (user) {
      setAuthMessage("", false);
      if (!user) {
        clearPendingListener();
        setDemoUi(false);
        showOnly("screen-auth");
        return;
      }
      showOnly("screen-loading");
      el("loading-text").textContent = "계정 정보를 확인하는 중…";
      routeUser(db, user).catch(function (err) {
        console.error(err);
        setAuthMessage(err.message || "사용자 정보를 저장하지 못했습니다. Firestore 규칙과 콘솔 설정을 확인하세요.", true);
        showOnly("screen-auth");
      });
    });

    var formLogin = el("form-login");
    var formRegister = el("form-register");
    if (formLogin) {
      formLogin.addEventListener("submit", function (e) {
        e.preventDefault();
        var email = el("login-email").value.trim();
        var password = el("login-password").value;
        setAuthMessage("로그인 중…", false);
        auth
          .signInWithEmailAndPassword(email, password)
          .catch(function (err) {
            setAuthMessage(authErrorMessage(err.code), true);
          });
      });
    }

    if (formRegister) {
      formRegister.addEventListener("submit", function (e) {
        e.preventDefault();
        var realName = el("register-real-name") ? el("register-real-name").value.trim() : "";
        var affiliation = el("register-affiliation") ? el("register-affiliation").value.trim() : "";
        var email = el("register-email").value.trim();
        var password = el("register-password").value;
        if (!realName) {
          setAuthMessage("실명을 입력해 주세요.", true);
          return;
        }
        if (!affiliation) {
          setAuthMessage("소속명을 입력해 주세요.", true);
          return;
        }
        if (password.length < 6) {
          setAuthMessage("비밀번호는 6자 이상이어야 합니다.", true);
          return;
        }
        setAuthMessage("가입 중…", false);
        auth
          .createUserWithEmailAndPassword(email, password)
          .then(function (cred) {
            return cred.user.updateProfile({ displayName: realName }).then(function () {
              return db.collection("users").doc(cred.user.uid).set({
                email: email,
                displayName: realName,
                realName: realName,
                affiliation: affiliation,
                approved: false,
                createdAt: firebase.firestore.FieldValue.serverTimestamp(),
              });
            });
          })
          .catch(function (err) {
            setAuthMessage(authErrorMessage(err.code), true);
          });
      });
    }

    var btnLo = el("btn-logout-pending");
    if (btnLo) {
      btnLo.addEventListener("click", function () {
        clearPendingListener();
        auth.signOut().catch(function () {});
      });
    }

    var btnRecheck = el("btn-recheck");
    if (btnRecheck) {
      btnRecheck.addEventListener("click", function () {
        var user = auth.currentUser;
        if (!user) return;
        el("loading-text").textContent = "다시 확인하는 중…";
        showOnly("screen-loading");
        routeUser(db, user).catch(function (err) {
          console.error(err);
          showOnly("screen-pending");
          setAuthMessage(err.message || "확인에 실패했습니다.", true);
        });
      });
    }
  }

  function loadScripts() {
    attachLogoutOnce();
    wireSkipAndTabs();

    if (isSkipAuthMode()) {
      if (!getGuestDisplayName()) {
        sessionStorage.removeItem(SKIP_KEY);
        openGuestNameScreen();
        return;
      }
      setDemoUi(true);
      showOnly("app-shell");
      el("loading-text").textContent = "불러오는 중…";
      return;
    }

    var cfg = window.__FIREBASE_CONFIG__;
    if (location.protocol === "file:" && !isSkipAuthMode()) {
      showOnly("screen-auth");
      setAuthMessage(
        "지금은 **파일을 직접 연 상태(file://)**라서 Firebase 회원가입·로그인이 동작하지 않을 수 있어요. **6단계-로컬서버열기.bat**을 실행한 뒤 **http://localhost:3000** 으로 접속해 주세요. 검사만 할 때는 **로그인 없이 검사만 하기**를 누르세요.",
        true
      );
      var fileBox = el("auth-message");
      if (fileBox && fileBox.textContent.indexOf("**") !== -1) {
        fileBox.innerHTML = fileBox.textContent.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      }
      bindBlockedFormsMessage("file");
      return;
    }

    if (!isConfigReady(cfg)) {
      showOnly("screen-auth");
      setAuthMessage("", false);
      bindBlockedFormsMessage();
      setTimeout(function () {
        setAuthMessage(
          "Firebase를 쓰지 않아도 됩니다. 아래 **로그인 없이 검사만 하기**를 누르면 바로 검사 화면으로 갑니다.",
          false
        );
        var box = el("auth-message");
        if (box && box.textContent.indexOf("**") !== -1) {
          box.innerHTML = box.textContent.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
        }
      }, 200);
      return;
    }

    var urls = [
      "https://www.gstatic.com/firebasejs/" + FB_VERSION + "/firebase-app-compat.js",
      "https://www.gstatic.com/firebasejs/" + FB_VERSION + "/firebase-auth-compat.js",
      "https://www.gstatic.com/firebasejs/" + FB_VERSION + "/firebase-firestore-compat.js",
    ];
    function chain(i) {
      if (i >= urls.length) {
        init();
        return;
      }
      var s = document.createElement("script");
      s.src = urls[i];
      s.async = false;
      s.onload = function () {
        chain(i + 1);
      };
      s.onerror = function () {
        showOnly("screen-auth");
        setAuthMessage(
          "Firebase 스크립트를 불러오지 못했습니다. 인터넷·망 차단을 확인하거나 **로그인 없이 검사만 하기**로 진행해 보세요.",
          true
        );
        var box = el("auth-message");
        if (box && box.textContent.indexOf("**") !== -1) {
          box.innerHTML = box.textContent.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
        }
        bindBlockedFormsMessage("scripts");
      };
      document.head.appendChild(s);
    }
    chain(0);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadScripts);
  } else {
    loadScripts();
  }
})();
