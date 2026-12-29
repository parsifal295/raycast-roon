import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeEach, test } from "node:test";
import type { BrowseItem, BrowseOptions, LoadOptions } from "../src/browse.ts";
import type { Output, Zone } from "../src/view.ts";

const require = createRequire(import.meta.url);
const read = (path: string) => readFileSync(path, "utf8");
const { tools } = JSON.parse(read("package.json"));
const { evals } = require("js-yaml").load(read("ai.yaml"));

// The real tools, with Raycast and the connection replaced.
async function bundleTools() {
  const [raycast, connection, entry, bundle] = ["raycast.cjs", "connection.cjs", "entry.ts", "tools.cjs"].map((name) =>
    join(realpathSync(tmpdir()), `${process.pid}-tools-${name}`),
  );
  writeFileSync(
    raycast,
    `const saved = new Map();
     module.exports = {
       saved, environment: { supportPath: "/nowhere" }, LaunchType: {}, Toast: { Style: {} },
       launchCommand: async () => {},
       LocalStorage: { getItem: async (key) => saved.get(key), setItem: async (key, value) => void saved.set(key, value) },
     };`,
  );
  writeFileSync(
    connection,
    `const connection = (exports.connection = { count: 0 });
     exports.connectRoon = async ({ onChange }) => {
       connection.count++;
       if (connection.error) throw new Error(connection.error);
       setImmediate(() => onChange(connection.roon));
       return () => {};
     };`,
  );
  const names: string[] = tools.map(({ name }: { name: string }) => name);
  writeFileSync(
    entry,
    `${names.map((name) => `export * as ${name.replace("-", "_")} from ${JSON.stringify(resolve(`src/tools/${name}.ts`))};`).join("\n")}
     export { saved } from "@raycast/api";
     export { connection } from ${JSON.stringify(connection)};`,
  );
  await require("esbuild").build({
    entryPoints: [entry],
    bundle: true,
    platform: "node",
    outfile: bundle,
    alias: { "@raycast/api": raycast, "@raycast/utils": raycast },
    plugins: [
      { name: "roon", setup: (build: any) => build.onResolve({ filter: /^\.\/roon$/ }, () => ({ path: connection })) },
    ],
  });
  return require(bundle);
}
const { saved, connection, ...modules } = await bundleTools();
// Raycast hands results over as JSON.
const asJson = (value: unknown) => value && JSON.parse(JSON.stringify(value));
const call = async (name: string, input: object = {}) => asJson(await modules[name.replace("-", "_")].default(input));
const card = async (name: string, input: object) => asJson(await modules[name.replace("-", "_")].confirmation(input));
const said = (promise: Promise<unknown>) =>
  promise.then(
    () => assert.fail("No error"),
    (error) => error.message,
  );

type Row = BrowseItem & { inside?: Row[] };
const row = (title: string, subtitle?: string, image_key?: string): Row => ({
  title,
  subtitle,
  image_key,
  hint: "list",
  inside: [{ title: "Play it", hint: "action_list", inside: [{ title: "Play Now", hint: "action" }] }],
});
const output = (name: string, value?: number, type = "number"): Output => ({
  output_id: `o-${name}`,
  display_name: name,
  volume: value === undefined ? undefined : { type, value, min: type === "db" ? -80 : 0, max: type === "db" ? 0 : 50 },
});
const zone = (name: string, state: Zone["state"], outputs: Output[], lines?: [string, string, string?]): Zone => ({
  zone_id: `z-${name}`,
  display_name: name,
  state,
  outputs,
  now_playing: lines && { three_line: { line1: lines[0], line2: lines[1], line3: lines[2] } },
});

