import assert from "node:assert/strict";
import { realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { before, test } from "node:test";
import type { BrowseItem, BrowseOptions, LoadOptions } from "../src/browse.ts";
import type { Link, Music } from "../src/music.ts";
import { quicklinkName } from "../src/quicklink.ts";
import type { Zone } from "../src/view.ts";

const album = (title: string, subtitle: string): Music => ({ kind: "album", title, subtitle, image: "c" });

test("fills in a name that keeps the artist and the zone when a title is long", () => {
  const mahler = 'Mahler: Symphony No. 2 in C Minor "Resurrection"';
  const emperor = 'Beethoven: Piano Concerto No. 5 in E-Flat Major, Op. 73 "Emperor"';
  const names: [Music, string | undefined, string][] = [
    [album("Kind of Blue", "Miles Davis"), "Living Room", "Play Kind of Blue — Miles Davis (Living Room)"],
    [album(mahler, "Ada Bergström"), undefined, "Play Mahler: Symphony No. 2 in C Minor… — Ada Bergström"],
    [
      album(mahler, "Leonard Bernstein"),
      "Living Room",
      "Play Mahler: Symphony No. 2… — Leonard Bernstein (Living Room)",
    ],
    // Names that do not fit are left out as a whole.
    [
      album(emperor, "Ada Berg, Ben Dahl, Northern Harbour Orchestra"),
      "Study",
      "Play Beethoven: Piano Concerto No. 5… — Ada Berg (Study)",
    ],
    [album("Trio", "Ada Berg, Ben Dahl, Cy Ek"), "Study", "Play Trio — Ada Berg, Ben Dahl, Cy Ek (Study)"],
    [
      album(emperor, "Northern Harbour Symphony Orchestra"),
      "Study",
      "Play Beethoven: Piano Concerto… — Northern Harbour… (Study)",
    ],
    [{ kind: "playlist", title: "Jazz", subtitle: "97 Tracks" }, "Study", "Play Jazz (Study)"],
    [{ kind: "station", title: "Radio Nine" }, undefined, "Play Radio Nine"],
  ];
  for (const [music, zone, name] of names) assert.equal(quicklinkName(music, zone), name);
  for (const zone of [undefined, "Study", "거실", "The Old Library on the Second Floor", "x".repeat(90)]) {
    for (const by of ["Ada Berg", "Northern Harbour Symphony Orchestra, Ada Berg", "y".repeat(90)]) {
      for (const title of ["9", mahler, emperor, "z".repeat(90)]) {
        const name = quicklinkName(album(title, by), zone);
        assert.ok(name.length <= 64, name);
        assert.match(name, /^Play \S.* — \S/);
      }
    }
  }
});

// The real action and command, with Raycast and the connection replaced.
async function bundle() {
  const [stub, roon, entry, outfile, support] = [
    "raycast.cjs",
    "connection.cjs",
    "entry.ts",
    "quicklink.cjs",
    "support",
  ].map((name) =>
    // The real path, or the connection would be in the bundle twice.
    join(realpathSync(tmpdir()), `${process.pid}-quicklink-${name}`),
  );
  writeFileSync(
    stub,
    `const saved = new Map(), shown = [], opened = [];
     module.exports = {
       saved, shown, opened,
       environment: { supportPath: ${JSON.stringify(support)}, assetsPath: ${JSON.stringify(resolve("assets"))}, extensionName: "roon" },
       Action: { CreateQuicklink: "quicklink" }, ActionPanel: { Section: "section", Submenu: "submenu" },
       Icon: new Proxy({}, { get: (_, name) => name }),
       LaunchType: {}, Toast: { Style: { Animated: "animated", Failure: "failure" } },
       open: async (url) => void opened.push(url),
       launchCommand: async ({ name }) => void opened.push(name),
       showHUD: async (text) => void shown.push(text),
       showToast: async ({ style, title, message, primaryAction }) => {
         shown.push([style, title, message, primaryAction?.title]);
         primaryAction?.onAction({ hide: () => {} });
         return { hide: async () => void shown.push("hidden") };
       },
       LocalStorage: { getItem: async (key) => saved.get(key), setItem: async (key, value) => void saved.set(key, value) },
     };`,
  );
  writeFileSync(
    roon,
    `const roon = (exports.roon = {});
     exports.connectRoon = async ({ onChange }) => {
       let isOver = false;
       const send = (name) => async (options) => {
         if (isOver) throw new Error("Not connected to Roon");
         return roon[name](options);
       };
       setImmediate(() => onChange({ ...roon, browse: send("browse"), load: send("load") }));
       return () => void (isOver = true);
     };`,
  );
  const from = (path: string) => JSON.stringify(resolve(path));
  writeFileSync(
    entry,
    `export { default as command } from ${from("src/play-quicklink.ts")};
     export { CreateQuicklink } from ${from("src/components/create-quicklink.tsx")};
     export { saved, shown, opened } from "@raycast/api";
     export { roon } from ${JSON.stringify(roon)};`,
  );
  const require = createRequire(import.meta.url);
  await require("esbuild").build({
    entryPoints: [entry],
    bundle: true,
    platform: "node",
    outfile,
    jsx: "automatic",
    alias: { "@raycast/api": stub },
    plugins: [
      { name: "roon", setup: (build: any) => build.onResolve({ filter: /^\.\/roon$/ }, () => ({ path: roon })) },
    ],
  });
  return require(outfile);
}
let kit: any;
before(async () => (kit = await bundle()));

type Element = {
  type: string;
  props: { title: string; icon: string; shortcut?: object; quicklink: any; children: any };
};
const inside = (element: Element): Element[] =>
  [element.props.children].flat(2).flatMap((child) => (child.type === "section" ? inside(child) : [child]));
// What Raycast hands to the command when the link is opened.
const contextOf = (link: string): Link => {
  // Raycast fills in what stands in braces.
  assert.doesNotMatch(link, /[{}\s]/);
  const url = new URL(link);
  assert.equal(url.host + url.pathname, "extensions/haminchoi/roon/play-quicklink");
  return JSON.parse(url.searchParams.get("context")!);
};
const zone = (name: string): Zone => ({
  zone_id: name,
  display_name: name,
  state: "stopped",
  outputs: [{ output_id: `o-${name}`, display_name: name }],
});

// Every list of the user has these items. Searches find nothing.
function setUp(zones: Zone[], items: BrowseItem[]) {
  const { saved, shown, opened, roon } = kit;
  const played: string[] = [];
  const play = { title: "Play Now", hint: "action" };
  let [item, level]: [BrowseItem | undefined, number] = [undefined, 0];
  const list = () => ({ title: "", count: level ? 1 : items.length, level });
  Object.assign(roon, {
    zones,
    browse: async ({ hierarchy, item_key, zone_or_output_id }: BrowseOptions) => {
      if (item_key === "play" || (item_key && items[+item_key].hint === "action")) {
        const { title, image_key } = item_key === "play" ? item! : items[+item_key];
        played.push(`${title}/${image_key ?? ""} in ${zone_or_output_id}`);
        return { action: "none" };
      }
      [item, level] = item_key ? [items[+item_key], 1] : [undefined, 0];
      return hierarchy === "search" ? { action: "none" } : { action: "list", list: list() };
    },
    load: async ({ offset, count }: LoadOptions) => {
      const all = level
        ? [{ ...play, item_key: "play" }]
        : items.map((row, index) => ({ ...row, item_key: `${index}` }));
      return { items: all.slice(offset, offset + count), offset, list: list() };
    },
  });
  shown.length = opened.length = 0;
  saved.clear();
  return played;
}

const ODD = [
  `Beethoven: "Emperor" & 'Für Elise' {Live} {clipboard} 100% + #5?`,
  "베토벤: 교향곡 9번 ‘합창’",
  "L'Orfeo – Zürich / 2+2=4 \\ 🎻",
];

test("plays exactly what a link was made from, whatever characters are in its title and zone", async () => {
  const { command, CreateQuicklink, shown } = kit;
  const zones = [...ODD.map((name) => zone(name)), zone("Study")];
  for (const title of ODD) {
    const music: Music = { kind: "album", title, subtitle: `${title}, Ada Berg`, image: "b", search: title };
    const twin = { title, subtitle: music.subtitle, hint: "list" };
    const played = setUp(zones, [
      { ...twin, image_key: "a" },
      { ...twin, image_key: "b" },
    ]);
    const [current, ...fixed] = inside(CreateQuicklink({ music, zones }));
    assert.deepEqual(contextOf(current.props.quicklink.link), music);
    for (const [index, { props }] of fixed.entries()) {
      const { zone_id: name, outputs } = zones[index];
      assert.equal(props.title, name);
      const context = contextOf(props.quicklink.link);
      assert.deepEqual(context, { ...music, zone: { name, output: outputs![0].output_id } });
      await command({ launchContext: context });
      assert.equal(played.pop(), `${title}/b in ${name}`);
      assert.match(shown.pop(), /^Playing .+ in /);
    }
    assert.deepEqual(played, []);
  }
});

test("asks for the zone only when there is a choice", () => {
  const { CreateQuicklink } = kit;
  const music: Music = { kind: "playlist", title: "Jazz" };
  const zones = [zone("Living Room"), zone("Study")];
  const menu: Element = CreateQuicklink({ music, zones });
  assert.equal(menu.type, "submenu");
  assert.deepEqual(
    inside(menu).map(({ props }) => [props.title, props.icon, props.quicklink.name]),
    [
      ["Current Zone", "Wand", "Play Jazz"],
      ["Living Room", "Speaker", "Play Jazz (Living Room)"],
      ["Study", "Speaker", "Play Jazz (Study)"],
    ],
  );
  const single: Element = CreateQuicklink({ music: { kind: "station", title: "Radio Nine" }, zones: zones.slice(1) });
  assert.equal(single.type, "quicklink");
  assert.deepEqual([single.props.title, single.props.shortcut], [menu.props.title, menu.props.shortcut]);
  assert.equal(single.props.quicklink.icon, "Livestream");
  // The zone may be renamed, or not be the only one any more.
  assert.deepEqual(contextOf(single.props.quicklink.link), { kind: "station", title: "Radio Nine" });
});

test("says what it plays and where, or why it plays nothing", async () => {
  const { command, shown, opened } = kit;
  const zones = [zone("Living Room"), { ...zone("Study"), state: "playing" as const }];
  const row = (title: string, image_key?: string) => ({ title, subtitle: "Ada Berg", image_key, hint: "list" });
  const items = [row("Trio", "a"), row("Duo", "a"), row("Duo", "b"), row("Mahler: Symphony No. 2 in C Minor", "m")];
  const run = async (link: object | undefined, ...list: BrowseItem[]) => {
    const played = setUp(zones, list.length ? list : items);
    await command({ launchContext: link });
    const [started, ...rest] = shown;
    return { played, started, rest };
  };
  const trio = { kind: "album", title: "Trio", subtitle: "Ada Berg", image: "a" };
  const living = { name: "Living Room", output: "o-Living Room" };

  const fixed = await run({ ...trio, zone: living });
  assert.deepEqual(fixed.started, ["animated", "Finding Trio…", "Living Room", undefined]);
  assert.deepEqual(fixed.rest, ["hidden", "Playing Trio in Living Room"]);
  assert.deepEqual(fixed.played, ["Trio/a in Living Room"]);
  assert.deepEqual(opened, ["menu-bar"]);
  const [output] = zones[0].outputs!;
  zones[0].outputs = [{ ...output, volume: { type: "number", value: 20, is_muted: true } }];
  assert.deepEqual((await run({ ...trio, zone: living })).rest, ["hidden", "Playing Trio in Living Room (muted)"]);
  zones[0].outputs = [output];
  const current = await run({ ...trio, title: items[3].title, image: "m" });
  assert.deepEqual(current.started, ["animated", "Finding Mahler: Symphony No. 2…", "Current zone", undefined]);
  assert.deepEqual(current.rest, ["hidden", "Playing Mahler: Symphony No. 2… in Study"]);

  const again = "Nothing was played. Create the Quicklink again.";
  const other = "Nothing was played. Give them different names in Roon.";
  const jazz = { title: "Jazz", hint: "list" };
  const nine = { title: "Radio Nine", hint: "action" };
  const turnOn = "Nothing was played. Turn it on in Roon, or create the Quicklink again.";
  const how = "Press ⌘K on an album, one of your playlists or a station, and choose Create Quicklink.";
  type Failure = [object | undefined, BrowseItem[], (string | undefined)[], string[]];
  const failures: Failure[] = [
    [{ ...trio, title: "Solo" }, [], ['"Solo" was not found', again, "Search Roon"], ["search"]],
    [{ ...trio, image: "c" }, [], ['"Trio" has another cover now', again, "Search Roon"], ["search"]],
    [
      { ...trio, title: "Duo", image: undefined },
      [row("Duo"), row("Duo")],
      ['Several albums match "Duo"', again, "Search Roon"],
      ["search"],
    ],
    [{ ...trio, zone: { name: "Attic", output: "o" } }, [], ["Attic is not available", turnOn, undefined], []],
    [{ kind: "playlist", title: "Jaz" }, [jazz], ['"Jaz" was not found', again, "Play Playlist"], ["playlists"]],
    [
      { kind: "playlist", title: "Jazz" },
      [{ ...jazz, subtitle: "1 Track" }, jazz],
      ['Several playlists match "Jazz"', other, undefined],
      [],
    ],
    [{ kind: "station", title: "Nine" }, [nine], ['"Nine" was not found', again, "Play Live Radio"], ["live-radio"]],
  ];
  for (const [link, list, texts, places] of failures) {
    const { played, rest } = await run(link, ...list);
    assert.deepEqual([rest, played, opened], [[["failure", ...texts]], [], places]);
  }
  // Without a link, and with one that has been changed by hand or comes from a later version.
  for (const nothing of [undefined, null, {}]) {
    const { started } = await run(nothing as never);
    assert.deepEqual(started, ["failure", "No music selected", how, "Browse Library"]);
    // The only place that has all three.
    assert.deepEqual(opened, ["browse-library"]);
  }
  const unread = await run({ ...trio, kind: "work" });
  assert.deepEqual(unread.started, [
    "failure",
    "This Quicklink cannot be read",
    "Nothing was played. Create it again.",
    "Browse Library",
  ]);
  assert.deepEqual([unread.rest, unread.played], [[], []]);

  // A card in the chat holds only an id of what it plays.
  const offered = async (link: object, id = "7") => {
    const played = setUp(zones, items);
    kit.saved.set("choices", JSON.stringify({ 7: link }));
    await command({ launchContext: { choice: id } });
    return { played, shown: [...shown] };
  };
  const chosen = await offered({ ...trio, zone: living });
  assert.deepEqual([chosen.played, chosen.shown.at(-1)], [["Trio/a in Living Room"], "Playing Trio in Living Room"]);
  const ask = "Nothing was played. Ask Raycast AI again.";
  for (const id of ["8", "toString", 7.5 as never]) {
    const { played, shown } = await offered({ ...trio, zone: living }, id);
    assert.deepEqual([played, shown], [[], [["failure", "This choice is too old", ask, "Search Roon"]]]);
  }
  const gone = await offered({ ...trio, image: "c", zone: living });
  assert.deepEqual(gone.shown.at(-1), ["failure", '"Trio" has another cover now', ask, "Search Roon"]);
  const away = await offered({ ...trio, zone: { name: "Attic", output: "o" } });
  const on = "Nothing was played. Turn it on in Roon, or ask Raycast AI again.";
  assert.deepEqual(away.shown.at(-1), ["failure", "Attic is not available", on, undefined]);
  // The answer named the rooms, and since then one has joined or left them.
  const here = await offered({ ...trio, zone: living, outputs: ["o-Living Room"] });
  assert.deepEqual(here.played, ["Trio/a in Living Room"]);
  const split = await offered({ ...trio, zone: living, outputs: ["o-Kitchen", "o-Living Room"] });
  assert.deepEqual([split.played, split.shown.at(-1)[1]], [[], "Living Room is not available"]);
});

test("plays only the last of several presses, and that once", { timeout: 10_000 }, async () => {
  const { command, shown, roon } = kit;
  const zones = [zone("Living Room"), zone("Study")];
  const row = (title: string) => ({ title, subtitle: "Ada Berg", image_key: "a", hint: "list" });
  const press = (title: string, name: string) =>
    command({
      launchContext: { kind: "album", title, subtitle: "Ada Berg", image: "a", zone: { name, output: `o-${name}` } },
    });
  // The answer for the first press comes right after the second one is done, or never.
  const cases = ["Trio", "Duo"].flatMap((first) => [true, false].map((isAnswered) => ({ first, isAnswered })));
  for (const { first, isAnswered } of cases) {
    const second = "Duo";
    const played = setUp(zones, [row("Trio"), row("Duo")]);
    const { browse } = roon;
    let answer = () => {};
    roon.browse = async (options: BrowseOptions) => {
      roon.browse = browse;
      await new Promise<void>((resolve) => (answer = resolve));
      return browse(options);
    };
    const earlier = press(first, "Living Room");
    while (roon.browse !== browse) await new Promise((resolve) => setTimeout(resolve, 5));
    await press(second, "Study");
    if (isAnswered) answer();
    await earlier;
    answer();
    // Whatever is still on its way.
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.deepEqual(played, [`${second}/a in Study`]);
    assert.deepEqual(
      shown.filter((entry: unknown) => typeof entry === "string" && entry !== "hidden"),
      [`Playing ${second} in Study`],
    );
    assert.equal(shown.filter(([style]: string[]) => style === "failure").length, 0);
  }
});
