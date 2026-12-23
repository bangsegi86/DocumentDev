# DocumentDev

API·인터페이스 명세서 같은 기술 문서를 쓰고, **HTML 파일 하나**로 공유하는 데스크톱 편집기입니다.
받는 사람은 프로그램 설치 없이 브라우저로 열어 보면 되고, 같은 파일을 DocumentDev로 열면 다시 편집할 수 있습니다.

문서는 내 컴퓨터에만 저장되며 외부로 전송되지 않습니다. (맞춤법 검사를 켜면 사전 파일을 내려받습니다.)

## 주요 기능

**쓰기**
- 제목·목록·인용·표·코드 블록(문법 강조)·그림·링크, 제목으로 자동 생성되는 목차
- 엑셀 표 붙여넣기, 셀 병합/분할, 열 너비 자동 맞춤, 번호 열
- 여러 문서를 탭으로 열기, 서식을 넘나드는 찾기/바꾸기
- 상단바·제목·표 색상, 글꼴, 로고를 문서별로 지정
- 한국어 / 영어 화면 (처음에는 컴퓨터 언어를 따르고, 바꾸면 기억합니다)

**내보내기**
- HTML: 그림·스타일까지 모두 들어 있는 파일 하나. 목차 검색, 코드 복사 버튼, 휴대폰 화면 지원
- 긴 문서는 테마 → 내보낸 문서 → 읽기 방식에서 **주제(H1)별로 나눠 보기**를 고를 수 있습니다
- PDF, 워드(.docx), 인쇄

**안전**
- 저장 중 전원이 꺼져도 원본이 깨지지 않습니다
- 비정상 종료되면 다음 실행 때 저장하지 못한 문서를 복구합니다
- 다른 프로그램이 파일을 바꿨으면 덮어쓰기 전에 묻습니다

단축키는 앱에서 **F1**을 누르면 볼 수 있습니다.

## 프로젝트와 버전 기록

- 폴더를 프로젝트로 열면 문서 목록이 보이고, 그 안의 문서는 저장할 때마다 버전이 남습니다.
- "버전 남기기"로 이름(v1.0 …)과 변경 내용을 붙일 수 있습니다. 예전 내용을 보고 되돌릴 수 있습니다.
- 버전끼리, 또는 지금 문서와 비교해 바뀐 필드와 문장을 봅니다. (글자 색·굵기 같은 서식은 비교하지 않습니다)
- 버전을 남기면 바뀐 내용을 요약해 주고, 일자·버전·개정 내역 열이 있는 개정 이력 표에 한 줄을 추가할 수 있습니다.
- 기록은 프로젝트 폴더의 숨김 폴더 `.docdev`에 있습니다. **문서에서 지운 내용도 기록에는 남으므로, 외부에는 폴더째가 아니라 문서 파일만 보내세요.**

## 받는 사람이 알아둘 점

- 설치 파일에 코드 서명이 없으면 Windows가 "PC 보호" 화면을 띄웁니다. **추가 정보 → 실행**을 누르면 됩니다.
- 그림이 든 문서는 1.0 이전 버전에서 열리지 않을 수 있습니다. 모두 같은 버전을 쓰세요.

## 개발 실행

```bash
npm install
npm run dev
```

## 테스트

```bash
npm test            # 내보내기·파일 포맷 스모크 테스트 (Node)
npm run test:e2e    # 실제 앱(Electron)을 띄워 편집·탭·붙여넣기·파일·PDF/워드 등을 검사
```

> Linux에서 화면 없이 실행할 때는 `xvfb-run -a npm run test:e2e`.

## 빌드 / 배포본

`npm run build`는 앱 코드를 `out/` 폴더로 컴파일만 합니다. **실행 파일(.exe)은 만들지 않습니다.**
실행 파일과 설치본은 아래 `package` 명령으로 만들며, 결과물은 `release/` 폴더에 생깁니다.

```bash
npm run package:win       # Windows: 설치 프로그램 .exe + 설치 없이 실행하는 portable .exe
npm run package:portable  # Windows: portable .exe만
npm run package:mac       # macOS: .dmg
npm run package:linux     # Linux: .AppImage
```

`npm run package:win` 결과물 (`release/` 폴더):

| 파일 | 용도 |
|---|---|
| `DocumentDev-1.0.0-setup.exe` | 설치 프로그램 (설치 경로 선택 가능, 관리자 권한 불필요) |
| `DocumentDev-1.0.0-portable.exe` | 설치 없이 더블클릭으로 바로 실행 |
| `win-unpacked/DocumentDev.exe` | 압축 풀린 실행 폴더 (폴더째 복사해서 써도 됨) |

> GitHub에 올리면 **Actions → build** 가 Windows에서 전체 테스트를 돌리고 `.exe`를 만들어 둡니다.
> 실행 결과 화면 아래 *Artifacts*에서 받을 수 있습니다.
>
> 배포본은 해당 OS에서 만드는 것이 가장 안정적입니다.
> Windows용 `.exe`는 Windows PC에서 `npm install` 후 `npm run package:win`을 실행하세요.

## 기술 스택

Electron · electron-vite · React · TypeScript · TipTap(ProseMirror) · lowlight/highlight.js · Zustand

## 파일 포맷

내보낸 `.html`은 보이는 문서이자 편집 가능한 프로젝트 파일입니다.
편집용 JSON(문서 내용 + 테마 + 언어)이 파일 끝의 비활성
`<script id="docdev-data" type="application/json">` 블록에 내장되어,
브라우저에서는 일반 문서로 보이고 DocumentDev에서는 다시 열어 편집할 수 있습니다.
