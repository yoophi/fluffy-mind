# fluffy-mind

Tauri 2와 React로 만든 로컬 마인드맵 편집기 PoC입니다.

## 실행

Node.js 22.12+, pnpm 9.10, Rust와 운영체제에 맞는 Tauri 빌드 환경이 필요합니다.

```sh
git submodule update --init
pnpm install --frozen-lockfile
pnpm dev
```

Cargo 명령은 `target/` 증가를 막기 위해 [cargo-gc](https://github.com/leostera/cargo-gc)로 실행합니다(`pnpm dev`와 `pnpm test`에 적용됨). 직접 실행할 때도 `cargo gc build`, `cargo gc test`, `cargo gc clippy`처럼 사용하세요. 설치는 `brew tap leostera/cargo-gc https://github.com/leostera/cargo-gc` 후 `brew install leostera/cargo-gc/cargo-gc`, 또는 `cargo install cargo-gc --locked`입니다.

## 조작

전체 단축키는 [docs/keyboard-shortcuts.md](docs/keyboard-shortcuts.md)에 정리돼 있습니다.

- 왼쪽 위 문서 제목을 클릭해 편집합니다. `Enter`를 누르거나 다른 곳을 클릭하면 적용되고 `Esc`로 취소합니다. 제목을 지우면 기본 루트 토픽 제목을 다시 사용합니다. 창 제목과 `Window` 메뉴의 창 목록도 함께 바뀝니다. `⌘S`로 저장해도 파일명과 토픽은 그대로 유지됩니다.
- 캔버스나 아웃라인에서 노드를 선택하면 오른쪽 인스펙터가 열립니다. 제목, 상태, 색상, 부모, 가지 방향과 노트를 여기서 수정합니다. 캔버스 배경을 클릭하면 선택이 해제됩니다. 작업 상태가 있는 노드에만 상태 아이콘을 표시합니다. 원형 차트는 하위 작업 완료율을 표시합니다. `하위 토픽`과 `형제 토픽`으로 추가하고, 더블클릭이나 `F2`로 이름을 편집합니다. `Shift+Enter`로 제목에 줄바꿈을 넣고 `Enter`로 확정합니다.
- 노드 사이에 드롭하면 형제 순서를 바꿉니다. 루트 가지를 반대쪽 빈 영역에 놓으면 좌우를 바꿉니다. 다른 노드 위에 놓으면 그 노드의 하위로 이동합니다.
- 아웃라인에서 행을 위·아래 경계로 드래그하면 그 항목의 앞·뒤로 이동하고, 가운데로 드래그하면 해당 항목의 마지막 자식이 됩니다. 하위 가지와 노트도 함께 이동합니다.
- 아웃라인에서 ↑·↓로 인접한 행을 선택합니다. Tab은 현재 가지를 바로 위 형제의 마지막 자식으로 옮기며, 위에 형제가 없으면 그대로 둡니다. Shift+Tab은 부모 바로 다음 형제로 올립니다. ⌥↑·⌥↓는 형제와 자리를 바꿉니다. Enter는 바로 아래에 형제 행을 만들고, 글자를 입력하거나 F2를 누르면 오른쪽 인스펙터에서 제목을 편집합니다. 편집은 Enter로 확정하고 Esc로 취소합니다. ⌘Enter(Ctrl+Enter)는 노트 편집기를 엽니다.
- 마인드맵 캔버스에서 노드를 클릭한 뒤 화살표로 형제·자식·부모를 오갑니다. 글자를 치면 바로 이름을 새로 쓰고, Enter는 형제, Tab은 자식 노드를 만듭니다.
- 빈 캔버스를 드래그해 이동하고, 확대·축소 버튼이나 맞춤 버튼으로 보기 크기를 조절합니다.
- `⌘N`(Windows/Linux에서는 `Ctrl+N`) 또는 `File → New Window`로 빈 문서 창을 만듭니다. 새 창에서 `⌘O`을 누르면 기존 창을 유지한 채 다른 문서를 열 수 있습니다.
- `⌘S`로 현재 문서를 저장합니다. 처음 저장할 때 위치를 선택합니다. 저장하지 않은 변경은 0.5초 안에 임시본으로 디스크에 보관합니다. 창을 닫거나 다른 문서로 바꿀 때 저장·보관·폐기·취소를 고르고, 앱을 종료하면 묻지 않고 보관합니다. 보관한 임시본은 다음 실행 때나 파일 메뉴의 ‘보관된 임시본…’에서 열거나 폐기합니다.
- 문서를 연 뒤에 다른 창이나 앱에서 파일을 바꿨다면 저장할 때 다른 이름으로 저장, 덮어쓰기, 취소 중 고릅니다.
- 시계 아이콘의 ‘편집 히스토리’에서 지난 시점의 문서를 보고 복원합니다. 직접 고친 버전은 ‘나’, MCP로 고친 버전은 ‘에이전트 (MCP)’로 표시합니다. 같은 쪽이 5분 안에 이어서 고치면 한 버전으로 묶고, 문서마다 최근 200개(합계 200MB)까지 남깁니다. `.fluffymind` 파일은 이력을 함께 담습니다. 남에게 보낼 때는 이 창의 ‘공유용 사본 저장’을 쓰세요. 이력과 함께, 가져온 Markdown 원본도 뺀 파일을 만듭니다([형식과 구현](docs/file-history.md)).

## 노드 노트

아웃라인 행에 마우스를 올리거나 키보드로 포커스를 옮긴 뒤 오른쪽 `+`로 Markdown 노트를 추가합니다. 노트가 있는 아웃라인 행에는 노트 아이콘이 항상 표시됩니다. 아이콘에 마우스를 올리거나 키보드로 포커스를 옮기면 Markdown 미리보기 툴팁이 열립니다. 행이나 노트 아이콘을 클릭하면 노트 패널이 열립니다. 캔버스에서도 제목 옆의 노트 아이콘으로 열 수 있습니다. 인스펙터에서 **노트 보기 / 편집**을 전환합니다. 캔버스와 인스펙터 사이의 경계를 드래그해 너비를 조절합니다.

편집기에서 포커스가 빠지면 변경 내용을 문서에 반영합니다. 저장 경로가 있는 YAML 문서는 파일에도 자동 저장합니다. 새 문서, 가져온 Markdown, 기존 JSON은 `⌘S`로 첫 YAML 저장 위치를 선택합니다.

## 문서 열기·저장·내보내기

- `⌘S`로 저장하는 기본 형식은 `.fluffymind`입니다. 내용은 YAML이고, macOS Finder에서 이 파일을 더블클릭하면 fluffy-mind가 엽니다. 예전 `.mindmap.yaml`·`.yml` 파일도 그대로 열고 제자리에 저장합니다. 트리, 여러 줄 제목, 노드 배치와 화면 중심·확대율을 저장합니다. 가지 색은 파일을 열 때 자동 계산합니다.
- 기존 `.mindmap.json`을 `⌘O`로 열 수 있습니다. 첫 저장 때 새 YAML 경로를 선택하면 기존 JSON도 보존됩니다.
- UTF-8 Markdown(`.md`, `.markdown`)을 열면 제목과 중첩 목록으로 편집 가능한 맵을 만들고 원문을 함께 보관합니다. 단일 최상위 제목은 루트가 되고, 최상위 항목이 여러 개이면 파일명이 루트가 됩니다.
- **File → Export Original Markdown…**은 가져온 원문을 개행·공백까지 복원합니다. **File → Export Map as Markdown…**은 현재 편집한 트리로 제목과 목록을 생성합니다. 원본의 표나 코드 펜스까지 재현하려면 원본 내보내기를 사용하세요.
- **File → Export View as PNG…**은 지금 보이는 캔버스 화면을 PNG 파일로 저장합니다. MCP의 `capture_view`는 같은 화면을 긴 변 1600px 이하 이미지로 에이전트에 돌려줍니다.
- 배치 정보가 없거나 현재 글꼴에서 제목 크기가 달라지면 해당 방향의 가지를 자동으로 다시 배치합니다.

## MCP로 마인드맵 만들기와 편집

fluffy-mind가 실행 중일 때 MCP 클라이언트에서 Streamable HTTP로 연결할 수 있습니다. 개발 앱(`pnpm dev`)은 `http://127.0.0.1:7442/mcp`, 배포 앱은 `http://127.0.0.1:7441/mcp`를 사용합니다. 다른 포트를 쓰려면 앱을 실행할 때 `FLUFFY_MIND_MCP_ADDR=127.0.0.1:7450`처럼 루프백 주소를 지정하세요. 예전 이름인 `MINDMAP_MCP_ADDR`도 같은 뜻으로 읽습니다.

MCP 연결 시 서버가 `get_instructions`로 사용법을 안내합니다. 이 도구, 설치 앱, Codex·Claude 플러그인은 같은 `SKILL.md`를 사용합니다. 저장소의 `.mcp.json`은 개발 앱에, 플러그인은 배포 앱에 연결됩니다.

이 저장소를 마켓플레이스로 등록하면 스킬과 MCP를 함께 설치할 수 있습니다. 저장소 루트에서 사용하는 에이전트에 맞는 명령을 실행합니다.

```sh
codex plugin marketplace add .
codex plugin add fluffy-mind@fluffy-mind
```

```sh
claude plugin marketplace add .
claude plugin install fluffy-mind@fluffy-mind --scope user
```

플러그인 없이 개발 앱에 직접 연결하는 Codex 설정입니다.

```toml
[mcp_servers.fluffy-mind]
url = "http://127.0.0.1:7442/mcp"
```

Claude Code에서는 `claude mcp add --transport http fluffy-mind http://127.0.0.1:7442/mcp`로 개발 앱을 등록할 수 있습니다.

`create_mind_map`은 새 편집기 창을 열고 `windowId`와 `nodeCount`를 반환합니다. 생성된 맵은 창에서 바로 편집하고 `⌘S`로 저장할 수 있습니다. 최상위 `view`에 `node_graph`를 지정하면 노드 그래프로 열립니다. `mind_map`을 지정하거나 생략하면 마인드맵으로 열립니다.

```json
{
  "version": 1,
  "title": "12월 출시 계획",
  "rootId": "launch",
  "nodes": [
    { "id": "launch", "title": "제품 출시", "parentId": null },
    { "id": "release", "title": "배포", "parentId": "launch", "side": "left" },
    { "id": "smoke", "title": "스모크 테스트", "parentId": "release" },
    { "id": "announce", "title": "공지", "parentId": "launch" }
  ]
}
```

열려 있는 창은 `list_mind_maps`로 찾고 `get_mind_map`으로 현재 문서와 `revision`을 읽습니다. `edit_node`로 노드 추가·이름 변경, 제목 색상 지정, Markdown 메모 등록·수정·삭제, 부모·형제 순서·루트 가지 방향 변경을 할 수 있습니다. 여러 노드를 한 번에 갱신할 때는 `update_mind_map`에 수정한 전체 문서를 전달합니다. 두 편집 도구 모두 읽은 시점의 리비전을 요구합니다. 인자 예시는 [fluffy-mind 스킬](plugins/fluffy-mind/skills/fluffy-mind/SKILL.md)에 있습니다.

`list_mind_maps` 결과의 `titles`에서 창 ID별 표시 제목을 확인할 수 있습니다. `create_mind_map`의 최상위 `title`로 문서 제목을 지정하거나, 열린 창에서 `set_document_title`에 `windowId`, 최신 `revision`, `title`을 전달해 바꿀 수 있습니다. 제목은 한 줄로 최대 160자까지 입력할 수 있습니다. `title: null`로 기본 루트 토픽 제목을 다시 사용합니다.

## 에이전트와 대화

캔버스 오른쪽 아래 입력창에서 코딩 에이전트(Claude, Codex 등)에게 맵에 대해 묻거나 편집을 맡길 수 있습니다. Enter로 보내고 Shift+Enter로 줄을 바꿉니다.

- 에이전트는 [Agentic Workbench](https://github.com/yoophi/agentic-workspace) 서버가 ACP로 실행합니다. 앱은 서버를 `AW_WORKBENCH_SERVER_PATH`, 앱 실행 파일 옆, `vendor/agentic-workspace/target`, 설치된 Agentic Workbench 앱 순서로 찾습니다. 개발 중에는 `cargo gc build --manifest-path vendor/agentic-workspace/Cargo.toml -p agentic-workbench-server`로 빌드해 둡니다.
- 모델은 왼쪽 사이드바 아래 버튼이나 설정(⌘,)에서 고릅니다. 같은 자리에 요금제 사용량과 계정이 표시됩니다. 모델을 바꾸면 다음 메시지부터 적용됩니다.
- 문서 창마다 세션이 하나입니다. 저장한 문서는 다시 열면 이전 대화를 이어 갑니다. 연결은 파일 경로로 기억하므로 파일을 옮기거나 이름을 바꾸면 새 대화로 시작합니다.
- 세션에는 이 앱의 MCP 서버가 연결되고, 그 도구는 묻지 않고 허용됩니다. 다른 도구의 권한 요청은 대화에 버튼으로 나타납니다.
- 토픽을 선택하면 입력창에 첨부되어, 메시지 첫 줄에 `@node#<id> "<제목>"` 형식으로 함께 전송됩니다.

## 버전 정책과 macOS 릴리스 설치

CalVer `YYYY.M.PATCH`를 사용합니다. 연도는 네 자리, 월은 앞에 0을 붙이지 않은 숫자입니다. 매월 첫 릴리스의 PATCH는 0이고 같은 달의 후속 릴리스마다 1씩 올립니다. 예를 들어 2026년 12월의 첫 릴리스는 `2026.12.0`, 그달의 다음 릴리스는 `2026.12.1`입니다. 앱의 package.json, Cargo.toml과 Cargo.lock, tauri.conf.json, Codex·Claude 플러그인 매니페스트에 같은 버전을 기록합니다.

위 실행 절차의 의존성을 설치한 뒤 저장소 루트에서 빌드합니다. 업데이트할 때는 실행 중인 앱에서 문서를 저장하고 앱을 종료한 다음 설치합니다.

```sh
pnpm release:mac
# Finder에서 기존 /Applications/fluffy-mind.app을 휴지통으로 옮긴 뒤 설치합니다.
ditto target/release/bundle/macos/fluffy-mind.app /Applications/fluffy-mind.app
open /Applications/fluffy-mind.app
```

배포 앱을 실행한 뒤 사용하는 에이전트에 직접 MCP를 등록할 수 있습니다. 위 플러그인을 설치했다면 그 안에 같은 서버 설정이 포함됩니다.

```sh
codex mcp add fluffy-mind --url http://127.0.0.1:7441/mcp
claude mcp add --scope user --transport http fluffy-mind http://127.0.0.1:7441/mcp
```

등록 후 새 에이전트 세션에서 `get_instructions`를 호출해 연결을 확인합니다.

## 검증 명령

```sh
pnpm check-types
pnpm build
pnpm test
pnpm --filter @yoophi/fluffy-mind build-storybook
```

[구현 계획](docs/mindmap-poc-plan.md)
