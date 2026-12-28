# 에이전트 조직 만들기 키트

PRD로 에이전트 조직을 만들고, 같은 구성을 Orca, Herdr, Rex, ClawPod에서 쓰기 위한 레포입니다.

조직마다 원본은 하나입니다. 원본에서 네 곳의 파일을 함께 뽑으므로 Orca, Herdr, Rex에서 시험한 역할, 권한, 업무 순서가 ClawPod에도 그대로 갑니다.

## 바로 해 보기

Node 22 이상이 필요합니다. 따로 설치할 패키지는 없습니다.

```sh
node scripts/build.mjs orgs/notice-team
```

`orgs/notice-team/out/`에 다섯 가지가 생깁니다.

| 위치 | 용도 |
|---|---|
| `view.html` | 조직도와 업무 흐름을 브라우저로 확인 |
| `orca/<봇>/` | Orca 봇 폴더에 넣을 파일 |
| `herdr/<봇>/` | Herdr 봇 폴더에 넣을 파일. `scripts/herdr.mjs`가 대신 넣어 줍니다 |
| `rex/<봇>/` | Rex에서 봇이 읽을 파일. `scripts/rex.mjs`가 대신 넣어 줍니다 |
| `clawpod/<봇>/` | ClawPod 에이전트에 넣을 파일 |

Claude Code에 로그인돼 있으면 시험 일도 바로 돌려 볼 수 있습니다. 봇들이 주고받은 대화가 `out/try/`에 남습니다.

```sh
node scripts/try.mjs orgs/notice-team
```

내 조직을 만드는 순서는 [GUIDE.md](GUIDE.md)에 있습니다. Orca에서는 봇 하나에게 PRD를 주면 그 봇이 나머지 봇을 만듭니다. 실제 화면은 [데모](demo/README.md)에서 볼 수 있습니다.

## 폴더

| 위치 | 내용 |
|---|---|
| `PRD-TEMPLATE.md` | 요청 사항 양식 |
| `GUIDE.md` | PRD부터 ClawPod로 넘기기까지의 순서 |
| `demo/` | Orca에서 봇 하나로 조직을 만든 실제 화면과 영상 |
| `orgs/<조직>/PRD.md` | 요청 사항 |
| `orgs/<조직>/org.json` | 역할, 권한, 업무 흐름, 보고. 모든 파일의 원본 |
| `orgs/<조직>/prose/<봇>.md` | 봇마다 일하는 방식을 적은 글 |
| `orgs/<조직>/TRIALS.md` | 시험 일 3개, 확인할 점, 시험 기록 |
| `scripts/build.mjs` | 원본을 검사하고 파일을 만드는 스크립트 |
| `scripts/try.mjs` | 봇을 만들지 않고 시험 일을 미리 돌려 보는 스크립트 |
| `scripts/herdr.mjs` | Herdr에 봇을 만들고 켜는 스크립트 |
| `scripts/rex.mjs` | Rex에 봇들을 한 화면으로 여는 스크립트 |
| `scripts/rex-send.mjs` | Rex에서 봇끼리 글을 보낼 때 쓰는 스크립트. 사람이 직접 쓸 일은 없습니다 |

`out/`은 다시 만들 수 있고 `orgs/<조직>/rex/`는 Rex 봇의 작업 폴더라서, 둘 다 커밋하지 않습니다. 고칠 때는 `out/`이 아니라 `org.json`과 `prose/`를 고칩니다.

`scripts/org-data.mjs`와 `assets/org-view.html`은 ClawPod 플러그인 0.1.0의 `clawpod-agent-organization` 스킬에서 그대로 가져왔습니다. 이 두 파일은 여기서 고치지 않고, 플러그인이 바뀌면 새로 복사합니다.

## 테스트

```sh
node --test 'scripts/*.test.mjs'
```
