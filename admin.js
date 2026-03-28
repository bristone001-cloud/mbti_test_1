/**
 * admin.js — 관리자 페이지 스크립트 (index.html 의 auth-gate.js 와 동시에 로드되지 않음)
 *
 * [동작 요약]
 * 1) firebase-config.js 의 window.__FIREBASE_CONFIG__ 로 Firebase(App / Auth / Firestore) 초기화
 * 2) 미로그인 → index.html 로 이동
 * 3) Firestore users/{로그인 uid} 문서의 role 이 "admin" 일 때만 #admin-data-panels 표시
 * 4) users 컬렉션 전체 조회(한 번)로 승인 대기 표 + 전체 사용자 표 갱신
 * 5) 승인 버튼 → 해당 문서 approved: true 로 업데이트 후 표 다시 불러오기
 * 6) 새로고침 버튼 → 표만 다시 불러오기
 * 7) 로그아웃 → signOut() 후 index.html
 *
 * [필수 전제] 프로젝트 firestore.rules 가 관리자의 users 읽기·승인용 update 를 허용해야 함.
 *
 * [테스트 5단계]
 * ① 프로젝트 폴더에서 npm start (또는 6단계-로컬서버열기.bat) 로 http://localhost:3000 실행
 * ② index.html 에서 관리용 계정으로 Firebase 로그인
 * ③ Firestore 콘솔에서 users/{본인 uid} 에 role: "admin", approved: true 설정되어 있는지 확인
 * ④ 브라우저에서 http://localhost:3000/admin.html 접속
 * ⑤ 상태 문구, 두 표, 승인·새로고침·로그아웃 동작 확인
 */
