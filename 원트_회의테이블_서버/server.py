import os
import re
import json
import math
import logging
from typing import Optional, Dict, Any
from fastapi import FastAPI, Query, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
import httpx
import uvicorn

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("naver_api_server")

app = FastAPI(title="Naver Real Estate Proxy API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ARTICLE_CACHE: Dict[str, Dict[str, Any]] = {}

# 기본 인증 쿠키 (사용자 제공 규격)
DEFAULT_COOKIE_STR = (
    'NNB=HDK5BZSWX6QGO; ASID=7d81d94000000194cbebe4110000004d; '
    '_fwb=228pvCOYN9iHoulQovnjjbV.1738896297848; _ga=GA1.1.1701245310.1740726299; '
    'NAC=oHMGBsQfGVXzA; map_snb_collapsed=false; never_show_center_popup=true; '
    'article_module_info={"BUILDING_INFO":true}; '
    'PROP_TEST_KEY=1794225750336.f9f70c6db360ff7682d2c5b956892d9bd77e198601e0465ef1813db5672982f5; '
    'PROP_TEST_ID=1cdb6fdfbab2c62f9adf16d2be41f3bdb27725d6987344bf023c481e55f9a0ab; '
    'SRT30=1794240806; SRT5=1794240806;'
)

DEFAULT_ATTEST = "YGYpPCLsTyvgMT99PZpsUEukxFIakb4LLVnN-iWwfTJsoB--AnfHyGrbbTksFodM73zXQ8CNeweXtpyKjun3XgVKqXrmIAoToYOKU6-hdGH6sgstAVbaCw"

# 서초구 / 강남구 전체 지하철역 실제 좌표 (네이버 지도 기준 위도, 경도)
SUBWAY_STATION_COORDS = {
    '강남역': (37.497953, 127.027624),
    '교대역': (37.493973, 127.014639),
    '서초역': (37.491852, 127.007702),
    '방배역': (37.481496, 126.997667),
    '양재역': (37.484552, 127.033940),
    '양재시민의숲역': (37.469913, 127.038396),
    '남부터미널역': (37.484928, 127.016284),
    '고속터미널역': (37.504905, 127.004975),
    '잠원역': (37.512967, 127.011629),
    '반포역': (37.508221, 127.011741),
    '신반포역': (37.503496, 126.996033),
    '사평역': (37.504381, 127.015073),
    '내방역': (37.487612, 126.993461),
    '이수역': (37.485390, 126.982135),
    '신논현역': (37.504570, 127.024871),
    '논현역': (37.511129, 127.021360),
    '신사역': (37.516565, 127.020601),
    '압구정역': (37.526330, 127.028513),
    '압구정로데오역': (37.527394, 127.040572),
    '청담역': (37.519490, 127.053922),
    '강남구청역': (37.517173, 127.041300),
    '학동역': (37.514253, 127.031618),
    '언주역': (37.507323, 127.033909),
    '역삼역': (37.500643, 127.036376),
    '선릉역': (37.504585, 127.049280),
    '삼성역': (37.508864, 127.063162),
    '봉은사역': (37.514250, 127.060230),
    '삼성중앙역': (37.512946, 127.052932),
    '선정릉역': (37.510138, 127.043412),
    '한티역': (37.496215, 127.052894),
    '도곡역': (37.490924, 127.055399),
    '대치역': (37.494587, 127.063442),
    '학여울역': (37.496739, 127.071669),
    '대청역': (37.493608, 127.079541),
    '일원역': (37.484233, 127.084225),
    '수서역': (37.487456, 127.102134),
    '매봉역': (37.487038, 127.046921),
    '개포동역': (37.489182, 127.066495),
    '구룡역': (37.487009, 127.059345),
}

ALL_SUBWAY_STATIONS = list(SUBWAY_STATION_COORDS.keys())

def find_nearest_subway(lat, lng, max_km: float = 3.0) -> str:
    """위도/경도 좌표에서 직선 거리가 가장 가까운 지하철역 반환"""
    try:
        lat_f = float(lat)
        lng_f = float(lng)
    except (TypeError, ValueError):
        return ""
    if not (33.0 <= lat_f <= 39.0 and 124.0 <= lng_f <= 132.0):
        return ""
    best_st = ""
    best_dist = float("inf")
    cos_lat = math.cos(math.radians(lat_f))
    for st, (s_lat, s_lng) in SUBWAY_STATION_COORDS.items():
        d_lat = (lat_f - s_lat) * 111.32
        d_lng = (lng_f - s_lng) * 111.32 * cos_lat
        dist_km = math.hypot(d_lat, d_lng)
        if dist_km < best_dist:
            best_dist = dist_km
            best_st = st
    return best_st if best_dist <= max_km else ""

def extract_subway_from_text(feature: str, desc: str) -> str:
    """좌표가 없을 때만 보조로 사용: 긴 역명 우선 + 텍스트 내 가장 먼저 등장한 역 선택 (html 전체 검색 배제)"""
    sorted_stations = sorted(ALL_SUBWAY_STATIONS, key=len, reverse=True)
    pattern = re.compile("|".join(re.escape(st) for st in sorted_stations))
    for text in (feature or "", desc or ""):
        m = pattern.search(text)
        if m:
            return m.group(0)
    return ""

DONG_CODE_MAP = {
    "1165010800": ("서초구", "서초동"),
    "1165010700": ("서초구", "반포동"),
    "1165010600": ("서초구", "잠원동"),
    "1165010200": ("서초구", "양재동"),
    "1165010100": ("서초구", "방배동"),
    "1168010100": ("강남구", "역삼동"),
    "1168010400": ("강남구", "논현동"),
    "1168010700": ("강남구", "신사동"),
    "1168010500": ("강남구", "삼성동"),
    "1168010600": ("강남구", "대치동"),
    "1168011800": ("강남구", "도곡동"),
    "1168010300": ("강남구", "개포동")
}

class NaverRealEstateFetcher:
    def __init__(self):
        self.cookie_str = DEFAULT_COOKIE_STR
        self.x_attest = DEFAULT_ATTEST
        self.headers = {
            "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "accept-language": "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
            "cookie": self.cookie_str,
            "referer": "https://fin.land.naver.com/",
            "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
            "x-attest": self.x_attest
        }
        self.client = httpx.Client(
            headers=self.headers,
            follow_redirects=True,
            timeout=15.0
        )

    def refresh_cookies(self):
        """쿠키 세션 갱신 시도"""
        logger.info("Attempting to refresh session cookies...")
        try:
            r = self.client.get("https://fin.land.naver.com/map", timeout=8.0)
            if r.cookies:
                for k, v in r.cookies.items():
                    if k in ["PROP_TEST_KEY", "PROP_TEST_ID", "NNB", "ASID"]:
                        logger.info(f"Updated cookie {k}={v[:10]}...")
        except Exception as e:
            logger.warning(f"Cookie refresh warning: {e}")

    def fetch_pnu_and_codes(self, article_id: str) -> Dict[str, str]:
        """네이버 내부 API에서 19자리 PNU(필지고유번호) 및 법정동코드 조회"""
        url = "https://fin.land.naver.com/front-api/v1/article/key"
        try:
            r = self.client.get(url, params={"articleNumber": article_id}, timeout=6.0)
            if r.status_code == 200:
                kdata = r.json().get("result", {})
                pnu = kdata.get("key", {}).get("pnu", "") or ""
                legal_div = kdata.get("address", {}).get("legalDivisionNumber", "") or ""
                return {"pnu": pnu, "legalDivisionNumber": legal_div}
        except Exception as e:
            logger.warning(f"PNU lookup error for {article_id}: {e}")
        return {}

    def search_building_and_jibun(self, dong: str, bonbun: str, bubun: str = "") -> Dict[str, str]:
        """지번(동, 본번-부번)으로 네이버 지도/건축물대장 공공DB 검색하여 정확한 공식 건물명만 추출 (상호명 배제, 없으면 공란)"""
        if not bonbun:
            return {}
        query = f"{dong} {bonbun}" + (f"-{bubun}" if bubun else "")
        url = "https://svc-api.map.naver.com/v1/all-search"
        map_headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Referer": "https://m.map.naver.com/",
        }
        try:
            r = httpx.get(url, params={"query": query}, headers=map_headers, timeout=5.0)
            if r.status_code == 200:
                data = r.json()
                addr_list = data.get("result", {}).get("address", {}).get("jibunsAddress", {}).get("list", [])
                if addr_list:
                    item = addr_list[0]
                    build_name = (item.get("addressElements", {}).get("buildName") or item.get("buildName", "") or "").strip()
                    site_rep = (item.get("siteRepName", "") or "").strip()
                    mapped_info = item.get("mappedAddress", {}) or {}
                    mapped_name = (mapped_info.get("name", "") or "").strip()

                    resolved_building = ""
                    generic_bld_types = ["사무실", "중소형사무실", "일반상가", "상가", "단독주택", "다세대주택", "근린생활시설"]
                    store_words = ['점', '점포', '식당', '토스트', '치킨', '카페', '커피', '약국', '의원', '치과', '마트', '헤어', '미용실', '공인중개사']
                    bld_suffixes = ('빌딩', '타워', '빌라', '하우스', '팰리스', '프라자', '플라자', '센터', '스퀘어', '파크')

                    # 1순위: 건축물대장 공식 건물명 (buildName)
                    if build_name and build_name not in generic_bld_types:
                        resolved_building = build_name
                    # 2순위: 대표명칭(siteRepName) - 반드시 빌딩/타워 등 건물 고유 접미사로 끝나고 상호명 키워드가 없어야 함
                    elif site_rep and site_rep.endswith(bld_suffixes) and not any(sw in site_rep for sw in store_words):
                        resolved_building = site_rep
                    # 3순위: 맵핑 주소 내 괄호 안 건물명 (단, 지번주소가 아니고 순수 건물명인 경우만)
                    elif mapped_name:
                        m_bld = re.search(r'\((?:[가-힣]+[동리로길]\s*[\d-]*,?\s*)?([^\)]+)\)', mapped_name)
                        if m_bld:
                            cand = m_bld.group(1).strip()
                            if re.search(r'[가-힣]{2,}', cand) and not re.search(r'^\d', cand) and cand not in generic_bld_types and not any(x in cand for x in store_words):
                                if cand.endswith(bld_suffixes):
                                    resolved_building = cand

                    if not re.search(r'[가-힣]{2,}', resolved_building) or re.match(r'^\d+$', resolved_building):
                        resolved_building = ""

                    # 공식 건물명이 없으면 사용자의 요구대로 반드시 공란("") 유지
                    return {
                        "buildingName": resolved_building,
                        "fullAddress": item.get("fullAddress", ""),
                        "roadAddress": item.get("englishAddress", ""),
                        "lat": item.get("y", ""),
                        "lng": item.get("x", "")
                    }
        except Exception as e:
            logger.warning(f"Building search error for {query}: {e}")
        return {}

    def fetch_from_naver(self, article_id: str) -> Dict[str, Any]:
        """네이버 부동산에서 실시간 매물 조회 및 건축물대장 건물명/지번 자동 연계"""
        # 1. PNU(필지고유번호) 기반 정밀 지번(본번-부번) 및 법정동 추출
        pnu_info = self.fetch_pnu_and_codes(article_id)
        pnu = pnu_info.get("pnu", "")
        legal_div = pnu_info.get("legalDivisionNumber", "")

        bonbun = ""
        bubun = ""
        gu_name = "서초구"
        dong_name = "서초동"

        if pnu and len(pnu) == 19:
            bcode = pnu[0:10]
            bonbun = str(int(pnu[11:15]))
            bubun_int = int(pnu[15:19])
            bubun = str(bubun_int) if bubun_int > 0 else ""

            if bcode in DONG_CODE_MAP:
                gu_name, dong_name = DONG_CODE_MAP[bcode]
            elif bcode.startswith("11650"):
                gu_name = "서초구"
            elif bcode.startswith("11680"):
                gu_name = "강남구"
        elif legal_div:
            if legal_div in DONG_CODE_MAP:
                gu_name, dong_name = DONG_CODE_MAP[legal_div]

        # 2. 건물명: 건축물대장 DB 및 네이버 지도 주소 체계에서 정밀 추출 ("중소형사무실" 배제)
        building_info = self.search_building_and_jibun(dong_name, bonbun, bubun)
        resolved_building = building_info.get("buildingName", "")

        # 3. 매물 상세 페이지 및 RSC 스트림 조회
        url = f"https://fin.land.naver.com/articles/{article_id}"
        html = ""
        for attempt in range(2):
            try:
                resp = self.client.get(url)
                if resp.status_code == 200 and len(resp.text) > 1000:
                    html = resp.text
                    break
                else:
                    self.refresh_cookies()
            except Exception as e:
                logger.warning(f"Fetch error attempt {attempt+1}: {e}")
                self.refresh_cookies()

        if not html:
            raise HTTPException(status_code=500, detail="네이버 매물 페이지에 연결할 수 없습니다.")

        # RSC 스트림 추출
        chunks = re.findall(r'self\.__next_f\.push\(\[1,"(.*?)"\]\)', html, re.DOTALL)
        stream = "".join(chunks).replace('\\"', '"').replace('\\\\', '\\').replace('\\n', '\n')
        if not stream:
            stream = html

        # priceInfo 블록 파싱
        pos = stream.find('{"priceInfo":')
        if pos == -1:
            pos = stream.find('"priceInfo":')
            if pos != -1:
                pos = stream.rfind('{', 0, pos)

        detail_data = {}
        if pos != -1:
            count = 0
            end = pos
            for i in range(pos, len(stream)):
                if stream[i] == '{':
                    count += 1
                elif stream[i] == '}':
                    count -= 1
                    if count == 0:
                        end = i + 1
                        break
            try:
                detail_data = json.loads(stream[pos:end], strict=False)
            except Exception as e:
                logger.error(f"Error parsing detail JSON: {e}")

        price_info = detail_data.get("priceInfo", {})
        detail_info = detail_data.get("detailInfo", {})
        article_detail = detail_info.get("articleDetailInfo", {})
        facility_info = detail_info.get("facilityInfo", {})
        space_info = detail_info.get("spaceInfo", {})
        floor_info = space_info.get("floorInfo", {})
        size_info = detail_info.get("sizeInfo", {})

        # 보증금, 월세
        raw_deposit = price_info.get("warrantyAmount", 0)
        raw_rent = price_info.get("rentAmount", 0)
        deposit_man = int(raw_deposit // 10000) if raw_deposit else 0
        rent_man = int(raw_rent // 10000) if raw_rent else 0

        # 보증금/월세 fallback
        if not deposit_man and not rent_man:
            desc_m = re.search(r'content="(?:월세|전세|매매)?\s*([0-9,]+억)?\s*([0-9,]+만)?/([0-9,]+)"', html)
            if desc_m:
                b_str = desc_m.group(1) or ""
                m_str = desc_m.group(2) or ""
                r_str = desc_m.group(3) or ""
                dep_calc = 0
                if "억" in b_str:
                    dep_calc += int(re.sub(r'[^0-9]', '', b_str) or 1) * 10000
                if m_str:
                    dep_calc += int(re.sub(r'[^0-9]', '', m_str) or 0)
                deposit_man = dep_calc
                if r_str:
                    rent_man = int(re.sub(r'[^0-9]', '', r_str) or 0)

        desc = article_detail.get("articleDescription", "")
        feature = article_detail.get("articleFeatureDescription", "")

        # ★ 관리비: 모바일 상세 HTML 및 priceInfo/설명 등 전체 소스에서 정확히 추출
        maintenance_man = 0
        raw_fee = price_info.get("managementFeeAmount") or price_info.get("monthlyManagementCost") or price_info.get("managementCost")
        if raw_fee:
            try:
                fee_val = int(raw_fee)
                maintenance_man = (fee_val // 10000) if fee_val >= 10000 else fee_val
            except:
                pass

        if not maintenance_man:
            # 네이버 모바일 상세 페이지의 관리비 표 파싱 (예: >관리비</div>... >20만원</div>)
            m_html = re.search(r'>\s*관리비\s*</div>[\s\S]{1,250}?>\s*([0-9,]+)\s*만원', html)
            if m_html:
                try:
                    maintenance_man = int(re.sub(r'[^0-9]', '', m_html.group(1)))
                except:
                    pass

        if not maintenance_man:
            fee_patterns = [
                r'(?:월\s*)?관리비\s*[:：=\s]+([0-9,]+(?:\.[0-9]+)?)\s*만\s*원?',
                r'공용\s*관리비\s*[:：=\s]+([0-9,]+)\s*만',
                r'월\s*관리비\s*[:：=\s]+([0-9,]+)\s*만',
                r'관\s*[:：]\s*([0-9,]+)\s*만',
                r'\/\s*관\s*[:：]?\s*([0-9,]+)\s*(?:만|원)?',
            ]
            for pat in fee_patterns:
                f_match = re.search(pat, desc + " " + feature)
                if f_match:
                    try:
                        clean_num = f_match.group(1).replace(',', '')
                        val = int(float(clean_num))
                        if 0 < val < 5000:
                            # 월세 금액이 관리비로 잘못 매칭되는 오류 방지 (예: '월세 700만원 / 관리비')
                            if val == rent_man:
                                full_m = f_match.group(0)
                                if any(w in full_m for w in ["월세", "임대", "보증금"]):
                                    continue
                            maintenance_man = val
                            break
                    except:
                        pass

        # ★ 건물명: 건축물대장 DB 또는 공식 건물명 없으면 반드시 공란("") 유지 (절대 상호명이나 지번으로 임의 생성 안함)
        final_building = resolved_building
        if final_building in ["사무실", "중소형사무실", "일반상가", "상가", "단독주택"]:
            final_building = ""

        # 층수 및 호실 자동 연계
        target_floor = str(floor_info.get("targetFloor", ""))
        total_floor = str(floor_info.get("totalFloor", ""))
        if not total_floor or total_floor == "-":
            fl_match = re.search(r'(\d+)\s*층\s*/\s*(\d+)\s*층', desc)
            if fl_match:
                target_floor = fl_match.group(1)
                total_floor = fl_match.group(2)

        # ★ 호실: 사용자가 직접 수정하기 편하도록 노출 중인 현재 층수(예: '3층' -> '3', 지하1층 -> '-1')를 숫자/기호만 반영
        room_text = ""
        if target_floor and target_floor != "-":
            tf_str = str(target_floor).strip()
            if tf_str.startswith("-") or tf_str.upper().startswith("B") or "지하" in tf_str:
                num = re.sub(r'[^0-9]', '', tf_str) or "1"
                room_text = f"-{num}"
            else:
                num = re.sub(r'[^0-9]', '', tf_str)
                room_text = num if num else tf_str.replace("층", "").strip()

        # 총층수도 '층' 없이 순수 숫자 (예: '4층' -> '4')
        clean_total_floor = ""
        if total_floor and total_floor != "-":
            c_num = re.sub(r'[^0-9]', '', str(total_floor).strip())
            clean_total_floor = c_num if c_num else str(total_floor).replace("층", "").strip()

        # 면적
        exclusive_m2 = size_info.get("exclusiveSpace", 0)
        supply_m2 = size_info.get("supplySpace", 0)
        pyeong_area = size_info.get("pyeongArea", 0)
        exclusive_pyeong = round(exclusive_m2 * 0.3025, 1) if exclusive_m2 else 0
        contract_pyeong = round(supply_m2 * 0.3025, 1) if supply_m2 else (round(float(pyeong_area), 1) if pyeong_area else 0)

        # 전체 텍스트 (매물설명글, 제목글/특징, 모바일 HTML)
        full_desc = desc + " " + feature + " " + html

        # 엘리베이터
        etc_facilities = facility_info.get("etc", [])
        has_elevator = "ELEVATOR" in etc_facilities or "엘베" in feature or "엘리베이터" in desc

        # 주차 방식 및 주차 대수 정밀 감지 (매물설명글, 제목글 등)
        has_jaju = bool(re.search(r'자주식|자주\b', full_desc))
        has_machine = bool(re.search(r'기계식|기계\b|카리프트|타워주차|주차타워', full_desc))

        parking_type = "자주"
        if has_jaju and has_machine:
            parking_type = "혼합"
        elif has_machine:
            parking_type = "기계"
        elif has_jaju:
            parking_type = "자주"

        total_parking = facility_info.get("totalParkingCount", 0)
        is_parking_possible = facility_info.get("isParkingPossible", False)
        is_not_allowed = bool(re.search(r'주차\s*불가|주차불가|주차\s*안됨', full_desc))
        parking_cars = 1 if (is_parking_possible or total_parking > 0) else 0

        if is_not_allowed:
            parking_cars = 0
        else:
            # 1순위: 무료 주차 대수 (예: 무료주차 1대, 무료 1대, 1대 무료)
            m_free = re.search(r'(?:무료\s*주차|주차\s*무료|무료)\s*[:：]?\s*([0-9]+)\s*대', full_desc) or re.search(r'([0-9]+)\s*대\s*무료', full_desc)
            if m_free:
                try:
                    parking_cars = int(m_free.group(1))
                except:
                    pass
            else:
                # 2순위: 개별 배정 주차 대수 (단 총 20대 같은 건물전체 주차 제외)
                for m in re.finditer(r'(총\s*)?(?:주차|자주식|기계식)\s*[:：]?\s*([0-9]+)\s*대', full_desc):
                    if not m.group(1):
                        try:
                            val = int(m.group(2))
                            if val <= 10:
                                parking_cars = val
                                break
                        except:
                            pass

        # 화장실
        toilet_type = "내부구분"
        if "외부 화장실" in desc or "외부" in desc:
            toilet_type = "외부구분"

        # 내부구조 자동 감지 (홀, 룸 개수, 테라스, 루프탑, 수도시설, 파티션)
        has_hall = bool(re.search(r'홀\b|홀\s*[+]|홀\s*및|홀\s*과|홀\s*1|업무홀|중앙홀|메인홀|홀형태|홀구조', full_desc))
        has_terrace = bool(re.search(r'테라스|단독테라스|야외테라스', full_desc))
        has_rooftop = bool(re.search(r'루프탑|옥상단독|옥상정원|옥상테라스', full_desc))
        has_water = bool(re.search(r'수도시설|수도\b|싱크대|탕비실|상하수도|급배수', full_desc))
        has_partition = bool(re.search(r'파티션|칸막이', full_desc))

        # 룸 개수 정밀 추출 (예: '룸 3개', '룸3', '3룸', '방 2개', '회의실 1개')
        room_count = 0
        r_match = (
            re.search(r'룸\s*[:：]?\s*([0-9]+)\s*개?', full_desc) or
            re.search(r'([0-9]+)\s*룸', full_desc) or
            re.search(r'방\s*[:：]?\s*([0-9]+)\s*개?', full_desc)
        )
        if r_match:
            try:
                room_count = int(r_match.group(1))
            except:
                pass

        if room_count == 0:
            rooms_found = re.findall(r'(?:회의실|대표실|임원실|미팅룸)\s*([0-9]+)\s*개?', full_desc)
            if rooms_found:
                try:
                    room_count = sum(int(x) for x in rooms_found)
                except:
                    pass

        has_room = room_count > 0 or bool(re.search(r'룸\b|개별\s*룸|회의실|미팅룸|대표실', full_desc))
        if has_room and room_count == 0:
            room_count = 1

        # ★ 지하철역: 1순위 매물 실제 좌표 기반 최단거리 역 / 2순위 특징->본문 내 최초 언급 역 (html 전체 검색 배제)
        simplified_subway = ""
        coords = article_detail.get("coordinates") or {}
        lat = coords.get("yCoordinate") or building_info.get("lat")
        lng = coords.get("xCoordinate") or building_info.get("lng")
        if lat and lng:
            simplified_subway = find_nearest_subway(lat, lng)
        if not simplified_subway:
            simplified_subway = extract_subway_from_text(feature, desc)

        # ★ 비고/비공개 메모는 사용자 요청에 따라 공란 유지 ("")
        memo_text = ""

        # 층수/총층 문자열 구성 (예: '3/4' 또는 'B1/4')
        if room_text and clean_total_floor:
            rf_display = f"{room_text}/{clean_total_floor}"
        elif room_text:
            rf_display = room_text
        elif clean_total_floor:
            rf_display = clean_total_floor
        else:
            rf_display = ""

        result = {
            "success": True,
            "articleId": article_id,
            "gu": gu_name,
            "dong": dong_name,
            "bonbun": bonbun,
            "bubun": bubun,
            "buildingName": final_building,
            "roomNumber": room_text,
            "floor": room_text or target_floor,
            "totalFloor": clean_total_floor or total_floor,
            "roomAndFloor": rf_display,
            "exclusiveArea": exclusive_pyeong,
            "contractArea": contract_pyeong,
            "deposit": deposit_man,
            "rent": rent_man,
            "maintenance": maintenance_man,
            "elevator": "TRUE" if has_elevator else "FALSE",
            "parkingType": parking_type,
            "parkingCars": parking_cars,
            "parkingNotAllowed": is_not_allowed,
            "toiletType": toilet_type,
            "roomCount": room_count,
            "hasRoom": has_room,
            "hasHall": has_hall,
            "hasTerrace": has_terrace,
            "hasRooftop": has_rooftop,
            "hasWater": has_water,
            "hasPartition": has_partition,
            "subway": simplified_subway,
            "realtorContact": "",
            "memo": memo_text
        }

        ARTICLE_CACHE[article_id] = result
        return result

fetcher = NaverRealEstateFetcher()

@app.get("/")
@app.get("/api")
@app.get("/api/index")
@app.get("/api/index.py")
@app.get("/api/naver-article")
@app.get("/naver-article")
@app.get("/{full_path:path}")
def handle_all_requests(request: Request, full_path: str = "", articleId: Optional[str] = None):
    target_id = articleId or request.query_params.get("articleId")
    if target_id:
        return fetcher.fetch_from_naver(target_id.strip())
    if "health" in full_path or request.url.path.endswith("health"):
        return {"status": "ok"}
    return {"message": "Naver Real Estate Proxy API is running", "path": full_path, "status": "online"}

import subprocess
import threading
import shutil
import time

def start_tunnel_thread():
    time.sleep(1.0)
    base_dir = os.path.dirname(os.path.abspath(__file__))
    ngrok_path = os.path.join(base_dir, "ngrok.exe")
    cloudflared_path = os.path.join(base_dir, "cloudflared.exe")

    # 1. ngrok 평생 고정 도메인 자동 실행
    if os.path.exists(ngrok_path) or shutil.which("ngrok"):
        exe_ngrok = ngrok_path if os.path.exists(ngrok_path) else (shutil.which("ngrok") or "ngrok.exe")
        try:
            logger.info("Configuring ngrok authtoken...")
            subprocess.run([exe_ngrok, "config", "add-authtoken", "3LxFlB6TjJZ1sKAm98jSraskDrr_23s83qpNTwEr92cgiaQtb"], capture_output=True)
            logger.info("Starting permanent ngrok tunnel on manifesto-cost-gambling.ngrok-free.dev...")
            subprocess.Popen([exe_ngrok, "http", "8888", "--url=manifesto-cost-gambling.ngrok-free.dev"])
            print("\n" + "="*65)
            print("★ [원트부동산 평생 고정 서버 정상 가동 완료!]")
            print("★ 평생 고정 주소: https://manifesto-cost-gambling.ngrok-free.dev")
            print("★ (이제 컴퓨터를 1,000번 껐다 켜도 주소가 영원히 바뀌지 않습니다!)")
            print("="*65 + "\n", flush=True)
        except Exception as e:
            logger.error(f"Error starting ngrok tunnel: {e}")

    # 2. cloudflared 보조 터널 (백업용)
    if os.path.exists(cloudflared_path) or shutil.which("cloudflared"):
        exe_cf = cloudflared_path if os.path.exists(cloudflared_path) else "cloudflared.exe"
        try:
            subprocess.Popen([exe_cf, "tunnel", "--url", "http://127.0.0.1:8888"])
        except Exception as e:
            pass

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8888))
    # cloudflared 터널 자동 실행
    threading.Thread(target=start_tunnel_thread, daemon=True).start()
    print(f"Starting server on port {port}...")
    uvicorn.run(app, host="0.0.0.0", port=port)
