# 📵 No Algorithm

> **보고 싶은 영상만, 집중해서 보기.** · **Only the videos you want, watched with full focus.**
> 유튜브 알고리즘(홈 추천, 관련 영상, 쇼츠, 댓글, 알림) 없이, 내가 고른 영상 하나에만 집중할 수 있는 모바일 퍼스트 PWA입니다.
> A mobile-first, distraction-free YouTube focus player & study timer — no recommendations, no Shorts, no comments, no notifications. Free, offline-ready PWA in 9 languages.

| | |
| --- | --- |
| 🌐 **라이브 데모 / Live demo** | https://noalgorithm.pages.dev/ |
| 📦 **저장소 / Repository** | https://github.com/changelab120/No-Algorithm |
| 🐞 **피드백 · 버그 제보 / Feedback** | https://github.com/changelab120/No-Algorithm/issues/new |
| 🗂️ **소스 / Source** | 이 폴더 (`index.html` · `css/` · `js/` · `sw.js` · `manifest.webmanifest`) |

빌드 도구(`node`/`npm`)가 필요 없는 **순수 HTML5 + CSS3 + Vanilla JS(ES Modules)** 정적 웹앱이라, 파일을 그대로 정적 호스팅(GitHub Pages 서브패스 `/No-Algorithm/` 포함)에 올리면 바로 동작합니다. 모든 경로는 `./` 상대 경로입니다.

---

## v1.6.0 — 전연령 리뉴얼 · 글자 크기 · 뒤로가기 가드 보강 · 저작권 0% 배경음 3종 · 스케치 네오 브루탈리즘

- 🔠 **글자 크기 (보통 / 크게 / 아주 크게)** — 설정 ① 화면 묶음에서 고르면 `html[data-font-scale]` zoom(1 / 1.15 / 1.3)으로 글자·버튼을 한 번에 키웁니다(`settings.fontScale`). 작은 보조 글씨는 최소 12px로 올리고 보조 회색(`--text-3`) 명암 대비를 높였으며, 첫 화면 기능 카드는 모바일 2열(좁으면 1열)로 바꿨습니다.
- 🏷️ **상단 버튼 한글 이름표** — 아이콘만 있던 상단 버튼을 **보상 · 사용법 · 언어**로 표시하고, 실수로 바뀌기 쉬웠던 테마 토글은 설정 ① 안으로 옮겼습니다.
- 📖 **사용법(튜토리얼) 5단계** — 링크 복사 3단계 → 재생·집중 타이머 → 시간 표시 메모·보관함 → 보상 점수·배경음 → 선택(무료 API 키 발급 4단계·CSV/OPML 구독 목록 옮기기 4단계, 검증한 직통 링크 포함).
- 🇰🇷 **용어 한글화** — 리워드→보상 점수, 피드→구독 채널, 타임스탬프→시간 표시 메모, 포모도로→집중 타이머, `0P`→`0점`, "광고 스킵용 잠금 해제"→"잠시 화면 열기 (광고 건너뛰기)". 9개 언어 i18n 키도 함께 바꾸고, 번역이 없는 새 문구는 영어로 폴백합니다.
- 🔍 **검색 탭 개편** — 맨 위 큰 검색창 + **유튜브 검색으로 바로 열기** + 추천 주제 빠른 검색 8개 + 링크 복사 안내. API 키·프록시 입력 벽은 **고급 설정 (개발자용)** 아코디언 안의 4단계 안내(projectcreate → library/youtube.googleapis.com → credentials → 설정에 붙여넣기)로 접었습니다.
- 📡 **구독 채널 탭 개편** — 깔끔한 채널 입력창(placeholder 잘림 수정) + 추천 채널 원클릭 추가. CSV·OPML 가져오기와 API 전체 목록 안내는 **고급 기능 펼치기** 아코디언(takeout.google.com 4단계 안내)으로 접었습니다.
- ⚙️ **설정 4묶음 아코디언** — ① 화면·글자 크기·화면색(테마) ② 언어·사용법·문의 ③ 배경음·알림 ④ 고급 설정(검색용 출입증·프록시, 백업, 빨간 경고의 데이터 초기화). **문의하기 (구글 폼)** 버튼은 `window.CONTACT_FORM_URL` 상수로 준비했고, 주소가 비어 있으면 가짜 주소 대신 준비 중 안내를 띄웁니다.
- 🎵 **저작권 0% 배경음 3종** — WebAudio 절차 합성으로 **모닥불(10점) · Lo-fi 음악(20점) · 엠비언트 음악(30점)** 추가(기본 빗소리·화이트 노이즈 무료, 브라운 60점·카페 100점 유지). 잠긴 소리는 10초 미리듣기 버튼으로 들어 볼 수 있습니다. 외부 오디오 파일 0개, 용량 0KB.
- ⬅️ **뒤로가기 가드 재무장** — 첫 사용자 제스처(pointerup/touchend/click/keydown) 때 활성화가 실린 기본 히스토리 항목을 한 번 더 쌓고, CloseWatcher를 제스처마다 다시 무장합니다. 어떤 탭에서 눌러도 뒤로가기는 이전 탭 → 마지막에 종료 확인 모달로 동작하며, 모바일 브라우저가 탭을 닫지 못하게 막는 OS 정책은 그대로입니다.
- 🖼️ **스케치 테마 = 흑백 모던 네오 브루탈리즘** — 1~1.5px 검정 윤곽선, 3px(카드)·2px(버튼) 하드 오프셋 그림자, 누르면 2px 들어가는 프레스 효과, 직선 모서리. 유색 포인트 없이 흑백이며 오류 문구만 붉게 유지합니다.
- 📱 **세로 고정(PWA)** — `manifest.webmanifest`의 `orientation`을 `portrait`로 바꿔 홈 화면에 설치한 PWA가 세로로 고정됩니다(일반 브라우저 탭은 OS 자동 회전 설정을 따릅니다).
- 📦 **버전** — `APP_VERSION = 1.6.0`, Service Worker `v1.6.0`, JSON-LD `softwareVersion 1.6.0`·`dateModified 2026-12-31`.

---

## v1.5.7 — 첫 방문 기본 테마 라이트 · Android 뒤로가기 종료 확인(CloseWatcher) · 도메인 noalgorithm.pages.dev

- ☀️ **첫 방문 기본 테마 = 라이트** — `index.html`의 `<html data-theme="light">`, 첫 페인트 전 테마 스크립트, `js/storage.js`의 `defaultSettings().theme`·`sanitizeSettings()` 기본값을 `sketch` → `light`로 바꿨습니다. v1.3~v1.5.6의 스케치 기본값 시절에 저장된 상태 중 설정에서 테마를 직접 고른 적이 없는(`themeChosen !== true`) 스케치 상태는 `loadState()`에서 한 번만 라이트로 옮기고(`lightDefault`), 설정·상단 토글에서 직접 고른 테마는 `themeChosen = true`로 기록해 다시 바뀌지 않습니다. 축하 화면·인증서·폭죽의 폴백 기본값도 라이트로 맞췄습니다.
- ⬅️ **Android 뒤로가기 첫 입력에서도 종료 확인 모달** — Chrome for Android는 사용자가 페이지를 만지기 전에 `pushState`로 넣은 히스토리 항목을 뒤로가기에서 건너뛰기 때문에(history manipulation intervention), 새로 연 직후 처음 누른 뒤로가기가 종료 확인 모달 없이 곧바로 탭/PWA를 닫았습니다. `js/nav.js`가 앱이 맨 아래(추가 탭·플레이어·대화상자 없음)일 때만 `CloseWatcher`를 무장해 Android 뒤로가기를 닫기 요청(close request)으로 먼저 받아 `앱을 종료하시겠습니까?` 모달과 무작위 동기 문구를 띄웁니다. 다른 탭·플레이어·모달이 열리면 해제해 뒤로가기가 안쪽 화면부터 닫도록 두었고, CloseWatcher가 없는 브라우저는 기존 히스토리 가드가 그대로 동작합니다. `종료`는 가드 항목까지 건너뛰어(뒤로 2칸) 실제 이전 페이지로 나가고 나가는 동안 모달이 다시 뜨지 않습니다.
- 🌐 **도메인 교체** — `canonical`·`og:url`·`og:image`·`twitter:image`·JSON-LD(`url`·`image`·`screenshot`·`publisher.url`)·`sitemap.xml`·`robots.txt`의 주소를 실제 배포 주소 `https://noalgorithm.pages.dev/`로 바꿨습니다. GitHub 저장소·이슈 링크는 그대로입니다.
- 📦 **버전** — `APP_VERSION = 1.5.7`, Service Worker `v1.5.7`, JSON-LD `softwareVersion 1.5.7`·`dateModified 2026-12-31`.