// Zones and lists as the evals describe them.
const living = output("Living Room", -32, "db");
const study = output("Study", 28);
const peace: [string, string, string] = ["Peace Piece", "Bill Evans", "Everybody Digs Bill Evans"];
const quiet = [
  zone("Living Room", "stopped", [living]),
  zone("Study", "stopped", [study]),
  zone("Kitchen", "playing", [output("Kitchen", 40)], peace),
];
const busy = [
  zone("Living Room", "playing", [living], ["Peace Piece", "Bill Evans"]),
  zone("Study", "playing", [study], ["Blue in Green", "Miles Davis"]),
];
const resurrection = 'Mahler: Symphony No. 2 in C Minor "Resurrection"';
const mahler = [
  row(resurrection, "Leonard Bernstein", "bernstein"),
  row(resurrection, "Claudio Abbado", "abbado"),
  row("Mahler: Symphony No. 2", "Otto Klemperer", "klemperer"),
];
const blue = (image: string) => row("Kind of Blue", "Miles Davis", image);

let done: string[];
function connect(zones: Zone[], albums: Row[] = [], playlists: Row[] = []) {
  const paths = new Map<string, Row[]>();
  const result = (path: Row[]) => ({
    title: path.at(-1)!.title,
    level: path.length - 1,
    count: path.at(-1)!.inside!.length,
  });
  connection.roon = {
    zones,
    imageUrl: (key: string) => `http://roon/${key}`,
    control: async ({ display_name }: Zone, command: string) => void done.push(`${command} ${display_name}`),
    stepVolume: async ({ display_name }: Output, steps: number) => void done.push(`${display_name} ${steps}`),
    setVolume: async ({ display_name }: Output, value: number) => void done.push(`${display_name} to ${value}`),
    mute: async ({ display_name }: Output, muted: boolean) => void done.push(`${display_name} muted ${muted}`),
    browse: async ({ hierarchy, multi_session_key: id, item_key, input, ...options }: BrowseOptions) => {
      let path = paths.get(id) ?? [];
      if (options.pop_all) {
        const group = { ...row("Albums", `${albums.length} Results`), inside: albums };
        const items = { search: albums.length ? [group] : [], playlists }[hierarchy as string] ?? [];
        path = [{ title: input ?? hierarchy, inside: items }];
      }
      if (options.pop_levels) path = path.slice(0, -options.pop_levels);
      if (item_key) {
        const item = path.at(-1)!.inside![Number(item_key)];
        if (item.hint === "action") {
          const { title, image_key } = path.at(-2)!;
          done.push(`${image_key ?? title} in ${options.zone_or_output_id}`);
          return { action: "none" };
        }
        path = [...path, item];
      }
      paths.set(id, path);
      return { action: "list", list: result(path) };
    },
    load: async ({ multi_session_key: id, offset, count }: LoadOptions) => {
      const path = paths.get(id)!;
      const items = path.at(-1)!.inside!.map((item, index) => ({ ...item, item_key: `${index}` }));
      return { items: items.slice(offset, offset + count), offset, list: result(path) };
    },
  };
}

beforeEach(() => {
  saved.clear();
  done = [];
  connection.count = 0;
  connection.error = undefined;
});

const find = (query: string, kind = "album") => call("find-music", { kind, query });
const bernstein = { kind: "album", title: resurrection, subtitle: "Leonard Bernstein" };

test("asks with the cover and the room, and plays exactly that album there", async () => {
  connect(quiet, mahler);
  await find("Mahler 2 Bernstein");
  const connections = connection.count;
  const input = { ...bernstein, zone: "living room" };
  assert.deepEqual(await card("play-music", input), {
    message: "Play this album in **Living Room**?",
    image: "http://roon/bernstein",
    info: [
      { name: "Title", value: resurrection },
      { name: "Artist", value: "Leonard Bernstein" },
      { name: "Zone", value: "Living Room" },
      { name: "Matches" },
    ],
  });
  assert.equal(connection.count, connections, "a card takes no connection");
  assert.equal(await call("play-music", input), "Playing Mahler: Symphony No. 2… in Living Room");
  assert.deepEqual(done, ["bernstein in z-Living Room"]);
});

