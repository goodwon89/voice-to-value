"""분석 P1~P3: 일자형 제외·판단 보류·회사 범위·서술형·조직 연결·차트·리더 리포트·스냅샷·'-' 표시"""
import openpyxl
from playwright.sync_api import sync_playwright
URL = "http://localhost:4175/"; S = "/home/claude/v2v/qa/shots4"; T = "/home/claude/testdata/"
res, errs = [], []
def ok(c, n): res.append(("✓ " if c else "✗ ") + n)
def imp(pg, typ, key, title, start, end, f):
    pg.select_option("#li-t", typ); pg.fill("#li-k", key); pg.fill("#li-n", title); pg.fill("#li-d", start); pg.fill("input[aria-label='종료일']", end)
    pg.set_input_files(".an-import input[type=file]", [T + f]); pg.wait_for_selector("text=가져올 응답", timeout=30000)
    pg.click(f".an-import button:has-text('{key}로 가져오기')"); pg.click(".modal button:has-text('가져오기')")
    pg.wait_for_selector("text=가져오기 완료", timeout=60000); pg.click(".modal button:has-text('확인')")
def run(pg):
    pg.click("button:has-text('분석 실행')"); pg.wait_for_selector("[role=tab]:has-text('요약')", timeout=30000); pg.wait_for_timeout(300)
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR", accept_downloads=True)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
    pg.goto(URL); pg.evaluate("localStorage.clear();sessionStorage.clear()"); pg.reload()
    pg.fill("#emp", "ssiadmin"); pg.fill("#secret", "preview2027"); pg.click("button:has-text('본인 인증 및 시작')"); pg.wait_for_selector("text=진단 세션 관리")
    pg.click("nav.nav a:has-text('진단 분석')"); pg.wait_for_selector("h1:has-text('진단 분석')"); pg.click("summary:has-text('지난 진단 결과 가져오기')")
    imp(pg, "조직문화", "T26C", "[테스트] 상상인 2026 조직문화", "2026-06-23", "2026-07-13", "[테스트]상상인_2026_조직문화_실데이터.xlsx")
    imp(pg, "리더십", "T26L", "[테스트] 상상인 2026 리더십", "2026-06-23", "2026-07-13", "[테스트]상상인_2026_리더십_실데이터.xlsx")
    imp(pg, "조직문화", "T27C", "[테스트] 상상인 2027 조직문화", "2027-06-21", "2027-07-09", "[테스트]상상인_2027_조직문화_더미.xlsx")
    imp(pg, "리더십", "T27L", "[테스트] 상상인 2027 리더십", "2027-06-21", "2027-07-09", "[테스트]상상인_2027_리더십_더미.xlsx")
    pg.select_option("#an-c", "T27C"); pg.select_option("#an-l", "T27L"); pg.select_option("#an-pc", "T26C"); pg.select_option("#an-pl", "T26L")
    run(pg)
    k0 = pg.locator(".kpi-v").nth(3).inner_text()
    st = pg.locator("text=일자형 응답(같은 점수").inner_text(); ok("리더십 타인" in st, "요약: 일자형 건수 안내 — " + st[:60])
    # 일자형 제외
    pg.check("#an-ex"); run(pg)
    k1 = pg.locator(".kpi-v").nth(3).inner_text(); was = pg.locator(".kpi-s:has-text('일자형 포함 시')").count()
    ok(k1 != k0 and was >= 4, f"일자형 제외: 리더십 {k0} → {k1}, '포함 시' 표시 {was}개")
    ok("일자형 제외" in pg.locator(".banner").inner_text(), "결과 머리에 조건 표시")
    pg.screenshot(path=f"{S}/p1-summary-ex.png", full_page=True)
    # 판단 보류
    pg.click("[role=tab]:has-text('가설 검증')"); chips = [c.inner_text() for c in pg.locator("td .chip").all()]
    ok("판단 보류" in chips, "가설: 표본 적고 유의하지 않으면 판단 보류 " + str(chips))
    pg.screenshot(path=f"{S}/p1-hypo.png", full_page=True)
    # 서술형
    pg.click("[role=tab]:has-text('서술형')"); n = pg.locator(".an-text-card").count(); ok(n > 0, f"서술형 리더 카드 {n}개")
    pg.screenshot(path=f"{S}/p1-texts.png")
    # 회사별 차트(1개사라 산점도 안내)
    pg.click("[role=tab]:has-text('회사별')"); ok(pg.locator("text=2곳 이상일 때").count() == 1, "회사 1곳: 산점도 대신 안내")
    # 조직별 '-' 표시
    pg.click("[role=tab]:has-text('조직별')"); pg.click("button:has-text('본부 (')")
    ok(pg.locator("td:has-text('(본부 없음)')").count() > 0, "'-' 본부 → (본부 없음)")
    # 전년 대비 + 조직 연결
    pg.click("[role=tab]:has-text('전년 대비')"); pg.click(".tabs ~ .stack button.btn.xs:has-text('팀')")
    before = pg.locator("td:has-text('(이번 진단에 없음)')").count()
    sel = pg.locator(".an-links select").first; opts = sel.locator("option").all_inner_texts()
    target = next((o for o in opts if "플랫폼개발팀" in o), None)
    ok(target is not None, "연결 후보에 플랫폼개발팀")
    if target: sel.select_option(label=target)
    pg.wait_for_timeout(300)
    ok(pg.locator("text=연결됨").count() >= 1 and pg.locator("td:has-text('(이전:')").count() >= 1, "팀 연결 후 '(이전: …)'로 비교")
    ok(pg.locator(".an-dbar i").count() > 0, "변화 막대 표시")
    pg.screenshot(path=f"{S}/p2-trend-link.png", full_page=True)
    # 리더 리포트
    pg.click("[role=tab]:has-text('리더별')"); pg.locator("td .link-btn").first.click()
    pg.wait_for_selector("text=리더십 다면진단 개인 리포트")
    ok(pg.locator(".print-report .an-qlist li").count() >= 6, "리포트: 강점·보완·본인 높게 본 문항")
    pg.screenshot(path=f"{S}/p2-report.png", full_page=True)
    pg.emulate_media(media="print"); pg.screenshot(path=f"{S}/p2-report-print.png", full_page=True)
    ok(not pg.locator("header.hdr").is_visible(), "인쇄 시 헤더 숨김"); pg.emulate_media(media="screen")
    pg.click("button:has-text('분석 결과로 돌아가기')")
    # 엑셀
    with pg.expect_download() as d: pg.click("button:has-text('분석 엑셀 다운로드')")
    path = T + "[대외비]_상상인_27더미_vs_26실데이터_분석.xlsx"; d.value.save_as(path); wb = openpyxl.load_workbook(path)
    ok('서술형' in wb.sheetnames and wb['서술형'].max_row > 5, f"엑셀 서술형 시트 {wb['서술형'].max_row - 1}행")
    ok(any('일자형 포함 시' == c.value for c in wb['그룹요약'][1]), "엑셀 그룹요약에 일자형 포함 시 값")
    ok(any('(이전:' in str(r[1]) for r in wb['전년대비'].iter_rows(values_only=True)), "엑셀 전년대비에 연결 반영")
    # 스냅샷
    pg.fill("input[aria-label='스냅샷 이름']", "테스트 보고"); pg.click("button:has-text('스냅샷으로 저장')"); pg.wait_for_selector("text=스냅샷을 저장했습니다", timeout=30000)
    pg.select_option("select[aria-label='저장된 스냅샷']", index=1); pg.click(".an-snap button:has-text('열기')"); pg.wait_for_selector(".banner:has-text('스냅샷')", timeout=30000)
    ok(pg.locator(".kpi-v").nth(3).inner_text() == k1, "스냅샷 열기: 저장 시점 값 그대로")
    # 회사 범위(그룹 예시 데이터)
    pg.uncheck("#an-ex"); pg.select_option("#an-c", "C2026D"); pg.select_option("#an-l", "L2026D"); pg.select_option("#an-pc", ""); pg.select_option("#an-pl", "")
    run(pg); pg.click("[role=tab]:has-text('회사별')")
    ok(pg.locator(".an-chart svg circle.dot").count() == 3, "예시 3개사 회사 포지셔닝 산점도")
    pg.hover(".an-chart circle.dot >> nth=0"); ok(pg.locator(".an-tip").count() == 1, "점에 올리면 툴팁")
    pg.screenshot(path=f"{S}/p2-companies.png", full_page=True)
    pg.select_option("#an-co", "가상바이오"); run(pg)
    pg.click("[role=tab]:has-text('리더별')"); cos = set(t.split(" ")[0] for t in pg.locator("tbody tr td:nth-child(2)").all_inner_texts())
    ok(cos == {"가상바이오"}, f"회사 범위: 리더 소속 {cos}")
    pg.set_viewport_size({"width": 390, "height": 844}); pg.click("[role=tab]:has-text('요약')")
    ok(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "휴대폰 가로 넘침 없음")
    pg.screenshot(path=f"{S}/p3-mobile.png", full_page=True)
    b.close()
print("\n".join(res)); print("errors:", errs)
