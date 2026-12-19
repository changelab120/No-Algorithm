# 📵 No Distraction

> **보고 싶은 영상만, 집중해서 보기.**
> 유튜브 알고리즘(홈 추천, 관련 영상, 쇼츠, 댓글, 알림) 없이, 내가 고른 영상 하나에만 집중할 수 있는 모바일 퍼스트 PWA입니다.

빌드 도구(`node`/`npm`)가 필요 없는 **순수 HTML5 + CSS3 + Vanilla JS(ES Modules)** 정적 웹앱이라, 파일을 그대로 정적 호스팅에 올리면 바로 동작합니다.

---

## 주요 기능

| 기능 | 설명 |
| --- | --- |
| 🎯 **집중 시청 플레이어** | `youtube-nocookie.com` 임베드 + YouTube IFrame API. `watch?v=`, `youtu.be/`, `shorts/`, `live/`, `embed/` 링크와 공유 텍스트에서 Video ID 자동 추출, `t=` 타임스탬프 인식 |
| 🔒 **집중 잠금** | 플레이어 위에 터치 차단 레이어를 씌워 유튜브 앱·외부 링크로 튕기는 탭을 막음. 필요할 때만 "집중 잠금"을 끄고 직접 조작 |
| ⚠️ **임베드 금지 안내** | YouTube 오류 `101` / `150`(임베드 금지), `100`(비공개·삭제), `2`/`5`(재생 오류), 타임아웃을 감지해 명확한 안내 표시 |
| ⏩ **재생 속도** | 0.75× ~ 2.0× (6단계). 기본 속도 설정 + 영상별 즉시 변경 |
| 📝 **타임스탬프 메모** | 현재 재생 위치가 자동 기록. 시간 배지를 누르면 해당 시점으로 점프, 수정·삭제·되돌리기 지원 |
| ⏱️ **집중 타이머** | 포모도로(15/25/50분 집중 + 5/10분 휴식)와 스톱워치. 완료 시 소리·진동·브라우저 알림 |
| 📚 **로컬 보관함** | 나중에 볼 / 학습 중 / 완료 필터, 폴더·태그 관리, 제목·태그·메모 검색, 이어보기 위치 저장 |
| 💾 **백업** | JSON 내보내기 / 가져오기(병합·교체). API 키는 백업에 포함되지 않음 |
| 🔎 **선택형 검색 (BYO API Key)** | 본인의 YouTube Data API v3 키를 입력하면 알고리즘 추천 없이 키워드 검색. 쇼츠(3분 이하) 제외, 길이 필터(4분 미만 / 4~20분 / 20분 이상), 정렬 옵션 |
| 📲 **PWA** | `manifest.webmanifest`, Service Worker(앱 셸 캐싱·오프라인 폴백), Android **Web Share Target**(유튜브 앱 → 공유 → No Distraction) |
| 🌗 **테마** | 차분한 다크 모드 기본 + 라이트 모드 토글 (선택은 기기에 저장) |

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
   git commit -m "feat: No Distraction PWA"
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
> - 배포 후 Android Chrome에서 앱을 열고 메뉴 `⋮ → 앱 설치`(또는 `홈 화면에 추가`)를 하면, 유튜브 앱에서 **공유 → No Distraction**이 목록에 나타납니다.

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
- 유튜브 앱에서 **공유 → No Distraction**을 누르면 `index.html?title=…&text=…&url=…` 형태로 열립니다.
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