---

## v1.5.6 — 포모도로 포인트 10분당 +1P (10분 미만 0P) · 10분 미만 안내 · 종료 모달 확인

- ⏱️ **포모도로 포인트 규칙 변경** — 짧은 테스트·커스텀 타이머(예: 30초·1분)를 끝내도 똑같이 붙던 완주 보너스를 없애고, **실제 집중한 시간 10분마다 +1P**(내림 계산)로 바꿨습니다. 30초 → 0P, 9분 59초 → 0P, 10분 → 1P, 25분 → 2P, 50분 → 5P. `js/timer.js`가 세션의 실제 집중 초(`sessionSec`, 일시정지 제외·+5m/−5m 반영)를 넘기고 `js/rewards.js`의 `pomodoroPoints(elapsedSec)`가 `Math.floor(sec / 600)`로 계산합니다. 되찾은 시간(savedSec)과 세션 기록은 실제 집중 시간 그대로 쌓입니다.
- 💬 **10분 미만 세션 안내** — 10분 미만이면 완료 토스트에 `집중 완료! 10분 미만이라 포인트는 적립되지 않아요. N분 휴식 시간이에요.`를 보여 주고, 완주 축하 화면의 포인트 칩도 `+0P` 대신 `10분 미만 · 포인트 미적립`으로 표시합니다. 10분 이상 세션은 `집중 완료! +N P · N분 되찾았어요. N분 휴식 시간이에요.`로 받은 포인트를 그대로 보여 줍니다.
- 🧾 **포인트 산정 기준 9개 언어 갱신** — 명예의 전당·리워드 시트의 4칩 중 포모도로 칩을 `포모도로 10분당 +1P`로 바꾸고, 튜토리얼 4단계·리워드 요약 문구도 같은 규칙으로 고쳤습니다(옛 완주 보너스 문구 잔존 0건, 8개 로케일 938키 동일). 집중 시청 1분 +1P는 그대로이며, 영상을 보면서 포모도로를 함께 돌리면 두 규칙이 각각 따로 쌓입니다(영상 재생 중에만 시청 포인트, 타이머는 10분마다).
- 🚪 **종료 확인 모달 점검** — v1.5.5의 `앱을 종료하시겠습니까?` 모달과 그 아래 작은 무작위 동기 문구(`js/exit-quotes.js`, 9개 언어×10개)를 390×844 화면에서 다시 확인했습니다. 제목보다 작고 또렷한 13px 문구로 깨짐 없이 표시됩니다.
- 📦 **버전** — `APP_VERSION = 1.5.6`, Service Worker `v1.5.6`, JSON-LD `softwareVersion 1.5.6`.

---

## v1.5.5 — 타이머·메모 미니 버튼 · 1분 튜토리얼 · 뒤로가기 스택과 종료 확인 · 명예의 전당 순위 수정

- 🎛️ **재생 컨트롤 미니 버튼 2개** — 플레이어 컨트롤 카드의 `-10s · Play · +10s · 배속 · 전체화면` 아래에 **집중 타이머**(타이머 아이콘 + 실행 중 남은 시간·펄스 강조)와 **타임스탬프 메모**(노트 아이콘 + 메모 개수 배지) 미니 버튼을 추가했습니다. 누르면 각각 `#focus-timer` 타이머 카드 / `#timestamp-notes` 메모 카드로 부드럽게 스크롤하고 카드를 강조(`pulse`)하며, 메모 버튼은 메모 입력창까지 포커스합니다. 360~390px 좁은 화면에서도 두 버튼이 한 줄에 나란히 들어가도록 두 줄 구성을 다듬었고 다크·라이트·스케치 3테마에 맞췄습니다.
- 🏆 **명예의 전당 순위 건너뜀 버그 수정(11 → 13)** — 원인은 `mergeMyEntry()`가 내 카드를 상위 12위 밖에 고정 표시할 때 `slice(0, limit - 1)`로 12위를 잘라내고 내 카드(실제 13위)를 붙였기 때문이었습니다. 이제 상위 12명(1~12위)을 그대로 두고 내 카드를 실제 순위(예: 13위)로 아래에 고정하며, 순위 차이가 크면 `⋯` 구분선을 넣습니다.
- 📋 **포인트 산정 기준을 앱 안에 투명하게 표시** — `POINT_RULES`에서 직접 만들어내는 4칩(집중 시청 1분당 +1P · 타임스탬프 메모 1개당 +2P · 영상 완주 +10P · 포모도로 10분당 +1P)을 **명예의 전당**과 **리워드 시트**에 똑같이 표시합니다(9개 언어).
- 👁️ **명예의 전당 예시 데이터 숨기기 토글** — `source: 'demo'` 표시는 그대로 정직하게 유지하면서, `예시 데이터 숨기기 / 예시 데이터 보기` 버튼(선택 `localStorage` 저장)으로 내 카드만 따로 볼 수 있습니다.
- ⬅️ **Android 뒤로가기 내비게이션 스택 + 종료 확인 모달** — `js/nav.js`가 History API(`pushState`/`popstate`)로 탭 전환·플레이어 진입·모든 `<dialog>`(요금제·명예의 전당·약관·리워드·폴더·API 키·튜토리얼 등)·완주 축하 오버레이를 스택으로 관리합니다. **뒤로가기 1번 = 열린 창 닫기 → 이전 탭 → 플레이어 닫기 → 맨 처음 화면에서 `앱을 종료하시겠습니까?` 종료 확인 모달**. 닫기(X)·Escape·바깥 터치·코드로 닫을 때도 히스토리에서 한 칸씩 정리해 죽은 항목이 남지 않습니다. 종료 모달에는 9개 언어별 10개씩 총 90개의 짧은 동기 문구 중 하나가 매번 무작위로 나오고, **계속 집중하기**(기본) / **종료**(`window.close()` 시도 후 안 되면 안내 토스트) 버튼이 있습니다.
- ❓ **상단 튜토리얼 버튼 · 1분 튜토리얼 시트** — 헤더 오른쪽에 `?` 도움말 버튼을 추가했습니다(좁은 360~480px 화면에서는 아이콘 버튼 40px·언어 선택기 축소·브랜드 부제 숨김으로 헤더가 넘치지 않게 조정). 튜토리얼은 아이콘·번호·6단계(채널 추가 & 피드 · 집중 시청 · 타이머 & 메모 · 포인트 & 명예의 전당 · 검색(API 키 선택) · 설치 & 뒤로가기)와 하단 **채널 등록하러 가기** CTA로 구성되며 9개 언어로 번역됩니다.
- 🔎 **기술 SEO 보강** — JSON-LD `WebApplication`을 `softwareVersion 1.5.5`·`dateModified`·`author/publisher: No Algorithm`·9개 언어 `inLanguage`·무료 `offers`·`sameAs`로 정비하고 `robots` 메타·`sitemap` 링크를 추가했습니다. `sitemap.xml` `lastmod` 2026-12-28, `robots.txt` 그대로. 검색엔진 인증 메타는 가짜로 넣지 않고 HTML 주석 자리표시만 남겼습니다.
- 🌐 **9개 언어** — 새 미니 버튼·튜토리얼·종료 모달·포인트 규칙·예시 데이터 토글 문구 31개 키와 기존에 빠져 있던 백색소음 해금 안내 1개 키를 8개 로케일에 모두 추가했습니다(사전 키 904 → 936개, 8개 로케일 동일).
- 📦 **버전** — `APP_VERSION = 1.5.5`, Service Worker `v1.5.5`(새 `js/nav.js`·`js/exit-quotes.js` 프리캐시 포함).

