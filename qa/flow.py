"""사용자·관리자 주요 흐름 화면 점검 (로컬 미리보기 모드)"""
import sys
from playwright.sync_api import sync_playwright

URL = "http://localhost:4173/"
OUT = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/v2v/qa/shots"
errors = []

def shot(page, name):
    page.screenshot(path=f"{OUT}/{name}.png", full_page=False)

def check_overflow(page, label):
    w = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    if w > 1:
        errors.append(f"[{label}] 가로 넘침 {w}px")

def run(width, height, theme, tag):
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": width, "height": height}, color_scheme=theme, locale="ko-KR")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(f"[{tag}] JS 오류: {e}"))
        page.on("console", lambda m: m.type == "error" and errors.append(f"[{tag}] console: {m.text}"))
        page.goto(URL)
        page.evaluate("localStorage.clear(); sessionStorage.clear()")
        page.reload()
        page.wait_for_selector("text=본인 인증")
        shot(page, f"{tag}-01-login"); check_overflow(page, f"{tag} login")

        # 최초 로그인
        page.select_option("#company", "상상인")
        page.fill("#emp", "2027001")
        page.fill("#secret", "900115")
        page.click("button:has-text('본인 인증 및 시작')")
        page.wait_for_selector("text=비밀번호를 정해 주세요")
        page.fill("#pw1", "Test2027a")
        page.fill("#pw2", "Test2027a")
        shot(page, f"{tag}-02-setpw")
        page.click("button:has-text('비밀번호 저장 후 시작')")
        page.wait_for_selector("text=안녕하세요")
        page.wait_for_selector("text=2027년 상상인그룹 리더십 진단")
        shot(page, f"{tag}-03-dashboard"); check_overflow(page, f"{tag} dashboard")

        # 조직문화 진단
        page.locator("article:has-text('조직문화 진단') button:visible:has-text('진단 시작하기')").first.click()
        page.wait_for_selector("text=정직한 응답 서약")
        shot(page, f"{tag}-04-oath")
        page.check(".pledge input")
        page.click("button:has-text('서약 완료 후 진단 시작')")
        page.wait_for_selector(".q")
        shot(page, f"{tag}-05-survey-top"); check_overflow(page, f"{tag} survey")
        # 일부만 응답 후 제출 → 미응답 안내
        groups = page.locator(".scale")
        n = groups.count()
        for i in range(n - 2):
            groups.nth(i).locator("button").nth(i % 6).click()
        page.click("button:has-text('결과 제출하기')")
        page.wait_for_selector("text=미답변 문항 안내")
        shot(page, f"{tag}-06-missing-alert")
        page.click(".modal-f button:has-text('확인')")
        page.wait_for_timeout(600)
        shot(page, f"{tag}-07-missing-scrolled")
        for i in range(n - 2, n):
            groups.nth(i).locator("button").nth(3).click()
        page.locator(".section-head").first.scroll_into_view_if_needed()
        shot(page, f"{tag}-08-section-head")
        page.click("button:has-text('결과 제출하기')")
        page.wait_for_selector("text=진단 결과 제출 확인")
        page.click("button:has-text('최종 결과 제출하기')")
        page.wait_for_selector("text=수고하셨습니다")
        shot(page, f"{tag}-09-success")
        page.click("button:has-text('대시보드로 돌아가기')")
        page.locator("article:has-text('조직문화 진단') .chip.ok:visible").first.wait_for()

        # 다면진단 (본인)
        page.locator(".target:has-text('본인') button:has-text('진단 시작하기')").click()
        page.check(".pledge input")
        page.click("button:has-text('서약 완료 후 진단 시작')")
        page.wait_for_selector("text=평가 대상 정보")
        shot(page, f"{tag}-10-multi-top")
        page.locator("textarea").first.scroll_into_view_if_needed()
        page.locator("textarea").first.fill("강점을 계속 유지해 주세요.")
        shot(page, f"{tag}-11-multi-text")
        # 목록으로 → 작성 중 경고
        page.click("button.back:has-text('진단 목록으로')") if page.locator("button.back:visible").count() else None
        if page.locator("text=작성 중인 응답은 저장되지 않습니다").count():
            page.click("button:has-text('목록으로 이동')")
        page.wait_for_selector("text=안녕하세요")

        # 로그아웃 → 관리자
        page.click("button[aria-label='로그아웃']")
        page.wait_for_selector("text=본인 인증")
        page.fill("#emp", "ssiadmin")
        page.fill("#secret", "preview2027")
        page.click("button:has-text('본인 인증 및 시작')")
        page.wait_for_selector("text=진단 세션 관리")
        page.wait_for_selector("text=진단 키 C2027")
        shot(page, f"{tag}-12-admin"); check_overflow(page, f"{tag} admin")
        page.locator(".list-item:has-text('C2027') button:has-text('참여 현황')").click()
        page.wait_for_selector("text=총 참여율")
        shot(page, f"{tag}-13-results"); check_overflow(page, f"{tag} results")
        page.click("button.back")
        page.locator(".list-item:has-text('L2027') button:has-text('수정 / 문항관리')").click()
        page.wait_for_selector("text=진단 상세 설정")
        shot(page, f"{tag}-14-edit"); check_overflow(page, f"{tag} edit")
        page.locator("text=진단 소배너 (섹션 헤더) 관리").scroll_into_view_if_needed()
        shot(page, f"{tag}-15-edit-banners")
        b.close()

import os
os.makedirs(OUT, exist_ok=True)
run(1366, 860, "light", "pc-light")
run(390, 844, "light", "m-light")
run(1366, 860, "dark", "pc-dark")
print("\n".join(errors) if errors else "오류·가로넘침 없음")
