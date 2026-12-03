# Mindmap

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

- 캔버스나 아웃라인에서 노드를 선택합니다. `Child`와 `Sibling`으로 추가하고, 더블클릭이나 `F2`로 이름을 편집합니다.
- 노드 사이에 드롭하면 형제 순서를 바꿉니다. 루트 가지를 반대쪽 빈 영역에 놓으면 좌우를 바꿉니다. 다른 노드 위에 놓으면 그 노드의 하위로 이동합니다.
- 빈 캔버스를 드래그해 이동하고, 확대·축소 버튼이나 맞춤 버튼으로 보기 크기를 조절합니다.
- `⌘N`(Windows/Linux에서는 `Ctrl+N`) 또는 `File → New Window`로 빈 문서 창을 만듭니다. 새 창에서 `⌘O`을 누르면 기존 창을 유지한 채 다른 문서를 열 수 있습니다.
- `⌘S`로 현재 문서를 저장합니다. 처음 저장할 때 위치를 선택합니다. 변경한 문서를 닫거나 다른 파일로 교체하면 저장, 변경 버리기, 취소 중 선택할 수 있습니다.

## 검증 명령

```sh
pnpm check-types
pnpm build
pnpm test
pnpm --filter @yoophi/mindmap-app build-storybook
```

[구현 계획](docs/mindmap-poc-plan.md)