---

## v1.5.4 — 채널 등록 오류 수정 · 한 번에 여러 채널 일괄 등록

- 🛠️ **채널 등록 오류의 실제 원인** — 주소 파싱(`https://youtube.com/@handle?si=…`, `www.` 없음, `m.youtube.com`, `/videos`, `@handle`, `UC…`)은 정상이었지만, v1.5.3이 쓰던 공개 CORS 릴레이 3곳이 **모두 죽어 있었습니다**. 2026-12-28 실측: `api.allorigins.win/raw`·`/get` → HTTP 500·502·520·타임아웃 반복, `api.codetabs.com/v1/proxy` → 521, `corsproxy.io` → 401 `A valid API key is required`. 그래서 주소가 맞아도 항상 "피드를 불러오지 못했어요. 설정에서 Cloudflare Worker 프록시 URL을…"만 떴습니다.
- 🔁 **살아 있는 릴레이로 교체(실측 200 OK만)** — 1순위 `https://proxy.cors.dev/<URL>`(키 불필요, GET/HEAD, 600 req/min/IP, 6 MiB, 30 s 상한 — YouTube RSS 25 KB·채널 HTML 1.37 MB 모두 200 OK·ACAO 확인), 2순위 `api.rss2json.com/v1/api.json?rss_url=…`(YouTube 채널 페이지 URL도 변환해 `feed.link`의 `/channel/UC…`로 핸들을 확인 — 200 OK), 3순위 Piped API(`pipedapi.ducks.party/channel/UC…` — 200 OK, CORS `*`), 마지막으로 내 YouTube Data API 키. 죽은 프록시는 폴백에서도 제거했습니다.
- 💬 **정확한 원인별 오류 메시지** — 잘못된 주소(지원 형식 안내) · 존재하지 않는 채널(404 → "채널을 찾지 못했어요") · 공개 릴레이 장애(어느 릴레이가 어떤 사유로 실패했는지 `cors.dev: HTTP 500`처럼 표시 + API 키 안내) · 내 API 키 오류(키·사용 설정·사이트 제한·할당량별 문구)를 구분합니다(9개 언어).
- 📚 **여러 채널 한 번에 등록(일괄 등록)** — 입력창을 여러 줄 `<textarea>`로 바꿨습니다. 한 줄에 하나씩 또는 쉼표로 구분해 붙여넣고 **등록(Enter)**을 누르면 `1/3 등록 중… (주소)` 진행을 보여 주며 순서대로 자동 등록합니다(1개만 넣어도 기존처럼 Enter로 바로 등록, Shift+Enter는 줄바꿈). 결과는 `일괄 등록 결과 · 2개 등록 성공 · 1개 이미 등록됨 · 1개 실패`와 항목별 성공·중복·실패 원인으로 표시하고, 실패한 주소는 입력창에 남겨 재시도할 수 있게 했습니다.
- 📄 **YouTube 구독 목록 CSV·OPML 불러오기** — `CSV·OPML 구독 목록 불러오기` 버튼으로 YouTube Takeout `subscriptions.csv`(Channel Id, Channel Url, Channel Title), OPML(`xmlUrl=…channel_id=UC…`), TXT를 읽어 같은 일괄 등록으로 넘깁니다. CSV/OPML에 채널 ID(`UC…`)가 있으면 페이지 확인 없이 바로 등록하고, 중복은 다시 가져오지 않고 "이미 등록됨"으로 셉니다.
- 🔑 **내 YouTube API 키가 있으면 릴레이 없이 바로 등록** — `channels.list?part=snippet&forHandle=@handle`로 `UC…` ID와 제목을 확인한 뒤 `playlistItems.list`(업로드 재생목록 `UU…`, 50개씩)로 영상 목록을 채우는 경로를 추가했습니다(키는 브라우저에서 googleapis.com으로만 전송). 키 오류는 정확한 사유로 알려 줍니다. Worker 프록시의 허용 파라미터에 `forHandle`도 추가했습니다.
- 🧪 **실측 검증** — 윤정님이 보내온 `https://youtube.com/@hyjaeho?si=0EdKB-mFsD2wvQNM` → `양재호`(`UClVEqUPpZFa082_0gJTW9Nw`, 일반 7 + 쇼츠 8), `https://youtube.com/@bigstarsam?si=Mzv8XgVZ9H7S1YSu` → `최태성TV`(`UC0MVv0wGYB078pISgHFwhzQ`) 등록 성공. 두 주소를 한 번에 붙여넣은 일괄 등록도 실제 네트워크에서 성공했습니다(성공·중복·실패 혼합 테스트 포함, 콘솔 오류·404 0건).
- 🌐 **9개 언어** — 새 안내·오류·일괄 등록 문구를 ko 포함 9개 언어에 추가했습니다(사전 키 886 → 904개, 8개 로케일 키 세트 동일).
- 📦 **버전** — `APP_VERSION = 1.5.4`, Service Worker `v1.5.4`.

---

## v1.5.3 — 주황 아이콘 · 채널 전체 불러오기 · 요금제/약관 안내