test("tells recordings that read the same apart by a number", async () => {
  connect(quiet, [blue("a"), row("Kind of Blue", "Piano Miles", "p"), blue("b")]);
  const { results, notes } = await find("Kind of Blue");
  assert.deepEqual(
    results.map(({ subtitle, copy }: { subtitle: string; copy?: number }) => [subtitle, copy]),
    [
      ["Miles Davis", 1],
      ["Piano Miles", undefined],
      ["Miles Davis", 2],
    ],
  );
  assert.equal(notes.length, 2);
  const input = { kind: "album", title: "Kind of Blue", subtitle: "Miles Davis", zone: "Study" };
  const matches = async (copy?: number) => {
    const { image, info } = await card("play-music", { ...input, copy });
    return [image, info.at(-1).value];
  };
  assert.deepEqual(await matches(), ["http://roon/a", "1 of 2, check the cover"]);
  assert.deepEqual(await matches(2), ["http://roon/b", "2 of 2, check the cover"]);
  assert.match(await call("play-music", input), /^Playing Kind of Blue in Study\. This is copy 1 of 2 .* another\.$/);
  assert.equal(await call("play-music", { ...input, copy: 2 }), "Playing Kind of Blue in Study");
  assert.deepEqual(done, ["a in z-Study", "b in z-Study"]);
  // Some models fill in every field.
  assert.deepEqual(await matches(0), await matches(1));
  assert.equal((await card("play-music", { ...input, subtitle: "Piano Miles", copy: 1 })).image, "http://roon/p");
  assert.match(await said(card("play-music", { ...input, copy: 3 })), /not what find-music has returned last/);
  assert.match(await said(card("play-music", { ...input, subtitle: "" })), /several "Kind of Blue".* find-music again/);
});

test("plays only what find-music has shown last", async () => {
  connect(quiet, mahler, [row("Jazz", "97 Tracks")]);
  for (const use of [card, call]) {
    const message = await said(use("play-music", { ...bernstein, zone: "Study" }));
    assert.match(message, /^Nothing was played\. .* is not what find-music has returned last\. Call find-music again/);
  }
  await find("Mahler 2");
  await find("jazz", "playlist");
  // Typographic marks get lost on the way through the AI.
  const { info } = await card("play-music", { ...bernstein, title: resurrection.replaceAll('"', "”"), zone: "Study" });
  assert.equal(info[0].value, resurrection);
  const jazz = await card("play-music", { kind: "playlist", title: "Jazz", subtitle: "97 Tracks", zone: "Study" });
  assert.deepEqual(jazz, {
    message: "Play this playlist in **Study**?",
    info: [{ name: "Title", value: "Jazz" }, { name: "Artist" }, { name: "Zone", value: "Study" }, { name: "Matches" }],
  });
  connect(quiet, [], [row("Jazz", "97 Tracks"), row("Jazz", "9 Tracks")]);
  const twins = await said(call("play-music", { kind: "playlist", title: "Jazz", zone: "Study" }));
  assert.match(twins, /^Nothing was played\. 2 playlists match "Jazz"\. Only their names .* change one in Roon\.$/);
  // Gone from Roon since then. The search that finds nothing leaves the results before it to choose from.
  connect(quiet);
  await find("Mahler 2 Celibidache");
  assert.match(
    await said(call("play-music", { ...bernstein, zone: "Study" })),
    /was not found\. Call find-music again/,
  );
  assert.deepEqual(done, []);
});

test("says in the result when to ask the user", async () => {
  const notes = async (query = "x", kind = "album") => (await find(query, kind)).notes.join("\n");
  connect(quiet, [mahler[0]]);
  assert.equal(await notes(), "");
  connect(quiet, mahler);
  assert.match(await notes(), /^These have different artists\. .* ask instead of playing\.$/);
  connect(busy, [mahler[0]]);
  assert.match(await notes(), /^Music plays in Living Room and Study\. If the user named no room, ask/);
  // Nothing plays, and nothing was used before.
  connect([quiet[0], quiet[1]], [mahler[0]]);
  assert.match(await notes(), /^No zone is current\. If the user named no room, ask/);
  connect([], [mahler[0]]);
  assert.match(await notes(), /^Roon has no zones right now/);
  connect(quiet);
  assert.match(await notes(), /^Nothing was found\. Search once more with fewer words/);
  assert.match(await notes("sleep", "playlist"), /^No playlist has all these words\. An empty query/);
  assert.equal(await notes("", "station"), "The user has no stations.");
  connect(
    quiet,
    Array.from({ length: 40 }, (_, index) => row(`Album ${index}`, "Ada Berg", `${index}`)),
  );
  assert.match(await notes(), /^These are the first 15 of 40\. /);
});

