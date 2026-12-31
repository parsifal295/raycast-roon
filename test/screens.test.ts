import assert from "node:assert/strict";
import { realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { readOffer, readStarted, readZone } from "../src/screens.ts";

const zone = { name: "Study", output: "1" };
const item = {
  kind: "album",
  title: "Kind of Blue",
  subtitle: "Miles Davis",
  image: "a",
  search: "blue",
  about: "Miles",
};

test("shows only what a tool of this extension could have handed over", () => {
  const started = { title: "Kind of Blue", about: "Miles Davis", image: "a", zone };
  const offer = { zone, isMuted: false, items: [item, { kind: "playlist", title: "Jazz" }] };
  for (const [read, good, bad] of [
    [readZone, [zone, { name: "Study" }], [undefined, null, "Study", {}, { name: 3 }, { name: "Study", output: 1 }]],
    [
      readStarted,
      [started, { title: "Jazz", zone }],
      [
        undefined,
        null,
        "x",
        {},
        { ...started, title: 3 },
        { ...started, about: {} },
        { ...started, image: 3 },
        { ...started, zone: undefined },
      ],
    ],
    [
      readOffer,
      [offer],
      [
        undefined,
        null,
        {},
        { zone },
        { zone, items: "x" },
        { zone, items: [] },
        { ...offer, zone: {} },
        ...[null, "x", { title: "Jazz" }, { ...item, kind: "work" }, { ...item, title: 3 }, { ...item, image: {} }].map(
          (other) => ({ zone, items: [item, other] }),
        ),
      ],
    ],
  ] as [(value: any) => unknown, unknown[], unknown[]][]) {
    for (const value of good) assert.equal(read(value), value);
    for (const value of bad) assert.equal(read(value), undefined, JSON.stringify(value));
  }
});

async function bundleCovers() {
  const [stub, bundle] = ["raycast.cjs", "covers.cjs"].map((name) =>
    join(realpathSync(tmpdir()), `${process.pid}-screens-${name}`),
  );
  writeFileSync(
    stub,
    `const saved = (exports.saved = new Map());
     exports.environment = { supportPath: "/nowhere" };
     exports.LocalStorage = { getItem: async (key) => saved.get(key) };`,
  );
  const require = createRequire(import.meta.url);
  await require("esbuild").build({
    stdin: {
      contents: `export { loadCover } from "./src/use-covers.ts"; export { saved } from "@raycast/api";`,
      resolveDir: resolve("."),
    },
    bundle: true,
    platform: "node",
    outfile: bundle,
    alias: { "@raycast/api": stub },
  });
  return require(bundle);
}

test("loads covers from the Roon Server alone, and no more than a cover takes", async () => {
  const { loadCover, saved } = await bundleCovers();
  const asked: string[] = [];
  let sent = 0;
  const server = createServer(async (request, response) => {
    const key = request.url!.match(/^\/api\/image\/([^?]*)/)?.[1];
    asked.push(request.url!);
    if (key === "gone") return response.writeHead(404).end();
    if (key === "away") return response.writeHead(302, { location: "/elsewhere" }).end();
    response.setHeader("content-type", key === "page" ? "text/html" : "image/jpeg");
    if (key !== "endless") return response.end("JPEG");
    // Without a length, so only what arrives tells how large it is.
    const chunk = Buffer.alloc(100_000);
    while (!response.destroyed && sent < 100_000_000) {
      sent += chunk.length;
      if (!response.write(chunk)) await new Promise((next) => response.once("drain", next).once("close", next));
    }
    response.end();
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  try {
    assert.equal(await loadCover("a"), undefined, "no server is known yet");
    assert.deepEqual(asked, []);
    const { port } = server.address() as AddressInfo;
    saved.set("roon-state", JSON.stringify({ address: { host: "127.0.0.1", port } }));
    assert.equal(await loadCover("a"), `data:image/jpeg;base64,${Buffer.from("JPEG").toString("base64")}`);
    assert.match(asked.pop()!, /^\/api\/image\/a\?.*width=440/);
    assert.equal(await loadCover("gone"), null);
    assert.equal(await loadCover("page"), null);
    assert.equal(await loadCover("away"), undefined);
    assert.ok(!asked.includes("/elsewhere"));
    asked.length = 0;
    assert.equal(await loadCover(".."), null);
    assert.deepEqual(asked, []);
    // An address in place of a key stays a key.
    await loadCover("http://127.0.0.1:1/x");
    assert.match(asked.pop()!, /^\/api\/image\/http%3A%2F%2F127/);
    assert.equal(await loadCover("endless"), null);
    assert.ok(sent < 50_000_000, `${sent} bytes`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("a screen says that it is not connected when what is saved cannot be read", async () => {
  const [react, raycast, bundle] = ["react.cjs", "raycast-broken.cjs", "use-roon.cjs"].map((name) =>
    join(realpathSync(tmpdir()), `${process.pid}-screens-${name}`),
  );
  // Just enough to run the effects once and to see what they set.
  writeFileSync(
    react,
    `exports.unmount = undefined;
     const set = (exports.set = []);
     exports.useState = (value) => [value, (next) => void set.push(next)];
     exports.useEffect = (effect, needs) => void (needs.length || (exports.unmount = effect()));`,
  );
  writeFileSync(
    raycast,
    `const toasts = (exports.toasts = []);
     exports.environment = { supportPath: "/nowhere" };
     exports.Toast = { Style: {} };
     exports.LaunchType = {};
     exports.showFailureToast = async (error) => void toasts.push(error);
     exports.LocalStorage = { getItem: async () => { throw new Error("The database is locked"); } };`,
  );
  const require = createRequire(import.meta.url);
  await require("esbuild").build({
    stdin: {
      contents: `export { useRoon } from "./src/use-roon.ts"; export { toasts } from "@raycast/api"; export * as react from "react";`,
      resolveDir: resolve("."),
    },
    bundle: true,
    platform: "node",
    outfile: bundle,
    alias: { "@raycast/api": raycast, react, "@raycast/utils": raycast },
  });
  const { useRoon, toasts, react: hooks } = require(bundle);
  // An error that nobody handles fails this test.
  for (const polite of [false, true]) {
    hooks.set.length = 0;
    useRoon({ polite });
    await new Promise((next) => setTimeout(next, 50));
    assert.deepEqual(hooks.set, [undefined, false, undefined, false]);
    hooks.unmount();
  }
  useRoon();
  hooks.unmount();
  await new Promise((next) => setTimeout(next, 50));
  assert.equal(toasts.length, 1, "only for a screen that is open");
});