- 🧡 **앱 아이콘·헤더 로고 교체 (주황 링)** — 원본 이미지(노란 배경 `#FDE047` + 주황빛 빨강 끊어진 원 `#FF4F1E` + 검정 재생 삼각형 `#111111` + `no algorithm` 워드마크)에서 `icons/icon-512.png`, `icon-192.png`, `apple-touch-icon.png`, `icon-maskable-512.png`(같은 노란 패딩, 내용 70%로 축소해 80% 안전 원 안에 완전히 들어감), `favicon-32.png`(심볼 크롭 64×64), `icon.svg`(주황 호+검정 삼각형 벡터), `og-image.png`(좌측 타일만 교체)를 모두 다시 만들었습니다. 헤더 인라인 SVG 로고 `#i-logo`도 노란 둥근 사각형 + 주황 호 + 검정 재생으로 통일해 스케치·라이트·다크 테마 모두에서 보입니다.
- 📡 **구독 피드: 쇼츠 포함/제외 토글** — YouTube RSS(`videos.xml`)는 정책상 최신 15개만 제공합니다. 이제 RSS의 쇼츠(`/shorts/`, `#shorts`)를 제외하지 않고 `isShort`로 표시해 두고, 피드 상단 **쇼츠 제외 / 쇼츠 포함** 세그먼트로 즉시 바꿔 볼 수 있습니다(기본은 제외, 설정에 저장). 최태성TV(`@bigstarsam`) 실측: RSS 15개 = 일반 6개 + 쇼츠 9개 → 기본 6개, 쇼츠 포함 시 15개(Shorts 배지 9개).
- ▶️ **전체 연속 재생 (UU 업로드 재생목록, API 키 불필요)** — 채널 ID `UC…`의 앞 두 글자를 `UU…`로 바꾼 **업로드 재생목록**을 YouTube IFrame Player에 `listType=playlist&list=UU…`로 넘겨, API 키 없이 채널 전체를 오래된 순서대로 이어서 재생합니다. 채널 카드의 **전체 연속 재생** 버튼으로 시작하고, 재생 중에는 `재생목록 n/N` 칩과 현재 영상 제목이 갱신되며, 재생된 영상은 보관함(학습 중)에 기록되고 임베드 금지(오류 101/150) 영상은 자동으로 다음 영상으로 넘어갑니다(연속 8개 실패 시 안내). 실측: 최태성TV 업로드 재생목록(`UU0MVv0wGYB078pISgHFwhzQ`, 전체 3,598개)에 대해 임베드 플레이어가 200개 영상 ID와 제목을 반환했고(플레이어가 한 번에 적재하는 창 200개), 앱은 `재생목록 n/200`으로 표시합니다. 그 이후 구간은 YouTube 임베드 플레이어의 재생목록 이어 재생 동작을 따릅니다.
- 📥 **내 YouTube API 키로 채널 전체 목록 불러오기 (50개씩)** — 설정 탭의 **YouTube Data API v3 키**(localStorage에만 저장)를 넣으면 채널 카드의 **전체 목록 불러오기**가 Google `playlistItems.list`를 브라우저에서 직접 호출해 50개씩 불러옵니다. `더 불러오기 (50개씩)`으로 `nextPageToken`을 이어 받고, 끝까지 불러오면 안내를 표시합니다. 키가 없으면 호출하지 않고 안내만 보여 주며, 할당량 초과·잘못된 키·키 제한 오류를 한국어 메시지로 구분합니다.
- 💳 **요금제 안내 (Plans)** — 설정 화면 맨 위 카드(**요금제 보기**)와 하단 푸터 **요금제**로 여는 시트입니다. **FREE ₩0**(현재 제공 중: 핵심 집중 시청 기능 전부·무광고, YouTube Premium 로그인 시청 지원(무료 기본), 9개 언어·3테마, 구독 피드·전체 연속 재생, 보관함·노트·타이머·리워드, 로컬 백업)와 **PLUS**(출시 전 사전 수요 확인 — ₩3,900/월, 연간 ₩29,000/년 권장 초안: 백색소음·집중 배경음 믹서, 기기 간 클라우드 동기화, 무제한 통계·기록, 대기열 프리셋)를 비교합니다. **실제 결제는 없고, 가짜 결제 폼도 두지 않았습니다.** 출시 알림은 GitHub Issues 새 이슈(제목·본문 미리 채움)로만 접수합니다.
- 📜 **개인정보처리방침 · 이용약관 · YouTube API Services 고지** — 하단 푸터와 `설정 → 약관 및 개인정보`에서 3개 탭 시트로 엽니다(강제 팝업 없음). 서버·계정 없이 `localStorage`에만 저장한다는 점, API 키는 로컬에만 있고 검색·전체 목록 불러오기 때 Google에만 전송된다는 점, 외부 요청(YouTube IFrame Player `youtube-nocookie.com`·RSS·공개 CORS 릴레이), 추적·자체 광고 없음, 지우는 방법, 콘텐츠 권리·광고 강제 차단 없음, YouTube 이용약관(`https://www.youtube.com/t/terms`)과 Google 개인정보처리방침(`https://policies.google.com/privacy`) 적용을 9개 언어로 정리했습니다.
- 🌐 **9개 언어** — 새 피드·재생목록·요금제·약관 문구를 ko 포함 9개 언어에 모두 추가했습니다(사전 키 796 → 886개, 8개 로케일 키 세트 동일).
- 📦 **버전** — `APP_VERSION = 1.5.3`, Service Worker `v1.5.3`.

---

## v1.5.2 — 새 앱 아이콘 · 한국어 스케치 테마 깔끔한 폰트

- 🎨 **앱 아이콘 교체** — 노란 배경(`#FEDD2C`) + 청록색 끊어진 원(`#009C77`) + 검정 재생 삼각형 + `no algorithm` 워드마크 디자인으로 `icons/icon-512.png`, `icon-192.png`, `icon-maskable-512.png`(80% 안전 영역 + 같은 노란색 패딩), `apple-touch-icon.png`, `favicon-32.png`, `icon.svg`와 `og-image.png`를 새로 만들었습니다. 작은 파비콘은 심볼(청록 원+검정 재생)만으로 크게 배치해 가독성을 지켰습니다.
- ✍️ **한국어 + 스케치 테마 폰트** — `html[lang="ko"][data-theme="sketch"]`에서만 Pretendard → Noto Sans KR/CJK KR → Apple SD Gothic Neo → Malgun Gothic 순의 깔끔한 한글 고딕 스택을 명시해 픽셀(비트맵) 폴백을 막았습니다. 다른 언어·다크·라이트 테마는 그대로입니다.
- 📦 **버전** — `APP_VERSION = 1.5.2`, Service Worker `v1.5.2`.

---

## v1.5.1 — 브랜드명 변경: No Algorithm

- ✏️ **브랜드명 교체** — 앱 이름을 **No Distraction → No Algorithm**으로 바꿨습니다. `<title>`·메타·Open Graph·Twitter Card·JSON-LD·헤더·푸터·`manifest.webmanifest`·`offline.html`·9개 언어 UI 문구(i18n)·인증 카드 워터마크/타이틀·마크다운 내보내기 제목·공유 문구·`og-image.png`까지 모두 반영했습니다.
- 🔒 **기존 데이터 보존** — `localStorage` 키(`no-distraction:v1`, `no-distraction:lang`, `no-distraction:hall:v1`), Service Worker 캐시 접두사, 백업 JSON의 `app: "no-distraction"` 식별자는 기존 사용자의 보관함·노트·리워드·백업 가져오기가 그대로 유지되도록 바꾸지 않았습니다.
- 🏷️ **내보내기 파일명** — 새로 내려받는 인증 이미지·메모·아카이브·백업 파일은 `no-algorithm-…` 이름으로 저장됩니다.
- 📦 **버전** — `APP_VERSION = 1.5.1`, Service Worker `v1.5.1`.

---

## v1.5.0 — 9개 언어 · 명예의 전당 · 광고 스킵 UX · SEO