test("does nothing in a room that is in doubt", async () => {
  connect(busy, mahler);
  await find("Mahler 2");
  const inputs: [string, object][] = [
    ["control-playback", { command: "pause" }],
    // An empty name is no name.
    ["control-playback", { command: "next", zone: "" }],
    ["change-volume", { change: "up" }],
    ["change-volume", { change: "mute" }],
  ];
  for (const [name, input] of inputs) {
    assert.match(
      await said(call(name, input)),
      /^Nothing was done, because music plays in Living Room and Study\. Ask/,
    );
    const message = await said(call(name, { ...input, zone: "Garage" }));
    assert.match(
      message,
      /^Garage is not available\. Zones: Living Room, Study\. Nothing was done\. .* otherwise ask\./,
    );
  }
  const garage = /^Garage is not available\. Zones: Living Room, Study\. Nothing was done\./;
  const set = { change: "set", level: 30 };
  assert.match(await said(card("play-music", { ...bernstein, zone: "Garage" })), garage);
  assert.match(await said(call("play-music", { ...bernstein, zone: "Garage" })), garage);
  assert.match(await said(card("change-volume", { ...set, zone: "Garage" })), garage);
  assert.match(await said(card("change-volume", set)), /^No zone was named\. Zones: Living Room, Study\. /);
  assert.deepEqual(done, []);
  assert.equal(await call("control-playback", { command: "pause", zone: "Study" }), "Paused in Study");
  assert.deepEqual(done, ["playpause Study"]);
});

test("uses the only zone that plays when no room is named", async () => {
  connect(quiet);
  assert.equal(await call("control-playback", { command: "pause" }), "Paused in Kitchen");
  assert.equal(await call("change-volume", { change: "down" }), "Volume Down by 3 steps in Kitchen");
  assert.equal(await call("change-volume", { change: "up", steps: 0 }), "Volume Up by 1 step in Kitchen");
  assert.equal(await call("change-volume", { change: "up", steps: 20 }), "Volume Up by 5 steps in Kitchen");
  assert.deepEqual(done.slice(0, 5), ["playpause Kitchen", "Kitchen -1", "Kitchen -1", "Kitchen -1", "Kitchen 1"]);
  assert.equal(done.length, 10);
  const kitchen = quiet[2].outputs![0];
  connect([zone("Kitchen", "playing", [{ ...kitchen, volume: { ...kitchen.volume!, is_muted: true } }])]);
  assert.equal(await call("change-volume", { change: "unmute" }), "Unmuted in Kitchen");
  assert.equal(await call("change-volume", { change: "mute" }), "Muted in Kitchen");
  assert.deepEqual(done.slice(10), ["Kitchen muted false", "Kitchen muted true"]);
});

test("asks before it sets a level, and only for one that Roon takes", async () => {
  const group = zone("Living Room + 1", "stopped", [output("Living Room", 20), output("Hall", 35)]);
  connect([quiet[0], group, zone("Attic", "stopped", [output("Attic", 3, "incremental")])]);
  await call("get-zones");
  const set = { change: "set", level: -20, zone: "Living Room" };
  assert.deepEqual(await card("change-volume", set), {
    message: "Set **Living Room** volume to **-20 dB**?",
    info: [
      { name: "Zone", value: "Living Room" },
      { name: "Current", value: "-32 dB" },
      { name: "New", value: "-20 dB" },
    ],
  });
  const { info } = await card("change-volume", { ...set, level: 30, zone: "Living Room + 1" });
  assert.deepEqual(
    info.map(({ value }: { value: string }) => value),
    ["Living Room + 1", "Living Room 20 and Hall 35", "30"],
  );
  const loud = await said(card("change-volume", { ...set, level: 45 }));
  assert.match(loud, /^Living Room takes a level from -80 to 0\. Nothing was done\. Tell the user this range/);
  assert.match(await said(card("change-volume", { ...set, level: undefined })), /takes a level from -80 to 0/);
  assert.match(
    await said(card("change-volume", { ...set, zone: "Attic" })),
    /only supports volume up and down\. .* "up"/,
  );
  for (const change of ["up", "down", "mute", "unmute"])
    assert.equal(await card("change-volume", { change }), undefined);
  assert.deepEqual(done, []);
  assert.equal(await call("change-volume", set), "Volume -20 in Living Room");
  assert.deepEqual(done, ["Living Room to -20"]);
});

