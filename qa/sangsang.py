"""상상인 '26 실데이터 + '27 더미: 가져오기 → 분석 → 전년 대비 → 엑셀 (미리보기)"""
from playwright.sync_api import sync_playwright
URL = "http://localhost:4175/"; S = "/home/claude/v2v/qa/shots4"; T = "/home/claude/testdata/"
res, errs = [], []
def ok(c, n): res.append(("✓ " if c else "✗ ") + n)
def imp(pg, typ, key, title, start, end, files):
    pg.select_option("#li-t", typ); pg.fill("#li-k", key); pg.fill("#li-n", title)
    pg.fill("#li-d", start); pg.fill("input[aria-label='종료일']", end)
    pg.set_input_files(".an-import input[type=file]", [T + f for f in files]); pg.wait_for_selector("text=가져올 응답", timeout=30000)
    txt = pg.locator(".an-import").inner_text()
    pg.click(f".an-import button:has-text('{key}로 가져오기')"); pg.click(".modal button:has-text('가져오기')")
    pg.wait_for_selector("text=가져오기 완료", timeout=60000); m = pg.locator(".modal").inner_text(); pg.click(".modal button:has-text('확인')")
    return txt, m
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR", accept_downloads=True)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
    pg.goto(URL); pg.evaluate("localStorage.clear();sessionStorage.clear()"); pg.reload()
    pg.fill("#emp", "ssiadmin"); pg.fill("#secret", "preview2027"); pg.click("button:has-text('본인 인증 및 시작')"); pg.wait_for_selector("text=진단 세션 관리")
    pg.click("nav.nav a:has-text('진단 분석')"); pg.wait_for_selector("h1:has-text('진단 분석')"); pg.click("summary:has-text('지난 진단 결과 가져오기')")
    for args in [("조직문화","T26C","[테스트] 상상인 2026 조직문화","2026-06-23","2026-07-13",["[테스트]상상인_2026_조직문화_실데이터.xlsx"]),
                 ("리더십","T26L","[테스트] 상상인 2026 리더십","2026-06-23","2026-07-13",["[테스트]상상인_2026_리더십_실데이터.xlsx"]),
                 ("조직문화","T27C","[테스트] 상상인 2027 조직문화","2027-06-21","2027-07-09",["[테스트]상상인_2027_조직문화_더미.xlsx"]),
                 ("리더십","T27L","[테스트] 상상인 2027 리더십","2027-06-21","2027-07-09",["[테스트]상상인_2027_리더십_더미.xlsx"])]:
        txt, m = imp(pg, *args); ok("추가" in m, f"{args[1]} 가져오기: " + m.split("\n")[0][:60])
    pg.select_option("#an-c", "T27C"); pg.select_option("#an-l", "T27L"); pg.select_option("#an-pc", "T26C"); pg.select_option("#an-pl", "T26L")
    pg.click("button:has-text('분석 실행')"); pg.wait_for_selector("[role=tab]:has-text('전년 대비')", timeout=30000)
    for i, t in enumerate(["요약","회사별","가설 검증","핵심 문항","예외·자기인식","조직별","리더별","인구통계","전년 대비","데이터 점검"]):
        pg.click(f"[role=tab]:has-text('{t}')"); pg.wait_for_timeout(200)
        pg.screenshot(path=f"{S}/{i:02d}-{t.replace('·','_')}.png", full_page=True)
    with pg.expect_download() as d: pg.click("button:has-text('분석 엑셀 다운로드')")
    d.value.save_as(T + "[대외비]_상상인_27더미_vs_26실데이터_분석.xlsx"); ok(True, "분석 엑셀 저장")
    b.close()
print("\n".join(res)); print("errors:", errs)
