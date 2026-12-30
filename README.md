# Roon for Raycast

**English** | [한국어](README.ko.md)

Control [Roon](https://roon.app) from Raycast: find and play music, manage the queue, volume and zones, and see **what is playing** in a widget or the menu bar.

**[Install it from the Raycast Store](https://www.raycast.com/haminchoi/roon)**

You need a Roon Server on the same network. Roon is a paid service with a free trial ([pricing](https://roon.app/en/pricing)).

This is an unofficial extension, not affiliated with or endorsed by Roon Labs. Roon is a trademark of Roon Labs LLC.

## Screenshots

![The Roon widget under the Raycast search bar, showing the title, movement, artists and album in full](media/widget.png)

| Now Playing | Its controls under `⌘K` |
|---|---|
| ![Now Playing with cover, title, artists, album, a progress bar, the zone and the next works](media/now-playing.png) | ![The actions of Now Playing: Pause, Next Track, Previous Track, Forward 15 Seconds, Back 15 Seconds and Increase Volume](media/now-playing-actions.png) |

| Menu Bar Player | Single commands |
|---|---|
| ![The menu bar player with its Up Next submenu open](media/menu-bar.png) | ![The Roon commands in the Raycast search, with a field for the level next to Set Volume](media/commands.png) |

| Search Roon | Albums and actions |
|---|---|
| ![Search results for Miles Davis, grouped by artists, albums, composers, tracks and works](media/search.png) | ![A list of Miles Davis albums with the actions Open, Play Now, Play Next, Add to Queue and Start Radio](media/albums.png) |

| Browse Library | Genres |
|---|---|
| ![Browse Library with Library, Playlists, My Live Radio, Genres and Qobuz](media/library.png) | ![Genres with the number of artists and albums in each](media/genres.png) |

| Artists | An artist |
|---|---|
| ![The artists in the library with their photos and number of albums](media/artists.png) | ![The albums of Alice Sara Ott with Play Artist on top](media/artist.png) |

| An album | A playlist |
|---|---|
| ![The tracks of Kind of Blue with Play Album on top](media/album.png) | ![The tracks of a jazz playlist with covers and artists](media/playlist.png) |

| Show Queue | Select Zone |
|---|---|
| ![The queue with covers, artists and track lengths](media/queue.png) | ![The list of zones with their current track, state and volume, and the actions Use This Zone and Move Music Here](media/zones.png) |

## Commands

| Command | What it does |
|---|---|
| Now Playing | Cover, full title, artists, album, progress and the next tracks, with all playback controls under `⌘K` |
| Search Roon | Search your library and streaming services, and play what you find |
| Browse Library | Browse albums, artists, genres, composers and more |
| Play Playlist | Play one of your playlists |
| Play Live Radio | Play one of your stations |
| Play Quicklink | Runs your [Quicklinks](#quicklinks) for albums, playlists and stations, and `Play` in an answer of Raycast AI. Keep it turned on |
| Show Queue | See up to 100 queued tracks and play from any of them |
| Select Zone | Choose the zone to control, or move the music to another zone |
| Menu Bar Player | Current track in the menu bar, with playback, volume, zone and the next 10 queued tracks in its menu. The title can be turned off in the settings |
| Toggle Play or Pause, Next Track, Previous Track | Playback |
| Rewind, Fast Forward | Move by 15 seconds |
| Toggle Shuffle, Toggle Repeat | Repeat switches between off, queue and track |
| Increase Volume, Decrease Volume, Toggle Mute, Set Volume | Volume of all outputs in the zone |
| Connect to Roon | Authorize the extension, once |

- In a list, `Enter` opens an artist or album and plays a track. `⌘K` shows the rest.
- For albums and tracks, `⌘⇧N` plays next, `⌘⇧A` adds to the queue and `⌘⇧R` starts radio.
- For albums, your playlists and stations, `⌘⇧L` creates a [Quicklink](#quicklinks).
- In a list of albums, `⌘⇧G` switches between the list and large covers, five in a row. All album lists keep the choice.
- `Play Now` on an artist or composer shuffles their music, because Roon offers no plain play there. If an artist has only one album in your library, it plays from the beginning.
- `Set Volume` uses the scale Roon shows for the zone, such as 0 to 100 or decibels.
- Roon queues a classical work as one item. Now Playing then shows what comes `After This Work`, because Roon does not tell which movements are left.
- Volume commands do not work on zones with a fixed volume.
- Some outputs only have volume up and down. `Toggle Mute` leaves them out, and `Set Volume` does not work in a zone that has one.

### Which zone is used

By default, commands and the widget stay with the zone you used last, so you can pause and resume in the same room. They move to another zone when music starts there and yours is not playing. A zone that was playing already takes over after an hour.
If your zone is gone, or nothing has been used yet, commands use a zone that is playing. If nothing is playing and it is not clear which zone you mean, they ask you to choose one instead of starting music in a room you did not mean.
`Search Roon`, `Browse Library`, `Play Playlist` and `Play Live Radio` show next to the search field in which zone music will play, and whether it is muted. `⌘P` changes it there, for all commands, like `Select Zone`.
A zone chosen in one of these ways is used for everything until you choose `Automatic` again. If that zone is missing, nothing falls back to another zone, so you cannot control music in another room by mistake. Grouping, ungrouping or renaming a zone in Roon keeps the choice.

## Quicklinks

A Quicklink plays an album, a playlist or a station without opening a list.

1. Select the music in `Search Roon`, `Browse Library`, `Play Playlist` or `Play Live Radio` and press `⌘⇧L`, or choose `Create Quicklink` under `⌘K`.
2. If you have several zones, choose where it plays: always in one zone, such as `Living Room`, or in the `Current Zone`, which is the one that the other commands use.
3. Raycast opens its form with everything filled in. Save it, and the Quicklink is in the Raycast search.
4. A hotkey or an alias is a separate step in Raycast: select the Quicklink in the search, press `⌘K`, and choose `Set Hotkey` or `Set Alias` under `Configure Command`.

- If the music is no longer in Roon, nothing plays, and a message says so. Nothing similar is played instead.
- An album is recognized by its title, artist and cover. If Roon only has it with another cover, nothing plays, because it may be another recording. Create the Quicklink again to use that one.
- Two playlists or stations with the same name cannot be told apart, so neither is played. Give them different names in Roon.
- If the zone of a Quicklink is not available, nothing plays, and no other zone takes its place. If the zone is in a group, the whole group plays.
- If you press another Quicklink while the first one is still searching, only the last one plays.
- A Quicklink does not change what you chose in `Select Zone`.
- All Quicklinks run through the `Play Quicklink` command. If you turn it off in the Raycast settings, they stop working.
- In search results, only albums have the action, because a playlist found there may not be one of yours.

## Raycast AI

Only this part needs a paid Raycast plan. Everything else works without one. Mention `@roon` in Raycast AI and say what you want:

```
@roon play Mahler 2 conducted by Bernstein in the living room
@roon play my Jazz playlist
@roon what is playing?
@roon turn it down a bit
```

- When music starts, `Now Playing` opens and shows it. `Enter` pauses, and `⌘K` has all controls.
- If several recordings fit, nothing plays yet. A screen opens with their covers side by side. Go to one with the arrow keys and press `Enter`. If you do not mind which one, say "any recording".
- These screens belong to `Now Playing` and `Search Roon`. If you turn one of these commands off, the answer tells you the same in words.
- With Raycast's setting `AI > Permissions` on `Auto`, music can start without a question. If you want to confirm first, choose `Ask`.
- Only what was found in Roon is played, and only in the zone that is named. If that recording or zone is gone by then, nothing plays.
- If the zone is muted, the screen and the answer say so.
- The AI is told to ask when nothing fits, or when it is not clear which room you mean.
- On the screen with several recordings, `⌘⇧N` plays one next, `⌘⇧A` adds it to the queue and `⌘⇧R` starts radio.
- The AI itself cannot add to the queue, move music to another zone or change playlists.

## Widget

The widget is designed for classical music, where titles and artists are long. There is no cover art or progress bar, so the text gets the whole card.

### Display

| Line | Content |
|---|---|
| 1 | Play/pause icon, work or track title, and the movement in gray |
| 2 | Artists (performers, orchestra, composer), in gray |
| 3 | Album, in gray |

- Text wider than the card is cut off with `…`.
- A title that repeats the work name, such as `Work: Composer: Work: Movement`, is shortened to the work and the movement, so the movement stays visible.
- The card follows track changes. While Raycast is closed, it refreshes every minute.
- If the connection drops, the last track stays for up to 5 minutes with a disconnected icon. After that it shows `Not connected to Roon`.
- It shows `Nothing playing` when nothing is playing.

### Controls

| Action | How |
|---|---|
| Play/pause | Click the card or press `Enter` |
| Previous track | `⌥←` |
| Next track | `⌥→` |

## Requirements

- macOS and a Raycast version with widget support (tested on 2.18.1)
- A Roon Server running on the same network
- A paid Raycast plan, only for [Raycast AI](#raycast-ai)

## First run: authorize in Roon

After installing, authorize the extension once so it can control your Roon Server.

1. Run the `Connect to Roon` command in Raycast. A `Waiting for Roon` message appears, and it waits for 3 minutes.
2. Meanwhile, in Roon, open **the gear icon (Settings) > Extensions**.
3. Under **Discovered Roon extensions**, click **Enable** next to `Raycast`.

   ![The Extensions page in Roon settings, with an Enable button next to Raycast](media/roon-enable.png)

4. When Raycast shows `Connected to Roon`, you are done.
5. Add Roon's `Now Playing` widget in Raycast's `Manage Widgets` and make it as wide as it goes.

### If it is not listed

- `No extensions discovered` means `Connect to Roon` is not running. Run it again and check.
- The Mac running Raycast and the Roon Server must be on the same network.
- To revoke the authorization, remove it under **Authorizations > View** on the same page.

Raycast stops a widget a few seconds after it closes, so a separate command stays connected while you switch to Roon to approve it.
The authorization token is saved in Raycast's LocalStorage.

## Structure

| File | Role |
|---|---|
| `src/widgets/now-playing.tsx` | Widget view and shortcuts |
| `src/search.tsx`, `src/queue.tsx` and so on | One file per command |
| `src/components/browser.tsx` | List view shared by search, library, playlists and radio |
| `src/browse.ts` | Position in Roon's browse lists, and finding the play action |
| `src/icons.ts` | Icons and covers in lists |
| `src/run.ts` | Connects, runs one action and reports the result |
| `src/music.ts` | Finds an album, playlist or station again and plays it, for Quicklinks and the AI |
| `src/components/zone-dropdown.tsx`, `src/zone-choices.ts` | The zone next to the search field of the lists |
| `src/components/album-view.tsx` | The choice between a list and large covers for albums |
| `src/components/create-quicklink.tsx` | The action that creates a Quicklink |
| `src/tools/`, `src/ai.ts` | Tools for Raycast AI, one file per tool, and what they share |
| `src/components/choose-music.tsx`, `src/screens.ts` | The screen to choose a recording, and what the AI tools hand over to a screen |
| `src/picture.ts`, `src/use-covers.ts` | Draw the cards in Now Playing and on that screen from a cover and its text |
| `ai.yaml` | Instructions and evals for Raycast AI |
| `src/connect.tsx` | Command for the first authorization |
| `src/use-roon.ts` | Connection state for the views and the widget |
| `src/use-queue.ts` | Queue of the current zone, for Show Queue and Now Playing |
| `src/roon.ts` | Server discovery, connection, zones, queue, playback control |
| `src/view.ts` | Zone selection, titles, volume checks |
| `src/store.ts` | Saves the authorization token and the chosen zone |

Communication with Roon uses Roon Labs' [node-roon-api](https://github.com/RoonLabs/node-roon-api),
[node-roon-api-transport](https://github.com/RoonLabs/node-roon-api-transport) and
[node-roon-api-browse](https://github.com/RoonLabs/node-roon-api-browse).

## Development

You need Node.js 22 or later.

```sh
npm install
npm run dev    # adds the extension to Raycast, where it stays after you stop the command
npm test       # type check and tests
npm run build  # build
```

The tests run a fake Roon Server to check authorization, track changes and playback control. No real Roon Server is needed.

## Limitations

- Raycast widgets use fixed templates, so fonts, line count and icon size cannot be changed.
- The template with large cover art limits text to 40% of the card width, so it is not used.
- Favorites, ratings and adding tracks to playlists are not available, because the Roon APIs used here do not offer them.
- The widget does not show the next track. Roon can report a multi-movement work as a single queue entry, which hides the next movement.