- 🌍 **9개 언어 전환 (i18n)** — `ko` 한국어 · `en` English · `zh` 简体中文 · `hi` हिन्दी · `es` Español · `fr` Français · `pt` Português · `ja` 日本語 · `id` Bahasa Indonesia. 헤더의 `🌐 KO ▾` 드롭다운과 **설정 → 화면 → 언어**에서 즉시 전환되며, `<html lang>`·제목·하단 탭·버튼·입력 placeholder·모달·토스트·타이머·리워드·뱃지·칭호·인증카드(Canvas)·마크다운 내보내기·알림·`offline.html`까지 실시간 반영됩니다. 첫 방문 시 `navigator.language`(`ko*`→ko, `zh*`→zh, `hi*`→hi, `es*`→es, `fr*`→fr, `pt*`→pt, `ja*`→ja, `id*`→id, 그 외→**en**)로 자동 선택되고 선택값은 `localStorage`(`no-distraction:lang`)에 저장됩니다. 언어를 바꿔도 시청 기록·구독·노트·스트릭·포인트·테마는 초기화되지 않습니다. 번역 사전은 `js/locales/*.js`(8개 언어 × 796키), 엔진은 `js/i18n.js`.
- 🏆 **명예의 전당 (Hall of Fame)** — 리워드 화면의 **명예의 전당 열기** 버튼과 **기록 탭** 헤더에서 엽니다. 필터: `🌍 Global` + 9개 언어와 1:1인 9개 월드(`🇰🇷 한국 월드` · `🇬🇧 English` · `🇨🇳 中文` · `🇮🇳 India` · `🇪🇸 Español` · `🇫🇷 Français` · `🇧🇷 Brasil` · `🇯🇵 日本` · `🇮🇩 Indonesia`). GitHub Pages는 서버/DB가 없는 정적 호스팅이므로 **`Preview / Demo data — live sync coming soon`** 배지를 항상 표시하고 데모 데이터임을 분명히 밝힙니다. 내 카드(You)는 이 브라우저 `localStorage`의 실제 기록(집중 시간·연속 기록·포인트)과 닉네임·월드 설정으로 만들어져 해당 월드와 Global에 함께 표시됩니다. 데이터는 어댑터 **`js/leaderboard.js`**(`fetchBoard` / `setLeaderboardAdapter`)로 분리되어 있어 Supabase·Firebase·Cloudflare D1만 연결하면 실시간 글로벌 랭킹으로 전환됩니다.
- 🔓 **집중 잠금 · 광고 스킵 UX 수정** — ① 잠금 ON/OFF 시 플레이어를 **재로드하지 않습니다**(이전에는 iframe을 다시 만들어 광고가 처음부터 다시 재생됐습니다). 이제 오버레이 CSS만 토글합니다. ② 잠금 중에도 **플레이어 오른쪽 아래 35%×30% 영역에 Skip Ad 컷아웃**이 열려 있어 유튜브의 `광고 건너뛰기` 버튼을 직접 누를 수 있고, 플레이어 우측 상단의 **`광고 스킵용 잠금 해제`** 1탭 토글로 일시 해제/재잠금도 가능합니다. ③ YouTube 자체 광고(2연속 포함)는 공식 정책상 앱에서 강제 차단할 수 없고, 브라우저에 YouTube Premium 계정으로 로그인하면 광고 없이 시청할 수 있다는 안내를 시청 화면·설정에 9개 언어로 표기합니다(광고 우회/차단 기능은 없습니다).
- 🐞 **피드백 버튼** — 설정 → 앱 → **피드백 · 버그 제보 → 피드백 보내기** (`https://github.com/changelab120/No-Algorithm/issues/new`, 새 탭).
- 🔎 **무료 SEO 세트** — 최적화 `<title>`/`description`, `canonical`, Open Graph·Twitter Card(`og-image.png` 1200×630), Schema.org `WebApplication` JSON-LD(`price: "0"`, `inLanguage` 9개, `applicationCategory: "ProductivityApplication"`), `robots.txt`, `sitemap.xml`, `<h1>` 1개.

---

## 주요 기능

| 기능 | 설명 |
| --- | --- |
| 🎯 **집중 시청 플레이어** | `youtube-nocookie.com` 임베드 + YouTube IFrame API. `watch?v=`, `youtu.be/`, `shorts/`, `live/`, `embed/` 링크와 공유 텍스트에서 Video ID 자동 추출, `t=` 타임스탬프 인식 |
| 🔒 **집중 잠금** | 플레이어 위에 터치 차단 레이어를 씌워 유튜브 앱·외부 링크로 튕기는 탭을 막음. 재생이 멈춰 있을 때는 가운데 재생 버튼이 유튜브 플레이어로 바로 전달돼 모바일에서도 탭 한 번으로 재생됨(가장자리 링크 영역은 계속 차단). 필요할 때만 "집중 잠금"을 끄고 직접 조작 |
| ▶️ **광고 재생 처리** | YouTube 광고(프리롤·미드롤) 중에는 IFrame API가 `PLAYING` 대신 `PAUSED`/`CUED`를 보내고 `playVideo()`도 듣지 않습니다. 이때 포스터·큰 재생 버튼·스피너·터치 가드를 모두 걷어 광고 화면과 "광고 건너뛰기" 버튼이 그대로 보이고 눌리게 하며, 광고 시계(`0:15`)가 영상 길이·재생 위치를 덮어쓰지 않도록 막습니다 |
| ⚠️ **임베드 금지 안내** | YouTube 오류 `101` / `150`(임베드 금지), `100`(비공개·삭제), `2`/`5`(재생 오류), 타임아웃을 감지해 명확한 안내 표시 |
| ⏩ **재생 속도** | 0.75× ~ 2.0× (6단계). 기본 속도 설정 + 영상별 즉시 변경 |
| 📝 **타임스탬프 메모** | 현재 재생 위치가 자동 기록. 시간 배지를 누르면 해당 시점으로 점프, 수정·삭제·되돌리기 지원 |
| ⏱️ **집중 타이머** | 포모도로(5·10·15·25·35·45·60·90분 프리셋 + 1~180분 직접 입력 + **+5m/+10m/−5m** 자율 조절, 5/10분 휴식)와 스톱워치. Time Timer처럼 남은 시간과 지난 시간이 흑백·회색 두 가지 톤으로 나뉘는 원형 다이얼(집중·휴식·스톱워치를 서로 다른 회색 계열 명도로 구분). 완료 시 소리·진동·브라우저 알림 |
| 📚 **로컬 보관함** | 나중에 볼 / 학습 중 / 완료 필터, 폴더·태그 관리, 제목·태그·메모 검색, 이어보기 위치 저장 |
| 💾 **백업** | JSON 내보내기 / 가져오기(병합·교체). API 키는 백업에 포함되지 않음 |
| 🔎 **선택형 검색 (BYO API Key)** | 본인의 YouTube Data API v3 키를 입력하면 알고리즘 추천 없이 키워드 검색. 쇼츠(3분 이하) 제외, 길이 필터(4분 미만 / 4~20분 / 20분 이상), 정렬 옵션 |
| 📡 **구독 피드 · 채널 전체** | 채널 RSS 최신 15개(쇼츠 포함/제외 토글) + **전체 연속 재생**(`UU…` 업로드 재생목록, API 키 불필요) + 내 YouTube API 키로 **전체 목록 불러오기**(50개씩 `더 불러오기`) |
| 💳 **요금제 · 약관** | 설정 상단 카드·푸터에서 여는 요금제 안내(FREE ₩0 · PLUS 출시 예정 초안, 결제 없음)와 개인정보처리방침·이용약관·YouTube API Services 고지(9개 언어) |
| 📲 **PWA** | `manifest.webmanifest`, Service Worker(앱 셸 캐싱·오프라인 폴백), Android **Web Share Target**(유튜브 앱 → 공유 → No Algorithm) |
| 🌗 **테마** | 기본 테마 3종 — **스케치(핸드드로잉, 기본) · 라이트 · 다크**. 설정 탭 세그먼트 또는 상단 헤더 아이콘으로 즉시 전환(선택은 기기에 저장). 초록·말차 계열 색을 모두 빼고 **흑백·회색 톤**만 사용합니다. 스케치·라이트는 순백(`#FFFFFF`) 바탕에 잉크(`#111111`) 윤곽선·검은색 포인트, 스케치 테마는 어떤 박스·카드·버튼에도 빗금(해칭) 그림자 채색을 넣지 않아요 |
| 📡 **구독 피드 (RSS)** | 유튜브에 접속하지 않고 채널 URL·`@핸들`·채널 ID를 등록하면 공개 `videos.xml` RSS로 최신 영상을 받아 바로 시청·보관함 저장. 여러 채널을 한 번에(줄바꿈·쉼표·CSV·OPML) 일괄 등록 지원. CORS는 개인 Cloudflare Worker 프록시 → cors.dev → rss2json → Piped → 내 YouTube API 키 순으로 자동 시도(v1.5.4) |
| 📥 **재생목록 일괄 가져오기** | `list=…` 재생목록 링크 한 번으로 목록 내 영상(쇼츠 제외)을 전부 보관함(새 폴더+`재생목록` 태그)으로. Worker 프록시/내 API 키를 우선 사용하고, 없으면 공개 Invidious 서버로 폴백 |
| 🔎 **다중 백엔드 검색** | ① 설정한 Cloudflare Worker 프록시(24h 캐시) → ② 내 YouTube API 키 → ③ 자동으로 공개 Invidious·Piped 검색 폴백. 결과 카드의 **`+ 구독`** 버튼 한 번으로 채널을 내 RSS 피드에 추가 |
| 🏆 **집중 리워드** | 되찾은 시간(Saved Time) · 일일 연속 기록(Streak) · 집중 포인트 · 뱃지 13종 · 칭호. 집중 시청 1분 +1P, 영상 완주 +10P, 포모도로 10분당 +1P(10분 미만 0P), 타임스탬프 메모 +2P. 포인트로 WebAudio 실시간 합성 **집중 백색소음**(빗소리·화이트·브라운·카페 톤) 해금 |
| 🎉 **완주 축하 리워드 화면** | 영상 완주(ENDED, 광고 아님 + 일정 시간 실제 시청) 또는 집중 타이머 완주 시 전용 축하 오버레이가 열리고, **현재 테마에 맞는 Canvas 폭죽·종이꽃가루**가 터져요. `오늘 알고리즘에 뺏길 뻔한 35분을 지켜냈어요 · 5일 연속 성공` 카피와 이번 완주·오늘 지킨 시간·연속 기록·누적 시간·획득 포인트/새 뱃지, 메모 내보내기·기록 보기·닫기 버튼 |
| 🖼️ **원클릭 학습 인증 이미지** | 타임스탬프 메모 섹션의 **[인증 이미지 저장]** 한 번으로 현재 테마가 반영된 고해상도 Canvas 카드(스토리 9:16 = 1080×1920 · 피드 4:5 = 1080×1350 · 카톡 1:1 = 1080×1080)를 생성·미리보기하고 모바일에서는 `navigator.share` 공유 시트, 미지원 시 PNG 다운로드로 폴백 |
| 📝 **마크다운 노트 복사·저장** | 영상 제목·채널·URL·시청일·길이·태그와 `MM:SS` 타임스탬프 원클릭 링크 메모를 정리한 마크다운을 한 번에 클립보드 복사 + `.md` 저장 |
| 🗂️ **공부 기록 아카이브 (기록 탭)** | 총 지켜낸 시간·총 메모·완주·연속 기록 요약, 13주 일별 **공부 히트맵**(회색 명도 스케일), 집중 세션 이력(영상 완주·포모도로), 영상별 학습 노트(타임스탬프 클릭 점프·태그/검색·다시보기·인증 이미지·MD), 전체/선택 일괄 마크다운 내보내기 & 전체 복사 |
| 🔊 **끊김 없는 백색소음** | 2.5초 버퍼 반복으로 3초마다 뚝뚝 끊기던 문제를 **AudioWorklet 실시간 연속 노이즈 생성**(폴백: 24초 비주기 버퍼 + 2.5초 등파워 크로스페이드 루프)으로 수정. 빗소리·화이트·브라운·카페 모두 이음매 없이 자연스럽게 지속 |
| 🌍 **9개 언어 (v1.5)** | 한국어·English·简体中文·हिन्दी·Español·Français·Português·日本語·Bahasa Indonesia — 헤더 드롭다운·설정에서 즉시 전환, 브라우저 언어 자동 감지, `localStorage` 유지. 시청 기록·노트·리워드·테마는 언어 전환으로 초기화되지 않음 |
| 🏆 **명예의 전당 (v1.5)** | Global + 9개 월드 필터, 데모 데이터 배지(`Preview / Demo data — live sync coming soon`), 내 기록 기반 ‘내 카드(You)’, `js/leaderboard.js` 어댑터 구조(추후 Supabase/Firebase/Cloudflare D1 연결) |
| 🔓 **광고 스킵 컷아웃 (v1.5)** | 잠금 ON/OFF 시 iframe 재로드 없음 · 잠금 중에도 우측 하단 Skip Ad 영역 열림 + 일시 해제 토글 · YouTube Premium 안내(9개 언어) |
| 🐞 **피드백 · 버그 제보 (v1.5)** | 설정 → 앱에서 GitHub Issues 새 탭으로 이동 |

