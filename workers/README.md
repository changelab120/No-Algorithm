# YouTube 검색 프록시 (Cloudflare Worker)

`youtube-search-proxy.js` — No Distraction의 내장 검색·구독 피드·재생목록 가져오기를
**API 키 없이** 동작시키는 무료 Cloudflare Worker입니다.

## 배포 (무료)

1. https://dash.cloudflare.com → **Workers & Pages → Create → Worker**
2. `youtube-search-proxy.js` 내용을 붙여넣고 **Deploy**
3. Worker → **Settings → Variables and Secrets → Add → Secret**
   - 이름: `YT_API_KEY`
   - 값: Google Cloud Console에서 발급한 YouTube Data API v3 키
4. 배포된 주소(`https://<name>.<subdomain>.workers.dev`)를
   앱 **설정 → YouTube 검색 (내 API 키) → 검색·피드 프록시 URL**에 저장

## 엔드포인트

| 경로 | 설명 |
| --- | --- |
| `/search`, `/videos`, `/playlistItems`, `/playlists`, `/channels` | YouTube Data API v3 프록시. **Cloudflare Cache API로 24시간 캐시** → 무료 일일 쿼터 절약 |
| `/fetch?url=…` | `www.youtube.com` RSS(videos.xml)·핸들 페이지 전달 (10분 캐시, 허용 호스트만) |
| `/health` | `{ ok: true, hasKey: true }` 연결 확인 |