test("tells the AI what to do about a failure", async () => {
  connect(quiet);
  const pause = () => said(call("control-playback", { command: "pause" }));
  connection.error = "Not connected. Run Connect to Roon first.";
  assert.match(await pause(), /^Not connected\. .* Ask the user to .* run Connect to Roon in Raycast\.$/);
  connection.error = "NetworkError";
  assert.match(await pause(), /interrupted\. .* look with get-zones before you repeat a change\.$/);
  connection.error = undefined;
  connect([]);
  assert.match(await pause(), /^Roon has no zones right now\. Nothing was done\. The user/);
  connect(quiet.slice(0, 2));
  assert.match(await pause(), /Select Zone first\. Nothing was done\. Get the zones with get-zones and ask/);
  saved.set("zone", "Attic");
  assert.match(await pause(), /^Zone "Attic" not found\. Nothing was done\. Get the zones with get-zones and ask/);
});

test("has evals that show the AI what the tools really return", async () => {
  const mocks = (prompt: string) =>
    evals.find(({ input }: { input: string }) => input === `@roon ${prompt}`)?.mocks ?? assert.fail(prompt);
  const known = tools.map(({ name }: { name: string }) => name);
  for (const { name } of tools) assert.ok(existsSync(`src/tools/${name}.ts`), name);
  for (const { input, mocks, expected } of evals) {
    const called = expected.flatMap((entry: any) => entry.callsTool ?? entry.not?.callsTool ?? []);
    const names = [...Object.keys(mocks), ...called.map((entry: any) => entry.name ?? entry)];
    assert.deepEqual(
      names.filter((name) => !known.includes(name)),
      [],
      input,
    );
  }

  connect(quiet, mahler, [row("Jazz", "97 Tracks"), row("Jazz Piano", "9 Tracks")]);
  const clear = mocks("play Mahler 2 conducted by Bernstein in the living room");
  assert.deepEqual(await find("Mahler 2 Bernstein"), clear["find-music"]);
  assert.equal(await call("play-music", { ...bernstein, zone: "Living Room" }), clear["play-music"]);
  // Every eval is a new chat, with the kitchen as the zone used last.
  saved.delete("recent-zone");
  assert.deepEqual(await call("get-zones"), mocks("what is playing?")["get-zones"]);
  assert.deepEqual(await find("Jazz", "playlist"), mocks("play my Jazz playlist")["find-music"]);

  const twins = mocks("play Kind of Blue by Miles Davis in the study");
  connect(quiet, [blue("a"), blue("b")]);
  assert.deepEqual(await find("Kind of Blue Miles Davis"), twins["find-music"]);
  const input = { kind: "album", title: "Kind of Blue", subtitle: "Miles Davis", copy: 1, zone: "Study" };
  assert.equal(await call("play-music", input), twins["play-music"]);

  saved.delete("recent-zone");
  connect(busy, [blue("a")]);
  assert.deepEqual(await find("Kind of Blue Miles Davis"), mocks("play Kind of Blue by Miles Davis")["find-music"]);
  const { "get-zones": zones, "control-playback": refusal } = mocks("pause");
  assert.deepEqual(await call("get-zones"), zones);
  assert.equal(await said(call("control-playback", { command: "pause" })), refusal);
});