---

## 미리보기 스크린샷 (390×844 모바일 뷰포트)

| 파일 | 화면 |
| --- | --- |
| `preview-watch.png` | 메인 시청 화면 (다크 모드) |
| `preview-player.png` | 집중 플레이어 · 이어보기 · 재생 컨트롤 |
| `preview-player-detail.png` | 집중 타이머 · 타임스탬프 메모 |
| `preview-library.png` | 보관함 (상태 필터 · 태그 · 카드) |
| `preview-search.png` | 검색 탭 (API 키 안내) |
| `preview-settings.png` | 설정 |
| `preview-light-home.png` | 메인 시청 화면 (라이트 모드) |
| `preview-mono-home.png` | **v1.3 흑백 기본 테마** 메인 시청 화면 (스케치 · 순백) |
| `preview-mono-player.png` | **v1.3 흑백 기본 테마** 집중 플레이어 |
| `preview-mono-timer.png` | **v1.3 흑백 기본 테마** 원형 타이머(+5m/+10m/−5m) |
| `preview-mono-rewards.png` | **v1.3 흑백 기본 테마** 집중 리워드 |
| `preview-v4-reward.png` | **v1.4** 완주 리워드 화면 (스케치 테마 폭죽 + "오늘 알고리즘에 뺏길 뻔한 35분을 지켜냈어요 · 5일 연속 성공") |
| `preview-v4-reward-dark.png` / `preview-v4-reward-light.png` | **v1.4** 다크·라이트 테마별 폭죽 리워드 화면 |
| `preview-v4-notes.png` | **v1.4** 타임스탬프 메모 + 원클릭 인증 이미지·마크다운 버튼 |
| `preview-v4-cert.png` / `preview-v4-cert-card.png` | **v1.4** 인증 이미지 미리보기 시트(스토리·피드·카톡 비율) / 실제 1080×1920 스토리 카드 PNG |
| `preview-v4-archive.png` · `preview-v4-archive-sessions.png` · `preview-v4-archive-notes.png` | **v1.4** 공부 기록 아카이브 (요약·히트맵 / 세션 이력 / 영상별 노트·일괄 내보내기) |
| `preview-v4-sketch-home.png` / `preview-v4-sketch-timer.png` | **v1.4 스케치 테마** 회색·흰색 버튼 조합과 회색 포모도로 배색 (윤곽선만 검정 잉크) |

---

## 로컬에서 실행하기

Service Worker와 ES Modules는 `file://`이 아닌 HTTP(S)에서 동작합니다. 폴더에서 간단히 서버를 띄우세요.

```bash
cd no-distraction
python3 -m http.server 8080
# 브라우저에서 http://localhost:8080 접속
```

---

## 배포 방법

별도의 빌드 단계 없이 **`no-distraction/` 폴더를 그대로** 올리면 됩니다.

### 1) GitHub Pages

1. GitHub에 새 저장소를 만듭니다.
2. 이 폴더의 파일을 저장소 루트(또는 `docs/`)에 커밋·푸시합니다.
   ```bash
   cd no-distraction
   git init
   git add .
   git commit -m "feat: No Algorithm PWA"
   git branch -M main
   git remote add origin https://github.com/<계정>/<저장소>.git
   git push -u origin main
   ```
3. 저장소 **Settings → Pages**에서 Source를 `Deploy from a branch` → `main` / `/ (root)`로 선택합니다.
4. 잠시 후 `https://<계정>.github.io/<저장소>/` 에서 열립니다.
   - 모든 경로가 상대 경로(`./`)라 하위 경로 배포에서도 그대로 동작합니다.
   - `share_target.action`, `start_url`, `scope` 모두 `./` 기준입니다.

