/**
 * 원트부동산 매물조회 온라인 웹 애플리케이션 - 클라이언트 로직
 */

document.addEventListener("DOMContentLoaded", () => {
  // DOM 요소 참조
  const articleInput = document.getElementById("articleInput");
  const clearInputBtn = document.getElementById("clearInputBtn");
  const searchForm = document.getElementById("searchForm");
  const searchBtn = document.getElementById("searchBtn");
  const searchSpinner = document.getElementById("searchSpinner");
  const statusBox = document.getElementById("statusBox");
  const statusText = document.getElementById("statusText");

  const resultSection = document.getElementById("resultSection");
  const resultTitle = document.getElementById("resultTitle");
  const naverLinkBtn = document.getElementById("naverLinkBtn");

  // 16개 + 인스타 확장 입력 필드
  const fields = {
    address: document.getElementById("f_address"),
    building: document.getElementById("f_building"),
    floor: document.getElementById("f_floor"),
    contractSpace: document.getElementById("f_contract_space"),
    space: document.getElementById("f_space"),
    tradeType: document.getElementById("f_trade_type"),
    deposit: document.getElementById("f_deposit"),
    rent: document.getElementById("f_rent"),
    maintenance: document.getElementById("f_maintenance"),
    totalMonthly: document.getElementById("f_total_monthly"),
    toilet: document.getElementById("f_toilet"),
    toiletCount: document.getElementById("f_toilet_count"),
    buildingParking: document.getElementById("f_building_parking"),
    parkingType: document.getElementById("f_parking_type"),
    parkingCount: document.getElementById("f_parking_count"),
    ev: document.getElementById("f_ev"),
    roomCount: document.getElementById("f_room_count"),
    buildingUse: document.getElementById("f_building_use"),
    direction: document.getElementById("f_direction"),
    moveIn: document.getElementById("f_move_in"),
    violation: document.getElementById("f_violation"),
    subway: document.getElementById("f_subway"),
    approvalDate: document.getElementById("f_approval_date"),
    link: document.getElementById("f_link"),
    memo: document.getElementById("f_memo"),
    contactType: document.getElementById("f_contact_type"),
    contactPhone: document.getElementById("f_contact_phone"),
    contactInclude: document.getElementById("f_contact_include"),
    privateMemo: document.getElementById("f_private_memo"),
    privateInclude: document.getElementById("f_private_include"),
  };

  // 인스타 모드 토글 및 전용 그룹 요소들
  const instaModeCheckbox = document.getElementById("instaModeCheckbox");
  const headerInstaCheckbox = document.getElementById("headerInstaCheckbox");
  const searchInstaCheckbox = document.getElementById("searchInstaCheckbox");
  const itemsCountBadge = document.getElementById("itemsCountBadge");
  const copyBtnText = document.getElementById("copyBtnText");
  const headerCopyBtnText = document.getElementById("headerCopyBtnText");

  const groupContractSpace = document.getElementById("group_contract_space");
  const groupTradeType = document.getElementById("group_trade_type");
  const groupToiletCount = document.getElementById("group_toilet_count");
  const groupDirection = document.getElementById("group_direction");
  const groupMoveIn = document.getElementById("group_move_in");
  const groupViolation = document.getElementById("group_violation");

  // 복사 버튼 및 미리보기
  const headerCopyBtn = document.getElementById("headerCopyBtn");
  const copyTemplateBtn = document.getElementById("copyTemplateBtn");
  const quickCopyPreviewBtn = document.getElementById("quickCopyPreviewBtn");
  const textPreview = document.getElementById("textPreview");
  const toast = document.getElementById("toast");

  let currentArticleNo = "";
  let lastArticleData = null;
  let isInstaMode = false;

  // === 동적 백엔드 서버 연결 (GitHub Pages 고정 주소 <-> 회의테이블 PC 자동 연동) ===
  const IS_GITHUB_PAGES = window.location.hostname.endsWith("github.io");
  const PORTAL_OWNER = "uwonmin22-dotcom";
  const PORTAL_REPO = "Want-Realty";
  const PORTAL_FILE = "briefing_url.json";
  let cachedApiBaseUrl = "";

  async function resolveApiBaseUrl(forceRefresh = false) {
    if (!IS_GITHUB_PAGES) return "";
    if (cachedApiBaseUrl && !forceRefresh) return cachedApiBaseUrl;

    const ts = Date.now();
    const candidates = [];

    // 3곳 동시 조회 (단순 GET 요청으로 카톡 인앱 브라우저 호환성 극대화 + 가장 최신 updated_at 선택)
    const tasks = [
      // 1. raw.githubusercontent.com (Rate Limit 없음, 커밋 즉시 반영)
      fetch(`https://raw.githubusercontent.com/${PORTAL_OWNER}/${PORTAL_REPO}/main/${PORTAL_FILE}?t=${ts}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d && d.url) candidates.push(d); })
        .catch(() => {}),
      // 2. 같은 도메인 briefing_url.json (가장 안정적)
      fetch(`./${PORTAL_FILE}?t=${ts}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d && d.url) candidates.push(d); })
        .catch(() => {}),
      // 3. GitHub Contents API (캐시 없음)
      fetch(`https://api.github.com/repos/${PORTAL_OWNER}/${PORTAL_REPO}/contents/${PORTAL_FILE}?t=${ts}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((meta) => {
          if (meta && meta.content) {
            const decoded = atob(meta.content.replace(/\n/g, ""));
            const bytes = Uint8Array.from(decoded, (c) => c.charCodeAt(0));
            const d = JSON.parse(new TextDecoder("utf-8").decode(bytes));
            if (d && d.url) candidates.push(d);
          }
        })
        .catch(() => {}),
    ];

    await Promise.allSettled(tasks);

    if (candidates.length > 0) {
      candidates.sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
      cachedApiBaseUrl = candidates[0].url.replace(/\/+$/, "");
      return cachedApiBaseUrl;
    }

    return cachedApiBaseUrl;
  }

  async function apiFetch(path, options = {}) {
    if (!IS_GITHUB_PAGES) {
      return fetch(path, options);
    }

    let base = await resolveApiBaseUrl(false);
    if (!base) {
      throw new Error("사무실 PC 서버 주소를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
    }

    try {
      const res = await fetch(`${base}${path}`, options);
      // Cloudflare 터널 만료(530/502/503) 시 최신 주소 재조회 후 1회 자동 재시도
      if (res.status === 530 || res.status === 502 || res.status === 503) {
        const refreshed = await resolveApiBaseUrl(true);
        if (refreshed) {
          return await fetch(`${refreshed}${path}`, options);
        }
      }
      return res;
    } catch (err) {
      // 네트워크 오류(재부팅으로 기존 터널 DNS 만료 등) 시 최신 주소 자동 재조회 후 1회 자동 재시도
      const refreshed = await resolveApiBaseUrl(true);
      if (refreshed) {
        try {
          return await fetch(`${refreshed}${path}`, options);
        } catch (err2) {
          throw new Error("사무실 PC 서버와 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.");
        }
      }
      throw new Error("사무실 PC 서버와 연결할 수 없습니다. 회의테이블 PC 전원을 확인해 주세요.");
    }
  }

  // 상단 ONLINE 뱃지 실시간 상태 표시 (고정 주소 모드)
  async function updateServerBadge() {
    if (!IS_GITHUB_PAGES) return;
    const badge = document.querySelector(".badge-online");
    if (!badge) return;
    try {
      const res = await apiFetch("/api/health", { method: "GET", cache: "no-store" });
      if (res.ok) {
        badge.textContent = "ONLINE";
        badge.style.color = "#15803d";
        badge.style.borderColor = "#bbf7d0";
        badge.style.background = "#f0fdf4";
      } else {
        badge.textContent = "연결대기";
        badge.style.color = "#b45309";
      }
    } catch (e) {
      badge.textContent = "OFFLINE";
      badge.style.color = "#b91c1c";
    }
  }

  // 1. 입력 필드 클리어 버튼 토글
  articleInput.addEventListener("input", () => {
    clearInputBtn.style.display = articleInput.value.trim() ? "flex" : "none";
  });

  clearInputBtn.addEventListener("click", () => {
    articleInput.value = "";
    clearInputBtn.style.display = "none";
    articleInput.focus();
  });

  // 2. 예시 칩 클릭 시 즉시 입력 및 조회
  document.querySelectorAll(".sample-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const no = chip.getAttribute("data-no");
      articleInput.value = no;
      clearInputBtn.style.display = "flex";
      executeSearch(no);
    });
  });

  // 3. 검색 폼 제출
  searchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const rawVal = articleInput.value.trim();
    if (!rawVal) {
      showToast("매물번호를 입력해 주세요.");
      articleInput.focus();
      return;
    }
    // 링크 입력 시 숫자 추출
    let cleanNo = rawVal;
    const urlMatch = rawVal.match(/articles\/([0-9]+)/) || rawVal.match(/([0-9]{8,12})/);
    if (urlMatch) {
      cleanNo = urlMatch[1];
    }
    executeSearch(cleanNo);
  });

  // 4. 매물 조회 실행 함수
  async function executeSearch(articleNo) {
    const password = getStoredPassword();
    if (!password) {
      showAuthModal("먼저 비밀번호를 입력해주세요.");
      return;
    }

    setStatus("네이버 부동산 매물 정보 및 상세 데이터를 수집하는 중...", false);
    setLoading(true);

    try {
      const response = await apiFetch("/api/extract", {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "X-App-Password": password,
        },
        body: JSON.stringify({ article_no: articleNo }),
      });

      if (response.status === 401) {
        clearStoredPassword();
        showAuthModal("비밀번호가 올바르지 않습니다. 다시 입력해주세요.");
        throw new Error("보안 인증이 필요합니다.");
      }

      const resData = await response.json();
      if (!response.ok || !resData.success) {
        throw new Error(resData.detail || "매물 정보를 불러오지 못했습니다.");
      }

      currentArticleNo = articleNo;
      renderArticleData(resData.data);
      setStatus(`매물 #${articleNo} 16개 항목 추출 완료!`, false, true);

      // 모바일 등에서 결과 섹션으로 부드럽게 스크롤
      resultSection.style.display = "flex";
      resultSection.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      console.error(err);
      setStatus(`조회 실패: ${err.message}`, true);
    } finally {
      setLoading(false);
    }
  }

  // 5. 추출된 데이터 폼 바인딩
  function renderArticleData(data) {
    lastArticleData = data;
    const f = data.fields;
    resultTitle.textContent = `${data.title} (#${data.article_no})`;
    naverLinkBtn.href = f.link || `https://fin.land.naver.com/articles/${data.article_no}`;

    fields.address.value = f.address || "";
    fields.building.value = f.building_name || "";
    fields.floor.value = f.floor || "";
    if (fields.contractSpace) {
      fields.contractSpace.value = f.contract_space || f.space || "";
    }
    fields.space.value = f.space || "";
    syncAreaFieldsFormat(isInstaMode);
    if (fields.tradeType) {
      fields.tradeType.value = normalizeTradeType(f.trade_type || "월세");
    }
    fields.deposit.value = f.deposit || "";
    fields.rent.value = f.rent || "";
    fields.maintenance.value = f.maintenance || "";
    fields.totalMonthly.value = f.total_monthly || "";
    fields.toilet.value = f.toilet || "";
    if (fields.toiletCount) {
      fields.toiletCount.value = f.toilet_count || "";
    }
    fields.buildingParking.value = f.building_parking || "자주식 0대 기계식 0대";
    fields.parkingType.value = f.parking_type || "무료";
    if (f.parking_type === "불가") {
      fields.parkingCount.value = "불가";
    } else {
      fields.parkingCount.value = f.parking_count || "1대";
    }
    fields.ev.value = f.ev || "있음";
    fields.roomCount.value = formatRoomCount(f.room_count);
    fields.buildingUse.value = f.building_use || "확인필요";

    if (fields.direction) {
      fields.direction.value = formatKoreanDirection(f.direction || "");
    }
    if (fields.moveIn) {
      fields.moveIn.value = f.move_in || "즉시입주 협의 가능";
    }
    if (fields.violation) {
      fields.violation.value = f.violation || "해당없음";
    }

    fields.subway.value = f.subway || "";
    fields.approvalDate.value = f.approval_date || "확인필요";
    fields.link.value = f.link || "";
    fields.memo.value = f.memo || "";

    if (f.contact_phone) {
      fields.contactPhone.value = f.contact_phone;
    }

    updatePreview();
  }

  // 영문 방향 코드 한글 변환
  const DIR_MAP = {
    EE: "동향", WW: "서향", SS: "남향", NN: "북향",
    ES: "남동향", SE: "남동향", WS: "남서향", SW: "남서향",
    EN: "북동향", NE: "북동향", WN: "북서향", NW: "북서향",
    E: "동향", W: "서향", S: "남향", N: "북향",
  };

  function formatKoreanDirection(val) {
    if (!val) return "";
    const s = val.trim();
    if (!s || s === "확인필요") return s;

    let result = s;
    const m = s.match(/^([A-Za-z]+)(\s*\(.*?\))?$/);
    if (m) {
      const code = m[1].toUpperCase();
      const base = m[2] || "";
      if (DIR_MAP[code]) {
        result = `${DIR_MAP[code]}${base}`;
      }
    } else if (DIR_MAP[s.toUpperCase()]) {
      result = DIR_MAP[s.toUpperCase()];
    }

    // 기준 괄호가 없는 방향(예: '남동향')에는 '(주출입문 기준)' 자동 부착
    if (result && !result.includes("(") && result !== "확인필요") {
      return `${result} (주출입문 기준)`;
    }
    return result;
  }

  // 인스타 모드용 면적 포맷팅: "18.9평 (62.59㎡)" -> "62.59㎡ (약 18.9평)"
  function formatInstaArea(val) {
    if (!val) return "";
    const s = val.trim();
    if (/^[0-9.,]+\s*㎡\s*\(약\s*[0-9.,]+\s*평\)$/.test(s)) {
      return s;
    }
    const m1 = s.match(/^([0-9.,]+)\s*평\s*\(\s*([0-9.,]+)\s*㎡\s*\)$/);
    if (m1) {
      return `${m1[2]}㎡ (약 ${m1[1]}평)`;
    }
    const m2 = s.match(/^([0-9.,]+)\s*㎡\s*\(\s*(?:약\s*)?([0-9.,]+)\s*평\s*\)$/);
    if (m2) {
      return `${m2[1]}㎡ (약 ${m2[2]}평)`;
    }
    return s;
  }

  // 일반 모드용 면적 포맷팅: "62.59㎡ (약 18.9평)" -> "18.9평 (62.59㎡)"
  function formatNormalArea(val) {
    if (!val) return "";
    const s = val.trim();
    const m = s.match(/^([0-9.,]+)\s*㎡\s*\(\s*(?:약\s*)?([0-9.,]+)\s*평\s*\)$/);
    if (m) {
      return `${m[2]}평 (${m[1]}㎡)`;
    }
    return s;
  }

  function syncAreaFieldsFormat(instaEnabled) {
    const fn = instaEnabled ? formatInstaArea : formatNormalArea;
    if (fields.space && fields.space.value.trim()) {
      fields.space.value = fn(fields.space.value);
    }
    if (fields.contractSpace && fields.contractSpace.value.trim()) {
      fields.contractSpace.value = fn(fields.contractSpace.value);
    }
  }

  function formatRoomCount(val) {
    const s = (val === null || val === undefined ? "" : String(val)).trim();
    if (!s) return "0개";
    if (/^\d+$/.test(s)) return `${s}개`;
    return s;
  }

  function normalizeTradeType(val) {
    const s = (val || "").trim();
    if (!s || s === "임대(월세)") return "월세";
    if (s === "임대(전세)") return "전세";
    return s;
  }

  // 인스타 모드 토글 제어 함수 ("활성화 되어있을때 현재 열림매물 가져오기 작동할수있게")
  function setInstaMode(enabled) {
    isInstaMode = enabled;
    if (instaModeCheckbox) instaModeCheckbox.checked = enabled;
    if (headerInstaCheckbox) headerInstaCheckbox.checked = enabled;
    if (searchInstaCheckbox) searchInstaCheckbox.checked = enabled;

    if (groupContractSpace) groupContractSpace.style.display = enabled ? "block" : "none";
    if (groupTradeType) groupTradeType.style.display = enabled ? "block" : "none";
    if (groupToiletCount) groupToiletCount.style.display = enabled ? "block" : "none";
    if (groupDirection) groupDirection.style.display = enabled ? "block" : "none";
    if (groupMoveIn) groupMoveIn.style.display = enabled ? "block" : "none";
    if (groupViolation) groupViolation.style.display = enabled ? "block" : "none";

    if (resultSection) {
      resultSection.classList.toggle("insta-mode-active", enabled);
    }

    if (itemsCountBadge) {
      itemsCountBadge.textContent = enabled ? "📷 인스타 모드" : "16개 항목 완성";
    }
    if (copyBtnText) {
      copyBtnText.textContent = enabled ? "📷 인스타 전용 브리핑 양식 복사" : "16개 항목 브리핑 양식 복사 (카톡/문자)";
    }
    if (headerCopyBtnText) {
      headerCopyBtnText.textContent = enabled ? "인스타 복사" : "브리핑 복사";
    }

    // 현재 열려있는 매물이 있을 때 즉시 인스타 필드 값 보강 및 최신화
    if (enabled && lastArticleData && lastArticleData.fields) {
      const f = lastArticleData.fields;
      if (fields.contractSpace && !fields.contractSpace.value.trim()) {
        fields.contractSpace.value = f.contract_space || f.space || "";
      }
      if (fields.toiletCount && !fields.toiletCount.value.trim()) {
        fields.toiletCount.value = f.toilet_count || "";
      }
      if (fields.direction && !fields.direction.value.trim()) {
        fields.direction.value = formatKoreanDirection(f.direction || "");
      }
      if (fields.moveIn && !fields.moveIn.value.trim()) {
        fields.moveIn.value = f.move_in || "즉시입주 협의 가능";
      }
      if (fields.violation && !fields.violation.value.trim()) {
        fields.violation.value = f.violation || "해당없음";
      }
    }

    syncAreaFieldsFormat(enabled);
    updatePreview();
  }

  if (instaModeCheckbox) {
    instaModeCheckbox.addEventListener("change", (e) => {
      setInstaMode(e.target.checked);
    });
  }

  if (headerInstaCheckbox) {
    headerInstaCheckbox.addEventListener("change", (e) => {
      setInstaMode(e.target.checked);
    });
  }

  if (searchInstaCheckbox) {
    searchInstaCheckbox.addEventListener("change", (e) => {
      setInstaMode(e.target.checked);
    });
  }

  // 주차 종류 변경 시 편의 로직
  fields.parkingType.addEventListener("change", () => {
    if (fields.parkingType.value === "불가") {
      fields.parkingCount.value = "불가";
    } else if (!fields.parkingCount.value.trim() || fields.parkingCount.value === "불가") {
      fields.parkingCount.value = "1대";
    }
    updatePreview();
  });

  // 주차가능대수 포맷팅 (예: "무료 1대", "유료 1대", "주차 불가")
  function formatParkingAvailableString(type, count) {
    if (type === "불가") return "주차 불가";
    const c = (count || "1대").trim();
    if (!c || c === "불가") return `${type} 1대`;
    const cFmt = /^\d+$/.test(c) ? `${c}대` : c;
    return `${type} ${cFmt}`;
  }

  // 인스타 모드용 주차가능대수 포맷팅
  function formatInstaParkingAvailableString(type, count) {
    if (type === "불가") return "주차 불가";
    const c = (count || "").trim();
    if (!c || c === "무료" || c === "유료") return type;
    if (c === "1대" && type === "무료") return "무료";
    return formatParkingAvailableString(type, count);
  }

  // 인스타 모드용 매물주소 포맷팅: 지역구 행정동 까지만 (예: "서초구 양재동")
  function formatInstaAddress(fullAddr) {
    if (!fullAddr) return "";
    const clean = fullAddr.trim().replace(/^(?:서울특별시|부산광역시|대구광역시|인천광역시|광주광역시|대전광역시|울산광역시|세종특별자치시|세종시|경기도|강원도|충청북도|충청남도|전라북도|전라남도|경상북도|경상남도|제주도|서울시|인천시|부산시|대구시|대전시|광주시|울산시|서울|경기)\s+/, "");
    const match = clean.match(/^([가-힣]+(?:구|군))\s+([가-힣0-9·]+(?:동|읍|면|가|리))/);
    if (match) {
      return `${match[1]} ${match[2]}`;
    }
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0]} ${parts[1]}`;
    }
    return clean;
  }

  // 6. 실시간 텍스트 미리보기 및 브리핑 양식 문자열 생성
  function generateTemplateText() {
    const bldParking = fields.buildingParking.value.trim();

    // === [인스타 모드 활성화 시] ===
    if (isInstaMode) {
      const instaAddr = formatInstaAddress(fields.address.value);
      const parkAvail = formatInstaParkingAvailableString(fields.parkingType.value, fields.parkingCount.value);
      const articleDisplayNo = currentArticleNo || "매물번호";

      const lines = [
        "◽️◽️◽️ W A N T ◽️◽️◽️",
        "",
        "📞 010-8485-1213",
        "☎️ 02-581-9040",
        "",
        "▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️",
        "",
        "💙 허위매물 제로",
        "💙 희망조건 적극 협의",
        "💙 진심으로 중개하는 원트부동산",
        "💙 주말 공휴일도 미팅 가능합니다.",
        "",
        "▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️",
        "",
        "⭐️매물번호⭐️⭐️",
        "",
        `[ 매물주소 ] ${instaAddr}`,
        `[ 층수/총층수 ] ${fields.floor.value.trim()}`,
        `[ 계약면적 ] ${formatInstaArea(fields.contractSpace ? fields.contractSpace.value : fields.space.value)}`,
        `[ 전용면적 ] ${formatInstaArea(fields.space.value)}`,
        "",
        `[ 거래형태 ] ${normalizeTradeType(fields.tradeType ? fields.tradeType.value : "월세")}`,
        `[ 보증금 ] ${fields.deposit.value.trim()}`,
        `[ 월차임 ] ${fields.rent.value.trim()}`,
        `[ 관리비 ] ${fields.maintenance.value.trim()}`,
        `[ 월세+관리비 ] ${fields.totalMonthly.value.trim()}`,
        "",
        `[ 화장실구조 ] ${fields.toilet.value.trim()}`,
        `[ 화장실개수 ] ${(fields.toiletCount ? fields.toiletCount.value : "").trim()}`,
        `[ 건물주차정보 ] ${bldParking}`,
        `[ 주차가능대수 ] ${parkAvail}`,
        `[ E / V ] ${fields.ev.value.trim()}`,
        `[ 룸개수 ] ${formatRoomCount(fields.roomCount.value)}`,
        `[ 건축물용도 ] ${fields.buildingUse.value.trim()}`,
        `[ 방향 ] ${(fields.direction ? formatKoreanDirection(fields.direction.value) : "").trim()}`,
        `[ 입주가능일 ] ${(fields.moveIn ? fields.moveIn.value : "즉시입주 협의 가능").trim()}`,
        `[ 위반건축물 ] ${(fields.violation ? fields.violation.value : "해당없음").trim()}`,
        `[ 지하철역 ] ${fields.subway.value.trim()}`,
        `[ 사용승인일 ] ${fields.approvalDate.value.trim()}`,
        "",
        "▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️▪️",
        "",
        "🔷️ 원트공인중개사사무소",
        "🔷️ 11650-2026-00097",
        "🔷️ 서울시 서초구 서초대로 350, 101-1호",
        "🔷️ 대표자 : 유원민",
        "🔷️ 02-581-9040",
      ];

      // 관리자용 소통연락망 포함 토글
      if (fields.contactInclude.checked && fields.contactPhone.value.trim()) {
        lines.push("");
        lines.push(`[ 소통연락망 ] [${fields.contactType.value}] ${fields.contactPhone.value.trim()}`);
      }

      // 관리자용 비공개 메모 포함 토글
      if (fields.privateInclude.checked && fields.privateMemo.value.trim()) {
        lines.push(`[ 비공개 메모 ] ${fields.privateMemo.value.trim()}`);
      }

      return lines.join("\n");
    }

    // === [일반 모드: 16개 항목 표준 브리핑] ===
    const parkAvail = formatParkingAvailableString(fields.parkingType.value, fields.parkingCount.value);
    const lines = [
      `[ 매물주소 ] ${fields.address.value.trim()}`,
      `[ 빌딩이름 ] ${fields.building.value.trim()}`,
      `[ 층수/총층수 ] ${fields.floor.value.trim()}`,
      `[ 전용면적 ] ${fields.space.value.trim()}`,
      `[ 보증금 ] ${fields.deposit.value.trim()}`,
      `[ 월차임 ] ${fields.rent.value.trim()}`,
      `[ 관리비 ] ${fields.maintenance.value.trim()}`,
      `[ 월세+관리비 ] ${fields.totalMonthly.value.trim()}`,
      `[ 화장실구조 ] ${fields.toilet.value.trim()}`,
      `[ 건물주차정보 ] ${bldParking}`,
      `[ 주차가능대수 ] ${parkAvail}`,
      `[ E / V ] ${fields.ev.value.trim()}`,
      `[ 룸개수 ] ${formatRoomCount(fields.roomCount.value)}`,
      `[ 건축물용도 ] ${fields.buildingUse.value.trim()}`,
      `[ 지하철역 ] ${fields.subway.value.trim()}`,
      `[ 사용승인일 ] ${fields.approvalDate.value.trim()}`,
      `[ 링크 ] ${fields.link.value.trim()}`,
      `[ 비고 ] ${fields.memo.value.trim()}`,
    ];

    // 관리자용 소통연락망 포함 토글
    if (fields.contactInclude.checked && fields.contactPhone.value.trim()) {
      lines.push(`[ 소통연락망 ] [${fields.contactType.value}] ${fields.contactPhone.value.trim()}`);
    }

    // 관리자용 비공개 메모 포함 토글
    if (fields.privateInclude.checked && fields.privateMemo.value.trim()) {
      lines.push(`[ 비공개 메모 ] ${fields.privateMemo.value.trim()}`);
    }

    return lines.join("\n");
  }

  function updatePreview() {
    textPreview.textContent = generateTemplateText();
  }

  // 모든 입력 필드 변경 시 실시간 미리보기 동기화
  Object.values(fields).forEach((el) => {
    if (el) {
      el.addEventListener("input", updatePreview);
      el.addEventListener("change", updatePreview);
    }
  });

  // 7. 클립보드 복사 함수들
  async function copyToClipboard(text, successMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      showToast(successMsg || "클립보드에 복사되었습니다!");
    } catch (err) {
      console.error("복사 실패:", err);
      showToast("복사에 실패했습니다. 권한을 확인해주세요.");
    }
  }

  // 템플릿 텍스트 복사 (카톡/인스타/문자용)
  function handleCopyTemplate() {
    const text = generateTemplateText();
    const successMsg = isInstaMode 
      ? "✅ 인스타그램 전용 브리핑 양식이 복사되었습니다!" 
      : "✅ 16개 항목 브리핑 양식이 복사되었습니다! (카톡 전송 가능)";
    copyToClipboard(text, successMsg);
  }

  headerCopyBtn.addEventListener("click", handleCopyTemplate);
  copyTemplateBtn.addEventListener("click", handleCopyTemplate);
  quickCopyPreviewBtn.addEventListener("click", handleCopyTemplate);

  // 8. 상태 및 스피너 유틸리티
  function setLoading(isLoading) {
    if (isLoading) {
      searchBtn.disabled = true;
      searchSpinner.style.display = "inline-block";
    } else {
      searchBtn.disabled = false;
      searchSpinner.style.display = "none";
    }
  }

  function setStatus(msg, isError = false, isSuccess = false) {
    if (!msg) {
      statusBox.style.display = "none";
      return;
    }
    statusBox.style.display = "flex";
    statusText.textContent = msg;
    if (isError) {
      statusBox.className = "status-box error";
    } else {
      statusBox.className = "status-box";
    }
  }

  // 9. 토스트 알림
  let toastTimer = null;
  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("show");
    }, 2800);
  }

  // 10. 보안 접속 비밀번호 (PIN) 인증 및 모달 제어
  const authModal = document.getElementById("authModal");
  const authForm = document.getElementById("authForm");
  const passwordInput = document.getElementById("passwordInput");
  const passwordError = document.getElementById("passwordError");
  const authSubmitBtn = document.getElementById("authSubmitBtn");
  const lockScreenBtn = document.getElementById("lockScreenBtn");

  // 인증 저장 키
  const AUTH_STORAGE_KEY = "want_app_password_v2378_req";
  localStorage.removeItem("want_app_password");
  localStorage.removeItem("want_app_password_v2");

  function getStoredPassword() {
    return localStorage.getItem(AUTH_STORAGE_KEY) || "";
  }

  function setStoredPassword(pwd) {
    localStorage.setItem(AUTH_STORAGE_KEY, pwd);
  }

  function clearStoredPassword() {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    localStorage.removeItem("want_app_password");
    localStorage.removeItem("want_app_password_v2");
  }

  // 체크박스 활성화 시 해당 영역 눈에 띄는 회색톤 하이라이트 제어
  function updateAdminBoxHighlights() {
    const contactBox = fields.contactInclude ? fields.contactInclude.closest(".admin-box") : null;
    const privateBox = fields.privateInclude ? fields.privateInclude.closest(".admin-box") : null;

    if (contactBox && fields.contactInclude) {
      if (fields.contactInclude.checked) {
        contactBox.classList.add("is-checked");
      } else {
        contactBox.classList.remove("is-checked");
      }
    }

    if (privateBox && fields.privateInclude) {
      if (fields.privateInclude.checked) {
        privateBox.classList.add("is-checked");
      } else {
        privateBox.classList.remove("is-checked");
      }
    }
  }

  if (fields.contactInclude) {
    fields.contactInclude.addEventListener("change", () => {
      updateAdminBoxHighlights();
      updatePreview();
    });
  }

  if (fields.privateInclude) {
    fields.privateInclude.addEventListener("change", () => {
      updateAdminBoxHighlights();
      updatePreview();
    });
  }
  updateAdminBoxHighlights();

  function showAuthModal(errMsg = "") {
    authModal.classList.add("show");
    passwordInput.value = "";
    if (errMsg) {
      passwordError.textContent = errMsg;
      passwordError.style.display = "block";
    } else {
      passwordError.style.display = "none";
    }
    setTimeout(() => passwordInput.focus(), 80);
  }

  function hideAuthModal() {
    authModal.classList.remove("show");
    passwordError.style.display = "none";
  }

  // 비밀번호 인증 폼 전송
  authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inputVal = passwordInput.value.trim();
    if (!inputVal) {
      passwordError.textContent = "비밀번호를 입력해주세요.";
      passwordError.style.display = "block";
      return;
    }

    authSubmitBtn.disabled = true;
    try {
      const res = await apiFetch("/api/verify-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: inputVal }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setStoredPassword(inputVal);
        hideAuthModal();
        showToast("🔒 인증되었습니다. 매물번호를 조회할 수 있습니다.");
      } else {
        passwordError.textContent = data.detail || "비밀번호가 올바르지 않습니다.";
        passwordError.style.display = "block";
        passwordInput.focus();
      }
    } catch (err) {
      passwordError.textContent = "서버 연결에 실패했습니다. 다시 시도해주세요.";
      passwordError.style.display = "block";
    } finally {
      authSubmitBtn.disabled = false;
    }
  });

  // 상단 화면 잠금 버튼
  if (lockScreenBtn) {
    lockScreenBtn.addEventListener("click", () => {
      clearStoredPassword();
      showAuthModal("화면이 잠겼습니다.");
    });
  }

  // 초기 접속 시 비밀번호 확인
  async function checkInitialAuth() {
    const pwd = getStoredPassword();
    if (!pwd) {
      showAuthModal();
      return;
    }
    try {
      const res = await apiFetch("/api/verify-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pwd }),
      });
      if (res.status === 401) {
        clearStoredPassword();
        showAuthModal("비밀번호가 변경되었거나 올바르지 않습니다.");
      }
    } catch (e) {
      // 일시적 서버 재부팅/오프라인 상황에서는 저장된 비밀번호를 지우지 않고 유지
    }
  }

  updateServerBadge();
  checkInitialAuth();
});

