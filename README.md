# Mindmap

Tauri 2와 React로 만든 로컬 마인드맵 편집기 PoC입니다.

## 실행

Node.js 22.12+, pnpm 9.10, Rust와 운영체제에 맞는 Tauri 빌드 환경이 필요합니다.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

## 조작

- 캔버스나 아웃라인에서 노드를 선택합니다. `Child`와 `Sibling`으로 추가하고, 더블클릭이나 `F2`로 이름을 편집합니다.
- 노드 사이에 드롭하면 형제 순서를 바꿉니다. 루트 가지를 반대쪽 빈 영역에 놓으면 좌우를 바꿉니다. 다른 노드 위에 놓으면 그 노드의 하위로 이동합니다.
- 빈 캔버스를 드래그해 이동하고, 확대·축소 버튼이나 맞춤 버튼으로 보기 크기를 조절합니다.
- `Save`와 `Open`으로 로컬 `.mindmap.json` 문서를 저장하고 다시 엽니다.

## MCP로 마인드맵 만들기

Mindmap이 실행 중일 때 MCP 클라이언트에서 Streamable HTTP로 연결할 수 있습니다. 개발 앱(`pnpm dev`)은 `http://127.0.0.1:7442/mcp`, 배포 앱은 `http://127.0.0.1:7441/mcp`를 사용합니다. 다른 포트를 쓰려면 앱을 실행할 때 `MINDMAP_MCP_ADDR=127.0.0.1:7450`처럼 루프백 주소를 지정하세요.

Codex 설정 예시입니다.

```toml
[mcp_servers.mindmap]
url = "http://127.0.0.1:7442/mcp"
```

Claude Code에서는 `claude mcp add --transport http mindmap http://127.0.0.1:7442/mcp`로 개발 앱을 등록할 수 있습니다.

`create_mind_map`은 새 편집기 창을 열고 `windowId`와 `nodeCount`를 반환합니다. 생성된 맵은 창에서 바로 편집하고 **Save**로 저장할 수 있습니다. 호출 인자는 저장 문서와 같은 구조를 사용합니다.

```json
{
  "version": 1,
  "rootId": "launch",
  "nodes": [
    { "id": "launch", "title": "제품 출시", "parentId": null },
    { "id": "release", "title": "배포", "parentId": "launch", "side": "left" },
    { "id": "smoke", "title": "스모크 테스트", "parentId": "release" },
    { "id": "announce", "title": "공지", "parentId": "launch" }
  ]
}
```

## 검증 명령

```sh
pnpm check-types
pnpm build
pnpm test
pnpm --filter @yoophi/mindmap-app build-storybook
```

[구현 계획](docs/mindmap-poc-plan.md)
