# Roon for Raycast

[English](README.md) | **한국어**

Raycast에서 [Roon](https://roon.app)을 조작하는 확장입니다. 음악을 찾아 재생하고, 대기열과 볼륨과 존을 다루고, **지금 재생 중인 곡**을 위젯이나 메뉴 막대에서 봅니다.

**[Raycast 스토어에서 설치](https://www.raycast.com/haminchoi/roon)**

같은 네트워크에 Roon Server가 있어야 합니다. Roon은 유료 서비스이고 무료 체험 기간이 있습니다([가격](https://roon.app/en/pricing)).

Roon Labs와 관계없는 비공식 확장입니다. Roon은 Roon Labs LLC의 상표입니다.

## 스크린샷

![Raycast 검색창 아래의 Roon 위젯. 제목, 악장, 아티스트, 앨범이 모두 보인다](media/widget.png)

| Now Playing | `⌘K` 조작 메뉴 |
|---|---|
| ![커버, 제목, 아티스트, 앨범, 진행 막대, 존, 다음 작품이 보이는 Now Playing 화면](media/now-playing.png) | ![Now Playing의 동작 메뉴. 일시정지, 다음 곡, 이전 곡, 15초 앞뒤 이동, 볼륨 올리기가 있다](media/now-playing-actions.png) |

| Menu Bar Player | 단독 명령 |
|---|---|
| ![다음 곡 목록을 펼친 메뉴 막대 플레이어](media/menu-bar.png) | ![Raycast 검색에 나온 Roon 명령 목록. Set Volume에는 볼륨 입력 칸이 있다](media/commands.png) |

| Search Roon | 앨범 목록과 동작 |
|---|---|
| ![Miles Davis 검색 결과. 아티스트, 앨범, 작곡가, 곡, 작품으로 나뉘어 있다](media/search.png) | ![Miles Davis 앨범 목록과 재생, 대기열 추가, 라디오 시작 동작 메뉴](media/albums.png) |

| Browse Library | 장르 |
|---|---|
| ![Library, Playlists, My Live Radio, Genres, Qobuz가 있는 라이브러리 첫 화면](media/library.png) | ![장르마다 아티스트 수와 앨범 수가 보이는 목록](media/genres.png) |

| 아티스트 목록 | 아티스트 |
|---|---|
| ![사진과 앨범 수가 보이는 라이브러리의 아티스트 목록](media/artists.png) | ![맨 위에 Play Artist가 있는 Alice Sara Ott의 앨범 목록](media/artist.png) |

| 앨범 | 플레이리스트 |
|---|---|
| ![맨 위에 Play Album이 있는 Kind of Blue의 곡 목록](media/album.png) | ![커버와 아티스트가 보이는 재즈 플레이리스트의 곡 목록](media/playlist.png) |

| Show Queue | Select Zone |
|---|---|
| ![커버, 아티스트, 곡 길이가 보이는 대기열](media/queue.png) | ![존마다 현재 곡, 상태, 볼륨이 보이는 목록과, 존 선택과 음악 옮기기 동작 메뉴](media/zones.png) |

## 명령

| 명령 | 하는 일 |
|---|---|
| Now Playing | 커버, 잘리지 않은 제목, 아티스트, 앨범, 진행 시간, 다음 곡. 재생 조작은 모두 `⌘K`에 있음 |
| Search Roon | 라이브러리와 스트리밍 서비스를 검색해서 재생 |
| Browse Library | 앨범, 아티스트, 장르, 작곡가 등을 둘러보기 |
| Play Playlist | 플레이리스트 재생 |
| Play Live Radio | 등록한 라디오 방송 재생 |
| Play Quicklink | 앨범, 플레이리스트, 방송으로 만든 [Quicklink](#quicklink)와 Raycast AI 답변의 `Play`를 실행. 켜 두어야 함 |
| Show Queue | 대기열을 최대 100곡까지 보고, 고른 곡부터 재생 |
| Select Zone | 조작할 존 선택, 음악을 다른 존으로 옮기기 |
| Menu Bar Player | 메뉴 막대에 현재 곡 표시. 메뉴에서 재생, 볼륨, 존 조작과 다음 10곡 확인. 제목은 설정에서 끌 수 있음 |
| Toggle Play or Pause, Next Track, Previous Track | 재생 조작 |
| Rewind, Fast Forward | 15초씩 이동 |
| Toggle Shuffle, Toggle Repeat | 반복은 끔, 대기열, 한 곡 순서로 전환 |
| Increase Volume, Decrease Volume, Toggle Mute, Set Volume | 존에 속한 모든 출력의 볼륨 조절 |
| Connect to Roon | 최초 한 번 승인 |

- 목록에서 `Enter`를 누르면 아티스트와 앨범은 열리고 곡은 재생됩니다. 대기열에 추가, 라디오 시작 같은 나머지 동작은 `⌘K`에 있습니다.
- 앨범과 곡에서는 `⌘⇧N`으로 다음에 재생, `⌘⇧A`로 대기열에 추가, `⌘⇧R`로 라디오를 시작합니다.
- 앨범, 내 플레이리스트, 방송에서는 `⌘⇧L`로 [Quicklink](#quicklink)를 만듭니다.
- 앨범 목록에서 `⌘⇧G`를 누르면 한 줄 목록과 한 줄에 다섯 장씩 놓인 큰 커버가 서로 바뀝니다. 고른 방식은 모든 앨범 목록에 그대로 남습니다.
- 아티스트와 작곡가에서 `Play Now`를 누르면 셔플로 재생합니다. Roon이 그 자리에서는 일반 재생을 제공하지 않습니다. 라이브러리에 앨범이 하나뿐인 아티스트는 그 앨범을 처음부터 재생합니다.
- `Set Volume`은 0~100이나 데시벨처럼 Roon이 그 존에 표시하는 단위를 씁니다.
- Roon은 클래식 작품을 대기열에 한 항목으로 넣습니다. 이때 Now Playing은 `After This Work`로 다음 작품을 보여줍니다. 남은 악장은 Roon이 알려주지 않습니다.
- 볼륨이 고정된 존에서는 볼륨 명령이 동작하지 않습니다.
- 볼륨을 올리고 내리기만 되는 출력도 있습니다. `Toggle Mute`는 그런 출력을 건너뛰고, 그런 출력이 있는 존에서는 `Set Volume`이 동작하지 않습니다.

### 어느 존을 쓰나

기본으로는 마지막으로 쓴 존을 계속 씁니다. 그래서 멈췄다 다시 틀어도 같은 방에서 이어집니다. 그 존이 멈춰 있을 때 다른 존에서 음악이 새로 시작되면 그 존으로 옮겨 갑니다. 이미 재생 중이던 다른 존으로는 한 시간이 지나야 넘어갑니다. 명령과 위젯이 모두 같습니다.
쓰던 존이 사라졌거나 아직 쓴 존이 없으면 재생 중인 존을 씁니다. 재생 중인 존도 없고 어느 존인지 분명하지 않으면, 엉뚱한 방에서 음악을 틀지 않고 존을 고르라고 알립니다.
`Search Roon`, `Browse Library`, `Play Playlist`, `Play Live Radio`에서는 음악이 어느 존에서 나올지, 그 존이 음소거인지 검색창 옆에 보입니다. 거기서 `⌘P`를 누르면 존을 바꿀 수 있고, `Select Zone`처럼 모든 명령에 적용됩니다.
이렇게 존을 고르면 `Automatic`으로 되돌릴 때까지 그 존만 씁니다. 그 존이 없어도 다른 존으로 바꾸지 않으므로, 다른 방의 음악을 실수로 조작하지 않습니다. Roon에서 존을 묶거나 풀거나 이름을 바꿔도 선택은 유지됩니다.

## Quicklink

Quicklink를 만들어 두면 목록을 열지 않고 앨범, 플레이리스트, 방송을 바로 재생합니다.

1. `Search Roon`, `Browse Library`, `Play Playlist`, `Play Live Radio`에서 음악을 고르고 `⌘⇧L`을 누릅니다. `⌘K`의 `Create Quicklink`도 같습니다.
2. 존이 여러 개면 어디에서 재생할지 고릅니다. `Living Room`처럼 존 하나로 고정하거나, 다른 명령과 같은 존을 쓰는 `Current Zone`을 고릅니다.
3. 내용이 채워진 Raycast 입력 화면이 열립니다. 저장하면 Raycast 검색에 Quicklink가 나옵니다.
4. 단축키와 별칭은 Raycast에서 따로 지정합니다. 검색에서 Quicklink를 고르고 `⌘K`를 누른 뒤 `Configure Command`에서 `Set Hotkey`나 `Set Alias`를 고릅니다. 별칭에는 한글을 쓸 수 없습니다.

- 음악이 Roon에서 사라졌으면 아무것도 재생하지 않고 알려줍니다. 비슷한 음악을 대신 틀지 않습니다.
- 앨범은 제목, 아티스트, 커버로 알아봅니다. 커버가 다른 앨범만 있으면 다른 녹음일 수 있으므로 재생하지 않습니다. 그 앨범을 쓰려면 Quicklink를 다시 만듭니다.
- 이름이 같은 플레이리스트나 방송이 둘이면 구별할 수 없어서 재생하지 않습니다. Roon에서 이름을 다르게 바꿔야 합니다.
- Quicklink에 정한 존이 없으면 재생하지 않고, 다른 존으로 바꾸지도 않습니다. 그 존이 묶여 있으면 묶인 존 전체에서 재생합니다.
- 먼저 누른 Quicklink가 아직 음악을 찾는 중일 때 다른 Quicklink를 누르면, 마지막에 누른 것만 재생합니다.
- Quicklink를 써도 `Select Zone`에서 고른 존은 그대로입니다.
- 모든 Quicklink는 `Play Quicklink` 명령으로 실행됩니다. Raycast 설정에서 이 명령을 끄면 Quicklink도 동작하지 않습니다.
- 검색 결과에서는 앨범에만 이 동작이 있습니다. 검색에 나온 플레이리스트는 내 것이 아닐 수 있기 때문입니다.

## Raycast AI

이 부분에만 유료 Raycast 요금제가 필요합니다. 나머지는 모두 무료 요금제로도 쓸 수 있습니다. Raycast AI에서 `@roon`을 부르고 원하는 것을 말합니다.

```
@roon 거실에서 번스타인이 지휘한 말러 2번 틀어 줘
@roon 재즈 플레이리스트 틀어 줘
@roon 지금 뭐 나와?
@roon 소리 조금 줄여 줘
```

- 재생을 시작하면 `Now Playing`이 열려 무엇이 나오는지 보여 줍니다. `Enter`로 멈추고, `⌘K`에서 모든 조작을 고를 수 있습니다.
- 조건에 맞는 녹음이 여러 개면 바로 재생하지 않고, 앨범 아트를 나란히 놓은 화면을 엽니다. 화살표 키로 고르고 `Enter`를 누르면 재생합니다. 어느 녹음이든 괜찮으면 "아무 녹음이나"라고 말하면 됩니다.
- 이 화면은 `Now Playing`과 `Search Roon` 명령에 들어 있습니다. 두 명령 중 하나를 끄면 그 내용을 답변에서 글로 알려줍니다.
- Raycast 설정의 `AI > Permissions`가 `Auto`이면 묻지 않고 바로 재생할 수 있습니다. 먼저 확인하고 싶으면 `Ask`를 고릅니다.
- Roon에서 찾은 음악만, 이름이 나온 존에서만 재생합니다. 그 사이에 그 녹음이나 존이 사라졌으면 재생하지 않습니다.
- 존이 음소거되어 있으면 화면과 답변에서 알려줍니다.
- 맞는 음악이 없거나, 어느 방인지 분명하지 않으면 먼저 묻도록 했습니다.
- 녹음이 여러 개 나온 화면에서는 `⌘⇧N`으로 다음에 재생, `⌘⇧A`로 대기열에 추가, `⌘⇧R`로 라디오를 시작합니다.
- AI에게 말로 시켜서는 대기열에 추가, 다른 존으로 옮기기, 플레이리스트 편집은 할 수 없습니다.

## 위젯

제목과 아티스트가 긴 클래식을 기준으로 만들었습니다. 앨범 아트와 재생바를 빼고 카드 전체 폭을 글자에 씁니다.

### 표시

| 줄 | 내용 |
|---|---|
| 1 | 재생/정지 아이콘, 작품명 또는 곡 제목, 회색 악장명 |
| 2 | 아티스트 (연주자, 악단, 작곡가), 회색 |
| 3 | 앨범명, 회색 |

- 카드 폭을 넘는 글자는 `…`로 잘립니다.
- `작품: 작곡가: 작품: 악장`처럼 작품명이 반복되는 제목은 작품과 악장만 남겨서 악장이 덜 잘리게 합니다.
- 재생 중인 곡이 바뀌면 카드가 따라 바뀝니다. Raycast가 닫혀 있을 때는 1분마다 갱신합니다.
- 연결이 끊기면 마지막 곡을 최대 5분 동안 연결 끊김 아이콘과 함께 보여주고, 그 뒤에는 `Not connected to Roon`을 보여줍니다.
- 재생 중인 곡이 없으면 `Nothing playing`을 보여줍니다.

### 조작

| 동작 | 방법 |
|---|---|
| 재생/정지 | 카드 클릭 또는 `Enter` |
| 이전 곡 | `⌥←` |
| 다음 곡 | `⌥→` |

## 필요한 것

- macOS와 위젯을 지원하는 Raycast (2.18.1에서 확인)
- 같은 네트워크에서 실행 중인 Roon 서버
- 유료 Raycast 요금제. [Raycast AI](#raycast-ai)에만 필요

## 처음 한 번: Roon 승인

설치를 마쳤으면 확장이 Roon 서버를 조작할 수 있게 한 번 승인해야 합니다.

1. Raycast에서 `Connect to Roon` 명령을 실행합니다. `Waiting for Roon` 알림이 뜨고 3분 동안 승인을 기다립니다.
2. 그 사이에 Roon에서 왼쪽 위 **톱니바퀴(Settings) > Extensions**로 갑니다.
3. **Discovered Roon extensions** 아래의 `Raycast` 옆 **Enable**을 누릅니다.

   ![Roon 설정의 Extensions 화면. Raycast 옆에 Enable 버튼이 있다](media/roon-enable.png)

4. Raycast에 `Connected to Roon`이 뜨면 연결이 끝난 것입니다.
5. Raycast의 `Manage Widgets`에서 Roon의 `Now Playing` 위젯을 추가하고 가장 넓게 늘립니다.

### 목록에 안 보일 때

- `No extensions discovered`라고 나오면 `Connect to Roon`이 실행 중이 아닌 것입니다. 다시 실행한 뒤 확인합니다.
- Raycast를 실행하는 맥과 Roon 서버가 같은 네트워크에 있어야 합니다.
- 승인을 취소하려면 같은 화면의 **Authorizations > View**에서 지웁니다.

위젯은 Raycast가 닫히면 몇 초 뒤 멈추기 때문에, Roon으로 화면을 옮겨 승인할 수 있도록 별도 명령을 둡니다.
승인 토큰은 Raycast의 LocalStorage에 저장됩니다.

## 구조

| 파일 | 역할 |
|---|---|
| `src/widgets/now-playing.tsx` | 위젯 화면과 단축키 |
| `src/search.tsx`, `src/queue.tsx` 등 | 명령마다 파일 하나 |
| `src/components/browser.tsx` | 검색, 라이브러리, 플레이리스트, 라디오가 함께 쓰는 목록 화면 |
| `src/browse.ts` | Roon 목록 안에서의 위치 관리, 재생 동작 찾기 |
| `src/icons.ts` | 목록의 아이콘과 커버 |
| `src/run.ts` | 연결해서 동작 하나를 실행하고 결과를 알림 |
| `src/music.ts` | 앨범, 플레이리스트, 방송을 다시 찾아 재생. Quicklink와 AI가 함께 사용 |
| `src/components/zone-dropdown.tsx`, `src/zone-choices.ts` | 목록의 검색창 옆에 나오는 존 |
| `src/components/album-view.tsx` | 앨범을 목록으로 볼지 큰 커버로 볼지 고르는 동작 |
| `src/components/create-quicklink.tsx` | Quicklink를 만드는 동작 |
| `src/tools/`, `src/ai.ts` | Raycast AI용 도구. 도구마다 파일 하나, 그리고 함께 쓰는 부분 |
| `src/components/choose-music.tsx`, `src/screens.ts` | 녹음을 고르는 화면, AI 도구가 화면에 넘기는 내용 |
| `src/picture.ts`, `src/use-covers.ts` | Now Playing과 이 화면의 카드를 앨범 아트와 글자로 그림 |
| `ai.yaml` | Raycast AI에 주는 지침과 평가 |
| `src/connect.tsx` | 최초 승인용 명령 |
| `src/use-roon.ts` | 화면과 위젯의 연결 상태 |
| `src/use-queue.ts` | 현재 존의 대기열. Show Queue와 Now Playing이 함께 사용 |
| `src/roon.ts` | Roon 서버 탐색, 연결, 존, 대기열, 재생 제어 |
| `src/view.ts` | 존 선택, 제목 줄이기, 볼륨 검사 |
| `src/store.ts` | 승인 토큰과 선택한 존 저장 |

Roon 통신에는 Roon Labs의 [node-roon-api](https://github.com/RoonLabs/node-roon-api),
[node-roon-api-transport](https://github.com/RoonLabs/node-roon-api-transport),
[node-roon-api-browse](https://github.com/RoonLabs/node-roon-api-browse)를 씁니다.

## 개발

Node.js 22 이상이 필요합니다.

```sh
npm install
npm run dev    # Raycast에 확장 등록. 종료해도 남아 있음
npm test       # 타입 검사와 테스트
npm run build  # 빌드
```

테스트는 가짜 Roon 서버를 띄워 승인, 곡 변경, 재생 제어를 확인합니다. 실제 Roon 서버는 필요 없습니다.

## 한계

- Raycast 위젯은 정해진 템플릿만 쓸 수 있어 글꼴, 줄 수, 아이콘 크기를 바꿀 수 없습니다.
- 앨범 아트를 크게 보여주는 템플릿은 글자 폭이 카드의 40%로 제한되어 쓰지 않았습니다.
- 즐겨찾기, 별점, 플레이리스트에 곡 추가는 여기서 쓰는 Roon API에 없어서 지원하지 않습니다.
- 위젯에 다음 곡은 표시하지 않습니다. Roon이 여러 악장의 작품을 대기열 한 항목으로 알려주는 경우가 있어 다음 악장을 알 수 없었습니다.