### 2) Cloudflare Pages

1. [Cloudflare 대시보드](https://dash.cloudflare.com/) → **Workers & Pages → Create → Pages**.
2. **Direct Upload**로 이 폴더를 그대로 드래그하거나, Git 저장소를 연결합니다.
3. 빌드 설정:
   - **Framework preset**: `None`
   - **Build command**: *(비워 둠)*
   - **Build output directory**: 저장소 루트에 올렸다면 `/` (또는 폴더 경로 `/no-distraction`)
4. `https://<프로젝트>.pages.dev/` 로 배포됩니다.

### 3) Vercel

1. [Vercel](https://vercel.com/) → **Add New → Project** → 저장소 Import.
2. 설정:
   - **Framework Preset**: `Other`
   - **Build Command**: *(비움)*
   - **Output Directory**: 저장소 루트에 올렸다면 `.` (또는 `no-distraction`)
3. Deploy 후 `https://<프로젝트>.vercel.app/` 에서 열립니다.
   - CLI를 쓴다면 폴더에서 `npx vercel --prod` (정적 파일 그대로 업로드).

> **참고**
> - PWA 설치·Service Worker·공유 대상은 **HTTPS**(또는 localhost)에서만 동작합니다. 위 호스팅은 모두 HTTPS를 제공합니다.
> - 배포 후 Android Chrome에서 앱을 열고 메뉴 `⋮ → 앱 설치`(또는 `홈 화면에 추가`)를 하면, 유튜브 앱에서 **공유 → No Algorithm**이 목록에 나타납니다.

---

## 선택형 유튜브 검색 (BYO API Key) 설정

검색 탭은 **사용자 본인의 YouTube Data API v3 키**로만 동작합니다. 키가 없어도 링크 붙여넣기·공유·보관함 시청은 100% 사용할 수 있습니다.

1. [Google Cloud Console](https://console.cloud.google.com/)에서 새 프로젝트를 만듭니다.
2. **API 및 서비스 → 라이브러리**에서 **YouTube Data API v3**를 검색해 **사용(Enable)**으로 설정합니다.
3. **사용자 인증 정보 → API 키 만들기**로 키를 발급받습니다.
4. 앱의 **설정 → YouTube 검색** 또는 **검색 탭 → API 키 입력하기**에서 키를 붙여넣고 저장합니다.
5. (권장) 발급받은 키의 **API 제한**을 `YouTube Data API v3`로 좁히고, **웹사이트 제한**에 배포한 도메인을 등록하세요.

- 키는 서버가 아니라 **이 브라우저의 `localStorage`**에만 저장되고, 검색 시 `googleapis.com`으로만 직접 전송됩니다.
- 검색 1회당 API 할당량은 약 101 units(검색 100 + 길이 조회 1)를 사용합니다. 무료 일일 할당량(10,000 units) 기준 하루 약 99회 검색할 수 있습니다.
- 같은 검색어·옵션은 메모리 캐시로 재요청하지 않습니다.

---

## Android 공유 대상(Web Share Target) 동작 방식

- `manifest.webmanifest`의 `share_target`이 `./index.html`로 `title`, `text`, `url`을 GET 쿼리로 전달합니다.
- 유튜브 앱에서 **공유 → No Algorithm**을 누르면 `index.html?title=…&text=…&url=…` 형태로 열립니다.
- `sw.js`는 쿼리 파라미터가 있는 내비게이션 요청을 감지해 **캐시된 앱 셸을 즉시 반환**하고, 페이지(`js/parser.js`)가 `url`/`text`/`title`에서 Video ID와 `t=` 타임스탬프를 추출해 바로 재생합니다.
- 재생목록(`playlist?list=…`) 링크는 지원하지 않으며, 안내 메시지를 보여줍니다.

---

## 파일 구조

```
no-distraction/
├── index.html               # 앱 셸 (뷰·다이얼로그·아이콘 스프라이트)
├── manifest.webmanifest     # PWA 매니페스트 (share_target, shortcuts, icons)
├── sw.js                    # Service Worker (앱 셸 캐시, 오프라인 폴백, 공유 쿼리 처리)
├── offline.html             # 오프라인 폴백 페이지
├── css/
│   └── styles.css           # 디자인 토큰 · 다크/라이트 테마 · 전 구성 요소 스타일
├── js/
│   ├── app.js               # 메인 컨트롤러 (뷰 렌더링, 이벤트, 상태 관리)
│   ├── parser.js            # YouTube URL/공유 텍스트 파싱, ISO 길이 파싱
│   ├── storage.js           # localStorage 상태, 정규화, JSON 백업/복원
│   ├── player.js            # youtube-nocookie IFrame API 래퍼 (속도·시크·오류)
│   ├── timer.js             # 포모도로 / 스톱워치 타이머
│   ├── search.js            # YouTube Data API v3 키워드 검색 + 필터
│   ├── rewards.js           # 되찾은 시간·연속 기록·포인트·뱃지·칭호 계산
│   ├── noise.js             # AudioWorklet 연속 노이즈 + 크로스페이드 폴백 백색소음
│   ├── confetti.js          # 테마별 Canvas 폭죽·꽃가루 축하 애니메이션
│   ├── certificate.js       # 테마 반영 학습 인증 이미지(9:16·4:5·1:1) Canvas 렌더러
│   ├── archive.js           # 마크다운 노트·아카이브 일괄 내보내기·히트맵 계산
│   └── util.js              # 포맷·시간·디바운스 등 유틸
├── icons/                   # SVG/PNG 아이콘 (192, 512, maskable, apple-touch, favicon)
├── preview-*.png            # 모바일(390×844) 미리보기 스크린샷
└── README.md
```

---

## 데이터·개인정보

- 보관함, 타임스탬프 메모, 폴더, 태그, 설정은 모두 **이 기기의 브라우저 `localStorage`**(`no-distraction:v1`)에만 저장됩니다. 계정도 서버도 없습니다.
- 외부로 나가는 요청은 다음뿐입니다.
  - YouTube oEmbed(`www.youtube.com/oembed`) — 영상 제목·채널명 조회
  - YouTube 임베드/IFrame API(`www.youtube-nocookie.com`, `www.youtube.com/iframe_api`) — 영상 재생
  - 썸네일(`i.ytimg.com`)
  - Pretendard 폰트 CDN(`cdn.jsdelivr.net`, 실패 시 시스템 폰트로 대체)
  - 사용자가 검색할 때만: YouTube Data API v3(`www.googleapis.com`) — 입력한 키 사용
- 백업 JSON에는 API 키가 포함되지 않으며, 가져오기를 해도 기존 API 키는 유지됩니다.
- **전체 초기화**(설정 → 데이터)로 이 기기의 모든 기록을 지울 수 있습니다.

---

## 키보드 단축키 (데스크톱)

| 키 | 동작 |
| --- | --- |
| `Space` / `K` | 재생·일시정지 |
| `←` / `→` | 5초 뒤로 / 앞으로 |
| `J` / `L` | 10초 뒤로 / 앞으로 |
| `Esc` | 전체 화면 종료 |

---

## 브라우저 지원

- Android Chrome / iOS Safari 최신 버전 (ES Modules, `<dialog>`, `aspect-ratio`, `dvh`)
- PWA 설치, Service Worker, Web Share Target은 Chromium 기반 Android 브라우저에서 완전히 동작합니다. (iOS는 홈 화면 추가 시 독립 실행형으로 동작하지만 Web Share Target은 지원하지 않습니다.)


---

## v4 (v1.4.0) 변경 메모

- **완주 리워드 화면 + 테마별 폭죽**: 영상 완주(`ENDED`, 광고 아님·충분히 실제 시청) 또는 포모도로 완주 시 전용 축하 오버레이가 열립니다. Canvas 폭죽은 `sketch`(검정·회색·은회색+아이보리/골드 잉크), `light`(모노+파스텔), `dark`(은은한 모노+네온 포인트) 팔레트로 현재 테마에 맞춰 터지고, `오늘 알고리즘에 뺏길 뻔한 N분을 지켜냈어요 · S일 연속 성공`과 이번 완주/오늘 지킨 시간/연속 기록/누적 시간/포인트·새 뱃지를 보여 줍니다. 메모 내보내기·기록 보기·닫기 연결, Esc 닫기, `prefers-reduced-motion` 배려.
- **원클릭 인증 이미지·마크다운 + 공부 기록 아카이브**: 타임스탬프 메모 섹션에 [인증 이미지 저장]과 [마크다운 복사·저장] 버튼을 바로 배치했습니다. 인증 이미지는 스토리 9:16(1080×1920)·피드 4:5·카톡 1:1 비율을 고를 수 있고 테마·제목·날짜·오늘 지킨 시간·연속 기록·메모 3~5줄·로고를 담습니다. 모바일은 `navigator.share` 공유 시트, 미지원 시 PNG 다운로드로 폴백합니다. 마크다운은 `MM:SS` 타임스탬프 링크·시청일·태그·통계를 담아 한 번에 복사 + `.md` 저장됩니다. 하단에 **기록** 탭을 새로 두어 히트맵(13주)·세션 이력·영상별 노트(태그/검색·타임스탬프 점프·다시보기)·전체/선택 일괄 마크다운·전체 복사를 통합했습니다. 세션 이력은 백업 JSON에도 포함됩니다.
- **백색소음 3초 끊김 수정**: 2.5초 버퍼를 양끝 페이드해 `loop=true`로 돌리던 방식(약 2.5~3초마다 딥·클릭과 반복감 발생)을 버리고, **AudioWorklet**으로 샘플을 끊김 없이 실시간 생성(브라운 노이즈 누적 상태가 렌더 블록을 넘어 계속 유지)하도록 재구현했습니다. AudioWorklet을 못 쓰는 환경에서는 **24초 비주기 버퍼 + 2.5초 등파워 크로스페이드 루프**로 폴백합니다. 시작·정지 페이드, 볼륨 조절, LFO·드롭 타이머 정리(누수 없음) 유지.
- **스케치(드로잉) 테마 톤 정리**: 윤곽선만 검정 잉크로 두고, 포모도로 다이얼(집중 `#a1a1aa` / 휴식 `#d4d4d8` / 스톱워치 `#52525b`, 남은·지난 영역 `#f4f4f5`·`#ffffff`)과 모든 버튼·칩·세그먼트·스위치·재생 버튼·토스트를 회색·흰색 조합으로 통일했습니다.
- Service Worker 캐시 버전 `v1.4.0`(새 모듈 3종 프리캐시 포함), 매니페스트에 `?tab=archive` 바로가기 추가.

## v3 (v1.3.0) 변경 메모

- **광고 재생 시 썸네일 정지 오류 수정**: 포스터를 iframe 아래(z-index 0)로 내리고 플레이어 준비(`onReady`) 즉시 숨깁니다. 광고 중(`PAUSED`/`CUED`)에는 `ad-open` 상태로 전환해 포스터·큰 재생 버튼·버퍼링 스피너·터치 가드가 광고를 가리지 않고, 광고의 건너뛰기 버튼을 누를 수 있게 했습니다. 광고 시계가 영상 길이/이어보기 위치를 덮어쓰지 않도록 차단했습니다.
- **흑백 테마**: 모든 테마에서 초록·말차·앰버·블루 계열 포인트를 제거하고 무채색 회색 톤으로 통일. 기본 테마를 스케치(순백 바탕)로 변경하고 라이트 테마 배경도 `#FFFFFF`로 맞췄습니다. 인증 카드 PNG·로고·앱 아이콘·매니페스트·오프라인 페이지까지 모노크롬으로 정리했습니다.
- 기타: Service Worker 캐시 버전 `v1.3.0` 무효화, 소음 정지 시 오디오 노드 정리, 피드 직접 요청의 불필요한 CORS 시도 제거, 채널 주소 정규화 보완.

## v2 추가 기능 메모

### 0. 검색·피드 프록시 (Cloudflare Worker, 무료)

`workers/youtube-search-proxy.js`는 Cloudflare Workers 무료 플랜에서 돌아가는 단일 파일 프록시입니다.

- `GET {worker}/search|videos|playlistItems|playlists|channels?…` → YouTube Data API v3로 전달(Worker 시크릿 `YT_API_KEY` 사용), **Cloudflare Cache API로 24시간 검색 결과 캐싱**(무료 일일 쿼터 절약).
- `GET {worker}/fetch?url=…` → 채널 RSS(`videos.xml`)·핸들 페이지 같은 YouTube 문서를 CORS 없이 전달(10분 캐시, 허용 호스트 제한).
- `GET {worker}/health` → `{ ok, hasKey }` 연결 확인.
- 앱 **설정 → YouTube 검색 (내 API 키) → 검색·피드 프록시 URL**에 배포 주소를 저장하면 API 키 없이 내장 검색·구독 피드·재생목록 가져오기가 동작합니다.

검색 백엔드 우선순위: **① Worker 프록시 → ② 내 API 키 → ③ 공개 Invidious → Piped 자동 폴백**. 모두 실패하면 설정을 안내하는 한국어 메시지를 보여 줍니다.

### 1. 스케치(핸드드로잉) 테마

- 순백 `#FFFFFF` + 잉크 `#111111` + 회색(`#E5E7EB`, `#7A7A7A`, `#333333`). 초록·말차 포인트 컬러는 제거되었습니다. 카드·버튼·입력창·다이얼 모두 살짝 불규칙한 둥근 모서리(`border-radius: a b c d / …`)의 깔끔한 2px 잉크 선으로 그려져 있고, **그림자·빗금 채색은 전혀 없습니다**.
- 라이트 테마도 순백(`#FFFFFF`) 바탕에 검정·회색 버튼, 다크 테마는 짙은 무채색 바탕에 밝은 회색 포인트를 씁니다. (v1.3에서 예전 기본값 다크로 저장돼 있던 기기 설정은 한 번만 새 기본값 스케치로 옮겨집니다.)
- 전환: `설정 → 화면 → 테마` 3종 세그먼트, 또는 상단 헤더 테마 아이콘(스케치 → 라이트 → 다크 순환).

### 2. +5m / +10m / −5m 자율 타이머

- 타이머 카드의 `−5m`, `+5m`, `+10m` 버튼은 대기·일시정지·실행 중 언제든 현재 세션에 분을 더하거나 뺍니다. 다이얼의 전체 시간과 진행률이 즉시 다시 계산되고, `초기화`/프리셋을 누르면 설정한 기본 집중 시간으로 돌아갑니다.

### 3. 리워드 규칙

| 활동 | 포인트 | 되찾은 시간 |
| --- | --- | --- |
| 집중 시청 1분 | +1P | — |
| 영상 완주 | +10P | 영상 길이 |
| 포모도로 집중 완료 | 10분당 +1P (10분 미만 0P) | 세션 분(프리셋+얹은 분) |
| 타임스탬프 메모 | +2P | — |

- 백색소음 해금: 빗소리 0P · 화이트 노이즈 30P · 브라운 노이즈 60P · 카페 톤 100P (모두 WebAudio 실시간 합성, 외부 음원 없음).
- 뱃지 13종(메모·완주·주간 3회·누적 10회·포모도로·연속 3/7일·되찾은 시간 1h/10h·포인트 100/300) 및 칭호 5종.