(function () {
  "use strict";

  var FB_VERSION = "10.14.1";

  // ----- 설정 -----

  function isConfigReady(cfg) {
    if (!cfg || !cfg.apiKey) return false;
    if (String(cfg.apiKey).indexOf("여기에") !== -1) return false;
    if (String(cfg.projectId || "").indexOf("여기에") !== -1) return false;
    return true;
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = function () {
        resolve();
      };
      s.onerror = function () {
        reject(new Error("스크립트 로드 실패: " + src));
      };
      document.head.appendChild(s);
    });
  }

  /** compat SDK 순서: app → auth → firestore */
  async function loadFirebaseLibs() {
    var base = "https://www.gstatic.com/firebasejs/" + FB_VERSION + "/";
    await loadScript(base + "firebase-app-compat.js");
    await loadScript(base + "firebase-auth-compat.js");
    await loadScript(base + "firebase-firestore-compat.js");
  }

  /** 첫 onAuthStateChanged 한 번만 받아 초기 로그인 여부 판단 */
  function waitForFirstAuthState() {
    return new Promise(function (resolve) {
      var unsub = firebase.auth().onAuthStateChanged(function (user) {
        unsub();
        resolve(user);
      });
    });
  }

  // ----- Firestore -----

  /** 내 프로필: users/{uid}.role */
  async function readMyRole(db, uid) {
    var snap = await db.collection("users").doc(uid).get();
    if (!snap.exists) return null;
    var data = snap.data();
    if (!data || data.role == null) return null;
    return String(data.role);
  }

  async function fetchAllUserDocs(db) {
    var snap = await db.collection("users").get();
    var out = [];
    snap.forEach(function (doc) {
      out.push({ id: doc.id, data: doc.data() });
    });
    return out;
  }

  // ----- 표 그리기 -----

  function escapeHtml(str) {
    if (str == null) return "";
    var d = document.createElement("div");
    d.textContent = String(str);
    return d.innerHTML;
  }

  function formatCellEmail(d) {
    return d.email != null && d.email !== "" ? String(d.email) : "(없음)";
  }

  function formatCellRole(d) {
    return d.role != null && d.role !== "" ? String(d.role) : "-";
  }

  function formatCellApproved(d) {
    if (d.approved === true) return "true";
    if (d.approved === false) return "false";
    return String(d.approved);
  }

  /** approved === false 만 + 승인 버튼( data-user-id ) */
  function renderPendingUsersTable(tbody, allUsers) {
    if (!tbody) return;

    var pending = allUsers.filter(function (item) {
      return item.data && item.data.approved === false;
    });

    tbody.innerHTML = "";

    if (pending.length === 0) {
      var tr = document.createElement("tr");
      var td = document.createElement("td");
      td.colSpan = 4;
      td.className = "cell-placeholder";
      td.textContent = "승인 대기 사용자가 없습니다";
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    pending.forEach(function (item) {
      var d = item.data;
      var tr = document.createElement("tr");

      var tdEmail = document.createElement("td");
      tdEmail.innerHTML = escapeHtml(formatCellEmail(d));
      var tdRole = document.createElement("td");
      tdRole.innerHTML = escapeHtml(formatCellRole(d));
      var tdApproved = document.createElement("td");
      tdApproved.innerHTML = escapeHtml(formatCellApproved(d));

      var tdBtn = document.createElement("td");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-approve";
      btn.textContent = "승인";
      btn.setAttribute("data-user-id", item.id);
      tdBtn.appendChild(btn);

      tr.appendChild(tdEmail);
      tr.appendChild(tdRole);
      tr.appendChild(tdApproved);
      tr.appendChild(tdBtn);
      tbody.appendChild(tr);
    });
  }

  /** 전체 행, 이메일 가나다순 */
  function renderAllUsersTable(tbody, allUsers) {
    if (!tbody) return;

    tbody.innerHTML = "";

    if (!allUsers.length) {
      var tr0 = document.createElement("tr");
      var td0 = document.createElement("td");
      td0.colSpan = 3;
      td0.className = "cell-placeholder";
      td0.textContent = "등록된 사용자가 없습니다";
      tr0.appendChild(td0);
      tbody.appendChild(tr0);
      return;
    }

    var sorted = allUsers.slice().sort(function (a, b) {
      var ea = (a.data && a.data.email) || "";
      var eb = (b.data && b.data.email) || "";
      return String(ea).localeCompare(String(eb), "ko");
    });

    sorted.forEach(function (item) {
      var d = item.data || {};
      var tr = document.createElement("tr");
      var tdE = document.createElement("td");
      tdE.innerHTML = escapeHtml(formatCellEmail(d));
      var tdR = document.createElement("td");
      tdR.innerHTML = escapeHtml(formatCellRole(d));
      var tdA = document.createElement("td");
      tdA.innerHTML = escapeHtml(formatCellApproved(d));
      tr.appendChild(tdE);
      tr.appendChild(tdR);
      tr.appendChild(tdA);
      tbody.appendChild(tr);
    });
  }

  function setTableErrorBoth(pendingTbody, allTbody, message) {
    if (pendingTbody) {
      pendingTbody.innerHTML = "";
      var tr1 = document.createElement("tr");
      var td1 = document.createElement("td");
      td1.colSpan = 4;
      td1.className = "cell-placeholder";
      td1.textContent = message;
      tr1.appendChild(td1);
      pendingTbody.appendChild(tr1);
    }
    if (allTbody) {
      allTbody.innerHTML = "";
      var tr2 = document.createElement("tr");
      var td2 = document.createElement("td");
      td2.colSpan = 3;
      td2.className = "cell-placeholder";
      td2.textContent = message;
      tr2.appendChild(td2);
      allTbody.appendChild(tr2);
    }
  }

  /** users 한 번 읽고 두 표 동시 갱신 */
  async function loadAdminUserTables(db) {
    var pendingTbody = document.getElementById("table-pending-body");
    var allTbody = document.getElementById("table-all-users-body");
    try {
      var all = await fetchAllUserDocs(db);
      renderPendingUsersTable(pendingTbody, all);
      renderAllUsersTable(allTbody, all);
    } catch (err) {
      console.log(err);
      setTableErrorBoth(
        pendingTbody,
        allTbody,
        "목록을 불러오지 못했습니다. (규칙·네트워크 확인)"
      );
    }
  }

  // ----- 버튼(한 번만 바인딩) -----

  function ensureAdminLogoutHandler(auth) {
    var btn = document.getElementById("btn-admin-logout");
    if (!btn || btn.dataset.logoutBound === "1") return;
    btn.dataset.logoutBound = "1";
    btn.addEventListener("click", function () {
      void (async function () {
        try {
          await auth.signOut();
        } catch (err) {
          console.log(err);
        }
        window.location.href = "index.html";
      })();
    });
  }

  /** 관리자만 사용: Firestore 다시 읽기 */
  function ensureRefreshHandler(db) {
    var btn = document.getElementById("btn-refresh");
    if (!btn || btn.dataset.refreshBound === "1") return;
    btn.dataset.refreshBound = "1";
    btn.addEventListener("click", function () {
      void (async function () {
        btn.disabled = true;
        try {
          await loadAdminUserTables(db);
        } finally {
          btn.disabled = false;
        }
      })();
    });
  }

  /** tbody 위임: .btn-approve 클릭 시 approved true */
  function ensurePendingApproveClickHandler(db) {
    var tbody = document.getElementById("table-pending-body");
    if (!tbody || tbody.dataset.approveBound === "1") return;
    tbody.dataset.approveBound = "1";

    tbody.addEventListener("click", function (ev) {
      var btn = ev.target.closest("button.btn-approve[data-user-id]");
      if (!btn) return;
      var targetUid = btn.getAttribute("data-user-id");
      if (!targetUid) return;

      void (async function () {
        btn.disabled = true;
        try {
          await db.collection("users").doc(targetUid).update({ approved: true });
          await loadAdminUserTables(db);
        } catch (err) {
          console.log(err);
          btn.disabled = false;
          window.alert("승인 처리에 실패했습니다. Firestore 규칙·네트워크를 확인하세요.");
        }
      })();
    });
  }

  // ----- 진입점 -----

  async function main() {
    var statusEl = document.getElementById("login-status-text");
    var panelsEl = document.getElementById("admin-data-panels");

    try {
      var cfg = window.__FIREBASE_CONFIG__;
      if (!isConfigReady(cfg)) {
        console.log("admin: firebase-config 미설정");
        window.location.href = "index.html";
        return;
      }

      await loadFirebaseLibs();

      if (typeof firebase === "undefined") {
        console.log("admin: Firebase 로드 실패");
        window.location.href = "index.html";
        return;
      }

      if (!firebase.apps.length) {
        firebase.initializeApp(cfg);
      }

      var auth = firebase.auth();
      await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(function () {});
      ensureAdminLogoutHandler(auth);

      var user = await waitForFirstAuthState();
      if (!user) {
        window.location.href = "index.html";
        return;
      }

      var who = user.email || "UID: " + user.uid;
      if (statusEl) {
        statusEl.textContent = "로그인 확인됨 · " + who + " — 역할 확인 중…";
      }

      var db = firebase.firestore();
      var myRole = await readMyRole(db, user.uid);
      var isAdmin = myRole === "admin";

      if (isAdmin) {
        if (statusEl) {
          statusEl.textContent = "로그인 확인됨 · " + who + " — 관리자로 확인되었습니다.";
        }
        if (panelsEl) panelsEl.hidden = false;
        ensureRefreshHandler(db);
        ensurePendingApproveClickHandler(db);
        await loadAdminUserTables(db);
      } else {
        if (statusEl) statusEl.textContent = "관리자만 접근 가능합니다.";
        if (panelsEl) panelsEl.hidden = true;
      }
    } catch (err) {
      console.log(err);
      if (statusEl) {
        statusEl.textContent = "오류가 발생했습니다. 콘솔을 확인하세요.";
      }
      if (panelsEl) panelsEl.hidden = true;
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      void main();
    });
  } else {
    void main();
  }
})();
